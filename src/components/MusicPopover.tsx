import React, { useState, useEffect, useRef } from 'react';
import { Icon } from './Icons';
import type { Settings } from '../types';
import { t } from '../lib/i18n';
import {
  YOUTUBE_MUSIC_PRESETS,
  extractYouTubeId,
  buildYouTubeWatchUrl,
  type YouTubePreset,
} from '../lib/youtube';
import { saveLink, type SavedLinkItem } from '../lib/savedLinks';
import { SavedLinksList } from './SavedLinksList';
import {
  clampSeekSeconds,
  clampVolume,
  computeProgressRatio,
  fmtMediaTime,
} from '../lib/ytMusicMath';
import {
  sanitizeYouTubeSearchResults,
  type YouTubeSearchResult,
} from '../lib/studyTubeEngine';
import {
  MUSIC_QUICK_SEARCHES,
  clearMusicQueue,
  enqueueMusicTrack,
  loadMusicQueueState,
  removeMusicQueueItem,
  reorderMusicQueueItem,
  resolveNextQueuedTrack,
  saveMusicQueueState,
  type MusicQueueItem,
  type MusicQueueState,
} from '../lib/musicQueueEngine';
import type { MusicPlaybackTelemetry } from './YouTubeMusicPlayer';

interface MusicPopoverProps {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  onUpdateSettings: (s: Settings, path?: string) => void;
  onToast: (msg: string, type?: '' | 'err') => void;
  telemetry: MusicPlaybackTelemetry;
  muted: boolean;
  onToggleMute: () => void;
  onVolumeChange: (volume: number) => void;
  onSeek: (seconds: number) => void;
  musicQueue?: MusicQueueState;
  onUpdateMusicQueue?: (next: MusicQueueState) => void;
  onSkipNext?: () => void;
}

