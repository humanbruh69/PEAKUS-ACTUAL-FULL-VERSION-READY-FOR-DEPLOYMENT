/**
 * bountyEngine.ts
 *
 * Pure deterministic calculations for the One Piece-style Bounty system:
 * seeding, session earnings, daily inactivity decay with weekly Streak Freeze,
 * tier evaluation (including Pirate King dual threshold), progress bars, and local fallback cache.
 *
 * Edge cases handled:
 * - Nobody starts at 0 (clamped level >= 1 guarantees bounty >= 100,000).
 * - Pirate King requires BOTH bounty >= 5B AND totalFocusHours >= 5000.
 * - Decay floor uses Math.ceil(0.6 * peakBounty) so integer bounty strictly satisfies Firestore rule `bounty >= peakBounty * 0.6`.
 * - Same-day decay guard (`lastDecayCheck === today`) guarantees decay never applies twice in one local day.
 * - Dry-run helper `simulateBountyLifecycle` lets tests & UI verify multi-day behavior without mutating storage.
 */

import {
  BOUNTY_DECAY_MAX_RATE,
  BOUNTY_DECAY_PER_MISSED_DAY,
  BOUNTY_HARDCORE_BONUS,
  BOUNTY_MAX_CAP,
  BOUNTY_MIN_FLOOR,
  BOUNTY_PEAK_FLOOR_RATIO,
  BOUNTY_PER_MINUTE_BASE,
  BOUNTY_POSTER_COPY,
  BOUNTY_SEED_HOUR_MULTIPLIER,
  BOUNTY_SEED_LEVEL_MULTIPLIER,
  BOUNTY_STORAGE_KEY,
  BOUNTY_STREAK_BONUS_MAX_DAYS,
  BOUNTY_STREAK_BONUS_PER_DAY,
  BOUNTY_TIERS,
  BOUNTY_VERSION,
  PIRATE_KING_MIN_BOUNTY,
  PIRATE_KING_MIN_FOCUS_HOURS,
  VALID_BOUNTY_TIERS,
  type BountyTierDefinition,
  type BountyTierName,
} from './bountyConfig';
import { toLocalDateKey } from './statsEngine';

export interface BountyRecord {
  bounty: number;
  peakBounty: number;
  bountyTier: BountyTierName;
  bountyVersion: number;
  lastActiveDate: string | null;
  lastDecayCheck: string | null;
  streakFreezeWeek: string | null;
  streakResetDate?: string | null;
}

export interface BountySeedResult {
  record: BountyRecord;
  seededNow: boolean;
}

export interface BountyEarnResult {
  record: BountyRecord;
  earned: number;
  previousBounty: number;
}

export interface BountyDecayResult {
  record: BountyRecord;
  missedDays: number;
  decayed: boolean;
  droppedAmount: number;
  freezeConsumed: boolean;
  streakReset: boolean;
  skippedSameDay: boolean;
}

export interface BountyTierProgress {
  currentTier: BountyTierDefinition;
  nextTier: BountyTierDefinition | null;
  progressPercent: number;
  remainingLabel: string;
  isMaxTier: boolean;
  bountyRemaining: number;
  hoursRemaining: number;
}

/**
 * Clamp and sanitize a numeric bounty integer within safe rules bounds.
 */
export function clampBountyValue(raw: unknown, fallback = BOUNTY_MIN_FLOOR): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(BOUNTY_MIN_FLOOR, Math.min(BOUNTY_MAX_CAP, Math.round(n)));
}

/**
 * Compute initial seed bounty when a user's bounty is undefined:
 * `max(100000 * level^2, focusHours * 1000000)`. Never returns 0.
 */
export function computeSeedBounty(level: number, focusHours: number): number {
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1));
  const safeHours = Math.max(0, Number(focusHours) || 0);
  const fromLevel = BOUNTY_SEED_LEVEL_MULTIPLIER * safeLevel * safeLevel;
  const fromHours = safeHours * BOUNTY_SEED_HOUR_MULTIPLIER;
  return clampBountyValue(Math.max(fromLevel, fromHours), BOUNTY_MIN_FLOOR);
}

