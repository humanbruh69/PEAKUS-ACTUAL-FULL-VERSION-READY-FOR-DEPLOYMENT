# PEAKUS: focus-stats sync rewrite

## What was wrong (confirmed in the code)

Your stats were stored three times: a `history.sessions` array on `users/{uid}`, a daily-totals map at `pomodoro.focusStats`, and an additive Bounty counter on `publicProfiles/{uid}`. All three were synced with merge rules that either lost data or inflated it.

| # | Symptom | Cause (original file:line) |
|---|---|---|
| 1 | **95h 23m on Dec 4, 100h jumped to 353h** | `src/lib/store.ts:240-241` `normHistory()` recomputed `ms = end - start` whenever a session had no `runs`. Partial, reset and skipped sessions use `start = sessionStartedAt` (`App.tsx:3718`, `3881`), and that start survives pauses (`App.tsx:3685`). So a 20-minute session that sat paused for 4 days became 95h after the next reload. The "fix" then made it permanent: `offlineSyncOutbox.ts:356-368` `pickRicherSession()` keeps the **longer** copy, and `mergeFocusStats()` (`:437-510`) max-merges and backfills from those sessions, so the inflated value was pushed back to the cloud and spread to every device. Reproduced in a test: 20 min becomes 95.38h, all on Dec 4. |
| 2 | **Hours vanish or reappear** | `cloudSync.ts:372-377` and `:583` write the **whole** `history.sessions` array from the device cache with `setDoc(..., {merge:true})`. Firestore replaces arrays wholesale, so the last device to write wins. `shouldApplyRemoteDomain()` (`cloudSync.ts:188-198`) drops snapshots that arrive during a write or the 500 ms cooldown after it, so a device could miss the other device's write and later push a stale array over it. |
| 3 | **Infinite-mode sessions never reach the cloud** | Infinite sessions carry `runs: [[a,b],...]` (`App.tsx:1910`, `2961`). Firestore does not allow nested arrays, so every `history` write that contained one throws (verified against the Firebase SDK). The whole patch fails, including `timer` and `pomodoro`. From then on, that device's sessions existed only in localStorage. |
| 4 | **Sign-out or a token blip loses unsynced sessions** | `onAuthStateChanged(null)` calls `clearLocalDeviceWorkspace()` (`App.tsx:1233`, `1262`). That clears the sessions and the offline outbox (`cloudSync.ts:476`, `484`). |
| 5 | **"An hour moved from yesterday to today"** | When a timer expired while the app was closed, `handleSegmentEnd()` logged it with `end = now` at reopen time (`App.tsx:2501`, called from `:3469`), not at the time it actually finished. |
| 6 | **Bounty inflated and can't come down** | Earns were **added** in a transaction (`bountySync.ts` `earnBountyInFirestore`). On any error after the commit, the app also queued an offline earn (`App.tsx:1800-1818`), and `reconcileOfflineBountyInFirestore` replays it with no idempotency key, so the earn is counted twice. The seed is `hours * 1,000,000` (`bountyEngine.ts:95-99`), computed from inflated hours. `bountySync.ts:63` ratchets hours with `Math.max`. The rules (`firestore.rules:162`) forbid `peakBounty` ever going down. |
| 7 | Daily totals were last-write-wins | `pomodoro.focusStats` was incremented locally (`App.tsx:1929`, `2530`) and pushed as a deep-merged map, so a device with an older cache could overwrite a day. |

Your hypothesis was partly right. The pre-"fix" version used last-write-wins with no pull before push. The "fix" did not add totals together directly. It used max-merge plus "longer session wins", and that locked in the durations inflated by `normHistory()`. The Bounty was the one part that really was additive and replayable.

## What changed

**New: an append-only session log is now the only source of truth**
- `src/lib/sessionLog.ts` is pure and deterministic:
  - validation: `ms <= end - start`, `ms <= 24h`, no sessions in the future;
  - `repairSession()` never increases a duration;
  - `resolveSessions()` removes overlaps and duplicates, so time is counted once and every device computes the same result;
  - `splitSessionByDay()` splits sessions at midnight, so a day can never exceed 24h.
