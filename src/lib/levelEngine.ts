import type { Session } from '../types';
import { getLocalStartOfDay, toLocalDateKey } from './statsEngine';
import { DAY_MS, splitSessionByDay } from './sessionLog';

export const SEASON_NUMBER = 1;
export const SEASON_LABEL = 'Season 1';
export const MIN_SEASON_LEVEL = 1;
export const MAX_SEASON_LEVEL = 190;
export const HARDCORE_LEVEL_MULTIPLIER = 2.5;
export const MAX_STREAK_PENALTY_LEVELS = 5;

export interface LevelTierInfo {
  name: string;
  key: 'spark' | 'ember' | 'blaze' | 'vanguard' | 'warlord' | 'ascendant' | 'mythic' | 'legend';
  icon: string;
}

export interface SeasonLevelSummary {
  season: number;
  seasonLabel: string;
  level: number;
  rawLevel: number;
  maxLevel: number;
  isMaxLevel: boolean;
  tier: LevelTierInfo;
  // Hours breakdown
  rawFocusHours: number;
  normalFocusHours: number;
  hardcoreFocusHours: number;
  hardcoreBonusHours: number;
  effectiveFocusHours: number;
  // Progression within current level
  hoursIntoLevel: number;
  hoursForNextLevel: number;
  hoursRemainingForNext: number;
  progressRatio: number;
  progressPercent: number;
  // Fatal streak penalty breakdown
  streakBreaks: number;
  missedStreakDays: number;
  streakPenaltyLevels: number;
  maxPenaltyLevels: number;
}

/**
 * Progressive difficulty curve: every single level requires strictly more
 * effective focus hours than the one before it, up to Season Max 190.
 */
export function hoursRequiredForNextLevel(level: number): number {
  const safeLv = Math.max(MIN_SEASON_LEVEL, Math.min(MAX_SEASON_LEVEL - 1, Math.floor(level)));
  const offset = safeLv - 1;
  return Number((0.25 + 0.045 * offset + 0.00038 * offset * offset).toFixed(4));
}

/**
 * Total cumulative effective focus hours required to reach `targetLevel` (1..190).
 */
export function cumulativeHoursForLevel(targetLevel: number): number {
  const safeLv = Math.max(MIN_SEASON_LEVEL, Math.min(MAX_SEASON_LEVEL, Math.floor(targetLevel)));
  let total = 0;
  for (let lv = 1; lv < safeLv; lv++) {
    total += hoursRequiredForNextLevel(lv);
  }
  return Number(total.toFixed(4));
}

export function getLevelTier(level: number): LevelTierInfo {
  const lv = Math.max(MIN_SEASON_LEVEL, Math.min(MAX_SEASON_LEVEL, Math.floor(level)));
  if (lv >= MAX_SEASON_LEVEL) {
    return { name: 'Season Legend', key: 'legend', icon: '👑' };
  }
  if (lv >= 170) return { name: 'Mythic', key: 'mythic', icon: '🌌' };
  if (lv >= 130) return { name: 'Ascendant', key: 'ascendant', icon: '🔱' };
  if (lv >= 90) return { name: 'Warlord', key: 'warlord', icon: '⚔️' };
  if (lv >= 50) return { name: 'Vanguard', key: 'vanguard', icon: '🛡️' };
  if (lv >= 25) return { name: 'Blaze', key: 'blaze', icon: '⚡' };
  if (lv >= 10) return { name: 'Ember', key: 'ember', icon: '🔥' };
  return { name: 'Spark', key: 'spark', icon: '✦' };
}

function dateKeyToUtcDayNumber(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / 86400000);
}

/**
 * Compute fatal streak loss penalty from chronological session history.
 * Breaking an active daily streak subtracts 1 level, and constant missed days
 * stack up to MAX_STREAK_PENALTY_LEVELS (5 levels).
 */
export function computeStreakPenalty(
  dailyFocusMap: Map<string, number>,
  streakGoalMinutes: number = 25,
  referenceDate: Date = new Date()
): { streakBreaks: number; missedStreakDays: number; streakPenaltyLevels: number } {
  const goalMs = Math.max(1, streakGoalMinutes) * 60000;
  const todayMidnight = getLocalStartOfDay(referenceDate);
  const todayKey = toLocalDateKey(todayMidnight);
  const todayDayNum = dateKeyToUtcDayNumber(todayKey);
  const yesterdayDayNum = todayDayNum - 1;

  const goalDayNums = Array.from(dailyFocusMap.entries())
    .filter(([, ms]) => ms >= goalMs)
    .map(([k]) => dateKeyToUtcDayNumber(k))
    .filter(dayNum => dayNum <= todayDayNum)
    .sort((a, b) => a - b);

  if (goalDayNums.length === 0) {
    return { streakBreaks: 0, missedStreakDays: 0, streakPenaltyLevels: 0 };
  }

  let streakBreaks = 0;
  let missedStreakDays = 0;
  let totalPenaltyUnits = 0;

  // Check gaps between consecutive goal-met days
  for (let i = 0; i < goalDayNums.length - 1; i++) {
    const gap = goalDayNums[i + 1] - goalDayNums[i] - 1;
    if (gap >= 1) {
      streakBreaks += 1;
      missedStreakDays += gap;
      totalPenaltyUnits += gap;
    }
  }

  // Check trailing gap after the most recent goal-met day up to yesterday
  // (Today is still in progress until midnight, unless today itself has no focus and yesterday was missed)
  const lastGoalDayNum = goalDayNums[goalDayNums.length - 1];
  if (lastGoalDayNum < yesterdayDayNum) {
    const trailingMissed = yesterdayDayNum - lastGoalDayNum;
    streakBreaks += 1;
    missedStreakDays += trailingMissed;
    totalPenaltyUnits += trailingMissed;
  }

  const streakPenaltyLevels = Math.min(MAX_STREAK_PENALTY_LEVELS, totalPenaltyUnits);
  return { streakBreaks, missedStreakDays, streakPenaltyLevels };
}