/**
 * Compute Berry earned from a completed focus session:
 * `minutes * (1000000/60) * (1 + 0.25 if hardcore) * (1 + min(streak, 20) * 0.01)`.
 */
export function computeEarnedBounty(
  minutes: number,
  isHardcore: boolean,
  streakDays: number
): number {
  const safeMinutes = Math.max(0, Number(minutes) || 0);
  if (safeMinutes <= 0) return 0;
  const hardcoreMult = isHardcore ? 1 + BOUNTY_HARDCORE_BONUS : 1;
  const cappedStreak = Math.min(
    BOUNTY_STREAK_BONUS_MAX_DAYS,
    Math.max(0, Math.floor(Number(streakDays) || 0))
  );
  const streakMult = 1 + cappedStreak * BOUNTY_STREAK_BONUS_PER_DAY;
  const rawEarned = safeMinutes * BOUNTY_PER_MINUTE_BASE * hardcoreMult * streakMult;
  return Math.max(1, Math.round(rawEarned));
}

/**
 * Determine the pirate's Bounty Tier.
 * Pirate King requires BOTH bounty >= 5,000,000,000 AND totalFocusHours >= 5000.
 */
export function getBountyTier(bounty: number, totalFocusHours: number = 0): BountyTierName {
  const safeBounty = Math.max(0, Number(bounty) || 0);
  const safeHours = Math.max(0, Number(totalFocusHours) || 0);

  if (safeBounty >= PIRATE_KING_MIN_BOUNTY && safeHours >= PIRATE_KING_MIN_FOCUS_HOURS) {
    return 'Pirate King';
  }
  if (safeBounty >= 1_000_000_000) return 'Yonko';
  if (safeBounty >= 300_000_000) return 'Warlord';
  if (safeBounty >= 50_000_000) return 'Supernova';
  return 'Rookie';
}

export function getBountyTierDefinition(tier: BountyTierName): BountyTierDefinition {
  return BOUNTY_TIERS.find(t => t.name === tier) || BOUNTY_TIERS[0];
}

export function sanitizeBountyTier(raw: unknown, bounty: number, totalFocusHours = 0): BountyTierName {
  if (typeof raw === 'string' && VALID_BOUNTY_TIERS.has(raw as BountyTierName)) {
    return raw as BountyTierName;
  }
  return getBountyTier(bounty, totalFocusHours);
}

/**
 * Format Berry amount for Wanted Poster: "฿ 348,000,000"
 */
export function formatPosterBounty(bounty: number): string {
  const safe = Math.max(0, Math.round(Number(bounty) || 0));
  return `${BOUNTY_POSTER_COPY.currencySymbol} ${safe.toLocaleString('en-US')}`;
}

/**
 * Format compact Berry amount for badges, progress strings, and study room pills:
 * e.g., 52,000,000 -> "52M", 1,250,000,000 -> "1.25B", 450,000 -> "450K".
 */
export function formatCompactBountyNumber(amount: number): string {
  const safe = Math.max(0, Math.round(Number(amount) || 0));
  if (safe >= 1_000_000_000) {
    const val = safe / 1_000_000_000;
    return `${Number(val.toFixed(val >= 10 ? 1 : 2)).toString()}B`;
  }
  if (safe >= 1_000_000) {
    const val = safe / 1_000_000;
    return `${Number(val.toFixed(val >= 100 || Number.isInteger(val) ? 0 : 1)).toString()}M`;
  }
  if (safe >= 1_000) {
    const val = safe / 1_000;
    return `${Math.round(val)}K`;
  }
  return String(safe);
}

/**
 * Compute progress bar percentage & next tier label (e.g. "52M to Yonko").
 */
