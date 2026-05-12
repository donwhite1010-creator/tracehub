# Developer Onboarding — Integrating track-sdk into your project

> Audience: a developer (or coding AI) responsible for **one** of the three
> projects below. This doc is a **task list**, not a tutorial. Each step is
> small and verifiable.
>
> Expected time: **~30 minutes** per project, including local verification.

---

## 0. Prerequisites you must have before you start

Get these from the project owner. **Do not invent values.** If anything is
missing, stop and ask.

| Name | Format | How to get it |
|---|---|---|
| `TRACK_ENDPOINT` | `https://t.<yourdomain>/m/c` | From the ops team, after they deploy the Umami stack |
| `TRACK_WEBSITE_ID` | UUID, e.g. `8f2a...` | From the ops team — there is one per project: `workbench` / `bookplm` / `gametrain` |
| Your project's repo URL | git URL | The repo you'll modify |
| track-sdk repo URL | git URL | The shared SDK repo — owner will give you this |

Once you have both URLs and the two env values, proceed.

---

## 1. Identify which project you're working on

Find your project in the table and **only follow that project's task list later**.

| Project name | App ID (canonical) | Stack | Login? | Identity source |
|---|---|---|---|---|
| `25s-workbench/macmini` (packaging-ai POC) | `workbench` | UmiJS 3 + React 17 + AntD + Express | No (POC) | `anonymous_id` only |
| `book-PLM-1.0` (AI 组稿 Co-pilot) | `bookplm` | React 19 + Vite + Wouter + tRPC + Drizzle + MySQL | Yes, OAuth (Manus) | `ctx.user.openId` |
| `ai-game-training` (沙盘训练) | `gametrain` | React 18 + Vite + Wouter + Express + JSON files | No | `anon_${sessionId}_${groupId}` (weak) |

---

## 2. Add track-sdk as a git submodule

In your project root:

```bash
# Path convention: client/vendor/track-sdk  (works for all three projects)
git submodule add <TRACK_SDK_REPO_URL> client/vendor/track-sdk
git submodule update --init --recursive

# Commit the submodule pointer
git add .gitmodules client/vendor/track-sdk
git commit -m "vendor: add track-sdk for analytics"
```

**Future SDK upgrades**:

```bash
git submodule update --remote client/vendor/track-sdk
git commit -am "vendor: bump track-sdk"
```

---

## 3. Wire up the path alias

You need `@track/sdk` to resolve to `client/vendor/track-sdk/src/web/index.ts`.

### 3a. `tsconfig.json` — add inside `compilerOptions.paths`:

```jsonc
{
  "compilerOptions": {
    "paths": {
      // ...your existing paths...
      "@track/sdk": ["./client/vendor/track-sdk/src/web/index.ts"],
      "@track/sdk/node": ["./client/vendor/track-sdk/src/node/index.ts"]
    }
  }
}
```

### 3b. Wire up the bundler:

**If you use Vite** (book-PLM, ai-game-training), in `vite.config.ts`:

```ts
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@track/sdk": fileURLToPath(new URL("./client/vendor/track-sdk/src/web/index.ts", import.meta.url)),
    },
  },
  // ... rest of your config
});
```

**If you use UmiJS** (workbench), in `.umirc.ts`:

```ts
import { defineConfig } from "umi";
import path from "path";

export default defineConfig({
  alias: {
    "@track/sdk": path.resolve(__dirname, "web/vendor/track-sdk/src/web/index.ts"),
  },
  // ... rest of your config
});
```

### 3c. Verify the alias resolves:

```bash
# In your project root:
pnpm typecheck  # or `npm run typecheck` / `tsc --noEmit`
```

If you see `Cannot find module '@track/sdk'`, the alias isn't wired. Fix
before moving on.

---

## 4. Add env vars

In your project's `.env` (or `.env.local`):

```bash
VITE_TRACK_ENDPOINT=https://t.yourdomain.com/m/c        # from the owner
VITE_TRACK_WEBSITE_ID=00000000-0000-0000-0000-000000000000  # from the owner
VITE_APP_VERSION=$npm_package_version
```

For UmiJS (workbench), use `process.env.TRACK_ENDPOINT` instead of
`import.meta.env.VITE_TRACK_ENDPOINT`. Adjust the prefix per your framework's
convention.

Add the same keys (without values) to `.env.example` and commit that file so
other devs know what's needed.

---

## 5. Initialize the SDK — the **one** place where you call `track.init()`

Choose your project below and add **exactly** the snippet shown. Place it at
the top of the file, before any other app code.

### Project A — `workbench` (UmiJS 3)

File: `25s-workbench/macmini/poc/packaging-ai/web/src/app.tsx`

