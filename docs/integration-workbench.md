# Integration — 25s-workbench (packaging-ai POC)

UmiJS 3 + React 17 + AntD. No login; user is anonymous. Backend: Express + better-sqlite3.

## 1. Add the submodule

```bash
cd 25s-workbench/macmini/poc/packaging-ai
git submodule add <track-sdk-repo-url> web/vendor/track-sdk
```

UmiJS uses webpack and reads `tsconfig.json` for aliases when `compilerOptions.paths` is set, but you also need to register the alias in `.umirc.ts`:

```ts
// .umirc.ts
import { defineConfig } from "umi";

export default defineConfig({
  alias: {
    "@track/sdk": require("path").resolve(__dirname, "web/vendor/track-sdk/src/web/index.ts"),
  },
  // ...
});
```

## 2. Front-end init — `web/src/app.tsx` (UmiJS runtime config)

```ts
import { track } from "@track/sdk";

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

UmiJS's history is a wrapper over the standard History API, so the SDK's `pushState`/`replaceState` monkey-patches catch every route change.

## 3. Anonymous identity

No login. The SDK's `anonymous_id` (UUID in localStorage `_aid`) is enough. If the same user later logs in (future), call `track.identify(userId)` then.

## 4. Business events

```ts
// MaterialUpload component, on success:
track("material_uploaded", { count: files.length, total_bytes: totalSize });

// Model picker:
track("model_selected", { model_id, entry: "local_edit" | "multi_angle" });

// Generation start/end:
track("generation_started", { task_type: "partial_edit", task_id });
track("generation_finished", { task_type: "partial_edit", task_id, duration_ms, success });

// Download button:
<button data-track="result_downloaded" data-track-task-id={taskId} data-track-format="png">
  下载
</button>

// Feedback dialog submit:
track("feedback_submitted", { task_id, rating, has_comment: !!comment });
```

## 5. Server-side events (rag-server)

The rag-server already has an `op_logs` table; we are **not** replacing it — `trackServer` writes to Umami in parallel.

```ts
// rag-server entry, near app.use(...) setup:
import { initServerTracker, trackMiddleware } from "@track/sdk/node";

initServerTracker({
  appId: "workbench",
  endpoint: process.env.TRACK_ENDPOINT!,
  websiteId: process.env.TRACK_WEBSITE_ID!,
});

app.use(trackMiddleware({ appId: "workbench" }));

// In the task-finished handler (where you currently call addLog):
import { trackServer } from "@track/sdk/node";
trackServer(
  "generation_finished",
  { task_type, task_id, duration_ms, success },
  res.locals.trackCtx,
);
```

## 6. Verify

1. Open `https://workbench.yourdomain.com` (or wherever the frontend is reachable through FRP/Nginx).
2. DevTools Network → POST to `https://t.yourdomain.com/m/c` returning `200`.
3. Umami → `workbench` website → Realtime panel.
4. Upload a material → in Umami Events panel, see `material_uploaded` within 30 seconds.
