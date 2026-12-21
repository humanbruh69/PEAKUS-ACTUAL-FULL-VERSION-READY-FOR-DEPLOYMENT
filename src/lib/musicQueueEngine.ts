import { extractYouTubeId } from './youtube';

export interface MusicQueueItem {
  id: string;
  youtubeId: string;
  title: string;
  channel: string;
  duration?: string;
  thumbnailUrl?: string;
  addedAt: number;
}

export interface MusicQueueState {
  items: MusicQueueItem[];
  repeatOne: boolean;
  autoAdvance: boolean;
}

export const MUSIC_QUEUE_STORAGE_KEY = 'peakus.music_queue';
export const MAX_MUSIC_QUEUE_ITEMS = 50;

export const MUSIC_QUICK_SEARCHES: Array<{ label: string; query: string }> = [
  { label: 'Lo-fi Beats', query: 'lofi hip hop study mix' },
  { label: 'Synthwave', query: 'chill synthwave coding mix' },
  { label: 'Game OST', query: 'calm video game soundtrack study' },
  { label: 'Classical Piano', query: 'peaceful classical piano study' },
];

export const DEFAULT_MUSIC_QUEUE_STATE: MusicQueueState = {
  items: [],
  repeatOne: false,
  autoAdvance: true,
};

function sanitizeThumb(url: unknown, youtubeId: string): string {
  if (typeof url === 'string' && url.startsWith('https://')) {
    return url;
  }
  return `https://i.ytimg.com/vi/${youtubeId}/mqdefault.jpg`;
}

export function sanitizeMusicQueueState(raw: unknown): MusicQueueState {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_MUSIC_QUEUE_STATE, items: [] };
  }
  const obj = raw as Partial<MusicQueueState>;
  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const seen = new Set<string>();
  const clean: MusicQueueItem[] = [];

  for (const row of rawItems) {
    if (!row || typeof row !== 'object') continue;
    const item = row as Partial<MusicQueueItem>;
    const ytId = extractYouTubeId(String(item.youtubeId || ''));
    if (!ytId || seen.has(ytId)) continue;
    seen.add(ytId);
    clean.push({
      id: typeof item.id === 'string' && item.id ? item.id : `mq-${ytId}`,
      youtubeId: ytId,
      title: String(item.title || `Track (${ytId})`).trim().slice(0, 140),
      channel: String(item.channel || 'YouTube').trim().slice(0, 80),
      duration: typeof item.duration === 'string' && item.duration.trim() ? item.duration.trim() : undefined,
      thumbnailUrl: sanitizeThumb(item.thumbnailUrl, ytId),
      addedAt: Number(item.addedAt) || Date.now(),
    });
    if (clean.length >= MAX_MUSIC_QUEUE_ITEMS) break;
  }

  return {
    items: clean,
    repeatOne: Boolean(obj.repeatOne),
    autoAdvance: obj.autoAdvance !== false,
  };
}

export function loadMusicQueueState(): MusicQueueState {
  try {
    if (typeof localStorage === 'undefined') {
      return { ...DEFAULT_MUSIC_QUEUE_STATE, items: [] };
    }
    const raw = localStorage.getItem(MUSIC_QUEUE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MUSIC_QUEUE_STATE, items: [] };
    return sanitizeMusicQueueState(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_MUSIC_QUEUE_STATE, items: [] };
  }
}

export function saveMusicQueueState(state: MusicQueueState): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MUSIC_QUEUE_STORAGE_KEY, JSON.stringify(state));
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('peakus:music-queue-updated', { detail: state }));
    }
  } catch {}
}

export function enqueueMusicTrack(
  state: MusicQueueState,
  input: {
    youtubeId: string;
    title: string;
    channel?: string;
    duration?: string;
    thumbnailUrl?: string;
  },
  now = Date.now()
): { state: MusicQueueState; added: boolean; item: MusicQueueItem | null } {
  const ytId = extractYouTubeId(input.youtubeId);
  if (!ytId) return { state, added: false, item: null };

  const existing = state.items.find(i => i.youtubeId === ytId);
  if (existing) {
    const updatedItem: MusicQueueItem = {
      ...existing,
      title: input.title.trim().slice(0, 140) || existing.title,
      channel: (input.channel || existing.channel || 'YouTube').trim().slice(0, 80),
      duration: input.duration?.trim() || existing.duration,
      thumbnailUrl: sanitizeThumb(input.thumbnailUrl || existing.thumbnailUrl, ytId),
    };
    return {
      state: {
        ...state,
        items: state.items.map(i => (i.youtubeId === ytId ? updatedItem : i)),
      },
      added: false,
      item: updatedItem,
    };
  }

  const nextItem: MusicQueueItem = {
    id: `mq-${ytId}-${now}`,
    youtubeId: ytId,
    title: (input.title || `Track (${ytId})`).trim().slice(0, 140),
    channel: (input.channel || 'YouTube').trim().slice(0, 80),
    duration: input.duration?.trim() || undefined,
    thumbnailUrl: sanitizeThumb(input.thumbnailUrl, ytId),
    addedAt: now,
  };

  return {
    state: {
      ...state,
      items: [...state.items, nextItem].slice(0, MAX_MUSIC_QUEUE_ITEMS),
    },
    added: true,
    item: nextItem,
  };
}

export function removeMusicQueueItem(state: MusicQueueState, youtubeId: string): MusicQueueState {
  const next = state.items.filter(i => i.youtubeId !== youtubeId);
  return next.length === state.items.length ? state : { ...state, items: next };
}

export function reorderMusicQueueItem(
  state: MusicQueueState,
  youtubeId: string,
  direction: 'up' | 'down'
): MusicQueueState {
  const idx = state.items.findIndex(i => i.youtubeId === youtubeId);
  if (idx < 0) return state;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= state.items.length) return state;

  const copy = [...state.items];
  const [moved] = copy.splice(idx, 1);
  copy.splice(targetIdx, 0, moved);
  return { ...state, items: copy };
}

export function clearMusicQueue(state: MusicQueueState): MusicQueueState {
  if (state.items.length === 0) return state;
  return { ...state, items: [] };
}

export function resolveNextQueuedTrack(
  state: MusicQueueState,
  currentYoutubeId: string,
  forceSkip = false
): MusicQueueItem | null {
  if (state.items.length === 0) return null;
  if (!forceSkip && (state.repeatOne || !state.autoAdvance)) return null;

  const idx = state.items.findIndex(i => i.youtubeId === currentYoutubeId);
  if (idx < 0) return state.items[0];
  if (state.items.length === 1) {
    return forceSkip ? state.items[0] : null;
  }
  return state.items[(idx + 1) % state.items.length];
}
