# Prompt for Google AI Studio (paste everything below the line)

Tip: the most reliable route is to import the finished fix (the ZIP / GitHub push) instead of regenerating it. If you prefer AI Studio to make the change itself, paste this prompt, ideally one PART at a time, and run `npm run lint` + check the app after each part.

---

You are fixing the focus-stats sync bug in this PEAKUS codebase (React + Vite + Firebase Auth + Firestore, named database from `firebase-applet-config.json`). Do NOT change any UI, styling, text, settings, tasks, todos, notes, rooms, music or CLI behaviour. Only change the stats storage/sync layer described here. Do not invent new features.

## The confirmed root causes (fix ALL of them)

1. `src/lib/store.ts` → `normHistory()`: `if (!runs.length) runs = [[start, end]]; const ms = runs.reduce(...)` recomputes `ms = end - start`. Partial/reset/skipped sessions are created in `src/App.tsx` (`saveElapsedFocusBeforeReset`, `executeSkipTimer`) with `start = cur.sessionStartedAt`, which survives pauses, so a 20‑minute session paused for days becomes 95h after reload. Fix: keep the stored `ms`, clamp it to `min(ms, end - start, sum(runs), 24h)`, never increase it.
2. `src/lib/offlineSyncOutbox.ts` → `pickRicherSession()` (keeps the LONGER duplicate) and `mergeFocusStats()` (max-merge + backfill) spread inflated values to the cloud. Delete `mergeFocusSessions`, `pickRicherSession`, `mergeFocusStats`, `planOfflineReconnectFlush`, `queueOfflineBountyEarn`, `clearProcessedOfflineBountyEarns`, and stop counting `pendingBountyEarns`/`history` in `getUserOutboxPendingCount`.
3. `src/lib/cloudSync.ts` → `buildCloudDomainPatch()` / `pushCloudDomains()` / `pushAllToCloud()` write the WHOLE `history.sessions` array from the device cache with `setDoc(userRef, payload, { merge: true })` (arrays are replaced → last device wins), plus `pomodoro.focusStats` daily totals. Infinite-mode sessions contain `runs: [[a,b]]` (nested arrays), which Firestore rejects, so those writes fail entirely. Stop writing `history` and `pomodoro.focusStats` completely; strip `focusStats` from any `pomodoro` patch; remove `history`/`focusStats` from `initializeNewUserCloud()`; in `subscribeToCloud()` stop calling `onHistory` and instead call a new `onStatsEpoch({epoch: statsEpoch, resetAt: statsResetAt})` handler from the user doc.
4. `src/App.tsx` → `onAuthStateChanged(null)` calls `clearLocalDeviceWorkspace()` which deletes unsynced sessions and the outbox. Sessions that were never uploaded must survive sign-out.
5. `src/App.tsx` → `handleSegmentEnd(prevPhase, durationMs)` logs `start: now - durationMs, end: now`; when the timer expired while the app was closed this moves time to the wrong day. Add a third param `endedAt` and pass `cur.targetEndTime` from the tick loop; use it as the session end when it is in the past. Also guard the tick so one segment (`phase:targetEndTime`) can only be logged once.
6. Bounty: `src/lib/bountySync.ts` `earnBountyInFirestore` / `reconcileOfflineBountyInFirestore` ADD earnings to a stored counter (double counted when replayed after a lost ack), `seedAndDecayBountyInFirestore` seeds from `hours * 1,000,000` and ratchets `rawFocusHours` with `Math.max`, and `firestore.rules` forbids `peakBounty` from decreasing. Remove those three functions (keep `fetchMostWantedLeaderboard`).