- `src/lib/sessionSync.ts` (`SessionSyncEngine`):
  - local cache and offline queue in localStorage, per user (`peakus.sessionlog.v2.<uid>`);
  - each session gets a client ID and a `deviceId`;
  - **pull first** (server reads, epoch check, then sessions changed since the cursor), **then** push only the queued records;
  - idempotent upsert by session ID;
  - deletions are tombstones;
  - a reset epoch makes stale devices drop their cache, so they can't resurrect wiped stats.
- `src/lib/sessionSyncFirestore.ts` stores each session as its own document at `users/{uid}/sessions/{id}`:
  - `runs` are stored as `runsFlat` (no nested arrays);
  - `syncedAt` is a server timestamp and drives incremental pulls and the live listener.

**Everything is derived from sessions**
- Today, Week, Month, All Time, streaks, daily average, heatmap, chart, level and **Bounty** are all derived from sessions.
- `deriveBountyRecord()` in `bountyEngine.ts` replays the existing earn, streak-bonus, decay and weekly-freeze rules day by day.
- Updated to split days at midnight: `statsEngine.ts`, `levelEngine.ts`, `FocusAnalyticsGraph.tsx`.

**Removed or neutralised**
- `history` and `pomodoro.focusStats` are never written to the cloud again (`cloudSync.ts`).
- `mergeFocusSessions`, `mergeFocusStats` and `planOfflineReconnectFlush`, plus the bounty queue in `offlineSyncOutbox.ts`.
- The Bounty earn, seed and reconcile transactions in `bountySync.ts`. `syncMyPublicProfile` now publishes the derived Bounty.
- `store.ts` `normHistory` no longer inflates `ms`.

**App.tsx**
- `commitSessions` now appends new sessions to the log and turns removed ones into tombstones.
- Sign-in attaches the log, then pulls, then pushes.
- Sign-out keeps sessions that were never uploaded.
- The user doc's `statsEpoch` triggers a cache reset.
- Expired timers are logged at their real end time, and a guard stops a segment from being logged twice.
- The Bounty is a `useMemo` over sessions.

**Not changed:** the UI, settings, tasks, todos, notes, rooms and the CLI. `dopamine` XP and combo counters are a separate system and still last-write-wins.

**`firestore.rules`**
- New `users/{uid}/sessions/{id}` rules: owner only; field whitelist; `ms <= end-start`; `ms <= 24h`; no future sessions; `syncedAt == request.time`.
- An update may only change `deleted`, `deletedAt` and `syncedAt`, so re-uploads are no-ops. Un-deleting and hard deletes are not allowed.
- On `users/{uid}`, clients can no longer change `history`, `pomodoro.focusStats`, `statsEpoch` or `statsResetAt`. This also stops older cached app versions from overwriting stats.
- On `publicProfiles`, the Bounty may now go down (it is derived); `bounty >= 60% of peak` is still enforced.
- Also added `firebase.json`, which points at your named database `ai-studio-peakus-369602d8-…`.

## Tests run
- `npm run lint` (tsc) is clean. `npm run build` (vite) succeeds.
- Unit tests: 242/242 pass in IST, UTC and New York time zones (`npx tsx --test src/lib/*.test.ts`). They include 10 new tests in `sessionSync.test.ts`:
  - a duplicate push or a lost ack is counted once;
  - an empty cache never wipes the cloud;
  - nothing is pushed before a pull;
  - two offline devices converge;
  - overlapping or duplicate time counts once and days are ≤ 24h;
  - validation;
  - regression: the 95h paused session stays 20 min;
  - tombstones sync;
  - an epoch reset drops stale data;
  - the Bounty is deterministic.
- Firestore emulator:
  - 21/21 security-rule checks pass (`emulator-tests/rules.test.mjs`);
  - 7/7 end-to-end sync checks pass using the real Firestore adapter (`emulator-tests/session-sync.e2e.ts`).
- Migration planner: 4/4 tests (`migration/plan.test.ts`).
- Browser smoke test of the production build: it loads with no console errors, a finished session goes into the log, and the Bounty toast shows +841,667 ฿ for 50 minutes.

## Deploy steps (in this order, back to back)

1. **Back up first.** Even a dry run of the migration writes a JSON backup of every user it touches (step 3).
2. **Deploy the rules.** This blocks old app versions from overwriting stats.
   - Console: Firebase console, then Firestore, select the database `ai-studio-peakus-369602d8-503f-4afc-b89a-900964fc6d37`, open **Rules**, paste `firestore.rules`, and click Publish.
   - Or CLI: `npm i -g firebase-tools && firebase login && firebase deploy --only firestore:rules --project yielding-chalice-5bvhw` (this uses `firebase.json`).
