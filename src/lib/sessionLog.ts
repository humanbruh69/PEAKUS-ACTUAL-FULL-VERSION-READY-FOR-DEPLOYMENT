/**
 * sessionLog.ts — pure, deterministic core of the append-only focus session log.
 *
 * The session log is the ONLY source of truth for focus statistics. Nothing in the app
 * stores or syncs totals (daily, weekly, all-time, streak, bounty). Every number shown
 * in the UI is derived from the list of sessions by the functions in this file.
 *
 * Validation rules (enforced on write AND on read, so legacy/polluted data is neutralised):
 *  - a session's duration (ms) must be <= end - start
 *  - a single session can never be longer than 24h
 *  - sessions must not overlap in time (overlapping parts are counted once)
 *  - therefore no calendar day can ever exceed 24h of focus
 */

import type { Session } from '../types';
import { toLocalDateKey } from './statsEngine';

export const SESSION_SCHEMA_VERSION = 2;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_SESSION_MS = DAY_MS;
/** Sessions ending further than this in the future (device clock skew) are rejected. */
export const MAX_FUTURE_SKEW_MS = 10 * 60 * 1000;
export const SESSION_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

/** A session as persisted in the log (local cache + Firestore `users/{uid}/sessions/{id}`). */
export interface SessionRecord extends Session {
  v: number;
  deviceId: string;
  createdAt: number;
  deleted?: boolean;
  deletedAt?: number | null;
}

export type SessionIssueCode =
  | 'invalid_shape'
  | 'duration_exceeds_span'
  | 'too_long'
  | 'future'
  | 'overlap_clipped'
  | 'overlap_duplicate';

export interface SessionIssue {
  id: string;
  code: SessionIssueCode;
  detail?: string;
}

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Validate a session for WRITING. Returns null when valid, otherwise a reason.
 * This mirrors the Firestore security rules for `users/{uid}/sessions/{id}`.
 */
export function validateSessionForWrite(s: Partial<SessionRecord>, now = Date.now()): string | null {
  if (!s || typeof s !== 'object') return 'not an object';
  if (typeof s.id !== 'string' || !SESSION_ID_RE.test(s.id)) return 'bad id';
  if (s.kind !== 'focus' && s.kind !== 'break') return 'bad kind';
  if (!isFiniteNum(s.start) || !isFiniteNum(s.end)) return 'bad start/end';
  if (s.start <= 0 || s.end < s.start) return 'end before start';
  if (!isFiniteNum(s.ms) || s.ms < 0) return 'bad duration';
  if (s.ms > s.end - s.start) return 'duration exceeds end-start';
  if (s.ms > MAX_SESSION_MS) return 'duration exceeds 24h';
  if (s.end > now + MAX_FUTURE_SKEW_MS) return 'ends in the future';
  if (s.runs !== undefined && s.runs !== null) {
    if (!Array.isArray(s.runs)) return 'bad runs';
    let sum = 0;
    for (const r of s.runs) {
      if (!Array.isArray(r) || r.length !== 2 || !isFiniteNum(r[0]) || !isFiniteNum(r[1]) || r[1] < r[0]) {
        return 'bad run';
      }
      if (r[0] < s.start || r[1] > s.end) return 'run outside session';
      sum += r[1] - r[0];
    }
    if (sum > s.end - s.start) return 'runs exceed span';
  }
  return null;
}

/**
 * Normalise any raw/legacy session into a well-formed Session, or null if unusable.
 * Never INCREASES a duration: ms is clamped to [0, min(end-start, 24h)].
 * (The legacy store recomputed ms = end - start, which inflated paused sessions.)
 */
