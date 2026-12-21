/**
 * Pure migration planner (no I/O). Shared by migrate-stats.ts and its tests.
 *
 * Data found in PEAKUS before the rewrite:
 *   users/{uid}.history.sessions   legacy per-session array (overwritten wholesale by devices;
 *                                   paused sessions inflated to end-start)
 *   users/{uid}.pomodoro.focusStats legacy per-day totals map (max-merged, derived, polluted)
 *   publicProfiles/{uid}            bounty/peakBounty/rawFocusHours/level/streak (ratcheted up)
 * After the rewrite:
 *   users/{uid}/sessions/{id}       append-only log, source of truth
 *   users/{uid}.statsEpoch          bumped by every migration so stale device caches are dropped
 */
import { resolveSessions, repairSession, msByDay, SESSION_SCHEMA_VERSION, DAY_MS, type SessionRecord } from '../src/lib/sessionLog';
import { computeStats } from '../src/lib/statsEngine';
import { computeProfileStats } from '../src/lib/profileEngine';
import { deriveBountyRecord, getBountyTier } from '../src/lib/bountyEngine';
import type { Session } from '../src/types';

export type MigrationMode = 'rebuild' | 'reset';

export interface PlanOptions {
  mode: MigrationMode;
  /** rebuild: drop sessions without per-run data that are longer than this (hours). */
  dropImpossible: boolean;
  maxSessionHours: number;
  /** rebuild: with dropImpossible, drop every session of a day whose total exceeds this. */
  maxDayHours: number;
  now: number;
}

export interface UserInput {
  uid: string;
  userDoc: Record<string, any> | null;
  profileDoc: Record<string, any> | null;
  existingSessionDocs: Record<string, any>[];
}

export interface UserPlan {
  uid: string;
  writeSessions: Record<string, any>[]; // full docs for users/{uid}/sessions/{id}
  deleteSessionIds: string[];
  userUpdate: Record<string, any>; // fields to set; '__DELETE__' means FieldValue.delete()
  profileUpdate: Record<string, any> | null;
  report: {
    legacySessions: number;
    legacyFocusHoursAsStored: number;
    legacyFocusStatsHours: number;
    legacyMaxDayHours: number;
    legacyMaxDay: string | null;
    keptSessions: number;
    droppedSessions: { id: string; reason: string; hours: number }[];
    clippedOverlapSessions: number;
    newFocusHours: number;
    newMaxDayHours: number;
    oldBounty: number | null;
    newBounty: number | null;
    oldRawFocusHours: number | null;
    newRawFocusHours: number | null;
  };
}

const hours = (ms: number) => Math.round((ms / 3600000) * 100) / 100;
export const DELETE = '__DELETE__';

function legacyStats(sessions: any[]) {
  let total = 0;
  const byDay = new Map<string, number>();
  for (const s of sessions) {
    if (!s || s.kind !== 'focus') continue;
    const ms = Math.max(0, Number(s.ms) || 0);
    total += ms;
    const d = new Date(Number(s.start));
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    byDay.set(k, (byDay.get(k) || 0) + ms);
  }
  let maxDay: string | null = null;
  let maxMs = 0;
  for (const [k, v] of byDay) if (v > maxMs) (maxMs = v), (maxDay = k);
  return { total, maxDay, maxMs };
}

