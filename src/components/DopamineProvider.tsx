import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import confetti from 'canvas-confetti';
import { AnimatePresence, motion } from 'framer-motion';
import {
  COMBO_WINDOW_MS,
  DEFAULT_DOPAMINE_PREFS,
  DEFAULT_DOPAMINE_STATS,
  awardSessionXp,
  awardTodoXp,
  computeLevelFromXp,
  decayComboIfExpired,
  getLiveCombo,
  type DopaminePrefs,
  type DopamineProfileStats,
  type LevelProgressInfo,
} from '../lib/dopamineEngine';
import { dopamineAudio } from '../lib/dopamineAudio';
import { Store } from '../lib/store';
import type { SnapZone } from '../lib/windowManager';

export interface FloatingXpBurst {
  id: string;
  x: number;
  y: number;
  text: string;
  subText?: string;
  variant: 'todo' | 'session' | 'levelup';
}

export interface DopamineControllerHandle {
  notifyWindowOpen: (id?: string) => void;
  notifyWindowClose: (id?: string) => void;
  notifyWindowMinimize: (id?: string) => void;
  notifyWindowSnap: (zone: SnapZone) => void;
  celebrateSessionComplete: (durationMs: number) => void;
}

export interface DopamineContextValue {
  stats: DopamineProfileStats;
  levelInfo: LevelProgressInfo;
  liveCombo: number;
  soundJuiceEnabled: boolean;
  keystrokesEnabled: boolean;
  animationsDisabled: boolean;
  toggleSoundJuice: () => void;
  toggleKeystrokes: () => void;
  notifyWindowOpen: (id?: string) => void;
  notifyWindowClose: (id?: string) => void;
  notifyWindowMinimize: (id?: string) => void;
  notifyWindowSnap: (zone: SnapZone) => void;
  celebrateTaskCheckoff: (
    origin?: { left?: number; top?: number; width?: number; height?: number; x?: number; y?: number } | DOMRect | null,
    label?: string
  ) => void;
  celebrateSessionComplete: (durationMs: number) => void;
  triggerKeystroke: () => void;
  triggerUiClick: () => void;
  triggerModeShift: (mode: 'home' | 'focus' | 'ambient') => void;
}

const NOOP_CONTEXT: DopamineContextValue = {
  stats: DEFAULT_DOPAMINE_STATS,
  levelInfo: computeLevelFromXp(0),
  liveCombo: 0,
  soundJuiceEnabled: false,
  keystrokesEnabled: false,
  animationsDisabled: false,
  toggleSoundJuice: () => {},
  toggleKeystrokes: () => {},
  notifyWindowOpen: () => {},
  notifyWindowClose: () => {},
  notifyWindowMinimize: () => {},
  notifyWindowSnap: () => {},
  celebrateTaskCheckoff: () => {},
  celebrateSessionComplete: () => {},
  triggerKeystroke: () => {},
  triggerUiClick: () => {},
  triggerModeShift: () => {},
};

const DopamineContext = createContext<DopamineContextValue>(NOOP_CONTEXT);

export function useDopamine(): DopamineContextValue {
  return useContext(DopamineContext);
}

interface DopamineProviderProps {
  stats: DopamineProfileStats;
  onUpdateStats: (next: DopamineProfileStats) => void;
  masterVolume?: number;
  animationsDisabled?: boolean;
  controllerRef?: React.MutableRefObject<DopamineControllerHandle | null>;
  children: React.ReactNode;
}

