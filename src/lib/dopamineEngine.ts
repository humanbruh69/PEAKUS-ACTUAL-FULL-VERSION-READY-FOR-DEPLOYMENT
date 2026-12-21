export const XP_PER_TODO = 25;
export const XP_PER_SESSION_BASE = 60;
export const COMBO_WINDOW_MS = 6_000;
export const MAX_COMBO_MULTIPLIER = 10;

export interface DopamineProfileStats {
  xp: number;
  level: number;
  combo: number;
  bestCombo: number;
  lastComboAt: number;
  completedTodos: number;
  completedSessions: number;
  updatedAt: number;
}

export interface DopaminePrefs {
  soundFxEnabled: boolean;
  keystrokesEnabled: boolean;
}

export interface LevelProgressInfo {
  level: number;
  totalXp: number;
  xpInLevel: number;
  xpForNextLevel: number;
  progressRatio: number;
  progressPercent: number;
}

export interface XpAwardOutcome {
  nextStats: DopamineProfileStats;
  xpGained: number;
  combo: number;
  leveledUp: boolean;
  levelInfo: LevelProgressInfo;
}

export const DEFAULT_DOPAMINE_STATS: DopamineProfileStats = {
  xp: 0,
  level: 1,
  combo: 0,
  bestCombo: 0,
  lastComboAt: 0,
  completedTodos: 0,
  completedSessions: 0,
  updatedAt: 0,
};

export const DEFAULT_DOPAMINE_PREFS: DopaminePrefs = {
  soundFxEnabled: true,
  keystrokesEnabled: true,
};

/**
 * Total XP required to clear a single level (scales smoothly: Lv 1->2 = 100, Lv 2->3 = 160, etc.).
 */
export function xpNeededForLevel(level: number): number {
  const safeLv = Math.max(1, Math.floor(level));
  return 100 + (safeLv - 1) * 60;
}

export function computeLevelFromXp(rawXp: number): LevelProgressInfo {
  const totalXp = Number.isFinite(rawXp) ? Math.max(0, Math.floor(rawXp)) : 0;
  let level = 1;
  let remaining = totalXp;
  let needed = xpNeededForLevel(level);

  while (remaining >= needed && level < 999) {
    remaining -= needed;
    level += 1;
    needed = xpNeededForLevel(level);
  }

  const progressRatio = needed > 0 ? Math.max(0, Math.min(1, remaining / needed)) : 1;
  const progressPercent = Math.round(progressRatio * 100);

  return {
    level,
    totalXp,
    xpInLevel: remaining,
    xpForNextLevel: needed,
    progressRatio,
    progressPercent,
  };
}

export function getLiveCombo(
  stats: DopamineProfileStats,
  now = Date.now()
): number {
  if (!stats.combo || stats.combo <= 0 || !stats.lastComboAt) return 0;
  if (now - stats.lastComboAt > COMBO_WINDOW_MS) return 0;
  return Math.max(0, Math.min(MAX_COMBO_MULTIPLIER, Math.floor(stats.combo)));
}

export function decayComboIfExpired(
  stats: DopamineProfileStats,
  now = Date.now()
): DopamineProfileStats {
  const live = getLiveCombo(stats, now);
  if (live === stats.combo) return stats;
  return {
    ...stats,
    combo: live,
  };
}

export function computeTodoComboBonusXp(combo: number): number {
  const c = Math.max(1, Math.min(MAX_COMBO_MULTIPLIER, Math.floor(combo)));
  return XP_PER_TODO + (c - 1) * 5;
}

export function awardTodoXp(
  stats: DopamineProfileStats,
  now = Date.now()
): XpAwardOutcome {
  const clean = sanitizeDopamineStats(stats);
  const activeCombo = getLiveCombo(clean, now);
  const nextCombo = Math.min(MAX_COMBO_MULTIPLIER, activeCombo + 1);
  const xpGained = computeTodoComboBonusXp(nextCombo);
  const nextXp = clean.xp + xpGained;
  const prevLevel = computeLevelFromXp(clean.xp).level;
  const levelInfo = computeLevelFromXp(nextXp);

  const nextStats: DopamineProfileStats = {
    xp: nextXp,
    level: levelInfo.level,
    combo: nextCombo,
    bestCombo: Math.max(clean.bestCombo, nextCombo),
    lastComboAt: now,
    completedTodos: clean.completedTodos + 1,
    completedSessions: clean.completedSessions,
    updatedAt: now,
  };

  return {
    nextStats,
    xpGained,
    combo: nextCombo,
    leveledUp: levelInfo.level > prevLevel,
    levelInfo,
  };
}

