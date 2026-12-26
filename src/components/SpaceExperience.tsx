import { gifInput } from '../lib/chatGif';
import { ChatMessage, GifPicker } from './ChatGif';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft, AudioLines, Building2, ChevronLeft, ChevronRight, ChevronUp,
  Calculator, ChartNoAxesColumn, CloudSun, FileText, ListChecks, ListTodo, Maximize,
  Minimize, Moon, Music, NotebookPen, Palette, Pause, RotateCcw, Settings2, SkipForward,
  Terminal, TvMinimalPlay, CloudRain, Coffee,
  Compass, Grid2X2, Headphones, Heart, LayoutGrid, MessageCircle,
  PanelsTopLeft, Play, Search, Trees, UsersRound, Volume2, VolumeX, X,
} from 'lucide-react';
import './spaces.css';
import { SpaceAtlas } from './SpaceAtlas';
import { useSpaceLibrary } from './useSpaceLibrary';
import { BookOpen, Car, Clock3, FolderPlus, GraduationCap, TrainFront, Waves, Orbit, Shuffle } from 'lucide-react';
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
  fetchYouTubeSpaceMeta,
  getSpaceThumbnailUrl,
  loadCustomSpaces,
  loadFavoriteSpaceIds,
  saveFavoriteSpaceIds,
  toggleFavoriteSpace,
  upsertCustomSpace,
  type RoomSpace,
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
  drive: Car, study: GraduationCap, library: BookOpen, train: TrainFront, beach: Waves, neon: Orbit,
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
  zenMode: boolean;
  onToggleZen: () => void;
  onDismissPopover?: () => void;
  onOpenStats?: () => void;
  onOpenPeakusCli?: () => void;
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
  soloSpace?: RoomSpace | null;
  onSelectSolo: (space: RoomSpace | null) => void;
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
  onSkipTimer,
  onOpenMusic,
  onOpenTodo,
  onOpenThemes,
  onDismissPopover,
  onOpenStats,
  onOpenPeakusCli,
  zenMode,
  onToggleZen,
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
  soloSpace,
  onSelectSolo,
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

  const inSession = inRoom || Boolean(soloSpace);

  // Drawer states
  const [spacesDrawerOpen, setSpacesDrawerOpen] = useState(false);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const [panel, setPanel] = useState<'timer' | 'tools' | null>(null);
  const [folded, setFolded] = useState(false);
  const controlsRef = useRef<HTMLDivElement>(null);

  // Spaces catalog state
  const [editing, setEditing] = useState<SpacePreset | null>(null);
  const listDialog = useRef<HTMLDialogElement>(null);
  const [pendingScene, setPendingScene] = useState<SpacePreset | null>(null);
  const [miniBarExpanded, setMiniBarExpanded] = useState(false);


  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoriteSpaceIds());
  const [customSpaces, setCustomSpaces] = useState<SpacePreset[]>(() => loadCustomSpaces());

  const library = useSpaceLibrary(customSpaces, favoriteIds, activeRoomSpace);
  const { all: allSpacesPool, results: filteredSpaces, tab: catalogTab, setTab: setCatalogTab,
    category: catalogCategory, setCategory: setCatalogCategory, query: catalogQuery, setQuery: setCatalogQuery,
    unavailable, setUnavailable } = library;

  // Room chat state
  const [roomMessages, setRoomMessages] = useState<RoomMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const chatMessagesEndRef = useRef<HTMLDivElement>(null);

  const prefersReducedMotion = useReducedMotion();
  const animDisabled = settings.appearance.animation === 'off' || Boolean(prefersReducedMotion);
  const detectedYouTubeId = useMemo(() => {
    const id = extractYouTubeId(catalogQuery);
    return id && (catalogQuery.includes('/') || !filteredSpaces.length || library.catalogIds.has(id)) ? id : null;
  }, [catalogQuery, filteredSpaces.length, library.catalogIds]);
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

  // Close room drawers if user leaves room
  useEffect(() => {
    if (!inSession || zenMode) {
      setSpacesDrawerOpen(false);
      setChatDrawerOpen(false);
      setPanel(null);
    }
  }, [inSession, zenMode]);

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

  const handleToggleFav = (youtubeId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const match = allSpacesPool.find(sp => sp.youtubeId === youtubeId);
    if (match && !favoriteIds.includes(youtubeId) && !library.catalogIds.has(youtubeId)) {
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
    const now = Date.now();
    try {
      const selected = {
        youtubeId: preset.youtubeId,
        title: preset.title,
        author: preset.author,
        category: preset.category,
        updatedAt: now,
        startedAt: now,
        anchorSeconds: 0,
      };
      if (inRoom) await onSelectSpace(selected);
      else onSelectSolo(selected);
      library.remember(preset.youtubeId);
      setUnavailable(prev => prev.filter(id => id !== preset.youtubeId));
      setSpacesDrawerOpen(false);
      setPendingScene(null);
    } catch {
      onToast('Could not apply space.', 'err');
    }
  };

  const handleApplyCustomLink = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const raw = catalogQuery.trim();
    if (!raw) return;
    const ytid = extractYouTubeId(raw);
    if (!ytid) {
      onToast('Invalid YouTube URL or Video ID.', 'err');
      return;
    }
    const existing = allSpacesPool.find(item => item.youtubeId === ytid);
    if (existing) {
      setCatalogQuery('');
      return handleSelectPreset(existing);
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
    if (soloSpace) return soloSpace;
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
  }, [soloSpace, activeRoomSpace, settings.modes.spaces?.bg]);

  useEffect(() => {
    if (!inSession || zenMode) return;
    const outside = (event: PointerEvent) => {
      if (!controlsRef.current?.contains(event.target as Node)) setPanel(null);
    };
    const shortcut = (event: KeyboardEvent) => {
      if (listDialog.current?.open || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Escape' && (panel || spacesDrawerOpen || chatDrawerOpen)) {
        event.stopPropagation();
        setPanel(null);
        setSpacesDrawerOpen(false);
        setChatDrawerOpen(false);
      }
      if (event.key !== '<' && event.key !== '>') return;
      if ((event.target as HTMLElement)?.closest('input, textarea, select, [contenteditable], [role="textbox"]')) return;
      setPanel(null);
      if (event.key === '<') onDismissPopover?.();
      setFolded(event.key === '<');
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', shortcut);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', shortcut);
    };
  }, [inSession, zenMode, panel, spacesDrawerOpen, chatDrawerOpen, onDismissPopover]);

  useEffect(() => {
    if (!inSession) return;
    const onError = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (id !== currentActiveSpace.youtubeId) return;
      setUnavailable(prev => prev.includes(id) ? prev : [...prev, id]);
      setSpacesDrawerOpen(true);
    };
    window.addEventListener('peakus:space-unavailable', onError);
    return () => window.removeEventListener('peakus:space-unavailable', onError);
  }, [inSession, currentActiveSpace.youtubeId, setUnavailable]);

  useEffect(() => {
    setPendingScene(null);
    setEditing(null);
    setChatDrawerOpen(false);
  }, [currentRoomCode]);

  const randomScene = () => {
    const choices = filteredSpaces.filter(s => !unavailable.includes(s.youtubeId)
      && (!inSession || s.youtubeId !== currentActiveSpace.youtubeId));
    const scene = choices[Math.floor(Math.random() * choices.length)];
    if (!scene) return onToast('Try another category or clear your filters.', 'err');
    if (inRoom) setPendingScene(scene);
    else void handleSelectPreset(scene);
  };

  const changeList = (name: string) => {
    if (!editing || !name.trim()) return;
    try {
      library.toggleCollection(name.trim(), editing.youtubeId);
      listDialog.current?.close();
    } catch { onToast('Could not save collection on this device.', 'err'); }
  };

  const openCatalog = () => {
    onDismissPopover?.();
    setPanel(null);
    setChatDrawerOpen(false);
    setSpacesDrawerOpen(true);
  };

  const gallery = (
    <section className="spaces-gallery" aria-label="Space library">
      {library.failed && <p role="alert">Offline catalog unavailable. Showing built-in scenes.</p>}
      {inSession && unavailable.includes(currentActiveSpace.youtubeId) &&
        <p role="alert">YouTube could not play this video. Choose another space or retry it.</p>}
      <dialog ref={listDialog} className="space-lists" onClose={() => setEditing(null)}>
        <header>Collections<button aria-label="Close collections" onClick={() => listDialog.current?.close()}><X /></button></header>
        <p>{editing?.title}</p>
        {editing && library.collections.map(name => (
          <button key={name} onClick={() => changeList(name)}>
            {library.contains(name, editing.youtubeId) ? 'Remove from ' : 'Add to '}{name}
          </button>
        ))}
        <form key={editing?.youtubeId} onSubmit={e => {
          e.preventDefault();
          changeList(String(new FormData(e.currentTarget).get('name')));
        }}>
          <input name="name" maxLength={40} required placeholder="New collection" aria-label="New collection" />
          <button>Create</button>
        </form>
      </dialog>
      {inRoom && pendingScene && (
        <div className="spaces-pending">
          <span>Share <b>{pendingScene.title}</b> with this room?</span>
          <button onClick={() => handleSelectPreset(pendingScene)}>Play for everyone</button>
          <button onClick={() => setPendingScene(null)} aria-label="Dismiss selection"><X /></button>
        </div>
      )}
      <div className="spaces-controls">
        <div className="spaces-tabs">
          <button aria-pressed={catalogTab === 'videos'} onClick={library.reset}>
            <Compass />Explore
          </button>
          <button aria-pressed={catalogTab === 'favorites'} onClick={() => { library.reset(); setCatalogTab('favorites'); }}>
            <Heart />Favorites <small>{favoriteIds.length}</small>
          </button>
          <button aria-pressed={catalogTab === 'recent'} onClick={() => { library.reset(); setCatalogTab('recent'); }}>
            <Clock3 />Recent
          </button>
          {library.collections.length > 0 && (
            <select aria-label="Collections" value={catalogTab === 'collection' ? library.collection : ''}
              onChange={e => {
                library.reset();
                if (e.target.value) {
                  library.setCollection(e.target.value);
                  setCatalogTab('collection');
                }
              }}>
              <option value="">Collections</option>
              {library.collections.map(name => <option key={name}>{name}</option>)}
            </select>
          )}
        </div>
        <form className="spaces-search" onSubmit={e => {
          e.preventDefault();
          if (detectedYouTubeId) void handleApplyCustomLink();
        }}>
          <Search />
          <input
            placeholder="Search or paste a YouTube link"
            aria-label="Search or paste a YouTube link"
            value={catalogQuery}
            onChange={e => setCatalogQuery(e.target.value)}
          />
          {catalogQuery && <button type="button" aria-label="Clear search" onClick={() => setCatalogQuery('')}><X /></button>}
          {detectedYouTubeId && <button type="submit">Play</button>}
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
      <SpaceAtlas count={filteredSpaces.length} filters={library.filters} onRandom={randomScene}
        onChange={next => {
          if (next.city && next.city !== library.filters.city) {
            setCatalogCategory('all');
            setCatalogQuery('');
            setCatalogTab('videos');
          }
          library.setFilters(next);
        }} />
      <div className="spaces-results">
        {!filteredSpaces.length ? (
          <div className="spaces-empty" role="status">
            {catalogTab === 'favorites' && !favoriteIds.length
              ? 'Tap a heart to save a space here.'
              : 'No spaces match these filters.'}
            <button onClick={library.reset}>Show all spaces</button>
          </div>
        ) : (
          <div className="spaces-grid">
            {filteredSpaces.slice(0, library.limit).map(preset => {
              const { youtubeId, title, author, category } = preset;
              const current = inSession && currentActiveSpace.youtubeId === youtubeId;
              const saved = favoriteIds.includes(youtubeId);
              return (
                <article className="spaces-tile" key={youtubeId} data-current={current}>
                  <button className="spaces-scene" title={title} onClick={() => handleSelectPreset(preset)}
                    aria-label={(inRoom ? 'Play for everyone: ' : 'Play ') + title}>
                    <span className="spaces-art" data-category={category}>
                      <span className="spaces-placeholder">{React.createElement(categoryIcons[category])}</span>
                      <img loading="lazy" alt="" src={getSpaceThumbnailUrl(youtubeId)}
                        onError={e => { e.currentTarget.hidden = true; }} />
                      <span className="spaces-action"><Play /></span>
                      {unavailable.includes(youtubeId) ? <span className="spaces-live">Retry</span> : current && <span className="spaces-live"><AudioLines />Playing</span>}
                    </span>
                    <strong>{title}</strong>
                    <span>{preset.city ? preset.city + ' · ' : ''}{author}</span>
                  </button>
                  <button className="space-collect" aria-label={'Collections for ' + title}
                    onClick={() => { setEditing(preset); listDialog.current?.showModal(); }}><FolderPlus /></button>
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
      {library.limit < filteredSpaces.length &&
        <button className="space-more" onClick={() => library.setLimit(n => n + 24)}>Show more</button>}
    </section>
  );

  if (!inSession) {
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
            <div>
              <h1>Study Spaces</h1>
              <p>Choose a video to focus solo.</p>
            </div>
            <button data-testid="spaceGateOpenRoomsBtn" onClick={() => {
              setPendingScene(null);
              onOpenRooms?.();
            }}>
              <UsersRound />Study rooms
            </button>
          </section>
          {gallery}
        </div>
      </main>
    );
  }

  const running = timerState.status === 'running';
  const roomName = activeRoom?.name?.trim() || 'Study room';
  const roomLabel = roomName + ' · ' + currentRoomCode + ' · ' + (roomMembers.length || 1) + ' studying';
  const muteLabel = spaceAudioBlockedBy ? 'Manage audio' : spaceMuted ? 'Unmute' : 'Mute';
  const tools = [
    { label: 'Tasks', glyph: ListChecks, action: onOpenTasks },
    { label: 'To-do', glyph: ListTodo, action: onOpenTodo },
    { label: 'Notes', glyph: NotebookPen, action: onOpenNotes },
    { label: 'Calculator', glyph: Calculator, action: onOpenCalculator },
    { label: 'PDF Studio', glyph: FileText, action: onOpenPdfStudio },
    { label: 'StudyTube', glyph: TvMinimalPlay, action: onOpenStudyTube },
    { label: 'Peakus CLI', glyph: Terminal, action: onOpenPeakusCli },
    { label: 'Statistics', glyph: ChartNoAxesColumn, action: onOpenStats },
    { label: 'Sounds', glyph: AudioLines, action: onOpenSounds },
    { label: 'Music', glyph: Music, action: onOpenMusic },
    { label: 'Weather', glyph: CloudSun, action: onOpenWeather },
    { label: 'Themes', glyph: Palette, action: onOpenThemes },
    { label: 'Settings', glyph: Settings2, action: onOpenSettings },
    { label: isFs ? 'Exit full screen' : 'Full screen', glyph: isFs ? Minimize : Maximize, action: onToggleFs },
    { label: 'Zen mode', glyph: Moon, action: onToggleZen },
  ];

  return (
    <div className="spaces-ui spaces-session">
      {!zenMode && (
        <div className="space-controls" ref={controlsRef}>
          <nav className="space-strip" aria-label="Study Space Navigation">
            <button className="space-fold" onClick={() => {
              setPanel(null);
              if (!folded) onDismissPopover?.();
              setFolded(!folded);
            }} aria-expanded={!folded} aria-label={folded ? 'Show controls' : 'Hide controls'}
              title={folded ? 'Show controls (>)' : 'Hide controls (<)'}>
              {folded ? <ChevronRight /> : <ChevronLeft />}
            </button>
            {!folded && <>
              <button className="space-clock" data-testid="spaceTimerCard"
                aria-expanded={panel === 'timer'} aria-label={'Timer controls, ' + spaceTimerDisplay}
                title="Timer controls" onClick={() => { onDismissPopover?.(); setPanel(panel === 'timer' ? null : 'timer'); }}>
                <span data-testid="spaceTimerReadout">{spaceTimerDisplay}</span>
                <ChevronUp />
              </button>
              <button className="space-play" data-testid="spaceTimerToggleBtn"
                disabled={isRoomSyncedFollower} onClick={onToggleTimer}
                aria-label={running ? 'Pause timer' : 'Start timer'}
                title={isRoomSyncedFollower ? 'Host controls timer' : running ? 'Pause timer' : 'Start timer'}>
                {running ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
              </button>
              <i aria-hidden="true" />
              <button onClick={openCatalog} data-testid="spaceCatalogBtn" aria-label="Spaces Catalog"
                title={'Spaces · ' + currentActiveSpace.title}><Compass /></button>
              {inRoom ? <button onClick={() => { onDismissPopover?.(); setPanel(null); setChatDrawerOpen(true); }}
                data-testid="spaceChatBtn" title="Room chat" aria-label="Room chat"><MessageCircle /></button> :
                <button onClick={randomScene} title="Surprise me" aria-label="Surprise me"><Shuffle /></button>}
              <button onClick={spaceAudioBlockedBy ? openCatalog : onToggleSpaceMuted}
                aria-label={muteLabel} title={getSpaceAudioBlockMessage(spaceAudioBlockedBy) || muteLabel}>
                {spaceMuted || spaceAudioBlockedBy || !spaceVolume ? <VolumeX /> : <Volume2 />}
              </button>
              <button onClick={() => { onDismissPopover?.(); setPanel(panel === 'tools' ? null : 'tools'); }}
                aria-expanded={panel === 'tools'} aria-label="Tools" title="Tools"
                data-testid="spaceRetractableToggle"><LayoutGrid /></button>
              <i aria-hidden="true" />
              <button onClick={() => { setPanel(null); onOpenRooms?.(); }} title={inRoom ? roomLabel : 'Join or create a room'}
                aria-label={inRoom ? 'Manage ' + roomLabel : 'Join or create a room'} data-testid="spaceRoomsBtn">
                {inRoom ? <span className="space-avatar">{Array.from(roomName)[0].toUpperCase()}</span> : <UsersRound />}
              </button>
            </>}
          </nav>
          {panel === 'timer' && (
            <section className="space-menu space-time-menu" aria-label="Timer controls">
              <header>
                <button title={inRoom ? "Manage room timer" : "Timer settings"} onClick={() => { setPanel(null); if (inRoom) onOpenRooms?.(); else onOpenSettings(); }}>
                  {activeRoom?.timerMode === 'synced' ? (isHost ? 'Synced · Host' : 'Host controls timer') : 'Personal timer'}
                </button>
                <button aria-label="Close timer controls" onClick={() => setPanel(null)}><X /></button>
              </header>
              {!isInfinite && (
                <div className="space-phases">
                  {phaseOptions.map(opt => (
                    <button key={opt.key} disabled={isRoomSyncedFollower} onClick={() => onSetPhase(opt.key)}
                      aria-pressed={timerState.phase === opt.key}>{opt.label}</button>
                  ))}
                </div>
              )}
              <footer>
                <button disabled={isRoomSyncedFollower} onClick={onResetTimer}><RotateCcw />Reset</button>
                {isInfinite ? showFinishInfiniteBtn && (
                  <button disabled={isRoomSyncedFollower} onClick={onFinishInfiniteTimer}
                    data-testid="spaceFinishInfiniteBtn">Finish</button>
                ) : (
                  <button disabled={isRoomSyncedFollower} onClick={onSkipTimer}><SkipForward />Skip</button>
                )}
                <button title="Settings" aria-label="Settings" onClick={() => { setPanel(null); onOpenSettings(); }}>
                  <Settings2 />
                </button>
              </footer>
            </section>
          )}
          {panel === 'tools' && (
            <section className="space-menu" data-testid="spaceRetractableHub" aria-label="Tools">
              <header>Tools<button aria-label="Close tools" onClick={() => setPanel(null)}><X /></button></header>
              <div className="space-launcher">
                {tools.map(({ label, glyph: Glyph, action }) => action && (
                  <button key={label} onClick={() => { setPanel(null); action(); }}>
                    <Glyph />{label}
                  </button>
                ))}
              </div>
              <footer>
                {(['home', 'focus', 'ambient'] as const).map(mode => (
                  <button key={mode} onClick={() => { setPanel(null); onSwitchMode?.(mode); }}>{mode}</button>
                ))}
              </footer>
            </section>
          )}
        </div>
      )}

      {/* Dim Scrim behind slide-out drawers */}
      <AnimatePresence>
        {(spacesDrawerOpen || chatDrawerOpen) && (
          <motion.div
            key="space-drawer-scrim"
            className={chatDrawerOpen ? 'sp-scrim space-chat-backdrop' : 'sp-scrim'}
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
              <h2>{inRoom ? 'Choose a space for everyone' : 'Change space'}</h2>
              {!inRoom && <button onClick={() => { setSpacesDrawerOpen(false); onSelectSolo(null); }}>End solo</button>}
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
            className="sp-glass sp-drawer space-chat"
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
                          <ChatMessage text={msg.text} />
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
              <GifPicker value={chatDraft} change={setChatDraft} disabled={sendingMsg} />
              <input
                type="text"
                placeholder="Type a message..."
                {...gifInput(chatDraft, setChatDraft)}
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
    </div>
  );
};