## PART 1 — new pure module `src/lib/sessionLog.ts`
- `SessionRecord` = existing `Session` + `v: 2`, `deviceId`, `createdAt`, `deleted?`, `deletedAt?`.
- `validateSessionForWrite(s, now)`: id matches `^[a-zA-Z0-9_-]{1,128}$`; kind `focus|break`; `end >= start > 0`; `0 <= ms <= end - start`; `ms <= 24h`; `end <= now + 10min`; runs (if any) inside [start,end].
- `repairSession(raw)`: normalise, never increase ms.
- `effectiveIntervals(s)`: `runs` if present, else `[[end - ms, end]]` (pauses before the end don't count).
- `resolveSessions(records, now)`: drop tombstones, repair, dedupe by id, then sweep all intervals in time order and count already-covered time only once (overlaps/duplicates with different ids count once). Deterministic: same set of records ⇒ same result on every device. Return validated sessions + issues.
- `splitSessionByDay(s)` (split at local midnight) and `msByDay(sessions)` (each day capped at 24h).
- `clipNewSessionAgainst(newSession, existing)`: clip a new session so it never overlaps logged time.

## PART 2 — `src/lib/sessionSync.ts` + `src/lib/sessionSyncFirestore.ts`
- Firestore layout: one document per session at `users/{uid}/sessions/{sessionId}`. Store `runs` as a flat list `runsFlat` (no nested arrays). Every write sets `syncedAt: serverTimestamp()` and `userId: uid`.
- `SessionSyncEngine` with injectable storage + remote (so it is unit-testable):
  - local cache per user in localStorage key `peakus.sessionlog.v2.<uid>`: `{ epoch, records, pending, cursor }`; a stable `deviceId` in `peakus.device_id` (crypto.randomUUID).
  - `attach(uid)` loads only that user's cache; `detach()` keeps only never-uploaded records.
  - `append(session)`: validate, clip overlaps, store locally, add to `pending`, schedule sync. Appending an existing id is a no-op.
  - `remove(ids)`: tombstone (`deleted: true`), add to pending.
  - `sync()` (serialised): if offline do nothing. Otherwise FIRST pull — `getDocFromServer(users/{uid})` for `statsEpoch`/`statsResetAt`, then `getDocsFromServer` of sessions with `syncedAt >= cursor - 2min` (or all when cursor is null) — merge as a pure union by id where a tombstone always wins. ONLY AFTER a successful pull, upload the `pending` records with `writeBatch().set(doc(id), record)` (idempotent upsert), 400 per batch; on `permission-denied` retry one by one and drop permanently rejected ids. NEVER upload the whole cache, never write totals.
  - Epoch: if the server `statsEpoch` differs from the cached one, drop the cache except pending records that started after `statsResetAt`, reset the cursor, and notify the app (reset local `highestLevel` meta to 1).
  - After the first pull, start a live `onSnapshot` on `syncedAt > cursor` (ignore `fromCache` snapshots) and merge the same way. Call `sync()` on the `online` event.
- Export an app singleton `sessionSync`.

## PART 3 — derive everything from sessions
- `src/lib/statsEngine.ts` `computeStats()`, `src/lib/levelEngine.ts`, `src/components/FocusAnalyticsGraph.tsx`: use the session's own `ms` (never `s.ms || s.end - s.start`) and per-day totals from `splitSessionByDay` capped at 24h.
- `src/lib/bountyEngine.ts`: add `deriveBountyRecord(sessions, dailyFocusMs, streakGoalMinutes, totalHours, now)` that replays the EXISTING rules from a 100,000 start: for each focus session in end order add `computeEarnedBounty(minutes, hardcore, streakAtThatMoment)`; for each calendar day after the last active day apply the existing weekly Streak Freeze or `min(missed*1%,15%)` decay floored at 60% of peak. Returns a normal `BountyRecord`.
- `src/lib/userProfileSync.ts` `syncMyPublicProfile()`: no transaction; publish the derived bounty fields from `loadLocalBountyRecord()` with a plain `setDoc`.
- `src/App.tsx`:
  - `sessions` state comes from `sessionSync.getSessions()` and `sessionSync.subscribe(...)`.
  - `commitSessions(next, opts)`: append ids that are new, tombstone ids that disappeared (only when `trackDeletions`/`clearedAll`), then return `sessionSync.getSessions()`. No merging, no `Store.saveSessions`.
  - In `onAuthStateChanged(user)`: `sessionSync.attach(user.uid)` then `sessionSync.sync()`; delete the bounty seed/decay block and the `onHistory` handler; add `onStatsEpoch` → `sessionSync.applyEpoch(...)` then `sync()`. On sign-out call `sessionSync.detach()`.
  - In `flushOfflineOutboxToCloud`: call `await sessionSync.sync()`, remove the session/focusStats merging and the bounty replay; keep the tasks/todos merge.
  - In `queueOrPushDomains`: drop any `history` key and call `sessionSync.sync()` instead. Remove `history` from `buildPatchForDomains` and `handleForceSync`.
  - Replace the `bountyRecord` state with `useMemo(() => deriveBountyRecord(sessions, msByDay(sessions), streakGoal, totalHours), [sessions, streakGoal, dayTick])`, save it with `saveLocalBountyRecord` in an effect, and make `awardBountyForFocusSession` only show the toast (`derivedAfter - derivedBefore`).
  - Leave `focusStats` writes to localStorage harmless or remove them; they must never be sent to the cloud.

## PART 4 — `firestore.rules`
- Add `match /users/{userId}/sessions/{sessionId}`: get/list owner only; create if `isValidSession` (whitelisted keys; `id == sessionId`; `userId == uid`; `v == 2`; kind focus|break; `0 <= ms <= end - start`; `ms <= 86400000`; `end <= request.time.toMillis() + 600000`; `syncedAt == request.time`); update only if `affectedKeys().hasOnly(['deleted','deletedAt','syncedAt'])` and not un-deleting; delete: false.
- On `match /users/{userId}` update: the client must not change `history`, `pomodoro.focusStats`, `statsEpoch`, `statsResetAt` (compare `request.resource.data.get(...)` with `resource.data.get(...)`); create must not contain them.
- On `publicProfiles` update: remove the `peakBounty >= resource.data.peakBounty` requirement (bounty is derived and may go down); keep `bounty >= peakBounty * 0.6`.

## PART 5 — tests (node:test, run with `npx tsx --test src/lib/*.test.ts`)
Add `src/lib/sessionSync.test.ts` with an in-memory fake remote and prove: duplicate push/lost ack is counted once; an empty cache never wipes cloud data; nothing is pushed until a pull succeeded; two offline devices converge to the same total; overlapping sessions with different ids count once and no day exceeds 24h; a 20-min session paused 95h stays 20 min; tombstones sync; an epoch reset drops stale data. Update `offlineSyncOutbox.test.ts` to remove tests of deleted functions. `npm run lint` and `npm run build` must pass.

Existing users' old data in `users/{uid}.history` / `pomodoro.focusStats` / `publicProfiles` is cleaned by a separate Admin SDK migration script — do not try to migrate it from the client.
