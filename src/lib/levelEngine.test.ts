import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SEASON_LEVEL,
  MAX_STREAK_PENALTY_LEVELS,
  HARDCORE_LEVEL_MULTIPLIER,
  computeSeasonLevel,
  hoursRequiredForNextLevel,
  cumulativeHoursForLevel,
  getLevelTier,
} from './levelEngine';
import { addLocalDays, getLocalStartOfDay } from './statsEngine';
import type { Session } from '../types';

test('each level strictly gets harder all the way up to max level 190', () => {
  for (let lv = 1; lv < MAX_SEASON_LEVEL - 1; lv++) {
    assert.ok(
      hoursRequiredForNextLevel(lv + 1) > hoursRequiredForNextLevel(lv),
      `Expected Lv ${lv + 1} to require more hours than Lv ${lv}`
    );
  }
  assert.ok(hoursRequiredForNextLevel(1) < 1);
  assert.ok(hoursRequiredForNextLevel(189) > 20);
});

test('focus hours determine level and Hardcore completed sessions give 2.5x progress', () => {
  const ref = new Date('2026-11-24T12:00:00');
  const start = getLocalStartOfDay(ref).getTime() + 9 * 3600000;

  const normalSessions: Session[] = [
    {
      id: 'n1',
      kind: 'focus',
      start,
      end: start + 2 * 3600000,
      ms: 2 * 3600000,
      completed: true,
    },
  ];
  const hardcoreSessions: Session[] = [
    {
      id: 'h1',
      kind: 'focus',
      start,
      end: start + 2 * 3600000,
      ms: 2 * 3600000,
      completed: true,
      hardcore: true,
    },
  ];

  const normalSummary = computeSeasonLevel(normalSessions, 25, ref);
  const hardcoreSummary = computeSeasonLevel(hardcoreSessions, 25, ref);

  assert.equal(normalSummary.effectiveFocusHours, 2);
  assert.equal(hardcoreSummary.effectiveFocusHours, 2 * HARDCORE_LEVEL_MULTIPLIER);
  assert.equal(hardcoreSummary.hardcoreBonusHours, 3);
  assert.ok(
    hardcoreSummary.level > normalSummary.level,
    `Hardcore level (${hardcoreSummary.level}) should exceed normal level (${normalSummary.level})`
  );
});

test('losing streak is fatal and subtracts 1 to max 5 levels when broken constantly', () => {
  const ref = new Date('2026-11-24T12:00:00');
  const today = getLocalStartOfDay(ref);

  // Build 10 hours on day -10 (gives a solid base level well above 6), then break streak for 9 days
  const dMinus10 = addLocalDays(today, -10).getTime() + 10 * 3600000;
  const sessionsLongSlump: Session[] = [
    {
      id: 's1',
      kind: 'focus',
      start: dMinus10,
      end: dMinus10 + 10 * 3600000,
      ms: 10 * 3600000,
      completed: true,
    },
  ];
  const slumpSummary = computeSeasonLevel(sessionsLongSlump, 25, ref);
  assert.ok(slumpSummary.rawLevel > 10);
  assert.equal(slumpSummary.streakPenaltyLevels, MAX_STREAK_PENALTY_LEVELS);
  assert.equal(slumpSummary.level, slumpSummary.rawLevel - MAX_STREAK_PENALTY_LEVELS);

  // Breaking exactly 1 day (focused day -2, missed day -1) subtracts exactly 1 level
  const dMinus2 = addLocalDays(today, -2).getTime() + 10 * 3600000;
  const oneBreakSessions: Session[] = [
    {
      id: 's2',
      kind: 'focus',
      start: dMinus2,
      end: dMinus2 + 4 * 3600000,
      ms: 4 * 3600000,
      completed: true,
    },
  ];
  const oneBreakSummary = computeSeasonLevel(oneBreakSessions, 25, ref);
  assert.equal(oneBreakSummary.streakPenaltyLevels, 1);
  assert.equal(oneBreakSummary.level, oneBreakSummary.rawLevel - 1);

  // Active unbroken streak up to yesterday has 0 penalty
  const dMinus1 = addLocalDays(today, -1).getTime() + 10 * 3600000;
  const intactSummary = computeSeasonLevel(
    [
      {
        id: 's3',
        kind: 'focus',
        start: dMinus1,
        end: dMinus1 + 4 * 3600000,
        ms: 4 * 3600000,
        completed: true,
      },
    ],
    25,
    ref
  );
  assert.equal(intactSummary.streakPenaltyLevels, 0);
  assert.equal(intactSummary.level, intactSummary.rawLevel);
});

test('season level caps cleanly at 190 MAX and unlocks Season Legend tier', () => {
  const ref = new Date('2026-11-24T12:00:00');
  const dMinus1 = addLocalDays(getLocalStartOfDay(ref), -1).getTime() + 3600000;
  const massiveHours = cumulativeHoursForLevel(190) + 500;
  const sessions: Session[] = [
    {
      id: 'legend',
      kind: 'focus',
      start: dMinus1,
      end: dMinus1 + massiveHours * 3600000,
      ms: massiveHours * 3600000,
      completed: true,
    },
  ];

  const summary = computeSeasonLevel(sessions, 25, ref);
  assert.equal(summary.level, 190);
  assert.equal(summary.isMaxLevel, true);
  assert.equal(summary.progressPercent, 100);
  assert.equal(getLevelTier(190).name, 'Season Legend');
});
