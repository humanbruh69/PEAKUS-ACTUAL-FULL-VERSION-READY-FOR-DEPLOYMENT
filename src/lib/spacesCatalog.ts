import { extractYouTubeId } from './youtube';
import { getSavedLinks, INITIAL_SAVED_LINKS } from './savedLinks';

export type SpaceCategory = 'all' | 'nature' | 'cafe' | 'window' | 'lofi' | 'city' | 'ocean' | 'drive' | 'study' | 'library' | 'train' | 'beach' | 'neon';

export interface SpacePreset {
  city?: string;
  youtubeId: string;
  title: string;
  author: string;
  category: Exclude<SpaceCategory, 'all'>;
}

export interface RoomSpace {
  youtubeId: string;
  title: string;
  author?: string;
  category?: string;
  setByUid?: string;
  setByName?: string;
  updatedAt: number;
  startedAt?: number;
  anchorSeconds?: number;
  durationSeconds?: number;
}

export const ROOM_SPACE_FAVORITES_KEY = 'peakus.room_space_favorites.v1';
export const ROOM_CUSTOM_SPACES_KEY = 'peakus.room_custom_spaces.v1';
export const SPACES_FAVORITES_EVENT = 'peakus:spaces-favorites-updated';
export const SPACES_CUSTOM_EVENT = 'peakus:spaces-custom-updated';

export const SPACE_CATEGORIES: { id: SpaceCategory; label: string; emoji: string }[] = [
  { id: 'all', label: 'All', emoji: '✨' },
  { id: 'drive', label: 'Drives', emoji: '🚗' },
  { id: 'city', label: 'City walks', emoji: '🌆' },
  { id: 'study', label: 'Study with me', emoji: '📚' },
  { id: 'nature', label: 'Nature', emoji: '⛰️' },
  { id: 'cafe', label: 'Cafe', emoji: '☕' },
  { id: 'window', label: 'Window', emoji: '🪟' },
  { id: 'lofi', label: 'Lofi', emoji: '🌸' },
  { id: 'library', label: 'Libraries', emoji: '📖' },
  { id: 'train', label: 'Trains', emoji: '🚆' },
  { id: 'beach', label: 'Beaches', emoji: '🌊' },
  { id: 'neon', label: 'Sci-fi', emoji: '🌌' },
  { id: 'ocean', label: 'Rain', emoji: '🌧️' },
];

