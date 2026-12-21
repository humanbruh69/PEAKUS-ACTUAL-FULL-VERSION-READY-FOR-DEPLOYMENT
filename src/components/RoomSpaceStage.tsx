import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Icon } from './Icons';
import { getSpaceThumbnailUrl, type RoomSpace } from '../lib/spacesCatalog';
import {
  computeSyncedSpacePositionSeconds,
  getSpaceAudioBlockMessage,
  getSpaceVolumeFillPercent,
  type SpaceAudioBlocker,
} from '../lib/spacesExperience';

interface RoomSpaceStageProps {
  space: RoomSpace | null;
  isHost: boolean;
  compact?: boolean;
  followSpace: boolean;
  spaceMuted: boolean;
  spaceVolume: number;
  spaceAudioBlockedBy?: SpaceAudioBlocker;
  onPauseBlockingAudio?: () => void;
  memberCount: number;
  timerPhase: string;
  timerStatus: string;
  timerRemainingLabel: string;
  onOpenSpaceTab: () => void;
  onToggleFollowSpace: () => void;
  onToggleSpaceMuted: () => void;
  onChangeSpaceVolume: (vol: number) => void;
  onClearSpace?: () => void;
}

function buildRoomSpaceEmbedUrl(youtubeId: string, startSeconds?: number): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const params = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    controls: '1',
    loop: '1',
    playlist: youtubeId,
    playsinline: '1',
    rel: '0',
    modestbranding: '1',
    iv_load_policy: '3',
    enablejsapi: '1',
  });
  if (typeof startSeconds === 'number' && Number.isFinite(startSeconds) && startSeconds >= 1) {
    params.set('start', String(Math.floor(startSeconds)));
  }
  if (origin && origin !== 'null') {
    params.set('origin', origin);
  }
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(youtubeId)}?${params.toString()}`;
}

export const RoomSpaceStage: React.FC<RoomSpaceStageProps> = ({
  space,
  isHost,
  compact = false,
  followSpace,
  spaceMuted,
  spaceVolume,
  spaceAudioBlockedBy = null,
  onPauseBlockingAudio,
  memberCount,
  timerPhase,
  timerStatus,
  timerRemainingLabel,
  onOpenSpaceTab,
  onToggleFollowSpace,
  onToggleSpaceMuted,
  onChangeSpaceVolume,
  onClearSpace,
}) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const embedUrl = useMemo(() => {
    if (!space?.youtubeId || !followSpace) return '';
    const startSec = space.startedAt ? computeSyncedSpacePositionSeconds(space, Date.now()) : 0;
    return buildRoomSpaceEmbedUrl(space.youtubeId, startSec);
    // Keep embed URL stable while synced position advances; anchor updates use seekTo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [space?.youtubeId, followSpace]);

  const syncPlayerAudio = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      const clampedVol = Math.max(0, Math.min(100, Math.round(spaceVolume)));
      win.postMessage(
        JSON.stringify({ event: 'command', func: 'setVolume', args: [clampedVol] }),
        '*'
      );
      win.postMessage(
        JSON.stringify({ event: 'command', func: spaceMuted ? 'mute' : 'unMute', args: [] }),
        '*'
      );
    } catch {}
  }, [spaceMuted, spaceVolume]);

  useEffect(() => {
    if (!embedUrl) return;
    syncPlayerAudio();
  }, [embedUrl, syncPlayerAudio]);

  useEffect(() => {
    if (!embedUrl || !space?.startedAt) return;
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const targetSec = computeSyncedSpacePositionSeconds(space, Date.now());
    try {
      win.postMessage(
        JSON.stringify({ event: 'command', func: 'seekTo', args: [targetSec, true] }),
        '*'
      );
    } catch {}
  }, [embedUrl, space?.startedAt, space?.anchorSeconds]);

  if (!space) {
    if (compact) return null;
    return (
      <div
        className="mx-4 mt-3 p-3.5 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-3 flex-wrap"
        data-testid="roomSpaceEmptyStage"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent)]/15 border border-[var(--accent)]/35 flex items-center justify-center text-[var(--accent-text)] shrink-0">
            <Icon name="youtube" className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white">Dedicated Room Space Stage</div>
            <div className="text-[11px] text-white/55">
              {isHost
                ? 'Pick a space below or paste a YouTube link — plays here without changing your personal theme.'
                : 'Waiting for host to pick a room space. Your personal theme always stays untouched.'}
            </div>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full text-[10.5px] font-semibold bg-white/[0.06] border border-white/10 text-white/75 tabular-nums">
          ⏱ {timerRemainingLabel} · 👥 {memberCount}
        </span>
      </div>
    );
  }

  return (
    <div
      className={
        compact
          ? 'mx-4 sm:mx-5 mt-3 rounded-xl bg-white/[0.04] border border-white/10 overflow-hidden shrink-0'
          : 'mx-4 mt-3 rounded-xl bg-[#0b0c12] border border-white/12 overflow-hidden shrink-0 shadow-lg'
      }
      data-testid="roomSpaceStage"
      data-compact={compact ? 'true' : 'false'}
    >
      {/* Persistent Theater / Mini-Player Frame */}
      {followSpace ? (
        compact ? (
          <div className="px-3 py-2 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-14 h-8 rounded-md overflow-hidden bg-black border border-white/15 shrink-0 relative">
                <iframe
                  ref={iframeRef}
                  src={embedUrl}
                  title={`Room Space: ${space.title}`}
                  allow="autoplay; encrypted-media; picture-in-picture"
                  referrerPolicy="strict-origin-when-cross-origin"
                  onLoad={syncPlayerAudio}
                  className="w-full h-full border-0 pointer-events-none"
                />
              </div>
              <button
                type="button"
                onClick={onOpenSpaceTab}
                className="min-w-0 text-left flex-1 hover:opacity-90"
                title="Open dedicated Space Theater"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                  <span className="text-[11px] font-bold text-white truncate">
                    {space.title}
                  </span>
                </div>
                <div className="text-[10px] text-white/50 truncate">
                  Room Space Theater · Tap to expand
                </div>
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onToggleSpaceMuted}
                aria-label={spaceMuted ? 'Unmute space audio' : 'Mute space audio'}
                aria-pressed={spaceMuted}
                className={`room-spaces-ctl-btn ${!spaceMuted ? 'is-live' : ''}`}
                title={spaceMuted ? 'Unmute space audio' : 'Mute space audio'}
              >
                <Icon name={spaceMuted ? 'volumeMute' : 'volume'} />
              </button>
              <button
                type="button"
                onClick={onOpenSpaceTab}
                className="px-2.5 py-1 rounded-md bg-[var(--accent)]/20 border border-[var(--accent)]/40 text-[var(--accent-text)] font-semibold text-[11px]"
              >
                View Space
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col">
            {/* Widescreen Theater Stage */}
            <div className="relative w-full aspect-video max-h-[210px] sm:max-h-[250px] bg-black overflow-hidden">
              <iframe
                ref={iframeRef}
                src={embedUrl}
                title={`Room Space: ${space.title}`}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                referrerPolicy="strict-origin-when-cross-origin"
                onLoad={syncPlayerAudio}
                className="w-full h-full border-0"
              />
            </div>

            {/* Clean Stage Control & Room HUD Bar */}
            <div className="px-3 py-2 bg-[#12131c] border-t border-white/10 flex items-center justify-between gap-2.5 flex-wrap">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <img
                  src={getSpaceThumbnailUrl(space.youtubeId)}
                  alt={space.title}
                  className="w-10 h-6 rounded object-cover border border-white/15 shrink-0 hidden sm:block"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="px-1.5 py-0.5 rounded text-[9.5px] font-extrabold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 shrink-0">
                      LIVE SPACE
                    </span>
                    <span className="text-xs font-bold text-white truncate">{space.title}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[10.5px] text-white/55 mt-0.5 truncate">
                    <span>{space.author || 'YouTube'}</span>
                    {space.setByName && <span>· Host: {space.setByName}</span>}
                    <span className="tabular-nums text-white/75 font-semibold">
                      · ⏱ {timerRemainingLabel} ({timerStatus === 'running' ? timerPhase : 'paused'})
                    </span>
                    <span className="tabular-nums">· 👥 {memberCount}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onToggleSpaceMuted}
                  aria-label={spaceMuted ? 'Unmute space audio' : 'Mute space audio'}
                  aria-pressed={spaceMuted}
                  data-testid="roomSpaceStageMuteBtn"
                  className={`room-spaces-ctl-btn ${!spaceMuted ? 'is-live' : ''}`}
                  title={
                    getSpaceAudioBlockMessage(spaceAudioBlockedBy) ||
                    (spaceMuted ? 'Unmute space audio' : 'Mute space audio')
                  }
                >
                  <Icon name={spaceMuted ? 'volumeMute' : 'volume'} />
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  disabled={Boolean(spaceAudioBlockedBy)}
                  value={spaceMuted ? 0 : spaceVolume}
                  onChange={e => onChangeSpaceVolume(Number(e.target.value))}
                  style={
                    {
                      '--p': getSpaceVolumeFillPercent(spaceMuted, spaceVolume),
                    } as React.CSSProperties
                  }
                  aria-label="Room space volume"
                  title={getSpaceAudioBlockMessage(spaceAudioBlockedBy) || 'Room space volume'}
                  className="music-range room-spaces-vol"
                />
                {spaceAudioBlockedBy && onPauseBlockingAudio && (
                  <button
                    type="button"
                    onClick={onPauseBlockingAudio}
                    className="px-2 py-1 rounded-md text-[10.5px] font-semibold bg-amber-500/15 border border-amber-400/35 text-amber-200 hover:bg-amber-500/25"
                  >
                    {spaceAudioBlockedBy === 'music' ? 'Pause Music' : 'Pause StudyTube'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToggleFollowSpace}
                  data-testid="roomSpaceStagePauseBtn"
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-white/[0.07] hover:bg-white/[0.13] border border-white/12 text-white/85"
                >
                  Pause Screen
                </button>
                {isHost && onClearSpace && (
                  <button
                    type="button"
                    onClick={onClearSpace}
                    data-testid="roomSpaceStageClearBtn"
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </div>
        )
      ) : compact ? (
        <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-white/30 shrink-0" />
            <span className="text-white/55 truncate">Space paused: {space.title}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              onToggleFollowSpace();
              onOpenSpaceTab();
            }}
            className="px-2.5 py-1 rounded-md bg-[var(--accent)]/20 border border-[var(--accent)]/40 text-[var(--accent-text)] font-semibold text-[11px] shrink-0"
          >
            Resume
          </button>
        </div>
      ) : (
        <div className="p-3.5 flex items-center justify-between gap-3 flex-wrap bg-[#12131c]">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={getSpaceThumbnailUrl(space.youtubeId)}
              alt={space.title}
              className="w-12 h-7 rounded object-cover border border-white/15 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">{space.title}</div>
              <div className="text-[11px] text-white/55">
                Space player is paused for you · Personal theme untouched
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleFollowSpace}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--accent)] text-[var(--accent-contrast)] hover:brightness-110"
          >
            Resume Space
          </button>
        </div>
      )}
    </div>
  );
};
