import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Icon } from './Icons';
import { useDopamine } from './DopamineProvider';
import {
  CURATED_STUDY_VIDEOS,
  STUDY_SPEED_PRESETS,
  STUDY_ZOOM_PRESETS,
  addStudyBookmark,
  clampPanOffset,
  clampPlaybackRate,
  clampPlayerVolume,
  clampZoomScale,
  computeScrubSecondsFromPointer,
  createDefaultBookmarkLabel,
  extractYouTubeId,
  filterStudyTubeItems,
  formatBookmarkNoteLine,
  formatStudyTime,
  loadStudyTubeState,
  normalizeAbLoop,
  removeStudyBookmark,
  removeStudyTubeItem,
  sanitizeYouTubeSearchResults,
  saveStudyTubeState,
  setStudyItemPlaybackRate,
  setStudyPlayerAudio,
  setStudyPlayerCaptions,
  shouldLoopJump,
  snapRateToAvailable,
  stepPlaybackRate,
  stepZoomScale,
  togglePinStudyTubeItem,
  updateStudyTubeMetadata,
  updateStudyTubePosition,
  upsertStudyTubeVideo,
  type AbLoopRange,
  type StudyBookmark,
  type StudyTubeState,
  type StudyTubeTab,
  type YouTubeSearchResult,
} from '../lib/studyTubeEngine';

interface StudyTubePopoverProps {
  open: boolean;
  isFocused?: boolean;
  onClose: () => void;
  language: string;
  onToast: (msg: string, type?: 'err' | '') => void;
  onAppendToNotes?: (line: string) => void;
}

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
    __peakusYtApiCallbacks?: Array<() => void>;
  }
}

function parseDurationLabel(dur?: string): number {
  if (!dur || dur.toLowerCase() === 'live' || dur.toLowerCase() === 'video') return 0;
  const parts = dur.split(':').map(p => Number(p.trim()));
  if (parts.some(n => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function loadYouTubeIframeAPI(): Promise<boolean> {
  return new Promise(resolve => {
    if (typeof window === 'undefined') {
      resolve(false);
      return;
    }
    if (window.YT && typeof window.YT.Player === 'function') {
      resolve(true);
      return;
    }

    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    const timer = window.setTimeout(() => {
      done(Boolean(window.YT && typeof window.YT.Player === 'function'));
    }, 2600);

    if (!window.__peakusYtApiCallbacks) {
      window.__peakusYtApiCallbacks = [];
    }
    window.__peakusYtApiCallbacks.push(() => {
      window.clearTimeout(timer);
      done(Boolean(window.YT && typeof window.YT.Player === 'function'));
    });

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      try {
        prevReady?.();
      } catch {}
      const cbs = window.__peakusYtApiCallbacks || [];
      window.__peakusYtApiCallbacks = [];
      cbs.forEach(cb => {
        try {
          cb();
        } catch {}
      });
    };

    const existingScript = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (!existingScript) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        window.clearTimeout(timer);
        const cbs = window.__peakusYtApiCallbacks || [];
        window.__peakusYtApiCallbacks = [];
        cbs.forEach(cb => {
          try {
            cb();
          } catch {}
        });
      };
      document.head.appendChild(tag);
    }
  });
}

async function fetchYouTubeOembed(youtubeId: string): Promise<{ title: string | null; channel: string | null }> {
  try {
    const res = await fetch(`/api/youtube/oembed?id=${encodeURIComponent(youtubeId)}`);
    if (!res.ok) return { title: null, channel: null };
    const data = (await res.json()) as { title?: string | null; author_name?: string | null };
    return {
      title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : null,
      channel: typeof data.author_name === 'string' && data.author_name.trim() ? data.author_name.trim() : null,
    };
  } catch {
    return { title: null, channel: null };
  }
}

function applyCaptionsToPlayer(player: any, enabled: boolean): void {
  if (!player) return;
  try {
    if (enabled) {
      player.loadModule?.('captions');
      player.loadModule?.('cc');
      const tracks = player.getOption?.('captions', 'tracklist');
      const preferred =
        Array.isArray(tracks) && tracks.length > 0
          ? tracks.find((t: any) => String(t?.languageCode || '').startsWith('en')) || tracks[0]
          : { languageCode: 'en' };
      player.setOption?.('captions', 'track', preferred);
    } else {
      player.setOption?.('captions', 'track', {});
      player.unloadModule?.('captions');
      player.unloadModule?.('cc');
    }
  } catch {}
}