export function repairSession(raw: any): Session | null {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || !SESSION_ID_RE.test(raw.id)) return null;
  const kind = raw.kind === 'focus' ? 'focus' : raw.kind === 'break' || raw.kind === 'short' || raw.kind === 'long' ? 'break' : null;
  if (!kind) return null;
  const start = Number(raw.start);
  const end = Number(raw.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start <= 0 || end < start) return null;
  const span = end - start;

  let runs: [number, number][] | undefined;
  if (Array.isArray(raw.runs) && raw.runs.length) {
    const cleaned: [number, number][] = [];
    for (const r of raw.runs) {
      if (!Array.isArray(r) || r.length !== 2) continue;
      const a = Math.max(start, Number(r[0]));
      const b = Math.min(end, Number(r[1]));
      if (Number.isFinite(a) && Number.isFinite(b) && b > a) cleaned.push([a, b]);
    }
    cleaned.sort((x, y) => x[0] - y[0]);
    // merge self-overlapping runs
    const merged: [number, number][] = [];
    for (const r of cleaned) {
      const last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else merged.push([r[0], r[1]]);
    }
    if (merged.length) runs = merged;
  }

  const runsSum = runs ? runs.reduce((a, r) => a + (r[1] - r[0]), 0) : null;
  let ms = Number(raw.ms);
  if (!Number.isFinite(ms) || ms < 0) ms = runsSum ?? span;
  ms = Math.min(ms, span, MAX_SESSION_MS);
  if (runsSum !== null) ms = Math.min(ms, runsSum);

  return {
    id: raw.id,
    kind,
    phase: typeof raw.phase === 'string' ? raw.phase : kind,
    start,
    end,
    ...(runs ? { runs } : {}),
    ms: Math.round(ms),
    plannedMs: Number.isFinite(Number(raw.plannedMs)) && Number(raw.plannedMs) > 0 ? Number(raw.plannedMs) : undefined,
    completed: !!raw.completed,
    hardcore: !!raw.hardcore,
    taskId: typeof raw.taskId === 'string' ? raw.taskId : null,
    title: typeof raw.title === 'string' ? raw.title.slice(0, 200) : '',
  };
}

/**
 * The real-time intervals during which a session was actually running.
 * - with `runs`: the runs (already clipped to [start, end])
 * - without: the LAST `ms` milliseconds before `end` (pauses before the end are not counted)
 */
export function effectiveIntervals(s: Session): [number, number][] {
  if (Array.isArray(s.runs) && s.runs.length) {
    // trim runs from the front so that their total never exceeds ms
    let budget = Math.max(0, s.ms);
    const out: [number, number][] = [];
    for (let i = s.runs.length - 1; i >= 0 && budget > 0; i--) {
      const [a, b] = s.runs[i];
      const len = b - a;
      if (len <= budget) {
        out.unshift([a, b]);
        budget -= len;
      } else {
        out.unshift([b - budget, b]);
        budget = 0;
      }
    }
    return out;
  }
  if (s.ms <= 0) return [];
  return [[s.end - s.ms, s.end]];
}

