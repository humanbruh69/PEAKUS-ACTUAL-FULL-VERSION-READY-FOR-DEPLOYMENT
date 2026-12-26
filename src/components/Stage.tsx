import React, { useState, useEffect, useRef } from 'react';
import { AnimatePresence, motion, useMotionValue, type Variants } from 'framer-motion';
import { Icon, FlameIcon } from './Icons';
import { DockMagItem } from './DockMagnify';
import { useDopamine } from './DopamineProvider';
import type { Settings, ModeKey, TimerPhase, Task, TimerStatus } from '../types';
import { fmtClock, dayKey, hashStr } from '../lib/utils';
import { t } from '../lib/i18n';
import { selectStageQuote } from '../lib/toxicQuotes';
import { GOD_MODE_QUOTE_TAG } from '../lib/todoEngine';
import { AmbientTimer } from './AmbientTimer';
import { FlipClockDigits } from './FlipClockDigits';
import {
  formatTimeDisplay,
  isEffectiveNowMode,
  NOW_DISPLAY_TEXT,
} from '../lib/clockDisplay';
import {
  computeInfiniteElapsedMs,
  formatCountUpClock,
} from '../lib/infiniteEngine';
import type { PomodoroPreset } from '../lib/presets';
import { resolveTallyEmojis } from '../lib/tallyThemes';
import type { StudyRoom, RoomMember } from '../lib/studyRooms';
import { formatTemperature, type WeatherSummary } from '../lib/weatherEngine';
import type { BountyTierName } from '../lib/bountyConfig';
import { formatCompactBountyNumber, formatPosterBounty } from '../lib/bountyEngine';
import { PWAInstallButton } from './PWAInstallButton';
import {
  ALL_TOOL_WINDOW_IDS,
  TOOL_WINDOW_META,
  type DesktopWindowsState,
  type ToolWindowId,
} from '../lib/windowManager';
import { SpaceExperience } from './SpaceExperience';
import type { RoomSpace } from '../lib/spacesCatalog';
import {
  ZEN_PILL_AUTO_HIDE_MS,
  type SpaceAudioBlocker,
} from '../lib/spacesExperience';
import {
  ROOM_CLUSTER_IDLE_HIDE_MS,
  getLeftDockIndicators,
  readLeftDockCollapsed,
  shouldKeepRoomClusterExpanded,
  writeLeftDockCollapsed,
} from '../lib/dockState';

interface StageProps {
  settings: Settings;
  onUpdateSettings: (s: Settings, path?: string) => void;
  activeTask?: Task;
  onRenameTask?: (id: string, newTitle: string) => void;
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
  tasksOpen: boolean;
  soundsOpen: boolean;
  notesOpen: boolean;
  musicOpen: boolean;
  settingsOpen: boolean;
  streakCount: number;
  streakGoalMet?: boolean;
  todayFocusMs?: number;
  todayGoalMs?: number;
  onOpenStats?: () => void;
  zenMode: boolean;
  onToggleZen: () => void;
  presets?: PomodoroPreset[];
  onSelectPreset?: (preset: PomodoroPreset) => void;
  flowMode?: boolean;
  onToggleFlowMode?: () => void;
  onResetSegments?: () => void;
  currentRoomCode?: string | null;
  roomsOpen?: boolean;
  onOpenRooms?: () => void;
  roomUnreadCount?: number;
  activeRoom?: StudyRoom | null;
  roomMembers?: RoomMember[];
  calculatorOpen?: boolean;
  onOpenCalculator?: () => void;
  todoOpen?: boolean;
  onOpenTodo?: () => void;
  weatherOpen?: boolean;
  onOpenWeather?: () => void;
  studyTubeOpen?: boolean;
  onOpenStudyTube?: () => void;
  pdfStudioOpen?: boolean;
  onOpenPdfStudio?: () => void;
  peakusCliOpen?: boolean;
  onOpenPeakusCli?: () => void;
  weatherSummary?: WeatherSummary | null;
  desktopWindows?: DesktopWindowsState;
  focusedToolWindow?: ToolWindowId | null;
  onDockWindowClick?: (id: ToolWindowId) => void;
  roomChatOpen?: boolean;
  onOpenRoomChat?: () => void;
  onRequestQuitHardcore?: () => void;
  bounty?: number;
  bountyTier?: BountyTierName;
  bountyProgressRatio?: number;
  soloSpace?: RoomSpace | null;
  onSelectSolo: (space: RoomSpace | null) => void;
  activeRoomSpace?: RoomSpace | null;
  onSelectSpace?: (space: RoomSpace | null) => Promise<void> | void;
  spaceMuted?: boolean;
  spaceVolume?: number;
  spaceAudioBlockedBy?: SpaceAudioBlocker;
  onPauseBlockingAudio?: () => void;
  spacePlaybackSample?: { currentTime: number; duration: number };
  onSyncSpacePosition?: (seconds: number, duration?: number) => Promise<void> | void;
  onToggleSpaceMuted?: () => void;
  onChangeSpaceVolume?: (vol: number) => void;
  onToast?: (msg: string, type?: 'err' | '') => void;
  isHost?: boolean;
}