export const StudyTubePopover: React.FC<StudyTubePopoverProps> = ({
  open,
  isFocused = true,
  language: _lang,
  onToast,
  onAppendToNotes,
}) => {
  const { triggerUiClick, triggerKeystroke } = useDopamine();
  const [state, setState] = useState<StudyTubeState>(loadStudyTubeState);
  const [urlInput, setUrlInput] = useState('');
  const [activeTab, setActiveTab] = useState<StudyTubeTab>('all');

  // Custom player transport state
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [scrubPreviewSec, setScrubPreviewSec] = useState<number | null>(null);
  const [hoverScrub, setHoverScrub] = useState<{ sec: number; pct: number } | null>(null);
  const [useFallbackIframe, setUseFallbackIframe] = useState<boolean>(false);
  const [availableRates, setAvailableRates] = useState<number[]>([...STUDY_SPEED_PRESETS]);

  // Pro student features: speed panel, zoom & pan, A-B loop, bookmarks, captions, fullscreen
  const [speedMenuOpen, setSpeedMenuOpen] = useState<boolean>(false);
  const [zoomMenuOpen, setZoomMenuOpen] = useState<boolean>(false);
  const [showShortcuts, setShowShortcuts] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [fsControlsVisible, setFsControlsVisible] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [abLoop, setAbLoop] = useState<AbLoopRange>({ aSeconds: null, bSeconds: null, active: false });
  const [bookmarkNote, setBookmarkNote] = useState<string>('');
  const [hudFeedback, setHudFeedback] = useState<{ id: number; text: string } | null>(null);
  const [searchResults, setSearchResults] = useState<YouTubeSearchResult[] | null>(null);
  const [searchConfigured, setSearchConfigured] = useState<boolean | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [lastSearchedQuery, setLastSearchedQuery] = useState<string>('');

  const playerShellRef = useRef<HTMLDivElement>(null);
  const playerHostRef = useRef<HTMLDivElement>(null);
  const stageBoxRef = useRef<HTMLDivElement>(null);
  const scrubTrackRef = useRef<HTMLDivElement>(null);
  const bookmarkInputRef = useRef<HTMLInputElement>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const playerRef = useRef<any>(null);
  const playerReadyRef = useRef<boolean>(false);
  const activeYtIdRef = useRef<string>('');
  const scrubbingRef = useRef<boolean>(false);
  const fsIdleTimerRef = useRef<number | null>(null);
  const fsHudHoverRef = useRef<boolean>(false);
  const seekLockRef = useRef<{ target: number; setAt: number; until: number } | null>(null);
  const panDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
    wokeFsControls: boolean;
  } | null>(null);
  const lastStageTapRef = useRef<{ at: number; side: 'left' | 'center' | 'right' } | null>(null);
  const hudTimerRef = useRef<number | null>(null);

  const fallbackStartedAtRef = useRef<number>(Date.now());
  const fallbackBaseOffsetRef = useRef<number>(0);

  useEffect(() => {
    saveStudyTubeState(state);
  }, [state]);

  const activeVideo =
    state.items.find(item => item.youtubeId === state.currentId) ||
    state.items[0] ||
    CURATED_STUDY_VIDEOS[0];

  const speed = clampPlaybackRate(activeVideo?.playbackRate ?? 1);
  const volume = clampPlayerVolume(state.volume ?? 85);
  const muted = Boolean(state.muted);
  const captionsEnabled = Boolean(state.captionsEnabled);
  const bookmarks = useMemo(
    () => (Array.isArray(activeVideo?.bookmarks) ? activeVideo.bookmarks : []),
    [activeVideo?.bookmarks]
  );

  const speedRef = useRef<number>(speed);
  speedRef.current = speed;
  const volumeRef = useRef<number>(volume);
  volumeRef.current = volume;
  const mutedRef = useRef<boolean>(muted);
  mutedRef.current = muted;
  const captionsRef = useRef<boolean>(captionsEnabled);
  captionsRef.current = captionsEnabled;
  const abLoopRef = useRef<AbLoopRange>(abLoop);
  abLoopRef.current = abLoop;
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const speedMenuOpenRef = useRef<boolean>(speedMenuOpen);
  speedMenuOpenRef.current = speedMenuOpen;
  const zoomMenuOpenRef = useRef<boolean>(zoomMenuOpen);
  zoomMenuOpenRef.current = zoomMenuOpen;
  const fsControlsVisibleRef = useRef<boolean>(fsControlsVisible);
  fsControlsVisibleRef.current = fsControlsVisible;

  const effectiveDuration = useMemo(() => {
    const labelSec = parseDurationLabel(activeVideo?.duration);
    const maxBookmark = bookmarks.reduce((m, b) => Math.max(m, b.timeSeconds), 0);
    return Math.max(1, Math.floor(duration || labelSec || Math.max(currentTime + 60, maxBookmark + 30, 120)));
  }, [duration, activeVideo?.duration, currentTime, bookmarks]);

  const effectiveDurationRef = useRef<number>(effectiveDuration);
  effectiveDurationRef.current = effectiveDuration;

  const flashHud = useCallback((text: string) => {
    if (hudTimerRef.current) {
      window.clearTimeout(hudTimerRef.current);
    }
    setHudFeedback({ id: Date.now(), text });
    hudTimerRef.current = window.setTimeout(() => {
      setHudFeedback(null);
    }, 680);
  }, []);

  useEffect(() => {
    return () => {
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      if (fsIdleTimerRef.current) window.clearTimeout(fsIdleTimerRef.current);
    };
  }, []);

  const clearFsIdleTimer = useCallback(() => {
    if (fsIdleTimerRef.current) {
      window.clearTimeout(fsIdleTimerRef.current);
      fsIdleTimerRef.current = null;
    }
  }, []);

  const scheduleFsHide = useCallback(() => {
    clearFsIdleTimer();
    fsIdleTimerRef.current = window.setTimeout(() => {
      if (
        scrubbingRef.current ||
        fsHudHoverRef.current ||
        speedMenuOpenRef.current ||
        zoomMenuOpenRef.current
      ) {
        scheduleFsHide();
        return;
      }
      setFsControlsVisible(false);
    }, 2200);
  }, [clearFsIdleTimer]);

  const wakeFsControls = useCallback(() => {
    setFsControlsVisible(true);
    scheduleFsHide();
  }, [scheduleFsHide]);

  // Reset transient zoom/loop/seek lock when switching videos
  useEffect(() => {
    seekLockRef.current = null;
    scrubbingRef.current = false;
    setScrubPreviewSec(null);
    setHoverScrub(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setAbLoop({ aSeconds: null, bSeconds: null, active: false });
    setDuration(parseDurationLabel(activeVideo?.duration));
  }, [activeVideo?.youtubeId]);

  // Sync native browser Fullscreen exits + intercept Escape while in StudyTube Fullscreen
  useEffect(() => {
    const handleFsChange = () => {
      const shell = playerShellRef.current;
      const fsEl = document.fullscreenElement || (document as any).webkitFullscreenElement || null;
      if (!fsEl && isFullscreen) {
        clearFsIdleTimer();
        fsHudHoverRef.current = false;
        setFsControlsVisible(false);
        setIsFullscreen(false);
      } else if (shell && fsEl === shell && !isFullscreen) {
        clearFsIdleTimer();
        setFsControlsVisible(false);
        setIsFullscreen(true);
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
    };
  }, [isFullscreen, clearFsIdleTimer]);

  useEffect(() => {
    if (!open && isFullscreen) {
      clearFsIdleTimer();
      fsHudHoverRef.current = false;
      setFsControlsVisible(false);
      setIsFullscreen(false);
      if (document.fullscreenElement === playerShellRef.current) {
        document.exitFullscreen?.().catch(() => {});
      }
    }
  }, [open, isFullscreen, clearFsIdleTimer]);

  useEffect(() => {
    if (isFullscreen && fsControlsVisible && !speedMenuOpen && !zoomMenuOpen) {
      scheduleFsHide();
    }
  }, [isFullscreen, fsControlsVisible, speedMenuOpen, zoomMenuOpen, scheduleFsHide]);

  useEffect(() => {
    if (!open || !isFullscreen) return;
    const onCaptureEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        clearFsIdleTimer();
        fsHudHoverRef.current = false;
        setFsControlsVisible(false);
        setIsFullscreen(false);
        if (document.fullscreenElement === playerShellRef.current) {
          document.exitFullscreen?.().catch(() => {});
        }
      }
    };
    window.addEventListener('keydown', onCaptureEscape, true);
    return () => window.removeEventListener('keydown', onCaptureEscape, true);
  }, [open, isFullscreen, clearFsIdleTimer]);

  const getLivePlayerTime = useCallback((): number => {
    const maxDur = effectiveDurationRef.current;
    const lock = seekLockRef.current;
    const p = playerRef.current;
    let ytTime: number | null = null;

    if (p && playerReadyRef.current && typeof p.getCurrentTime === 'function') {
      try {
        const t = Number(p.getCurrentTime());
        if (Number.isFinite(t) && t >= 0) ytTime = t;
      } catch {}
    }

    if (lock) {
      const now = Date.now();
      const elapsedSec = isPlayingRef.current ? ((now - lock.setAt) / 1000) * speedRef.current : 0;
      const expected = Math.max(0, Math.min(maxDur, Math.floor(lock.target + elapsedSec)));
      if (now < lock.until) {
        if (ytTime !== null && Math.abs(ytTime - expected) <= 1.8) {
          seekLockRef.current = null;
          return Math.max(0, Math.floor(ytTime));
        }
        return expected;
      }
      seekLockRef.current = null;
    }

    if (ytTime !== null) {
      return Math.max(0, Math.floor(ytTime));
    }
    if (!isPlayingRef.current) {
      return Math.max(0, Math.floor(fallbackBaseOffsetRef.current));
    }
    const elapsed = (Date.now() - fallbackStartedAtRef.current) / 1000;
    return Math.max(0, Math.floor(fallbackBaseOffsetRef.current + elapsed * speedRef.current));
  }, []);

  // Initialize / swap YouTube IFrame API player with controls: 0 & disablekb: 1 & pointer isolation
  useEffect(() => {
    if (!open || !activeVideo?.youtubeId) return;

    const targetId = activeVideo.youtubeId;
    const resumeSeconds = Math.max(0, Math.floor(activeVideo.lastPosition || 0));
    fallbackBaseOffsetRef.current = resumeSeconds;
    fallbackStartedAtRef.current = Date.now();
    setCurrentTime(resumeSeconds);
    setIsPlaying(false);

    let canceled = false;

    const initPlayer = async () => {
      const apiAvailable = await loadYouTubeIframeAPI();
      if (canceled || !playerHostRef.current) return;

      if (!apiAvailable || !window.YT || typeof window.YT.Player !== 'function') {
        setUseFallbackIframe(true);
        return;
      }

      setUseFallbackIframe(false);

      if (playerRef.current && playerReadyRef.current && typeof playerRef.current.loadVideoById === 'function') {
        if (activeYtIdRef.current !== targetId) {
          activeYtIdRef.current = targetId;
          try {
            playerRef.current.cueVideoById({
              videoId: targetId,
              startSeconds: resumeSeconds,
            });
            playerRef.current.setPlaybackRate?.(speedRef.current);
            playerRef.current.setVolume?.(volumeRef.current);
            if (mutedRef.current) playerRef.current.mute?.();
            else playerRef.current.unMute?.();
            applyCaptionsToPlayer(playerRef.current, captionsRef.current);
          } catch {}
        }
        return;
      }

      const mountSlot = document.createElement('div');
      playerHostRef.current.innerHTML = '';
      playerHostRef.current.appendChild(mountSlot);
      activeYtIdRef.current = targetId;
      playerReadyRef.current = false;

      playerRef.current = new window.YT.Player(mountSlot, {
        width: '100%',
        height: '100%',
        videoId: targetId,
        host: 'https://www.youtube-nocookie.com',
        playerVars: {
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          enablejsapi: 1,
          cc_load_policy: captionsRef.current ? 1 : 0,
          cc_lang_pref: 'en',
          start: resumeSeconds,
          origin: window.location.origin,
        },
        events: {
          onReady: (ev: any) => {
            if (canceled) return;
            playerReadyRef.current = true;
            const p = ev.target;
            try {
              const iframeEl = p.getIframe?.() as HTMLIFrameElement | undefined;
              if (iframeEl) {
                iframeEl.style.pointerEvents = 'none';
                iframeEl.tabIndex = -1;
              }
              const rates = p.getAvailablePlaybackRates?.();
              if (Array.isArray(rates) && rates.length > 0) {
                setAvailableRates(rates);
              }
              p.setPlaybackRate?.(snapRateToAvailable(speedRef.current, rates));
              p.setVolume?.(volumeRef.current);
              if (mutedRef.current) p.mute?.();
              else p.unMute?.();
              applyCaptionsToPlayer(p, captionsRef.current);

              const dur = Number(p.getDuration?.() || 0);
              if (Number.isFinite(dur) && dur > 0) setDuration(Math.floor(dur));

              const data = p.getVideoData?.();
              if (data?.title) {
                setState(prev => updateStudyTubePosition(prev, targetId, resumeSeconds, data.title));
              }
              if (isPlayingRef.current && typeof p.playVideo === 'function') {
                p.playVideo();
              }
            } catch {}
          },
          onStateChange: (ev: any) => {
            if (canceled) return;
            try {
              const st = ev.data;
              const p = ev.target;
              const lock = seekLockRef.current;
              const lockActive = Boolean(lock && Date.now() < lock.until);
              if (st === 1) {
                setIsPlaying(true);
                if (!lockActive) {
                  fallbackBaseOffsetRef.current = Number(p?.getCurrentTime?.() || fallbackBaseOffsetRef.current);
                  fallbackStartedAtRef.current = Date.now();
                }
                const rates = p?.getAvailablePlaybackRates?.();
                if (Array.isArray(rates) && rates.length > 0) setAvailableRates(rates);
                p?.setPlaybackRate?.(snapRateToAvailable(speedRef.current, rates));
                applyCaptionsToPlayer(p, captionsRef.current);
                const dur = Number(p?.getDuration?.() || 0);
                if (Number.isFinite(dur) && dur > 0) setDuration(Math.floor(dur));
                const data = p?.getVideoData?.();
                if (data?.title && !lockActive) {
                  setState(prev =>
                    updateStudyTubePosition(prev, targetId, Number(p?.getCurrentTime?.() || 0), data.title)
                  );
                }
              } else if (st === 2 || st === 0 || st === -1) {
                setIsPlaying(false);
                if (!lockActive) {
                  fallbackBaseOffsetRef.current = Number(p?.getCurrentTime?.() || fallbackBaseOffsetRef.current);
                }
              }
            } catch {}
          },
          onError: () => {
            if (!canceled) {
              playerReadyRef.current = false;
              playerRef.current = null;
              setUseFallbackIframe(true);
            }
          },
        },
      });
    };

    initPlayer();

    return () => {
      canceled = true;
    };
  }, [open, activeVideo?.youtubeId]);

  // Cleanup YT player on unmount
  useEffect(() => {
    return () => {
      try {
        playerRef.current?.destroy?.();
      } catch {}
      playerRef.current = null;
      playerReadyRef.current = false;
    };
  }, []);

  // Poll playback timestamp (no scrubPreviewSec dep so dragging never resets the timer)
  useEffect(() => {
    if (!open || !activeVideo?.youtubeId) return;
    let tickCount = 0;
    const interval = window.setInterval(() => {
      const p = playerRef.current;
      if (p && playerReadyRef.current) {
        try {
          const dur = Number(p.getDuration?.() || 0);
          if (Number.isFinite(dur) && dur > 0) setDuration(Math.floor(dur));
        } catch {}
      }

      const liveSec = getLivePlayerTime();
      if (!scrubbingRef.current) {
        setCurrentTime(liveSec);
      }

      const jumpTarget = shouldLoopJump(liveSec, abLoopRef.current);
      if (jumpTarget !== null && !scrubbingRef.current) {
        seekLockRef.current = { target: jumpTarget, setAt: Date.now(), until: Date.now() + 1400 };
        fallbackBaseOffsetRef.current = jumpTarget;
        fallbackStartedAtRef.current = Date.now();
        setCurrentTime(jumpTarget);
        if (p && playerReadyRef.current && typeof p.seekTo === 'function') {
          try {
            p.seekTo(jumpTarget, true);
          } catch {}
        }
      }

      tickCount += 1;
      if (tickCount % 6 === 0 && liveSec > 0 && !scrubbingRef.current) {
        setState(prev => updateStudyTubePosition(prev, activeVideo.youtubeId, liveSec));
      }
    }, 350);

    return () => window.clearInterval(interval);
  }, [open, activeVideo?.youtubeId, getLivePlayerTime]);

  const handleTogglePlayPause = useCallback(() => {
    triggerUiClick();
    const p = playerRef.current;
    const cur = getLivePlayerTime();
    if (isPlayingRef.current) {
      fallbackBaseOffsetRef.current = cur;
      setIsPlaying(false);
      flashHud('Paused');
      if (p && playerReadyRef.current && typeof p.pauseVideo === 'function') {
        try {
          p.pauseVideo();
        } catch {}
      }
    } else {
      fallbackBaseOffsetRef.current = cur;
      fallbackStartedAtRef.current = Date.now();
      setIsPlaying(true);
      flashHud('Playing');
      if (p && playerReadyRef.current && typeof p.playVideo === 'function') {
        try {
          p.playVideo();
        } catch {}
      }
    }
  }, [triggerUiClick, getLivePlayerTime, flashHud]);

  const seekToAbsolute = useCallback(
    (targetSeconds: number, autoPlay = false, labelHint?: string) => {
      const clamped = Math.max(0, Math.min(effectiveDuration, Math.floor(targetSeconds)));
      seekLockRef.current = { target: clamped, setAt: Date.now(), until: Date.now() + 1500 };
      fallbackBaseOffsetRef.current = clamped;
      fallbackStartedAtRef.current = Date.now();
      setCurrentTime(clamped);

      const p = playerRef.current;
      if (p && playerReadyRef.current && typeof p.seekTo === 'function') {
        try {
          p.seekTo(clamped, true);
          if (autoPlay && typeof p.playVideo === 'function') {
            p.playVideo();
            setIsPlaying(true);
          }
        } catch {}
      } else if (autoPlay) {
        setIsPlaying(true);
      }

      if (activeVideo?.youtubeId) {
        setState(prev => updateStudyTubePosition(prev, activeVideo.youtubeId, clamped));
      }
      if (labelHint) flashHud(labelHint);
    },
    [effectiveDuration, activeVideo?.youtubeId, flashHud]
  );

  const handleSeekBy = useCallback(
    (deltaSec: number) => {
      triggerUiClick();
      const cur = getLivePlayerTime();
      const next = Math.max(0, cur + deltaSec);
      seekToAbsolute(next, false, deltaSec < 0 ? `${deltaSec}s` : `+${deltaSec}s`);
    },
    [triggerUiClick, getLivePlayerTime, seekToAbsolute]
  );

  const applySpeed = useCallback(
    (nextRate: number) => {
      triggerUiClick();
      const clean = snapRateToAvailable(nextRate, availableRates);
      const cur = getLivePlayerTime();
      fallbackBaseOffsetRef.current = cur;
      fallbackStartedAtRef.current = Date.now();
      if (activeVideo?.youtubeId) {
        setState(prev => setStudyItemPlaybackRate(prev, activeVideo.youtubeId, clean));
      }
      const p = playerRef.current;
      if (p && playerReadyRef.current && typeof p.setPlaybackRate === 'function') {
        try {
          p.setPlaybackRate(clean);
        } catch {}
      }
      flashHud(`${clean}x`);
    },
    [triggerUiClick, availableRates, getLivePlayerTime, activeVideo?.youtubeId, flashHud]
  );

  const handleVolumeChange = useCallback((nextVol: number) => {
    const clamped = clampPlayerVolume(nextVol);
    const nextMuted = clamped === 0;
    setState(prev => setStudyPlayerAudio(prev, { volume: clamped, muted: nextMuted }));
    const p = playerRef.current;
    if (p && playerReadyRef.current) {
      try {
        p.setVolume?.(clamped);
        if (nextMuted) p.mute?.();
        else p.unMute?.();
      } catch {}
    }
  }, []);

  const handleToggleMute = useCallback(() => {
    triggerUiClick();
    const nextMuted = !mutedRef.current;
    setState(prev => setStudyPlayerAudio(prev, { muted: nextMuted }));
    const p = playerRef.current;
    if (p && playerReadyRef.current) {
      try {
        if (nextMuted) p.mute?.();
        else {
          p.unMute?.();
          p.setVolume?.(volumeRef.current || 85);
        }
      } catch {}
    }
    flashHud(nextMuted ? 'Muted' : `Vol ${volumeRef.current}%`);
  }, [triggerUiClick, flashHud]);

  const handleToggleCaptions = useCallback(() => {
    triggerUiClick();
    const next = !captionsRef.current;
    setState(prev => setStudyPlayerCaptions(prev, next));
    if (playerRef.current && playerReadyRef.current) {
      applyCaptionsToPlayer(playerRef.current, next);
    }
    flashHud(next ? 'Captions On' : 'Captions Off');
  }, [triggerUiClick, flashHud]);

  const isFullscreenRef = useRef<boolean>(isFullscreen);
  isFullscreenRef.current = isFullscreen;

  const handleToggleFullscreen = useCallback(() => {
    triggerUiClick();
    const shell = playerShellRef.current;
    const next = !isFullscreenRef.current;
    clearFsIdleTimer();
    fsHudHoverRef.current = false;
    setFsControlsVisible(false);
    if (next) {
      setIsFullscreen(true);
      flashHud('Move mouse or touch for controls');
      try {
        const req = shell?.requestFullscreen || (shell as any)?.webkitRequestFullscreen;
        if (typeof req === 'function') {
          Promise.resolve(req.call(shell)).catch(() => {});
        }
      } catch {}
    } else {
      setIsFullscreen(false);
      try {
        if (document.fullscreenElement === shell || (document as any).webkitFullscreenElement === shell) {
          (document.exitFullscreen || (document as any).webkitExitFullscreen)?.call(document)?.catch?.(() => {});
        }
      } catch {}
    }
  }, [triggerUiClick, clearFsIdleTimer, flashHud]);

  const applyZoom = useCallback(
    (nextZoomRaw: number) => {
      const nextZoom = clampZoomScale(nextZoomRaw);
      setZoom(nextZoom);
      const rect = stageBoxRef.current?.getBoundingClientRect();
      setPan(prev =>
        clampPanOffset(prev, nextZoom, {
          width: rect?.width || 640,
          height: rect?.height || 360,
        })
      );
      flashHud(nextZoom === 1 ? 'Zoom 1.0x' : `Zoom ${nextZoom}x`);
    },
    [flashHud]
  );

  const handleCycleAbLoop = useCallback(() => {
    triggerUiClick();
    const cur = getLivePlayerTime();
    setAbLoop(prev => {
      if (prev.aSeconds === null) {
        flashHud(`Loop A: ${formatStudyTime(cur)}`);
        onToast(`Loop start A set at ${formatStudyTime(cur)} — click again for B`);
        return { aSeconds: cur, bSeconds: null, active: false };
      }
      if (prev.bSeconds === null) {
        const a = Math.min(prev.aSeconds, cur);
        const b = Math.max(prev.aSeconds, cur);
        if (b <= a + 1) {
          onToast('Move forward at least 2 seconds before setting Loop B.', 'err');
          return prev;
        }
        const normalized = normalizeAbLoop({ aSeconds: a, bSeconds: b, active: true });
        flashHud(`Loop ${formatStudyTime(a)}–${formatStudyTime(b)}`);
        onToast(`Looping ${formatStudyTime(a)} → ${formatStudyTime(b)}`);
        return normalized;
      }
      flashHud('Loop Cleared');
      return { aSeconds: null, bSeconds: null, active: false };
    });
  }, [triggerUiClick, getLivePlayerTime, flashHud, onToast]);

  const handleAddBookmarkSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeVideo?.youtubeId) return;
    const cur = getLivePlayerTime();
    const clean = bookmarkNote.trim();
    if (!clean) {
      onToast('Enter a short label for this timestamp bookmark (e.g. Exam formula).', 'err');
      bookmarkInputRef.current?.focus();
      return;
    }
    triggerUiClick();
    const res = addStudyBookmark(state, activeVideo.youtubeId, cur, clean);
    if (!res.added) return;
    setState(res.state);
    setBookmarkNote('');
    flashHud(`Saved @ ${formatStudyTime(cur)}`);
    onToast(`Bookmarked ${formatStudyTime(cur)} — ${clean}`);
  };

  const handleQuickBookmark = useCallback(() => {
    if (!activeVideo?.youtubeId) return;
    triggerUiClick();
    const cur = getLivePlayerTime();
    const label = bookmarkNote.trim() || createDefaultBookmarkLabel(cur);
    const res = addStudyBookmark(state, activeVideo.youtubeId, cur, label);
    if (!res.added) return;
    setState(res.state);
    setBookmarkNote('');
    flashHud(`Pinned ${formatStudyTime(cur)}`);
    onToast(`Pinned ${formatStudyTime(cur)} — ${label}`);
  }, [activeVideo?.youtubeId, triggerUiClick, getLivePlayerTime, bookmarkNote, state, flashHud, onToast]);

  const handleJumpBookmark = (bm: StudyBookmark) => {
    triggerUiClick();
    seekToAbsolute(bm.timeSeconds, true, `${formatStudyTime(bm.timeSeconds)} · ${bm.label.slice(0, 18)}`);
  };

  const handleDeleteBookmark = (bookmarkId: string) => {
    if (!activeVideo?.youtubeId) return;
    triggerUiClick();
    setState(prev => removeStudyBookmark(prev, activeVideo.youtubeId, bookmarkId));
  };

  const handleSendBookmarkToNotes = (bm: StudyBookmark) => {
    if (!onAppendToNotes || !activeVideo?.youtubeId) return;
    triggerUiClick();
    const line = formatBookmarkNoteLine(activeVideo.title, activeVideo.youtubeId, bm.timeSeconds, bm.label);
    onAppendToNotes(line);
    onToast('Lecture timestamp copied into Notes');
  };

  // Focused keyboard shortcuts (J / K / L / Space / M / C / F / B / [ ] / + - 0 / Arrows)
  useEffect(() => {
    if (!open || !isFocused) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase() || '';
      if (['input', 'textarea', 'select'].includes(tag) || target?.isContentEditable) {
        return;
      }

      const k = e.key.toLowerCase();
      if (k === 'k' || (k === ' ' && tag !== 'button' && tag !== 'a')) {
        e.preventDefault();
        handleTogglePlayPause();
      } else if (k === 'j') {
        e.preventDefault();
        handleSeekBy(-10);
      } else if (k === 'l') {
        e.preventDefault();
        handleSeekBy(10);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSeekBy(-5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSeekBy(5);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleVolumeChange(volumeRef.current + 10);
        flashHud(`Vol ${clampPlayerVolume(volumeRef.current + 10)}%`);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleVolumeChange(volumeRef.current - 10);
        flashHud(`Vol ${clampPlayerVolume(volumeRef.current - 10)}%`);
      } else if (k === 'm') {
        e.preventDefault();
        handleToggleMute();
      } else if (k === 'c') {
        e.preventDefault();
        handleToggleCaptions();
      } else if (k === 'f') {
        e.preventDefault();
        handleToggleFullscreen();
      } else if (k === '[') {
        e.preventDefault();
        applySpeed(stepPlaybackRate(speedRef.current, -0.25));
      } else if (k === ']') {
        e.preventDefault();
        applySpeed(stepPlaybackRate(speedRef.current, 0.25));
      } else if (k === 'b' && e.shiftKey) {
        e.preventDefault();
        bookmarkInputRef.current?.focus();
      } else if (k === 'b') {
        e.preventDefault();
        handleQuickBookmark();
      } else if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        applyZoom(stepZoomScale(zoom, 0.25));
      } else if (e.key === '-') {
        e.preventDefault();
        applyZoom(stepZoomScale(zoom, -0.25));
      } else if (k === '0') {
        e.preventDefault();
        applyZoom(1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    open,
    isFocused,
    zoom,
    handleTogglePlayPause,
    handleSeekBy,
    handleVolumeChange,
    handleToggleMute,
    handleToggleCaptions,
    handleToggleFullscreen,
    applySpeed,
    handleQuickBookmark,
    applyZoom,
    flashHud,
  ]);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const wasFsHidden = isFullscreenRef.current && !fsControlsVisibleRef.current;
    if (isFullscreenRef.current) {
      wakeFsControls();
    }
    panDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
      moved: false,
      wokeFsControls: wasFsHidden && e.pointerType === 'touch',
    };
    if (zoom > 1) {
      setIsPanning(true);
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 4) {
      drag.moved = true;
    }
    if (zoom > 1 && drag.moved) {
      const rect = stageBoxRef.current?.getBoundingClientRect();
      setPan(
        clampPanOffset(
          { x: drag.originX + dx, y: drag.originY + dy },
          zoom,
          { width: rect?.width || 640, height: rect?.height || 360 }
        )
      );
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    panDragRef.current = null;
    setIsPanning(false);
    if (!drag || drag.moved) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const side: 'left' | 'center' | 'right' = relX < 0.3 ? 'left' : relX > 0.7 ? 'right' : 'center';
    const now = Date.now();
    const prevTap = lastStageTapRef.current;

    if (prevTap && now - prevTap.at < 280 && prevTap.side === side && side !== 'center') {
      lastStageTapRef.current = null;
      handleSeekBy(side === 'left' ? -10 : 10);
      return;
    }

    lastStageTapRef.current = { at: now, side };
    // On mobile fullscreen, first tap reveals HUD without unexpectedly pausing playback
    if (drag.wokeFsControls) {
      return;
    }
    handleTogglePlayPause();
  };

  // Smooth pointer-captured scrubber handlers
  const computeHoverMeta = (clientX: number) => {
    const track = scrubTrackRef.current;
    if (!track) return null;
    const rect = track.getBoundingClientRect();
    const sec = computeScrubSecondsFromPointer(clientX, rect.left, rect.width, effectiveDuration);
    const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
    return { sec, pct };
  };

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    scrubbingRef.current = true;
    if (isFullscreenRef.current) wakeFsControls();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const meta = computeHoverMeta(e.clientX);
    if (meta) {
      setScrubPreviewSec(meta.sec);
      setHoverScrub(meta);
    }
  };

  const handleScrubPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const meta = computeHoverMeta(e.clientX);
    if (!meta) return;
    setHoverScrub(meta);
    if (scrubbingRef.current) {
      setScrubPreviewSec(meta.sec);
    }
  };

  const commitScrubAtPointer = (e: React.PointerEvent<HTMLDivElement>, releaseCapture: boolean) => {
    if (!scrubbingRef.current) return;
    if (releaseCapture) {
      try {
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      } catch {}
    }
    scrubbingRef.current = false;
    const meta = computeHoverMeta(e.clientX);
    const target = meta ? meta.sec : scrubPreviewSec;
    setScrubPreviewSec(null);
    if (typeof target === 'number') {
      seekToAbsolute(target, false);
    }
    if (isFullscreenRef.current) scheduleFsHide();
  };

  const handleScrubKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      seekToAbsolute(Math.max(0, currentTime - 5), false, '-5s');
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      seekToAbsolute(Math.min(effectiveDuration, currentTime + 5), false, '+5s');
    } else if (e.key === 'Home') {
      e.preventDefault();
      seekToAbsolute(0, false);
    } else if (e.key === 'End') {
      e.preventDefault();
      seekToAbsolute(effectiveDuration, false);
    }
  };

  const handleSelectVideo = useCallback(
    (youtubeId: string) => {
      triggerUiClick();
      const liveSec = getLivePlayerTime();
      setState(prev => {
        const saved = prev.currentId ? updateStudyTubePosition(prev, prev.currentId, liveSec) : prev;
        return { ...saved, currentId: youtubeId };
      });
    },
    [triggerUiClick, getLivePlayerTime]
  );

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const detectedInputYtId = useMemo(() => extractYouTubeId(urlInput), [urlInput]);

  const handleClearSearchResults = useCallback(() => {
    searchAbortRef.current?.abort();
    setIsSearching(false);
    setSearchResults(null);
    setSearchError(null);
    setLastSearchedQuery('');
  }, []);

  const handlePlaySearchResult = useCallback(
    (item: YouTubeSearchResult) => {
      triggerUiClick();
      const liveSec = getLivePlayerTime();
      setState(prev => {
        const saved = prev.currentId ? updateStudyTubePosition(prev, prev.currentId, liveSec) : prev;
        const res = upsertStudyTubeVideo(saved, item.youtubeId, Date.now(), {
          title: item.title,
          channel: item.channel,
          duration: item.duration,
        });
        return res.state;
      });
      setUrlInput('');
      handleClearSearchResults();
      onToast(`Playing "${item.title}"`);
    },
    [triggerUiClick, getLivePlayerTime, handleClearSearchResults, onToast]
  );

  const handleQueueSearchResult = useCallback(
    (item: YouTubeSearchResult) => {
      triggerUiClick();
      let wasExisting = false;
      setState(prev => {
        const res = upsertStudyTubeVideo(prev, item.youtubeId, Date.now(), {
          title: item.title,
          channel: item.channel,
          duration: item.duration,
          keepCurrent: true,
        });
        wasExisting = res.reused;
        return res.state;
      });
      onToast(wasExisting ? 'Already in your StudyTube queue' : 'Added to StudyTube queue');
    },
    [triggerUiClick, onToast]
  );

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = urlInput.trim();
    if (!raw) {
      onToast('Search YouTube or paste a link / 11-character video ID.', 'err');
      return;
    }

    const ytId = extractYouTubeId(raw);
    if (ytId) {
      triggerUiClick();
      const result = upsertStudyTubeVideo(state, raw);
      if (!result.added) return;

      setState(result.state);
      setUrlInput('');
      handleClearSearchResults();
      onToast(result.reused ? 'Resumed video from your StudyTube queue' : 'Added video to StudyTube');

      void fetchYouTubeOembed(ytId).then(meta => {
        if (meta.title || meta.channel) {
          setState(prev => updateStudyTubeMetadata(prev, ytId, meta));
        }
      });
      return;
    }

    triggerUiClick();
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setIsSearching(true);
    setSearchError(null);
    setLastSearchedQuery(raw);

    try {
      const res = await fetch(
        `/api/youtube/search?scope=study&maxResults=8&q=${encodeURIComponent(raw)}`,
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
        setSearchError(typeof data.error === 'string' ? data.error : 'YouTube search failed.');
        setSearchResults([]);
        return;
      }

      setSearchResults(sanitizeYouTubeSearchResults(data.results));
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setSearchError('Could not reach YouTube search right now. Try pasting a video link instead.');
      setSearchResults([]);
    } finally {
      if (!controller.signal.aborted) {
        setIsSearching(false);
      }
    }
  };

  const handleTogglePin = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    triggerUiClick();
    setState(prev => togglePinStudyTubeItem(prev, id));
  };

  const handleDeleteItem = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    triggerUiClick();
    setState(prev => removeStudyTubeItem(prev, id));
  };

  const filteredItems = filterStudyTubeItems(state.items, activeTab, urlInput);
  const shownTime = scrubPreviewSec !== null ? scrubPreviewSec : currentTime;
  const progressPct = Math.min(100, Math.max(0, (shownTime / effectiveDuration) * 100));

  if (!open) return null;

  const renderScrubTrack = () => (
    <div
      ref={scrubTrackRef}
      role="slider"
      tabIndex={0}
      aria-label="Seek video timeline"
      aria-valuemin={0}
      aria-valuemax={effectiveDuration}
      aria-valuenow={shownTime}
      aria-valuetext={formatStudyTime(shownTime)}
      data-testid="studyTubeScrubTrack"
      onPointerDown={handleScrubPointerDown}
      onPointerMove={handleScrubPointerMove}
      onPointerUp={e => commitScrubAtPointer(e, true)}
      onPointerCancel={e => commitScrubAtPointer(e, true)}
      onPointerLeave={() => {
        if (!scrubbingRef.current) setHoverScrub(null);
      }}
      onKeyDown={handleScrubKeyDown}
      className="relative h-6 flex items-center group cursor-pointer touch-none select-none focus:outline-none"
    >
      {/* Floating Hover / Scrub Timestamp Tooltip */}
      {hoverScrub && (
        <div
          data-testid="studyTubeScrubTooltip"
          style={{ left: `${hoverScrub.pct}%` }}
          className="pointer-events-none absolute -top-7 -translate-x-1/2 z-30 px-1.5 py-0.5 rounded bg-black/90 border border-white/15 text-[10.5px] font-mono tabular-nums font-semibold text-white shadow-md whitespace-nowrap"
        >
          {formatStudyTime(hoverScrub.sec)}
        </div>
      )}

      {/* Track Bar */}
      <div className="w-full h-1.5 group-hover:h-2 rounded-full bg-white/15 overflow-hidden relative transition-[height] duration-100">
        {/* A-B Loop Range Bracket */}
        {abLoop.aSeconds !== null && abLoop.bSeconds !== null && (
          <div
            className="absolute top-0 bottom-0 bg-emerald-400/50"
            style={{
              left: `${Math.min(100, (abLoop.aSeconds / effectiveDuration) * 100)}%`,
              width: `${Math.max(1, ((abLoop.bSeconds - abLoop.aSeconds) / effectiveDuration) * 100)}%`,
            }}
          />
        )}
        {/* Played progress fill */}
        <div
          className={`h-full bg-[var(--accent)] ${scrubPreviewSec !== null ? 'transition-none' : 'transition-[width] duration-75'}`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Visible Scrubber Thumb Dot */}
      <div
        aria-hidden="true"
        style={{ left: `${progressPct}%` }}
        className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white border-2 border-[var(--accent)] shadow-[0_1px_6px_rgba(0,0,0,0.65)] transition-transform ${
          scrubPreviewSec !== null ? 'scale-125' : 'scale-90 group-hover:scale-110'
        }`}
      />

      {/* Clickable Timeline Bookmark Pins */}
      {bookmarks.map(bm => {
        const leftPct = Math.min(99, Math.max(1, (bm.timeSeconds / effectiveDuration) * 100));
        return (
          <button
            key={bm.id}
            type="button"
            onPointerDown={e => e.stopPropagation()}
            onClick={e => {
              e.stopPropagation();
              handleJumpBookmark(bm);
            }}
            title={`${formatStudyTime(bm.timeSeconds)} — ${bm.label}`}
            aria-label={`Jump to bookmark ${formatStudyTime(bm.timeSeconds)}: ${bm.label}`}
            style={{ left: `${leftPct}%` }}
            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 w-2.5 h-3.5 rounded-sm bg-amber-300 hover:bg-amber-200 hover:scale-125 border border-black/60 shadow transition-transform"
          />
        );
      })}
    </div>
  );

  const renderControlBar = (inFullscreen: boolean) => (
    <div
      className={`flex flex-col gap-2 px-2.5 py-2 rounded-xl border shrink-0 ${
        inFullscreen
          ? 'bg-black/75 backdrop-blur-md border-white/15'
          : 'bg-white/[0.045] border-white/10'
      }`}
      data-testid="studyTubeControlBar"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Left Cluster: Play/Pause + ±10s + Mute/Volume */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            data-testid="studyTubePlayPauseBtn"
            onClick={handleTogglePlayPause}
            aria-label={isPlaying ? 'Pause video (K)' : 'Play video (K)'}
            title={isPlaying ? 'Pause (K / Space)' : 'Play (K / Space)'}
            className="h-10 md:h-8 px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold text-xs inline-flex items-center gap-1.5 hover:brightness-110 active:scale-95 transition-all whitespace-nowrap shrink-0 [&>svg]:w-3.5 [&>svg]:h-3.5"
          >
            <Icon name={isPlaying ? 'pause' : 'play'} />
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            data-testid="studyTubeSeekBack"
            onClick={() => handleSeekBy(-10)}
            title="Rewind 10 seconds (J)"
            aria-label="Rewind 10 seconds"
            className="h-10 md:h-8 px-2.5 rounded-lg text-xs font-semibold tabular-nums bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-white/85 hover:text-white transition-all whitespace-nowrap shrink-0"
          >
            -10s
          </button>
          <button
            type="button"
            data-testid="studyTubeSeekFwd"
            onClick={() => handleSeekBy(10)}
            title="Skip forward 10 seconds (L)"
            aria-label="Skip forward 10 seconds"
            className="h-10 md:h-8 px-2.5 rounded-lg text-xs font-semibold tabular-nums bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-white/85 hover:text-white transition-all whitespace-nowrap shrink-0"
          >
            +10s
          </button>

          {/* Volume + Mute */}
          <div className="flex items-center gap-1.5 pl-1">
            <button
              type="button"
              data-testid="studyTubeMuteBtn"
              onClick={handleToggleMute}
              aria-label={muted ? 'Unmute video (M)' : 'Mute video (M)'}
              aria-pressed={muted}
              title={muted ? 'Unmute (M)' : 'Mute (M)'}
              className={`w-10 h-10 md:w-8 md:h-8 rounded-lg flex items-center justify-center border transition-colors shrink-0 [&>svg]:w-4 [&>svg]:h-4 md:[&>svg]:w-3.5 md:[&>svg]:h-3.5 ${
                muted
                  ? 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                  : 'bg-white/[0.06] border-white/10 text-white/80 hover:text-white hover:bg-white/[0.14]'
              }`}
            >
              <Icon name={muted || volume === 0 ? 'volumeMute' : 'volume'} />
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={muted ? 0 : volume}
              onChange={e => handleVolumeChange(Number(e.target.value))}
              aria-label="StudyTube volume"
              data-testid="studyTubeVolumeSlider"
              style={{ '--p': `${muted ? 0 : volume}%` } as React.CSSProperties}
              className="music-range !w-16 sm:!w-20"
            />
          </div>
        </div>

        {/* Right Cluster: Speed, Zoom, CC, A-B Loop, Fullscreen, Shortcuts */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            data-testid="studyTubeSpeedToggle"
            aria-expanded={speedMenuOpen}
            onClick={() => {
              triggerUiClick();
              setSpeedMenuOpen(prev => !prev);
              setZoomMenuOpen(false);
            }}
            title="Playback speed controls ([ / ])"
            className={`h-10 md:h-8 px-2.5 rounded-lg text-xs font-mono font-semibold tabular-nums border transition-all whitespace-nowrap shrink-0 ${
              speedMenuOpen || speed !== 1
                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-white'
                : 'bg-white/[0.06] border-white/10 text-white/85 hover:bg-white/[0.14]'
            }`}
          >
            {speed}x
          </button>

          <button
            type="button"
            data-testid="studyTubeZoomToggle"
            aria-expanded={zoomMenuOpen}
            onClick={() => {
              triggerUiClick();
              setZoomMenuOpen(prev => !prev);
              setSpeedMenuOpen(false);
            }}
            title="Zoom video frame (+/-)"
            className={`h-10 md:h-8 px-2.5 rounded-lg text-xs font-mono font-semibold tabular-nums border inline-flex items-center gap-1 transition-all whitespace-nowrap shrink-0 [&>svg]:w-3.5 [&>svg]:h-3.5 ${
              zoomMenuOpen || zoom > 1
                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-white'
                : 'bg-white/[0.06] border-white/10 text-white/85 hover:bg-white/[0.14]'
            }`}
          >
            <Icon name="zoomIn" />
            <span>{zoom.toFixed(2).replace(/\.00$/, '.0')}x</span>
          </button>

          <button
            type="button"
            data-testid="studyTubeCaptionsBtn"
            onClick={handleToggleCaptions}
            aria-pressed={captionsEnabled}
            aria-label={captionsEnabled ? 'Turn off captions (C)' : 'Turn on captions (C)'}
            title={captionsEnabled ? 'Captions On (C)' : 'Captions Off (C)'}
            className={`h-10 md:h-8 px-2.5 rounded-lg text-[11px] font-mono font-bold tracking-wide border transition-all whitespace-nowrap shrink-0 ${
              captionsEnabled
                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-white shadow-sm'
                : 'bg-white/[0.06] border-white/10 text-white/75 hover:text-white hover:bg-white/[0.14]'
            }`}
          >
            CC
          </button>

          <button
            type="button"
            data-testid="studyTubeAbLoopBtn"
            onClick={handleCycleAbLoop}
            aria-pressed={abLoop.active}
            title="A-B Loop segment for tough explanations"
            className={`h-10 md:h-8 px-2.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1 transition-all whitespace-nowrap shrink-0 [&>svg]:w-3.5 [&>svg]:h-3.5 ${
              abLoop.active
                ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                : abLoop.aSeconds !== null
                ? 'bg-amber-400/20 border-amber-300/45 text-amber-200'
                : 'bg-white/[0.06] border-white/10 text-white/80 hover:bg-white/[0.14]'
            }`}
          >
            <Icon name="repeat" />
            <span>
              {abLoop.active ? 'Loop On' : abLoop.aSeconds !== null ? 'Set B' : 'A-B'}
            </span>
          </button>

          <button
            type="button"
            data-testid="studyTubeFullscreenBtn"
            onClick={handleToggleFullscreen}
            aria-pressed={isFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen (F)' : 'Enter fullscreen (F)'}
            title={isFullscreen ? 'Exit Fullscreen (F / Esc)' : 'Fullscreen Player (F)'}
            className={`w-10 h-10 md:w-8 md:h-8 rounded-lg flex items-center justify-center border transition-all shrink-0 [&>svg]:w-3.5 [&>svg]:h-3.5 ${
              isFullscreen
                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-white'
                : 'bg-white/[0.06] border-white/10 text-white/80 hover:text-white hover:bg-white/[0.14]'
            }`}
          >
            <Icon name={isFullscreen ? 'compress' : 'expand'} />
          </button>

          {!inFullscreen && (
            <button
              type="button"
              onClick={() => setShowShortcuts(prev => !prev)}
              aria-expanded={showShortcuts}
              aria-label="Toggle keyboard shortcuts guide"
              title="Keyboard shortcuts"
              className={`w-10 h-10 md:w-8 md:h-8 rounded-lg text-xs font-bold border transition-colors shrink-0 ${
                showShortcuts
                  ? 'bg-white/18 border-white/30 text-white'
                  : 'bg-white/[0.05] border-white/10 text-white/60 hover:text-white hover:bg-white/[0.12]'
              }`}
            >
              ?
            </button>
          )}
        </div>
      </div>

      {/* Expandable Pro Speed Control Deck */}
      {speedMenuOpen && (
        <div
          className="pt-2 border-t border-white/10 flex flex-col gap-2"
          data-testid="studyTubeSpeedPanel"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1 flex-wrap" role="group" aria-label="Playback speed presets">
              {STUDY_SPEED_PRESETS.map(s => {
                const active = Math.abs(speed - s) < 0.01;
                return (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={active}
                    data-testid={`studyTubeSpeed-${s}`}
                    onClick={() => applySpeed(s)}
                    className={`h-8 md:h-7 px-2.5 rounded-lg text-xs font-mono font-semibold tabular-nums transition-all whitespace-nowrap ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-sm'
                        : 'bg-white/[0.05] text-white/75 hover:bg-white/[0.12] hover:text-white border border-white/10'
                    }`}
                  >
                    {s}x
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="studyTubeSpeedSlower"
                onClick={() => applySpeed(stepPlaybackRate(speed, -0.25))}
                aria-label="Decrease playback speed"
                className="h-8 md:h-7 px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-xs font-mono text-white/85"
              >
                -0.25
              </button>
              <button
                type="button"
                data-testid="studyTubeSpeedFaster"
                onClick={() => applySpeed(stepPlaybackRate(speed, 0.25))}
                aria-label="Increase playback speed"
                className="h-8 md:h-7 px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-xs font-mono text-white/85"
              >
                +0.25
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Expandable Zoom & Pan Control Deck */}
      {zoomMenuOpen && (
        <div
          className="pt-2 border-t border-white/10 flex items-center justify-between gap-2 flex-wrap"
          data-testid="studyTubeZoomPanel"
        >
          <div className="flex items-center gap-1 flex-wrap" role="group" aria-label="Video zoom presets">
            {STUDY_ZOOM_PRESETS.map(z => {
              const active = Math.abs(zoom - z) < 0.05;
              return (
                <button
                  key={z}
                  type="button"
                  aria-pressed={active}
                  data-testid={`studyTubeZoom-${z}`}
                  onClick={() => applyZoom(z)}
                  className={`h-8 md:h-7 px-2.5 rounded-lg text-xs font-mono font-semibold tabular-nums transition-all whitespace-nowrap ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-sm'
                      : 'bg-white/[0.05] text-white/75 hover:bg-white/[0.12] hover:text-white border border-white/10'
                  }`}
                >
                  {z}x
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="studyTubeZoomOutBtn"
              onClick={() => applyZoom(stepZoomScale(zoom, -0.25))}
              aria-label="Zoom out video"
              className="w-8 h-8 md:w-7 md:h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 flex items-center justify-center [&>svg]:w-3.5 [&>svg]:h-3.5"
            >
              <Icon name="zoomOut" />
            </button>
            <button
              type="button"
              data-testid="studyTubeZoomInBtn"
              onClick={() => applyZoom(stepZoomScale(zoom, 0.25))}
              aria-label="Zoom in video"
              className="w-8 h-8 md:w-7 md:h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 flex items-center justify-center [&>svg]:w-3.5 [&>svg]:h-3.5"
            >
              <Icon name="zoomIn" />
            </button>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Legend */}
      {showShortcuts && !inFullscreen && (
        <div className="pt-2 border-t border-white/10 text-[11px] text-white/65 flex flex-wrap gap-x-3 gap-y-1">
          <span><strong className="text-white/90 font-mono">K / Space</strong> Play/Pause</span>
          <span><strong className="text-white/90 font-mono">J / L</strong> -10s / +10s</span>
          <span><strong className="text-white/90 font-mono">← / →</strong> -5s / +5s</span>
          <span><strong className="text-white/90 font-mono">M</strong> Mute</span>
          <span><strong className="text-white/90 font-mono">C</strong> Captions</span>
          <span><strong className="text-white/90 font-mono">F</strong> Fullscreen</span>
          <span><strong className="text-white/90 font-mono">[ / ]</strong> Speed</span>
          <span><strong className="text-white/90 font-mono">+ / - / 0</strong> Zoom</span>
          <span><strong className="text-white/90 font-mono">B</strong> Quick Bookmark</span>
        </div>
      )}
    </div>
  );

  return (
    <div
      className="relative pop studytube-pop window-embedded flex flex-col h-full overflow-hidden p-3 md:p-3.5 gap-2.5 text-white"
      id="studyTubePopover"
      data-testid="studyTubeWindowContent"
      aria-label="StudyTube Focus Player"
    >
      {/* Unified YouTube Search & Direct Link Bar */}
      <form onSubmit={handleAddSubmit} className="flex items-center gap-2 shrink-0">
        <div className="relative flex-1 min-w-0 flex items-center">
          <span
            className="pointer-events-none absolute left-3 text-white/45 flex items-center [&>svg]:w-3.5 [&>svg]:h-3.5"
            aria-hidden="true"
          >
            <Icon name={detectedInputYtId ? 'link' : 'search'} />
          </span>
          <input
            type="text"
            placeholder="Search YouTube lectures or paste a link / ID..."
            aria-label="Search YouTube or paste link or video ID"
            value={urlInput}
            onChange={e => setUrlInput(e.target.value)}
            onKeyDown={e => {
              if (!e.ctrlKey && !e.metaKey && e.key.length === 1) triggerKeystroke();
            }}
            className="w-full h-9 pl-8 pr-8 rounded-xl bg-white/[0.05] border border-white/12 text-xs sm:text-[13px] text-white placeholder:text-white/40 focus:outline-none focus:border-[var(--accent-border)] focus:bg-white/[0.08] transition-colors"
            data-testid="studyTubeUrlInput"
          />
          {(urlInput || searchResults !== null || searchError !== null) && (
            <button
              type="button"
              onClick={() => {
                setUrlInput('');
                if (searchResults !== null || searchError !== null || isSearching) {
                  handleClearSearchResults();
                }
              }}
              aria-label="Clear search or YouTube link"
              className="absolute right-2 w-5 h-5 rounded-md flex items-center justify-center text-white/45 hover:text-white hover:bg-white/10 transition-colors [&>svg]:w-3 [&>svg]:h-3"
            >
              <Icon name="x" />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={isSearching && !detectedInputYtId}
          data-testid="studyTubeAddBtn"
          aria-label={detectedInputYtId ? 'Add YouTube link' : 'Search YouTube'}
          className="shrink-0 inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold hover:brightness-110 active:scale-95 disabled:opacity-60 transition-all shadow-sm whitespace-nowrap [&>svg]:w-3.5 [&>svg]:h-3.5"
        >
          <Icon name={detectedInputYtId ? 'plus' : 'search'} />
          <span>{detectedInputYtId ? 'Add' : isSearching ? 'Searching...' : 'Search'}</span>
        </button>
      </form>

      {/* Player Shell: Embedded 16:9 Window Stage OR Edge-to-Edge Fullscreen Theater */}
      <div
        ref={playerShellRef}
        data-testid="studyTubePlayerShell"
        data-studytube-fullscreen={isFullscreen ? 'true' : 'false'}
        data-fs-controls={isFullscreen ? (fsControlsVisible ? 'visible' : 'hidden') : undefined}
        onMouseMove={() => {
          if (isFullscreen) wakeFsControls();
        }}
        onTouchStart={() => {
          if (isFullscreen) wakeFsControls();
        }}
        className={
          isFullscreen
            ? `fixed inset-0 z-[9999] w-screen h-screen bg-black select-none overflow-hidden ${
                fsControlsVisible ? '' : 'cursor-none'
              }`
            : 'w-full rounded-xl overflow-hidden bg-black shrink-0 relative border border-white/12 shadow-[0_10px_26px_rgba(0,0,0,0.45)] group select-none flex items-center justify-center'
        }
      >
        {/* Fullscreen Top-Right Action Pill Bar (Auto-Hides on Idle, Appears on Mouse Move / Touch) */}
        {isFullscreen && (
          <div
            data-testid="studyTubeFullscreenHeader"
            onMouseEnter={() => {
              fsHudHoverRef.current = true;
              clearFsIdleTimer();
            }}
            onMouseLeave={() => {
              fsHudHoverRef.current = false;
              scheduleFsHide();
            }}
            onPointerDown={() => wakeFsControls()}
            className={`absolute top-3 right-4 z-30 flex items-center gap-2 px-2 py-1.5 rounded-xl bg-black/75 backdrop-blur-md border border-white/15 shadow-lg transition-all duration-200 ${
              fsControlsVisible
                ? 'opacity-100 translate-y-0 pointer-events-auto'
                : 'opacity-0 -translate-y-2 pointer-events-none'
            }`}
          >
            <button
              type="button"
              onClick={handleQuickBookmark}
              className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white whitespace-nowrap"
            >
              + Pin {formatStudyTime(shownTime)}
            </button>
            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-label="Exit fullscreen (Esc)"
              className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap [&>svg]:w-3.5 [&>svg]:h-3.5"
            >
              <Icon name="compress" />
              <span>Exit</span>
            </button>
          </div>
        )}

        {/* Zoomable & Pannable Video Stage */}
        <div
          ref={stageBoxRef}
          className={
            isFullscreen
              ? 'w-full h-full relative overflow-hidden flex items-center justify-center'
              : 'w-full flex items-center justify-center'
          }
          data-testid="studyTubeVideoWrap"
        >
          <div
            className={`aspect-video relative overflow-hidden ${
              isFullscreen ? 'w-full h-full max-h-screen max-w-[calc(100vh*16/9)]' : 'w-full max-w-[520px]'
            }`}
          >
            {activeVideo ? (
              <>
                <div
                  className={`w-full h-full will-change-transform ${
                    isPanning ? 'transition-none' : 'transition-transform duration-150 ease-out'
                  }`}
                  style={{
                    transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                    transformOrigin: 'center center',
                  }}
                >
                  {useFallbackIframe ? (
                    <iframe
                      key={activeVideo.youtubeId}
                      src={`https://www.youtube-nocookie.com/embed/${activeVideo.youtubeId}?controls=0&disablekb=1&fs=0&iv_load_policy=3&enablejsapi=1&rel=0&modestbranding=1&playsinline=1&cc_load_policy=${captionsEnabled ? 1 : 0}&cc_lang_pref=en`}
                      title={activeVideo.title}
                      className="w-full h-full border-0 block"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  ) : (
                    <div
                      ref={playerHostRef}
                      data-testid="studyTubeYtHost"
                      className="w-full h-full pointer-events-none select-none [&>iframe]:w-full [&>iframe]:h-full [&>iframe]:border-0 [&>iframe]:block [&>iframe]:pointer-events-none"
                    />
                  )}
                </div>

                {/* Isolated Interactive Stage Overlay: blocks YT hover chrome + supports tap Play/Pause, double-tap seek, & drag-to-pan */}
                {!useFallbackIframe && (
                  <div
                    role="application"
                    aria-label="StudyTube video stage: click to play or pause, drag when zoomed to pan"
                    data-testid="studyTubeStageOverlay"
                    onPointerDown={handleStagePointerDown}
                    onPointerMove={handleStagePointerMove}
                    onPointerUp={handleStagePointerUp}
                    onWheel={e => {
                      if (e.ctrlKey || e.metaKey || zoom > 1) {
                        e.preventDefault();
                        applyZoom(stepZoomScale(zoom, e.deltaY < 0 ? 0.25 : -0.25));
                      }
                    }}
                    className={`absolute inset-0 z-10 pointer-events-auto ${
                      isFullscreen && !fsControlsVisible
                        ? 'cursor-none'
                        : zoom > 1
                        ? isPanning
                          ? 'cursor-grabbing'
                          : 'cursor-grab'
                        : 'cursor-pointer'
                    }`}
                  />
                )}

                {/* Zoom Status & Quick Reset Badge */}
                {zoom > 1 && (!isFullscreen || fsControlsVisible) && (
                  <div
                    className={`absolute right-2.5 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/80 backdrop-blur-md border border-white/15 text-[11px] text-white/90 shadow-md ${
                      isFullscreen ? 'top-16' : 'top-2.5'
                    }`}
                  >
                    <span className="font-mono tabular-nums font-semibold">
                      {zoom.toFixed(2).replace(/\.00$/, '.0')}x
                    </span>
                    <span className="text-white/50 hidden sm:inline">· Drag to pan</span>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        applyZoom(1);
                      }}
                      data-testid="studyTubeZoomResetOverlay"
                      className="ml-1 px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25 text-[10.5px] font-semibold text-white transition-colors whitespace-nowrap"
                    >
                      Reset
                    </button>
                  </div>
                )}

                {/* Transient Center Feedback Indicator */}
                {hudFeedback && (
                  <div
                    key={hudFeedback.id}
                    className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
                  >
                    <div className="px-3.5 py-1.5 rounded-xl bg-black/80 backdrop-blur-md border border-white/15 text-xs font-semibold text-white shadow-lg">
                      {hudFeedback.text}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="w-full h-full flex items-center justify-center text-xs text-white/50">
                No video selected
              </div>
            )}
          </div>
        </div>

        {/* Fullscreen Bottom Scrub + Transport HUD (Auto-Hides on Idle, Appears on Mouse Move / Touch) */}
        {isFullscreen && (
          <div
            onMouseEnter={() => {
              fsHudHoverRef.current = true;
              clearFsIdleTimer();
            }}
            onMouseLeave={() => {
              fsHudHoverRef.current = false;
              scheduleFsHide();
            }}
            onPointerDown={() => wakeFsControls()}
            className={`absolute bottom-0 inset-x-0 z-30 px-4 pb-3 pt-6 bg-gradient-to-t from-black/92 via-black/75 to-transparent flex flex-col gap-2 transition-all duration-200 ${
              fsControlsVisible
                ? 'opacity-100 translate-y-0 pointer-events-auto'
                : 'opacity-0 translate-y-2 pointer-events-none'
            }`}
            data-testid="studyTubeScrubber"
          >
            {renderScrubTrack()}
            <div className="flex items-center justify-between gap-3 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="text-xs font-mono font-medium text-white/85 tabular-nums whitespace-nowrap shrink-0"
                  data-testid="studyTubeTimestamp"
                >
                  {formatStudyTime(shownTime)} / {formatStudyTime(effectiveDuration)}
                </span>
                <span className="text-xs font-medium text-white/75 truncate hidden sm:inline">
                  {activeVideo?.title || 'StudyTube'}
                </span>
                {abLoop.aSeconds !== null && (
                  <span className="text-[11px] text-emerald-300 whitespace-nowrap shrink-0">
                    Loop {formatStudyTime(abLoop.aSeconds)}
                    {abLoop.bSeconds !== null ? `–${formatStudyTime(abLoop.bSeconds)}` : '–?'}
                  </span>
                )}
              </div>
              <span className="text-[11px] text-white/45 hidden md:inline whitespace-nowrap shrink-0">
                Space Play · J/L ±10s · C Captions · Esc Exit
              </span>
            </div>
            {renderControlBar(true)}
          </div>
        )}
      </div>

      {/* Normal Mode Scrub Timeline + Metadata + Transport Bar */}
      {!isFullscreen && (
        <>
          <div className="flex flex-col gap-1.5 px-0.5 shrink-0" data-testid="studyTubeScrubber">
            {renderScrubTrack()}

            {/* Metadata + Tabular Time Readout */}
            <div className="flex items-center justify-between gap-3 min-w-0">
              <div className="min-w-0 flex-1">
                <h3 className="text-[13.5px] font-semibold text-white truncate leading-snug">
                  {activeVideo?.title || 'Select a lecture'}
                </h3>
                <p className="text-[11.5px] text-white/55 truncate">
                  {activeVideo?.channel || 'StudyTube'}
                  {activeVideo?.duration ? ` · ${activeVideo.duration}` : ''}
                  {abLoop.aSeconds !== null && (
                    <span className="text-emerald-300">
                      {' '}
                      · Loop {formatStudyTime(abLoop.aSeconds)}
                      {abLoop.bSeconds !== null ? `–${formatStudyTime(abLoop.bSeconds)}` : '–?'}
                    </span>
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span
                  className="text-[11.5px] font-mono font-medium text-white/80 tabular-nums whitespace-nowrap"
                  data-testid="studyTubeTimestamp"
                >
                  {formatStudyTime(shownTime)} / {formatStudyTime(effectiveDuration)}
                </span>
                {activeVideo?.youtubeId && (
                  <a
                    href={`https://www.youtube.com/watch?v=${activeVideo.youtubeId}&t=${shownTime}s`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open video on YouTube"
                    aria-label="Open video on YouTube"
                    className="w-8 h-8 md:w-7 md:h-7 rounded-lg flex items-center justify-center bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 text-white/65 hover:text-white transition-colors [&>svg]:w-3.5 [&>svg]:h-3.5"
                  >
                    <Icon name="external" />
                  </a>
                )}
              </div>
            </div>
          </div>

          {renderControlBar(false)}
        </>
      )}

      {/* YouTube Search Results Drawer Overlay (below Search Bar; keeps player mounted underneath) */}
      {!isFullscreen && (isSearching || searchResults !== null || searchError !== null) && (
        <section
          aria-label="YouTube Search Results"
          data-testid="studyTubeSearchResults"
          className="absolute left-3 right-3 md:left-3.5 md:right-3.5 top-[58px] bottom-3 z-40 flex flex-col gap-2.5 p-3 rounded-xl bg-[#0e101c]/95 backdrop-blur-xl border border-white/15 shadow-[0_20px_48px_rgba(0,0,0,0.72)] overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 shrink-0 pb-2 border-b border-white/10">
            <div className="flex items-center gap-1.5 min-w-0 text-xs font-semibold text-white [&>svg]:w-3.5 [&>svg]:h-3.5 [&>svg]:text-[var(--accent)]">
              <Icon name="search" />
              <span className="truncate">
                {lastSearchedQuery ? `YouTube results for “${lastSearchedQuery}”` : 'YouTube Search'}
              </span>
              {searchResults && searchConfigured !== false && (
                <span className="text-white/55 font-mono tabular-nums font-normal shrink-0">
                  ({searchResults.length})
                </span>
              )}
            </div>
            <button
              type="button"
              data-testid="studyTubeSearchCloseBtn"
              onClick={handleClearSearchResults}
              aria-label="Close YouTube search results"
              className="h-7 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white/85 hover:text-white transition-colors shrink-0"
            >
              Close
            </button>
          </div>

          {isSearching ? (
            <div className="flex-1 flex items-center justify-center text-xs text-white/70">
              Searching YouTube...
            </div>
          ) : searchConfigured === false ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3 py-3 rounded-xl bg-white/[0.04] border border-white/10 text-xs">
              <div className="min-w-0">
                <p className="font-semibold text-white/95">In-app YouTube search needs a server key</p>
                <p className="text-[11px] text-white/65 mt-1 leading-relaxed">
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
            <div className="px-3 py-2.5 rounded-xl bg-rose-500/15 border border-rose-400/25 text-xs text-rose-100">
              {searchError}
            </div>
          ) : searchResults && searchResults.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-center text-xs text-white/60 px-4">
              No videos matched “{lastSearchedQuery}”. Try another topic or paste a YouTube link directly.
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-y-auto custom-scrollbar pr-0.5">
              {(searchResults || []).map(res => {
                const inQueue = state.items.some(i => i.youtubeId === res.youtubeId);
                return (
                  <div
                    key={res.youtubeId}
                    data-testid={`studyTubeSearchResult-${res.youtubeId}`}
                    className="flex flex-col sm:flex-row sm:items-center gap-2 p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 transition-colors min-w-0 shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => handlePlaySearchResult(res)}
                      className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                    >
                      <div className="relative w-24 aspect-video rounded-lg overflow-hidden bg-black/70 shrink-0 border border-white/10">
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
                          <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/85 text-[9.5px] font-semibold text-white tabular-nums leading-none">
                            {res.duration}
                          </span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="text-xs font-semibold text-white line-clamp-2 leading-snug">{res.title}</h4>
                        <p className="text-[11px] text-white/55 truncate mt-0.5">{res.channel}</p>
                      </div>
                    </button>
                    <div className="flex items-center justify-end gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePlaySearchResult(res)}
                        aria-label={`Play ${res.title}`}
                        className="h-7 px-2.5 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-semibold hover:brightness-110 transition-all inline-flex items-center gap-1 [&>svg]:w-3 [&>svg]:h-3"
                      >
                        <Icon name="play" />
                        <span>Play</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQueueSearchResult(res)}
                        aria-label={inQueue ? `${res.title} already in queue` : `Queue ${res.title}`}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                          inQueue
                            ? 'bg-white/12 border-white/25 text-white/80'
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

      {/* Scrollable Lower Study Deck: Lecture Bookmarks + Playlist Queue */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-2.5 pr-0.5">
        {/* Lecture Timestamp Bookmarks */}
        <section
          aria-label="Lecture Timestamp Bookmarks"
          data-testid="studyTubeBookmarksSection"
          className="flex flex-col gap-2 px-2.5 py-2.5 rounded-xl bg-white/[0.03] border border-white/10 shrink-0"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white/90 [&>svg]:w-3.5 [&>svg]:h-3.5 [&>svg]:text-amber-300">
              <Icon name="bookmark" />
              <span>Lecture Bookmarks</span>
              <span className="text-white/45 font-mono tabular-nums font-normal">({bookmarks.length})</span>
            </div>
            <button
              type="button"
              data-testid="studyTubeQuickPinBtn"
              onClick={handleQuickBookmark}
              title="Quick-save current timestamp (B)"
              className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-[11px] font-semibold text-white/85 whitespace-nowrap transition-colors"
            >
              + Pin {formatStudyTime(shownTime)}
            </button>
          </div>

          <form onSubmit={handleAddBookmarkSubmit} className="flex items-center gap-1.5">
            <span className="text-[11px] font-mono tabular-nums text-amber-300/90 shrink-0 px-1">
              {formatStudyTime(shownTime)}
            </span>
            <input
              ref={bookmarkInputRef}
              type="text"
              value={bookmarkNote}
              onChange={e => setBookmarkNote(e.target.value)}
              onKeyDown={e => {
                if (!e.ctrlKey && !e.metaKey && e.key.length === 1) triggerKeystroke();
              }}
              placeholder='Add note (e.g. "Exam formula")...'
              aria-label="Timestamp bookmark note"
              data-testid="studyTubeBookmarkInput"
              className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-[var(--accent-border)]"
            />
            <button
              type="submit"
              data-testid="studyTubeBookmarkAddBtn"
              className="h-8 px-3 rounded-lg bg-white/14 hover:bg-white/22 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
            >
              Bookmark
            </button>
          </form>

          {bookmarks.length === 0 ? (
            <p className="text-[11px] text-white/45 leading-snug px-0.5">
              Save key moments like <span className="text-white/70">“14:22 — Exam formula”</span> to jump back in one click.
            </p>
          ) : (
            <div className="flex flex-col gap-1 max-h-36 overflow-y-auto custom-scrollbar">
              {bookmarks.map(bm => (
                <div
                  key={bm.id}
                  className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] transition-colors min-w-0"
                >
                  <button
                    type="button"
                    onClick={() => handleJumpBookmark(bm)}
                    data-testid={`studyTubeBookmarkJump-${bm.timeSeconds}`}
                    className="flex items-center gap-2 flex-1 min-w-0 text-left"
                  >
                    <span className="text-[11px] font-mono font-semibold tabular-nums text-amber-300 shrink-0">
                      {formatStudyTime(bm.timeSeconds)}
                    </span>
                    <span className="text-white/30" aria-hidden="true">·</span>
                    <span className="text-xs text-white/90 truncate">{bm.label}</span>
                  </button>

                  {onAppendToNotes && (
                    <button
                      type="button"
                      onClick={() => handleSendBookmarkToNotes(bm)}
                      title="Send timestamp to Notes"
                      aria-label={`Send bookmark ${bm.label} to Notes`}
                      className="h-7 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.14] text-[10.5px] font-medium text-white/70 hover:text-white whitespace-nowrap shrink-0 transition-colors"
                    >
                      + Notes
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDeleteBookmark(bm.id)}
                    aria-label={`Delete bookmark ${bm.label}`}
                    className="w-7 h-7 rounded-md flex items-center justify-center text-white/40 hover:text-rose-200 hover:bg-rose-500/20 shrink-0 transition-colors [&>svg]:w-3.5 [&>svg]:h-3.5"
                  >
                    <Icon name="x" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Category Filter Tabs */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0"
          role="tablist"
          aria-label="StudyTube categories"
        >
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'saved', label: 'Saved' },
              { key: 'lectures', label: 'Lectures' },
              { key: 'music', label: 'Focus Music' },
            ] as const
          ).map(tab => {
            const selected = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  triggerUiClick();
                  setActiveTab(tab.key);
                }}
                className={`h-8 md:h-7 px-3 rounded-lg text-xs md:text-[11.5px] font-semibold transition-all whitespace-nowrap shrink-0 border ${
                  selected
                    ? 'bg-white/14 border-white/25 text-white'
                    : 'bg-white/[0.03] border-white/[0.07] text-white/60 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Playlist Queue */}
        <div className="flex flex-col gap-2 shrink-0" data-testid="studyTubePlaylist">
          {filteredItems.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] py-6 px-4 text-center text-xs text-white/55">
              {urlInput.trim() && !detectedInputYtId
                ? `No saved videos match “${urlInput.trim()}”. Press Search above to look it up on YouTube.`
                : activeTab === 'saved'
                ? 'No saved videos yet — star any item or paste a YouTube link above.'
                : 'No videos in this category yet. Paste a YouTube link above to add one.'}
            </div>
          ) : (
            filteredItems.map(item => {
              const isActive = item.youtubeId === activeVideo?.youtubeId;
              const bmCount = item.bookmarks?.length || 0;
              return (
                <div
                  key={item.id}
                  className={`group flex items-center gap-3 p-2 rounded-xl border transition-all min-w-0 ${
                    isActive
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] shadow-[0_4px_18px_rgba(0,0,0,0.28)]'
                      : 'bg-white/[0.035] border-white/[0.08] hover:bg-white/[0.07] hover:border-white/18'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectVideo(item.youtubeId)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left"
                  >
                    <div className="relative w-24 aspect-video rounded-lg overflow-hidden bg-black/70 shrink-0 border border-white/10">
                      <img
                        src={`https://i.ytimg.com/vi/${item.youtubeId}/mqdefault.jpg`}
                        alt={item.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={e => {
                          e.currentTarget.style.display = 'none';
                        }}
                        className="w-full h-full object-cover block"
                      />
                      <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 text-[9.5px] font-semibold text-white/90 tabular-nums leading-none">
                        {isActive ? 'Playing' : item.duration || 'Video'}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-xs font-semibold text-white truncate leading-snug">{item.title}</h4>
                      <p className="text-[11px] text-white/55 truncate mt-0.5">
                        {item.channel || 'YouTube'}
                        {item.lastPosition && item.lastPosition > 0
                          ? ` · Resume ${formatStudyTime(item.lastPosition)}`
                          : ''}
                        {bmCount > 0 ? ` · ${bmCount} ${bmCount === 1 ? 'bookmark' : 'bookmarks'}` : ''}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={e => handleTogglePin(item.id, e)}
                      aria-label={item.isPinned ? `Unsave ${item.title}` : `Save ${item.title}`}
                      title={item.isPinned ? 'Remove from Saved' : 'Save video'}
                      className={`w-9 h-9 md:w-7 md:h-7 rounded-lg flex items-center justify-center text-sm md:text-xs transition-colors ${
                        item.isPinned
                          ? 'text-amber-300 bg-amber-400/15 border border-amber-400/30'
                          : 'text-white/40 hover:text-white hover:bg-white/10 border border-transparent'
                      }`}
                    >
                      ★
                    </button>
                    <button
                      type="button"
                      onClick={e => handleDeleteItem(item.id, e)}
                      aria-label={`Remove ${item.title}`}
                      title="Remove from queue"
                      className="w-9 h-9 md:w-7 md:h-7 rounded-lg flex items-center justify-center text-white/40 hover:text-rose-200 hover:bg-rose-500/20 transition-colors [&>svg]:w-4 [&>svg]:h-4 md:[&>svg]:w-3.5 md:[&>svg]:h-3.5"
                    >
                      <Icon name="x" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
