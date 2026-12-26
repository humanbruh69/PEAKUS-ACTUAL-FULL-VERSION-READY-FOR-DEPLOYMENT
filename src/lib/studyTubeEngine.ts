export interface StudyBookmark {
  id: string;
  timeSeconds: number;
  label: string;
  createdAt: number;
}

export interface StudyTubeItem {
  id: string;
  youtubeId: string;
  title: string;
  channel?: string;
  duration?: string;
  category: 'lofi' | 'lecture' | 'ambient' | 'custom';
  isPinned?: boolean;
  lastPosition?: number; // seconds
  playbackRate?: number;
  bookmarks?: StudyBookmark[];
  updatedAt: number;
}

export type StudyTubeTab = 'all' | 'saved' | 'lectures' | 'music';

export interface AbLoopRange {
  aSeconds: number | null;
  bSeconds: number | null;
  active: boolean;
}

export interface YouTubeSearchResult {
  youtubeId: string;
  title: string;
  channel: string;
  duration?: string;
  thumbnailUrl?: string;
  publishedAt?: string;
}

export const STUDY_SPEED_PRESETS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4] as const;
export const STUDY_ZOOM_PRESETS = [1, 1.25, 1.5, 2, 2.5] as const;

export const CURATED_STUDY_VIDEOS: StudyTubeItem[] = [
  {
    id: 'st-1',
    youtubeId: 'n61ULEU7CO0',
    title: 'Lofi Hip Hop Beats — Chill Coding & Study Mix',
    channel: 'Lofi Girl',
    duration: '3:25:00',
    category: 'lofi',
    isPinned: true,
    updatedAt: 1,
  },
  {
    id: 'st-2',
    youtubeId: '4xDzrJKXOOY',
    title: 'Synthwave Radio — Chill Synth / Deep Focus Beats',
    channel: 'Lofi Girl',
    duration: 'Live',
    category: 'lofi',
    isPinned: false,
    updatedAt: 2,
  },
  {
    id: 'st-3',
    youtubeId: '_uQrJ0TkZlc',
    title: 'Python Full Course for Beginners [Clean Code]',
    channel: 'Programming with Mosh',
    duration: '6:14:00',
    category: 'lecture',
    isPinned: false,
    updatedAt: 3,
  },
  {
    id: 'st-4',
    youtubeId: 'WUvTyaaNkzM',
    title: 'The Essence of Calculus — Complete Visual Intro',
    channel: '3Blue1Brown',
    duration: '17:04',
    category: 'lecture',
    isPinned: false,
    updatedAt: 4,
  },
  {
    id: 'st-5',
    youtubeId: '5qap5aO4i9A',
    title: 'Deep Focus Study Beats — Relax / Study Radio',
    channel: 'Lofi Girl',
    duration: 'Live',
    category: 'lofi',
    isPinned: false,
    updatedAt: 5,
  },
  {
    id: 'st-6',
    youtubeId: 'lFcSrYw-ARY',
    title: 'Deep Focus Ambient Soundscapes for Deep Work',
    channel: 'Ambient Worlds',
    duration: '3:00:00',
    category: 'ambient',
    isPinned: false,
    updatedAt: 6,
  },
];

export const STUDY_TUBE_STORAGE_KEY = 'peakus.studytube.state.v1';

export interface StudyTubeState {
  items: StudyTubeItem[];
  currentId: string;
  volume?: number; // 0-100
  muted?: boolean;
  captionsEnabled?: boolean;
}

export function clampPlaybackRate(rate: number): number {
  const safe = Number.isFinite(rate) ? rate : 1;
  const clamped = Math.max(0.25, Math.min(4, safe));
  return Math.round(clamped * 20) / 20;
}

export function stepPlaybackRate(rate: number, delta: number): number {
  return clampPlaybackRate(clampPlaybackRate(rate) + delta);
}

export function snapRateToAvailable(rate: number, availableRates?: number[]): number {
  const target = clampPlaybackRate(rate);
  if (!Array.isArray(availableRates) || availableRates.length === 0) return target;
  let best = availableRates[0];
  let bestDiff = Math.abs(best - target);
  for (const r of availableRates) {
    const diff = Math.abs(r - target);
    if (diff < bestDiff) {
      best = r;
      bestDiff = diff;
    }
  }
  return best;
}