export function getNextBountyTierProgress(
  bounty: number,
  totalFocusHours: number = 0
): BountyTierProgress {
  const safeBounty = Math.max(0, Math.round(Number(bounty) || 0));
  const safeHours = Math.max(0, Number(totalFocusHours) || 0);
  const currentTierName = getBountyTier(safeBounty, safeHours);
  const currentTier = getBountyTierDefinition(currentTierName);

  if (currentTierName === 'Pirate King') {
    return {
      currentTier,
      nextTier: null,
      progressPercent: 100,
      remainingLabel: 'Max Tier · Pirate King',
      isMaxTier: true,
      bountyRemaining: 0,
      hoursRemaining: 0,
    };
  }

  const nextIndex = BOUNTY_TIERS.findIndex(t => t.name === currentTierName) + 1;
  const nextTier = BOUNTY_TIERS[nextIndex] || null;
  if (!nextTier) {
    return {
      currentTier,
      nextTier: null,
      progressPercent: 100,
      remainingLabel: 'Max Tier',
      isMaxTier: true,
      bountyRemaining: 0,
      hoursRemaining: 0,
    };
  }

  if (nextTier.name === 'Pirate King') {
    const bountyRemaining = Math.max(0, PIRATE_KING_MIN_BOUNTY - safeBounty);
    const hoursRemaining = Math.max(0, Number((PIRATE_KING_MIN_FOCUS_HOURS - safeHours).toFixed(1)));
    const bountyRatio = Math.min(1, Math.max(0, (safeBounty - currentTier.minBounty) / (PIRATE_KING_MIN_BOUNTY - currentTier.minBounty)));
    const hoursRatio = Math.min(1, Math.max(0, safeHours / PIRATE_KING_MIN_FOCUS_HOURS));

    if (bountyRemaining === 0 && hoursRemaining > 0) {
      return {
        currentTier,
        nextTier,
        progressPercent: Math.min(99, Math.max(1, Math.round(hoursRatio * 100))),
        remainingLabel: `${Math.ceil(hoursRemaining).toLocaleString('en-US')}h focus to Pirate King`,
        isMaxTier: false,
        bountyRemaining: 0,
        hoursRemaining,
      };
    }

    const combinedRatio = (bountyRatio + hoursRatio) / 2;
    const progressPercent = Math.min(99, Math.max(0, Math.round(combinedRatio * 100)));
    const remStr =
      hoursRemaining > 0
        ? `${formatCompactBountyNumber(bountyRemaining)} & ${Math.ceil(hoursRemaining).toLocaleString('en-US')}h to Pirate King`
        : `${formatCompactBountyNumber(bountyRemaining)} to Pirate King`;

    return {
      currentTier,
      nextTier,
      progressPercent,
      remainingLabel: remStr,
      isMaxTier: false,
      bountyRemaining,
      hoursRemaining,
    };
  }

  const span = Math.max(1, nextTier.minBounty - currentTier.minBounty);
  const progressInto = Math.max(0, safeBounty - currentTier.minBounty);
  const progressPercent = Math.min(99, Math.max(0, Math.round((progressInto / span) * 100)));
  const bountyRemaining = Math.max(0, nextTier.minBounty - safeBounty);

  return {
    currentTier,
    nextTier,
    progressPercent,
    remainingLabel: `${formatCompactBountyNumber(bountyRemaining)} to ${nextTier.name}`,
    isMaxTier: false,
    bountyRemaining,
    hoursRemaining: 0,
  };
}

/**
 * Parse YYYY-MM-DD local date string into a UTC midnight epoch day index.
 */
