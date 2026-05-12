import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { PII_FIELD_BLACKLIST, MAX_PROPS_KEYS, MAX_PROP_VALUE_LEN } from "../shared/schema";
import type { AppId, Env, EventProps } from "../shared/schema";

export interface ServerInitOptions {
  appId: AppId;
  endpoint: string;
  websiteId: string;
  env?: Env;
  appVersion?: string;
  buildId?: string;
  queueFile?: string;
  maxRetries?: number;
  debug?: boolean;
}

export interface ServerTrackContext {
  userId?: string | null;
  anonymousId?: string | null;
  sessionId?: string | null;
  ip?: string | null;
  ua?: string | null;
  path?: string | null;
  referrer?: string | null;
  locale?: string | null;
}

interface Pending {
  body: unknown;
  attempt: number;
}

interface ServerState {
  opts: Required<Omit<ServerInitOptions, "env" | "appVersion" | "buildId">> &
    Pick<ServerInitOptions, "env" | "appVersion" | "buildId">;
  queue: Pending[];
  flushing: boolean;
}

let state: ServerState | null = null;

const BLACKLIST = new Set<string>(PII_FIELD_BLACKLIST as readonly string[]);

function sanitize(props: EventProps | undefined): EventProps | undefined {
  if (!props) return props;
  const out: EventProps = {};
  let count = 0;
  for (const key of Object.keys(props)) {
    if (count >= MAX_PROPS_KEYS) break;
    if (BLACKLIST.has(key.toLowerCase())) continue;
    let v = props[key];
    if (typeof v === "string" && v.length > MAX_PROP_VALUE_LEN) v = v.slice(0, MAX_PROP_VALUE_LEN);
    out[key] = v;
    count++;
  }
  return out;
}

export function initServerTracker(opts: ServerInitOptions): void {
  state = {
    opts: {
      appId: opts.appId,
      endpoint: opts.endpoint,
      websiteId: opts.websiteId,
      env: opts.env,
      appVersion: opts.appVersion,
      buildId: opts.buildId,
      queueFile: opts.queueFile ?? path.join(os.tmpdir(), `track-${opts.appId}.queue.json`),
      maxRetries: opts.maxRetries ?? 3,
      debug: opts.debug ?? false,
    },
    queue: [],
    flushing: false,
  };
  void loadQueueFromDisk();
}

async function loadQueueFromDisk(): Promise<void> {
  if (!state) return;
  try {
    const raw = await fs.readFile(state.opts.queueFile, "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) state.queue.push(...parsed);
  } catch {
    /* no file or invalid; ignore */
  }
}

async function persistQueue(): Promise<void> {
  if (!state) return;
  try {
    await fs.writeFile(state.opts.queueFile, JSON.stringify(state.queue));
  } catch (e) {
    if (state.opts.debug) console.warn("[track-server] failed to persist queue", e);
  }
}

async function postOne(body: unknown): Promise<boolean> {
  if (!state) return false;
  try {
    const res = await fetch(state.opts.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "track-sdk-node/0.1",
      },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function trackServer(
  eventName: string,
  props: EventProps | undefined,
  ctx: ServerTrackContext = {},
): Promise<void> {
  if (!state) {
    if (typeof console !== "undefined") console.warn("[track-server] not initialized");
    return;
  }
  const sanitized = sanitize(props);
  const body = {
    type: "event",
    payload: {
      website: state.opts.websiteId,
      hostname: "",
      screen: "",
      language: ctx.locale ?? "",
      url: ctx.path ?? "/",
      referrer: ctx.referrer ?? "",
      name: eventName,
      data: {
        ...sanitized,
        app_id: state.opts.appId,
        anonymous_id: ctx.anonymousId ?? "",
        user_id: ctx.userId ?? "",
        session_id: ctx.sessionId ?? "",
        env: state.opts.env ?? "",
        app_version: state.opts.appVersion ?? "",
        build_id: state.opts.buildId ?? "",
        server_ts: Date.now(),
        source: "server",
      },
    },
  };
  state.queue.push({ body, attempt: 0 });
  void flushServer();
}

export async function flushServer(): Promise<void> {
  if (!state || state.flushing) return;
  state.flushing = true;
  try {
    while (state.queue.length > 0) {
      const item = state.queue[0];
      const ok = await postOne(item.body);
      if (ok) {
        state.queue.shift();
        continue;
      }
      item.attempt += 1;
      if (item.attempt >= state.opts.maxRetries) {
        state.queue.shift();
        if (state.opts.debug) console.warn("[track-server] dropped after retries", item.body);
        await persistQueue();
        continue;
      }
      // Backoff: exponential up to 5s. Re-enqueue at end.
      const item2 = state.queue.shift()!;
      state.queue.push(item2);
      await persistQueue();
      await new Promise((r) => setTimeout(r, Math.min(500 * 2 ** item.attempt, 5000)));
    }
    await persistQueue();
  } finally {
    state.flushing = false;
  }
}
