import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft, ArrowRight, AudioLines, Building2, ChevronDown, CloudRain, Coffee,
  Compass, Grid2X2, Headphones, Heart, LayoutGrid, MessageCircle,
  PanelsTopLeft, Play, Search, Trees, UsersRound, Volume2, VolumeX, X,
} from 'lucide-react';
import './spaces.css';
import { Icon } from './Icons';
import type { Settings, TimerPhase, TimerStatus, ModeKey } from '../types';
import { fmtClock } from '../lib/utils';
import {
  formatTimeDisplay,
  getClockFontInlineStyle,
  isEffectiveNowMode,
} from '../lib/clockDisplay';
import {
  computeInfiniteElapsedMs,
  formatCountUpClock,
} from '../lib/infiniteEngine';
import {
  CURATED_ROOM_SPACES,
  SPACE_CATEGORIES,
  SPACES_CUSTOM_EVENT,
  SPACES_FAVORITES_EVENT,
  buildRoomSpacesPool,
  fetchYouTubeSpaceMeta,
  filterRoomSpaces,
  getSpaceThumbnailUrl,
  loadCustomSpaces,
  loadFavoriteSpaceIds,
  saveFavoriteSpaceIds,
  toggleFavoriteSpace,
  upsertCustomSpace,
  type RoomSpace,
  type SpaceCategory,
  type SpacePreset,
} from '../lib/spacesCatalog';
import { extractYouTubeId } from '../lib/youtube';
import {
  sendRoomMessage,
  subscribeToRoomMessages,
  type RoomMember,
  type RoomMessage,
  type StudyRoom,
} from '../lib/studyRooms';
import {
  computeSyncedSpacePositionSeconds,
  formatSpaceTime,
  getSpaceAudioBlockMessage,
  getSpacePhaseOptions,
  getSpaceVolumeFillPercent,
  isSpaceRoomActive,
  type SpaceAudioBlocker,
} from '../lib/spacesExperience';

const categoryIcons = {
  all: Grid2X2, nature: Trees, cafe: Coffee, window: PanelsTopLeft,
  lofi: Headphones, city: Building2, ocean: CloudRain,
};

interface SpaceExperienceProps {
  settings: Settings;
  onUpdateSettings: (s: Settings, path?: string) => void;
  timerState: {
    mode?: 'pomodoro' | 'countdown' | 'infinite';
    status: TimerStatus;
    phase: TimerPhase;
    remainingMs: number;
    durationMs: number;
    elapsedMs?: number;
    runs?: [number, number][];
    runStart?: number | null;
    cycle: number;
  };
  onToggleTimer: () => void;
  onResetTimer: () => void;
  onFinishInfiniteTimer?: () => void;
  onSkipTimer: () => void;
  onSetPhase: (p: TimerPhase) => void;
  onOpenTasks: () => void;
  onOpenSounds: () => void;
  onOpenNotes: () => void;
  onOpenMusic: () => void;
  onOpenSettings: () => void;
  onOpenThemes?: () => void;
  onOpenCalculator?: () => void;
  onOpenTodo?: () => void;
  onOpenWeather?: () => void;
  onOpenStudyTube?: () => void;
  onOpenPdfStudio?: () => void;
  onOpenRooms?: () => void;
  currentRoomCode?: string | null;
  activeRoom?: StudyRoom | null;
  roomMembers?: RoomMember[];
  activeRoomSpace?: RoomSpace | null;
  onSelectSpace: (space: RoomSpace | null) => Promise<void> | void;
  spaceMuted: boolean;
  spaceVolume: number;
  spaceAudioBlockedBy?: SpaceAudioBlocker;
  onPauseBlockingAudio?: () => void;
  spacePlaybackSample?: { currentTime: number; duration: number };
  onSyncSpacePosition?: (seconds: number, duration?: number) => Promise<void> | void;
  onToggleSpaceMuted: () => void;
  onChangeSpaceVolume: (vol: number) => void;
  onToast: (msg: string, type?: 'err' | '') => void;
  isHost?: boolean;
  nowMode?: boolean;
  isFs?: boolean;
  onToggleFs?: () => void;
  onSwitchMode?: (mode: ModeKey) => void;
}