```ts
import { track } from "@track/sdk";

// UmiJS runtime: export `render` to gate the initial render on init.
export function render(oldRender: () => void) {
  track.init({
    appId: "workbench",
    endpoint: process.env.TRACK_ENDPOINT!,
    websiteId: process.env.TRACK_WEBSITE_ID!,
    env: process.env.NODE_ENV === "production" ? "prod" : "dev",
  });
  oldRender();
}
```

### Project B — `bookplm` (Vite + Wouter)

File: `book-PLM-1.0/client/src/main.tsx`

Add the import + init at the very top, **before** creating the tRPC client
or rendering React:

```ts
import { track } from "@track/sdk";

track.init({
  appId: "bookplm",
  endpoint: import.meta.env.VITE_TRACK_ENDPOINT,
  websiteId: import.meta.env.VITE_TRACK_WEBSITE_ID,
  env: import.meta.env.MODE as "dev" | "prod",
  appVersion: import.meta.env.VITE_APP_VERSION,
});
```

### Project C — `gametrain` (Vite + Wouter)

File: `ai-game-training/client/src/App.tsx`

At the top of the module (before the component definition):

```ts
import { track } from "@track/sdk";

track.init({
  appId: "gametrain",
  endpoint: import.meta.env.VITE_TRACK_ENDPOINT,
  websiteId: import.meta.env.VITE_TRACK_WEBSITE_ID,
  env: import.meta.env.MODE as "dev" | "prod",
});
```

---

## 6. Identify users

Project A (workbench): **SKIP** — no login.

Project B (bookplm): wherever you first have `ctx.user`. A typical spot is a
top-level `useAuth` consumer:

```ts
import { useEffect } from "react";
import { track } from "@track/sdk";

useEffect(() => {
  if (user?.openId) {
    track.identify(user.openId, { role: user.role });
  } else {
    track.reset();
  }
}, [user?.openId]);
```

Project C (gametrain): when a group page mounts:

```ts
import { useEffect } from "react";
import { track } from "@track/sdk";

useEffect(() => {
  const sp = new URLSearchParams(location.search);
  const groupId = sp.get("group");
  const sessionId = sp.get("session");
  if (groupId) {
    // Never put `token` in identify or props — it's a secret.
    track.identify(`anon_${sessionId ?? "s"}_${groupId}`);
  }
}, []);
```

---

## 7. Emit business events

Each project gets ~5 named business events. Both methods below work — pick
whichever fits the call site.

### 7a. Imperative (use in handlers, effects, etc.)

```ts
import { track } from "@track/sdk";

// example: after a successful API call
track("book_created", { template_id: "tpl_42", from: "template" });
```

### 7b. Declarative (HTML, zero JS at the call site)

Add `data-track="<event_name>"` and any `data-track-<prop>` you want as
event props:

```tsx
<button
  data-track="book_exported"
  data-track-format="pdf"
  data-track-page-count={pages.length}
  onClick={handleExport}
>
  Export
</button>
```

The SDK auto-captures these via a single document-level click listener.

### 7c. Required event list per project (minimum bar)

| Project | Events you MUST emit |
|---|---|
| **workbench** | `material_uploaded` (count, total_bytes) · `model_selected` (model_id, entry) · `generation_started` / `generation_finished` (task_type, duration_ms, success) · `result_downloaded` (task_id, format) · `feedback_submitted` (rating, has_comment) |
| **bookplm** | `book_created` (template_id, from) · `kb_attached` (kb_count) · `generation_job_started` / `generation_job_finished` (column_id, cell_count, duration_ms, success) · `review_action` (action, cell_id) · `book_exported` (format, page_count) |
| **gametrain** | `session_created` (group_count, round_count) · `group_joined` (group_id, session_id) · `round_decision_submitted` (round_no, group_id, late) · `screen_viewed` (view) · `session_ended` (duration_min, completed_rounds) |

**Naming rules** (or PRs will be rejected):

- snake_case, `verb_object` (e.g. `book_exported` not `exportBook`).
- ≤ 20 props per event, string values ≤ 200 chars.
- Never put PII (`email`, `phone`, `password`, `token`, …) in props — the SDK
  will drop them, but cleaner not to put them there at all.

---

## 8. (Project B & A only) Server-side events for critical flows

Frontend events get lost when users close tabs or block-list us. For
truly critical state transitions, **also** emit from the server. Skip this if
your project doesn't have a Node backend you control.

### bookplm server (Express + tRPC)

File: `book-PLM-1.0/server/_core/index.ts` (or wherever Express bootstraps).

