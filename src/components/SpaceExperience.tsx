import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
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
  const [leftNavCollapsed, setLeftNavCollapsed] = useState(false);

  // Timer card collapse & pace state
  const [timerCollapsed, setTimerCollapsed] = useState(false);
  const [timerPace, setTimerPace] = useState<'personal' | 'synced'>('personal');
  const [showPaceMenu, setShowPaceMenu] = useState(false);

  // Spaces catalog state
  const [catalogTab, setCatalogTab] = useState<'videos' | 'favorites'>('videos');
  const [catalogCategory, setCatalogCategory] = useState<SpaceCategory>('all');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [miniBarExpanded, setMiniBarExpanded] = useState(false);
  const chipRefs = useRef<Record<string, HTMLButtonElement | null>>({});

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
    return filterRoomSpaces(allSpacesPool, {
      category: catalogCategory,
      query: detectedYouTubeId ? '' : catalogQuery,
      favoritesOnly: catalogTab === 'favorites',
      favoriteIds,
    });
  }, [allSpacesPool, catalogCategory, catalogQuery, catalogTab, favoriteIds, detectedYouTubeId]);

  useEffect(() => {
    if (!spacesDrawerOpen) return;
    const activeChipEl = chipRefs.current[catalogCategory];
    if (activeChipEl && typeof activeChipEl.scrollIntoView === 'function') {
      activeChipEl.scrollIntoView({
        inline: 'nearest',
        block: 'nearest',
        behavior: animDisabled ? 'auto' : 'smooth',
      });
    }
  }, [catalogCategory, spacesDrawerOpen, animDisabled]);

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
      onToast(`Space set: ${preset.title}`);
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

  // Gate: Study Spaces only works when inside an active Study Room
  if (!inRoom) {
    return (
      <div className="absolute inset-0 z-30 flex items-center justify-center p-4 pointer-events-auto font-sans">
        <motion.div
          initial={animDisabled ? false : { opacity: 0, y: 12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 30 }}
          className="w-full max-w-md rounded-3xl bg-[#0e101c]/82 backdrop-blur-2xl border border-white/15 p-6 sm:p-7 text-center text-white shadow-2xl"
          data-testid="spaceRoomRequiredGate"
        >
          <div className="mx-auto mb-4 w-12 h-12 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent-text)]">
            <Icon name="users" className="w-6 h-6" />
          </div>
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
            Join a Study Room to Enter Spaces
          </h2>
          <p className="mt-2 text-xs sm:text-sm text-white/65 leading-relaxed">
            Study Spaces share a distraction-free video room background, synced timer options, and group chat exclusively inside active Study Rooms.
          </p>

          <div className="mt-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenRooms?.()}
              data-testid="spaceGateOpenRoomsBtn"
              className="px-4 py-2.5 rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] text-xs sm:text-sm font-semibold shadow-lg hover:brightness-110 active:scale-95 transition-all flex items-center justify-center gap-2"
            >
              <Icon name="users" className="w-4 h-4" />
              <span>Join or Create Room</span>
            </button>
            <button
              type="button"
              onClick={() => onSwitchMode?.('focus')}
              data-testid="spaceGateBackFocusBtn"
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs sm:text-sm font-semibold text-white active:scale-95 transition-all"
            >
              Back to Focus
            </button>
          </div>

          <div className="mt-5 pt-4 border-t border-white/10 flex items-center justify-center gap-1.5">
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
                onClick={() => onSwitchMode?.(m.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors ${
                  settings.mode === m.id
                    ? 'bg-white/15 text-white border border-white/20'
                    : 'text-white/55 hover:text-white hover:bg-white/5'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 pointer-events-none select-none z-20 overflow-hidden font-sans">
      {/* 1. COMPACT TOP-RIGHT FLOATING TIMER HUD */}
      <aside
        aria-label="Study Space Timer"
        className="space-hud-scale absolute top-2.5 right-2.5 sm:top-4 sm:right-5 pointer-events-auto z-30 max-w-[calc(100vw-20px)]"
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
              {/* Hero 28px Time Readout */}
              <div
                className="sp-timer-time text-center py-1"
                style={clockFontStyle}
                data-testid="spaceTimerReadout"
              >
                {spaceTimerDisplay}
              </div>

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

      {/* 2. LEFT-SIDE COLLAPSIBLE FLOATING RAIL (44px glass targets, 18px icons, 10px labels) */}
      {leftNavCollapsed ? (
        <button
          type="button"
          className="space-hud-scale space-hud-rail-anchor sp-glass pointer-events-auto z-30 w-11 h-11 rounded-xl text-white hover:bg-white/15 flex items-center justify-center font-bold text-sm"
          onClick={() => setLeftNavCollapsed(false)}
          title="Expand navigation"
          aria-label="Expand navigation"
          data-testid="spaceNavExpandBtn"
        >
          &gt;
        </button>
      ) : (
        <nav
          aria-label="Study Space Navigation"
          className="space-hud-scale space-hud-rail-anchor sp-glass sp-rail pointer-events-auto z-30"
        >
          <button
            type="button"
            className="w-11 h-7 rounded-lg text-white/55 hover:text-white hover:bg-white/10 transition-colors flex items-center justify-center font-bold text-xs"
            onClick={() => setLeftNavCollapsed(true)}
            title="Collapse navigation"
            aria-label="Collapse navigation"
            data-testid="spaceNavCollapseBtn"
          >
            &lt;
          </button>

          <button
            type="button"
            className={`sp-rail-btn${spacesDrawerOpen ? ' is-active' : ''}`}
            onClick={() => {
              setSpacesDrawerOpen(prev => !prev);
              setChatDrawerOpen(false);
            }}
            aria-expanded={spacesDrawerOpen}
            aria-label="Spaces Catalog"
            title="Spaces Catalog: Browse ambient video backgrounds"
            data-testid="spaceCatalogBtn"
          >
            <Icon name="compass" />
            <span className="sp-rail-label">Spaces</span>
          </button>

          <button
            type="button"
            className={`sp-rail-btn${chatDrawerOpen ? ' is-active' : ''}`}
            onClick={() => {
              setChatDrawerOpen(prev => !prev);
              setSpacesDrawerOpen(false);
            }}
            aria-expanded={chatDrawerOpen}
            aria-label="Study Room Chat"
            title="Room Chat: Chat and celebrate with group members"
            data-testid="spaceChatBtn"
          >
            <Icon name="messageSquare" />
            <span className="sp-rail-label">Chat</span>
            <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
          </button>

          <div className="w-6 h-px bg-white/15" />

          <button
            type="button"
            className="sp-rail-btn"
            onClick={onOpenRooms}
            title={`Room ${currentRoomCode} (${roomMembers.length} active). Click to manage.`}
            aria-label="Study Rooms"
            data-testid="spaceRoomsBtn"
          >
            <Icon name="users" />
            <span className="sp-rail-label">{roomMembers.length || 1}</span>
          </button>
        </nav>
      )}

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
            className="sp-glass sp-drawer"
            data-testid="spaceCatalogDrawer"
          >
            {/* Compact 44px single-row header */}
            <div className="sp-drawer-head">
              <button
                type="button"
                className="sp-icon-btn"
                onClick={() => setSpacesDrawerOpen(false)}
                aria-label="Close catalog"
              >
                <Icon name="arrowLeft" className="w-4 h-4" />
              </button>

              <div className="sp-tabs-pill" role="tablist" aria-label="Spaces catalog view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={catalogTab === 'videos'}
                  className={`sp-tab-btn${catalogTab === 'videos' ? ' is-active' : ''}`}
                  onClick={() => setCatalogTab('videos')}
                >
                  {catalogTab === 'videos' && (
                    <motion.span
                      layoutId="catalogTabUnderline"
                      className="sp-tab-indicator"
                      transition={animDisabled ? { duration: 0 } : { type: 'spring', stiffness: 460, damping: 34 }}
                    />
                  )}
                  <span className="sp-tab-label">Videos</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={catalogTab === 'favorites'}
                  data-testid="spaceCatalogFavoritesTab"
                  className={`sp-tab-btn${catalogTab === 'favorites' ? ' is-active' : ''}`}
                  onClick={() => {
                    setCatalogTab('favorites');
                    setCatalogCategory('all');
                    setCatalogQuery('');
                  }}
                >
                  {catalogTab === 'favorites' && (
                    <motion.span
                      layoutId="catalogTabUnderline"
                      className="sp-tab-indicator"
                      transition={animDisabled ? { duration: 0 } : { type: 'spring', stiffness: 460, damping: 34 }}
                    />
                  )}
                  <span className="sp-tab-label">Favorites ({favoriteIds.length})</span>
                </button>
              </div>
            </div>

            {/* Single merged 40px Search / YouTube URL input + 30px chips */}
            <div className="sp-controls-band">
              <form
                className="sp-search-form"
                onSubmit={e => {
                  e.preventDefault();
                  if (detectedYouTubeId) {
                    void handleApplyCustomLink();
                  }
                }}
              >
                <span className="sp-search-icon" aria-hidden="true">
                  <Icon name="search" className="w-4 h-4" />
                </span>
                <input
                  type="text"
                  placeholder="Search or paste a YouTube link"
                  value={catalogQuery}
                  onChange={e => setCatalogQuery(e.target.value)}
                  className={`sp-search-input${detectedYouTubeId ? ' has-play' : ''}`}
                  aria-label="Search or paste a YouTube link"
                />
                {detectedYouTubeId ? (
                  <button
                    type="submit"
                    className="sp-search-play-btn"
                    title="Play this YouTube video as your room space"
                  >
                    <span>Play</span>
                    <span aria-hidden="true">▶</span>
                  </button>
                ) : (
                  catalogQuery && (
                    <button
                      type="button"
                      className="sp-search-clear"
                      onClick={() => setCatalogQuery('')}
                      aria-label="Clear search"
                    >
                      <Icon name="x" className="w-3.5 h-3.5" />
                    </button>
                  )
                )}
              </form>

              <div className="sp-chips-fade">
                <div className="sp-chips-row">
                  {SPACE_CATEGORIES.map(cat => {
                    const active = catalogCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        ref={el => {
                          chipRefs.current[cat.id] = el;
                        }}
                        type="button"
                        className={`sp-chip${active ? ' is-active' : ''}`}
                        onClick={() => setCatalogCategory(cat.id)}
                      >
                        <span>{cat.emoji}</span>
                        <span>{cat.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Space Grid = Main Content */}
            <div className="sp-grid-scroll">
              <div className="sp-grid-sticky-head">
                <span>{catalogTab === 'favorites' ? 'Favorite Spaces' : 'Featured Spaces'}</span>
                <span>{filteredSpaces.length}</span>
              </div>

              {filteredSpaces.length === 0 ? (
                <div className="text-center py-10 px-3 text-white/50 text-xs leading-[1.4] tracking-normal">
                  {detectedYouTubeId
                    ? 'Tap Play ▶ above to launch this YouTube link in your room!'
                    : 'No spaces found. Try another search or paste any YouTube link above.'}
                </div>
              ) : (
                <div className="sp-grid">
                  {filteredSpaces.map(preset => {
                    const isCurrent = currentActiveSpace.youtubeId === preset.youtubeId;
                    const isFav = favoriteIds.includes(preset.youtubeId);
                    return (
                      <div
                        key={preset.youtubeId}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectPreset(preset)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' || e.key === ' ') handleSelectPreset(preset);
                        }}
                        className={`sp-card${isCurrent ? ' is-current' : ''}`}
                      >
                        <img
                          src={getSpaceThumbnailUrl(preset.youtubeId)}
                          alt={preset.title}
                          className="sp-card-img"
                          loading="lazy"
                        />
                        <div className="sp-card-scrim" aria-hidden="true" />

                        {isCurrent && (
                          <span className="sp-eq-badge" aria-label="Now playing">
                            <span className="sp-eq-bar" />
                            <span className="sp-eq-bar" />
                            <span className="sp-eq-bar" />
                          </span>
                        )}

                        <button
                          type="button"
                          className={`sp-card-fav${isFav ? ' is-fav' : ''}`}
                          onClick={e => handleToggleFav(preset.youtubeId, e)}
                          aria-label={isFav ? 'Remove from favorites' : 'Add to favorites'}
                        >
                          <Icon
                            name="heart"
                            className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`}
                          />
                        </button>

                        <span className="sp-card-title">{preset.title}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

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
                <Icon name="arrowLeft" className="w-5 h-5" />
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
        className="space-hud-scale absolute bottom-2.5 right-2.5 sm:bottom-4 sm:right-5 pointer-events-auto z-30 flex flex-col items-end"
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

        {/* Sleek Glass Trigger Pill */}
        <button
          type="button"
          onClick={() => setToolsDrawerOpen(prev => !prev)}
          className={`px-2.5 py-1.5 rounded-full backdrop-blur-2xl border text-[11px] font-semibold shadow-2xl flex items-center gap-1.5 transition-all active:scale-95 ${
            toolsDrawerOpen
              ? 'bg-[var(--accent)]/25 text-white border-[var(--accent)]/60'
              : 'bg-[#0e101c]/75 hover:bg-[#0e101c]/90 text-white/90 border-white/15 hover:border-white/30'
          }`}
          aria-expanded={toolsDrawerOpen}
          aria-label="Toggle retractable tools hub"
          data-testid="spaceRetractableToggle"
        >
          <Icon name="tools" className="w-3 h-3" />
          <span>Tools</span>
          <Icon
            name={toolsDrawerOpen ? 'chevronDown' : 'chevronUp'}
            className="w-3 h-3 opacity-70"
          />
        </button>
      </div>
    </div>
  );
};
