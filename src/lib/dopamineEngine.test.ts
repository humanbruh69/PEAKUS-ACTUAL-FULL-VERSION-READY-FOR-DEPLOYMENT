import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMBO_WINDOW_MS,
  DEFAULT_DOPAMINE_STATS,
  MAX_COMBO_MULTIPLIER,
  XP_PER_TODO,
  awardSessionXp,
  awardTodoXp,
  computeLevelFromXp,
  decayComboIfExpired,
  getLiveCombo,
  sanitizeDopaminePrefs,
  sanitizeDopamineStats,
  xpNeededForLevel,
} from './dopamineEngine';

test('computeLevelFromXp calculates scaling level boundaries and ratios accurately', () => {
  const lv1 = computeLevelFromXp(0);
  assert.equal(lv1.level, 1);
  assert.equal(lv1.xpInLevel, 0);
  assert.equal(lv1.xpForNextLevel, 100);
  assert.equal(lv1.progressPercent, 0);

  const almostLv2 = computeLevelFromXp(99);
  assert.equal(almostLv2.level, 1);
  assert.equal(almostLv2.xpInLevel, 99);
  assert.equal(almostLv2.progressPercent, 99);

  const exactLv2 = computeLevelFromXp(100);
  assert.equal(exactLv2.level, 2);
  assert.equal(exactLv2.xpInLevel, 0);
  assert.equal(exactLv2.xpForNextLevel, xpNeededForLevel(2)); // 160

  const lv3 = computeLevelFromXp(100 + 160 + 80);
  assert.equal(lv3.level, 3);
  assert.equal(lv3.xpInLevel, 80);
  assert.equal(lv3.xpForNextLevel, 220);
});

test('awardTodoXp increments combo inside combo window and boosts XP accordingly', () => {
  const t0 = 1_000_000;
  const first = awardTodoXp(DEFAULT_DOPAMINE_STATS, t0);
  assert.equal(first.combo, 1);
  assert.equal(first.xpGained, XP_PER_TODO); // 25 XP
  assert.equal(first.nextStats.completedTodos, 1);
  assert.equal(first.nextStats.bestCombo, 1);

  const second = awardTodoXp(first.nextStats, t0 + 4_000);
  assert.equal(second.combo, 2);
  assert.equal(second.xpGained, XP_PER_TODO + 5); // 30 XP
  assert.equal(second.nextStats.xp, 55);
  assert.equal(second.nextStats.bestCombo, 2);

  const third = awardTodoXp(second.nextStats, t0 + 8_000);
  assert.equal(third.combo, 3);
  assert.equal(third.xpGained, XP_PER_TODO + 10); // 35 XP
  assert.equal(third.nextStats.xp, 90);

  // 4th check-off crosses 100 XP threshold -> level 2!
  const fourth = awardTodoXp(third.nextStats, t0 + 12_000);
  assert.equal(fourth.combo, 4);
  assert.equal(fourth.leveledUp, true);
  assert.equal(fourth.levelInfo.level, 2);
});

test('combo resets cleanly when COMBO_WINDOW_MS expires', () => {
  const t0 = 5_000_000;
  const r1 = awardTodoXp(DEFAULT_DOPAMINE_STATS, t0);
  const r2 = awardTodoXp(r1.nextStats, t0 + 1_000);
  assert.equal(getLiveCombo(r2.nextStats, t0 + 1_500), 2);
  assert.equal(getLiveCombo(r2.nextStats, t0 + 1_000 + COMBO_WINDOW_MS + 1), 0);

  const decayed = decayComboIfExpired(r2.nextStats, t0 + 1_000 + COMBO_WINDOW_MS + 1);
  assert.equal(decayed.combo, 0);
  assert.equal(decayed.bestCombo, 2);

  // Next completion starts fresh at combo 1
  const r3 = awardTodoXp(decayed, t0 + 1_000 + COMBO_WINDOW_MS + 50);
  assert.equal(r3.combo, 1);
  assert.equal(r3.nextStats.bestCombo, 2);
});

test('combo caps at MAX_COMBO_MULTIPLIER and awardSessionXp grants larger focus XP', () => {
  let stats = { ...DEFAULT_DOPAMINE_STATS };
  let now = 10_000;
  for (let i = 0; i < 15; i++) {
    now += 500;
    stats = awardTodoXp(stats, now).nextStats;
  }
  assert.equal(stats.combo, MAX_COMBO_MULTIPLIER);
  assert.equal(stats.bestCombo, MAX_COMBO_MULTIPLIER);

  const sess = awardSessionXp(DEFAULT_DOPAMINE_STATS, 50 * 60 * 1000, now + 1000);
  assert.ok(sess.xpGained >= 60);
  assert.equal(sess.nextStats.completedSessions, 1);
});

test('sanitizeDopamineStats and sanitizeDopaminePrefs handle malformed inputs gracefully', () => {
  const badStats = sanitizeDopamineStats({
    xp: -50,
    combo: 999,
    bestCombo: 'nope',
    completedTodos: -3,
  });
  assert.equal(badStats.xp, 0);
  assert.equal(badStats.level, 1);
  assert.equal(badStats.combo, MAX_COMBO_MULTIPLIER);
  assert.equal(badStats.bestCombo, MAX_COMBO_MULTIPLIER);
  assert.equal(badStats.completedTodos, 0);

  const goodPrefs = sanitizeDopaminePrefs({ soundFxEnabled: false, keystrokesEnabled: 'invalid' });
  assert.equal(goodPrefs.soundFxEnabled, false);
  assert.equal(goodPrefs.keystrokesEnabled, true);
});
