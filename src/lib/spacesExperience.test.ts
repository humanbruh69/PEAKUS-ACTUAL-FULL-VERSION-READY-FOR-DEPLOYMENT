import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ZEN_PILL_AUTO_HIDE_MS,
  clampSpaceVolume,
  computeSyncedSpacePositionSeconds,
  formatSpaceTime,
  getSpaceAudioBlockMessage,
  getSpacePhaseOptions,
  getSpaceVolumeFillPercent,
  isSpaceRoomActive,
  resolveBackgroundYouTubeAudio,
  shouldAutoHideZenPill,
  shouldSeekForSyncDrift,
} from './spacesExperience';

test('isSpaceRoomActive enforces active non-closed room presence', () => {
  assert.equal(isSpaceRoomActive(null, null), false);
  assert.equal(isSpaceRoomActive('', null), false);
  assert.equal(isSpaceRoomActive('PEAK99', null), false);
  assert.equal(isSpaceRoomActive(null, { code: 'PEAK99' }), false);
  assert.equal(isSpaceRoomActive('PEAK99', { code: 'PEAK99', closed: true }), false);
  assert.equal(isSpaceRoomActive('PEAK99', { code: 'PEAK99' }), true);
});

test('getSpacePhaseOptions uses Focus instead of Pomodoro across languages', () => {
  const en = getSpacePhaseOptions('en');
  assert.deepEqual(en, [
    { key: 'focus', label: 'Focus' },
    { key: 'short', label: 'Short Break' },
    { key: 'long', label: 'Long Break' },
  ]);
  for (const opt of en) {
    assert.equal(opt.label.toLowerCase().includes('pomodoro'), false);
  }
  const es = getSpacePhaseOptions('es');
  assert.equal(es[0].label, 'Foco');
});

test('shouldAutoHideZenPill hides after 10 seconds unless hovered or paused', () => {
  assert.equal(ZEN_PILL_AUTO_HIDE_MS, 10_000);
  assert.equal(
    shouldAutoHideZenPill({ zenMode: false, isHoveredOrFocused: false, elapsedSinceActivityMs: 15_000 }),
    false
  );
  assert.equal(
    shouldAutoHideZenPill({ zenMode: true, isHoveredOrFocused: false, elapsedSinceActivityMs: 9_999 }),
    false
  );
  assert.equal(
    shouldAutoHideZenPill({ zenMode: true, isHoveredOrFocused: false, elapsedSinceActivityMs: 10_000 }),
    true
  );
  assert.equal(
    shouldAutoHideZenPill({ zenMode: true, isHoveredOrFocused: true, elapsedSinceActivityMs: 25_000 }),
    false
  );
});

test('resolveBackgroundYouTubeAudio strictly isolates Space audio from Home, Focus, and Ambient tabs', () => {
  for (const personalMode of ['home', 'focus', 'ambient'] as const) {
    assert.deepEqual(
      resolveBackgroundYouTubeAudio({
        mode: personalMode,
        inRoom: true,
        bgKind: 'youtube',
        youtubeId: 'n61ULEU7CO0',
        spaceMuted: false,
        spaceVolume: 90,
      }),
      {
        allowAudio: false,
        muted: true,
        sendVolume: false,
        volume: 0,
      }
    );
  }

  // Outside a room, Spaces must also remain muted
  assert.deepEqual(
    resolveBackgroundYouTubeAudio({
      mode: 'spaces',
      inRoom: false,
      bgKind: 'youtube',
      youtubeId: 'n61ULEU7CO0',
      spaceMuted: false,
      spaceVolume: 75,
    }),
    {
      allowAudio: false,
      muted: true,
      sendVolume: false,
      volume: 0,
    }
  );

  // Inside an active room in Spaces mode, unmuted space volume applies cleanly
  assert.deepEqual(
    resolveBackgroundYouTubeAudio({
      mode: 'spaces',
      inRoom: true,
      bgKind: 'youtube',
      youtubeId: 'n61ULEU7CO0',
      spaceMuted: false,
      spaceVolume: 75,
    }),
    {
      allowAudio: true,
      muted: false,
      sendVolume: true,
      volume: 75,
    }
  );

  // When muted inside Spaces, do not broadcast setVolume
  assert.deepEqual(
    resolveBackgroundYouTubeAudio({
      mode: 'spaces',
      inRoom: true,
      bgKind: 'youtube',
      youtubeId: 'n61ULEU7CO0',
      spaceMuted: true,
      spaceVolume: 75,
    }),
    {
      allowAudio: true,
      muted: true,
      sendVolume: false,
      volume: 75,
    }
  );
});

test('getSpaceVolumeFillPercent and clampSpaceVolume avoid stuck 50% track fill', () => {
  assert.equal(clampSpaceVolume(-10), 0);
  assert.equal(clampSpaceVolume(130), 100);
  assert.equal(getSpaceVolumeFillPercent(true, 80), '0%');
  assert.equal(getSpaceVolumeFillPercent(false, 0), '0%');
  assert.equal(getSpaceVolumeFillPercent(false, 35), '35%');
  assert.equal(getSpaceVolumeFillPercent(false, 100), '100%');
});

test('computeSyncedSpacePositionSeconds advances from anchor and wraps cleanly around video duration', () => {
  assert.equal(computeSyncedSpacePositionSeconds(null, 50_000), 0);
  assert.equal(
    computeSyncedSpacePositionSeconds({ anchorSeconds: 120, startedAt: 10_000 }, 40_000),
    150
  );
  // Modulo wraparound for looping 600s video
  assert.equal(
    computeSyncedSpacePositionSeconds(
      { anchorSeconds: 590, startedAt: 10_000, durationSeconds: 600 },
      35_000
    ),
    15
  );
  // Future startedAt skew clamps safely to anchor
  assert.equal(
    computeSyncedSpacePositionSeconds({ anchorSeconds: 45, startedAt: 50_000 }, 40_000),
    45
  );
});

test('shouldSeekForSyncDrift avoids micro-jitter seeks and respects wraparound boundary', () => {
  assert.equal(shouldSeekForSyncDrift(100, 101.5, 600), false);
  assert.equal(shouldSeekForSyncDrift(100, 104, 600), true);
  // Wraparound boundary: 599s and 0.5s are only 1.5s apart in a 600s loop
  assert.equal(shouldSeekForSyncDrift(599, 0.5, 600), false);
  assert.equal(shouldSeekForSyncDrift(590, 5, 600), true);
});

test('formatSpaceTime and getSpaceAudioBlockMessage produce expected UI strings', () => {
  assert.equal(formatSpaceTime(0), '0:00');
  assert.equal(formatSpaceTime(95), '1:35');
  assert.equal(formatSpaceTime(3665), '1:01:05');
  assert.equal(getSpaceAudioBlockMessage(null), null);
  assert.match(getSpaceAudioBlockMessage('music') || '', /personal Music is playing/i);
  assert.match(getSpaceAudioBlockMessage('studyTube') || '', /StudyTube is active/i);
});
