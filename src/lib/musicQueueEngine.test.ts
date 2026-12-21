import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MUSIC_QUEUE_STATE,
  enqueueMusicTrack,
  removeMusicQueueItem,
  reorderMusicQueueItem,
  clearMusicQueue,
  resolveNextQueuedTrack,
  sanitizeMusicQueueState,
} from './musicQueueEngine';

test('enqueueMusicTrack adds valid tracks, deduplicates by youtubeId, and resolves thumbnails safely', () => {
  let st = DEFAULT_MUSIC_QUEUE_STATE;
  const r1 = enqueueMusicTrack(
    st,
    {
      youtubeId: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
      title: 'Lofi Beats',
      channel: 'Lofi Girl',
      duration: 'Live',
      thumbnailUrl: 'javascript:alert(1)',
    },
    100
  );
  assert.equal(r1.added, true);
  assert.equal(r1.state.items.length, 1);
  assert.equal(r1.state.items[0].youtubeId, 'jfKfPfyJRdk');
  assert.equal(r1.state.items[0].thumbnailUrl, 'https://i.ytimg.com/vi/jfKfPfyJRdk/mqdefault.jpg');

  const r2 = enqueueMusicTrack(
    r1.state,
    {
      youtubeId: 'jfKfPfyJRdk',
      title: 'Lofi Beats Updated',
      channel: 'Lofi Girl',
    },
    200
  );
  assert.equal(r2.added, false);
  assert.equal(r2.state.items.length, 1);
  assert.equal(r2.state.items[0].title, 'Lofi Beats Updated');

  const invalid = enqueueMusicTrack(r2.state, { youtubeId: 'bad-id', title: 'Nope' }, 300);
  assert.equal(invalid.added, false);
  assert.equal(invalid.state.items.length, 1);
});

test('reorderMusicQueueItem, removeMusicQueueItem, and clearMusicQueue update queue order cleanly', () => {
  let st = DEFAULT_MUSIC_QUEUE_STATE;
  st = enqueueMusicTrack(st, { youtubeId: 'jfKfPfyJRdk', title: 'Track 1' }, 1).state;
  st = enqueueMusicTrack(st, { youtubeId: '4xDzrJKXOOY', title: 'Track 2' }, 2).state;
  st = enqueueMusicTrack(st, { youtubeId: 'n61ULEU7CO0', title: 'Track 3' }, 3).state;

  const movedUp = reorderMusicQueueItem(st, 'n61ULEU7CO0', 'up');
  assert.deepEqual(
    movedUp.items.map(i => i.youtubeId),
    ['jfKfPfyJRdk', 'n61ULEU7CO0', '4xDzrJKXOOY']
  );

  const removed = removeMusicQueueItem(movedUp, 'n61ULEU7CO0');
  assert.deepEqual(
    removed.items.map(i => i.youtubeId),
    ['jfKfPfyJRdk', '4xDzrJKXOOY']
  );

  const cleared = clearMusicQueue(removed);
  assert.equal(cleared.items.length, 0);
});

test('resolveNextQueuedTrack advances through queue, wraps around, and respects repeatOne', () => {
  let st = DEFAULT_MUSIC_QUEUE_STATE;
  st = enqueueMusicTrack(st, { youtubeId: 'jfKfPfyJRdk', title: 'Track 1' }, 1).state;
  st = enqueueMusicTrack(st, { youtubeId: '4xDzrJKXOOY', title: 'Track 2' }, 2).state;

  assert.equal(resolveNextQueuedTrack(st, 'otherVideo1')?.youtubeId, 'jfKfPfyJRdk');
  assert.equal(resolveNextQueuedTrack(st, 'jfKfPfyJRdk')?.youtubeId, '4xDzrJKXOOY');
  assert.equal(resolveNextQueuedTrack(st, '4xDzrJKXOOY')?.youtubeId, 'jfKfPfyJRdk');

  const repeatSt = { ...st, repeatOne: true };
  assert.equal(resolveNextQueuedTrack(repeatSt, 'jfKfPfyJRdk', false), null);
  assert.equal(resolveNextQueuedTrack(repeatSt, 'jfKfPfyJRdk', true)?.youtubeId, '4xDzrJKXOOY');
});

test('sanitizeMusicQueueState drops malformed entries and preserves flags', () => {
  const clean = sanitizeMusicQueueState({
    repeatOne: true,
    autoAdvance: false,
    items: [
      null,
      { youtubeId: 'invalid', title: 'Bad' },
      { youtubeId: 'jfKfPfyJRdk', title: 'Good Track', channel: 'Ch' },
      { youtubeId: 'jfKfPfyJRdk', title: 'Dup Track' },
    ],
  });
  assert.equal(clean.repeatOne, true);
  assert.equal(clean.autoAdvance, false);
  assert.equal(clean.items.length, 1);
  assert.equal(clean.items[0].youtubeId, 'jfKfPfyJRdk');
});
