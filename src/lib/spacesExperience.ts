import type { LanguageCode } from './i18n';
import { t } from './i18n';
import type { BackgroundConfig, ModeKey, TimerPhase } from '../types';
import type { StudyRoom } from './studyRooms';

export const ZEN_PILL_AUTO_HIDE_MS = 10_000;

export function isSpaceRoomActive(
  currentRoomCode: string | null | undefined,
  activeRoom: Pick<StudyRoom, 'code' | 'closed'> | null | undefined
): boolean {
  if (!currentRoomCode || !currentRoomCode.trim()) return false;
  if (!activeRoom || activeRoom.closed) return false;
  return true;
}

export interface SpacePhaseOption {
  key: TimerPhase;
  label: string;
}

export function getSpacePhaseOptions(lang: LanguageCode | string = 'en'): SpacePhaseOption[] {
  const safeLang = (lang || 'en') as LanguageCode;
  return [
    { key: 'focus', label: t('phaseFocus', safeLang) },
    { key: 'short', label: t('phaseShort', safeLang) },
    { key: 'long', label: t('phaseLong', safeLang) },
  ];
}

export function shouldAutoHideZenPill(params: {
  zenMode: boolean;
  isHoveredOrFocused: boolean;
  elapsedSinceActivityMs: number;
  timeoutMs?: number;
}): boolean {
  if (!params.zenMode) return false;
  if (params.isHoveredOrFocused) return false;
  const threshold = params.timeoutMs ?? ZEN_PILL_AUTO_HIDE_MS;
  return params.elapsedSinceActivityMs >= threshold;
}

export interface BackgroundYouTubeAudioDecision {
  allowAudio: boolean;
  muted: boolean;
  sendVolume: boolean;
  volume: number;
}

export function clampSpaceVolume(vol: number): number {
  if (!Number.isFinite(vol)) return 0;
  return Math.max(0, Math.min(100, Math.round(vol)));
}

/**
 * Background YouTube audio is strictly scoped to active shared or solo Spaces.
 * Personal modes (home, focus, ambient) stay strictly muted and never send setVolume
 * so Space audio changes never leak into Home tab backgrounds or shared YouTube origin storage.
 */
export function resolveBackgroundYouTubeAudio(params: {
  mode: ModeKey | string;
  inRoom: boolean;
  soloActive?: boolean;
  bgKind?: BackgroundConfig['kind'] | string;
  youtubeId?: string | null;
  spaceMuted: boolean;
  spaceVolume: number;
}): BackgroundYouTubeAudioDecision {
  const isSpaceAudioEligible =
    params.mode === 'spaces' &&
    (params.inRoom || params.soloActive === true) &&
    params.bgKind === 'youtube' &&
    Boolean(params.youtubeId && params.youtubeId.trim());

  if (!isSpaceAudioEligible) {
    return {
      allowAudio: false,
      muted: true,
      sendVolume: false,
      volume: 0,
    };
  }

  const volume = clampSpaceVolume(params.spaceVolume);
  const muted = Boolean(params.spaceMuted) || volume === 0;
  return {
    allowAudio: true,
    muted,
    sendVolume: !muted,
    volume,
  };
}

export function getSpaceVolumeFillPercent(spaceMuted: boolean, spaceVolume: number): string {
  const effective = spaceMuted ? 0 : clampSpaceVolume(spaceVolume);
  return `${effective}%`;
}

export type SpaceAudioBlocker = 'music' | 'studyTube' | null;

export function getSpaceAudioBlockMessage(blockedBy: SpaceAudioBlocker): string | null {
  if (blockedBy === 'music') {
    return 'Your personal Music is playing — pause it in the Music menu to turn up Space volume.';
  }
  if (blockedBy === 'studyTube') {
    return 'StudyTube is active — pause or minimize StudyTube to turn up Space volume.';
  }
  return null;
}

export function computeSyncedSpacePositionSeconds(
  space: { startedAt?: number; anchorSeconds?: number; durationSeconds?: number } | null | undefined,
  nowMs: number = Date.now()
): number {
  if (!space) return 0;
  const anchor = Number.isFinite(space.anchorSeconds) ? Math.max(0, Number(space.anchorSeconds)) : 0;
  if (!Number.isFinite(space.startedAt) || !space.startedAt || space.startedAt <= 0) {
    return anchor;
  }
  const elapsedSec = Math.max(0, (nowMs - space.startedAt) / 1000);
  const raw = anchor + elapsedSec;
  const dur = Number.isFinite(space.durationSeconds) ? Number(space.durationSeconds) : 0;
  if (dur > 5) {
    return raw % dur;
  }
  return raw;
}

export function shouldSeekForSyncDrift(
  localSeconds: number,
  targetSeconds: number,
  durationSeconds: number = 0,
  thresholdSeconds: number = 2.5
): boolean {
  if (!Number.isFinite(localSeconds) || !Number.isFinite(targetSeconds)) return false;
  const diff = Math.abs(localSeconds - targetSeconds);
  const dur = Number.isFinite(durationSeconds) ? durationSeconds : 0;
  const wrappedDiff = dur > 5 ? Math.min(diff, Math.max(0, dur - diff)) : diff;
  return wrappedDiff > thresholdSeconds;
}

export function formatSpaceTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
