# TraceHub

> 公共的埋点服务 · 多项目复用的用户行为采集与分析栈

Unified user-behavior tracking SDK shared across multiple projects. Backend is **self-hosted Umami v2** (private, on-prem, < 1 GB RAM); transport layer is pluggable so you can swap to PostHog later without changing business code.

- **Web SDK** (`@track/sdk` / `@track/sdk/web`): tiny TS module, < 5 KB gzipped, autoCapture for SPA routes + `[data-track]` clicks, offline queue, PII filter.
- **Node SDK** (`@track/sdk/node`): `trackServer()` + Express middleware for server-side events (so login/payment/job-completion don't get lost when a browser closes).
- **Deploy templates** (`deploy/`): docker-compose for Umami + Postgres, Nginx config with IP truncation and ad-blocker-resistant paths.

## Repo layout

```
track-sdk/
├── src/
│   ├── web/         # browser SDK
│   ├── node/        # server SDK + Express middleware
│   └── shared/      # event schema + name whitelist
├── deploy/
│   ├── umami/       # docker-compose.yml + .env.example
│   └── nginx/       # reverse-proxy + IP anon
└── docs/            # per-project integration guides
```

## Consume as a git submodule (recommended)

In each project:

```bash
git submodule add <track-sdk-repo-url> client/vendor/track-sdk
git commit -m "vendor: add track-sdk"
```

Then add a path alias in the project's `tsconfig.json`:

```jsonc
{
  "compilerOptions": {
    "paths": {
      "@track/sdk": ["client/vendor/track-sdk/src/web/index.ts"],
      "@track/sdk/node": ["client/vendor/track-sdk/src/node/index.ts"]
    }
  }
}
```

If your project uses Vite, also add it to `vite.config.ts`:

```ts
resolve: {
  alias: {
    "@track/sdk": fileURLToPath(new URL("./client/vendor/track-sdk/src/web/index.ts", import.meta.url)),
  },
},
```

Upgrade: `git submodule update --remote client/vendor/track-sdk && git commit`.

## Front-end usage

```ts
import { track } from "@track/sdk";

track.init({
  appId: "bookplm",                    // workbench | bookplm | gametrain | ...
  endpoint: "https://t.yourdomain.com/m/c",
  websiteId: import.meta.env.VITE_TRACK_WEBSITE_ID,
  env: import.meta.env.MODE as "dev" | "staging" | "prod",
  appVersion: import.meta.env.VITE_APP_VERSION,
  buildId: import.meta.env.VITE_BUILD_ID,
});

// When the user logs in:
track.identify(user.openId, { role: user.role });

// Custom events:
track("book_created", { template_id: "tpl_42", from: "template" });

// Auto-capture clicks via HTML attributes (no JS at the call site):
// <button data-track="book_export_clicked" data-track-format="pdf">Export</button>
```

### Auto-captured events (no configuration)

- `page_view` — fires on initial load and every SPA route change (`pushState`/`replaceState`/`popstate`).
- `page_leave` — fires on `visibilitychange=hidden` and `pagehide`, sent via `sendBeacon`.
- Click on `[data-track]` — uses `data-track` as event name and all `data-track-*` attrs as props.

### Privacy & opt-out

- `event_props` keys matching `email | phone | name | password | token | secret | …` are **silently dropped** (warn in `debug` mode).
- Respects `navigator.doNotTrack`.
- URL `?notrack=1` disables tracking for that session.
- `track.optOut()` / `track.optIn()` persist via localStorage.

### Reliability

- Batches at 100 ms / 10 events.
- `navigator.sendBeacon` first, `fetch keepalive` fallback.
- Failed payloads written to localStorage queue (200-item cap, FIFO), retried on next session.

## Server-side usage

```ts
import express from "express";
import { initServerTracker, trackServer, trackMiddleware } from "@track/sdk/node";

initServerTracker({
  appId: "bookplm",
  endpoint: "https://t.yourdomain.com/m/c",
  websiteId: process.env.TRACK_WEBSITE_ID!,
  env: "prod",
  appVersion: process.env.APP_VERSION,
});

const app = express();
app.use(trackMiddleware({ appId: "bookplm" }));

app.post("/api/books", async (req, res) => {
  const book = await createBook(req.body);
  trackServer("book_created", { template_id: book.templateId }, res.locals.trackCtx);
  res.json(book);
});
```

## Event model (cross-project, copy this into review docs)

| Field           | Source       | Description                                                  |
|-----------------|--------------|--------------------------------------------------------------|
| `app_id`        | `init()`     | `workbench` / `bookplm` / `gametrain` / new project names    |
| `anonymous_id`  | localStorage | UUID v4 in key `_aid`; regenerated on clear                  |
| `user_id`       | `identify()` | Business-side stable id; null until logged in                |
| `session_id`    | in-memory    | UUID v4; expires after 30 min idle                           |
| `session_seq`   | in-memory    | Per-session monotonic counter                                |
| `event_name`    | caller       | `verb_object` snake_case; must be in whitelist               |
| `event_props`   | caller       | ≤ 20 keys, values ≤ 200 chars, PII auto-dropped              |
| `context.*`     | auto         | url/path/referrer/utm/screen/viewport/locale/tz/ua_brief/... |
| `ts`            | auto         | Client wallclock ms                                          |

Whitelist lives in [`src/shared/events.ts`](src/shared/events.ts) — extend it via PR when adding new events.

## Distribution: who reads what

| Audience | Doc | Purpose |
|---|---|---|
| **You (the owner)** | This README | Bird's-eye view |
| **Ops AI / sysadmin** | [`deploy/RUNBOOK.md`](deploy/RUNBOOK.md) | Step-by-step VPS deployment (~30 min). Self-contained. |
| **Each project developer** | [`docs/DEVELOPER-ONBOARDING.md`](docs/DEVELOPER-ONBOARDING.md) | Single task-list doc that covers all three projects. |

Project-specific deep-dives (referenced from the onboarding doc):
- [book-PLM (React + Vite + Wouter + login)](docs/integration-bookplm.md)
- [25s-workbench (UmiJS + React 17, no login)](docs/integration-workbench.md)
- [ai-game-training (React + Vite + Wouter, group token only)](docs/integration-gametrain.md)

## Analytics consumption

Two endpoints into the data:

1. **Umami built-in dashboard** at `https://<TRACK_DOMAIN>/` — PV / UV / events / basic funnels. Good for daily glance.
2. **Direct Postgres + Metabase** — connect Metabase to the Umami Postgres and query the [`events_wide`](deploy/sql/events_view.sql) view (a flattened wide view created during deploy). Each row is one atomic event with `app_id`, `user_id`, `event_name`, `url_path`, plus a `props` JSONB column for business attributes. The ops team will send you the connection details.

Example Metabase query — "7-day funnel for bookplm: book_created → book_exported":

```sql
WITH events AS (
  SELECT user_id, event_name, ts
  FROM events_wide
  WHERE app_id = 'bookplm' AND ts > now() - interval '7 days'
)
SELECT
  count(DISTINCT user_id) FILTER (WHERE event_name = 'book_created')   AS created,
  count(DISTINCT user_id) FILTER (WHERE event_name = 'book_exported')  AS exported
FROM events;
```