export const SpaceExperience: React.FC<SpaceExperienceProps> = ({
  settings,
  timerState,
  onToggleTimer,
  onResetTimer,
  onFinishInfiniteTimer,
  onSetPhase,
  onOpenTasks,
  onOpenSounds,
  onOpenNotes,
  onOpenSettings,
  onOpenCalculator,
  onOpenWeather,
  onOpenStudyTube,
  onOpenPdfStudio,
  onOpenRooms,
  currentRoomCode,
  activeRoom,
  roomMembers = [],
  activeRoomSpace,
  onSelectSpace,
  spaceMuted,
  spaceVolume,
  spaceAudioBlockedBy = null,
  onPauseBlockingAudio,
  spacePlaybackSample,
  onSyncSpacePosition,
  onToggleSpaceMuted,
  onChangeSpaceVolume,
  onToast,
  isHost = false,
  nowMode,
  isFs = false,
  onToggleFs,
  onSwitchMode,
}) => {
  const inRoom = isSpaceRoomActive(currentRoomCode, activeRoom);

  // Drawer states
  const [spacesDrawerOpen, setSpacesDrawerOpen] = useState(false);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const [toolsDrawerOpen, setToolsDrawerOpen] = useState(false);


  // Timer card collapse & pace state
  const [timerCollapsed, setTimerCollapsed] = useState(false);
  const [timerPace, setTimerPace] = useState<'personal' | 'synced'>('personal');
  const [showPaceMenu, setShowPaceMenu] = useState(false);

  // Spaces catalog state
  const [catalogTab, setCatalogTab] = useState<'videos' | 'favorites'>('videos');
  const [catalogCategory, setCatalogCategory] = useState<SpaceCategory>('all');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [pendingScene, setPendingScene] = useState<SpacePreset | null>(null);
  const [miniBarExpanded, setMiniBarExpanded] = useState(false);


  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoriteSpaceIds());
  const [customSpaces, setCustomSpaces] = useState<SpacePreset[]>(() => loadCustomSpaces());

  // Room chat state
  const [roomMessages, setRoomMessages] = useState<RoomMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const chatMessagesEndRef = useRef<HTMLDivElement>(null);

  const prefersReducedMotion = useReducedMotion();
  const animDisabled = settings.appearance.animation === 'off' || Boolean(prefersReducedMotion);
  const detectedYouTubeId = useMemo(() => extractYouTubeId(catalogQuery), [catalogQuery]);
  const lang = settings.language || 'en';
  const phaseOptions = useMemo(() => getSpacePhaseOptions(lang), [lang]);

  const isInfinite =
    settings.timer.mode === 'infinite' ||
    timerState.mode === 'infinite' ||
    activeRoom?.timer?.mode === 'infinite';
  const effectiveNow = isEffectiveNowMode(
    nowMode ?? settings.clock.nowMode,
    activeRoom?.nowMode
  );
  const isRoomSyncedFollower = Boolean(activeRoom?.timerMode === 'synced' && !isHost);
  const clockFontStyle = getClockFontInlineStyle(settings.clock.style);
  const infiniteElapsedMs = isInfinite ? computeInfiniteElapsedMs(timerState) : 0;
  const spaceTimerDisplay = formatTimeDisplay(
    isInfinite ? formatCountUpClock(infiniteElapsedMs) : fmtClock(timerState.remainingMs),
    effectiveNow
  );
  const showFinishInfiniteBtn =
    isInfinite && (timerState.status !== 'idle' || infiniteElapsedMs > 0) && Boolean(onFinishInfiniteTimer);

  // Enforce Room Synced pace whenever inside an Infinite room / Infinite mode
  useEffect(() => {
    if (inRoom && (isInfinite || activeRoom?.timerMode === 'synced')) {
      setTimerPace('synced');
    }
  }, [inRoom, isInfinite, activeRoom?.timerMode]);

  // Close room drawers if user leaves room
  useEffect(() => {
    if (!inRoom) {
      setSpacesDrawerOpen(false);
      setChatDrawerOpen(false);
      setToolsDrawerOpen(false);
      setShowPaceMenu(false);
    }
  }, [inRoom]);

  // Subscribe to room chat when room is active
  useEffect(() => {
    if (!inRoom || !currentRoomCode) {
      setRoomMessages([]);
      return;
    }
    const unsub = subscribeToRoomMessages(
      currentRoomCode,
      messages => {
        setRoomMessages(messages);
      },
      err => {
        console.warn('Space chat subscription warning:', err);
      }
    );
    return () => unsub();
  }, [inRoom, currentRoomCode]);

  // Auto-scroll chat to bottom
  useEffect(() => {
    if (chatDrawerOpen && chatMessagesEndRef.current) {
      chatMessagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatDrawerOpen, roomMessages.length]);

  // Handle chat sending
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inRoom || !currentRoomCode) {
      onToast('Join or create a study room to chat in Spaces.', 'err');
      return;
    }
    const trimmed = chatDraft.trim();
    if (!trimmed || sendingMsg) return;
    try {
      setSendingMsg(true);
      await sendRoomMessage(currentRoomCode, trimmed, 'chat');
      setChatDraft('');
    } catch {
      onToast('Could not send message. Please try again.', 'err');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleSendReaction = async (reaction: string) => {
    if (!inRoom || !currentRoomCode) {
      onToast('Join or create a study room to send reactions.', 'err');
      return;
    }
    try {
      await sendRoomMessage(currentRoomCode, reaction, 'reaction');
    } catch {
      onToast('Could not send reaction.', 'err');
    }
  };

  // Keep favorites & custom pasted spaces synced across RoomSpacesPanel and SpaceExperience
  useEffect(() => {
    const syncFavs = () => setFavoriteIds(loadFavoriteSpaceIds());
    const syncCustom = () => setCustomSpaces(loadCustomSpaces());
    window.addEventListener(SPACES_FAVORITES_EVENT, syncFavs);
    window.addEventListener(SPACES_CUSTOM_EVENT, syncCustom);
    return () => {
      window.removeEventListener(SPACES_FAVORITES_EVENT, syncFavs);
      window.removeEventListener(SPACES_CUSTOM_EVENT, syncCustom);
    };
  }, []);

  // Filtered curated + custom + favorited spaces
  const allSpacesPool = useMemo(
    () =>
      buildRoomSpacesPool({
        customSpaces,
        activeSpace: activeRoomSpace,
        favoriteIds,
      }),
    [customSpaces, activeRoomSpace, favoriteIds]
  );

  const filteredSpaces = useMemo(() => {
    const curatedOnly = catalogTab === 'videos' && catalogCategory !== 'all';
    return filterRoomSpaces(curatedOnly ? CURATED_ROOM_SPACES : allSpacesPool, {
      category: catalogCategory,
      query: detectedYouTubeId ? '' : catalogQuery,
      favoritesOnly: catalogTab === 'favorites',
      favoriteIds,
    });
  }, [allSpacesPool, catalogCategory, catalogQuery, catalogTab, favoriteIds, detectedYouTubeId]);

  const handleToggleFav = (youtubeId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const match = allSpacesPool.find(sp => sp.youtubeId === youtubeId);
    if (match && !favoriteIds.includes(youtubeId)) {
      setCustomSpaces(upsertCustomSpace(match));
    }
    const updated = toggleFavoriteSpace(favoriteIds, youtubeId);
    setFavoriteIds(updated);
    saveFavoriteSpaceIds(updated);
  };

  const [syncTickNow, setSyncTickNow] = useState(() => Date.now());
  const [scrubSeconds, setScrubSeconds] = useState<number | null>(null);

  useEffect(() => {
    if (!spacesDrawerOpen || !activeRoomSpace?.startedAt) return;
    setSyncTickNow(Date.now());
    const id = window.setInterval(() => setSyncTickNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [spacesDrawerOpen, activeRoomSpace?.startedAt]);

  const handleSelectPreset = async (preset: SpacePreset) => {
    if (!inRoom) {
      onToast('Join or create a Study Room to pick a shared space.', 'err');
      return;
    }
    const now = Date.now();
    try {
      await onSelectSpace({
        youtubeId: preset.youtubeId,
        title: preset.title,
        author: preset.author,
        category: preset.category,
        updatedAt: now,
        startedAt: now,
        anchorSeconds: 0,
      });
      setSpacesDrawerOpen(false);
      setPendingScene(null);
    } catch {
      onToast('Could not apply space.', 'err');
    }
  };

  const handleApplyCustomLink = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inRoom) return;
    const raw = catalogQuery.trim();
    if (!raw) return;
    const ytid = extractYouTubeId(raw);
    if (!ytid) {
      onToast('Invalid YouTube URL or Video ID.', 'err');
      return;
    }
    const meta = await fetchYouTubeSpaceMeta(ytid);
    const newPreset: SpacePreset = {
      youtubeId: ytid,
      title: meta.title,
      author: meta.author,
      category: 'lofi',
    };
    setCustomSpaces(upsertCustomSpace(newPreset));
    setCatalogQuery('');
    await handleSelectPreset(newPreset);
  };

  // Determine current active space info
  const currentActiveSpace = useMemo(() => {
    if (activeRoomSpace?.youtubeId) return activeRoomSpace;
    const defBg = settings.modes.spaces?.bg;
    if (defBg?.youtubeId) {
      return {
        youtubeId: defBg.youtubeId,
        title: defBg.youtubeTitle || 'Lofi Beats to Relax / Study To',
        author: 'Lofi Girl',
        updatedAt: Date.now(),
      };
    }
    return {
      youtubeId: 'n61ULEU7CO0',
      title: 'Lofi Beats to Relax / Study To',
      author: 'Lofi Girl',
      updatedAt: Date.now(),
    };
  }, [activeRoomSpace, settings.modes.spaces?.bg]);

  const totalCycles = 4;
  const currentCycle = Math.min(totalCycles, Math.max(0, timerState.cycle));

  useEffect(() => {
    const closePanel = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setSpacesDrawerOpen(false);
      setChatDrawerOpen(false);
      setToolsDrawerOpen(false);
      setShowPaceMenu(false);
    };
    window.addEventListener('keydown', closePanel);
    return () => window.removeEventListener('keydown', closePanel);
  }, []);

  // Confirm a lobby choice before changing playback for everyone in the room.
  useEffect(() => {
    if (inRoom && pendingScene) setSpacesDrawerOpen(true);
  }, [inRoom, pendingScene]);

  const openCatalog = () => {
    setToolsDrawerOpen(false);
    setChatDrawerOpen(false);
    setSpacesDrawerOpen(true);
  };

  const gallery = (
    <section className="spaces-gallery" aria-label="Space library">
      {inRoom && pendingScene && (
        <div className="spaces-pending">
          <span>Share <b>{pendingScene.title}</b> with this room?</span>
          <button onClick={() => handleSelectPreset(pendingScene)}>Play for everyone</button>
          <button onClick={() => setPendingScene(null)} aria-label="Dismiss selection"><X /></button>
        </div>
      )}
      <div className="spaces-controls">
        <div className="spaces-tabs">
          <button aria-pressed={catalogTab === 'videos'} onClick={() => setCatalogTab('videos')}>
            <Compass />Explore
          </button>
          <button aria-pressed={catalogTab === 'favorites'} onClick={() => setCatalogTab('favorites')}>
            <Heart />Favorites <small>{favoriteIds.length}</small>
          </button>
        </div>
        <form className="spaces-search" onSubmit={e => {
          e.preventDefault();
          if (inRoom && detectedYouTubeId) void handleApplyCustomLink();
        }}>
          <Search />
          <input
            placeholder={inRoom ? 'Search or paste a YouTube link' : 'Search spaces or creators'}
            aria-label={inRoom ? 'Search or paste a YouTube link' : 'Search spaces or creators'}
            value={catalogQuery}
            onChange={e => setCatalogQuery(e.target.value)}
          />
          {catalogQuery && <button type="button" aria-label="Clear search" onClick={() => setCatalogQuery('')}><X /></button>}
          {inRoom && detectedYouTubeId && <button type="submit">Play</button>}
        </form>
      </div>
      <div className="spaces-categories" aria-label="Categories">
        {SPACE_CATEGORIES.map(({ id, label }) => {
          const Symbol = categoryIcons[id];
          return (
            <button key={id} aria-pressed={catalogCategory === id}
              onClick={() => setCatalogCategory(id)}>
              <Symbol />{label}
            </button>
          );
        })}
      </div>
      <div className="spaces-results">
        {!filteredSpaces.length ? (
          <div className="spaces-empty" role="status">
            {catalogTab === 'favorites' && !favoriteIds.length
              ? 'Tap a heart to save a space here.'
              : 'No spaces match these filters.'}
            <button onClick={() => {
              setCatalogCategory('all');
              setCatalogTab('videos');
              setCatalogQuery('');
            }}>Show all spaces</button>
          </div>
        ) : (
          <div className="spaces-grid">
            {filteredSpaces.map(preset => {
              const { youtubeId, title, author, category } = preset;
              const current = inRoom && currentActiveSpace.youtubeId === youtubeId;
              const saved = favoriteIds.includes(youtubeId);
              return (
                <article className="spaces-tile" key={youtubeId} data-current={current}>
                  <button className="spaces-scene" onClick={() => {
                    if (inRoom) return handleSelectPreset(preset);
                    setPendingScene(preset);
                    onOpenRooms?.();
                  }}
                    aria-label={inRoom ? 'Play ' + title : 'Join a room to use ' + title}>
                    <span className="spaces-art" data-category={category}>
                      <span className="spaces-placeholder">{React.createElement(categoryIcons[category])}</span>
                      <img loading="lazy" alt="" src={getSpaceThumbnailUrl(youtubeId)}
                        onError={e => { e.currentTarget.hidden = true; }} />
                      <span className="spaces-action">{inRoom ? <Play /> : <UsersRound />}</span>
                      {current && <span className="spaces-live"><AudioLines />Playing</span>}
                    </span>
                    <strong>{title}</strong>
                    <span>{author}</span>
                  </button>
                  <button className="spaces-save" aria-pressed={saved}
                    aria-label={(saved ? 'Remove from favorites: ' : 'Add to favorites: ') + title}
                    onClick={e => handleToggleFav(youtubeId, e)}>
                    <Heart fill={saved ? 'currentColor' : 'none'} />
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );

  if (!inRoom) {
    return (
      <main className="spaces-ui spaces-lobby" data-testid="spaceRoomRequiredGate">
        <div className="spaces-wrap">
          <header>
            <button onClick={() => onSwitchMode?.('focus')} data-testid="spaceGateBackFocusBtn">
              <ArrowLeft />Back to Focus
            </button>
            <nav aria-label="Modes">
              <button onClick={() => onSwitchMode?.('home')}>Home</button>
              <button onClick={() => onSwitchMode?.('ambient')}>Ambient</button>
            </nav>
          </header>
          <section className="spaces-hero">
            <div><AudioLines /> PEAKUS</div>
            <h1>Study Spaces</h1>
            <p>Join a room to share a scene, chat and focus together.</p>
            <button data-testid="spaceGateOpenRoomsBtn" onClick={() => {
              setPendingScene(null);
              onOpenRooms?.();
            }}>
              <UsersRound />Join or create a room<ArrowRight />
            </button>
          </section>
          {gallery}
        </div>
      </main>
    );
  }

  return (
    <div className="spaces-ui spaces-session">
      <button className="spaces-room sp-glass" onClick={onOpenRooms} data-testid="spaceRoomsBtn" aria-label={`Manage study room ${currentRoomCode}`}>
        <UsersRound />
        <span><strong>{activeRoom?.name || 'Study room'}</strong>
          <small>{currentRoomCode} · {roomMembers.length || 1} studying</small>
        </span>
        <ChevronDown />
      </button>
      <aside
        aria-label="Study Space Timer"
        className="absolute top-2.5 right-2.5 sm:top-4 sm:right-5 pointer-events-auto z-30 max-w-[calc(100vw-20px)]"
      >
        <motion.div
          layout={!animDisabled}
          initial={animDisabled ? false : { opacity: 0, y: -12, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={animDisabled ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 28 }}
          className="sp-glass sp-timer-card"
          data-testid="spaceTimerCard"
        >
          {/* Top Header: Single Pace Selector + Cycle Dots + Collapse */}
          <div className="flex items-center justify-between gap-1.5 pb-1.5 mb-1.5 border-b border-white/10">
            <div className="relative">
              <button
                type="button"
                className="flex items-center gap-1 px-2.5 min-h-[28px] rounded-full bg-white/10 hover:bg-white/15 text-white/90 font-semibold text-[11px] leading-[1.3] tracking-normal"
                onClick={() => setShowPaceMenu(prev => !prev)}
                aria-expanded={showPaceMenu}
                aria-label={`Timer pace: ${timerPace}`}
                data-testid="spacePaceDropdown"
              >
                <span>{timerPace === 'synced' ? 'Synced' : 'Personal'}</span>
                <Icon name="chevronDown" className="w-3 h-3 text-white/60" />
              </button>

              <AnimatePresence>
                {showPaceMenu && (
                  <motion.div
                    initial={animDisabled ? false : { opacity: 0, y: 4, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={animDisabled ? undefined : { opacity: 0, y: 4, scale: 0.95 }}
                    transition={{ duration: animDisabled ? 0 : 0.14 }}
                    className="sp-glass absolute left-0 mt-1.5 w-48 rounded-xl p-1 z-40 flex flex-col gap-0.5"
                  >
                    <button
                      type="button"
                      disabled={isInfinite}
                      className={`w-full text-left px-2.5 py-2 rounded-lg flex flex-col gap-0.5 transition-colors ${
                        isInfinite
                          ? 'opacity-40 cursor-not-allowed text-white/50'
                          : timerPace === 'personal'
                          ? 'bg-[var(--accent-soft)] text-white font-semibold'
                          : 'text-white/75 hover:bg-white/10 hover:text-white'
                      }`}
                      onClick={() => {
                        if (isInfinite) return;
                        setTimerPace('personal');
                        setShowPaceMenu(false);
                        onToast('Switched to Personal Pace.');
                      }}
                    >
                      <span className="font-semibold text-[11px] leading-[1.3] tracking-normal">Personal Pace</span>
                      <span className="text-[10px] leading-[1.3] tracking-normal text-white/55">
                        {isInfinite ? 'Disabled in Infinite Mode' : 'Run your own intervals'}
                      </span>
                    </button>
                    <button
                      type="button"
                      className={`w-full text-left px-2.5 py-2 rounded-lg flex flex-col gap-0.5 transition-colors ${
                        timerPace === 'synced'
                          ? 'bg-[var(--accent-soft)] text-white font-semibold'
                          : 'text-white/75 hover:bg-white/10 hover:text-white'
                      }`}
                      onClick={() => {
                        setTimerPace('synced');
                        setShowPaceMenu(false);
                        onToast('Timer synced with Room Host.');
                      }}
                    >
                      <span className="font-semibold text-[11px] leading-[1.3] tracking-normal">Room Synced</span>
                      <span className="text-[10px] leading-[1.3] tracking-normal text-white/55">Follow room host clock</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {isInfinite ? (
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold leading-[1.3] tracking-normal text-white/75">
                <span className="sp-timer-footer-dot" aria-hidden="true" />
                <span>Host</span>
              </span>
            ) : (
              <div
                className="flex items-center gap-1 px-1.5 py-0.5 bg-white/5 rounded-full"
                title={`Cycle progress: ${currentCycle}/${totalCycles} focus sessions`}
                aria-label={`Cycle progress: ${currentCycle} of ${totalCycles}`}
              >
                {Array.from({ length: totalCycles }).map((_, i) => (
                  <span
                    key={i}
                    className={`w-1.5 h-1.5 rounded-full transition-all duration-300 ${
                      i < currentCycle
                        ? 'bg-[var(--accent)] shadow-[0_0_6px_var(--accent-glow)]'
                        : 'bg-white/20'
                    }`}
                  />
                ))}
              </div>
            )}

            <button
              type="button"
              className="w-7 h-7 rounded-lg grid place-items-center text-white/55 hover:text-white hover:bg-white/10 transition-colors"
              onClick={() => setTimerCollapsed(prev => !prev)}
              aria-label={timerCollapsed ? 'Expand timer' : 'Minimize timer'}
              title={timerCollapsed ? 'Expand timer' : 'Minimize timer'}
            >
              <Icon name={timerCollapsed ? 'plus' : 'minus'} className="w-3.5 h-3.5" />
            </button>
          </div>

          {timerCollapsed ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-lg font-bold tabular-nums leading-[1.15] tracking-normal" style={clockFontStyle}>
                {spaceTimerDisplay}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={isRoomSyncedFollower}
                  className="sp-timer-primary-btn disabled:opacity-40"
                  onClick={onToggleTimer}
                >
                  {timerState.status === 'running' ? 'Pause' : 'Start'}
                </button>
                <button
                  type="button"
                  disabled={isRoomSyncedFollower}
                  className="sp-timer-icon-btn disabled:opacity-40"
                  onClick={onResetTimer}
                  title="Reset (R)"
                  aria-label="Reset Timer"
                >
                  <Icon name="reset" className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <>

              <div
                className="sp-timer-time text-center py-1"
                style={clockFontStyle}
                data-testid="spaceTimerReadout"
              >
                {spaceTimerDisplay}
              </div>

              {!isInfinite && !effectiveNow && timerState.durationMs > 0 && (
                <progress className="spaces-progress" aria-label="Session progress"
                  max={timerState.durationMs} value={Math.max(0, timerState.durationMs - timerState.remainingMs)} />
              )}
              {/* Action Buttons: Pause (accent), Finish (subtle outline), Reset (icon) */}
              <div className="flex items-center justify-center gap-1.5 mt-1.5">
                <button
                  type="button"
                  disabled={isRoomSyncedFollower}
                  className="sp-timer-primary-btn flex-1 disabled:opacity-40"
                  onClick={onToggleTimer}
                  data-testid="spaceTimerToggleBtn"
                >
                  {timerState.status === 'running' ? 'Pause' : 'Start'}
                </button>

                {showFinishInfiniteBtn && onFinishInfiniteTimer && (
                  <button
                    type="button"
                    disabled={isRoomSyncedFollower}
                    className="sp-timer-outline-btn disabled:opacity-40"
                    onClick={onFinishInfiniteTimer}
                    data-testid="spaceFinishInfiniteBtn"
                  >
                    Finish
                  </button>
                )}

                <button
                  type="button"
                  disabled={isRoomSyncedFollower}
                  className="sp-timer-icon-btn disabled:opacity-40"
                  onClick={onResetTimer}
                  title="Reset Timer (R)"
                  aria-label="Reset Timer"
                >
                  <Icon name="reset" className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Phase Selectors (non-infinite) + Settings */}
              <div className="flex items-center justify-between gap-1 pt-2 mt-2 border-t border-white/10">
                <div className="flex items-center gap-0.5 min-w-0">
                  {!isInfinite ? (
                    phaseOptions.map(opt => {
                      const isActive = timerState.phase === opt.key;
                      const shortText =
                        opt.key === 'short' ? 'Short' : opt.key === 'long' ? 'Long' : opt.label;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          title={opt.label}
                          className={`relative px-1.5 py-1 text-[10.5px] leading-[1.3] tracking-normal whitespace-nowrap transition-colors ${
                            isActive ? 'text-white font-semibold' : 'text-white/55 hover:text-white/85'
                          }`}
                          onClick={() => onSetPhase(opt.key)}
                        >
                          {shortText}
                          {isActive && (
                            <motion.div
                              layoutId="spaceActivePhaseIndicator"
                              className="absolute bottom-0 left-1 right-1 h-0.5 bg-[var(--accent)] rounded-full"
                              transition={animDisabled ? { duration: 0 } : undefined}
                            />
                          )}
                        </button>
                      );
                    })
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-medium leading-[1.3] tracking-normal text-white/60 px-1 truncate">
                      {isRoomSyncedFollower ? 'Host controls timer' : ''}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  className="w-7 h-7 rounded-lg grid place-items-center text-white/55 hover:text-white hover:bg-white/10 transition-colors shrink-0"
                  onClick={onOpenSettings}
                  title="Timer & App Settings (,)"
                  aria-label="Settings"
                >
                  <Icon name="gear" className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}
        </motion.div>
      </aside>

      <nav className="spaces-dock sp-glass" aria-label="Study Space Navigation">
        <button onClick={openCatalog} aria-expanded={spacesDrawerOpen} aria-label="Spaces Catalog" data-testid="spaceCatalogBtn">
          <Compass /><span>Spaces</span>
        </button>
        <button aria-label="Study Room Chat" data-testid="spaceChatBtn" aria-expanded={chatDrawerOpen}
          onClick={() => { setToolsDrawerOpen(false); setChatDrawerOpen(true); }}>
          <MessageCircle /><span>Chat</span>
        </button>
        <button onClick={openCatalog} className="spaces-track">
          <AudioLines /><span><small>Now playing</small><strong>{currentActiveSpace.title}</strong></span>
        </button>
        <button onClick={spaceAudioBlockedBy ? openCatalog : onToggleSpaceMuted}
          title={getSpaceAudioBlockMessage(spaceAudioBlockedBy) || undefined}>
          {spaceMuted || spaceAudioBlockedBy || !spaceVolume ? <VolumeX /> : <Volume2 />}
          <span>{spaceAudioBlockedBy ? 'Audio' : spaceMuted ? 'Unmute' : 'Mute'}</span>
        </button>
        <button onClick={() => setToolsDrawerOpen(prev => !prev)} aria-expanded={toolsDrawerOpen}
          data-testid="spaceRetractableToggle">
          <LayoutGrid /><span>Tools</span>
        </button>
      </nav>

      {/* Dim Scrim behind slide-out drawers */}
      <AnimatePresence>
        {(spacesDrawerOpen || chatDrawerOpen) && (
          <motion.div
            key="space-drawer-scrim"
            className="sp-scrim"
            initial={animDisabled ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={animDisabled ? undefined : { opacity: 0 }}
            transition={{ duration: animDisabled ? 0 : 0.18 }}
            onClick={() => {
              setSpacesDrawerOpen(false);
              setChatDrawerOpen(false);
            }}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* 3. SLIDE-OUT SPACES CATALOG DRAWER */}
      <AnimatePresence>
        {spacesDrawerOpen && (
          <motion.div
            initial={animDisabled ? false : { x: -420, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={animDisabled ? undefined : { x: -420, opacity: 0 }}
            transition={animDisabled ? { duration: 0 } : { type: 'spring', stiffness: 390, damping: 32 }}
            className="sp-glass sp-drawer spaces-library"
            data-testid="spaceCatalogDrawer"
          >
            <header className="spaces-library-head">
              <h2>Choose a space</h2>
              <button onClick={() => setSpacesDrawerOpen(false)} aria-label="Close catalog"><X /></button>
            </header>
            {gallery}
            {/* Now-Playing 52px Mini Bar (expandable) */}
            <div className="sp-mini-footer">
              {spaceAudioBlockedBy && (
                <div
                  className="sp-blocked-chip"
                  role="status"
                  data-testid="spaceAudioBlockedNotice"
                >
                  <span className="truncate">
                    {spaceAudioBlockedBy === 'music'
                      ? '🎵 Music on · space muted'
                      : '🎬 Video on · space muted'}
                  </span>
                  {onPauseBlockingAudio && (
                    <button
                      type="button"
                      onClick={onPauseBlockingAudio}
                      className="sp-blocked-btn"
                      data-testid="spacePauseBlockingAudioBtn"
                    >
                      {spaceAudioBlockedBy === 'music' ? 'Pause music' : 'Pause video'}
                    </button>
                  )}
                </div>
              )}

              <div className="sp-mini-bar">
                <button
                  type="button"
                  className="sp-mini-expand-btn"
                  onClick={() => setMiniBarExpanded(v => !v)}
                  aria-expanded={miniBarExpanded}
                  aria-label={miniBarExpanded ? 'Collapse now playing controls' : 'Expand now playing controls'}
                >
                  <img
                    src={getSpaceThumbnailUrl(currentActiveSpace.youtubeId)}
                    alt=""
                    key={currentActiveSpace.youtubeId}
                    onError={e => { e.currentTarget.hidden = true; }}
                    className="sp-mini-thumb"
                  />
                  <div className="sp-mini-meta">
                    <span className="sp-mini-title">{currentActiveSpace.title}</span>
                    <span className="sp-mini-author">
                      @{currentActiveSpace.author || 'Space Creator'}
                    </span>
                  </div>
                </button>

                <div className="sp-mini-vol-wrap">
                  <button
                    type="button"
                    className={`sp-mini-mute-btn ${!spaceMuted && spaceVolume > 0 ? 'is-live' : ''}`}
                    onClick={onToggleSpaceMuted}
                    title={
                      getSpaceAudioBlockMessage(spaceAudioBlockedBy) ||
                      (spaceMuted ? 'Unmute space sound' : 'Mute space sound')
                    }
                    aria-label={spaceMuted ? 'Unmute space sound' : 'Mute space sound'}
                    aria-pressed={!spaceMuted}
                    data-testid="spaceCatalogMuteBtn"
                  >
                    <Icon name={spaceMuted || spaceVolume === 0 ? 'volumeMute' : 'volume'} className="w-4 h-4" />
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
                    className="music-range sp-mini-slider"
                    aria-label="Space Ambient Volume"
                    title={getSpaceAudioBlockMessage(spaceAudioBlockedBy) || 'Space Ambient Volume'}
                  />
                </div>
              </div>

              <AnimatePresence initial={false}>
                {miniBarExpanded && (
                  <motion.div
                    initial={animDisabled ? false : { opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={animDisabled ? undefined : { opacity: 0, height: 0 }}
                    transition={{ duration: animDisabled ? 0 : 0.18 }}
                    className="overflow-hidden"
                  >
                    <div className="sp-mini-expanded">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold leading-[1.3] tracking-normal text-white/75 tabular-nums">
                          Vol: {spaceMuted ? '0%' : `${spaceVolume}%`}
                        </span>

                        {activeRoomSpace?.youtubeId && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[10.5px] font-semibold leading-[1.3] tracking-normal text-[var(--accent-text)] tabular-nums"
                              title="Simultaneous room playback timestamp"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
                              {formatSpaceTime(
                                scrubSeconds ??
                                  computeSyncedSpacePositionSeconds(activeRoomSpace, syncTickNow)
                              )}
                            </span>

                            {isHost && onSyncSpacePosition && (
                              <button
                                type="button"
                                onClick={() => {
                                  const livePos =
                                    spacePlaybackSample && spacePlaybackSample.currentTime > 0
                                      ? spacePlaybackSample.currentTime
                                      : computeSyncedSpacePositionSeconds(activeRoomSpace, Date.now());
                                  const liveDur =
                                    spacePlaybackSample?.duration || activeRoomSpace.durationSeconds || 0;
                                  onSyncSpacePosition(livePos, liveDur);
                                }}
                                className="px-2.5 min-h-[28px] rounded-md bg-white/10 hover:bg-white/20 border border-white/15 text-[10.5px] font-semibold leading-[1.3] tracking-normal text-white transition-colors"
                                title="Sync everyone in the room to your current playback timestamp"
                                data-testid="spaceSyncTimestampBtn"
                              >
                                Sync
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {activeRoomSpace?.youtubeId &&
                        isHost &&
                        onSyncSpacePosition &&
                        (spacePlaybackSample?.duration || activeRoomSpace.durationSeconds || 0) > 10 && (() => {
                          const totalDur =
                            spacePlaybackSample?.duration || activeRoomSpace.durationSeconds || 0;
                          const pos =
                            scrubSeconds ??
                            computeSyncedSpacePositionSeconds(activeRoomSpace, syncTickNow);
                          const pct = Math.max(0, Math.min(100, (pos / totalDur) * 100));
                          return (
                            <div className="flex items-center gap-2">
                              <input
                                type="range"
                                min={0}
                                max={Math.floor(totalDur)}
                                value={Math.floor(pos)}
                                onChange={e => setScrubSeconds(Number(e.target.value))}
                                onMouseUp={e => {
                                  const target = Number((e.target as HTMLInputElement).value);
                                  setScrubSeconds(null);
                                  onSyncSpacePosition(target, totalDur);
                                }}
                                onTouchEnd={e => {
                                  const target = Number((e.target as HTMLInputElement).value);
                                  setScrubSeconds(null);
                                  onSyncSpacePosition(target, totalDur);
                                }}
                                style={{ '--p': `${pct.toFixed(1)}%` } as React.CSSProperties}
                                className="music-range flex-1"
                                aria-label="Seek synced room space position"
                              />
                              <span className="text-[10px] leading-[1.3] tracking-normal text-white/55 tabular-nums shrink-0">
                                {formatSpaceTime(totalDur)}
                              </span>
                            </div>
                          );
                        })()}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 4. SLIDE-OUT STUDY ROOM CHAT DRAWER */}
      <AnimatePresence>
        {chatDrawerOpen && (
          <motion.div
            initial={animDisabled ? false : { x: -420, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={animDisabled ? undefined : { x: -420, opacity: 0 }}
            transition={animDisabled ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 30 }}
            className="sp-glass sp-drawer"
            data-testid="spaceChatDrawer"
          >
            <div className="flex items-center justify-between px-3 py-2.5 border-b border-white/10">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent)] shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold leading-[1.3] tracking-normal text-white truncate">
                    {activeRoom?.name || 'Study Space Chat'}
                  </h3>
                  <p className="text-[10.5px] leading-[1.3] tracking-normal text-white/55">
                    Code: {currentRoomCode} · {roomMembers.length} in space
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="sp-icon-btn"
                onClick={() => setChatDrawerOpen(false)}
                aria-label="Close chat"
              >
                <Icon name="x" className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {roomMessages.length === 0 ? (
                <div className="text-center py-10 text-white/40 text-xs">
                  No messages yet. Send a high-five or message below to start!
                </div>
              ) : (
                roomMessages.map(msg => {
                  const isReaction = msg.type === 'reaction';
                  const isSystem = msg.type === 'system' || msg.type === 'nudge';
                  if (isSystem) {
                    return (
                      <div
                        key={msg.id}
                        className="text-center text-[11px] text-white/85 bg-[var(--accent-soft)] border border-[var(--accent-border)] rounded-xl px-3 py-1.5 my-1"
                      >
                        {msg.text}
                      </div>
                    );
                  }
                  return (
                    <div key={msg.id} className="flex items-start gap-2.5 text-left">
                      <div className="w-7 h-7 rounded-full bg-white/15 border border-white/20 flex items-center justify-center text-xs font-bold text-white shrink-0 overflow-hidden">
                        {(msg.senderName || 'U').charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 max-w-[80%]">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="text-[11px] font-semibold text-white/80">
                            {msg.senderName}
                          </span>
                          <span
                            className="text-[9px] text-white/40"
                            style={effectiveNow ? clockFontStyle : undefined}
                          >
                            {effectiveNow
                              ? 'NOW'
                              : new Date(msg.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                          </span>
                        </div>
                        <div
                          className={`rounded-2xl px-3 py-1.5 text-xs ${
                            isReaction
                              ? 'text-2xl bg-transparent p-0'
                              : 'bg-white/10 text-white border border-white/10'
                          }`}
                        >
                          {msg.text}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={chatMessagesEndRef} />
            </div>

            <div className="px-4 py-2 bg-white/[0.02] border-t border-white/5 flex items-center justify-around">
              {['✋ High-five', '🔥 Fire', '👏 Clap', '☕ Coffee', '💯 100'].map(r => (
                <button
                  key={r}
                  type="button"
                  className="px-2 py-1 rounded-lg text-sm hover:bg-white/15 active:scale-90 transition-all"
                  onClick={() => handleSendReaction(r.split(' ')[0])}
                  title={`Send ${r}`}
                >
                  {r.split(' ')[0]}
                </button>
              ))}
            </div>

            <form onSubmit={handleSendMessage} className="p-3 border-t border-white/10 flex gap-2">
              <input
                type="text"
                placeholder="Type a message..."
                value={chatDraft}
                onChange={e => setChatDraft(e.target.value)}
                className="flex-1 min-w-0 bg-white/10 border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder-white/40 focus:outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={!chatDraft.trim() || sendingMsg}
                className="px-3.5 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold text-xs hover:opacity-90 disabled:opacity-30 disabled:pointer-events-none active:scale-95 transition-all flex items-center justify-center shrink-0"
                aria-label="Send message"
              >
                <Icon name="send" className="w-3.5 h-3.5" />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 5. SLEEK RETRACTABLE TOOL DOCK ON BOTTOM-RIGHT CORNER */}
      <div
        className="spaces-tools"
        data-testid="spaceRetractableHub"
      >
        <AnimatePresence>
          {toolsDrawerOpen && (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 440, damping: 30 }}
              className="mb-2 bg-[#0e101c]/88 backdrop-blur-2xl border border-white/15 rounded-2xl p-2 shadow-2xl text-white w-[244px] max-w-[calc(100vw-20px)] flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between px-1 pb-1 border-b border-white/10">
                <span className="text-[10.5px] font-semibold tracking-wide text-white/70">
                  Quick Tools
                </span>
                <button
                  type="button"
                  className="p-0.5 rounded-md text-white/45 hover:text-white hover:bg-white/10 transition-colors"
                  onClick={() => setToolsDrawerOpen(false)}
                  aria-label="Close tools menu"
                >
                  <Icon name="x" className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1">
                {[
                  { icon: 'cloud' as const, label: 'Sounds', action: onOpenSounds, tip: 'Ambient Sounds (M)' },
                  { icon: 'youtube' as const, label: 'StudyTube', action: () => onOpenStudyTube?.(), tip: 'StudyTube (Y)' },
                  { icon: 'fileText' as const, label: 'PDF', action: () => onOpenPdfStudio?.(), tip: 'PDF Studio (P)' },
                  { icon: 'tasks' as const, label: 'Tasks', action: onOpenTasks, tip: 'Tasks (T)' },
                  { icon: 'pencil' as const, label: 'Notes', action: onOpenNotes, tip: 'Notes (N)' },
                  { icon: 'calculator' as const, label: 'Calc', action: () => onOpenCalculator?.(), tip: 'Calculator (C)' },
                  { icon: 'sunCloud' as const, label: 'Weather', action: () => onOpenWeather?.(), tip: 'Weather (W)' },
                  { icon: 'gear' as const, label: 'Settings', action: onOpenSettings, tip: 'Settings (,)' },
                  {
                    icon: (isFs ? 'compress' : 'expand') as 'compress' | 'expand',
                    label: isFs ? 'Exit FS' : 'Full',
                    action: () => onToggleFs?.(),
                    tip: 'Fullscreen (F)',
                  },
                ].map(item => (
                  <button
                    key={item.label}
                    type="button"
                    title={item.tip}
                    onClick={() => {
                      item.action();
                      setToolsDrawerOpen(false);
                    }}
                    className="flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl bg-white/[0.04] hover:bg-white/[0.11] border border-white/[0.06] hover:border-white/20 active:scale-95 transition-all text-white/80 hover:text-white"
                  >
                    <Icon name={item.icon} className="w-3.5 h-3.5" />
                    <span className="text-[9.5px] font-medium whitespace-nowrap">{item.label}</span>
                  </button>
                ))}
              </div>

              {/* Single-row segmented mode bar */}
              <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-white/[0.05] border border-white/[0.08]">
                {(
                  [
                    { id: 'home', label: 'Home' },
                    { id: 'focus', label: 'Focus' },
                    { id: 'ambient', label: 'Ambient' },
                    { id: 'spaces', label: 'Spaces' },
                  ] as const
                ).map(m => (
                  <button
                    key={m.id}
                    type="button"
                    className={`py-1 rounded-lg text-[10px] font-semibold whitespace-nowrap transition-all ${
                      settings.mode === m.id
                        ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-sm'
                        : 'text-white/65 hover:text-white hover:bg-white/10'
                    }`}
                    onClick={() => {
                      onSwitchMode?.(m.id);
                      setToolsDrawerOpen(false);
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

      </div>
    </div>
  );
};
