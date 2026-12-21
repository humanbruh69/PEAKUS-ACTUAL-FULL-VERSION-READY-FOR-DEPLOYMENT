#!/usr/bin/env -S npx tsx
/**
 * PEAKUS stats migration — run ONCE with the Firebase Admin SDK, from your own machine.
 *
 *   cd migration && npm install
 *   export GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
 *   TZ=Asia/Kolkata npx tsx migrate-stats.ts --mode=reset              # dry run (default)
 *   TZ=Asia/Kolkata npx tsx migrate-stats.ts --mode=reset --apply      # really write
 *
 * Modes
 *   --mode=inspect   (default) print what the legacy data looks like; never writes
 *   --mode=reset     wipe ALL focus stats: delete users/{uid}/sessions/*, remove legacy
 *                    users/{uid}.history + pomodoro.focusStats, reset publicProfiles stats
 *                    (bounty 100,000 / Rookie / level 1 / 0h / streak 0). Accounts, settings,
 *                    tasks, todos, notes, presets, links, rooms and memories are untouched.
 *   --mode=rebuild   rebuild the new session log from the legacy users/{uid}.history.sessions
 *                    array (+ anything already in users/{uid}/sessions): durations repaired
 *                    (ms <= end-start, <= 24h), overlapping/duplicate time counted once,
 *                    then all derived stats + bounty recomputed from those sessions.
 *     --drop-impossible      also drop sessions without run data longer than --max-session-hours
 *                            (default 10) and every session of any day above --max-day-hours (default 16)
 *
 * Common flags
 *   --apply                actually write (otherwise DRY RUN: nothing is written)
 *   --uid=<uid>            only this user (repeatable: --uid=a --uid=b)
 *   --project=<id>         default: projectId from ../firebase-applet-config.json
 *   --database=<id>        default: firestoreDatabaseId from ../firebase-applet-config.json
 *   --backup-dir=<dir>     default: ./backup-<timestamp>  (always written, also on dry run)
 *
 * Every run bumps users/{uid}.statsEpoch (on --apply), which makes every device running the new
 * app discard its old local stats cache, so stale phones cannot re-upload wiped/old data.
 * Set TZ to your users' time zone: per-day limits are computed in local days.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue, type Firestore } from 'firebase-admin/firestore';
import { planUser, DELETE, type MigrationMode, type UserPlan } from './plan';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv: string[]) {
  const out: Record<string, string[]> = {};
  for (const a of argv) {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    if (!m) continue;
    (out[m[1]] ||= []).push(m[2] ?? 'true');
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const mode = (args.mode?.[0] || 'inspect') as MigrationMode | 'inspect';
  if (!['inspect', 'reset', 'rebuild'].includes(mode)) throw new Error(`unknown --mode=${mode}`);
  const apply = !!args.apply && mode !== 'inspect';
  const cfgPath = path.join(__dirname, '..', 'firebase-applet-config.json');
  const cfg = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : {};
  const projectId = args.project?.[0] || cfg.projectId;
  const databaseId = args.database?.[0] || cfg.firestoreDatabaseId || '(default)';
  const now = Date.now();
  const backupDir = args['backup-dir']?.[0] || path.join(process.cwd(), `backup-${now}`);
  const opts = {
    mode: (mode === 'inspect' ? 'rebuild' : mode) as MigrationMode,
    dropImpossible: !!args['drop-impossible'],
    maxSessionHours: Number(args['max-session-hours']?.[0] || 10),
    maxDayHours: Number(args['max-day-hours']?.[0] || 16),
    now,
  };

  console.log(`PEAKUS stats migration
  project   : ${projectId}
  database  : ${databaseId}
  mode      : ${mode}${opts.dropImpossible ? ' (+drop-impossible)' : ''}
  ${apply ? 'APPLY     : YES — changes WILL be written' : 'DRY RUN   : nothing will be written (add --apply)'}
  TZ        : ${Intl.DateTimeFormat().resolvedOptions().timeZone}
  backup    : ${backupDir}
`);

  initializeApp({ credential: applicationDefault(), projectId });
  const db: Firestore = databaseId === '(default)' ? getFirestore() : getFirestore(databaseId);

  const uids = args.uid?.length
    ? args.uid
    : (await db.collection('users').listDocuments()).map(d => d.id);
  fs.mkdirSync(backupDir, { recursive: true });

  const summary: any[] = [];
  for (const uid of uids) {
    const userRef = db.collection('users').doc(uid);
    const profileRef = db.collection('publicProfiles').doc(uid);
    const [userSnap, profileSnap, sessionsSnap] = await Promise.all([
      userRef.get(),
      profileRef.get(),
      userRef.collection('sessions').get(),
    ]);
    const input = {
      uid,
      userDoc: userSnap.exists ? (userSnap.data() as any) : null,
      profileDoc: profileSnap.exists ? (profileSnap.data() as any) : null,
      existingSessionDocs: sessionsSnap.docs.map(d => ({ ...d.data(), id: d.id })),
    };
    fs.writeFileSync(path.join(backupDir, `${uid}.json`), JSON.stringify(input, null, 2));

    const plan: UserPlan = planUser(input, opts);
    const r = plan.report;
    console.log(
      `${uid}: legacy ${r.legacySessions} sessions = ${r.legacyFocusHoursAsStored}h (focusStats ${r.legacyFocusStatsHours}h, worst day ${r.legacyMaxDay} ${r.legacyMaxDayHours}h)` +
        (mode === 'inspect' ? '' : `\n    -> ${mode}: ${r.keptSessions} sessions = ${r.newFocusHours}h, worst day ${r.newMaxDayHours}h, dropped ${r.droppedSessions.length}, overlap-clipped ${r.clippedOverlapSessions}`) +
        `\n    bounty ${r.oldBounty} -> ${r.newBounty}, profile hours ${r.oldRawFocusHours} -> ${r.newRawFocusHours}`
    );
    for (const d of r.droppedSessions.slice(0, 15)) console.log(`      drop ${d.id} (${d.hours}h): ${d.reason}`);
    if (r.droppedSessions.length > 15) console.log(`      ... ${r.droppedSessions.length - 15} more`);
    summary.push({ uid, ...r });

    if (!apply) continue;

    // 1) session log
    const col = userRef.collection('sessions');
    let batch = db.batch();
    let n = 0;
    const flush = async () => {
      if (n) await batch.commit();
      batch = db.batch();
      n = 0;
    };
    for (const id of plan.deleteSessionIds) {
      batch.delete(col.doc(id));
      if (++n >= 400) await flush();
    }
    for (const docData of plan.writeSessions) {
      batch.set(col.doc(docData.id), { ...docData, syncedAt: FieldValue.serverTimestamp() });
      if (++n >= 400) await flush();
    }
    await flush();

    // 2) user doc: remove legacy totals + bump epoch (only if the account doc exists)
    if (userSnap.exists) {
      const upd: Record<string, any> = {};
      for (const [k, v] of Object.entries(plan.userUpdate)) upd[k] = v === DELETE ? FieldValue.delete() : v;
      if (!input.userDoc?.pomodoro) delete upd['pomodoro.focusStats'];
      if (!input.userDoc?.dopamine) delete upd['dopamine.completedSessions'];
      await userRef.update(upd);
    }
    // 3) public profile / leaderboard
    if (plan.profileUpdate) await profileRef.update(plan.profileUpdate);
  }

  fs.writeFileSync(path.join(backupDir, `_summary-${mode}.json`), JSON.stringify(summary, null, 2));
  console.log(`\n${uids.length} user(s) processed. ${apply ? 'Changes written.' : 'Dry run — nothing written.'} Backup + summary in ${backupDir}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