export const MusicPopover: React.FC<MusicPopoverProps> = ({
  open,
  onClose,
  settings,
  onUpdateSettings,
  onToast,
  telemetry,
  muted,
  onToggleMute,
  onVolumeChange,
  onSeek,
  musicQueue: musicQueueProp,
  onUpdateMusicQueue,
  onSkipNext,
}) => {
  const lang = settings.language || 'en';
  const music = settings.music;
  const [searchInput, setSearchInput] = useState('');
  const [scrubValue, setScrubValue] = useState<number | null>(null);
  const [localQueue, setLocalQueue] = useState<MusicQueueState>(() => loadMusicQueueState());

  const [isSearching, setIsSearching] = useState(false);
  const [searchConfigured, setSearchConfigured] = useState<boolean | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<YouTubeSearchResult[] | null>(null);
  const [lastSearchedQuery, setLastSearchedQuery] = useState('');
  const searchAbortRef = useRef<AbortController | null>(null);

  const queueState = musicQueueProp ?? localQueue;

  const commitQueue = (next: MusicQueueState) => {
    if (onUpdateMusicQueue) {
      onUpdateMusicQueue(next);
    } else {
      setLocalQueue(next);
      saveMusicQueueState(next);
    }
  };

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  if (!open) return null;

  const duration = Math.max(0, telemetry.duration || 0);
  const isLive = telemetry.ready && telemetry.isLive && duration <= 0;
  const currentPos = scrubValue !== null ? scrubValue : telemetry.currentTime || 0;
  const effectiveVolume = muted ? 0 : clampVolume(music.volume ?? 70);
  const progressPct = isLive ? 100 : computeProgressRatio(currentPos, duration) * 100;
  const detectedUrlId = extractYouTubeId(searchInput);
  const nextQueuedTrack = resolveNextQueuedTrack(queueState, music.youtubeId || '', true);

  const playStream = (youtubeId: string, title: string) => {
    setScrubValue(null);
    const next = {
      ...settings,
      music: {
        ...music,
        youtubeId,
        title: title.trim() || 'YouTube Stream',
        streamUrl: buildYouTubeWatchUrl(youtubeId),
        playing: true,
      },
    };
    onUpdateSettings(next, 'music');
    onToast(`${t('nowStreaming', lang)}: ${title}`);
  };

  const handleTogglePlay = () => {
    const nextPlaying = !music.playing;
    onUpdateSettings(
      {
        ...settings,
        music: {
          ...music,
          playing: nextPlaying,
        },
      },
      'music.playing'
    );
  };

  const handleSelectPreset = (preset: YouTubePreset) => {
    playStream(preset.id, preset.title);
  };

  const handleQueueTrack = (input: {
    youtubeId: string;
    title: string;
    channel?: string;
    duration?: string;
    thumbnailUrl?: string;
  }) => {
    const res = enqueueMusicTrack(queueState, input);
    commitQueue(res.state);
    onToast(res.added ? `Queued: ${input.title}` : `Updated in queue: ${input.title}`);
  };

  const runYouTubeSearch = async (queryText: string) => {
    const clean = queryText.trim();
    if (!clean) return;

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setIsSearching(true);
    setSearchError(null);
    setLastSearchedQuery(clean);

    try {
      const res = await fetch(
        `/api/youtube/search?scope=music&maxResults=8&q=${encodeURIComponent(clean)}`,
        { signal: controller.signal }
      );
      const data = (await res.json().catch(() => ({}))) as {
        configured?: boolean;
        results?: unknown;
        error?: string;
      };
      if (controller.signal.aborted) return;

      const configured = data.configured !== false;
      setSearchConfigured(configured);
      if (!res.ok) {
        setSearchError(typeof data.error === 'string' ? data.error : 'YouTube music search failed.');
        setSearchResults([]);
        return;
      }

      setSearchResults(sanitizeYouTubeSearchResults(data.results));
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setSearchError('Could not reach YouTube search right now. Paste a link instead.');
      setSearchResults([]);
    } finally {
      if (!controller.signal.aborted) {
        setIsSearching(false);
      }
    }
  };

  const handleSubmitSearchOrUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = searchInput.trim();
    if (!raw) return;

    if (detectedUrlId) {
      saveLink(raw, 'Custom YouTube Stream', 'music');
      playStream(detectedUrlId, 'Custom YouTube Stream');
      setSearchInput('');
      return;
    }

    void runYouTubeSearch(raw);
  };

  const handleSelectSavedLink = (item: SavedLinkItem) => {
    const id = item.youtubeId || extractYouTubeId(item.url);
    if (!id) return;
    playStream(id, item.title);
  };

  const handlePlayQueueItem = (item: MusicQueueItem) => {
    playStream(item.youtubeId, item.title);
  };

  const handleSkipNext = () => {
    if (onSkipNext) {
      onSkipNext();
      return;
    }
    if (nextQueuedTrack) {
      playStream(nextQueuedTrack.youtubeId, nextQueuedTrack.title);
    }
  };

  const commitSeek = (targetSeconds: number) => {
    const clamped = clampSeekSeconds(targetSeconds, duration);
    setScrubValue(null);
    onSeek(clamped);
  };

  const clearSearchPanel = () => {
    searchAbortRef.current?.abort();
    setIsSearching(false);
    setSearchResults(null);
    setSearchError(null);
    setSearchConfigured(null);
    setLastSearchedQuery('');
  };

  const showSearchPanel =
    isSearching || searchConfigured === false || searchError !== null || searchResults !== null;

  return (
    <div className="pop" role="dialog" aria-label={t('musicTitle', lang)}>
      <div className="pop-head">
        <span className="badge-ic" aria-hidden="true">
          <Icon name="headphones" />
        </span>
        <h2>{t('musicTitle', lang)}</h2>
        <button
          className="x-btn"
          aria-label={t('musicTitle', lang)}
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </div>

      <div className="pop-body">
        {/* Now Playing Banner */}
        <div
          className="card"
          style={{
            padding: '16px',
            marginBottom: '14px',
            background: music.playing
              ? 'linear-gradient(135deg, var(--accent-soft), rgba(255, 255, 255, 0.03))'
              : 'rgba(255, 255, 255, 0.03)',
            borderColor: music.playing ? 'var(--accent)' : 'var(--line)',
            boxShadow: music.playing ? '0 8px 24px -6px var(--accent-glow)' : 'none',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                <span
                  style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    backgroundColor: music.playing ? '#34d399' : '#a3a3ad',
                    display: 'inline-block',
                    boxShadow: music.playing ? '0 0 8px #34d399' : 'none',
                  }}
                />
                <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>
                  {music.playing ? t('streamPlaying', lang) : t('streamPaused', lang)}
                </span>
                {isLive && music.playing && (
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      color: '#f87171',
                      letterSpacing: '0.06em',
                    }}
                  >
                    · {t('liveStream', lang)}
                  </span>
                )}
              </div>
              <h4 style={{ margin: 0, fontSize: '14.5px', fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {music.title || 'Lofi Beats'}
              </h4>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {nextQueuedTrack && (
                <button
                  type="button"
                  data-testid="musicSkipNextBtn"
                  onClick={handleSkipNext}
                  title={`Next: ${nextQueuedTrack.title}`}
                  aria-label="Skip to next queued track"
                  className="w-8 h-8 rounded-full border border-white/12 bg-white/[0.06] hover:bg-white/[0.14] text-white/85 flex items-center justify-center transition-colors [&>svg]:w-3.5 [&>svg]:h-3.5"
                >
                  <Icon name="skip" />
                </button>
              )}
              <button
                type="button"
                className="w-10 h-10 rounded-full bg-[var(--accent)] text-[var(--accent-contrast)] hover:brightness-110 active:scale-95 shadow-md flex items-center justify-center transition-all [&>svg]:w-4 [&>svg]:h-4"
                onClick={handleTogglePlay}
                aria-label={music.playing ? t('pauseMusic', lang) : t('playMusic', lang)}
              >
                <Icon name={music.playing ? 'pause' : 'play'} />
              </button>
            </div>
          </div>

          {/* Seek Bar */}
          <div className="music-seek-wrap">
            <div className="music-seek-meta">
              <span className="music-time tabular-nums">
                {fmtMediaTime(currentPos)}
              </span>

              <div className="music-nudge-group">
                <button
                  type="button"
                  className="music-nudge-btn"
                  disabled={isLive || (!telemetry.ready && !music.playing)}
                  onClick={() => commitSeek(Math.max(0, currentPos - 10))}
                  title={t('seekBack10', lang)}
                  aria-label={t('seekBack10', lang)}
                >
                  -10s
                </button>
                <button
                  type="button"
                  className="music-nudge-btn"
                  disabled={isLive || (!telemetry.ready && !music.playing)}
                  onClick={() => commitSeek(currentPos + 10)}
                  title={t('seekForward10', lang)}
                  aria-label={t('seekForward10', lang)}
                >
                  +10s
                </button>
              </div>

              <span className="music-time tabular-nums">
                {isLive ? t('liveStream', lang) : fmtMediaTime(duration)}
              </span>
            </div>

            <input
              id="musicSeekSlider"
              type="range"
              className="music-range"
              aria-label="Seek YouTube music stream"
              min={0}
              max={duration > 0 ? Math.floor(duration) : 100}
              step={1}
              disabled={isLive || duration <= 0}
              value={isLive ? 100 : duration > 0 ? Math.min(Math.floor(duration), Math.floor(currentPos)) : 0}
              style={{ '--p': `${progressPct}%` } as React.CSSProperties}
              onChange={e => setScrubValue(Number(e.target.value))}
              onMouseUp={e => commitSeek(Number((e.target as HTMLInputElement).value))}
              onTouchEnd={e => commitSeek(Number((e.target as HTMLInputElement).value))}
              onKeyUp={e => commitSeek(Number((e.target as HTMLInputElement).value))}
            />
          </div>

          {/* Individual Stream Volume Control */}
          <div className="music-vol-wrap">
            <button
              type="button"
              id="btnMuteMusic"
              className="music-mute-btn"
              onClick={onToggleMute}
              aria-label={muted || effectiveVolume === 0 ? t('unmuteMusic', lang) : t('muteMusic', lang)}
              title={muted || effectiveVolume === 0 ? t('unmuteMusic', lang) : t('muteMusic', lang)}
            >
              <Icon name={muted || effectiveVolume === 0 ? 'volumeMute' : 'volume'} />
            </button>

            <div className="music-vol-label">{t('musicVolume', lang)}</div>

            <input
              id="musicVolumeSlider"
              type="range"
              className="music-range music-vol-slider"
              aria-label={t('musicVolume', lang)}
              min={0}
              max={100}
              step={1}
              value={effectiveVolume}
              style={{ '--p': `${effectiveVolume}%` } as React.CSSProperties}
              onChange={e => onVolumeChange(clampVolume(Number(e.target.value)))}
            />

            <span className="music-vol-pct tabular-nums" data-testid="musicVolumePct">
              {effectiveVolume}%
            </span>
          </div>

          {/* Visualizer animation when playing */}
          {music.playing && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '3px', height: '14px', marginTop: '12px' }}>
              {[0.4, 0.8, 0.5, 0.9, 0.6, 1.0, 0.7, 0.3, 0.8, 0.5, 0.9, 0.4].map((h, i) => (
                <span
                  key={i}
                  style={{
                    flex: 1,
                    height: `${h * 100}%`,
                    backgroundColor: 'var(--accent-text)',
                    borderRadius: '2px',
                    opacity: 0.75,
                    animation: `pulse 1s ease-in-out infinite alternate`,
                    animationDelay: `${(i * 0.1).toFixed(1)}s`,
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Unified YouTube Music Search & Direct Link Bar */}
        <div style={{ marginBottom: '14px' }}>
          <form onSubmit={handleSubmitSearchOrUrl} style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
            <input
              type="text"
              data-testid="musicSearchInput"
              aria-label="Search YouTube music or paste YouTube link"
              placeholder="Search lo-fi, synthwave, OST or paste URL..."
              value={searchInput}
              onChange={e => setSearchInput(e.target.value)}
              style={{ flex: 1, minWidth: 0, fontSize: '13px' }}
            />
            <button
              type="submit"
              data-testid="musicSearchSubmit"
              className="btn primary"
              disabled={!searchInput.trim() || isSearching}
              style={{ minHeight: '38px', padding: '0 12px', fontSize: '12.5px', display: 'inline-flex', alignItems: 'center', gap: '5px', whiteSpace: 'nowrap' }}
            >
              <Icon name={detectedUrlId ? 'play' : 'search'} style={{ width: '14px', height: '14px' }} />
              <span>{detectedUrlId ? 'Play URL' : isSearching ? '...' : 'Search'}</span>
            </button>
          </form>

          {/* Quick Genre Search Actions */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {MUSIC_QUICK_SEARCHES.map(preset => (
              <button
                key={preset.label}
                type="button"
                data-testid={`musicQuickSearch-${preset.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                onClick={() => {
                  setSearchInput(preset.query);
                  void runYouTubeSearch(preset.query);
                }}
                className="px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-[11px] font-medium text-white/80 hover:text-white transition-colors"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Live YouTube Music Search Results */}
        {showSearchPanel && (
          <section
            aria-label="YouTube music search results"
            data-testid="musicSearchResults"
            className="mb-3.5 p-2.5 rounded-xl bg-white/[0.03] border border-white/10 flex flex-col gap-2"
          >
            <div className="flex items-center justify-between gap-2 px-0.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/60">
                {lastSearchedQuery ? `Results for “${lastSearchedQuery}”` : 'YouTube Music Search'}
              </span>
              <button
                type="button"
                onClick={clearSearchPanel}
                className="text-[11px] text-white/55 hover:text-white transition-colors"
                aria-label="Clear music search results"
              >
                Clear
              </button>
            </div>

            {isSearching ? (
              <div className="py-4 text-center text-xs text-white/60">
                Searching YouTube music...
              </div>
            ) : searchConfigured === false ? (
              <div
                data-testid="musicSearchUnconfigured"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg bg-white/[0.04] border border-white/10 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-white/95 m-0">In-app YouTube search needs a server key</p>
                  <p className="text-[11px] text-white/65 mt-1 mb-0 leading-relaxed">
                    Add <code className="text-white/90 font-mono">YOUTUBE_API_KEY</code> in Secrets to enable live search, or paste any YouTube URL/ID above.
                  </p>
                </div>
                {lastSearchedQuery && (
                  <a
                    href={`https://www.youtube.com/results?search_query=${encodeURIComponent(lastSearchedQuery)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-semibold hover:brightness-110 transition-all [&>svg]:w-3 [&>svg]:h-3"
                  >
                    <span>Search on YouTube</span>
                    <Icon name="external" />
                  </a>
                )}
              </div>
            ) : searchError ? (
              <div className="px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-400/25 text-xs text-rose-100">
                {searchError}
              </div>
            ) : searchResults && searchResults.length === 0 ? (
              <div className="py-3 text-center text-xs text-white/55">
                No tracks matched “{lastSearchedQuery}”. Try another genre or paste a direct link.
              </div>
            ) : (
              <div className="flex flex-col gap-1.5 max-h-60 overflow-y-auto custom-scrollbar pr-0.5">
                {(searchResults || []).map(res => {
                  const inQueue = queueState.items.some(q => q.youtubeId === res.youtubeId);
                  return (
                    <div
                      key={res.youtubeId}
                      data-testid={`musicSearchResult-${res.youtubeId}`}
                      className="flex items-center gap-2 p-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] transition-colors min-w-0"
                    >
                      <button
                        type="button"
                        onClick={() => playStream(res.youtubeId, res.title)}
                        className="flex items-center gap-2 flex-1 min-w-0 text-left"
                      >
                        <div className="relative w-16 aspect-video rounded-md overflow-hidden bg-black/70 shrink-0 border border-white/10">
                          <img
                            src={res.thumbnailUrl}
                            alt={res.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={e => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className="w-full h-full object-cover block"
                          />
                          {res.duration && (
                            <span className="absolute bottom-0.5 right-0.5 px-1 py-0.5 rounded bg-black/85 text-[9px] font-semibold text-white tabular-nums leading-none">
                              {res.duration}
                            </span>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{res.title}</div>
                          <div className="text-[11px] text-white/55 truncate">{res.channel}</div>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => playStream(res.youtubeId, res.title)}
                          aria-label={`Play ${res.title}`}
                          className="h-7 px-2 rounded-md bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-semibold hover:brightness-110 transition-all inline-flex items-center gap-1 [&>svg]:w-3 [&>svg]:h-3"
                        >
                          <Icon name="play" />
                          <span>Play</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleQueueTrack({
                              youtubeId: res.youtubeId,
                              title: res.title,
                              channel: res.channel,
                              duration: res.duration,
                              thumbnailUrl: res.thumbnailUrl,
                            })
                          }
                          aria-label={inQueue ? `${res.title} already in queue` : `Queue ${res.title}`}
                          data-testid={`musicQueueAdd-${res.youtubeId}`}
                          className={`h-7 px-2 rounded-md text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                            inQueue
                              ? 'bg-white/12 border-white/25 text-white/85'
                              : 'bg-white/[0.06] hover:bg-white/[0.14] border-white/12 text-white/85'
                          }`}
                        >
                          {inQueue ? 'Queued' : '+ Queue'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Up Next Queue */}
        <section
          aria-label="Up Next Music Queue"
          data-testid="musicQueueSection"
          className="mb-3.5 p-2.5 rounded-xl bg-white/[0.025] border border-white/10 flex flex-col gap-2"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white/85">
              <Icon name="listView" style={{ width: '13px', height: '13px', color: 'var(--accent-text)' }} />
              <span>Up Next Queue</span>
              <span className="text-[11px] font-mono tabular-nums text-white/50">
                ({queueState.items.length})
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="musicRepeatToggle"
                aria-pressed={queueState.repeatOne}
                onClick={() =>
                  commitQueue({
                    ...queueState,
                    repeatOne: !queueState.repeatOne,
                  })
                }
                title={queueState.repeatOne ? 'Repeating current track' : 'Auto-advance queued tracks'}
                className={`h-6 px-2 rounded-md text-[10.5px] font-semibold border inline-flex items-center gap-1 transition-colors [&>svg]:w-3 [&>svg]:h-3 ${
                  queueState.repeatOne
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-white'
                    : 'bg-white/[0.04] border-white/10 text-white/70 hover:text-white'
                }`}
              >
                <Icon name="repeat" />
                <span>{queueState.repeatOne ? 'Repeat 1' : 'Queue Auto'}</span>
              </button>

              {queueState.items.length > 0 && (
                <button
                  type="button"
                  data-testid="musicClearQueueBtn"
                  onClick={() => commitQueue(clearMusicQueue(queueState))}
                  className="h-6 px-2 rounded-md text-[10.5px] font-semibold bg-white/[0.04] hover:bg-rose-500/15 border border-white/10 hover:border-rose-400/30 text-white/65 hover:text-rose-200 transition-colors"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {queueState.items.length === 0 ? (
            <p className="text-[11px] text-white/50 m-0 px-0.5 leading-snug">
              Search tracks above and click <span className="text-white/75 font-semibold">+ Queue</span> to line up your study soundtrack.
            </p>
          ) : (
            <div className="flex flex-col gap-1 max-h-44 overflow-y-auto custom-scrollbar pr-0.5">
              {queueState.items.map((item, idx) => {
                const isActive = item.youtubeId === music.youtubeId;
                return (
                  <div
                    key={item.id}
                    data-testid={`musicQueueItem-${item.youtubeId}`}
                    className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border transition-colors min-w-0 ${
                      isActive
                        ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                        : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.06]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handlePlayQueueItem(item)}
                      className="flex items-center gap-2 flex-1 min-w-0 text-left"
                    >
                      <span className="text-[11px] font-mono tabular-nums text-white/45 w-4 shrink-0 text-center">
                        {isActive && music.playing ? '▶' : idx + 1}
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{item.title}</div>
                        <div className="text-[10.5px] text-white/55 truncate flex items-center gap-1.5">
                          <span className="truncate">{item.channel}</span>
                          {item.duration && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums shrink-0">{item.duration}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => commitQueue(reorderMusicQueueItem(queueState, item.youtubeId, 'up'))}
                        aria-label={`Move ${item.title} up`}
                        className="w-6 h-6 rounded flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 disabled:opacity-25 [&>svg]:w-3 [&>svg]:h-3"
                      >
                        <Icon name="chevronUp" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === queueState.items.length - 1}
                        onClick={() => commitQueue(reorderMusicQueueItem(queueState, item.youtubeId, 'down'))}
                        aria-label={`Move ${item.title} down`}
                        className="w-6 h-6 rounded flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 disabled:opacity-25 [&>svg]:w-3 [&>svg]:h-3"
                      >
                        <Icon name="chevronDown" />
                      </button>
                      <button
                        type="button"
                        onClick={() => commitQueue(removeMusicQueueItem(queueState, item.youtubeId))}
                        aria-label={`Remove ${item.title} from queue`}
                        data-testid={`musicQueueRemove-${item.youtubeId}`}
                        className="w-6 h-6 rounded flex items-center justify-center text-white/55 hover:text-rose-300 hover:bg-rose-500/15 [&>svg]:w-3 [&>svg]:h-3"
                      >
                        <Icon name="x" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Saved / Pasted YouTube Links in browser */}
        <div style={{ marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
            <span style={{ fontSize: '12px', fontWeight: 650, color: 'var(--muted)' }}>
              {t('savedLinksTitle', lang)}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--accent)' }}>
              <Icon name="cloud" style={{ width: '12px', height: '12px' }} />
              Synced with Cloud
            </span>
          </div>
          <SavedLinksList
            currentActiveId={music.youtubeId}
            onSelect={handleSelectSavedLink}
            lang={lang}
            filterType="music"
          />
        </div>

        {/* Preset Streams */}
        <div>
          <h4 style={{ margin: '0 0 8px', fontSize: '13.5px', fontWeight: 650, color: 'var(--muted)' }}>
            {t('presetStreams', lang)}
          </h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {YOUTUBE_MUSIC_PRESETS.map(preset => {
              const isCurrent = music.youtubeId === preset.id;
              return (
                <div
                  key={preset.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    padding: '6px 10px',
                    borderRadius: '9px',
                    background: isCurrent ? 'var(--accent-soft)' : 'rgba(255, 255, 255, 0.03)',
                    border: `1px solid ${isCurrent ? 'var(--accent)' : 'rgba(255, 255, 255, 0.06)'}`,
                    transition: 'all 0.15s',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      minWidth: 0,
                      flex: 1,
                      textAlign: 'left',
                    }}
                  >
                    <span style={{ color: isCurrent ? 'var(--accent-text)' : 'var(--muted)' }}>
                      <Icon name="disc" />
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '13px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {preset.title}
                      </div>
                      {preset.author && (
                        <div style={{ fontSize: '11px', color: 'var(--muted)' }}>
                          {preset.author}
                        </div>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        handleQueueTrack({
                          youtubeId: preset.id,
                          title: preset.title,
                          channel: preset.author || 'YouTube',
                        })
                      }
                      aria-label={`Queue ${preset.title}`}
                      className="h-6 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 text-[10.5px] font-semibold text-white/80 whitespace-nowrap"
                    >
                      + Queue
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectPreset(preset)}
                      aria-label={`Play ${preset.title}`}
                      style={{ color: isCurrent && music.playing ? '#34d399' : 'var(--muted)', fontSize: '12px' }}
                    >
                      <Icon name={isCurrent && music.playing ? 'volume' : 'play'} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
