import type { ServerTrackContext } from "./server";

export interface TrackMiddlewareOptions {
  appId: string;
  /** Function to extract userId from req. Default: req.user?.openId ?? req.user?.id */
  getUserId?: (req: any) => string | null | undefined;
  /** Function to extract anonymous_id from req (header / cookie). Default: x-track-aid header. */
  getAnonymousId?: (req: any) => string | null | undefined;
  /** Function to extract session_id from req. Default: x-track-sid header. */
  getSessionId?: (req: any) => string | null | undefined;
  /** Header name carrying the client IP behind a reverse proxy. Default: x-forwarded-for. */
  ipHeader?: string;
  /** If true, truncate IPv4 last octet and IPv6 last 80 bits before exposing in ctx. Default: true. */
  truncateIp?: boolean;
}

function truncateIPv4(ip: string): string {
  const parts = ip.split(".");
  if (parts.length !== 4) return ip;
  parts[3] = "0";
  return parts.join(".");
}

function truncateIPv6(ip: string): string {
  // Keep first 48 bits (3 hextets), zero the rest. Cheap heuristic.
  const parts = ip.split(":");
  if (parts.length < 3) return ip;
  return `${parts.slice(0, 3).join(":")}::`;
}

function pickIp(req: any, header: string): string {
  const raw = req.headers?.[header] || req.ip || req.socket?.remoteAddress || "";
  const first = Array.isArray(raw) ? raw[0] : String(raw).split(",")[0].trim();
  return first || "";
}

/**
 * Express middleware that attaches a `trackCtx` to `res.locals` for downstream
 * `trackServer(name, props, res.locals.trackCtx)` calls.
 */
export function trackMiddleware(opts: TrackMiddlewareOptions) {
  const ipHeader = (opts.ipHeader ?? "x-forwarded-for").toLowerCase();
  const truncate = opts.truncateIp !== false;
  const getUserId =
    opts.getUserId ??
    ((req: any) => req.user?.openId ?? req.user?.id ?? null);
  const getAnonymousId =
    opts.getAnonymousId ?? ((req: any) => req.headers?.["x-track-aid"] ?? null);
  const getSessionId =
    opts.getSessionId ?? ((req: any) => req.headers?.["x-track-sid"] ?? null);

  return function (req: any, res: any, next: any): void {
    let ip = pickIp(req, ipHeader);
    if (truncate && ip) {
      ip = ip.includes(":") ? truncateIPv6(ip) : truncateIPv4(ip);
    }
    const ctx: ServerTrackContext = {
      userId: getUserId(req) ?? null,
      anonymousId: getAnonymousId(req) ?? null,
      sessionId: getSessionId(req) ?? null,
      ip,
      ua: req.headers?.["user-agent"] ?? null,
      path: req.originalUrl ?? req.url ?? null,
      referrer: req.headers?.referer ?? req.headers?.referrer ?? null,
      locale: req.headers?.["accept-language"]?.split(",")[0] ?? null,
    };
    res.locals = res.locals ?? {};
    res.locals.trackCtx = ctx;
    next();
  };
}