function parseLocalDateKeyToDayNumber(dateKey: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

/**
 * Whole calendar days elapsed from `fromDateKey` (YYYY-MM-DD) to `toDateKey` (YYYY-MM-DD).
 */
export function diffLocalDateDays(fromDateKey: string | null | undefined, toDateKey: string): number {
  if (!fromDateKey) return 0;
  const a = parseLocalDateKeyToDayNumber(fromDateKey);
  const b = parseLocalDateKeyToDayNumber(toDateKey);
  if (a === null || b === null) return 0;
  return Math.max(0, b - a);
}

/**
 * ISO week identifier (YYYY-Www) in local time so each user receives 1 Streak Freeze per week.
 */
export function getIsoWeekKey(date: Date = new Date()): string {
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  // Thursday of current ISO week determines ISO year/week
  const dayNum = (local.getDay() + 6) % 7;
  local.setDate(local.getDate() - dayNum + 3);
  const isoYear = local.getFullYear();
  const jan4 = new Date(isoYear, 0, 4);
  const jan4Day = (jan4.getDay() + 6) % 7;
  const firstThursday = new Date(isoYear, 0, 4 - jan4Day + 3);
  const weekNo = 1 + Math.round((local.getTime() - firstThursday.getTime()) / (7 * 86400000));
  return `${isoYear}-W${String(weekNo).padStart(2, '0')}`;
}

export function createSeededBountyRecord(
  level: number,
  focusHours: number,
  referenceDate: Date = new Date()
): BountyRecord {
  const bounty = computeSeedBounty(level, focusHours);
  const todayKey = toLocalDateKey(referenceDate);
  return {
    bounty,
    peakBounty: bounty,
    bountyTier: getBountyTier(bounty, focusHours),
    bountyVersion: BOUNTY_VERSION,
    lastActiveDate: todayKey,
    lastDecayCheck: todayKey,
    streakFreezeWeek: null,
    streakResetDate: null,
  };
}

/**
 * Pure SEED + DECAY step (designed to run inside a Firestore transaction or local startup).
 */
export function evaluateSeedAndDecay(
  existing: Partial<BountyRecord> | null | undefined,
  params: {
    level: number;
    totalFocusHours: number;
    now?: Date;
  }
): {
  seededNow: boolean;
  decay: BountyDecayResult;
} {
  const now = params.now ?? new Date();
  const todayKey = toLocalDateKey(now);
  const weekKey = getIsoWeekKey(now);
  const totalHours = Math.max(0, Number(params.totalFocusHours) || 0);

  if (!existing || typeof existing.bounty !== 'number' || !Number.isFinite(existing.bounty) || existing.bounty <= 0) {
    const seeded = createSeededBountyRecord(params.level, totalHours, now);
    return {
      seededNow: true,
      decay: {
        record: seeded,
        missedDays: 0,
        decayed: false,
        droppedAmount: 0,
        freezeConsumed: false,
        streakReset: false,
        skippedSameDay: false,
      },
    };
  }

  const currentBounty = clampBountyValue(existing.bounty);
  const currentPeak = Math.max(currentBounty, clampBountyValue(existing.peakBounty ?? currentBounty, currentBounty));
  const lastActiveDate = typeof existing.lastActiveDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(existing.lastActiveDate)
    ? existing.lastActiveDate
    : todayKey;
  const lastDecayCheck = typeof existing.lastDecayCheck === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(existing.lastDecayCheck)
    ? existing.lastDecayCheck
    : null;
  const streakFreezeWeek = typeof existing.streakFreezeWeek === 'string' ? existing.streakFreezeWeek : null;

  const baseRecord: BountyRecord = {
    bounty: currentBounty,
    peakBounty: currentPeak,
    bountyTier: getBountyTier(currentBounty, totalHours),
    bountyVersion: BOUNTY_VERSION,
    lastActiveDate,
    lastDecayCheck,
    streakFreezeWeek,
    streakResetDate: existing.streakResetDate ?? null,
  };

  // Never apply decay twice on the same day
  if (lastDecayCheck === todayKey) {
    return {
      seededNow: false,
      decay: {
        record: baseRecord,
        missedDays: 0,
        decayed: false,
        droppedAmount: 0,
        freezeConsumed: false,
        streakReset: false,
        skippedSameDay: true,
      },
    };
  }

  const daysSince = diffLocalDateDays(lastActiveDate, todayKey);
  const missed = daysSince - 1;

  if (missed < 1) {
    return {
      seededNow: false,
      decay: {
        record: {
          ...baseRecord,
          lastDecayCheck: todayKey,
        },
        missedDays: Math.max(0, missed),
        decayed: false,
        droppedAmount: 0,
        freezeConsumed: false,
        streakReset: false,
        skippedSameDay: false,
      },
    };
  }

  // Weekly Streak Freeze check (1 per week)
  const freezeAvailable = streakFreezeWeek !== weekKey;
  if (freezeAvailable) {
    return {
      seededNow: false,
      decay: {
        record: {
          ...baseRecord,
          streakFreezeWeek: weekKey,
          lastDecayCheck: todayKey,
        },
        missedDays: missed,
        decayed: false,
        droppedAmount: 0,
        freezeConsumed: true,
        streakReset: false,
        skippedSameDay: false,
      },
    };
  }

  // Apply inactivity decay & reset streak
  const penaltyRate = Math.min(missed * BOUNTY_DECAY_PER_MISSED_DAY, BOUNTY_DECAY_MAX_RATE);
  const floorBounty = Math.ceil(BOUNTY_PEAK_FLOOR_RATIO * currentPeak);
  const decayedRaw = Math.round(currentBounty * (1 - penaltyRate));
  const nextBounty = Math.max(BOUNTY_MIN_FLOOR, Math.min(currentBounty, Math.max(floorBounty, decayedRaw)));
  const droppedAmount = Math.max(0, currentBounty - nextBounty);

  return {
    seededNow: false,
    decay: {
      record: {
        ...baseRecord,
        bounty: nextBounty,
        bountyTier: getBountyTier(nextBounty, totalHours),
        lastDecayCheck: todayKey,
        streakResetDate: todayKey,
      },
      missedDays: missed,
      decayed: droppedAmount > 0,
      droppedAmount,
      freezeConsumed: false,
      streakReset: true,
      skippedSameDay: false,
    },
  };
}

/**
 * Pure EARN step when a focus session finishes.
 */
export function applyBountyEarnToRecord(
  existing: Partial<BountyRecord> | null | undefined,
  params: {
    minutes: number;
    isHardcore: boolean;
    streakDays: number;
    level: number;
    totalFocusHours: number;
    now?: Date;
  }
): BountyEarnResult {
  const now = params.now ?? new Date();
  const todayKey = toLocalDateKey(now);
  const totalHours = Math.max(0, Number(params.totalFocusHours) || 0);

  const hasValidSeed =
    existing && typeof existing.bounty === 'number' && Number.isFinite(existing.bounty) && existing.bounty > 0;
  const previousBounty = hasValidSeed
    ? clampBountyValue(existing!.bounty)
    : computeSeedBounty(params.level, totalHours);
  const prevPeak = hasValidSeed
    ? Math.max(previousBounty, clampBountyValue(existing!.peakBounty ?? previousBounty, previousBounty))
    : previousBounty;

  const earned = computeEarnedBounty(params.minutes, params.isHardcore, params.streakDays);
  const nextBounty = clampBountyValue(previousBounty + earned, previousBounty);
  const nextPeak = Math.max(prevPeak, nextBounty);

  return {
    earned,
    previousBounty,
    record: {
      bounty: nextBounty,
      peakBounty: nextPeak,
      bountyTier: getBountyTier(nextBounty, totalHours),
      bountyVersion: BOUNTY_VERSION,
      lastActiveDate: todayKey,
      lastDecayCheck:
        typeof existing?.lastDecayCheck === 'string' ? existing.lastDecayCheck : todayKey,
      streakFreezeWeek:
        typeof existing?.streakFreezeWeek === 'string' ? existing.streakFreezeWeek : null,
      streakResetDate: null,
    },
  };
}

/**
 * Local storage persistence for offline / unauthenticated fallback & instant initial display.
 */
export function loadLocalBountyRecord(): BountyRecord | null {
  try {
    const raw = localStorage.getItem(BOUNTY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BountyRecord>;
    if (typeof parsed?.bounty !== 'number' || !Number.isFinite(parsed.bounty) || parsed.bounty <= 0) {
      return null;
    }
    const bounty = clampBountyValue(parsed.bounty);
    const peakBounty = Math.max(bounty, clampBountyValue(parsed.peakBounty ?? bounty, bounty));
    return {
      bounty,
      peakBounty,
      bountyTier: sanitizeBountyTier(parsed.bountyTier, bounty),
      bountyVersion: BOUNTY_VERSION,
      lastActiveDate: typeof parsed.lastActiveDate === 'string' ? parsed.lastActiveDate : null,
      lastDecayCheck: typeof parsed.lastDecayCheck === 'string' ? parsed.lastDecayCheck : null,
      streakFreezeWeek: typeof parsed.streakFreezeWeek === 'string' ? parsed.streakFreezeWeek : null,
      streakResetDate: typeof parsed.streakResetDate === 'string' ? parsed.streakResetDate : null,
    };
  } catch {
    return null;
  }
}

export function saveLocalBountyRecord(record: BountyRecord): void {
  try {
    localStorage.setItem(BOUNTY_STORAGE_KEY, JSON.stringify(record));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('peakus:bounty-updated', { detail: record }));
    }
  } catch {}
}

