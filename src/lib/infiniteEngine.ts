/**
 * Purpose: Pure state-machine, count-up formatting, Hardcore/Room rule enforcement,
 * and late-joiner run-clipping logic for Peakus Infinite Mode.
 *
 * Edge cases handled:
 * - Zero and sub-second elapsed durations format smoothly as 00:00 via Math.floor (never negative).
 * - Multi-pause / resume sessions accumulate closed [start, end] runs accurately without counting pause gaps.
 * - Sub-1-second sessions (elapsedMs < INFINITE_MIN_LOG_MS) are discarded cleanly without polluting history.
 * - Late joiners in synced rooms only receive credit for intervals intersecting [joinedAt, now], ignoring
 *   runs that ended before join and excluding host pause gaps automatically.
 * - Idempotent room finish processing tracks processed finishEvent IDs so snapshots/reloads never double-log.
 * - Hardcore mode and Independent study rooms are strictly mutually exclusive with Infinite Mode.
 */

import type { TimerSettings, TimerState } from '../types';

export const INFINITE_MIN_LOG_MS = 1000;
export const INFINITE_PROCESSED_FINISHES_KEY = 'peakus.processed_room_finishes';
export const MAX_STORED_FINISH_IDS = 40;

export interface FirestoreRunRange {
  s: number;
  e: number;
}

export interface InfiniteFinishEvent {
  id: string;
  sessionId: string;
  finishedAt: number;
  totalElapsedMs: number;
  runs: Array<[number, number] | FirestoreRunRange>;
}

export interface RoomTimerInfiniteFields {
  mode?: 'pomodoro' | 'countdown' | 'infinite';
  status: string;
  phase?: string;
  cycle?: number;
  remainingMs?: number;
  durationMs?: number;
  elapsedMs?: number;
  runs?: Array<[number, number] | FirestoreRunRange>;
  runStart?: number | null;
  startedAt?: number | null;
  targetEndTime?: number | null;
  sessionId?: string | null;
  finishEvent?: InfiniteFinishEvent | null;
}

/**
 * Formats an elapsed duration in milliseconds for count-up display (00:00, 01:23, 1:02:03).
 * Uses Math.floor so 0ms displays 00:00 and reaches 00:01 at 1000ms.
 */
