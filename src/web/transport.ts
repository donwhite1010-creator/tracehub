import type { TrackEvent } from "../shared/schema";

export interface Transport {
  send(events: TrackEvent[]): Promise<boolean>;
}

/**
 * UmamiTransport: posts events to Umami's `/api/send` endpoint shape.
 * Each event becomes one Umami payload. Umami expects:
 * { type: "event", payload: { website, hostname, screen, language, url, referrer, name, data } }
 */
export class UmamiTransport implements Transport {
  constructor(
    private endpoint: string,
    private websiteIdByApp: Record<string, string>,
  ) {}

  async send(events: TrackEvent[]): Promise<boolean> {
    if (events.length === 0) return true;
    const ok = await Promise.all(events.map((e) => this.sendOne(e)));
    return ok.every(Boolean);
  }

  private async sendOne(e: TrackEvent): Promise<boolean> {
    const websiteId = this.websiteIdByApp[e.app_id];
    if (!websiteId) return false;
    const payload = {
      type: e.event_name === "page_view" ? "event" : "event",
      payload: {
        website: websiteId,
        hostname: typeof location !== "undefined" ? location.hostname : "",
        screen: e.context.screen ?? "",
        language: e.context.locale ?? "",
        url: e.context.path ?? "/",
        referrer: e.context.referrer ?? "",
        name: e.event_name,
        data: {
          ...e.event_props,
          app_id: e.app_id,
          anonymous_id: e.anonymous_id,
          user_id: e.user_id ?? "",
          session_id: e.session_id,
          session_seq: e.session_seq,
          app_version: e.context.app_version ?? "",
          build_id: e.context.build_id ?? "",
          env: e.context.env ?? "",
          ua_brief: e.context.ua_brief ?? "",
          tz: e.context.tz ?? "",
          ts: e.ts,
        },
      },
    };
    return postJSON(this.endpoint, payload);
  }
}

export function postJSON(url: string, body: unknown): Promise<boolean> {
  const data = JSON.stringify(body);
  // Prefer sendBeacon on page unload paths; for normal flushes use keepalive fetch.
  if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
    try {
      const blob = new Blob([data], { type: "application/json" });
      const ok = navigator.sendBeacon(url, blob);
      if (ok) return Promise.resolve(true);
    } catch {
      /* fall through */
    }
  }
  if (typeof fetch === "function") {
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: data,
      keepalive: true,
      credentials: "omit",
      mode: "cors",
    })
      .then((r) => r.ok)
      .catch(() => false);
  }
  return Promise.resolve(false);
}
