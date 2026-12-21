import type { Session } from '../types';
import type { BountyTierName } from './bountyConfig';
import {
  MAX_SEASON_LEVEL,
  MIN_SEASON_LEVEL,
  clampSeasonLevel,
  computeSeasonLevel,
  getLevelTier,
  type LevelTierInfo,
} from './levelEngine';

export const USER_PROFILE_META_KEY = 'peakus.user_profile_meta.v1';
export const MAX_BIO_LENGTH = 160;
export const MAX_AVATAR_PHOTO_LENGTH = 45000;

export const AVATAR_EMBLEMS = ['⚡', '🔥', '🧠', '🎯', '☕', '🌌', '👑', '🦊'] as const;

export interface LocalProfileMeta {
  bio: string;
  avatarEmoji: string;
  avatarPhotoUrl: string;
  highestLevel: number;
}

export interface PublicProfile {
  userId: string;
  displayName: string;
  bio: string;
  avatarEmoji: string;
  avatarPhotoUrl?: string;
  level: number;
  highestLevel: number;
  rawFocusHours: number;
  hardcorePercent: number;
  streakDays: number;
  sessionsCount: number;
  bounty?: number;
  peakBounty?: number;
  bountyTier?: BountyTierName;
  bountyVersion?: number;
  lastActiveDate?: string | null;
  lastDecayCheck?: string | null;
  streakFreezeWeek?: string | null;
  updatedAt: number;
}

export interface TierVisualStyle {
  ringGradient: string;
  glowColor: string;
  cardBorder: string;
  badgeBg: string;
  badgeText: string;
}

export function sanitizeBio(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_BIO_LENGTH);
}

export function sanitizeAvatarEmoji(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return Array.from(trimmed).slice(0, 2).join('');
}

export function sanitizeAvatarPhotoUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > MAX_AVATAR_PHOTO_LENGTH) return '';

  // Allow compact compressed raster data URLs only (reject SVG/scripts)
  if (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }

  // Allow safe HTTPS avatar URLs (e.g. Google profile photos)
  if (trimmed.length <= 512 && trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:') {
        return trimmed;
      }
    } catch {
      return '';
    }
  }

  return '';
}

export function getTierVisualStyle(tierKey: LevelTierInfo['key']): TierVisualStyle {
  switch (tierKey) {
    case 'legend':
      return {
        ringGradient: 'linear-gradient(135deg, #fde047 0%, #f97316 50%, #ec4899 100%)',
        glowColor: 'rgba(253, 224, 71, 0.45)',
        cardBorder: 'rgba(253, 224, 71, 0.45)',
        badgeBg: 'rgba(253, 224, 71, 0.16)',
        badgeText: '#fef08a',
      };
    case 'mythic':
      return {
        ringGradient: 'linear-gradient(135deg, #c084fc 0%, #6366f1 55%, #22d3ee 100%)',
        glowColor: 'rgba(192, 132, 252, 0.42)',
        cardBorder: 'rgba(192, 132, 252, 0.42)',
        badgeBg: 'rgba(168, 85, 247, 0.18)',
        badgeText: '#e9d5ff',
      };
    case 'ascendant':
      return {
        ringGradient: 'linear-gradient(135deg, #22d3ee 0%, #3b82f6 100%)',
        glowColor: 'rgba(34, 211, 238, 0.36)',
        cardBorder: 'rgba(34, 211, 238, 0.36)',
        badgeBg: 'rgba(6, 182, 212, 0.16)',
        badgeText: '#a5f3fc',
      };
    case 'warlord':
      return {
        ringGradient: 'linear-gradient(135deg, #fb7185 0%, #ef4444 100%)',
        glowColor: 'rgba(251, 113, 133, 0.36)',
        cardBorder: 'rgba(251, 113, 133, 0.36)',
        badgeBg: 'rgba(244, 63, 94, 0.16)',
        badgeText: '#fecdd3',
      };
    case 'vanguard':
      return {
        ringGradient: 'linear-gradient(135deg, #34d399 0%, #059669 100%)',
        glowColor: 'rgba(52, 211, 153, 0.34)',
        cardBorder: 'rgba(52, 211, 153, 0.34)',
        badgeBg: 'rgba(16, 185, 129, 0.16)',
        badgeText: '#a7f3d0',
      };
    case 'blaze':
      return {
        ringGradient: 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)',
        glowColor: 'rgba(251, 191, 36, 0.32)',
        cardBorder: 'rgba(251, 191, 36, 0.32)',
        badgeBg: 'rgba(245, 158, 11, 0.16)',
        badgeText: '#fde68a',
      };
    case 'ember':
      return {
        ringGradient: 'linear-gradient(135deg, #fb923c 0%, #ea580c 100%)',
        glowColor: 'rgba(251, 146, 60, 0.3)',
        cardBorder: 'rgba(251, 146, 60, 0.3)',
        badgeBg: 'rgba(249, 115, 22, 0.16)',
        badgeText: '#fed7aa',
      };
    default:
      return {
        ringGradient: 'linear-gradient(135deg, #94a3b8 0%, #64748b 100%)',
        glowColor: 'rgba(148, 163, 184, 0.25)',
        cardBorder: 'rgba(255, 255, 255, 0.16)',
        badgeBg: 'rgba(255, 255, 255, 0.08)',
        badgeText: '#e2e8f0',
      };
  }
}