export const Stage: React.FC<StageProps> = ({
  settings,
  onUpdateSettings,
  activeTask,
  onRenameTask,
  timerState,
  onToggleTimer,
  onResetTimer,
  onFinishInfiniteTimer,
  onSkipTimer,
  onSetPhase,
  onOpenTasks,
  onOpenSounds,
  onOpenNotes,
  onOpenMusic,
  onOpenSettings,
  onOpenThemes,
  tasksOpen,
  soundsOpen,
  notesOpen,
  musicOpen,
  settingsOpen,
  streakCount,
  streakGoalMet = false,
  todayFocusMs = 0,
  todayGoalMs = 25 * 60000,
  onOpenStats,
  zenMode,
  onToggleZen,
  onResetSegments,
  currentRoomCode = null,
  roomsOpen = false,
  onOpenRooms,
  roomUnreadCount = 0,
  activeRoom = null,
  roomMembers = [],
  calculatorOpen = false,
  onOpenCalculator,
  todoOpen = false,
  onOpenTodo,
  weatherOpen = false,
  onOpenWeather,
  studyTubeOpen = false,
  onOpenStudyTube,
  pdfStudioOpen = false,
  onOpenPdfStudio,
  peakusCliOpen = false,
  onOpenPeakusCli,
  weatherSummary = null,
  desktopWindows,
  focusedToolWindow = null,
  onDockWindowClick,
  roomChatOpen = false,
  onOpenRoomChat,
  onRequestQuitHardcore,
  bounty = 100000,
  bountyTier = 'Rookie',
  bountyProgressRatio = 0,
  soloSpace,
  onSelectSolo,
  activeRoomSpace = null,
  onSelectSpace,
  spaceMuted = true,
  spaceVolume = 35,
  spaceAudioBlockedBy = null,
  onPauseBlockingAudio,
  spacePlaybackSample,
  onSyncSpacePosition,
  onToggleSpaceMuted,
  onChangeSpaceVolume,
  onToast,
  isHost = false,
}) => {
  const {
    stats: dopamineStats,
    liveCombo,
    soundJuiceEnabled,
    keystrokesEnabled,
    toggleSoundJuice,
    toggleKeystrokes,
    triggerUiClick,
    triggerModeShift,
  } = useDopamine();

  const leftDockMouseX = useMotionValue(Number.POSITIVE_INFINITY);
  const rightDockMouseX = useMotionValue(Number.POSITIVE_INFINITY);

  const [now, setNow] = useState(new Date());
  const [isEditingLabel, setIsEditingLabel] = useState(false);
  const [customLabel, setCustomLabel] = useState('');
  const [isFs, setIsFs] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [zenPillVisible, setZenPillVisible] = useState(true);
  const [leftDockCollapsed, setLeftDockCollapsed] = useState<boolean>(() => readLeftDockCollapsed());
  const [leftDockPulseKey, setLeftDockPulseKey] = useState(0);
  const [roomClusterHovered, setRoomClusterHovered] = useState(false);
  const [roomClusterPinned, setRoomClusterPinned] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  const roomClusterRef = useRef<HTMLDivElement>(null);
  const roomClusterTimerRef = useRef<number | null>(null);
  const zenHideTimerRef = useRef<number | null>(null);
  const zenPillPinnedRef = useRef(false);

  const lang = settings.language || 'en';

  // Zen mode exit pill: auto-hide after 10 seconds of inactivity, reveal on hover / touch / keypress
  useEffect(() => {
    const clearTimer = () => {
      if (zenHideTimerRef.current !== null) {
        window.clearTimeout(zenHideTimerRef.current);
        zenHideTimerRef.current = null;
      }
    };

    if (!zenMode) {
      clearTimer();
      zenPillPinnedRef.current = false;
      setZenPillVisible(true);
      return;
    }

    const scheduleHide = () => {
      clearTimer();
      if (zenPillPinnedRef.current) return;
      zenHideTimerRef.current = window.setTimeout(() => {
        if (!zenPillPinnedRef.current) {
          setZenPillVisible(false);
        }
      }, ZEN_PILL_AUTO_HIDE_MS);
    };

    const reveal = () => {
      setZenPillVisible(true);
      scheduleHide();
    };

    setZenPillVisible(true);
    scheduleHide();

    window.addEventListener('pointermove', reveal, { passive: true });
    window.addEventListener('touchstart', reveal, { passive: true });
    window.addEventListener('pointerdown', reveal, { passive: true });
    window.addEventListener('keydown', reveal);

    return () => {
      clearTimer();
      window.removeEventListener('pointermove', reveal);
      window.removeEventListener('touchstart', reveal);
      window.removeEventListener('pointerdown', reveal);
      window.removeEventListener('keydown', reveal);
    };
  }, [zenMode]);

  // Auto-hide study room stage pill when not in use (briefly peeks on join, then tucks into subtle dot)
  useEffect(() => {
    if (roomClusterTimerRef.current !== null) {
      window.clearTimeout(roomClusterTimerRef.current);
      roomClusterTimerRef.current = null;
    }
    if (!activeRoom) {
      setRoomClusterPinned(false);
      setRoomClusterHovered(false);
      return;
    }
    setRoomClusterPinned(true);
    roomClusterTimerRef.current = window.setTimeout(() => {
      setRoomClusterPinned(false);
    }, ROOM_CLUSTER_IDLE_HIDE_MS);
    return () => {
      if (roomClusterTimerRef.current !== null) {
        window.clearTimeout(roomClusterTimerRef.current);
        roomClusterTimerRef.current = null;
      }
    };
  }, [activeRoom?.code]);

  // Collapse pinned room pill on outside pointer tap
  useEffect(() => {
    if (!roomClusterPinned) return;
    const handleOutside = (e: PointerEvent) => {
      if (roomClusterRef.current && !roomClusterRef.current.contains(e.target as Node)) {
        setRoomClusterPinned(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => window.removeEventListener('pointerdown', handleOutside);
  }, [roomClusterPinned]);

  // Update clock every second
  useEffect(() => {
    const interval = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  // Sync fullscreen state
  useEffect(() => {
    const updateFs = () => {
      setIsFs(!!(document.fullscreenElement || (document as any).webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', updateFs);
    document.addEventListener('webkitfullscreenchange', updateFs);
    return () => {
      document.removeEventListener('fullscreenchange', updateFs);
      document.removeEventListener('webkitfullscreenchange', updateFs);
    };
  }, []);

  // Close mobile "more" or Tools drawer on outside tap / Escape
  useEffect(() => {
    if (!mobileMoreOpen && !toolsMenuOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMobileMoreOpen(false);
      }
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) {
        setToolsMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMoreOpen(false);
        setToolsMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [mobileMoreOpen, toolsMenuOpen]);

  const mode = settings.mode;
  const isInfiniteMode =
    settings.timer.mode === 'infinite' || timerState.mode === 'infinite';
  const pomo = settings.timer.mode === 'pomodoro' && !isInfiniteMode;
  const effectiveNowMode = isEffectiveNowMode(
    settings.clock.nowMode,
    activeRoom?.nowMode
  );
  const isRoomSyncedFollower = Boolean(
    activeRoom?.timerMode === 'synced' && !isHost
  );

  // Format time parts
  const getTimeParts = (d: Date) => {
    const c = settings.clock;
    let h = d.getHours();
    const m = d.getMinutes();
    let ampm = '';
    if (c.format === '12') {
      ampm = h < 12 ? 'AM' : 'PM';
      h = h % 12 || 12;
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      main: (c.format === '24' ? pad(h) : String(h)) + ':' + pad(m),
      secs: c.seconds ? pad(d.getSeconds()) : '',
      ampm,
    };
  };

  // Greeting in current language
  const getGreeting = (d: Date) => {
    const s = settings;
    const name = s.name.trim();
    const n = name ? `, ${name}` : '';
    const h = d.getHours();

    if (lang === 'ta') {
      const base =
        h < 5
          ? `இனிய இரவு${n}`
          : h < 12
          ? `காலை வணக்கம்${n}`
          : h < 18
          ? `மதிய வணக்கம்${n}`
          : `மாலை வணக்கம்${n}`;
      if (!s.clock.dynamicGreetings) return base;
      const opts = [
        `இன்றைய நாள் உங்கள் வசம்${n}!`,
        `${base}`,
        `இன்று புதிய சாதனைகளை படைப்போம்${n}`,
        h < 12 ? `இனிய காலைப் பொழுது${n}` : `கவனத்துடன் தொடருங்கள்${n}`,
        `தொடங்குவோமா${n}?`,
        `சிறு சிறு அடிகளே பெரு வெற்றி${n}`,
      ];
      return opts[hashStr(dayKey(d.getTime()) + ':' + Math.floor(h / 3)) % opts.length];
    }

    if (lang === 'es') {
      const base =
        h < 5
          ? `Buenas noches${n}`
          : h < 13
          ? `Buen día${n}`
          : h < 20
          ? `Buenas tardes${n}`
          : `Buenas noches${n}`;
      if (!s.clock.dynamicGreetings) return base;
      const days = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
      const day = days[d.getDay()];
      const opts = [
        `¡El ${day} está de tu lado${n}!`,
        `${base}`,
        `Hoy es un buen día para avanzar${n}`,
        h < 12 ? `Que tengas una linda mañana${n}` : `Que rinda la tarde${n}`,
        `¿Arrancamos${n}?`,
        `Paso a paso se llega lejos${n}`,
      ];
      return opts[hashStr(dayKey(d.getTime()) + ':' + Math.floor(h / 3)) % opts.length];
    }

    const base =
      h < 5
        ? `Good night${n}`
        : h < 12
        ? `Good morning${n}`
        : h < 18
        ? `Good afternoon${n}`
        : `Good evening${n}`;
    if (!s.clock.dynamicGreetings) return base;
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const day = days[d.getDay()];
    const opts = [
      `Make this ${day} count${n}!`,
      `${base}`,
      `Ready to lock in and focus${n}?`,
      h < 12 ? `Have a productive morning${n}` : `Keep the momentum going${n}`,
      `One goal at a time${n}`,
      `Small steps lead to great achievements${n}`,
    ];
    return opts[hashStr(dayKey(d.getTime()) + ':' + Math.floor(h / 3)) % opts.length];
  };

  // Date line formatted for selected language
  const getDateLine = (d: Date) => {
    const locale = lang === 'ta' ? 'ta-IN' : lang === 'es' ? 'es-AR' : 'en-US';
    const s = d.toLocaleDateString(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
    return s.charAt(0).toUpperCase() + s.slice(1);
  };

  const [visitSeed] = useState(() => Math.floor(Math.random() * 10000));

  // Quote based on selected language and Toxic Motivation toggle
  const getQuote = () => selectStageQuote(settings.quotes, lang, now, visitSeed);

  // Activity Label
  const getActivityLabel = () => {
    if (timerState.phase !== 'focus') {
      return timerState.phase === 'short' ? t('phaseShort', lang) : t('phaseLong', lang);
    }
    return activeTask ? activeTask.title : settings.timer.label || t('phaseFocus', lang);
  };

  const handleLabelCommit = () => {
    setIsEditingLabel(false);
    const val = customLabel.trim();
    if (!val) return;
    if (activeTask && onRenameTask) {
      onRenameTask(activeTask.id, val);
    } else {
      const nextSettings = {
        ...settings,
        timer: { ...settings.timer, label: val },
      };
      onUpdateSettings(nextSettings, 'timer.label');
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (isFs) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if ((document as any).webkitExitFullscreen)
          await (document as any).webkitExitFullscreen();
      } else {
        if (document.documentElement.requestFullscreen)
          await document.documentElement.requestFullscreen();
        else if ((document as any).webkitRequestFullscreen)
          await (document as any).webkitRequestFullscreen();
      }
    } catch {}
  };

  const tp = getTimeParts(now);
  const infiniteElapsedMs = isInfiniteMode
    ? computeInfiniteElapsedMs(timerState, now.getTime())
    : 0;
  const rawTimerStr = isInfiniteMode
    ? formatCountUpClock(infiniteElapsedMs)
    : fmtClock(timerState.remainingMs);
  const timeRemainingStr = formatTimeDisplay(rawTimerStr, effectiveNowMode);
  const homeClockMainStr = effectiveNowMode ? NOW_DISPLAY_TEXT : tp.main;
  const progressRatio = isInfiniteMode
    ? timerState.status !== 'idle' || infiniteElapsedMs > 0
      ? 1
      : 0
    : timerState.durationMs > 0
    ? Math.max(0, Math.min(1, 1 - timerState.remainingMs / timerState.durationMs))
    : 0;

  // Render flip or standard digits
  const renderDigits = (timeStr: string, flip = false) => {
    if (flip) {
      return <FlipClockDigits value={timeStr} animate={!animDisabled} />;
    }
    return (
      <>
        {Array.from(timeStr).map((ch, idx) => {
          if (ch === ':') {
            return (
              <span key={`col-${idx}`} className="c">
                :
              </span>
            );
          }
          return (
            <span key={`d-${idx}`} className="d">
              <span>{ch}</span>
            </span>
          );
        })}
      </>
    );
  };

  const primaryCtaLabel =
    timerState.status === 'running'
      ? t('pause', lang)
      : timerState.status === 'paused'
      ? t('resume', lang)
      : t('start', lang);

  const hardcoreMode = !!settings.timer.hardcoreMode && !isInfiniteMode;
  const pauseLocked = (hardcoreMode && timerState.status === 'running') || isRoomSyncedFollower;
  const actionLocked = isRoomSyncedFollower;
  const showSkipBtn =
    !isInfiniteMode &&
    (timerState.status === 'running' ||
      timerState.status === 'paused' ||
      timerState.phase !== 'focus');
  const showFinishInfiniteBtn =
    isInfiniteMode && (timerState.status !== 'idle' || infiniteElapsedMs > 0);

  const todayMins = Math.round(todayFocusMs / 60000);
  const goalMins = Math.max(1, Math.round(todayGoalMs / 60000));
  const showClockStreakIndicator =
    streakGoalMet && settings.timer.showStreak && !zenMode;
  const animDisabled = settings.appearance.animation === 'off';

  const leftDockAnyToolOpen = desktopWindows
    ? ALL_TOOL_WINDOW_IDS.some(
        id =>
          desktopWindows.windows[id]?.isOpen &&
          (id !== 'roomChat' || !!currentRoomCode)
      )
    : Boolean(notesOpen || calculatorOpen || todoOpen || weatherOpen || studyTubeOpen || pdfStudioOpen || peakusCliOpen);

  const leftDockIndicators = getLeftDockIndicators({
    anySoundPlaying: (settings.sounds?.active?.length ?? 0) > 0,
    musicPlaying: Boolean(settings.music?.playing),
    hasOpenTools: leftDockAnyToolOpen,
    roomUnreadCount,
  });

  const handleToggleLeftDock = () => {
    triggerUiClick();
    leftDockMouseX.set(Number.POSITIVE_INFINITY);
    setLeftDockCollapsed(prev => {
      const next = !prev;
      writeLeftDockCollapsed(next);
      if (next) {
        setToolsMenuOpen(false);
        setMobileMoreOpen(false);
      }
      return next;
    });
    setLeftDockPulseKey(k => k + 1);
  };

  const leftDockTrayVariants: Variants = {
    hidden: animDisabled
      ? { opacity: 0 }
      : { opacity: 0, x: -20, scale: 0.88 },
    visible: animDisabled
      ? { opacity: 1, transition: { duration: 0 } }
      : {
          opacity: 1,
          x: 0,
          scale: 1,
          transition: {
            type: 'spring',
            stiffness: 430,
            damping: 27,
            staggerChildren: 0.032,
            delayChildren: 0.02,
          },
        },
    exit: animDisabled
      ? { opacity: 0, transition: { duration: 0 } }
      : {
          opacity: 0,
          x: -24,
          scale: 0.84,
          transition: {
            duration: 0.19,
            ease: [0.32, 0.72, 0, 1],
            staggerChildren: 0.016,
            staggerDirection: -1,
          },
        },
  };

  const leftDockItemVariants: Variants = {
    hidden: animDisabled ? { opacity: 0 } : { opacity: 0, x: -16, scale: 0.72 },
    visible: animDisabled
      ? { opacity: 1, transition: { duration: 0 } }
      : {
          opacity: 1,
          x: 0,
          scale: 1,
          transition: { type: 'spring', stiffness: 490, damping: 24 },
        },
    exit: animDisabled
      ? { opacity: 0, transition: { duration: 0 } }
      : {
          opacity: 0,
          x: -14,
          scale: 0.72,
          transition: { duration: 0.13 },
        },
  };

  const renderClockStreakIndicator = () => {
    if (!showClockStreakIndicator) return null;
    const goalMetLabel =
      lang === 'es'
        ? 'Meta lograda'
        : lang === 'ta'
        ? 'இலக்கு நிறைவு'
        : 'Goal met';
    const dayWord =
      streakCount === 1 ? t('streakDaySingle', lang) : t('streakDays', lang);
    const fullAria = `${t('streak', lang)}: ${streakCount} ${dayWord} — ${goalMetLabel} (${todayMins}m / ${goalMins}m)`;
    return (
      <button
        type="button"
        id="clockStreakBadge"
        className={`clock-streak-badge has-tip ${animDisabled ? 'no-anim' : ''}`}
        onClick={onOpenStats || onOpenSettings}
        aria-label={fullAria}
      >
        <span className="csb-halo" aria-hidden="true" />
        <span className="csb-flame" aria-hidden="true">
          <FlameIcon />
        </span>
        <span className="csb-meta">
          <span className="csb-count">{streakCount}</span>
          <span className="csb-tag">{goalMetLabel}</span>
        </span>
        <span className="tip">
          {goalMetLabel} ({todayMins}m / {goalMins}m)
        </span>
      </button>
    );
  };

  return (
    <main className="stage" id="stage">
      {/* Top Left Brand Wordmark — typographic PEAKUS.COM only */}
      {settings.appearance.showLogo && mode !== 'spaces' && !zenMode && (
        <div className="logo fadeable" id="logo" aria-hidden="true">
          <span className="logo-wordmark">
            PEAKUS<span className="logo-tld">.COM</span>
          </span>
        </div>
      )}

      {/* Top-Left Live Room Pill — auto-tucks into a subtle quiet dot when idle, expands on hover/tap */}
      {!zenMode && mode !== 'spaces' && activeRoom && (() => {
        const focusingCount =
          roomMembers.filter(m => m.status === 'focusing').length || roomMembers.length;
        const expanded = shouldKeepRoomClusterExpanded({
          hasActiveRoom: Boolean(activeRoom),
          isHoveredOrFocused: roomClusterHovered,
          roomChatOpen,
          unreadCount: roomUnreadCount,
          pinnedOpen: roomClusterPinned,
        });
        const scheduleHideCluster = () => {
          if (roomClusterTimerRef.current !== null) {
            window.clearTimeout(roomClusterTimerRef.current);
          }
          roomClusterTimerRef.current = window.setTimeout(() => {
            setRoomClusterPinned(false);
          }, ROOM_CLUSTER_IDLE_HIDE_MS);
        };
        const showLogoOffset = settings.appearance.showLogo;

        return (
          <div
            ref={roomClusterRef}
            className={`stage-room-cluster fadeable ${expanded ? 'is-expanded' : 'is-idle'} ${
              showLogoOffset ? '' : 'no-logo'
            }`.trim()}
            onMouseEnter={() => {
              if (roomClusterTimerRef.current !== null) {
                window.clearTimeout(roomClusterTimerRef.current);
                roomClusterTimerRef.current = null;
              }
              setRoomClusterHovered(true);
            }}
            onMouseLeave={() => {
              setRoomClusterHovered(false);
              scheduleHideCluster();
            }}
          >
            <AnimatePresence mode="wait" initial={false}>
              {!expanded ? (
                <motion.button
                  key="roomCompact"
                  type="button"
                  className="stage-room-compact-pill"
                  data-testid="stageRoomCompactBtn"
                  initial={animDisabled ? false : { opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={animDisabled ? undefined : { opacity: 0, scale: 0.85 }}
                  transition={animDisabled ? { duration: 0 } : { duration: 0.16 }}
                  onClick={() => {
                    triggerUiClick();
                    setRoomClusterPinned(true);
                    scheduleHideCluster();
                  }}
                  aria-label={`Show active study room controls (${activeRoom.name})`}
                  title={`${activeRoom.name} · ${focusingCount} focusing (tap or hover)`}
                >
                  <span className="stage-room-dot" aria-hidden="true" />
                  <span className="stage-room-compact-count">{focusingCount}</span>
                </motion.button>
              ) : (
                <motion.div
                  key="roomExpanded"
                  className="stage-room-expanded-row"
                  initial={animDisabled ? false : { opacity: 0, x: -10, scale: 0.94 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={animDisabled ? undefined : { opacity: 0, x: -10, scale: 0.94 }}
                  transition={
                    animDisabled
                      ? { duration: 0 }
                      : { type: 'spring', stiffness: 440, damping: 28 }
                  }
                >
                  <motion.button
                    type="button"
                    className="stage-room-pill"
                    data-testid="stageRoomPill"
                    whileHover={animDisabled ? undefined : { scale: 1.03, y: -1 }}
                    whileTap={animDisabled ? undefined : { scale: 0.95 }}
                    onClick={() => {
                      triggerUiClick();
                      onOpenRooms?.();
                    }}
                    aria-label={`Active study room: ${activeRoom.name}`}
                  >
                    <span className="stage-room-dot" aria-hidden="true" />
                    <span className="stage-room-name">{activeRoom.name}</span>
                    <span className="stage-room-meta">{focusingCount} focusing</span>
                    {roomUnreadCount > 0 && (
                      <span className="stage-room-unread">
                        {roomUnreadCount > 99 ? '99+' : roomUnreadCount}
                      </span>
                    )}
                  </motion.button>

                  {onOpenRoomChat && (
                    <motion.button
                      type="button"
                      className={`stage-room-chat-btn ${roomChatOpen ? 'is-open' : ''}`}
                      data-testid="stageRoomChatBtn"
                      whileHover={animDisabled ? undefined : { scale: 1.05, y: -1 }}
                      whileTap={animDisabled ? undefined : { scale: 0.93 }}
                      onClick={() => {
                        triggerUiClick();
                        onOpenRoomChat();
                      }}
                      aria-label="Open small Room Chat window"
                      aria-pressed={roomChatOpen}
                      title="Open small Room Chat window"
                    >
                      <Icon name="messageSquare" />
                      <span>Chat</span>
                    </motion.button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })()}

      {/* Top Right Quote */}
      {settings.quotes.show && mode !== 'ambient' && mode !== 'spaces' && !zenMode && (
        <p
          className={`quote fadeable max-md:text-[11px] max-md:max-w-[160px] max-md:truncate ${settings.quotes.toxicMotivation ? 'toxic' : ''}`.trim()}
          id="quote"
        >
          “{getQuote()}”
          {settings.quotes.godMode && (
            <span className="quote-god-sub hidden md:inline" data-testid="quoteGodSub">
              {GOD_MODE_QUOTE_TAG}
            </span>
          )}
        </p>
      )}

      {/* Ambient Movable / Corner Timer & Distraction-free Study Space */}
      <AnimatePresence>
        {mode === 'ambient' && (
          <AmbientTimer
            key="ambient-timer"
            timerState={timerState}
            onToggleTimer={onToggleTimer}
            onResetTimer={onResetTimer}
            onFinishInfiniteTimer={onFinishInfiniteTimer}
            onSkipTimer={onSkipTimer}
            onRequestQuitHardcore={onRequestQuitHardcore}
            lang={lang}
            settings={settings}
            zenMode={zenMode}
            nowMode={effectiveNowMode}
            isRoomSyncedFollower={isRoomSyncedFollower}
          />
        )}
        {mode === 'spaces' && (
          <SpaceExperience
            key="space-experience"
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            timerState={timerState}
            onToggleTimer={onToggleTimer}
            onResetTimer={onResetTimer}
            onFinishInfiniteTimer={onFinishInfiniteTimer}
            onSkipTimer={onSkipTimer}
            onSetPhase={onSetPhase}
            zenMode={zenMode}
            onToggleZen={onToggleZen}
            onOpenStats={onOpenStats}
            onOpenPeakusCli={onOpenPeakusCli}
            onDismissPopover={tasksOpen ? onOpenTasks : soundsOpen ? onOpenSounds : musicOpen ? onOpenMusic : undefined}
            onOpenTasks={onOpenTasks}
            onOpenSounds={onOpenSounds}
            onOpenNotes={onOpenNotes}
            onOpenMusic={onOpenMusic}
            onOpenSettings={onOpenSettings}
            onOpenThemes={onOpenThemes}
            onOpenCalculator={onOpenCalculator}
            onOpenTodo={onOpenTodo}
            onOpenWeather={onOpenWeather}
            onOpenStudyTube={onOpenStudyTube}
            onOpenPdfStudio={onOpenPdfStudio}
            onOpenRooms={onOpenRooms}
            currentRoomCode={currentRoomCode}
            activeRoom={activeRoom}
            roomMembers={roomMembers}
            soloSpace={soloSpace}
            onSelectSolo={onSelectSolo}
            activeRoomSpace={activeRoomSpace}
            onSelectSpace={onSelectSpace || (() => {})}
            spaceMuted={spaceMuted}
            spaceVolume={spaceVolume}
            spaceAudioBlockedBy={spaceAudioBlockedBy}
            onPauseBlockingAudio={onPauseBlockingAudio}
            spacePlaybackSample={spacePlaybackSample}
            onSyncSpacePosition={onSyncSpacePosition}
            onToggleSpaceMuted={onToggleSpaceMuted || (() => {})}
            onChangeSpaceVolume={onChangeSpaceVolume || (() => {})}
            onToast={onToast || (() => {})}
            isHost={isHost}
            nowMode={effectiveNowMode}
            isFs={isFs}
            onToggleFs={toggleFullscreen}
            onSwitchMode={(newMode: ModeKey) => {
              onUpdateSettings({ ...settings, mode: newMode }, 'mode');
            }}
          />
        )}
      </AnimatePresence>

      {/* Center Section */}
      <section
        className="center"
        id="center"
        data-mode={mode}
        aria-label="Clock and timer"
      >
        <AnimatePresence mode="wait" initial={false}>
          {mode === 'home' && (
            <motion.div
              key="mode-home"
              className="mode-stage-view"
              data-testid="stageViewHome"
              initial={animDisabled ? false : { opacity: 0, y: 14, scale: 0.975 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={animDisabled ? undefined : { opacity: 0, y: -12, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 410, damping: 30, mass: 0.8 }}
            >
              {settings.clock.greetings && (
                <div id="labelWrap">
                  <h1 className="label" id="label">
                    {getGreeting(now)}
                  </h1>
                </div>
              )}
              <div id="clockWrap">
                <div
                  className={`clock style-${settings.clock.style} ${
                    settings.clock.flip ? 'flip' : ''
                  } ${effectiveNowMode ? 'is-now' : ''}`.trim()}
                  data-testid="homeClockReadout"
                  aria-label={`Time ${homeClockMainStr}`}
                >
                  {renderDigits(homeClockMainStr, settings.clock.flip)}
                  {!effectiveNowMode && tp.secs && (
                    <span className="secs">
                      {renderDigits(tp.secs, settings.clock.flip)}
                    </span>
                  )}
                  {!effectiveNowMode && tp.ampm && settings.clock.format === '12' && (
                    <span className="ampm">{tp.ampm}</span>
                  )}
                </div>
                {renderClockStreakIndicator()}
              </div>
              {settings.clock.date && (
                <div className="date-line" id="dateLine">
                  {getDateLine(now)}
                </div>
              )}
              {/* Live Weather Glance on Home Screen */}
              {weatherSummary && (
                <motion.button
                  type="button"
                  className="home-weather-chip fadeable"
                  whileHover={animDisabled ? undefined : { scale: 1.03, y: -2 }}
                  whileTap={animDisabled ? undefined : { scale: 0.95 }}
                  onClick={() => {
                    triggerUiClick();
                    onOpenWeather?.();
                  }}
                  title="Click to view full weather forecast & climate metrics (W)"
                  aria-label={`Weather in ${weatherSummary.location.name}: ${weatherSummary.conditionDesc}, ${formatTemperature(weatherSummary.temperature, weatherSummary.tempUnit)}`}
                >
                  <span className="hw-icon" aria-hidden="true">
                    <Icon name="sunCloud" />
                  </span>
                  <span className="hw-temp">
                    {formatTemperature(weatherSummary.temperature, weatherSummary.tempUnit)}
                  </span>
                  <span className="hw-sep" aria-hidden="true">·</span>
                  <span className="hw-desc">{weatherSummary.conditionDesc}</span>
                  <span className="hw-sep" aria-hidden="true">·</span>
                  <span className="hw-city">{weatherSummary.location.name}</span>
                </motion.button>
              )}
            </motion.div>
          )}

          {mode === 'focus' && (
            <motion.div
              key="mode-focus"
              className="mode-stage-view"
              data-testid="stageViewFocus"
              initial={animDisabled ? false : { opacity: 0, y: 14, scale: 0.975 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={animDisabled ? undefined : { opacity: 0, y: -12, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 410, damping: 30, mass: 0.8 }}
            >
              {/* Activity Label */}
              {!zenMode && (
                <div id="labelWrap">
                  <AnimatePresence mode="wait" initial={false}>
                    {isEditingLabel ? (
                      <motion.input
                        key="label-edit"
                        className="label-input"
                        autoFocus
                        value={customLabel}
                        onChange={e => setCustomLabel(e.target.value)}
                        onBlur={handleLabelCommit}
                        onKeyDown={e => {
                          if (e.key === 'Enter') handleLabelCommit();
                          if (e.key === 'Escape') setIsEditingLabel(false);
                        }}
                        initial={animDisabled ? false : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={animDisabled ? undefined : { opacity: 0, y: -4 }}
                        transition={{ duration: animDisabled ? 0 : 0.3, ease: [0.16, 1, 0.3, 1] }}
                      />
                    ) : timerState.phase === 'focus' ? (
                      <motion.button
                        key={`label-${timerState.phase}`}
                        type="button"
                        className="label timer-phase-label"
                        whileTap={animDisabled ? undefined : { scale: 0.96 }}
                        title="Click to edit activity title"
                        initial={animDisabled ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={animDisabled ? undefined : { opacity: 0, y: -6 }}
                        transition={{ duration: animDisabled ? 0 : 0.3, ease: [0.16, 1, 0.3, 1] }}
                        onClick={() => {
                          triggerUiClick();
                          setCustomLabel(getActivityLabel());
                          setIsEditingLabel(true);
                        }}
                      >
                        {getActivityLabel()}
                      </motion.button>
                    ) : (
                      <motion.h1
                        key={`label-${timerState.phase}`}
                        className="label timer-phase-label"
                        initial={animDisabled ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={animDisabled ? undefined : { opacity: 0, y: -6 }}
                        transition={{ duration: animDisabled ? 0 : 0.3, ease: [0.16, 1, 0.3, 1] }}
                      >
                        {getActivityLabel()}
                      </motion.h1>
                    )}
                  </AnimatePresence>
                </div>
              )}

              {/* Phase Switch (Pomodoro) with smooth 300ms var(--ease) indicator */}
              {pomo && !zenMode && (
                <div
                  className={`phase-switch fadeable ${timerState.status === 'running' ? 'is-running' : ''}`}
                  id="phaseSwitch"
                  role="group"
                  aria-label="Timer phase"
                >
                  {(
                    [
                      { key: 'focus', label: t('phaseFocus', lang) },
                      { key: 'short', label: t('phaseShort', lang) },
                      { key: 'long', label: t('phaseLong', lang) },
                    ] as const
                  ).map(opt => {
                    const active = timerState.phase === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        className={active ? 'is-active' : ''}
                        aria-pressed={active}
                        onClick={() => {
                          triggerUiClick();
                          onSetPhase(opt.key);
                        }}
                      >
                        {active && !animDisabled && (
                          <motion.span
                            layoutId="timerPhaseActivePill"
                            className="phase-active-pill"
                            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                            aria-hidden="true"
                          />
                        )}
                        <span className="switch-btn-content">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

            {/* Session Tallies (Clean unboxed emojis / dots / numbers) */}
            {pomo && settings.timer.tallies !== 'none' && !zenMode && (() => {
              const totalCycles = Math.max(1, settings.timer.cycles || 4);
              const completedInCycle = Math.min(totalCycles, Math.max(0, timerState.cycle));
              const isEmoji = settings.timer.tallies === 'emoji';
              const emojis = isEmoji
                ? resolveTallyEmojis(settings.timer.tallyTheme, settings.timer.customTallyEmojis, totalCycles)
                : [];

              return (
                <button
                  type="button"
                  className={`tallies fadeable ${isEmoji ? 'tallies-emoji' : ''}`}
                  id="tallies"
                  onClick={onResetSegments || onResetTimer}
                  title={
                    lang === 'es'
                      ? `Segmentos: ${completedInCycle}/${totalCycles}. Clic para reiniciar.`
                      : lang === 'ta'
                      ? `சுற்றுகள்: ${completedInCycle}/${totalCycles}. மீட்டமைக்க கிளிக் செய்யவும்.`
                      : `Segments: ${completedInCycle}/${totalCycles}. Click to reset.`
                  }
                >
                  {isEmoji ? (
                    <span className="tally-emoji-row">
                      {emojis.map((emoji, i) => {
                        const isDone = i < completedInCycle;
                        const isCurrent = i === completedInCycle && timerState.status === 'running';
                        return (
                          <span
                            key={i}
                            className={`tally-emoji-item ${isDone ? 'done' : isCurrent ? 'current' : 'pending'}`}
                          >
                            <span className="tally-emoji-glyph">{emoji}</span>
                          </span>
                        );
                      })}
                    </span>
                  ) : settings.timer.tallies === 'dots' ? (
                    Array.from({ length: totalCycles }, (_, i) => (
                      <i
                        key={i}
                        className={i < completedInCycle ? 'on' : ''}
                      />
                    ))
                  ) : (
                    <span className="tally-numbers">
                      {completedInCycle}/{totalCycles}
                    </span>
                  )}
                </button>
              );
            })()}

            {/* Visual Timer Display — Hero clock with soft radial glow & smooth phase transitions */}
            <div
              id="clockWrap"
              data-testid="focusTimerReadoutWrap"
              className="timer-hero-glow-wrap"
              data-phase={timerState.phase}
              data-status={timerState.status}
            >
              <div className="timer-radial-glow" aria-hidden="true" />

              <div className="timer-hero-inner">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={`timer-phase-${timerState.phase}-${settings.timer.style}`}
                    className="timer-phase-content"
                    initial={animDisabled ? false : { opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={animDisabled ? undefined : { opacity: 0, scale: 0.97 }}
                    transition={{ duration: animDisabled ? 0 : 0.3, ease: [0.16, 1, 0.3, 1] }}
                  >
                    {settings.timer.style === 'default' && (
                      <div
                        className={`clock style-${settings.clock.style} ${effectiveNowMode ? 'is-now' : ''}`.trim()}
                        data-testid="focusTimerReadout"
                        aria-label={isInfiniteMode ? `Elapsed: ${timeRemainingStr}` : `Time remaining: ${timeRemainingStr}`}
                      >
                        {renderDigits(timeRemainingStr, false)}
                      </div>
                    )}

                    {settings.timer.style === 'flip' && (
                      <div
                        className={`clock style-${settings.clock.style} flip ${effectiveNowMode ? 'is-now' : ''}`.trim()}
                        data-testid="focusTimerReadout"
                        aria-label={isInfiniteMode ? `Elapsed: ${timeRemainingStr}` : `Time remaining: ${timeRemainingStr}`}
                      >
                        {renderDigits(timeRemainingStr, true)}
                      </div>
                    )}

                    {settings.timer.style === 'bar' && (
                      <div className="timer-visual">
                        <div
                          className={`clock style-${settings.clock.style} ${effectiveNowMode ? 'is-now' : ''}`.trim()}
                          data-testid="focusTimerReadout"
                        >
                          {timeRemainingStr}
                        </div>
                        <div className="tv-bar">
                          <i style={{ width: `${progressRatio * 100}%` }} />
                        </div>
                      </div>
                    )}

                    {settings.timer.style === 'gauge' && (
                      <div className="timer-visual">
                        <svg className="tv-ring" viewBox="0 0 100 100">
                          <circle className="trk" cx="50" cy="50" r="42" fill="none" strokeWidth="8" />
                          <circle
                            className="val"
                            cx="50"
                            cy="50"
                            r="42"
                            fill="none"
                            strokeWidth="8"
                            strokeDasharray={264}
                            strokeDashoffset={264 * (1 - progressRatio)}
                            transform="rotate(-90 50 50)"
                          />
                        </svg>
                        <div
                          className={`clock style-${settings.clock.style} small ${effectiveNowMode ? 'is-now' : ''}`.trim()}
                          data-testid="focusTimerReadout"
                        >
                          {timeRemainingStr}
                        </div>
                      </div>
                    )}

                    {settings.timer.style === 'dots' && (
                      <div className="timer-visual">
                        <div className="tv-dots">
                          {Array.from({ length: 24 }, (_, i) => {
                            const on = i < Math.round(progressRatio * 24);
                            return <i key={i} className={on ? '' : 'off'} />;
                          })}
                        </div>
                        <div
                          className={`clock style-${settings.clock.style} small ${effectiveNowMode ? 'is-now' : ''}`.trim()}
                          data-testid="focusTimerReadout"
                        >
                          {timeRemainingStr}
                        </div>
                      </div>
                    )}

                    {settings.timer.style === 'pie' && (
                      <div className="timer-visual">
                        <svg className="tv-pie" viewBox="0 0 100 100">
                          <circle cx="50" cy="50" r="46" fill="rgba(255,255,255,.2)" />
                          <circle
                            cx="50"
                            cy="50"
                            r="23"
                            fill="none"
                            stroke="var(--accent)"
                            strokeWidth="46"
                            strokeDasharray={145}
                            strokeDashoffset={145 * (1 - progressRatio)}
                            transform="rotate(-90 50 50)"
                          />
                        </svg>
                        <div
                          className={`clock style-${settings.clock.style} small ${effectiveNowMode ? 'is-now' : ''}`.trim()}
                          data-testid="focusTimerReadout"
                        >
                          {timeRemainingStr}
                        </div>
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            {/* Optional Progress Bar */}
            {settings.timer.progressBar && (
              <div className="timer-progress" aria-hidden="true">
                <i style={{ width: `${progressRatio * 100}%` }} />
              </div>
            )}

            {hardcoreMode && !zenMode && (
              <div className="hardcore-bar">
                <div className="hardcore-pill" data-testid="stageHardcoreBadge">
                  <span className="hardcore-dot" aria-hidden="true" />
                  <span>
                    {t('hardcoreMode', lang)} · {Math.min(4, Math.max(0, timerState.cycle))}/4
                  </span>
                </div>
                {onRequestQuitHardcore && (
                  <button
                    type="button"
                    id="btnHardcoreQuit"
                    className="hardcore-quit-btn"
                    onClick={onRequestQuitHardcore}
                    aria-label={`${t('quitHardcore', lang)} ${t('hardcoreMode', lang)}`}
                  >
                    {t('quitHardcore', lang)}
                  </button>
                )}
              </div>
            )}

            {isRoomSyncedFollower && !zenMode && (
              <div className="hardcore-bar">
                <div className="hardcore-pill" data-testid="stageRoomSyncedLockBadge">
                  <Icon name="lock" className="w-3 h-3" />
                  <span>
                    Host controls {isInfiniteMode ? 'Infinite' : 'synced'} room timer
                  </span>
                </div>
              </div>
            )}

            {/* Minimal Controls Row matching fwocus: [ Start / Pause ] + [ Finish (Infinite) ] + [ Reset ] (+ [ Skip ] when active) */}
            <div className="controls fadeable" id="controls">
              <motion.button
                type="button"
                className={`ctl-pill ${timerState.status === 'running' ? 'running' : ''} ${pauseLocked ? 'locked' : ''}`}
                id="btnToggle"
                aria-label={primaryCtaLabel}
                aria-disabled={pauseLocked}
                whileHover={animDisabled || pauseLocked ? undefined : { scale: 1.04, y: -1 }}
                whileTap={animDisabled || pauseLocked ? undefined : { scale: 0.93 }}
                transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                title={
                  isRoomSyncedFollower
                    ? 'Host controls the synced room timer'
                    : pauseLocked
                    ? `${t('hardcoreMode', lang)}: Pausing disabled`
                    : `${primaryCtaLabel} (Space)`
                }
                onClick={() => {
                  triggerUiClick();
                  onToggleTimer();
                }}
              >
                <span>{primaryCtaLabel}</span>
              </motion.button>

              {showFinishInfiniteBtn && onFinishInfiniteTimer && (
                <motion.button
                  type="button"
                  className={`ctl-pill finish ${actionLocked ? 'locked' : ''}`}
                  id="btnFinishInfinite"
                  data-testid="btnFinishInfinite"
                  aria-label={t('finishSession', lang)}
                  aria-disabled={actionLocked}
                  whileHover={animDisabled || actionLocked ? undefined : { scale: 1.04, y: -1 }}
                  whileTap={animDisabled || actionLocked ? undefined : { scale: 0.93 }}
                  transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                  title={
                    isRoomSyncedFollower
                      ? 'Only the room host can finish the synced session'
                      : 'Finish & log infinite focus session'
                  }
                  onClick={() => {
                    triggerUiClick();
                    onFinishInfiniteTimer();
                  }}
                >
                  <span>{t('finishSession', lang)}</span>
                </motion.button>
              )}

              <motion.button
                type="button"
                className={`ctl-icon ${actionLocked ? 'locked' : ''}`}
                id="btnReset"
                aria-label={t('reset', lang)}
                aria-disabled={actionLocked}
                whileHover={animDisabled || actionLocked ? undefined : { scale: 1.07, rotate: -15 }}
                whileTap={animDisabled || actionLocked ? undefined : { scale: 0.9, rotate: -45 }}
                transition={{ type: 'spring', stiffness: 460, damping: 26 }}
                title={isRoomSyncedFollower ? 'Host controls the synced room timer' : `${t('reset', lang)} (R)`}
                onClick={() => {
                  triggerUiClick();
                  onResetTimer();
                }}
              >
                <Icon name="reset" />
              </motion.button>

              {showSkipBtn && (
                <motion.button
                  type="button"
                  className={`ctl-icon ${hardcoreMode || actionLocked ? 'locked' : ''}`}
                  id="btnSkip"
                  aria-label={t('skip', lang)}
                  aria-disabled={hardcoreMode || actionLocked}
                  whileHover={animDisabled || hardcoreMode || actionLocked ? undefined : { scale: 1.07 }}
                  whileTap={animDisabled || hardcoreMode || actionLocked ? undefined : { scale: 0.9 }}
                  transition={{ type: 'spring', stiffness: 460, damping: 26 }}
                  title={
                    isRoomSyncedFollower
                      ? 'Host controls the synced room timer'
                      : hardcoreMode
                      ? `${t('hardcoreMode', lang)}: Skipping disabled`
                      : timerState.phase === 'focus'
                      ? pomo
                        ? t('skipToBreak', lang)
                        : t('finish', lang)
                      : t('skipToFocus', lang)
                  }
                  onClick={() => {
                    triggerUiClick();
                    onSkipTimer();
                  }}
                >
                  <Icon name="skip" />
                </motion.button>
              )}
            </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* Corner Left Navigation — retractable bottom-left frosted glass dock with spring animations */}
      {!zenMode && mode !== 'spaces' && (
        <nav
          className={`corner left fadeable ${leftDockCollapsed ? 'is-collapsed' : 'is-expanded'}`}
          aria-label="Tools"
          onPointerMove={e => {
            if (!leftDockCollapsed && e.pointerType === 'mouse' && !animDisabled) {
              leftDockMouseX.set(e.clientX);
            }
          }}
          onPointerLeave={() => leftDockMouseX.set(Number.POSITIVE_INFINITY)}
        >
          <motion.button
            type="button"
            id="btnLeftDockToggle"
            data-testid="leftDockToggleBtn"
            className={`ib has-tip left-dock-toggle ${leftDockCollapsed ? 'is-collapsed' : 'is-expanded'} ${
              leftDockCollapsed && leftDockIndicators.hasAny ? 'has-activity' : ''
            }`}
            aria-expanded={!leftDockCollapsed}
            aria-controls="leftDockTray"
            aria-label={leftDockCollapsed ? 'Expand tools bar' : 'Retract tools bar'}
            whileHover={animDisabled ? undefined : { scale: 1.07, y: -1 }}
            whileTap={animDisabled ? undefined : { scale: 0.9 }}
            transition={animDisabled ? { duration: 0 } : { type: 'spring', stiffness: 480, damping: 26 }}
            onClick={handleToggleLeftDock}
          >
            {!animDisabled && leftDockPulseKey > 0 && (
              <motion.span
                key={leftDockPulseKey}
                className="left-dock-toggle-pulse"
                initial={{ opacity: 0.7, scale: 0.7 }}
                animate={{ opacity: 0, scale: 1.65 }}
                transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                aria-hidden="true"
              />
            )}
            <motion.span
              className="left-dock-chevron"
              aria-hidden="true"
              initial={false}
              animate={{ rotate: leftDockCollapsed ? 0 : 180 }}
              transition={animDisabled ? { duration: 0 } : { type: 'spring', stiffness: 440, damping: 24 }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.35"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m9 6 6 6-6 6" />
              </svg>
            </motion.span>
            {leftDockCollapsed && leftDockIndicators.hasActiveAudio && (
              <span className="left-dock-audio-dot" aria-hidden="true" />
            )}
            {leftDockCollapsed && leftDockIndicators.unreadCount > 0 && (
              <span className="rooms-unread-badge">
                {leftDockIndicators.unreadCount > 99 ? '99+' : leftDockIndicators.unreadCount}
              </span>
            )}
            {leftDockCollapsed && leftDockIndicators.hasOpenTools && leftDockIndicators.unreadCount === 0 && (
              <span className="dock-indicator-dot tools-master-dot is-active" aria-hidden="true" />
            )}
            <span className="tip">
              {leftDockCollapsed ? 'Show tools (>)' : 'Retract tools (<)'}
            </span>
          </motion.button>

          <AnimatePresence initial={false}>
            {!leftDockCollapsed && (
              <motion.div
                key="leftDockTray"
                id="leftDockTray"
                data-testid="leftDockTray"
                className="left-dock-tray"
                variants={leftDockTrayVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
              >
                <motion.div variants={leftDockItemVariants} className="left-dock-slot">
                  <DockMagItem mouseX={leftDockMouseX} disabled={animDisabled}>
            <motion.button
              type="button"
              className={`ib has-tip ${soundsOpen ? 'active' : ''}`}
              id="btnSounds"
              aria-label={t('sounds', lang)}
              aria-expanded={soundsOpen}
              whileTap={animDisabled ? undefined : { scale: 0.9 }}
              onClick={() => {
                triggerUiClick();
                setMobileMoreOpen(false);
                setToolsMenuOpen(false);
                onOpenSounds();
              }}
            >
              <Icon name="music" />
              <span className="tip">{t('sounds', lang)} (M)</span>
            </motion.button>
          </DockMagItem>
                </motion.div>

                <motion.div variants={leftDockItemVariants} className="left-dock-slot">
          <DockMagItem mouseX={leftDockMouseX} disabled={animDisabled}>
            <motion.button
              type="button"
              className={`ib has-tip ${tasksOpen ? 'active' : ''}`}
              id="btnTasks"
              aria-label={t('tasks', lang)}
              aria-expanded={tasksOpen}
              whileTap={animDisabled ? undefined : { scale: 0.9 }}
              onClick={() => {
                triggerUiClick();
                setMobileMoreOpen(false);
                setToolsMenuOpen(false);
                onOpenTasks();
              }}
            >
              <Icon name="tasks" />
              <span className="tip">{t('tasks', lang)} (T)</span>
            </motion.button>
          </DockMagItem>
                </motion.div>

                <motion.div variants={leftDockItemVariants} className="left-dock-slot desktop-tool">
          {/* Desktop/Tablet Music icon (moves into More menu on narrow portrait mobile) */}
          <DockMagItem mouseX={leftDockMouseX} disabled={animDisabled} className="desktop-tool">
            <motion.button
              type="button"
              className={`ib has-tip ${musicOpen ? 'active' : ''} ${settings.music?.playing ? 'playing' : ''}`}
              id="btnMusic"
              aria-label={t('music', lang)}
              aria-expanded={musicOpen}
              whileTap={animDisabled ? undefined : { scale: 0.9 }}
              onClick={() => {
                triggerUiClick();
                setToolsMenuOpen(false);
                onOpenMusic();
              }}
            >
              <Icon name="headphones" />
              <span className="tip">{t('music', lang)}</span>
            </motion.button>
          </DockMagItem>
                </motion.div>

                <motion.div variants={leftDockItemVariants} className="left-dock-slot">
          {/* Unified Tools icon (collapses Notes, AI Study Bot, Calculator, Todo List Beta, and Weather) */}
          <div className="tools-menu-wrap" ref={toolsRef}>
            {(() => {
              const anyToolOpen = desktopWindows
                ? ALL_TOOL_WINDOW_IDS.some(
                    id =>
                      desktopWindows.windows[id]?.isOpen &&
                      (id !== 'roomChat' || !!currentRoomCode)
                  )
                : Boolean(notesOpen || calculatorOpen || todoOpen || weatherOpen);
              const anyToolMinimized = desktopWindows
                ? ALL_TOOL_WINDOW_IDS.some(
                    id =>
                      desktopWindows.windows[id]?.isOpen &&
                      desktopWindows.windows[id]?.isMinimized &&
                      (id !== 'roomChat' || !!currentRoomCode)
                  )
                : false;

              return (
                <DockMagItem mouseX={leftDockMouseX} disabled={animDisabled}>
                  <motion.button
                    type="button"
                    className={`ib has-tip ${toolsMenuOpen || anyToolOpen ? 'active' : ''}`}
                    id="btnTools"
                    aria-label={t('tools', lang)}
                    aria-expanded={toolsMenuOpen}
                    whileTap={animDisabled ? undefined : { scale: 0.9 }}
                    onClick={() => {
                      triggerUiClick();
                      setMobileMoreOpen(false);
                      setToolsMenuOpen(prev => !prev);
                    }}
                  >
                    <Icon name="tools" />
                    {anyToolOpen && (
                      <span
                        className={`dock-indicator-dot tools-master-dot ${
                          anyToolMinimized ? 'is-minimized' : 'is-active'
                        }`}
                        data-testid="toolsDockIndicatorDot"
                        aria-hidden="true"
                      />
                    )}
                    <span className="tip">{t('tools', lang)}</span>
                  </motion.button>
                </DockMagItem>
              );
            })()}

            {toolsMenuOpen && (
              <div
                className="tools-menu"
                id="toolsMenu"
                role="menu"
                aria-label={t('tools', lang)}
              >
                <button
                  type="button"
                  role="menuitem"
                  id="toolItemNotes"
                  className={`max-md:py-2 max-md:px-2.5 ${notesOpen ? 'on' : ''}`}
                  onClick={() => {
                    setToolsMenuOpen(false);
                    onOpenNotes();
                  }}
                >
                  <span className="tools-ic">
                    <Icon name="pencil" />
                  </span>
                  <span className="tools-copy">
                    <span className="tools-title-row">
                      <span className="tools-title max-md:text-sm">{t('notes', lang)}</span>
                      {desktopWindows?.windows.notes.isOpen && (
                        <span
                          className={`tools-status-dot ${
                            desktopWindows.windows.notes.isMinimized ? 'is-minimized' : 'is-active'
                          }`}
                          title={desktopWindows.windows.notes.isMinimized ? 'Minimized' : 'Open'}
                        />
                      )}
                    </span>
                    <span className="tools-sub max-md:text-xs truncate">{t('notesDesc', lang)}</span>
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  id="toolItemCalculator"
                  className={`max-md:py-2 max-md:px-2.5 ${calculatorOpen ? 'on' : ''}`}
                  onClick={() => {
                    setToolsMenuOpen(false);
                    onOpenCalculator?.();
                  }}
                >
                  <span className="tools-ic">
                    <Icon name="calculator" />
                  </span>
                  <span className="tools-copy">
                    <span className="tools-title-row">
                      <span className="tools-title max-md:text-sm">{t('calculator', lang)}</span>
                      {desktopWindows?.windows.calculator.isOpen && (
                        <span
                          className={`tools-status-dot ${
                            desktopWindows.windows.calculator.isMinimized ? 'is-minimized' : 'is-active'
                          }`}
                          title={desktopWindows.windows.calculator.isMinimized ? 'Minimized' : 'Open'}
                        />
                      )}
                    </span>
                    <span className="tools-sub max-md:text-xs truncate">{t('calculatorDesc', lang)}</span>
                  </span>
                  <kbd className="tools-kbd hidden md:inline-flex">C</kbd>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  id="toolItemTodo"
                  className={`max-md:py-2 max-md:px-2.5 ${todoOpen ? 'on' : ''}`}
                  onClick={() => {
                    setToolsMenuOpen(false);
                    onOpenTodo?.();
                  }}
                >
                  <span className="tools-ic">
                    <Icon name="todoBell" />
                  </span>
                  <span className="tools-copy">
                    <span className="tools-title-row">
                      <span className="tools-title max-md:text-sm">{t('todoList', lang)}</span>
                      <span className="tools-beta-badge">{t('betaLabel', lang)}</span>
                      {desktopWindows?.windows.todo.isOpen && (
                        <span
                          className={`tools-status-dot ${
                            desktopWindows.windows.todo.isMinimized ? 'is-minimized' : 'is-active'
                          }`}
                          title={desktopWindows.windows.todo.isMinimized ? 'Minimized' : 'Open'}
                        />
                      )}
                    </span>
                    <span className="tools-sub max-md:text-xs truncate">{t('todoListDesc', lang)}</span>
                  </span>
                  <kbd className="tools-kbd hidden md:inline-flex">L</kbd>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  id="toolItemWeather"
                  className={`max-md:py-2 max-md:px-2.5 ${weatherOpen ? 'on' : ''}`}
                  onClick={() => {
                    setToolsMenuOpen(false);
                    onOpenWeather?.();
                  }}
                >
                  <span className="tools-ic">
                    <Icon name="sunCloud" />
                  </span>
                  <span className="tools-copy">
                    <span className="tools-title-row">
                      <span className="tools-title max-md:text-sm">{t('weather', lang)}</span>
                      {desktopWindows?.windows.weather.isOpen && (
                        <span
                          className={`tools-status-dot ${
                            desktopWindows.windows.weather.isMinimized ? 'is-minimized' : 'is-active'
                          }`}
                          title={desktopWindows.windows.weather.isMinimized ? 'Minimized' : 'Open'}
                        />
                      )}
                    </span>
                    <span className="tools-sub max-md:text-xs truncate">{t('weatherDesc', lang)}</span>
                  </span>
                  <kbd className="tools-kbd hidden md:inline-flex">W</kbd>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  id="toolItemStudyTube"
                  className={`max-md:py-2 max-md:px-2.5 ${
                    desktopWindows?.windows.studyTube?.isOpen && !desktopWindows.windows.studyTube?.isMinimized ? 'on' : ''
                  }`}
                  onClick={() => {
                    setToolsMenuOpen(false);
                    onOpenStudyTube?.();
                  }}
                >
                  <span className="tools-ic">
                    <Icon name="youtube" />
                  </span>
                  <span className="tools-copy">
                    <span className="tools-title-row">
                      <span className="tools-title max-md:text-sm">{t('studyTube', lang)}</span>
                      {desktopWindows?.windows.studyTube?.isOpen && (
                        <span
                          className={`tools-status-dot ${
                            desktopWindows.windows.studyTube?.isMinimized ? 'is-minimized' : 'is-active'
                          }`}
                          title={desktopWindows.windows.studyTube?.isMinimized ? 'Minimized' : 'Open'}
                        />
                      )}
                    </span>
                    <span className="tools-sub max-md:text-xs truncate">{t('studyTubeDesc', lang)}</span>
                  </span>
                  <kbd className="tools-kbd hidden md:inline-flex">Y</kbd>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  id="toolItemPdfStudio"
                  data-testid="toolItemPdfStudio"
                  className={`max-md:py-2 max-md:px-2.5 ${
                    desktopWindows?.windows.pdfStudio?.isOpen && !desktopWindows.windows.pdfStudio?.isMinimized ? 'on' : ''
                  }`}
                  onClick={() => {
                    setToolsMenuOpen(false);
                    onOpenPdfStudio?.();
                  }}
                >
                  <span className="tools-ic">
                    <Icon name="fileText" />
                  </span>
                  <span className="tools-copy">
                    <span className="tools-title-row">
                      <span className="tools-title max-md:text-sm">{t('pdfStudio', lang)}</span>
                      {desktopWindows?.windows.pdfStudio?.isOpen && (
                        <span
                          className={`tools-status-dot ${
                            desktopWindows.windows.pdfStudio?.isMinimized ? 'is-minimized' : 'is-active'
                          }`}
                          title={desktopWindows.windows.pdfStudio?.isMinimized ? 'Minimized' : 'Open'}
                        />
                      )}
                    </span>
                    <span className="tools-sub max-md:text-xs truncate">{t('pdfStudioDesc', lang)}</span>
                  </span>
                  <kbd className="tools-kbd hidden md:inline-flex">P</kbd>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  id="toolItemPeakusCli"
                  data-testid="toolItemPeakusCli"
                  className={`max-md:py-2 max-md:px-2.5 ${
                    desktopWindows?.windows.peakusCli?.isOpen && !desktopWindows.windows.peakusCli?.isMinimized ? 'on' : ''
                  }`}
                  onClick={() => {
                    setToolsMenuOpen(false);
                    onOpenPeakusCli?.();
                  }}
                >
                  <span className="tools-ic">
                    <Icon name="terminal" />
                  </span>
                  <span className="tools-copy">
                    <span className="tools-title-row">
                      <span className="tools-title max-md:text-sm">{t('peakusCli', lang)}</span>
                      {desktopWindows?.windows.peakusCli?.isOpen && (
                        <span
                          className={`tools-status-dot ${
                            desktopWindows.windows.peakusCli?.isMinimized ? 'is-minimized' : 'is-active'
                          }`}
                          title={desktopWindows.windows.peakusCli?.isMinimized ? 'Minimized' : 'Open'}
                        />
                      )}
                    </span>
                    <span className="tools-sub max-md:text-xs truncate">{t('peakusCliDesc', lang)}</span>
                  </span>
                  <kbd className="tools-kbd hidden md:inline-flex">K</kbd>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  id="toolItemZen"
                  className={`max-md:py-2 max-md:px-2.5 ${zenMode ? 'on' : ''}`}
                  onClick={() => {
                    setToolsMenuOpen(false);
                    onToggleZen();
                  }}
                >
                  <span className="tools-ic">
                    <Icon name="zen" />
                  </span>
                  <span className="tools-copy">
                    <span className="tools-title max-md:text-sm">{t('zenMode', lang)}</span>
                    <span className="tools-sub max-md:text-xs truncate">{t('zenModeDesc', lang)}</span>
                  </span>
                  <kbd className="tools-kbd hidden md:inline-flex">Z</kbd>
                </button>
              </div>
            )}
          </div>
                </motion.div>

                <motion.div variants={leftDockItemVariants} className="left-dock-slot desktop-tool">
          {/* Toggleable Sound FX & Juice Button (moved into ... overflow menu on < 768px) */}
          <DockMagItem mouseX={leftDockMouseX} disabled={animDisabled} className="desktop-tool">
            <button
              type="button"
              className={`ib has-tip btn-dopamine-toggle ${soundJuiceEnabled ? 'active is-on' : 'is-off'}`}
              id="btnSoundJuice"
              data-testid="btnDopamineToggle"
              aria-label="Sound FX & Juice"
              aria-pressed={soundJuiceEnabled}
              onClick={e => {
                if (e.shiftKey) {
                  toggleKeystrokes();
                } else {
                  toggleSoundJuice();
                }
              }}
            >
              <Icon name="sparkles" />
              <span
                className={`juice-status-dot ${soundJuiceEnabled ? 'on' : 'off'}`}
                aria-hidden="true"
              />
              <span className="tip">
                Sound FX &amp; Juice: {soundJuiceEnabled ? 'ON' : 'OFF'} · Shift+Click Keystrokes ({keystrokesEnabled ? 'ON' : 'OFF'})
              </span>
            </button>
          </DockMagItem>
                </motion.div>

          {/* Active & Minimized Window Dock Strip (with indicator dots & magnification) */}
          {desktopWindows &&
            ALL_TOOL_WINDOW_IDS.some(
              id =>
                desktopWindows.windows[id]?.isOpen &&
                (id !== 'roomChat' || !!currentRoomCode)
            ) && (
              <motion.div variants={leftDockItemVariants} className="window-dock-strip desktop-tool" role="group" aria-label="Open tool windows">
                {ALL_TOOL_WINDOW_IDS.map(id => {
                  if (id === 'roomChat' && !currentRoomCode) return null;
                  const win = desktopWindows.windows[id];
                  if (!win?.isOpen) return null;
                  const meta = TOOL_WINDOW_META[id];
                  const label = t(meta.titleKey, lang) || meta.fallbackTitle;
                  const isFocused = focusedToolWindow === id && !win.isMinimized;
                  return (
                    <DockMagItem key={id} mouseX={leftDockMouseX} disabled={animDisabled} maxScale={1.24}>
                      <motion.button
                        type="button"
                        whileTap={animDisabled ? undefined : { scale: 0.9 }}
                        className={`ib has-tip dock-app-btn ${isFocused ? 'active is-focused' : ''} ${
                          win.isMinimized ? 'is-minimized' : 'is-open'
                        }`}
                        data-testid={`dockWindow-${id}`}
                        aria-label={`${label}${win.isMinimized ? ' (Minimized)' : ''}`}
                        onClick={() => {
                          setToolsMenuOpen(false);
                          setMobileMoreOpen(false);
                          onDockWindowClick?.(id);
                        }}
                      >
                        <Icon name={meta.iconName} />
                        <span
                          className={`dock-indicator-dot ${
                            win.isMinimized ? 'is-minimized' : 'is-active'
                          } ${isFocused ? 'is-focused' : ''}`}
                          data-testid={`dockDot-${id}`}
                          aria-hidden="true"
                        />
                        <span className="tip">
                          {label}
                          {win.isMinimized ? ' (Minimized)' : ''}
                        </span>
                      </motion.button>
                    </DockMagItem>
                  );
                })}
              </motion.div>
            )}

          {/* Compact More menu on narrow portrait mobile */}
          <motion.div variants={leftDockItemVariants} className="mobile-more-wrap" ref={moreRef}>
            <button
              type="button"
              className={`ib ${mobileMoreOpen ? 'active' : ''}`}
              id="btnMoreTools"
              aria-label="More study options"
              aria-expanded={mobileMoreOpen}
              onClick={() => {
                setToolsMenuOpen(false);
                setMobileMoreOpen(prev => !prev);
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="5" cy="12" r="2" />
                <circle cx="12" cy="12" r="2" />
                <circle cx="19" cy="12" r="2" />
              </svg>
              {roomUnreadCount > 0 && (
                <span className="rooms-unread-badge">
                  {roomUnreadCount > 99 ? '99+' : roomUnreadCount}
                </span>
              )}
            </button>

            {mobileMoreOpen && (
              <div className="mobile-more-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    (onOpenThemes || onOpenSettings)();
                  }}
                >
                  <Icon name="palette" />
                  <span>{t('tabThemes', lang)}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    onOpenRooms?.();
                  }}
                >
                  <Icon name="users" />
                  <span>
                    {t('rooms', lang)}
                    {roomUnreadCount > 0 ? ` (${roomUnreadCount})` : ''}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    onOpenMusic();
                  }}
                >
                  <Icon name="headphones" />
                  <span>{t('music', lang)}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  id="mobileToolWeather"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    onOpenWeather?.();
                  }}
                >
                  <Icon name="sunCloud" />
                  <span>{t('weather', lang)}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    toggleSoundJuice();
                  }}
                >
                  <Icon name="sparkles" />
                  <span>Sound FX &amp; Juice ({soundJuiceEnabled ? 'ON' : 'OFF'})</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    onToggleZen();
                  }}
                >
                  <Icon name="zen" />
                  <span>{t('zenMode', lang)}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    toggleFullscreen();
                  }}
                >
                  <Icon name={isFs ? 'compress' : 'expand'} />
                  <span>{isFs ? t('exitFullscreen', lang) : t('fullscreen', lang)}</span>
                </button>
                <PWAInstallButton
                  variant="menu"
                  onToast={onToast}
                  onActionTaken={() => setMobileMoreOpen(false)}
                />
              </div>
            )}
          </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </nav>
      )}

      {/* Corner Right Navigation */}
      {!zenMode && mode !== 'spaces' && (
        <nav className="corner right fadeable" aria-label="Modes and settings">
          {settings.timer.showStreak && (() => {
            const curBounty = Math.max(100000, Math.round(bounty));
            const curRatio = Math.min(1, Math.max(0, bountyProgressRatio));
            const ignited =
              curBounty > 100000 ||
              dopamineStats.xp > 0 ||
              streakCount > 0 ||
              streakGoalMet ||
              liveCombo >= 2;
            const ringR = 11.5;
            const ringC = 2 * Math.PI * ringR;
            const ringOffset = ringC * (1 - curRatio);
            const auraIntensity = Math.min(
              1,
              0.25 + curRatio * 0.4 + (streakGoalMet ? 0.35 : 0) + (liveCombo >= 2 ? 0.25 : 0)
            );
            return (
              <button
                type="button"
                className={`streak dopamine-streak has-tip ${streakGoalMet ? 'goal-met' : ''} ${
                  ignited ? 'is-ignited' : ''
                } ${liveCombo >= 2 ? 'is-combo-hot' : ''} ${animDisabled ? 'no-anim' : ''}`}
                id="streak"
                data-testid="streakFlamePill"
                data-xp={dopamineStats.xp}
                data-bounty={curBounty}
                style={{ '--aura-intensity': auraIntensity } as React.CSSProperties}
                onClick={onOpenStats || onOpenSettings}
                aria-label={`${t('streak', lang)}: ${streakCount} · ${bountyTier} (${formatPosterBounty(curBounty)})`}
              >
                <span className="streak-flame-ring-wrap" id="streakIc">
                  {ignited && <span className="streak-flame-aura" aria-hidden="true" />}
                  <svg className="streak-xp-ring" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
                    <circle
                      className="streak-ring-track"
                      cx="14"
                      cy="14"
                      r={ringR}
                      fill="none"
                      strokeWidth="2.4"
                    />
                    <circle
                      className="streak-ring-fill"
                      cx="14"
                      cy="14"
                      r={ringR}
                      fill="none"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeDasharray={ringC}
                      strokeDashoffset={ringOffset}
                      transform="rotate(-90 14 14)"
                    />
                  </svg>
                  <span className="streak-flame-glyph">
                    <FlameIcon />
                  </span>
                </span>
                <span className="streak-text-col">
                  <span className="streak-top-row">
                    <span id="streakN">{streakCount}</span>
                    {liveCombo >= 2 && (
                      <span className="streak-combo-mini" data-testid="streakComboMini">
                        {liveCombo}x
                      </span>
                    )}
                  </span>
                  <span className="streak-xp-bar" aria-hidden="true">
                    <span
                      className="streak-xp-fill"
                      style={{ width: `${Math.round(curRatio * 100)}%` }}
                    />
                  </span>
                </span>
                <span className="tip">
                  {bountyTier} · ฿ {formatCompactBountyNumber(curBounty)} · {t('streak', lang)}: {streakCount}{' '}
                  {streakCount === 1 ? t('streakDaySingle', lang) : t('streakDays', lang)}
                  {streakGoalMet ? ` · ${todayMins}m / ${goalMins}m ✓` : ''}
                </span>
              </button>
            );
          })()}

          <div
            className="right-controls-row"
            onPointerMove={e => {
              if (e.pointerType === 'mouse' && !animDisabled) {
                rightDockMouseX.set(e.clientX);
              }
            }}
            onPointerLeave={() => rightDockMouseX.set(Number.POSITIVE_INFINITY)}
          >
            <div className="modes" role="group" aria-label="Mode">
              <button
                type="button"
                className="has-tip"
                data-mode="home"
                aria-label={t('modeHome', lang)}
                aria-pressed={mode === 'home'}
                onClick={() => onUpdateSettings({ ...settings, mode: 'home' as ModeKey }, 'mode')}
              >
                <Icon name="home" />
                <span className="tip">{t('modeHome', lang)} (1)</span>
              </button>

              <button
                type="button"
                className="has-tip"
                data-mode="focus"
                aria-label={t('modeFocus', lang)}
                aria-pressed={mode === 'focus'}
                onClick={() => onUpdateSettings({ ...settings, mode: 'focus' as ModeKey }, 'mode')}
              >
                <Icon name="clock" />
                <span className="tip">{t('modeFocus', lang)} (2)</span>
              </button>

              <button
                type="button"
                className="has-tip"
                data-mode="ambient"
                aria-label={t('modeAmbient', lang)}
                aria-pressed={mode === 'ambient'}
                onClick={() => onUpdateSettings({ ...settings, mode: 'ambient' as ModeKey }, 'mode')}
              >
                <Icon name="cloud" />
                <span className="tip">{t('modeAmbient', lang)} (3)</span>
              </button>

              <button
                type="button"
                className="has-tip"
                data-mode="spaces"
                aria-label={t('modeSpaces', lang)}
                aria-pressed={(mode as string) === 'spaces'}
                onClick={() => onUpdateSettings({ ...settings, mode: 'spaces' as ModeKey }, 'mode')}
              >
                <Icon name="compass" />
                <span className="tip">{t('modeSpaces', lang)} (4)</span>
              </button>
            </div>

            <DockMagItem mouseX={rightDockMouseX} disabled={animDisabled} className="desktop-tool">
              <button
                type="button"
                className="ib has-tip"
                id="btnThemes"
                aria-label={t('tabThemes', lang)}
                onClick={onOpenThemes || onOpenSettings}
              >
                <Icon name="palette" />
                <span className="tip">{t('tabThemes', lang)}</span>
              </button>
            </DockMagItem>

            <DockMagItem mouseX={rightDockMouseX} disabled={animDisabled} className="desktop-tool">
              <button
                type="button"
                className={`ib has-tip ${roomsOpen ? 'active' : ''}`}
                id="btnRooms"
                aria-label={t('rooms', lang)}
                aria-expanded={roomsOpen}
                onClick={() => {
                  setMobileMoreOpen(false);
                  setToolsMenuOpen(false);
                  onOpenRooms?.();
                }}
              >
                <Icon name="users" />
                {currentRoomCode && (
                  <span className="rooms-live-dot" aria-hidden="true" />
                )}
                {roomUnreadCount > 0 && (
                  <span id="roomsUnreadBadge" className="rooms-unread-badge">
                    {roomUnreadCount > 99 ? '99+' : roomUnreadCount}
                  </span>
                )}
                <span className="tip">
                  {t('rooms', lang)} (G)
                  {roomUnreadCount > 0 ? ` · ${roomUnreadCount} unread` : ''}
                </span>
              </button>
            </DockMagItem>

            <PWAInstallButton variant="dock" onToast={onToast} />

            <DockMagItem mouseX={rightDockMouseX} disabled={animDisabled}>
              <button
                type="button"
                className={`ib has-tip ${settingsOpen ? 'active' : ''}`}
                id="btnSettings"
                aria-label={t('settings', lang)}
                aria-expanded={settingsOpen}
                onClick={onOpenSettings}
              >
                <Icon name="gear" />
                <span className="tip">{t('settings', lang)} (,)</span>
              </button>
            </DockMagItem>

            <DockMagItem mouseX={rightDockMouseX} disabled={animDisabled} className="desktop-tool">
              <button
                type="button"
                className="ib has-tip"
                id="btnFs"
                aria-label={isFs ? t('exitFullscreen', lang) : t('fullscreen', lang)}
                onClick={toggleFullscreen}
              >
                <Icon name={isFs ? 'compress' : 'expand'} />
                <span className="tip">
                  {isFs ? t('exitFullscreen', lang) : t('fullscreen', lang)} (F)
                </span>
              </button>
            </DockMagItem>
          </div>
        </nav>
      )}

      {/* Floating Zen Mode Exit Pill + Bottom Hover/Touch Reveal Zone */}
      {zenMode && (
        <>
          <div
            className="zen-exit-hotzone"
            data-testid="zenExitHotzone"
            onMouseEnter={() => {
              setZenPillVisible(true);
            }}
            onTouchStart={() => {
              setZenPillVisible(true);
            }}
            onClick={() => {
              setZenPillVisible(true);
            }}
          />
          <button
            type="button"
            className={`zen-exit-pill ${zenPillVisible ? '' : 'is-hidden'}`}
            data-testid="zenExitPill"
            data-zen-visible={zenPillVisible ? 'true' : 'false'}
            aria-label={t('exitZen', lang)}
            title={`${t('exitZen', lang)} (Z / Esc)`}
            onMouseEnter={() => {
              zenPillPinnedRef.current = true;
              if (zenHideTimerRef.current !== null) {
                window.clearTimeout(zenHideTimerRef.current);
                zenHideTimerRef.current = null;
              }
              setZenPillVisible(true);
            }}
            onMouseLeave={() => {
              zenPillPinnedRef.current = false;
              if (zenHideTimerRef.current !== null) {
                window.clearTimeout(zenHideTimerRef.current);
              }
              zenHideTimerRef.current = window.setTimeout(() => {
                if (!zenPillPinnedRef.current) setZenPillVisible(false);
              }, ZEN_PILL_AUTO_HIDE_MS);
            }}
            onFocus={() => {
              zenPillPinnedRef.current = true;
              setZenPillVisible(true);
            }}
            onBlur={() => {
              zenPillPinnedRef.current = false;
              if (zenHideTimerRef.current !== null) {
                window.clearTimeout(zenHideTimerRef.current);
              }
              zenHideTimerRef.current = window.setTimeout(() => {
                if (!zenPillPinnedRef.current) setZenPillVisible(false);
              }, ZEN_PILL_AUTO_HIDE_MS);
            }}
            onClick={onToggleZen}
          >
            <Icon name="zen" />
            <span>{t('exitZen', lang)}</span>
          </button>
        </>
      )}
    </main>
  );
};
