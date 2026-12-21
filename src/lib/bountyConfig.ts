/**
 * bountyConfig.ts
 *
 * Centralized configuration and constants for Peakus's One Piece-inspired Bounty System.
 * Edge cases: ensures minimum non-zero bounty floor, Pirate King dual gate (5B Berry + 5000h),
 * and bounded daily decay floor (60% of peakBounty).
 */

export type BountyTierName = 'Rookie' | 'Supernova' | 'Warlord' | 'Yonko' | 'Pirate King';

export interface BountyTierDefinition {
  name: BountyTierName;
  minBounty: number;
  minFocusHours: number;
  badgeColor: string;
  accentHex: string;
  tagline: string;
}

export const BOUNTY_VERSION = 1;
export const BOUNTY_STORAGE_KEY = 'peakus.bounty_state.v1';

/** Minimum seed multiplier: 100,000 * level^2 and minimum level 1 guarantees nobody starts at 0. */
export const BOUNTY_SEED_LEVEL_MULTIPLIER = 100_000;
export const BOUNTY_SEED_HOUR_MULTIPLIER = 1_000_000;
export const BOUNTY_MIN_FLOOR = 100_000;
export const BOUNTY_MAX_CAP = 1_000_000_000_000;

/** Session earnings rate: 1,000,000 Berry per 60 focus minutes (~16,666.67 per minute). */
export const BOUNTY_PER_MINUTE_BASE = 1_000_000 / 60;
export const BOUNTY_HARDCORE_BONUS = 0.25;
export const BOUNTY_STREAK_BONUS_PER_DAY = 0.01;
export const BOUNTY_STREAK_BONUS_MAX_DAYS = 20;

/** Decay constants: 1% per missed day beyond yesterday, capped at 15%, floored at 60% of peakBounty. */
export const BOUNTY_DECAY_PER_MISSED_DAY = 0.01;
export const BOUNTY_DECAY_MAX_RATE = 0.15;
export const BOUNTY_PEAK_FLOOR_RATIO = 0.6;

/** Pirate King dual requirement thresholds. */
export const PIRATE_KING_MIN_BOUNTY = 5_000_000_000;
export const PIRATE_KING_MIN_FOCUS_HOURS = 5_000;

export const BOUNTY_POSTER_COPY = {
  header: 'WANTED',
  footer: 'FOCUSED OR DISTRACTED',
  currencySymbol: '฿',
  downloadLabel: 'Download Poster',
} as const;

export const BOUNTY_TIERS: readonly BountyTierDefinition[] = [
  {
    name: 'Rookie',
    minBounty: 0,
    minFocusHours: 0,
    badgeColor: '#6b4c2f',
    accentHex: '#926c44',
    tagline: 'Fresh off the East Blue desk',
  },
  {
    name: 'Supernova',
    minBounty: 50_000_000,
    minFocusHours: 0,
    badgeColor: '#b45309',
    accentHex: '#d97706',
    tagline: 'Worst Generation contender',
  },
  {
    name: 'Warlord',
    minBounty: 300_000_000,
    minFocusHours: 0,
    badgeColor: '#9f1239',
    accentHex: '#e11d48',
    tagline: 'Feared across the Grand Line',
  },
  {
    name: 'Yonko',
    minBounty: 1_000_000_000,
    minFocusHours: 0,
    badgeColor: '#6d28d9',
    accentHex: '#8b5cf6',
    tagline: 'Emperor of Deep Focus',
  },
  {
    name: 'Pirate King',
    minBounty: PIRATE_KING_MIN_BOUNTY,
    minFocusHours: PIRATE_KING_MIN_FOCUS_HOURS,
    badgeColor: '#854d0e',
    accentHex: '#eab308',
    tagline: 'Conqueror of 5,000 Hours & the New World',
  },
] as const;

export const VALID_BOUNTY_TIERS: ReadonlySet<BountyTierName> = new Set([
  'Rookie',
  'Supernova',
  'Warlord',
  'Yonko',
  'Pirate King',
]);