```ts
import { initServerTracker, trackMiddleware, trackServer } from "@track/sdk/node";

initServerTracker({
  appId: "bookplm",
  endpoint: process.env.TRACK_ENDPOINT!,
  websiteId: process.env.TRACK_WEBSITE_ID!,
  env: process.env.NODE_ENV as "prod" | "staging" | "dev",
});

app.use(trackMiddleware({
  appId: "bookplm",
  getUserId: (req) => req.user?.openId ?? null,
}));
```

Then in tRPC procedures or route handlers, after the action succeeds:

```ts
trackServer("book_exported",
  { format, page_count },
  res.locals.trackCtx,           // Express route
);

// In a tRPC procedure (no res.locals):
trackServer("login_success",
  { provider: "manus" },
  { userId: ctx.user?.openId ?? null, sessionId: null, anonymousId: null, path: null },
);
```

**Critical events that MUST come from the server** (browser-side ones are
informational):

- `login_success` — OAuth callback handler
- `generation_job_finished` — worker completion (browser may have closed)
- `book_exported` — export endpoint

### workbench server (Express + better-sqlite3)

File: `25s-workbench/macmini/rag-server/index.ts` (or its top-level).

Same `initServerTracker` + `trackMiddleware` pattern. The single critical
server-side event is `generation_finished` — call it from the place that
currently calls `addLog('task_done', ...)`.

---

## 9. Local verification (DO NOT SKIP)

Start your dev server:

```bash
pnpm dev   # or your usual command
```

In a browser:

1. Open the app at `http://localhost:<port>`.
2. Open DevTools → **Network** tab → filter by `m/c`.
3. You should see one `POST https://t.yourdomain.com/m/c` returning `200`
   within a couple of seconds of page load (the `page_view` event).
4. Navigate between routes — each route change fires another `m/c` request.
5. Click a button with `data-track` — see another `m/c` request with the
   custom event name in the request body.
6. (Project B only) Log in — see an `identify` event, and all subsequent
   events have `user_id` filled in (inspect the request body).

If any of (1)–(6) fails, **stop and debug** — see the troubleshooting table
at the bottom of this doc.

---

## 10. Ship to production

Add the env vars to your prod deploy:

- `VITE_TRACK_ENDPOINT`
- `VITE_TRACK_WEBSITE_ID`
- (server) `TRACK_ENDPOINT`, `TRACK_WEBSITE_ID`

Deploy. Then have the owner open the Umami dashboard and confirm Realtime
sees traffic. **Mark the integration task complete only after the owner
confirms.**

---

## 11. Hand-off message (paste into PR / chat when done)

```
✅ <project-name> integrated with track-sdk
✅ Submodule pinned at <commit-sha>
✅ Init: <file:line>
✅ Identify: <file:line>  (or N/A — no login)
✅ Business events emitted: <list>
✅ Server-side events emitted: <list>  (or N/A — no backend)
✅ Local verification: PASS (DevTools shows POST .../m/c → 200)
⏳ Awaiting owner's prod verification in Umami dashboard.
```

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `Cannot find module '@track/sdk'` | Path alias not wired | Re-check step 3 — both `tsconfig.json` AND the bundler config need the alias |
| `track.init() must be called first` warning in console | `track(...)` called before `init` | Move `track.init()` to the top of your entry file |
| No `m/c` requests in DevTools | CORS error, or `VITE_TRACK_ENDPOINT` unset | Check the console for CORS errors; verify env vars loaded with `console.log(import.meta.env)` |
| `m/c` returns 400 | Wrong `websiteId`, or malformed payload | Double-check `VITE_TRACK_WEBSITE_ID` against what the owner sent |
| `m/c` returns 403 / blocked | An ad-blocker (uBlock / AdGuard) | Test in incognito with extensions disabled; if even then it's blocked, the SDK endpoint path likely got renamed — coordinate with ops |
| Events arrive but `user_id` is empty | `track.identify()` never called, or called before `track.init()` | Check the order; identify must come AFTER init |
| Server events not appearing | `initServerTracker()` not called, or the queue file is unwritable | Check server logs for `[track-server]` warnings |
| Strict-mode duplicate events in dev | React 18 strict mode double-mounts effects | Harmless in dev; will not happen in prod. If it bothers you, gate the `identify` call with a ref. |

---

## Reference

- Repo: [`track-sdk`](.) — root of this SDK
- Schema (event fields, whitelist): [`src/shared/`](../src/shared/)
- Web SDK source: [`src/web/`](../src/web/)
- Node SDK source: [`src/node/`](../src/node/)
- Per-project deep-dives:
  [bookplm](integration-bookplm.md) ·
  [workbench](integration-workbench.md) ·
  [gametrain](integration-gametrain.md)
