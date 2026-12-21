/**
 * Purpose: Unit tests for Infinite Mode state transitions, count-up formatting,
 * Hardcore/Independent room constraints, late-joiner run clipping, and NOW Mode helpers.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCountUpClock,
  computeInfiniteElapsedMs,
  resetInfiniteTimerState,
  startInfiniteTimer,
  pauseInfiniteTimer,
  finishInfiniteTimer,
  clipRunsToJoinTime,
  canEnableHardcoreForMode,
  enforceInfiniteModeRules,
  isIndependentRoomAllowedForTimer,
  resolveSyncedInfiniteTimerState,
  resolveFollowerInfiniteFinish,
  INFINITE_MIN_LOG_MS,
} from './infiniteEngine';
import {
  sanitizeRuns,
  serializeRunsForFirestore,
} from './infiniteEngine';
import {
  computeSyncedTimerDisplay,
  computeMemberLiveCountdown,
} from './roomEngine';
import {
  CLOCK_FONT_MAP,
  NOW_DISPLAY_TEXT,
  getClockFontInlineStyle,
  isEffectiveNowMode,
  formatTimeDisplay,
  formatMemberTimerText,
} from './clockDisplay';
import { DEFAULTS } from './constants';
import type { ClockStyle } from '../types';

test('formatCountUpClock counts up smoothly from 00:00 using Math.floor', () => {
  assert.equal(formatCountUpClock(0), '00:00');
  assert.equal(formatCountUpClock(999), '00:00');
  assert.equal(formatCountUpClock(1000), '00:01');
  assert.equal(formatCountUpClock(65_400), '01:05');
  assert.equal(formatCountUpClock(3_661_000), '1:01:01');
  assert.equal(formatCountUpClock(-500), '00:00');
});

test('Infinite timer accumulates across multiple pause and resume cycles without counting pause gaps', () => {
  const idle = resetInfiniteTimerState();
  const started = startInfiniteTimer(idle, 10_000, () => 'inf_1');
  assert.equal(started.status, 'running');
  assert.equal(started.mode, 'infinite');
  assert.equal(computeInfiniteElapsedMs(started, 15_500), 5_500);

  const paused = pauseInfiniteTimer(started, 20_000);
  assert.equal(paused.status, 'paused');
  assert.equal(paused.elapsedMs, 10_000);
  assert.deepEqual(paused.runs, [[10_000, 20_000]]);
  // Time elapsing during pause does not increase elapsedMs
  assert.equal(computeInfiniteElapsedMs(paused, 50_000), 10_000);

  const resumed = startInfiniteTimer(paused, 50_000, () => 'inf_2');
  assert.equal(resumed.sessionId, 'inf_1');
  assert.equal(computeInfiniteElapsedMs(resumed, 58_000), 18_000);

  const finished = finishInfiniteTimer(resumed, 65_000, () => 'fin_1');
  assert.equal(finished.totalElapsedMs, 25_000);
  assert.deepEqual(finished.runs, [
    [10_000, 20_000],
    [50_000, 65_000],
  ]);
  assert.equal(finished.shouldLog, true);
  assert.equal(finished.nextState.status, 'idle');
  assert.equal(finished.nextState.elapsedMs, 0);
});

test('finishInfiniteTimer discards sub-second accidental starts cleanly', () => {
  const idle = resetInfiniteTimerState();
  const started = startInfiniteTimer(idle, 1_000, () => 'inf_short');
  const finished = finishInfiniteTimer(started, 1_000 + INFINITE_MIN_LOG_MS - 1, () => 'fin_short');
  assert.equal(finished.shouldLog, false);
  assert.equal(finished.nextState.status, 'idle');
});

test('clipRunsToJoinTime credits late joiners only from joinedAt and excludes prior runs and pause gaps', () => {
  // Host ran [1000..11000] (10s), paused 10s, ran [21000..41000] (20s) -> host 30s total
  const hostRuns: [number, number][] = [
    [1_000, 11_000],
    [21_000, 41_000],
  ];

  // User joined before start -> full 30s
  assert.deepEqual(clipRunsToJoinTime(hostRuns, 500), {
    clippedRuns: [
      [1_000, 11_000],
      [21_000, 41_000],
    ],
    clippedMs: 30_000,
  });

  // User joined halfway through first run (at 6_000) -> 5s + 20s = 25s
  assert.deepEqual(clipRunsToJoinTime(hostRuns, 6_000), {
    clippedRuns: [
      [6_000, 11_000],
      [21_000, 41_000],
    ],
    clippedMs: 25_000,
  });

  // User joined during host pause (at 15_000) -> 0s from run 1 + full 20s from run 2
  assert.deepEqual(clipRunsToJoinTime(hostRuns, 15_000), {
    clippedRuns: [[21_000, 41_000]],
    clippedMs: 20_000,
  });

  // User joined mid second run (at 30_000) -> 11s
  assert.deepEqual(clipRunsToJoinTime(hostRuns, 30_000), {
    clippedRuns: [[30_000, 41_000]],
    clippedMs: 11_000,
  });

  // User joined after finish (at 41_000) -> 0s
  assert.deepEqual(clipRunsToJoinTime(hostRuns, 41_000), {
    clippedRuns: [],
    clippedMs: 0,
  });
});

test('resolveFollowerInfiniteFinish handles late joiner + deduplicates already processed finish events', () => {
  const finishEvent = {
    id: 'fin_abc',
    sessionId: 'inf_abc',
    finishedAt: 600_000,
    totalElapsedMs: 600_000,
    runs: [{ s: 0, e: 600_000 }],
  };

  // Late joiner joined at minute 4 (240_000ms) -> logs 6 minutes (360_000ms)
  const late = resolveFollowerInfiniteFinish(finishEvent, 240_000, new Set());
  assert.equal(late.shouldProcessEvent, true);
  assert.equal(late.shouldLogSession, true);
  assert.equal(late.elapsedMs, 360_000);
  assert.equal(late.clippedForLateJoin, true);

  // Duplicate snapshot replay does NOT double log
  const replay = resolveFollowerInfiniteFinish(finishEvent, 240_000, new Set(['fin_abc']));
  assert.equal(replay.shouldProcessEvent, false);
  assert.equal(replay.shouldLogSession, false);
});

test('Hardcore Mode and Independent Study Rooms are forbidden when Infinite Mode is active', () => {
  assert.equal(canEnableHardcoreForMode('infinite'), false);
  assert.equal(canEnableHardcoreForMode('pomodoro'), true);

  const normalized = enforceInfiniteModeRules({
    ...DEFAULTS.timer,
    mode: 'infinite',
    hardcoreMode: true,
    flowMode: true,
  });
  assert.equal(normalized.mode, 'infinite');
  assert.equal(normalized.hardcoreMode, false);
  assert.equal(normalized.flowMode, false);

  assert.equal(isIndependentRoomAllowedForTimer('infinite'), false);
  assert.equal(isIndependentRoomAllowedForTimer('pomodoro', 'infinite'), false);
  assert.equal(isIndependentRoomAllowedForTimer('pomodoro', 'standard'), true);
});

test('resolveSyncedInfiniteTimerState reconstructs follower running infinite timer accurately without double-counting', () => {
  const synced = resolveSyncedInfiniteTimerState(
    {
      mode: 'infinite',
      status: 'running',
      runs: [{ s: 1_000, e: 11_000 }],
      runStart: 20_000,
      startedAt: 1_000,
      sessionId: 'inf_room_1',
    },
    undefined,
    25_000
  );
  assert.equal(synced.mode, 'infinite');
  assert.equal(synced.status, 'running');
  assert.equal(synced.elapsedMs, 10_000);
  assert.equal(computeInfiniteElapsedMs(synced, 25_000), 15_000);
  assert.equal(synced.sessionId, 'inf_room_1');

  // Regression guard: empty runs array must ignore stale elapsedMs when runStart is active
  const idle = resetInfiniteTimerState();
  const started = startInfiniteTimer(idle, 10_000, () => 'inf_no_compound');
  const polluted = { ...started, elapsedMs: 500 };
  assert.equal(computeInfiniteElapsedMs(polluted, 12_000), 2_000);
});

test('serializeRunsForFirestore and sanitizeRuns round-trip Firestore-safe { s, e } objects', () => {
  const serialized = serializeRunsForFirestore([
    [1_000, 12_000],
    [20_000, 35_000],
    [50_000, 40_000], // invalid inverted interval filtered out
  ]);
  assert.deepEqual(serialized, [
    { s: 1_000, e: 12_000 },
    { s: 20_000, e: 35_000 },
  ]);
  assert.deepEqual(sanitizeRuns(serialized), [
    [1_000, 12_000],
    [20_000, 35_000],
  ]);
});

test('computeSyncedTimerDisplay and computeMemberLiveCountdown handle Infinite mode across running/paused/idle', () => {
  const now = 100_000;
  const running = computeSyncedTimerDisplay(
    {
      mode: 'infinite',
      status: 'running',
      phase: 'focus',
      remainingMs: 0,
      durationMs: 0,
      cycle: 2,
      startedAt: 10_000,
      runs: [{ s: 10_000, e: 25_000 }],
      runStart: 80_000,
      targetEndTime: null,
    },
    now
  );
  assert.equal(running?.mode, 'infinite');
  assert.equal(running?.status, 'running');
  assert.equal(running?.elapsedMs, 35_000); // 15s + 20s

  const paused = computeSyncedTimerDisplay(
    {
      mode: 'infinite',
      status: 'paused',
      phase: 'focus',
      remainingMs: 0,
      durationMs: 0,
      cycle: 2,
      startedAt: 10_000,
      runs: [{ s: 10_000, e: 25_000 }],
      runStart: null,
      targetEndTime: null,
    },
    now
  );
  assert.equal(paused?.status, 'paused');
  assert.equal(paused?.elapsedMs, 15_000);

  const idle = computeSyncedTimerDisplay(
    {
      mode: 'infinite',
      status: 'idle',
      phase: 'focus',
      remainingMs: 0,
      durationMs: 0,
      cycle: 0,
      startedAt: null,
      runs: [],
      runStart: null,
      targetEndTime: null,
    },
    now
  );
  assert.equal(idle?.status, 'idle');
  assert.equal(idle?.elapsedMs, 0);

  const memberLive = computeMemberLiveCountdown(
    {
      status: 'focusing',
      timerMode: 'infinite',
      timerElapsedMs: 12_000,
      timerRunStart: 90_000,
    },
    now
  );
  assert.equal(memberLive?.mode, 'infinite');
  assert.equal(memberLive?.isRunning, true);
  assert.equal(memberLive?.elapsedMs, 22_000);
});

test('clockDisplay helpers map all 13 ClockStyles and enforce NOW display consistently', () => {
  const styles = Object.keys(CLOCK_FONT_MAP) as ClockStyle[];
  assert.equal(styles.length, 13);
  for (const style of styles) {
    const css = getClockFontInlineStyle(style);
    assert.ok(css.fontFamily);
    assert.ok(typeof css.fontWeight === 'number');
  }

  assert.equal(isEffectiveNowMode(false, false), false);
  assert.equal(isEffectiveNowMode(true, false), true);
  assert.equal(isEffectiveNowMode(false, true), true);

  assert.equal(formatTimeDisplay('12:34', false), '12:34');
  assert.equal(formatTimeDisplay('12:34', true), NOW_DISPLAY_TEXT);
  assert.equal(formatMemberTimerText('18:40', false, true), NOW_DISPLAY_TEXT);
  assert.equal(formatMemberTimerText('18:40', true, false), NOW_DISPLAY_TEXT);
  assert.equal(formatMemberTimerText('18:40', false, false), '18:40');
});
