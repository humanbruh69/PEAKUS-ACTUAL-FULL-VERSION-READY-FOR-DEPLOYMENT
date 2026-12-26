import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURATED_STUDY_VIDEOS,
  addStudyBookmark,
  clampPanOffset,
  clampPlaybackRate,
  clampZoomScale,
  computeScrubSecondsFromPointer,
  createDefaultBookmarkLabel,
  decodeHtmlEntities,
  extractYouTubeId,
  filterStudyTubeItems,
  formatBookmarkNoteLine,
  formatStudyTime,
  normalizeAbLoop,
  parseIso8601Duration,
  removeStudyBookmark,
  removeStudyTubeItem,
  sanitizeStudyTubeState,
  sanitizeYouTubeSearchResults,
  setStudyItemPlaybackRate,
  setStudyPlayerAudio,
  setStudyPlayerCaptions,
  shouldLoopJump,
  adjacentPlaybackRate,
  snapRateToAvailable,
  stepPlaybackRate,
  stepZoomScale,
  togglePinStudyTubeItem,
  updateStudyTubeMetadata,
  updateStudyTubePosition,
  upsertStudyTubeVideo,
  type StudyTubeState,
} from './studyTubeEngine';

test('extractYouTubeId parses watch, short, embed, live, and raw 11-char IDs', () => {
  assert.equal(extractYouTubeId('jfKfPfyJRdk'), 'jfKfPfyJRdk');
  assert.equal(extractYouTubeId('https://www.youtube.com/watch?v=_uQrJ0TkZlc&t=42s'), '_uQrJ0TkZlc');
  assert.equal(extractYouTubeId('https://youtu.be/dQw4w9WgXcQ?si=abc'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://www.youtube.com/shorts/abcdefghijk'), 'abcdefghijk');
  assert.equal(extractYouTubeId('https://www.youtube.com/live/12345678901'), '12345678901');
  assert.equal(extractYouTubeId('not a url'), null);
});

test('formatStudyTime formats seconds cleanly as M:SS or H:MM:SS', () => {
  assert.equal(formatStudyTime(0), '0:00');
  assert.equal(formatStudyTime(9), '0:09');
  assert.equal(formatStudyTime(125), '2:05');
  assert.equal(formatStudyTime(3661), '1:01:01');
});

test('upsertStudyTubeVideo adds custom URL and resolves metadata without duplicating list entries', () => {
  const initial: StudyTubeState = {
    items: [...CURATED_STUDY_VIDEOS],
    currentId: CURATED_STUDY_VIDEOS[0].youtubeId,
  };

  const first = upsertStudyTubeVideo(initial, 'https://youtu.be/dQw4w9WgXcQ', 1000);
  assert.ok(first.added);
  assert.equal(first.reused, false);
  assert.equal(first.state.currentId, 'dQw4w9WgXcQ');
  assert.equal(first.state.items.length, CURATED_STUDY_VIDEOS.length + 1);

  const enriched = updateStudyTubeMetadata(first.state, 'dQw4w9WgXcQ', {
    title: 'Linear Algebra Lecture 1',
    channel: 'MIT OpenCourseWare',
  });
  assert.equal(enriched.items[0].title, 'Linear Algebra Lecture 1');
  assert.equal(enriched.items[0].channel, 'MIT OpenCourseWare');

  const second = upsertStudyTubeVideo(enriched, 'dQw4w9WgXcQ', 2000);
  assert.equal(second.reused, true);
  assert.equal(second.state.items.length, CURATED_STUDY_VIDEOS.length + 1);
  assert.equal(second.state.currentId, 'dQw4w9WgXcQ');

  const invalid = upsertStudyTubeVideo(initial, 'hello world');
  assert.equal(invalid.added, null);
});

test('filterStudyTubeItems filters cleanly across All, Saved, Lectures, and Focus Music tabs', () => {
  const saved = filterStudyTubeItems(CURATED_STUDY_VIDEOS, 'saved');
  assert.ok(saved.every(v => v.isPinned || v.category === 'custom'));

  const lectures = filterStudyTubeItems(CURATED_STUDY_VIDEOS, 'lectures');
  assert.ok(lectures.every(v => v.category === 'lecture' || v.category === 'custom'));
  assert.ok(lectures.some(v => v.youtubeId === 'WUvTyaaNkzM'));

  const music = filterStudyTubeItems(CURATED_STUDY_VIDEOS, 'music');
  assert.ok(music.every(v => v.category === 'lofi' || v.category === 'ambient'));
});

test('togglePin, removeStudyTubeItem, and updateStudyTubePosition maintain valid currentId', () => {
  let state: StudyTubeState = {
    items: [...CURATED_STUDY_VIDEOS],
    currentId: CURATED_STUDY_VIDEOS[0].youtubeId,
  };

  state = togglePinStudyTubeItem(state, 'st-3');
  assert.equal(state.items.find(i => i.id === 'st-3')?.isPinned, true);

  state = updateStudyTubePosition(state, CURATED_STUDY_VIDEOS[0].youtubeId, 94.8);
  assert.equal(state.items[0].lastPosition, 94);

  state = removeStudyTubeItem(state, CURATED_STUDY_VIDEOS[0].id);
  assert.equal(state.currentId, CURATED_STUDY_VIDEOS[1].youtubeId);
});

test('playback rate clamping, stepping, snapping, and per-video persistence work cleanly', () => {
  assert.equal(clampPlaybackRate(0.1), 0.25);
  assert.equal(clampPlaybackRate(4.2), 4);
  assert.equal(stepPlaybackRate(1.1, 0.1), 1.2);
  assert.equal(snapRateToAvailable(1.3, [0.5, 1, 1.25, 1.5, 2]), 1.25);

  let state: StudyTubeState = {
    items: [...CURATED_STUDY_VIDEOS],
    currentId: CURATED_STUDY_VIDEOS[2].youtubeId,
  };
  state = setStudyItemPlaybackRate(state, '_uQrJ0TkZlc', 1.75);
  assert.equal(state.items.find(i => i.youtubeId === '_uQrJ0TkZlc')?.playbackRate, 1.75);
  state = setStudyPlayerAudio(state, { volume: 64, muted: true });
  assert.equal(state.volume, 64);
  assert.equal(state.muted, true);
  state = setStudyPlayerCaptions(state, true);
  assert.equal(state.captionsEnabled, true);
});

test('computeScrubSecondsFromPointer clamps pointer position cleanly across timeline bounds', () => {
  assert.equal(computeScrubSecondsFromPointer(50, 100, 400, 1000), 0);
  assert.equal(computeScrubSecondsFromPointer(300, 100, 400, 1000), 500);
  assert.equal(computeScrubSecondsFromPointer(900, 100, 400, 1000), 1000);
});

test('zoom scale and pan clamping keep zoomed lecture frame within viewport bounds', () => {
  assert.equal(clampZoomScale(0.5), 1);
  assert.equal(clampZoomScale(4), 2.5);
  assert.equal(stepZoomScale(1.25, 0.25), 1.5);

  assert.deepEqual(clampPanOffset({ x: 80, y: -40 }, 1, { width: 640, height: 360 }), {
    x: 0,
    y: 0,
  });
  // At 2x zoom in a 640x360 viewport, max pan is ±320 x ±180
  assert.deepEqual(clampPanOffset({ x: 500, y: -250 }, 2, { width: 640, height: 360 }), {
    x: 320,
    y: -180,
  });
});

test('lecture timestamp bookmarks add chronologically, validate non-empty labels, remove, and export to notes', () => {
  let state: StudyTubeState = {
    items: [...CURATED_STUDY_VIDEOS],
    currentId: 'WUvTyaaNkzM',
  };

  const blank = addStudyBookmark(state, 'WUvTyaaNkzM', 120, '   ', 100);
  assert.equal(blank.added, null);

  const b1 = addStudyBookmark(state, 'WUvTyaaNkzM', 862, 'Exam formula', 101);
  assert.ok(b1.added);
  const b2 = addStudyBookmark(b1.state, 'WUvTyaaNkzM', 145, createDefaultBookmarkLabel(145), 102);
  state = b2.state;

  const list = state.items.find(i => i.youtubeId === 'WUvTyaaNkzM')?.bookmarks || [];
  assert.equal(list.length, 2);
  assert.equal(list[0].timeSeconds, 145);
  assert.equal(list[1].label, 'Exam formula');

  const noteLine = formatBookmarkNoteLine('Essence of Calculus', 'WUvTyaaNkzM', 862, 'Exam formula');
  assert.ok(noteLine.includes('[14:22]'));
  assert.ok(noteLine.includes('Exam formula'));
  assert.ok(noteLine.includes('https://youtu.be/WUvTyaaNkzM?t=862'));

  state = removeStudyBookmark(state, 'WUvTyaaNkzM', list[0].id);
  assert.equal(state.items.find(i => i.youtubeId === 'WUvTyaaNkzM')?.bookmarks?.length, 1);

  const roundTrip = sanitizeStudyTubeState(JSON.parse(JSON.stringify(state)));
  assert.equal(roundTrip.items.find(i => i.youtubeId === 'WUvTyaaNkzM')?.bookmarks?.[0].label, 'Exam formula');
});

test('A-B loop validates range and triggers jump back to A at B', () => {
  const invalid = normalizeAbLoop({ aSeconds: 60, bSeconds: 60, active: true });
  assert.equal(invalid.active, false);

  const valid = normalizeAbLoop({ aSeconds: 60, bSeconds: 90, active: true });
  assert.equal(valid.active, true);
  assert.equal(shouldLoopJump(75, valid), null);
  assert.equal(shouldLoopJump(90, valid), 60);
});

test('YouTube search helpers decode entities, format ISO8601 durations, sanitize results, and filter queue', () => {
  assert.equal(decodeHtmlEntities('Calc &amp; Algebra &#39;Intro&#39;'), "Calc & Algebra 'Intro'");
  assert.equal(parseIso8601Duration('PT17M4S'), '17:04');
  assert.equal(parseIso8601Duration('PT1H4M9S'), '1:04:09');
  assert.equal(parseIso8601Duration('P0D'), 'Live');

  const results = sanitizeYouTubeSearchResults([
    {
      youtubeId: 'WUvTyaaNkzM',
      title: 'Essence of Calculus &amp; Limits',
      channel: '3Blue1Brown',
      duration: '17:04',
      thumbnailUrl: 'javascript:alert(1)',
    },
    { youtubeId: 'WUvTyaaNkzM', title: 'Duplicate' },
    { youtubeId: 'bad', title: 'Invalid ID' },
  ]);
  assert.equal(results.length, 1);
  assert.equal(results[0].title, 'Essence of Calculus & Limits');
  assert.equal(results[0].thumbnailUrl, 'https://i.ytimg.com/vi/WUvTyaaNkzM/mqdefault.jpg');

  const initial: StudyTubeState = {
    items: [...CURATED_STUDY_VIDEOS],
    currentId: CURATED_STUDY_VIDEOS[0].youtubeId,
  };
  const queued = upsertStudyTubeVideo(initial, 'dQw4w9WgXcQ', 5000, {
    title: 'Physics Lecture 1',
    channel: 'MIT',
    duration: '48:12',
    keepCurrent: true,
  });
  assert.equal(queued.state.currentId, CURATED_STUDY_VIDEOS[0].youtubeId);
  assert.equal(queued.added?.duration, '48:12');

  const matches = filterStudyTubeItems(queued.state.items, 'all', 'calculus');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].youtubeId, 'WUvTyaaNkzM');
});

test('speed shortcuts follow the actual rates offered by the embed', () => {
  const rates = [2, 1, 1.5, 4, 5];
  assert.equal(adjacentPlaybackRate(1.5, 1, rates), 2);
  assert.equal(adjacentPlaybackRate(2, -1, rates), 1.5);
  assert.equal(adjacentPlaybackRate(4, 1, rates), 4);
  assert.equal(adjacentPlaybackRate(1, -1, []), 1);
});