export function adjacentPlaybackRate(rate: number, direction: -1 | 1, rates: number[]): number {
  const options = rates.filter(value => value > 0 && value <= 4).sort((a, b) => a - b);
  if (!options.length) return 1;
  const index = options.indexOf(snapRateToAvailable(rate, options));
  return options[index + direction] ?? options[index];
}

export function clampZoomScale(zoom: number): number {
  const safe = Number.isFinite(zoom) ? zoom : 1;
  const clamped = Math.max(1, Math.min(2.5, safe));
  return Math.round(clamped * 100) / 100;
}

export function stepZoomScale(zoom: number, delta: number): number {
  return clampZoomScale(clampZoomScale(zoom) + delta);
}

export function clampPanOffset(
  pan: { x: number; y: number },
  zoom: number,
  box: { width: number; height: number }
): { x: number; y: number } {
  const safeZoom = clampZoomScale(zoom);
  if (safeZoom <= 1) return { x: 0, y: 0 };
  const maxX = Math.max(0, (Math.max(0, box.width) * (safeZoom - 1)) / 2);
  const maxY = Math.max(0, (Math.max(0, box.height) * (safeZoom - 1)) / 2);
  return {
    x: Math.round(Math.max(-maxX, Math.min(maxX, Number.isFinite(pan.x) ? pan.x : 0))),
    y: Math.round(Math.max(-maxY, Math.min(maxY, Number.isFinite(pan.y) ? pan.y : 0))),
  };
}

export function clampPlayerVolume(volume: number): number {
  if (!Number.isFinite(volume)) return 85;
  return Math.max(0, Math.min(100, Math.round(volume)));
}

function sanitizeBookmarks(raw: unknown): StudyBookmark[] {
  if (!Array.isArray(raw)) return [];
  const clean: StudyBookmark[] = [];
  for (const b of raw) {
    if (!b || typeof b !== 'object') continue;
    const obj = b as Partial<StudyBookmark>;
    const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 120) : '';
    const timeSeconds = Math.max(0, Math.floor(Number(obj.timeSeconds) || 0));
    if (!label) continue;
    clean.push({
      id: typeof obj.id === 'string' && obj.id ? obj.id : `bm-${timeSeconds}-${clean.length}`,
      timeSeconds,
      label,
      createdAt: Number(obj.createdAt) || Date.now(),
    });
  }
  return clean.sort((a, b) => a.timeSeconds - b.timeSeconds);
}

export function sanitizeStudyTubeState(parsed: unknown): StudyTubeState {
  if (!parsed || typeof parsed !== 'object') {
    return {
      items: CURATED_STUDY_VIDEOS,
      currentId: CURATED_STUDY_VIDEOS[0].youtubeId,
      volume: 85,
      muted: false,
    };
  }
  const obj = parsed as Partial<StudyTubeState>;
  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const cleanItems: StudyTubeItem[] = rawItems
    .filter((item): item is StudyTubeItem => Boolean(item && typeof item.youtubeId === 'string'))
    .map(item => ({
      ...item,
      lastPosition: Math.max(0, Math.floor(Number(item.lastPosition) || 0)),
      playbackRate:
        typeof item.playbackRate === 'number' ? clampPlaybackRate(item.playbackRate) : 1,
      bookmarks: sanitizeBookmarks(item.bookmarks),
    }));

  const finalItems = cleanItems.length > 0 ? cleanItems : CURATED_STUDY_VIDEOS;
  const currentExists = finalItems.some(i => i.youtubeId === obj.currentId);
  return {
    items: finalItems,
    currentId: currentExists && obj.currentId ? obj.currentId : finalItems[0].youtubeId,
    volume: typeof obj.volume === 'number' ? clampPlayerVolume(obj.volume) : 85,
    muted: Boolean(obj.muted),
    captionsEnabled: Boolean(obj.captionsEnabled),
  };
}

export function loadStudyTubeState(): StudyTubeState {
  try {
    const raw = localStorage.getItem(STUDY_TUBE_STORAGE_KEY);
    if (raw) {
      return sanitizeStudyTubeState(JSON.parse(raw));
    }
  } catch {}
  return {
    items: CURATED_STUDY_VIDEOS,
    currentId: CURATED_STUDY_VIDEOS[0].youtubeId,
    volume: 85,
    muted: false,
    captionsEnabled: false,
  };
}

