# Integration — ai-game-training (沙盘训练)

React 18 + Vite + Wouter + Tailwind. **No login**; users identified only by URL `?token=xxx` + group id. Backend: Express + JSON file storage.

## 1. Add the submodule

```bash
cd ai-game-training
git submodule add <track-sdk-repo-url> client/vendor/track-sdk
```

`tsconfig.json` paths + `vite.config.ts` alias as in the main README.

## 2. Front-end init — `client/src/App.tsx`

```ts
import { track } from "@track/sdk";

track.init({
  appId: "gametrain",
  endpoint: import.meta.env.VITE_TRACK_ENDPOINT,
  websiteId: import.meta.env.VITE_TRACK_WEBSITE_ID,
  env: import.meta.env.MODE as "dev" | "prod",
});
```

## 3. Weak identity via group_id

When a group page first loads (e.g. `/group/play?token=xxx&group=g3`):

```ts
const params = new URLSearchParams(location.search);
const groupId = params.get("group");
const sessionId = params.get("session"); // if you carry it

if (groupId) {
  // "anon_" prefix marks this as not a real user; same group on different
  // devices will aggregate. Acceptable for sandbox training games.
  track.identify(`anon_${sessionId ?? "s"}_${groupId}`);
}
```

For the host (主控) and the big-screen view, you can skip `identify()` and rely on `anonymous_id`.

**Important**: never put the `token` itself into `event_props` (it's an auth secret). Use only `group_id` and `session_id`.

## 4. Business events

```ts
// HostControlPage — after a session is created:
track("session_created", { group_count: groups.length, round_count: rounds });

// GroupPlayPage — first mount:
track("group_joined", { group_id: groupId, session_id: sessionId });

// Decision submit handler:
track("round_decision_submitted", {
  round_no: round,
  group_id: groupId,
  late: submittedAfterDeadline,
});

// Big-screen tab switch:
track("screen_viewed", { view: "scoreboard" | "trend" | "map" });

// Session ended (host triggers):
track("session_ended", { duration_min, completed_rounds });
```

## 5. Server-side events — `server/index.ts`

Currently single-file Express; add at the top:

```ts
import { initServerTracker, trackMiddleware, trackServer } from "@track/sdk/node";

initServerTracker({
  appId: "gametrain",
  endpoint: process.env.TRACK_ENDPOINT!,
  websiteId: process.env.TRACK_WEBSITE_ID!,
});

app.use(trackMiddleware({
  appId: "gametrain",
  // No auth; pull a synthetic id from query if present.
  getUserId: (req) => {
    const g = req.query.group ?? req.body?.group;
    return g ? `anon_${g}` : null;
  },
}));

// In the round-submit handler:
app.post("/api/sessions/:id/rounds", async (req, res) => {
  await saveRound(...);
  trackServer("round_decision_submitted", {
    session_id: req.params.id,
    round_no: req.body.round,
    group_id: req.body.group,
  }, res.locals.trackCtx);
  res.json({ ok: true });
});
```

## 6. Verify

1. Host creates a session → Umami `gametrain` Realtime shows `session_created`.
2. Open a group URL in a separate browser → `group_joined` event with `group_id` filled in.
3. Submit a decision → `round_decision_submitted` from both the browser AND the server (compare `data.source: "server"` vs absent for client events).
4. Confirm no `token` value leaks into any event in Umami.