export function applyLocalBountySeedAndDecay(params: {
  level: number;
  totalFocusHours: number;
  now?: Date;
}): { seededNow: boolean; decay: BountyDecayResult } {
  const existing = loadLocalBountyRecord();
  const res = evaluateSeedAndDecay(existing, params);
  saveLocalBountyRecord(res.decay.record);
  return res;
}

export function applyLocalBountyEarn(params: {
  minutes: number;
  isHardcore: boolean;
  streakDays: number;
  level: number;
  totalFocusHours: number;
  now?: Date;
}): BountyEarnResult {
  const existing = loadLocalBountyRecord();
  const res = applyBountyEarnToRecord(existing, params);
  saveLocalBountyRecord(res.record);
  return res;
}

/**
 * Pure dry-run simulator for unit tests and inspection without mutating storage or Firestore.
 */
export function simulateBountyLifecycle(steps: Array<
  | { type: 'seed'; level: number; focusHours: number; date: Date }
  | { type: 'earn'; minutes: number; hardcore: boolean; streak: number; level: number; totalFocusHours: number; date: Date }
  | { type: 'open'; level: number; totalFocusHours: number; date: Date }
>): { finalRecord: BountyRecord; events: string[] } {
  let rec: BountyRecord | null = null;
  const events: string[] = [];

  for (const step of steps) {
    if (step.type === 'seed') {
      const res = evaluateSeedAndDecay(rec, {
        level: step.level,
        totalFocusHours: step.focusHours,
        now: step.date,
      });
      rec = res.decay.record;
      events.push(`seed:${rec.bounty}`);
    } else if (step.type === 'earn') {
      const res = applyBountyEarnToRecord(rec, {
        minutes: step.minutes,
        isHardcore: step.hardcore,
        streakDays: step.streak,
        level: step.level,
        totalFocusHours: step.totalFocusHours,
        now: step.date,
      });
      rec = res.record;
      events.push(`earn:+${res.earned}=>${rec.bounty}`);
    } else {
      const res = evaluateSeedAndDecay(rec, {
        level: step.level,
        totalFocusHours: step.totalFocusHours,
        now: step.date,
      });
      rec = res.decay.record;
      if (res.decay.freezeConsumed) events.push(`freeze:${rec.bounty}`);
      else if (res.decay.decayed) events.push(`decay:-${res.decay.droppedAmount}=>${rec.bounty}`);
      else events.push(`noop:${rec.bounty}`);
    }
  }

  return {
    finalRecord: rec ?? createSeededBountyRecord(1, 0),
    events,
  };
}

