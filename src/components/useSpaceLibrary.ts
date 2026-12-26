import { useEffect, useMemo, useState } from 'react';
import { emptyFilters, matchesDestination, readList, rememberScene } from '../lib/spaceAtlas';
import {
  CURATED_ROOM_SPACES, buildRoomSpacesPool, filterRoomSpaces,
  type RoomSpace, type SpacePreset, type SpaceCategory,
} from '../lib/spacesCatalog';

const recentKey = 'peakus.spaces.recent';
const namesKey = 'peakus.spaces.collections';
const listKey = (name: string) => 'peakus.spaces.collection.' + name;

export function useSpaceLibrary(customSpaces: SpacePreset[], favoriteIds: string[], activeSpace?: RoomSpace | null) {
  const [catalog, setCatalog] = useState<SpacePreset[]>([]);
  const [category, setCategory] = useState<SpaceCategory>('all');
  const [tab, setTab] = useState<'videos' | 'favorites' | 'recent' | 'collection'>('videos');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(emptyFilters);
  const [limit, setLimit] = useState(24);
  const [recent, setRecent] = useState(() => readList(recentKey));
  const [collections, setCollections] = useState(() => readList(namesKey));
  const [collection, setCollection] = useState('');
  const [changes, setChanges] = useState(0);
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const [channels, setChannels] = useState<Record<string, string>>({});
  const [blocked, setBlocked] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let disposed = false;
    import('../lib/destinations.json').then(({ default: scenes }) => {
      if (!disposed) setCatalog(scenes as SpacePreset[]);
    }).catch(() => { if (!disposed) setFailed(true); });
    const controller = new AbortController();
    fetch('/api/spaces/status', { signal: controller.signal })
      .then(response => response.ok && response.headers.get('content-type')?.includes('application/json')
        ? response.json() : null)
      .then(status => {
        if (disposed || !status || !Array.isArray(status.unavailable)) return;
        setBlocked(status.unavailable);
        setChannels(status.channels || {});
      }).catch(() => { /* The bundled list remains usable offline. */ });
    return () => { disposed = true; controller.abort(); };
  }, []);

  const catalogIds = useMemo(() => new Set([...CURATED_ROOM_SPACES, ...catalog].map(s => s.youtubeId)), [catalog]);
  const all = useMemo(() => buildRoomSpacesPool({
    // Surface every category on the first page without moving already loaded cards.
    liveResults: [...CURATED_ROOM_SPACES.slice(0, 6), ...catalog.slice(0, 12),
      ...CURATED_ROOM_SPACES.slice(6), ...catalog.slice(12)],
    customSpaces, favoriteIds, activeSpace,
  }).map(scene => channels[scene.youtubeId] ? { ...scene, author: channels[scene.youtubeId] } : scene),
    [catalog, customSpaces, favoriteIds, activeSpace, channels]);
  const results = useMemo(() => {
    const ids = tab === 'recent' ? recent : tab === 'collection' ? readList(listKey(collection)) : null;
    const rank = new Map(ids?.map((id, index) => [id, index]));
    const matches = filterRoomSpaces(all, { category, query, favoritesOnly: tab === 'favorites', favoriteIds })
      .filter(scene => !blocked.includes(scene.youtubeId) && (!ids || rank.has(scene.youtubeId)) && matchesDestination(scene, filters));
    return ids ? matches.sort((a,b) => rank.get(a.youtubeId)! - rank.get(b.youtubeId)!) : matches;
  }, [all, tab, category, query, filters, favoriteIds, recent, collection, changes, blocked]);
  useEffect(() => { setLimit(24); }, [category, tab, query, filters, collection]);

  function reset() {
    setQuery('');
    setCategory('all');
    setFilters(emptyFilters);
    setTab('videos');
    setCollection('');
  }
  function remember(id: string) {
    const next = rememberScene(recent, id);
    setRecent(next);
    try { localStorage.setItem(recentKey, JSON.stringify(next)); } catch { /* session only */ }
  }
  function toggleCollection(name: string, id: string) {
    const ids = readList(listKey(name));
    const next = ids.includes(id) ? ids.filter(item => item !== id) : [id, ...ids];
    const names = collections.filter(item => item !== name);
    if (next.length) names.unshift(name);
    localStorage.setItem(listKey(name), JSON.stringify(next));
    localStorage.setItem(namesKey, JSON.stringify(names));
    setCollections(names);
    if (!next.length && collection === name) reset();
    setChanges(n => n + 1);
  }
  return {
    all, catalogIds, results, category, setCategory, filters, setFilters, tab, setTab, query, setQuery,
    reset, limit, setLimit, remember, collections, collection, setCollection, toggleCollection,
    contains: (name: string, id: string) => readList(listKey(name)).includes(id),
    unavailable, setUnavailable, failed,
  };
}