export function saveStudyTubeState(state: StudyTubeState): void {
  try {
    localStorage.setItem(STUDY_TUBE_STORAGE_KEY, JSON.stringify(state));
    window.dispatchEvent(new CustomEvent('peakus:studytube-updated', { detail: state }));
  } catch {}
}

export function extractYouTubeId(urlOrId: string): string | null {
  const clean = urlOrId.trim();
  if (!clean) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(clean)) return clean;

  const patterns = [
    /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i,
    /youtube\.com\/embed\/([^"&?\/\s]{11})/i,
    /youtube\.com\/shorts\/([^"&?\/\s]{11})/i,
    /youtube\.com\/live\/([^"&?\/\s]{11})/i,
  ];

  for (const p of patterns) {
    const match = clean.match(p);
    if (match && match[1]) return match[1];
  }
  return null;
}

export function formatStudyTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function createDefaultBookmarkLabel(timeSeconds: number): string {
  return `Key moment · ${formatStudyTime(timeSeconds)}`;
}

export function upsertStudyTubeVideo(
  state: StudyTubeState,
  rawInput: string,
  now = Date.now(),
  meta?: { title?: string | null; channel?: string | null; duration?: string | null; keepCurrent?: boolean }
): { state: StudyTubeState; added: StudyTubeItem | null; reused: boolean } {
  const ytId = extractYouTubeId(rawInput);
  if (!ytId) {
    return { state, added: null, reused: false };
  }

  const nextCurrentId = meta?.keepCurrent ? state.currentId : ytId;
  const existing = state.items.find(item => item.youtubeId === ytId);
  if (existing) {
    const resolvedTitle = meta?.title?.trim();
    const resolvedChannel = meta?.channel?.trim();
    const resolvedDuration = meta?.duration?.trim();
    const updatedItems = state.items.map(item =>
      item.youtubeId === ytId
        ? {
            ...item,
            updatedAt: now,
            title:
              resolvedTitle && item.category === 'custom' && item.title.startsWith('Study Video (')
                ? resolvedTitle
                : item.title,
            channel:
              resolvedChannel && item.category === 'custom' && item.channel === 'YouTube'
                ? resolvedChannel
                : item.channel,
            duration:
              resolvedDuration && (!item.duration || item.duration === 'Video')
                ? resolvedDuration
                : item.duration,
          }
        : item
    );
    return {
      state: { ...state, items: updatedItems, currentId: nextCurrentId },
      added: existing,
      reused: true,
    };
  }

  const newItem: StudyTubeItem = {
    id: `custom-${now}-${ytId}`,
    youtubeId: ytId,
    title: meta?.title?.trim() || `Study Video (${ytId})`,
    channel: meta?.channel?.trim() || 'YouTube',
    duration: meta?.duration?.trim() || 'Video',
    category: 'custom',
    isPinned: true,
    lastPosition: 0,
    playbackRate: 1,
    bookmarks: [],
    updatedAt: now,
  };

  return {
    state: {
      ...state,
      items: [newItem, ...state.items],
      currentId: nextCurrentId,
    },
    added: newItem,
    reused: false,
  };
}

export function updateStudyTubeMetadata(
  state: StudyTubeState,
  youtubeId: string,
  meta: { title?: string | null; channel?: string | null }
): StudyTubeState {
  const cleanTitle = meta.title?.trim();
  const cleanChannel = meta.channel?.trim();
  if (!cleanTitle && !cleanChannel) return state;

  let changed = false;
  const nextItems = state.items.map(item => {
    if (item.youtubeId !== youtubeId) return item;
    const isPlaceholderTitle =
      item.category === 'custom' &&
      (item.title.startsWith('Study Video (') || item.title.startsWith('Study Lecture ('));
    const nextTitle = cleanTitle && isPlaceholderTitle ? cleanTitle : item.title;
    const nextChannel =
      cleanChannel && item.category === 'custom' && (!item.channel || item.channel === 'YouTube')
        ? cleanChannel
        : item.channel;
    if (nextTitle === item.title && nextChannel === item.channel) return item;
    changed = true;
    return { ...item, title: nextTitle, channel: nextChannel };
  });

  return changed ? { ...state, items: nextItems } : state;
}

export function togglePinStudyTubeItem(state: StudyTubeState, id: string): StudyTubeState {
  return {
    ...state,
    items: state.items.map(item =>
      item.id === id ? { ...item, isPinned: !item.isPinned } : item
    ),
  };
}

export function removeStudyTubeItem(state: StudyTubeState, id: string): StudyTubeState {
  const removed = state.items.find(item => item.id === id);
  const remaining = state.items.filter(item => item.id !== id);
  const nextItems = remaining.length > 0 ? remaining : CURATED_STUDY_VIDEOS;
  const wasCurrent = removed ? removed.youtubeId === state.currentId : state.currentId === id;
  return {
    ...state,
    items: nextItems,
    currentId: wasCurrent ? nextItems[0].youtubeId : state.currentId,
  };
}

export function updateStudyTubePosition(
  state: StudyTubeState,
  youtubeId: string,
  seconds: number,
  title?: string
): StudyTubeState {
  const rounded = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  let changed = false;
  const nextItems = state.items.map(item => {
    if (item.youtubeId !== youtubeId) return item;
    const isPlaceholderTitle =
      item.category === 'custom' &&
      (item.title.startsWith('Study Video (') || item.title.startsWith('Study Lecture ('));
    const nextTitle = title && title.trim() && isPlaceholderTitle ? title.trim() : item.title;
    if (item.lastPosition === rounded && nextTitle === item.title) return item;
    changed = true;
    return {
      ...item,
      lastPosition: rounded,
      title: nextTitle,
    };
  });
  return changed ? { ...state, items: nextItems } : state;
}

export function setStudyItemPlaybackRate(
  state: StudyTubeState,
  youtubeId: string,
  rate: number
): StudyTubeState {
  const cleanRate = clampPlaybackRate(rate);
  let changed = false;
  const nextItems = state.items.map(item => {
    if (item.youtubeId !== youtubeId) return item;
    if (item.playbackRate === cleanRate) return item;
    changed = true;
    return { ...item, playbackRate: cleanRate };
  });
  return changed ? { ...state, items: nextItems } : state;
}

export function setStudyPlayerAudio(
  state: StudyTubeState,
  patch: { volume?: number; muted?: boolean }
): StudyTubeState {
  const nextVolume =
    typeof patch.volume === 'number' ? clampPlayerVolume(patch.volume) : (state.volume ?? 85);
  const nextMuted =
    typeof patch.muted === 'boolean' ? patch.muted : Boolean(state.muted);
  if (nextVolume === state.volume && nextMuted === state.muted) return state;
  return {
    ...state,
    volume: nextVolume,
    muted: nextMuted,
  };
}

export function setStudyPlayerCaptions(
  state: StudyTubeState,
  captionsEnabled: boolean
): StudyTubeState {
  if (Boolean(state.captionsEnabled) === captionsEnabled) return state;
  return {
    ...state,
    captionsEnabled,
  };
}

export function computeScrubSecondsFromPointer(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  durationSeconds: number
): number {
  const safeDur = Math.max(1, Math.floor(Number.isFinite(durationSeconds) ? durationSeconds : 1));
  const safeWidth = Math.max(1, Number.isFinite(rectWidth) ? rectWidth : 1);
  const ratio = Math.max(0, Math.min(1, (clientX - rectLeft) / safeWidth));
  return Math.round(ratio * safeDur);
}

export function addStudyBookmark(
  state: StudyTubeState,
  youtubeId: string,
  timeSeconds: number,
  label: string,
  now = Date.now()
): { state: StudyTubeState; added: StudyBookmark | null } {
  const cleanLabel = label.trim().slice(0, 120);
  if (!cleanLabel) return { state, added: null };

  const cleanTime = Math.max(0, Math.floor(Number.isFinite(timeSeconds) ? timeSeconds : 0));
  const bookmark: StudyBookmark = {
    id: `bm-${now}-${cleanTime}`,
    timeSeconds: cleanTime,
    label: cleanLabel,
    createdAt: now,
  };

  let didAdd = false;
  const nextItems = state.items.map(item => {
    if (item.youtubeId !== youtubeId) return item;
    didAdd = true;
    const existing = Array.isArray(item.bookmarks) ? item.bookmarks : [];
    const merged = [...existing, bookmark].sort((a, b) => a.timeSeconds - b.timeSeconds);
    return {
      ...item,
      bookmarks: merged,
      updatedAt: now,
    };
  });

  if (!didAdd) return { state, added: null };
  return {
    state: { ...state, items: nextItems },
    added: bookmark,
  };
}

export function removeStudyBookmark(
  state: StudyTubeState,
  youtubeId: string,
  bookmarkId: string
): StudyTubeState {
  let changed = false;
  const nextItems = state.items.map(item => {
    if (item.youtubeId !== youtubeId || !Array.isArray(item.bookmarks)) return item;
    const filtered = item.bookmarks.filter(b => b.id !== bookmarkId);
    if (filtered.length === item.bookmarks.length) return item;
    changed = true;
    return { ...item, bookmarks: filtered };
  });
  return changed ? { ...state, items: nextItems } : state;
}

export function formatBookmarkNoteLine(
  videoTitle: string,
  youtubeId: string,
  timeSeconds: number,
  label: string
): string {
  const stamp = formatStudyTime(timeSeconds);
  const safeSec = Math.max(0, Math.floor(Number.isFinite(timeSeconds) ? timeSeconds : 0));
  const cleanTitle = (videoTitle || 'Study Video').trim();
  const cleanLabel = label.trim() || 'Key moment';
  return `🎬 [${stamp}] ${cleanLabel} — ${cleanTitle} (https://youtu.be/${youtubeId}?t=${safeSec})`;
}

export function normalizeAbLoop(loop: AbLoopRange): AbLoopRange {
  if (loop.aSeconds === null || loop.bSeconds === null) {
    return { aSeconds: loop.aSeconds, bSeconds: loop.bSeconds, active: false };
  }
  const a = Math.max(0, Math.floor(loop.aSeconds));
  const b = Math.max(0, Math.floor(loop.bSeconds));
  if (b <= a + 1) {
    return { aSeconds: a, bSeconds: b, active: false };
  }
  return { aSeconds: a, bSeconds: b, active: loop.active };
}

export function shouldLoopJump(currentSeconds: number, loop: AbLoopRange): number | null {
  if (!loop.active || loop.aSeconds === null || loop.bSeconds === null) return null;
  if (loop.bSeconds <= loop.aSeconds + 1) return null;
  if (currentSeconds >= loop.bSeconds) return loop.aSeconds;
  return null;
}

export function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

export function parseIso8601Duration(iso?: string): string | undefined {
  if (!iso || typeof iso !== 'string') return undefined;
  if (iso === 'P0D') return 'Live';
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return undefined;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  if (h === 0 && m === 0 && s === 0) return 'Live';
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function sanitizeYouTubeSearchResults(raw: unknown): YouTubeSearchResult[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const clean: YouTubeSearchResult[] = [];
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue;
    const obj = row as Partial<YouTubeSearchResult>;
    const id = typeof obj.youtubeId === 'string' ? obj.youtubeId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{11}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    const thumb =
      typeof obj.thumbnailUrl === 'string' && obj.thumbnailUrl.startsWith('https://')
        ? obj.thumbnailUrl
        : `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
    clean.push({
      youtubeId: id,
      title: decodeHtmlEntities(String(obj.title || `Video ${id}`).trim()).slice(0, 140),
      channel: decodeHtmlEntities(String(obj.channel || 'YouTube').trim()).slice(0, 80),
      duration: typeof obj.duration === 'string' && obj.duration.trim() ? obj.duration.trim() : undefined,
      thumbnailUrl: thumb,
      publishedAt: typeof obj.publishedAt === 'string' ? obj.publishedAt : undefined,
    });
  }
  return clean;
}

export function filterStudyTubeItems(
  items: StudyTubeItem[],
  tab: StudyTubeTab,
  query?: string
): StudyTubeItem[] {
  const cleanQ = (query || '').trim().toLowerCase();
  const isUrlLike = Boolean(cleanQ && extractYouTubeId(cleanQ));
  return items.filter(item => {
    const matchesTab =
      tab === 'all'
        ? true
        : tab === 'saved'
        ? Boolean(item.isPinned) || item.category === 'custom'
        : tab === 'lectures'
        ? item.category === 'lecture' || item.category === 'custom'
        : item.category === 'lofi' || item.category === 'ambient';
    if (!matchesTab) return false;
    if (!cleanQ || isUrlLike) return true;
    const haystack = `${item.title} ${item.channel || ''}`.toLowerCase();
    return haystack.includes(cleanQ);
  });
}