export function formatCountUpClock(ms: number): string {
  const safeMs = Math.max(0, Number(ms) || 0);
  const totalSec = Math.floor(safeMs / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Sanitizes an array of [start, end] millisecond run pairs or Firestore { s, e } objects.
 */
export function sanitizeRuns(runs: unknown): [number, number][] {
  if (!Array.isArray(runs)) return [];
  const out: [number, number][] = [];
  for (const r of runs) {
    let s = NaN;
    let e = NaN;
    if (Array.isArray(r) && r.length >= 2) {
      s = Number(r[0]);
      e = Number(r[1]);
    } else if (r && typeof r === 'object') {
      const obj = r as Record<string, unknown>;
      s = Number(obj.s ?? obj.start);
      e = Number(obj.e ?? obj.end);
    }
    if (Number.isFinite(s) && Number.isFinite(e) && e >= s) {
      out.push([s, e]);
    }
  }
  return out;
}

/**
 * Converts [start, end] tuples into Firestore-safe plain objects (Firestore rejects nested arrays).
 */
export function serializeRunsForFirestore(runs: unknown): FirestoreRunRange[] {
  return sanitizeRuns(runs).map(([s, e]) => ({ s, e }));
}

/**
 * Sums total milliseconds covered by closed run pairs.
 */
export function sumRunsMs(runs: [number, number][]): number {
  return runs.reduce((acc, [s, e]) => acc + Math.max(0, e - s), 0);
}

/**
 * Computes current live elapsed milliseconds for an Infinite timer state at timestamp `now`.
 */
export function computeInfiniteElapsedMs(
  state: Pick<TimerState, 'status' | 'elapsedMs' | 'runs' | 'runStart'>,
  now = Date.now()
): number {
  const hasRunsArray = Array.isArray(state.runs);
  const runs = sanitizeRuns(state.runs);
  const baseElapsed = hasRunsArray
    ? sumRunsMs(runs)
    : Math.max(0, Number(state.elapsedMs) || 0);

  if (state.status === 'running' && typeof state.runStart === 'number' && state.runStart > 0) {
    return baseElapsed + Math.max(0, now - state.runStart);
  }
  return baseElapsed;
}

/**
 * Returns a clean idle Infinite timer state starting at 00:00.
 */
export function resetInfiniteTimerState(existingCycle = 0): TimerState {
  return {
    v: 1,
    mode: 'infinite',
    phase: 'focus',
    status: 'idle',
    durationMs: 0,
    remainingMs: 0,
    elapsedMs: 0,
    targetEndTime: null,
    runStart: null,
    runs: [],
    segStart: null,
    cycle: Math.max(0, Number(existingCycle) || 0),
    segId: null,
    sessionId: undefined,
    updatedAt: Date.now(),
    startedAt: null,
    sessionStartedAt: null,
  };
}

/**
 * Transitions an idle or paused Infinite timer into the running state.
 */
export function startInfiniteTimer(
  state: TimerState,
  now = Date.now(),
  generateId: () => string = () => `inf_${now}_${Math.random().toString(36).slice(2, 8)}`
): TimerState {
  if (state.status === 'running' && state.mode === 'infinite' && state.runStart) {
    return state;
  }
  const existingRuns = state.mode === 'infinite' ? sanitizeRuns(state.runs) : [];
  const baseElapsed = existingRuns.length > 0
    ? sumRunsMs(existingRuns)
    : state.mode === 'infinite'
    ? Math.max(0, Number(state.elapsedMs) || 0)
    : 0;
  const sessionId = state.mode === 'infinite' && state.sessionId ? state.sessionId : generateId();
  const startedAt = state.mode === 'infinite' && state.startedAt ? state.startedAt : now;

  return {
    ...state,
    v: 1,
    mode: 'infinite',
    phase: 'focus',
    status: 'running',
    durationMs: 0,
    remainingMs: 0,
    elapsedMs: baseElapsed,
    targetEndTime: null,
    runStart: now,
    runs: existingRuns,
    segStart: now,
    segId: sessionId,
    sessionId,
    startedAt,
    sessionStartedAt: state.mode === 'infinite' && state.sessionStartedAt ? state.sessionStartedAt : now,
    updatedAt: now,
  };
}

/**
 * Pauses a running Infinite timer, closing the active run interval cleanly.
 */
export function pauseInfiniteTimer(
  state: TimerState,
  now = Date.now()
): TimerState {
  if (state.status !== 'running') return state;
  const closedRuns = sanitizeRuns(state.runs);
  const runStart = typeof state.runStart === 'number' && state.runStart > 0 ? state.runStart : null;
  if (runStart !== null && now >= runStart) {
    closedRuns.push([runStart, now]);
  }
  const elapsedMs = closedRuns.length > 0
    ? sumRunsMs(closedRuns)
    : Math.max(0, Number(state.elapsedMs) || 0);

  return {
    ...state,
    mode: 'infinite',
    phase: 'focus',
    status: 'paused',
    durationMs: 0,
    remainingMs: 0,
    elapsedMs,
    targetEndTime: null,
    runStart: null,
    runs: closedRuns,
    segStart: null,
    updatedAt: now,
  };
}

export interface FinishInfiniteResult {
  nextState: TimerState;
  runs: [number, number][];
  totalElapsedMs: number;
  finishedAt: number;
  finishId: string;
  sessionId: string;
  shouldLog: boolean;
}

/**
 * Finalizes an active or paused Infinite timer session, returning finalized runs,
 * total elapsed ms, finish event metadata for room broadcast, and a fresh idle state.
 */
export function finishInfiniteTimer(
  state: TimerState,
  now = Date.now(),
  generateFinishId: () => string = () => `inffin_${now}_${Math.random().toString(36).slice(2, 8)}`
): FinishInfiniteResult {
  const runs = sanitizeRuns(state.runs);
  if (state.status === 'running' && typeof state.runStart === 'number' && state.runStart > 0 && now >= state.runStart) {
    runs.push([state.runStart, now]);
  }
  const totalElapsedMs = runs.length > 0
    ? sumRunsMs(runs)
    : Math.max(0, Number(state.elapsedMs) || 0);

  const sessionId = state.sessionId || `inf_${state.startedAt || now}`;
  const finishId = generateFinishId();

  return {
    nextState: resetInfiniteTimerState(state.cycle || 0),
    runs,
    totalElapsedMs,
    finishedAt: now,
    finishId,
    sessionId,
    shouldLog: totalElapsedMs >= INFINITE_MIN_LOG_MS && runs.length > 0,
  };
}

/**
 * Clips run intervals [start, end] against a late-joining participant's join timestamp,
 * ensuring the participant only logs active focus intervals occurring after `joinedAt`.
 */
export function clipRunsToJoinTime(
  runs: [number, number][],
  joinedAt: number
): { clippedRuns: [number, number][]; clippedMs: number } {
  const safeJoin = Math.max(0, Number(joinedAt) || 0);
  const sanitized = sanitizeRuns(runs);
  const clippedRuns: [number, number][] = [];

  for (const [s, e] of sanitized) {
    if (e <= safeJoin) continue;
    const clippedStart = Math.max(s, safeJoin);
    if (e > clippedStart) {
      clippedRuns.push([clippedStart, e]);
    }
  }

  return {
    clippedRuns,
    clippedMs: sumRunsMs(clippedRuns),
  };
}

/**
 * Returns false when Hardcore Mode is prohibited (Infinite Mode).
 */
export function canEnableHardcoreForMode(mode?: TimerSettings['mode']): boolean {
  return mode !== 'infinite';
}

/**
 * Normalizes TimerSettings to strictly guarantee Hardcore Mode is never enabled
 * simultaneously with Infinite Mode.
 */
export function enforceInfiniteModeRules(timer: TimerSettings): TimerSettings {
  if (timer.mode === 'infinite') {
    return {
      ...timer,
      hardcoreMode: false,
      flowMode: false,
    };
  }
  return timer;
}

/**
 * Returns true if Independent study room mode is permitted for the active/chosen timer mode.
 * Infinite timer rooms are strictly Host-Synced Only.
 */
export function isIndependentRoomAllowedForTimer(
  timerMode?: TimerSettings['mode'],
  chosenRoomTimerKind?: 'standard' | 'infinite'
): boolean {
  if (chosenRoomTimerKind === 'infinite') return false;
  if (chosenRoomTimerKind === 'standard') return true;
  return timerMode !== 'infinite';
}

/**
 * Resolves a synced StudyRoomTimer snapshot into a local Infinite TimerState for followers.
 */
export function resolveSyncedInfiniteTimerState(
  roomTimer: RoomTimerInfiniteFields,
  existingState?: TimerState,
  now = Date.now()
): TimerState {
  const status: TimerState['status'] =
    roomTimer.status === 'running' ? 'running' : roomTimer.status === 'paused' ? 'paused' : 'idle';
  const runs = sanitizeRuns(roomTimer.runs);
  const runStart =
    status === 'running' && typeof roomTimer.runStart === 'number' && roomTimer.runStart > 0
      ? roomTimer.runStart
      : status === 'running' && typeof roomTimer.startedAt === 'number' && roomTimer.startedAt > 0
      ? roomTimer.startedAt
      : null;

  const baseElapsed = runs.length > 0
    ? sumRunsMs(runs)
    : Math.max(0, Number(roomTimer.elapsedMs) || 0);

  return {
    ...(existingState || {
      v: 1,
      phase: 'focus',
      cycle: 0,
      durationMs: 0,
      remainingMs: 0,
    }),
    v: 1,
    mode: 'infinite',
    phase: 'focus',
    status,
    durationMs: 0,
    remainingMs: 0,
    elapsedMs: baseElapsed,
    targetEndTime: null,
    runStart,
    runs,
    segStart: runStart,
    sessionId: roomTimer.sessionId || existingState?.sessionId || undefined,
    segId: roomTimer.sessionId || existingState?.segId || null,
    startedAt: roomTimer.startedAt ?? runs[0]?.[0] ?? runStart ?? null,
    sessionStartedAt: roomTimer.startedAt ?? runs[0]?.[0] ?? runStart ?? null,
    updatedAt: now,
  };
}

export interface FollowerInfiniteFinishResolution {
  shouldProcessEvent: boolean;
  shouldLogSession: boolean;
  runs: [number, number][];
  elapsedMs: number;
  clippedForLateJoin: boolean;
}

/**
 * Evaluates a room host's Infinite finishEvent for a follower/member, applying
 * deduplication (idempotent finish IDs) and late-joiner interval clipping.
 */
export function resolveFollowerInfiniteFinish(
  finishEvent: InfiniteFinishEvent | null | undefined,
  memberJoinedAt: number,
  processedFinishIds: Set<string> | string[]
): FollowerInfiniteFinishResolution {
  if (!finishEvent || !finishEvent.id) {
    return {
      shouldProcessEvent: false,
      shouldLogSession: false,
      runs: [],
      elapsedMs: 0,
      clippedForLateJoin: false,
    };
  }

  const seen = processedFinishIds instanceof Set ? processedFinishIds : new Set(processedFinishIds);
  if (seen.has(finishEvent.id)) {
    return {
      shouldProcessEvent: false,
      shouldLogSession: false,
      runs: [],
      elapsedMs: 0,
      clippedForLateJoin: false,
    };
  }

  const rawRuns = sanitizeRuns(finishEvent.runs);
  if (!rawRuns.length || finishEvent.finishedAt <= memberJoinedAt) {
    return {
      shouldProcessEvent: true,
      shouldLogSession: false,
      runs: [],
      elapsedMs: 0,
      clippedForLateJoin: rawRuns.length > 0,
    };
  }

  const firstRunStart = rawRuns[0][0];
  const { clippedRuns, clippedMs } = clipRunsToJoinTime(rawRuns, memberJoinedAt);
  const clippedForLateJoin = memberJoinedAt > firstRunStart;

  return {
    shouldProcessEvent: true,
    shouldLogSession: clippedMs >= INFINITE_MIN_LOG_MS && clippedRuns.length > 0,
    runs: clippedRuns,
    elapsedMs: clippedMs,
    clippedForLateJoin,
  };
}