/**
 * Compute full Season 1 Level state directly from focus sessions, Hardcore bonus,
 * and fatal streak-break penalties.
 */
export function computeSeasonLevel(
  sessions: Session[],
  streakGoalMinutes: number = 25,
  referenceDate: Date = new Date()
): SeasonLevelSummary {
  let rawFocusMs = 0;
  let normalFocusMs = 0;
  let hardcoreFocusMs = 0;
  let effectiveFocusMs = 0;

  const dailyFocusMap = new Map<string, number>();

  for (const s of sessions) {
    if (!s || s.kind !== 'focus' || typeof s.start !== 'number' || typeof s.end !== 'number' || s.end < s.start) {
      continue;
    }
    const duration = Math.max(0, Math.min(Number(s.ms) || 0, s.end - s.start));
    if (duration <= 0) continue;

    rawFocusMs += duration;
    for (const [dayKey, v] of splitSessionByDay({ ...s, ms: duration })) {
      dailyFocusMap.set(dayKey, Math.min(DAY_MS, (dailyFocusMap.get(dayKey) || 0) + v));
    }

    if (s.hardcore && s.completed) {
      hardcoreFocusMs += duration;
      effectiveFocusMs += duration * HARDCORE_LEVEL_MULTIPLIER;
    } else {
      normalFocusMs += duration;
      effectiveFocusMs += duration;
    }
  }

  const rawFocusHours = rawFocusMs / 3600000;
  const normalFocusHours = normalFocusMs / 3600000;
  const hardcoreFocusHours = hardcoreFocusMs / 3600000;
  const effectiveFocusHours = effectiveFocusMs / 3600000;
  const hardcoreBonusHours = Math.max(0, effectiveFocusHours - rawFocusHours);

  // Determine raw earned level from effective focus hours
  let rawLevel = MIN_SEASON_LEVEL;
  let remainingHours = effectiveFocusHours;
  while (rawLevel < MAX_SEASON_LEVEL) {
    const needed = hoursRequiredForNextLevel(rawLevel);
    if (remainingHours + 1e-9 >= needed) {
      remainingHours = Math.max(0, remainingHours - needed);
      rawLevel += 1;
    } else {
      break;
    }
  }

  const { streakBreaks, missedStreakDays, streakPenaltyLevels } = computeStreakPenalty(
    dailyFocusMap,
    streakGoalMinutes,
    referenceDate
  );

  // Losing streak is fatal: subtracts up to 5 levels, floored at Lv. 1
  const level = Math.max(
    MIN_SEASON_LEVEL,
    Math.min(MAX_SEASON_LEVEL, rawLevel - streakPenaltyLevels)
  );
  const isMaxLevel = level >= MAX_SEASON_LEVEL;

  // Map progress cleanly into the displayed level's requirement bar
  const rawNeeded = rawLevel < MAX_SEASON_LEVEL ? hoursRequiredForNextLevel(rawLevel) : hoursRequiredForNextLevel(MAX_SEASON_LEVEL - 1);
  const rawProgressRatio = rawLevel >= MAX_SEASON_LEVEL ? 1 : Math.max(0, Math.min(0.9999, remainingHours / rawNeeded));

  const hoursForNextLevel = isMaxLevel ? 0 : hoursRequiredForNextLevel(level);
  const progressRatio = isMaxLevel ? 1 : rawProgressRatio;
  const hoursIntoLevel = isMaxLevel ? 0 : Number((progressRatio * hoursForNextLevel).toFixed(2));
  const hoursRemainingForNext = isMaxLevel
    ? 0
    : Number(Math.max(0, hoursForNextLevel - hoursIntoLevel).toFixed(2));
  const progressPercent = isMaxLevel ? 100 : Math.min(99, Math.round(progressRatio * 100));

  return {
    season: SEASON_NUMBER,
    seasonLabel: SEASON_LABEL,
    level,
    rawLevel,
    maxLevel: MAX_SEASON_LEVEL,
    isMaxLevel,
    tier: getLevelTier(level),
    rawFocusHours: Number(rawFocusHours.toFixed(2)),
    normalFocusHours: Number(normalFocusHours.toFixed(2)),
    hardcoreFocusHours: Number(hardcoreFocusHours.toFixed(2)),
    hardcoreBonusHours: Number(hardcoreBonusHours.toFixed(2)),
    effectiveFocusHours: Number(effectiveFocusHours.toFixed(2)),
    hoursIntoLevel,
    hoursForNextLevel: Number(hoursForNextLevel.toFixed(2)),
    hoursRemainingForNext,
    progressRatio,
    progressPercent,
    streakBreaks,
    missedStreakDays,
    streakPenaltyLevels,
    maxPenaltyLevels: MAX_STREAK_PENALTY_LEVELS,
  };
}

export function clampSeasonLevel(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return MIN_SEASON_LEVEL;
  return Math.max(MIN_SEASON_LEVEL, Math.min(MAX_SEASON_LEVEL, Math.floor(n)));
}

export function formatHoursCompact(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '0h';
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60));
    return `${mins}m`;
  }
  return `${hours.toFixed(hours >= 100 ? 0 : 1).replace(/\.0$/, '')}h`;
}