function sessionPriority(a: Session, b: Session): number {
  // Deterministic tie-break when two intervals start at the same instant.
  if (!!a.completed !== !!b.completed) return a.completed ? -1 : 1;
  if (a.ms !== b.ms) return b.ms - a.ms;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Turn a set of records (any order, any device, possibly duplicated) into the canonical,
 * validated, non-overlapping list of sessions used by every statistic in the app.
 *
 * Pure & deterministic: every device holding the same set of records computes exactly the
 * same result, independent of insertion order. Raw records are never modified.
 */
export function resolveSessions(
  records: Array<Partial<SessionRecord> | Session>,
  now = Date.now()
): { sessions: Session[]; issues: SessionIssue[] } {
  const issues: SessionIssue[] = [];
  const byId = new Map<string, Session>();

  for (const raw of records) {
    if (!raw || (raw as SessionRecord).deleted) continue;
    const s = repairSession(raw);
    if (!s) {
      issues.push({ id: String((raw as any)?.id ?? '?'), code: 'invalid_shape' });
      continue;
    }
    if (s.end > now + MAX_FUTURE_SKEW_MS) {
      issues.push({ id: s.id, code: 'future' });
      continue;
    }
    const rawMs = Number((raw as any).ms);
    if (Number.isFinite(rawMs) && rawMs > s.end - s.start) {
      issues.push({ id: s.id, code: 'duration_exceeds_span', detail: `${rawMs} > ${s.end - s.start}` });
    }
    if (Number.isFinite(rawMs) && rawMs > MAX_SESSION_MS) issues.push({ id: s.id, code: 'too_long' });
    const prev = byId.get(s.id);
    // Same id = same session. Records are immutable, so keep a deterministic choice.
    if (!prev || sessionPriority(s, prev) < 0) byId.set(s.id, s);
  }

  // Sweep all running intervals in time order; any time already covered by an earlier
  // interval is not counted again (overlaps & cross-device duplicates count once).
  const list = [...byId.values()];
  const flat: { a: number; b: number; s: Session }[] = [];
  for (const s of list) {
    for (const [a, b] of effectiveIntervals(s)) flat.push({ a, b, s });
  }
  flat.sort((x, y) => x.a - y.a || sessionPriority(x.s, y.s));

  const kept = new Map<string, [number, number][]>();
  let coveredUntil = -Infinity;
  for (const { a, b, s } of flat) {
    const from = Math.max(a, coveredUntil);
    if (b > from) {
      const arr = kept.get(s.id) || [];
      arr.push([from, b]);
      kept.set(s.id, arr);
      coveredUntil = b;
    }
  }

  const sessions: Session[] = [];
  for (const s of list) {
    const pieces = kept.get(s.id) || [];
    const effMs = pieces.reduce((acc, [a, b]) => acc + (b - a), 0);
    if (effMs <= 0 && s.ms > 0) {
      issues.push({ id: s.id, code: 'overlap_duplicate' });
      continue;
    }
    if (effMs < s.ms) {
      issues.push({ id: s.id, code: 'overlap_clipped', detail: `${s.ms} -> ${effMs}` });
    }
    sessions.push({ ...s, ms: Math.round(effMs), runs: pieces.length ? pieces : s.runs });
  }

  sessions.sort((x, y) => y.end - x.end || y.start - x.start || (x.id < y.id ? -1 : 1));
  return { sessions, issues };
}

/** Local midnight following timestamp t. */
function nextLocalMidnight(t: number): number {
  const d = new Date(t);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

/** Split a session's running time across local calendar days. */
export function splitSessionByDay(s: Session): Map<string, number> {
  const out = new Map<string, number>();
  for (const [a0, b] of effectiveIntervals(s)) {
    let a = a0;
    while (a < b) {
      const cut = Math.min(b, nextLocalMidnight(a));
      const key = toLocalDateKey(a);
      out.set(key, (out.get(key) || 0) + (cut - a));
      a = cut;
    }
  }
  return out;
}

/**
 * Per-day totals for sessions of one kind (default: focus). Each day is capped at 24h as a
 * final safety net (cannot normally trigger after resolveSessions removed overlaps).
 */
export function msByDay(sessions: Session[], kind: 'focus' | 'break' = 'focus'): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of sessions) {
    if (!s || s.kind !== kind) continue;
    for (const [k, v] of splitSessionByDay(s)) out.set(k, Math.min(DAY_MS, (out.get(k) || 0) + v));
  }
  return out;
}

/** Total effective ms of a session list (focus only by default). */
export function totalMs(sessions: Session[], kind: 'focus' | 'break' = 'focus'): number {
  let t = 0;
  for (const s of sessions) if (s && s.kind === kind) t += Math.max(0, s.ms);
  return t;
}

/**
 * Clip a NEW session so it does not overlap any existing (resolved) session.
 * Used before appending a freshly finished session to the log, so stored data is valid.
 * Returns null when nothing remains (the time was already fully logged).
 */
export function clipNewSessionAgainst(newSession: Session, existing: Session[]): Session | null {
  const repaired = repairSession(newSession);
  if (!repaired) return null;
  const { sessions } = resolveSessions([...existing.filter(e => e.id !== repaired.id), repaired]);
  const out = sessions.find(s => s.id === repaired.id);
  if (!out || out.ms <= 0) return null;
  if (out.ms === repaired.ms) return repaired;
  // Persist the clipped version (runs describe what remains; ms <= end - start holds).
  return { ...repaired, ms: out.ms, runs: out.runs };
}