3. **Run the migration** (next section). Do the dry run first and read the report.
4. **Deploy the new app code.**
   - **GitHub:** unzip, then `git add -A && git commit -m "Append-only session log; stats derived from sessions" && git push`. AI Studio Build can import from or sync with that GitHub repo.
   - **AI Studio:** AI Studio has no "upload a ZIP" button. Push to GitHub and use AI Studio's GitHub sync or import. Or replace the changed files one by one in the AI Studio code editor; the list is under "Files" below. Then redeploy (Cloud Run "Deploy app" in AI Studio).
   - **Build:** `npm install && npm run build`. Note: `npm install` already fails before this change with an ERESOLVE peer conflict (vite 8 wants esbuild ^0.27, package.json pins ^0.25). `bun install` (bun.lock) or `npm install --legacy-peer-deps` works.
5. Ask users to reload the app once. The PWA auto-updates (`skipWaiting`), and old cached versions are blocked by the rules from step 2.

## Migration (`migration/`)

```
cd migration && npm install
export GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json   # Firebase console → Project settings → Service accounts → Generate key
TZ=Asia/Kolkata npx tsx migrate-stats.ts --mode=inspect                 # what is in the DB now (never writes)
TZ=Asia/Kolkata npx tsx migrate-stats.ts --mode=reset                   # DRY RUN of the reset
TZ=Asia/Kolkata npx tsx migrate-stats.ts --mode=reset --apply           # do it
```

- **What data exists:**
  - per-session records exist in the legacy array `users/{uid}.history.sessions`;
  - totals exist in `pomodoro.focusStats` and `publicProfiles`.
  - So you can either **reset** or **rebuild**.
- **`--mode=reset`** (what you asked for):
  - deletes `users/{uid}/sessions/*`;
  - removes `history` and `pomodoro.focusStats`;
  - resets `publicProfiles` stats (Bounty 100,000 / Rookie / Lv 1 / 0h / streak 0) and `dopamine.completedSessions`;
  - bumps `statsEpoch`.
  - Accounts, settings, tasks, todos, notes, presets, links, rooms and memories are kept.
- **`--mode=rebuild`** is the alternative if you'd rather keep real history:
  - imports the legacy sessions with durations repaired (`ms ≤ end-start`, ≤ 24h), overlaps and duplicates counted once, and every stat recomputed.
  - `--drop-impossible` also drops sessions without run data longer than `--max-session-hours` (default 10), and every session on any day over `--max-day-hours` (default 16).
  - **Caveat:** inflated sessions in the cloud already have `ms == end-start`, so rebuild can't tell a real 3h session from an inflated one without `--drop-impossible`.
- **Flags:**
  - `--uid=<uid>` limits the run to one user. Try it on your own account first.
  - It is a dry run unless you pass `--apply`.
  - A backup JSON for every user is always written to `./backup-<timestamp>/`.
  - Set `TZ` to your users' time zone; daily limits use local days.
- After `--apply`, every device running the new app sees the new `statsEpoch` and discards its old local stats.

## Files
- New:
  - `src/lib/sessionLog.ts`, `src/lib/sessionSync.ts`, `src/lib/sessionSyncFirestore.ts`, `src/lib/sessionSync.test.ts`
  - `migration/*`, `emulator-tests/*`, `firebase.json`
- Changed:
  - `src/App.tsx`, `src/lib/cloudSync.ts`, `src/lib/store.ts`, `src/lib/statsEngine.ts`, `src/lib/levelEngine.ts`
  - `src/lib/bountyEngine.ts`, `src/lib/bountySync.ts`, `src/lib/userProfileSync.ts`, `src/lib/offlineSyncOutbox.ts`, `src/lib/offlineSyncOutbox.test.ts`
  - `src/components/FocusAnalyticsGraph.tsx`, `firestore.rules`, `tsconfig.json`

## Known limits
- The local session cache uses localStorage, as the app already did; roughly 10k sessions fit. IndexedDB would be the next step if that ever matters.
- The leaderboard Bounty is computed on the client. The rules check consistency but can't stop a user from writing a fake value. Only a Cloud Function can make it tamper-proof.