/* ======================================================================================
 * Session-derived Bounty
 * --------------------------------------------------------------------------------------
 * The Bounty is no longer an incrementally mutated counter (which double-counted when an
 * earn was replayed and could be inflated forever). It is recomputed from the session log
 * by replaying the same rules day by day:
 *   - start at the 100,000 floor
 *   - for each focus session (in end-time order): + computeEarnedBounty(minutes, hardcore, streak)
 *   - for each calendar day after the last active day (as if the app was opened daily):
 *       missed >= 1  -> use the weekly Streak Freeze if still available this ISO week,
 *                       otherwise decay min(missed * 1%, 15%) floored at 60% of peak
 * Same sessions => same bounty on every device. Deleting/resetting sessions lowers it.
 * ==================================================================================== */

export interface DerivedBountyInput {
  id: string;
  kind: string;
  end: number;
  ms: number;
  hardcore?: boolean;
}

function localDayStart(t: number): Date {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function deriveBountyRecord(
  sessions: DerivedBountyInput[],
  dailyFocusMs: Map<string, number>,
  streakGoalMinutes: number,
  totalFocusHours: number,
  now: Date = new Date()
): BountyRecord {
  const goalMs = Math.max(1, Number(streakGoalMinutes) || 25) * 60000;
  const focus = sessions
    .filter(s => s && s.kind === 'focus' && s.ms > 0 && s.end <= now.getTime() + 10 * 60000)
    .sort((a, b) => a.end - b.end || (a.id < b.id ? -1 : 1));

  const todayKey = toLocalDateKey(now);
  let bounty = BOUNTY_MIN_FLOOR;
  let peak = BOUNTY_MIN_FLOOR;
  let lastActive: string | null = null;
  let freezeWeek: string | null = null;
  let streakResetDate: string | null = null;

  if (focus.length === 0) {
    return {
      bounty,
      peakBounty: peak,
      bountyTier: getBountyTier(bounty, totalFocusHours),
      bountyVersion: BOUNTY_VERSION,
      lastActiveDate: null,
      lastDecayCheck: todayKey,
      streakFreezeWeek: null,
      streakResetDate: null,
    };
  }

  // Group sessions by local end day
  const byDay = new Map<string, DerivedBountyInput[]>();
  for (const s of focus) {
    const k = toLocalDateKey(s.end);
    const arr = byDay.get(k) || [];
    arr.push(s);
    byDay.set(k, arr);
  }

  const metGoal = (k: string) => (dailyFocusMs.get(k) || 0) >= goalMs;
  const cursor = localDayStart(focus[0].end);
  const lastDay = localDayStart(now.getTime());
  let prevStreak = 0; // consecutive goal-met days strictly before the cursor day

  while (cursor.getTime() <= lastDay.getTime()) {
    const key = toLocalDateKey(cursor);

    // 1) inactivity decay check (as if opened this day)
    if (lastActive) {
      const missed = diffLocalDateDays(lastActive, key) - 1;
      if (missed >= 1) {
        const week = getIsoWeekKey(cursor);
        if (freezeWeek !== week) {
          freezeWeek = week;
        } else {
          const rate = Math.min(missed * BOUNTY_DECAY_PER_MISSED_DAY, BOUNTY_DECAY_MAX_RATE);
          const floor = Math.ceil(BOUNTY_PEAK_FLOOR_RATIO * peak);
          const decayed = Math.round(bounty * (1 - rate));
          const next = Math.max(BOUNTY_MIN_FLOOR, Math.min(bounty, Math.max(floor, decayed)));
          if (next < bounty) streakResetDate = key;
          bounty = next;
        }
      }
    }

    // 2) earnings for sessions that ended this day
    const todays = byDay.get(key);
    if (todays && todays.length) {
      let cum = 0;
      for (const s of todays) {
        cum += s.ms;
        const streak = prevStreak + (cum >= goalMs ? 1 : 0);
        const earned = computeEarnedBounty(s.ms / 60000, !!s.hardcore, streak);
        bounty = Math.min(BOUNTY_MAX_CAP, bounty + earned);
        peak = Math.max(peak, bounty);
      }
      lastActive = key;
      streakResetDate = null;
    }

    prevStreak = metGoal(key) ? prevStreak + 1 : 0;
    cursor.setDate(cursor.getDate() + 1);
  }

  return {
    bounty,
    peakBounty: peak,
    bountyTier: getBountyTier(bounty, totalFocusHours),
    bountyVersion: BOUNTY_VERSION,
    lastActiveDate: lastActive,
    lastDecayCheck: todayKey,
    streakFreezeWeek: freezeWeek,
    streakResetDate,
  };
}