export const CURATED_ROOM_SPACES: SpacePreset[] = [
  {
    youtubeId: 'ukKYJWl7KAw',
    title: 'Forest stream',
    author: 'Echo Basket',
    category: 'nature',
  },
  {
    youtubeId: '8mDNtMx287o',
    title: 'Busy city café',
    author: 'Drift Room',
    category: 'cafe',
  },
  {
    youtubeId: 'yNiJRMWGjW8',
    title: 'Vintage train cabin',
    author: 'Relaxing Drops',
    category: 'window',
  },
  {
    youtubeId: '1izlFHv7Uj0',
    title: 'Rainy study session',
    author: 'STUDY WITH AMBIENCE',
    category: 'lofi',
  },
  {
    youtubeId: 'HED1IwCZWV4',
    title: 'Shinjuku blue hour',
    city: 'Tokyo',
    author: 'Nature for relaxing',
    category: 'city',
  },
  {
    youtubeId: 'U5oySySdH5M',
    title: 'Rooftop rain',
    author: 'Sleep Soundly - HDR',
    category: 'ocean',
  },
  {
    youtubeId: 'z0vGRgQsDM8',
    title: 'Turquoise coast',
    author: 'Ambience Getaway',
    category: 'nature',
  },
  {
    youtubeId: 'vba0epxlExQ',
    title: 'Rainy café',
    author: 'Low Still',
    category: 'cafe',
  },
  {
    youtubeId: 'sr5GTVq81JU',
    title: 'Fireside in winter',
    author: 'rainycozyroom8',
    category: 'window',
  },
  {
    youtubeId: '1kzFck_K5As',
    title: 'Autumn reading room',
    author: 'Rita ri',
    category: 'lofi',
  },
  {
    youtubeId: 'AL4uY1rdndc',
    title: 'Paris in autumn',
    city: 'Paris',
    author: 'Easy Go Paris',
    category: 'city',
  },
  {
    youtubeId: 'M7sXjWf1l9A',
    title: 'Forest downpour',
    author: 'Relaxing White Noise',
    category: 'ocean',
  },
  {
    youtubeId: 'IZSONwV7WjM',
    title: 'Svartifoss waterfall',
    author: 'Terra & Cosmos',
    category: 'nature',
  },
  {
    youtubeId: 'Z-mkMYYXRNs',
    title: 'Morning café murmur',
    author: 'Midnight Mesh',
    category: 'cafe',
  },
  {
    youtubeId: 'Rb_iayFd8JA',
    title: 'Alpine window',
    author: 'WindowScape 4K',
    category: 'window',
  },
  {
    youtubeId: '-B4wHgI60wU',
    title: 'Retro Manhattan',
    author: 'Cozy Pixel Rain',
    category: 'lofi',
  },
  {
    youtubeId: 'dmlZ8t_Jq0I',
    title: 'Manhattan night bus',
    city: 'New York',
    author: 'Wanderizm',
    category: 'city',
  },
  {
    youtubeId: 'aQIfoe6S3mw',
    title: 'Fire and thunder',
    author: 'Beautiful Rain Sounds For Sleeping',
    category: 'ocean',
  },
  {
    youtubeId: 'eJHlgJTHJ2U',
    title: 'Woodland birdsong',
    author: 'Flowly Nature',
    category: 'nature',
  },
  {
    youtubeId: 'KghQhvSGkOo',
    title: 'Snowy evening café',
    author: 'We All Need Coffee',
    category: 'cafe',
  },
  {
    youtubeId: 'SFrkzGh0PL0',
    title: 'Snowstorm outside',
    author: 'Virtual Window Ambience',
    category: 'window',
  },
  {
    youtubeId: 'w4K7kHjs0aA',
    title: 'Pixel cabin',
    author: 'Pixel Cabin',
    category: 'lofi',
  },
  {
    youtubeId: 'HYYn74DXPN4',
    title: 'Ariake waterfront',
    city: 'Tokyo',
    author: 'City Stride | HDR Tokyo Walk',
    category: 'city',
  },
  {
    youtubeId: '-uc4O8Hh1hA',
    title: 'Village rainstorm',
    author: 'Andy Daly - Everything Goes Well',
    category: 'ocean',
  },
  {
    youtubeId: '6EEuCiOrfXY',
    title: 'Moonlit waves',
    author: 'Relax Nuvio',
    category: 'nature',
  },
  {
    youtubeId: 'UrhAqavGLHw',
    title: 'Quiet coffee shop',
    author: 'Wander Sound',
    category: 'cafe',
  },
  {
    youtubeId: 'cVXTjS7_3DQ',
    title: 'Winter reading nook',
    author: 'Your Cozy Corner',
    category: 'window',
  },
  {
    youtubeId: 'pCm6fLNNmVE',
    title: 'Rain over Japan',
    author: 'Lofi meow',
    category: 'lofi',
  },
  {
    youtubeId: 'GJsL43nYVcQ',
    title: 'Paris street market',
    city: 'Paris',
    author: 'A Walk in Paris',
    category: 'city',
  },
  {
    youtubeId: 'ZBr5GFWlN-A',
    title: 'Thunder and wind',
    author: 'PLUVORA SOUNDS',
    category: 'ocean',
  },
];

const VALID_SPACE_CATEGORIES = new Set(SPACE_CATEGORIES.map(c => c.id).filter(id => id !== 'all'));

