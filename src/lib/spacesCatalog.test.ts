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

test('every Spaces category has five distinct YouTube scenes', () => {
  assert.equal(buildRoomSpacesPool().length, 30);
  const ids = new Set<string>();
  for (const { youtubeId, title, author } of CURATED_ROOM_SPACES) {
    assert.match(youtubeId, /^[A-Za-z0-9_-]{11}$/);
    assert.ok(title.trim() && author.trim());
    assert.ok(!ids.has(youtubeId), youtubeId);
    ids.add(youtubeId);
  }
  for (const { id } of SPACE_CATEGORIES) {
    if (id === 'all') continue;
    assert.equal(CURATED_ROOM_SPACES.filter(scene => scene.category === id).length, 5, id);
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
