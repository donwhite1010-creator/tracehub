# Integration — book-PLM-1.0

React 19 + Vite + Wouter + tRPC + Drizzle/MySQL. **Has full login** via OAuth/Manus; `ctx.user` is available everywhere.

## 1. Add the submodule

```bash
cd book-PLM-1.0
git submodule add <track-sdk-repo-url> client/vendor/track-sdk
```

Add to `tsconfig.json` (find the existing `paths` block):

```jsonc
"paths": {
  "@track/sdk": ["client/vendor/track-sdk/src/web/index.ts"],
  "@track/sdk/node": ["client/vendor/track-sdk/src/node/index.ts"]
}
```

Add to `vite.config.ts` alias section.

## 2. Front-end init — `client/src/main.tsx`

Add **before** the tRPC client is created:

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

In `.env`:

```
VITE_TRACK_ENDPOINT=https://t.yourdomain.com/m/c
VITE_TRACK_WEBSITE_ID=<the website id from Umami for bookplm>
VITE_APP_VERSION=$npm_package_version
```

## 3. Identify on login

Wherever the app first reads `auth.me` (likely a top-level `useEffect` or a `useAuth` hook):

```ts
import { track } from "@track/sdk";

useEffect(() => {
  if (user?.openId) {
    track.identify(user.openId, { role: user.role });
  }
}, [user?.openId]);
```

## 4. Business events (front-end)

```ts
// In NewBookPage submit handler:
track("book_created", { template_id: templateId, from: "template" });

// In WorkspacePage when a generation completes (client-known):
track("generation_job_finished", { column_id, cell_count, duration_ms, success: true });

// Export button:
<Button data-track="book_exported" data-track-format="docx" onClick={onExport}>...</Button>
```

## 5. Server-side events — `server/_core/`

Where Express is bootstrapped:

```ts
import { initServerTracker, trackMiddleware } from "@track/sdk/node";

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

For tRPC procedures, build a small helper that reads `ctx.user`:

```ts
import { trackServer } from "@track/sdk/node";

export function trackProc(name: string, props: Record<string, any>, ctx: TRPCContext) {
  return trackServer(name, props, {
    userId: ctx.user?.openId ?? null,
    sessionId: null,
    anonymousId: null,
    path: null,
  });
}

// Inside a procedure resolver:
trackProc("login_success", { provider: "manus" }, ctx);
trackProc("generation_job_finished", { job_id, success }, ctx);
trackProc("book_exported", { format, page_count }, ctx);
```

## 6. Verify

1. Open the prod URL in a fresh incognito window.
2. Watch DevTools Network → should see POST `https://t.yourdomain.com/m/c` returning `200`.
3. In Umami → `bookplm` website → Realtime panel: see your session.
4. Log in. The next event in Umami should have `user_id` filled in.