export function computeSessionXpReward(durationMs: number): number {
  const mins = Number.isFinite(durationMs) ? Math.max(0, Math.round(durationMs / 60000)) : 25;
  // Base 60 XP for >=25m sessions, scaling modestly with longer deep-work blocks
  if (mins <= 25) return XP_PER_SESSION_BASE;
  return XP_PER_SESSION_BASE + Math.min(90, Math.round((mins - 25) * 1.5));
}

export function awardSessionXp(
  stats: DopamineProfileStats,
  durationMs: number,
  now = Date.now()
): XpAwardOutcome {
  const clean = sanitizeDopamineStats(stats);
  const activeCombo = getLiveCombo(clean, now);
  const nextCombo = Math.min(MAX_COMBO_MULTIPLIER, activeCombo + 1);
  const xpGained = computeSessionXpReward(durationMs) + (nextCombo - 1) * 5;
  const nextXp = clean.xp + xpGained;
  const prevLevel = computeLevelFromXp(clean.xp).level;
  const levelInfo = computeLevelFromXp(nextXp);

  const nextStats: DopamineProfileStats = {
    xp: nextXp,
    level: levelInfo.level,
    combo: nextCombo,
    bestCombo: Math.max(clean.bestCombo, nextCombo),
    lastComboAt: now,
    completedTodos: clean.completedTodos,
    completedSessions: clean.completedSessions + 1,
    updatedAt: now,
  };

  return {
    nextStats,
    xpGained,
    combo: nextCombo,
    leveledUp: levelInfo.level > prevLevel,
    levelInfo,
  };
}

export function sanitizeDopamineStats(raw: unknown): DopamineProfileStats {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_DOPAMINE_STATS };
  }
  const r = raw as Record<string, unknown>;
  const rawXp = Number(r.xp);
  const xp = Number.isFinite(rawXp) ? Math.max(0, Math.floor(rawXp)) : 0;
  const levelInfo = computeLevelFromXp(xp);
  const rawCombo = Number(r.combo);
  const combo = Number.isFinite(rawCombo)
    ? Math.max(0, Math.min(MAX_COMBO_MULTIPLIER, Math.floor(rawCombo)))
    : 0;
  const rawBest = Number(r.bestCombo);
  const bestCombo = Number.isFinite(rawBest)
    ? Math.max(combo, Math.min(MAX_COMBO_MULTIPLIER, Math.floor(rawBest)))
    : combo;
  const lastComboAt = Number.isFinite(Number(r.lastComboAt))
    ? Math.max(0, Math.floor(Number(r.lastComboAt)))
    : 0;
  const completedTodos = Number.isFinite(Number(r.completedTodos))
    ? Math.max(0, Math.floor(Number(r.completedTodos)))
    : 0;
  const completedSessions = Number.isFinite(Number(r.completedSessions))
    ? Math.max(0, Math.floor(Number(r.completedSessions)))
    : 0;
  const updatedAt = Number.isFinite(Number(r.updatedAt))
    ? Math.max(0, Math.floor(Number(r.updatedAt)))
    : 0;

  return {
    xp,
    level: levelInfo.level,
    combo,
    bestCombo,
    lastComboAt,
    completedTodos,
    completedSessions,
    updatedAt,
  };
}

export function sanitizeDopaminePrefs(raw: unknown): DopaminePrefs {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_DOPAMINE_PREFS };
  }
  const r = raw as Record<string, unknown>;
  return {
    soundFxEnabled: typeof r.soundFxEnabled === 'boolean' ? r.soundFxEnabled : true,
    keystrokesEnabled: typeof r.keystrokesEnabled === 'boolean' ? r.keystrokesEnabled : true,
  };
}
