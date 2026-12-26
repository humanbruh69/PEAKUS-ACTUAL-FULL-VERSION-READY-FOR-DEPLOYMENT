import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CURATED_ROOM_SPACES,
  SPACE_CATEGORIES,
  buildRoomSpacesPool,
  filterRoomSpaces,
  toggleFavoriteSpace,
  getSpaceThumbnailUrl,
} from './spacesCatalog';

import destinations from './destinations.json';
import { cities, emptyFilters, matchesDestination, rememberScene } from './spaceAtlas';
import { resolveBackgroundYouTubeAudio } from './spacesExperience';
import { checkVideos } from '../../scripts/spaceStatus';

test('the catalog combines a small built-in fallback with distinct destinations', () => {
  const scenes = [...CURATED_ROOM_SPACES, ...destinations];
  const totals: Record<string, number> = {
    drive: 150, city: 150, study: 100, cafe: 100, nature: 100, lofi: 100,
    window: 100, ocean: 50, library: 50, train: 50, beach: 50, neon: 50,
  };
  assert.equal(scenes.length, 1050);
  assert.equal(buildRoomSpacesPool().length, 30);
  const ids = new Set<string>();
  for (const { youtubeId, title, author } of scenes) {
    assert.match(youtubeId, /^[A-Za-z0-9_-]{11}$/);
    assert.ok(title.trim() && author.trim());
    assert.ok(!ids.has(youtubeId), youtubeId);
    ids.add(youtubeId);
  }
  for (const { id } of SPACE_CATEGORIES) {
    if (id === 'all') continue;
    assert.equal(scenes.filter(scene => scene.category === id).length, totals[id], id);
  }
});

test('filterRoomSpaces filters by category, query, and favorites while ignoring pasted URLs', () => {
  const cafes = filterRoomSpaces(CURATED_ROOM_SPACES, {
    category: 'cafe',
    query: '',
    favoritesOnly: false,
    favoriteIds: [],
  });
  assert.ok(cafes.length >= 2);
  assert.ok(cafes.every(c => c.category === 'cafe'));

  const favs = filterRoomSpaces(CURATED_ROOM_SPACES, {
    category: 'all',
    query: '',
    favoritesOnly: true,
    favoriteIds: ['8mDNtMx287o'],
  });
  assert.equal(favs.length, 1);
  assert.equal(favs[0].youtubeId, '8mDNtMx287o');

  const urlPasteResult = filterRoomSpaces(CURATED_ROOM_SPACES, {
    category: 'all',
    query: 'https://www.youtube.com/watch?v=n61ULEU7CO0',
    favoritesOnly: false,
    favoriteIds: [],
  });
  assert.equal(urlPasteResult.length, CURATED_ROOM_SPACES.length);
});

test('buildRoomSpacesPool keeps custom pasted spaces, active room space, and favorited IDs visible in Favorites', () => {
  const customSpace = {
    youtubeId: 'abc12345678',
    title: 'Custom Rainy Coding Desk',
    author: 'Indie Stream',
    category: 'lofi' as const,
  };
  const pool = buildRoomSpacesPool({
    customSpaces: [customSpace],
    favoriteIds: ['abc12345678', 'orphanFav999'],
    includeSavedLinks: false,
  });

  const favMatches = filterRoomSpaces(pool, {
    category: 'all',
    query: '',
    favoritesOnly: true,
    favoriteIds: ['abc12345678', 'orphanFav999'],
  });

  assert.equal(favMatches.length, 2);
  assert.equal(favMatches[0].title, 'Custom Rainy Coding Desk');
  assert.equal(favMatches[1].youtubeId, 'orphanFav999');
});

test('toggleFavoriteSpace adds and removes IDs cleanly and thumbnail helper uses i.ytimg.com', () => {
  const added = toggleFavoriteSpace([], 'n61ULEU7CO0');
  assert.deepEqual(added, ['n61ULEU7CO0']);
  const removed = toggleFavoriteSpace(added, 'n61ULEU7CO0');
  assert.deepEqual(removed, []);
  assert.equal(
    getSpaceThumbnailUrl('n61ULEU7CO0'),
    'https://i.ytimg.com/vi/n61ULEU7CO0/mqdefault.jpg'
  );
});

test('DEFAULTS.modes includes dedicated spaces mode with default lofi background', async () => {
  const { DEFAULTS } = await import('./constants');
  const { t } = await import('./i18n');
  assert.ok(DEFAULTS.modes.spaces, 'DEFAULTS.modes.spaces must be defined');
  assert.equal(DEFAULTS.modes.spaces.bg.kind, 'youtube');
  assert.equal(DEFAULTS.modes.spaces.bg.youtubeId, 'n61ULEU7CO0');

  assert.equal(t('modeSpaces', 'en'), 'Spaces');
  assert.equal(t('modeSpaces', 'ta'), 'இடங்கள்');
  assert.equal(t('modeSpaces', 'es'), 'Espacios');
});

test('all map destinations have matching videos and can combine location, weather and time', () => {
  for (const name of Object.keys(cities)) {
    assert.ok(destinations.some(scene => scene.city === name), name);
  }
  const scene = { ...CURATED_ROOM_SPACES[0], city: 'Tokyo', title: 'Rainy night walk' };
  const filters = { city: 'Tokyo', country: 'Japan', weather: 'Rain', time: 'Night' };
  assert.ok(matchesDestination(scene, filters));
  assert.ok(!matchesDestination(scene, { ...filters, weather: 'Snow' }));
  assert.ok(!matchesDestination(scene, { ...filters, country: 'France' }));
  assert.ok(matchesDestination(scene, emptyFilters));
  assert.deepEqual(rememberScene(['one', 'two'], 'two'), ['two', 'one']);
});

test('only an explicit solo session enables personal Spaces audio outside a room', () => {
  const params = { mode: 'spaces', bgKind: 'youtube', youtubeId: 'eJHlgJTHJ2U', inRoom: false,
    spaceMuted: false, spaceVolume: 33, soloActive: true };
  assert.ok(resolveBackgroundYouTubeAudio(params).allowAudio);
  assert.ok(!resolveBackgroundYouTubeAudio({ ...params, mode: 'focus' }).allowAudio);
  assert.ok(!resolveBackgroundYouTubeAudio({ ...params, soloActive: false }).allowAudio);
});

test('status refresh batches IDs and excludes missing, age-restricted and non-embeddable videos', async () => {
  const ids = destinations.slice(0, 51).map(v => v.youtubeId);
  let calls = 0;
  const result = await checkVideos(ids, 'test', async url => {
    calls++;
    assert.ok(!String(url).includes('test'));
    const batch = new URL(String(url)).searchParams.get('id')!.split(',');
    assert.ok(batch.length <= 50);
    return Response.json({ items: batch.filter(id => id !== ids[0]).map(id => ({
      id, snippet: { channelTitle: 'Channel' }, status: { embeddable: id !== ids[1], privacyStatus: 'public' },
      contentDetails: { contentRating: { ytRating: id === ids[2] ? 'ytAgeRestricted' : undefined } },
    })) });
  });
  assert.equal(calls, 2);
  assert.deepEqual(result.unavailable, ids.slice(0, 3));
  assert.equal(result.channels[ids[50]], 'Channel');
  await assert.rejects(checkVideos(ids, 'test', async () => new Response(null, { status: 403 })));
});
