import type { AppId, Env, EventProps, TrackEvent, EventContext } from "../shared/schema";
import type { EventName } from "../shared/events";
import { getAnonymousId, isOptedOut, setOptOut, loadQueue, saveQueue, clearQueue } from "./storage";
import { touchSession } from "./session";
import { sanitizeProps, respectsDNT, urlHasNotrack } from "./privacy";
import { uuid, nowMs, parseUTM, uaBrief } from "./util";
import { installAutoCapture } from "./auto-capture";
import { UmamiTransport, type Transport } from "./transport";

export interface InitOptions {
  appId: AppId;
  endpoint: string;
  websiteId: string;
  env?: Env;
  appVersion?: string;
  buildId?: string;
  sampleRate?: number;
  eventSampleRates?: Partial<Record<string, number>>;
  debug?: boolean;
  autoCapture?: boolean;
  transport?: Transport;
}

interface InternalState {
  opts: InitOptions;
  transport: Transport;
  userId: string | null;
  userTraits: EventProps;
  enteredAt: number;
  buffer: TrackEvent[];
  flushTimer: ReturnType<typeof setTimeout> | null;
  uninstallAuto?: () => void;
}

let state: InternalState | null = null;
const FLUSH_INTERVAL_MS = 100;
const FLUSH_BATCH_SIZE = 10;

function shouldDrop(eventName: string): boolean {
  if (!state) return true;
  if (isOptedOut() || respectsDNT() || urlHasNotrack()) return true;
  const rate = state.opts.eventSampleRates?.[eventName] ?? state.opts.sampleRate ?? 1;
  return Math.random() >= rate;
}

function buildContext(): EventContext {
  const ctx: EventContext = {
    env: state?.opts.env,
    app_version: state?.opts.appVersion,
    build_id: state?.opts.buildId,
  };
  if (typeof window !== "undefined") {
    ctx.url = location.href;
    ctx.path = location.pathname + location.search;
    ctx.referrer = document.referrer || undefined;
    ctx.title = document.title;
    ctx.screen = `${screen.width}x${screen.height}`;
    ctx.viewport = `${innerWidth}x${innerHeight}`;
    ctx.locale = navigator.language;
    try {
      ctx.tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      /* noop */
    }
    ctx.ua_brief = uaBrief(navigator.userAgent);
    Object.assign(ctx, parseUTM(location.search));
  }
  return ctx;
}

function enqueue(ev: TrackEvent): void {
  if (!state) return;
  state.buffer.push(ev);
  if (state.opts.debug) {
    console.log("[track]", ev.event_name, ev);
  }
  if (state.buffer.length >= FLUSH_BATCH_SIZE) {
    void flush();
    return;
  }
  if (!state.flushTimer) {
    state.flushTimer = setTimeout(() => void flush(), FLUSH_INTERVAL_MS);
  }
}

async function flush(): Promise<void> {
  if (!state) return;
  if (state.flushTimer) {
    clearTimeout(state.flushTimer);
    state.flushTimer = null;
  }
  const offline = loadQueue<TrackEvent>();
  const toSend = [...offline, ...state.buffer];
  state.buffer = [];
  if (toSend.length === 0) return;
  const ok = await state.transport.send(toSend);
  if (ok) {
    clearQueue();
  } else {
    saveQueue(toSend);
  }
}

async function flushSync(): Promise<void> {
  if (!state) return;
  const offline = loadQueue<TrackEvent>();
  const toSend = [...offline, ...state.buffer];
  state.buffer = [];
  if (toSend.length === 0) return;
  const ok = await state.transport.send(toSend);
  if (!ok) saveQueue(toSend);
  else clearQueue();
}

function makeEvent(name: string, props?: EventProps): TrackEvent {
  if (!state) throw new Error("track.init() must be called first");
  const session = touchSession();
  return {
    app_id: state.opts.appId,
    anonymous_id: getAnonymousId(),
    user_id: state.userId,
    session_id: session.id,
    session_seq: session.seq,
    event_name: name,
    event_props: sanitizeProps(props, { debug: state.opts.debug }),
    context: buildContext(),
    ts: nowMs(),
  };
}

export interface TrackAPI {
  (eventName: EventName, props?: EventProps): void;
  init(opts: InitOptions): void;
  identify(userId: string, traits?: EventProps): void;
  reset(): void;
  optIn(): void;
  optOut(): void;
  flush(): Promise<void>;
  isInitialized(): boolean;
}

function trackFn(eventName: EventName, props?: EventProps): void {
  if (!state) {
    if (typeof console !== "undefined") console.warn("[track] not initialized; dropping", eventName);
    return;
  }
  if (shouldDrop(eventName)) return;
  enqueue(makeEvent(eventName, props));
}

export const track: TrackAPI = Object.assign(trackFn, {
  init(opts: InitOptions): void {
    if (state) {
      if (opts.debug) console.warn("[track] already initialized; ignoring duplicate init");
      return;
    }
    const transport =
      opts.transport ??
      new UmamiTransport(opts.endpoint, { [opts.appId]: opts.websiteId });
    state = {
      opts,
      transport,
      userId: null,
      userTraits: {},
      enteredAt: nowMs(),
      buffer: [],
      flushTimer: null,
    };
    if (opts.autoCapture !== false && typeof window !== "undefined") {
      state.uninstallAuto = installAutoCapture({
        onPageView: ({ from, to }) => {
          const duration_prev = nowMs() - (state?.enteredAt ?? nowMs());
          if (state) state.enteredAt = nowMs();
          trackFn("page_view", { from: from ?? "", to, duration_prev });
        },
        onPageLeave: () => {
          trackFn("page_leave", { duration: nowMs() - (state?.enteredAt ?? nowMs()) });
          void flushSync();
        },
        onClick: (name, props) => {
          trackFn(name === "click" ? "click" : name, props);
        },
      });
    }
  },

  identify(userId: string, traits?: EventProps): void {
    if (!state) return;
    state.userId = userId;
    if (traits) state.userTraits = { ...state.userTraits, ...sanitizeProps(traits) };
    trackFn("identify", { ...state.userTraits });
  },

  reset(): void {
    if (!state) return;
    state.userId = null;
    state.userTraits = {};
  },

  optIn(): void {
    setOptOut(false);
  },

  optOut(): void {
    setOptOut(true);
    void flushSync();
  },

  flush(): Promise<void> {
    return flushSync();
  },

  isInitialized(): boolean {
    return state !== null;
  },
});

// Test-only: lets unit tests reset module state between cases.
export function __resetForTest(): void {
  if (state?.uninstallAuto) state.uninstallAuto();
  state = null;
}

export function __peekBufferForTest(): TrackEvent[] | null {
  return state ? [...state.buffer] : null;
}

// Generate a UUID using the same util the SDK uses internally; exposed so business
// code (e.g. an anonymous group_id) can stay consistent without importing util/.
export { uuid as generateId };