export function loadLocalProfileMeta(): LocalProfileMeta {
  try {
    const raw = localStorage.getItem(USER_PROFILE_META_KEY);
    if (!raw) {
      return { bio: '', avatarEmoji: '', avatarPhotoUrl: '', highestLevel: MIN_SEASON_LEVEL };
    }
    const parsed = JSON.parse(raw);
    return {
      bio: sanitizeBio(parsed?.bio),
      avatarEmoji: sanitizeAvatarEmoji(parsed?.avatarEmoji),
      avatarPhotoUrl: sanitizeAvatarPhotoUrl(parsed?.avatarPhotoUrl),
      highestLevel: clampSeasonLevel(parsed?.highestLevel ?? MIN_SEASON_LEVEL),
    };
  } catch {
    return { bio: '', avatarEmoji: '', avatarPhotoUrl: '', highestLevel: MIN_SEASON_LEVEL };
  }
}

export function saveLocalProfileMeta(meta: Partial<LocalProfileMeta> & { highestLevel: number }): void {
  try {
    const currentRaw = localStorage.getItem(USER_PROFILE_META_KEY);
    const prevPhoto = currentRaw ? sanitizeAvatarPhotoUrl(JSON.parse(currentRaw)?.avatarPhotoUrl) : '';
    const nextPhoto =
      meta.avatarPhotoUrl !== undefined ? sanitizeAvatarPhotoUrl(meta.avatarPhotoUrl) : prevPhoto;
    localStorage.setItem(
      USER_PROFILE_META_KEY,
      JSON.stringify({
        bio: sanitizeBio(meta.bio),
        avatarEmoji: sanitizeAvatarEmoji(meta.avatarEmoji),
        avatarPhotoUrl: nextPhoto,
        highestLevel: clampSeasonLevel(meta.highestLevel),
      })
    );
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('peakus:profile-meta-updated'));
    }
  } catch {}
}

export function computeProfileStats(
  sessions: Session[],
  streakDays: number,
  streakGoalMinutes = 25,
  storedHighestLevel = MIN_SEASON_LEVEL
): {
  level: number;
  highestLevel: number;
  tier: LevelTierInfo;
  highestTier: LevelTierInfo;
  rawFocusHours: number;
  hardcorePercent: number;
  streakDays: number;
  sessionsCount: number;
} {
  const season = computeSeasonLevel(sessions, streakGoalMinutes);
  const completedFocusSessions = sessions.filter(
    s => s && s.kind === 'focus' && typeof s.start === 'number' && typeof s.end === 'number' && s.end >= s.start
  );

  const rawMs = season.rawFocusHours * 3600000;
  const hardcoreMs = season.hardcoreFocusHours * 3600000;
  const hardcorePercent =
    rawMs > 0 ? Math.min(100, Math.max(0, Math.round((hardcoreMs / rawMs) * 100))) : 0;

  const highestLevel = Math.max(
    MIN_SEASON_LEVEL,
    Math.min(MAX_SEASON_LEVEL, Math.max(season.level, season.rawLevel, clampSeasonLevel(storedHighestLevel)))
  );

  return {
    level: season.level,
    highestLevel,
    tier: season.tier,
    highestTier: getLevelTier(highestLevel),
    rawFocusHours: season.rawFocusHours,
    hardcorePercent,
    streakDays: Math.max(0, Math.floor(Number(streakDays) || 0)),
    sessionsCount: completedFocusSessions.length,
  };
}