const CONFETTI_COLORS = ['#fbbf24', '#34d399', '#60a5fa', '#a78bfa', '#f472b6', '#ffffff'];

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function parseRgbColor(value: string): [number, number, number] | null {
  const trimmed = value.trim();
  const hex6 = trimmed.match(/^#([0-9a-fA-F]{6})$/);
  if (hex6) {
    const h = hex6[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const hex3 = trimmed.match(/^#([0-9a-fA-F]{3})$/);
  if (hex3) {
    const h = hex3[1];
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
    ];
  }
  const rgbMatch = trimmed.match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }
  const cssRgb = trimmed.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/);
  if (cssRgb) {
    return [Number(cssRgb[1]), Number(cssRgb[2]), Number(cssRgb[3])];
  }
  return null;
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) =>
    Math.round(Math.max(0, Math.min(255, v)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function mixRgb(a: [number, number, number], b: [number, number, number], ratio: number): string {
  return rgbToHex(
    a[0] + (b[0] - a[0]) * ratio,
    a[1] + (b[1] - a[1]) * ratio,
    a[2] + (b[2] - a[2]) * ratio
  );
}

function resolveAccentConfettiColors(): string[] {
  if (typeof window === 'undefined') return ['#8fbf8a', '#cfe8cb', '#ffffff'];
  const styles = getComputedStyle(document.documentElement);
  const accentRgb =
    parseRgbColor(styles.getPropertyValue('--accent')) ||
    parseRgbColor(styles.getPropertyValue('--accent-rgb')) ||
    [143, 191, 138];
  const accentTextRgb = parseRgbColor(styles.getPropertyValue('--accent-text'));
  const white: [number, number, number] = [255, 255, 255];
  const dark: [number, number, number] = [18, 20, 26];

  return [
    rgbToHex(accentRgb[0], accentRgb[1], accentRgb[2]),
    accentTextRgb ? rgbToHex(accentTextRgb[0], accentTextRgb[1], accentTextRgb[2]) : mixRgb(accentRgb, white, 0.45),
    mixRgb(accentRgb, white, 0.25),
    mixRgb(accentRgb, dark, 0.16),
    mixRgb(accentRgb, white, 0.72),
  ];
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0.5;
  return Math.max(0.04, Math.min(0.96, n));
}

function resolveScreenPoint(
  origin?: { left?: number; top?: number; width?: number; height?: number; x?: number; y?: number } | DOMRect | null
): { x: number; y: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  if (!origin) {
    return { x: Math.round(vw * 0.5), y: Math.round(vh * 0.52) };
  }
  if (typeof origin.left === 'number' && typeof origin.top === 'number') {
    const w = typeof origin.width === 'number' ? origin.width : 0;
    const h = typeof origin.height === 'number' ? origin.height : 0;
    return {
      x: Math.round(origin.left + w / 2),
      y: Math.round(origin.top + h / 2),
    };
  }
  if (typeof origin.x === 'number' && typeof origin.y === 'number') {
    return { x: Math.round(origin.x), y: Math.round(origin.y) };
  }
  return { x: Math.round(vw * 0.5), y: Math.round(vh * 0.52) };
}

export const DopamineProvider: React.FC<DopamineProviderProps> = ({
  stats,
  onUpdateStats,
  masterVolume = 70,
  animationsDisabled = false,
  controllerRef,
  children,
}) => {
  const [prefs, setPrefs] = useState<DopaminePrefs>(() => {
    try {
      return Store.loadDopaminePrefs();
    } catch {
      return DEFAULT_DOPAMINE_PREFS;
    }
  });
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const statsRef = useRef(stats);
  statsRef.current = stats;

  const onUpdateStatsRef = useRef(onUpdateStats);
  onUpdateStatsRef.current = onUpdateStats;

  const [nowTick, setNowTick] = useState(() => Date.now());
  const [xpBursts, setXpBursts] = useState<FloatingXpBurst[]>([]);
  const [sessionPulseActive, setSessionPulseActive] = useState(false);

  const sessionPulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    dopamineAudio.setMasterVolume(masterVolume);
  }, [masterVolume]);

  useEffect(() => {
    Store.saveDopaminePrefs(prefs);
  }, [prefs]);

  // Periodically check active combo expiration so combo badge cleanly decays right when window ends
  useEffect(() => {
    if (!stats.combo || stats.combo <= 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      const decayed = decayComboIfExpired(statsRef.current, now);
      if (decayed !== statsRef.current) {
        onUpdateStatsRef.current(decayed);
      }
    }, Math.min(450, Math.max(200, Math.floor(COMBO_WINDOW_MS / 20))));
    return () => clearInterval(timer);
  }, [stats.combo, stats.lastComboAt]);

  const spawnXpBurst = useCallback(
    (x: number, y: number, text: string, variant: FloatingXpBurst['variant'], subText?: string) => {
      const id = `xp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setXpBursts(prev => [...prev.slice(-10), { id, x, y, text, subText, variant }]);
      setTimeout(() => {
        setXpBursts(prev => prev.filter(item => item.id !== id));
      }, 1350);
    },
    []
  );

  const fireLocalizedConfetti = useCallback(
    (x: number, y: number, combo: number) => {
      if (animationsDisabled || prefersReducedMotion()) return;
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
      try {
        confetti({
          particleCount: 28 + Math.min(24, Math.max(0, combo - 1) * 4),
          spread: 64,
          startVelocity: 27,
          gravity: 0.95,
          ticks: 78,
          scalar: 0.85,
          zIndex: 9998,
          disableForReducedMotion: true,
          colors: CONFETTI_COLORS,
          origin: {
            x: clamp01(x / vw),
            y: clamp01(y / vh),
          },
        });
      } catch {
        // Ignore headless canvas failures cleanly
      }
    },
    [animationsDisabled]
  );

  const fireFullScreenConfetti = useCallback(() => {
    if (animationsDisabled || prefersReducedMotion()) return;
    const accentColors = resolveAccentConfettiColors();
    try {
      confetti({
        particleCount: 42,
        spread: 68,
        startVelocity: 26,
        gravity: 0.78,
        decay: 0.92,
        ticks: 130,
        scalar: 0.85,
        zIndex: 9998,
        disableForReducedMotion: true,
        colors: accentColors,
        origin: { x: 0.5, y: 0.44 },
      });
      setTimeout(() => {
        if (prefersReducedMotion()) return;
        try {
          confetti({
            particleCount: 18,
            spread: 92,
            startVelocity: 18,
            gravity: 0.65,
            decay: 0.93,
            ticks: 110,
            scalar: 0.7,
            zIndex: 9998,
            disableForReducedMotion: true,
            colors: accentColors,
            origin: { x: 0.5, y: 0.42 },
          });
        } catch {}
      }, 140);
    } catch {
      // Ignore headless canvas failures cleanly
    }
  }, [animationsDisabled]);

  const toggleSoundJuice = useCallback(() => {
    setPrefs(prev => {
      const nextEnabled = !prev.soundFxEnabled;
      const next = { ...prev, soundFxEnabled: nextEnabled };
      if (nextEnabled) {
        dopamineAudio.playTaskChime(2);
      }
      return next;
    });
  }, []);

  const toggleKeystrokes = useCallback(() => {
    setPrefs(prev => {
      const nextKey = !prev.keystrokesEnabled;
      if (prev.soundFxEnabled && nextKey) {
        dopamineAudio.playKeystroke();
      }
      return { ...prev, keystrokesEnabled: nextKey };
    });
  }, []);

  const notifyWindowOpen = useCallback(() => {
    if (prefsRef.current.soundFxEnabled) {
      dopamineAudio.playWindowOpen();
    }
  }, []);

  const notifyWindowClose = useCallback(() => {
    if (prefsRef.current.soundFxEnabled) {
      dopamineAudio.playWindowClose();
    }
  }, []);

  const notifyWindowMinimize = useCallback(() => {
    if (prefsRef.current.soundFxEnabled) {
      dopamineAudio.playWindowMinimize();
    }
  }, []);

  const notifyWindowSnap = useCallback((zone: SnapZone) => {
    if (!zone) return;
    if (prefsRef.current.soundFxEnabled) {
      dopamineAudio.playSnapClick();
    }
  }, []);

  const triggerKeystroke = useCallback(() => {
    if (prefsRef.current.soundFxEnabled && prefsRef.current.keystrokesEnabled) {
      dopamineAudio.playKeystroke();
    }
  }, []);

  const triggerUiClick = useCallback(() => {
    if (prefsRef.current.soundFxEnabled) {
      dopamineAudio.playUiClick();
    }
  }, []);

  const triggerModeShift = useCallback((mode: 'home' | 'focus' | 'ambient') => {
    if (prefsRef.current.soundFxEnabled) {
      dopamineAudio.playModeShift(mode);
    }
  }, []);

  const celebrateTaskCheckoff = useCallback(
    (
      origin?: { left?: number; top?: number; width?: number; height?: number; x?: number; y?: number } | DOMRect | null,
      _label?: string
    ) => {
      const now = Date.now();
      setNowTick(now);
      const outcome = awardTodoXp(statsRef.current, now);
      onUpdateStatsRef.current(outcome.nextStats);

      const pt = resolveScreenPoint(origin);
      fireLocalizedConfetti(pt.x, pt.y, outcome.combo);

      if (prefsRef.current.soundFxEnabled) {
        dopamineAudio.playTaskChime(outcome.combo);
      }

      const comboTag = outcome.combo >= 2 ? `${outcome.combo}x COMBO` : undefined;
      spawnXpBurst(
        pt.x,
        pt.y - 10,
        `+${outcome.xpGained} XP`,
        'todo',
        comboTag
      );
    },
    [fireLocalizedConfetti, spawnXpBurst]
  );

  const celebrateSessionComplete = useCallback(
    (durationMs: number) => {
      const now = Date.now();
      setNowTick(now);
      const outcome = awardSessionXp(statsRef.current, durationMs, now);
      onUpdateStatsRef.current(outcome.nextStats);

      fireFullScreenConfetti();

      if (prefsRef.current.soundFxEnabled) {
        dopamineAudio.playSessionFanfare();
      }

      if (!animationsDisabled && !prefersReducedMotion()) {
        setSessionPulseActive(true);
        if (sessionPulseTimerRef.current) clearTimeout(sessionPulseTimerRef.current);
        sessionPulseTimerRef.current = setTimeout(() => {
          setSessionPulseActive(false);
        }, 2350);
      }

      const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
      spawnXpBurst(
        Math.round(vw * 0.5),
        Math.round(vh * 0.4),
        `+${outcome.xpGained} XP`,
        'session',
        `FOCUS COMPLETE · ${outcome.combo}x`
      );
    },
    [animationsDisabled, fireFullScreenConfetti, spawnXpBurst]
  );

  useEffect(() => {
    if (!controllerRef) return;
    controllerRef.current = {
      notifyWindowOpen,
      notifyWindowClose,
      notifyWindowMinimize,
      notifyWindowSnap,
      celebrateSessionComplete,
    };
  }, [
    controllerRef,
    notifyWindowOpen,
    notifyWindowClose,
    notifyWindowMinimize,
    notifyWindowSnap,
    celebrateSessionComplete,
  ]);

  const levelInfo = useMemo(() => computeLevelFromXp(stats.xp), [stats.xp]);
  const liveCombo = useMemo(() => getLiveCombo(stats, nowTick), [stats, nowTick]);

  const value = useMemo<DopamineContextValue>(
    () => ({
      stats,
      levelInfo,
      liveCombo,
      soundJuiceEnabled: prefs.soundFxEnabled,
      keystrokesEnabled: prefs.keystrokesEnabled,
      animationsDisabled,
      toggleSoundJuice,
      toggleKeystrokes,
      notifyWindowOpen,
      notifyWindowClose,
      notifyWindowMinimize,
      notifyWindowSnap,
      celebrateTaskCheckoff,
      celebrateSessionComplete,
      triggerKeystroke,
      triggerUiClick,
      triggerModeShift,
    }),
    [
      stats,
      levelInfo,
      liveCombo,
      prefs.soundFxEnabled,
      prefs.keystrokesEnabled,
      animationsDisabled,
      toggleSoundJuice,
      toggleKeystrokes,
      notifyWindowOpen,
      notifyWindowClose,
      notifyWindowMinimize,
      notifyWindowSnap,
      celebrateTaskCheckoff,
      celebrateSessionComplete,
      triggerKeystroke,
      triggerUiClick,
      triggerModeShift,
    ]
  );

  return (
    <DopamineContext.Provider value={value}>
      {children}

      {/* Full-Screen Session Complete Glowing Border Pulse */}
      <AnimatePresence>
        {sessionPulseActive && (
          <motion.div
            key="session-pulse"
            className="dopamine-session-pulse"
            data-testid="dopamineSessionPulse"
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 0.72, 1, 0] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 2.3, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>

      {/* Live Combo Streak HUD Badge & Level-Up Banner */}
      <div className="dopamine-hud-top" aria-live="polite">
        <AnimatePresence>
          {liveCombo >= 2 && (
            <motion.div
              key={`combo-${liveCombo}`}
              className="dopamine-combo-badge"
              data-testid="dopamineComboBadge"
              initial={{ opacity: 0, y: -12, scale: 0.82 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.86 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            >
              <span className="dcb-flame" aria-hidden="true">🔥</span>
              <span className="dcb-mult">{liveCombo}x</span>
              <span className="dcb-label">COMBO</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Floating +XP Burst Particles */}
      <div className="dopamine-xp-layer" aria-hidden="true">
        <AnimatePresence>
          {xpBursts.map(burst => (
            <motion.div
              key={burst.id}
              className={`dopamine-xp-float is-${burst.variant}`}
              data-testid="dopamineXpFloat"
              style={{ left: `${burst.x}px`, top: `${burst.y}px` }}
              initial={{ opacity: 0, y: 8, scale: 0.65 }}
              animate={{ opacity: [0, 1, 1, 0], y: -58, scale: [0.65, 1.12, 1, 0.96] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.18, ease: [0.18, 0.92, 0.32, 1] }}
            >
              <span className="dxp-main">{burst.text}</span>
              {burst.subText && <span className="dxp-sub">{burst.subText}</span>}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </DopamineContext.Provider>
  );
};