function normalizeCategory(raw: unknown): Exclude<SpaceCategory, 'all'> {
  if (typeof raw === 'string' && VALID_SPACE_CATEGORIES.has(raw as Exclude<SpaceCategory, 'all'>)) {
    return raw as Exclude<SpaceCategory, 'all'>;
  }
  return 'lofi';
}

export function getSpaceThumbnailUrl(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${youtubeId}/mqdefault.jpg`;
}

export function toggleFavoriteSpace(favorites: string[], youtubeId: string): string[] {
  const clean = youtubeId.trim();
  if (!clean) return favorites;
  return favorites.includes(clean)
    ? favorites.filter(id => id !== clean)
    : [...favorites, clean];
}

export function loadFavoriteSpaceIds(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(ROOM_SPACE_FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveFavoriteSpaceIds(ids: string[]): void {
  try {
    const clean = ids.slice(0, 2000);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ROOM_SPACE_FAVORITES_KEY, JSON.stringify(clean));
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(SPACES_FAVORITES_EVENT, { detail: clean }));
    }
  } catch {}
}

export function loadCustomSpaces(): SpacePreset[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(ROOM_CUSTOM_SPACES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: SpacePreset[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const ytId = typeof (item as SpacePreset).youtubeId === 'string' ? (item as SpacePreset).youtubeId.trim() : '';
      if (!ytId || seen.has(ytId)) continue;
      seen.add(ytId);
      out.push({
        youtubeId: ytId,
        title: String((item as SpacePreset).title || `YouTube Space (${ytId})`).slice(0, 80),
        author: String((item as SpacePreset).author || 'YouTube').slice(0, 50),
        category: normalizeCategory((item as SpacePreset).category),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function saveCustomSpaces(spaces: SpacePreset[]): void {
  try {
    const clean = spaces.slice(0, 60);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ROOM_CUSTOM_SPACES_KEY, JSON.stringify(clean));
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(SPACES_CUSTOM_EVENT, { detail: clean }));
    }
  } catch {}
}

export function upsertCustomSpace(preset: SpacePreset): SpacePreset[] {
  const cleanId = preset.youtubeId.trim();
  if (!cleanId) return loadCustomSpaces();
  const normalized: SpacePreset = {
    youtubeId: cleanId,
    title: (preset.title || `YouTube Space (${cleanId})`).trim().slice(0, 80),
    author: (preset.author || 'YouTube').trim().slice(0, 50),
    category: normalizeCategory(preset.category),
  };
  const existing = loadCustomSpaces().filter(s => s.youtubeId !== cleanId);
  const next = [normalized, ...existing].slice(0, 60);
  saveCustomSpaces(next);
  return next;
}

/**
 * Builds a deduplicated pool of all known Spaces including live search results,
 * persisted custom pasted YouTube links, the active room space, curated presets,
 * saved YouTube links, and synthesized fallback entries for any favorited ID so
 * a favorited link never disappears from the Favorites tab.
 */
export function buildRoomSpacesPool(options: {
  customSpaces?: SpacePreset[];
  liveResults?: SpacePreset[];
  activeSpace?: RoomSpace | null;
  favoriteIds?: string[];
  includeSavedLinks?: boolean;
} = {}): SpacePreset[] {
  const seen = new Set<string>();
  const combined: SpacePreset[] = [];

  const pushUnique = (sp: SpacePreset | null | undefined) => {
    if (!sp || !sp.youtubeId) return;
    const id = sp.youtubeId.trim();
    if (!id || seen.has(id)) return;
    seen.add(id);
    combined.push({ ...sp, youtubeId: id });
  };

  for (const item of options.liveResults || []) pushUnique(item);
  for (const item of options.customSpaces || []) pushUnique(item);

  if (options.activeSpace?.youtubeId) {
    pushUnique({
      youtubeId: options.activeSpace.youtubeId,
      title: options.activeSpace.title || `YouTube Space (${options.activeSpace.youtubeId})`,
      author: options.activeSpace.author || 'YouTube',
      category: normalizeCategory(options.activeSpace.category),
    });
  }

  for (const item of CURATED_ROOM_SPACES) pushUnique(item);

  if (options.includeSavedLinks !== false) {
    try {
      for (const link of getSavedLinks()) {
        if (INITIAL_SAVED_LINKS.some(seed => seed.id === link.id)) continue;
        if (link.youtubeId) {
          pushUnique({
            youtubeId: link.youtubeId,
            title: link.title || `YouTube Space (${link.youtubeId})`,
            author: 'Saved Link',
            category: 'lofi',
          });
        }
      }
    } catch {}
  }

  for (const favId of options.favoriteIds || []) {
    const clean = favId.trim();
    if (clean && !seen.has(clean)) {
      pushUnique({
        youtubeId: clean,
        title: `YouTube Space (${clean})`,
        author: 'Saved Favorite',
        category: 'lofi',
      });
    }
  }

  return combined;
}

export function filterRoomSpaces(
  spaces: SpacePreset[],
  options: {
    category: SpaceCategory;
    query: string;
    favoritesOnly: boolean;
    favoriteIds: string[];
  }
): SpacePreset[] {
  const rawQ = (options.query || '').trim();
  const isUrl = !!extractYouTubeId(rawQ) && (/^https?:|youtu\.?be/i.test(rawQ) || spaces.some(s => s.youtubeId === rawQ));
  const q = isUrl ? '' : rawQ.toLowerCase();

  return spaces.filter(sp => {
    if (options.favoritesOnly && !options.favoriteIds.includes(sp.youtubeId)) {
      return false;
    }
    if (options.category !== 'all' && sp.category !== options.category) {
      return false;
    }
    if (!q) return true;
    return (
      sp.city?.toLowerCase().includes(q) ||
      sp.title.toLowerCase().includes(q) ||
      sp.author.toLowerCase().includes(q) ||
      sp.category.toLowerCase().includes(q)
    );
  });
}

/**
 * Fetch real YouTube video title & channel via oEmbed/noembed without exposing secrets.
 */
export async function fetchYouTubeSpaceMeta(
  youtubeId: string
): Promise<{ title: string; author: string }> {
  const fallback = {
    title: `YouTube Space (${youtubeId})`,
    author: 'YouTube',
  };
  const watchUrl = `https://www.youtube.com/watch?v=${youtubeId}`;

  const tryEndpoints = [
    `https://noembed.com/embed?url=${encodeURIComponent(watchUrl)}`,
    `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
  ];

  for (const endpoint of tryEndpoints) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3200);
      const res = await fetch(endpoint, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      if (data && typeof data.title === 'string' && data.title.trim()) {
        return {
          title: data.title.trim().slice(0, 80),
          author:
            typeof data.author_name === 'string' && data.author_name.trim()
              ? data.author_name.trim().slice(0, 50)
              : 'YouTube',
        };
      }
    } catch {
      // Try next endpoint or fall back cleanly
    }
  }
  return fallback;
}

/**
 * Search live YouTube ambient/study spaces through Peakus server proxy (/api/youtube/search)
 * so API keys stay server-side, returning clean SpacePreset cards.
 */
export async function searchLiveYouTubeSpaces(query: string): Promise<SpacePreset[]> {
  const clean = query.trim();
  if (!clean) return [];

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(
      `/api/youtube/search?scope=spaces&maxResults=8&q=${encodeURIComponent(clean)}`,
      { signal: ctrl.signal }
    );
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: Array<{ youtubeId?: string; title?: string; channel?: string }> };
    if (!Array.isArray(data?.results)) return [];

    return data.results
      .map((item): SpacePreset | null => {
        const id = item?.youtubeId;
        if (typeof id !== 'string' || !id) return null;
        return {
          youtubeId: id,
          title: String(item.title || `Space ${id}`).slice(0, 80),
          author: String(item.channel || 'YouTube').slice(0, 50),
          category: 'lofi',
        };
      })
      .filter((x: SpacePreset | null): x is SpacePreset => x !== null);
  } catch {
    return [];
  }
}