export function planUser(input: UserInput, opts: PlanOptions): UserPlan {
  const legacy: any[] = Array.isArray(input.userDoc?.history?.sessions) ? input.userDoc!.history.sessions : [];
  const focusStats = input.userDoc?.pomodoro?.focusStats || {};
  const legacyFocusStatsMs = Object.values(focusStats).reduce(
    (a: number, d: any) => a + (Number(d?.focusMs) || 0),
    0
  ) as number;
  const ls = legacyStats(legacy);
  const goal = Number(input.userDoc?.settings?.timer?.streakGoal) || 25;

  const dropped: UserPlan['report']['droppedSessions'] = [];
  let candidates: Session[] = [];

  if (opts.mode === 'rebuild') {
    // Union of legacy array + anything already in the new log (re-runs are idempotent).
    const byId = new Map<string, any>();
    for (const s of [...legacy, ...input.existingSessionDocs.filter(d => !d.deleted)]) {
      if (s && typeof s.id === 'string' && !byId.has(s.id)) byId.set(s.id, s);
    }
    for (const original of byId.values()) {
      const raw = { ...original }; // never mutate the input documents
      if (Array.isArray(raw.runsFlat) && !raw.runs) {
        const runs: [number, number][] = [];
        for (let i = 0; i + 1 < raw.runsFlat.length; i += 2) runs.push([raw.runsFlat[i], raw.runsFlat[i + 1]]);
        raw.runs = runs;
      }
      const s = repairSession(raw);
      if (!s) {
        dropped.push({ id: String(raw?.id), reason: 'invalid', hours: hours(Number(raw?.ms) || 0) });
        continue;
      }
      if (opts.dropImpossible && !s.runs && s.ms > opts.maxSessionHours * 3600000) {
        dropped.push({ id: s.id, reason: `> ${opts.maxSessionHours}h without run data`, hours: hours(s.ms) });
        continue;
      }
      candidates.push(s);
    }
  }

  let { sessions, issues } = resolveSessions(candidates, opts.now);
  for (const i of issues) {
    if (i.code === 'overlap_duplicate' || i.code === 'future' || i.code === 'invalid_shape') {
      dropped.push({ id: i.id, reason: i.code, hours: 0 });
    }
  }

  if (opts.mode === 'rebuild' && opts.dropImpossible) {
    const perDay = msByDay(sessions);
    const badDays = new Set([...perDay].filter(([, v]) => v > opts.maxDayHours * 3600000).map(([k]) => k));
    if (badDays.size) {
      const keep: Session[] = [];
      for (const s of sessions) {
        const d = new Date(s.end);
        const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if (s.kind === 'focus' && badDays.has(k)) dropped.push({ id: s.id, reason: `day ${k} > ${opts.maxDayHours}h`, hours: hours(s.ms) });
        else keep.push(s);
      }
      sessions = resolveSessions(keep, opts.now).sessions;
    }
  }

  const keptIds = new Set(sessions.map(s => s.id));
  const existingById = new Map(input.existingSessionDocs.map(d => [d.id, d]));
  const writeSessions = sessions.map(s => {
    const doc: Record<string, any> = {
      id: s.id,
      userId: input.uid,
      v: SESSION_SCHEMA_VERSION,
      deviceId: existingById.get(s.id)?.deviceId || 'migration',
      kind: s.kind,
      phase: s.phase ?? s.kind,
      start: s.start,
      end: s.end,
      ms: s.ms,
      completed: !!s.completed,
      hardcore: !!s.hardcore,
      taskId: s.taskId ?? null,
      title: (s.title ?? '').slice(0, 200),
      createdAt: Number(existingById.get(s.id)?.createdAt) || s.end,
      deleted: false,
      deletedAt: null,
    };
    if (typeof s.plannedMs === 'number') doc.plannedMs = Math.min(s.plannedMs, DAY_MS);
    if (Array.isArray(s.runs) && s.runs.length) doc.runsFlat = s.runs.flat();
    return doc;
  });
  const deleteSessionIds = input.existingSessionDocs.map(d => d.id).filter((id: string) => !keptIds.has(id));

  // New derived stats
  const stats = computeStats(sessions, [], goal, new Date(opts.now));
  const prof = computeProfileStats(sessions, stats.currentStreak, goal, 1);
  const bounty = deriveBountyRecord(sessions, msByDay(sessions), goal, stats.totalFocusMs / 3600000, new Date(opts.now));
  const newMaxDay = Math.max(0, ...[...stats.dailyFocusMap.values()]);

  const userUpdate: Record<string, any> = {
    statsEpoch: opts.now,
    statsResetAt: opts.mode === 'reset' ? opts.now : 0,
    history: DELETE,
    'pomodoro.focusStats': DELETE,
    statsMigratedAt: opts.now,
    statsMigrationMode: opts.mode,
  };
  if (input.userDoc && input.userDoc.dopamine && opts.mode === 'reset') {
    userUpdate['dopamine.completedSessions'] = 0;
  }

  const profileUpdate = input.profileDoc
    ? {
        level: prof.level,
        highestLevel: prof.level,
        rawFocusHours: Number(prof.rawFocusHours.toFixed(2)),
        hardcorePercent: prof.hardcorePercent,
        streakDays: stats.currentStreak,
        sessionsCount: prof.sessionsCount,
        bounty: bounty.bounty,
        peakBounty: bounty.peakBounty,
        bountyTier: getBountyTier(bounty.bounty, stats.totalFocusMs / 3600000),
        bountyVersion: 1,
        lastActiveDate: bounty.lastActiveDate,
        lastDecayCheck: bounty.lastDecayCheck,
        streakFreezeWeek: bounty.streakFreezeWeek,
        updatedAt: opts.now,
      }
    : null;

  return {
    uid: input.uid,
    writeSessions,
    deleteSessionIds,
    userUpdate,
    profileUpdate,
    report: {
      legacySessions: legacy.length,
      legacyFocusHoursAsStored: hours(ls.total),
      legacyFocusStatsHours: hours(legacyFocusStatsMs),
      legacyMaxDayHours: hours(ls.maxMs),
      legacyMaxDay: ls.maxDay,
      keptSessions: sessions.length,
      droppedSessions: dropped,
      clippedOverlapSessions: issues.filter(i => i.code === 'overlap_clipped').length,
      newFocusHours: hours(stats.totalFocusMs),
      newMaxDayHours: hours(newMaxDay),
      oldBounty: typeof input.profileDoc?.bounty === 'number' ? input.profileDoc.bounty : null,
      newBounty: profileUpdate ? profileUpdate.bounty : null,
      oldRawFocusHours: typeof input.profileDoc?.rawFocusHours === 'number' ? input.profileDoc.rawFocusHours : null,
      newRawFocusHours: profileUpdate ? profileUpdate.rawFocusHours : null,
    },
  };
}
