import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBountyEarnToRecord,
  computeEarnedBounty,
  computeSeedBounty,
  diffLocalDateDays,
  evaluateSeedAndDecay,
  formatPosterBounty,
  getBountyTier,
  getIsoWeekKey,
  getNextBountyTierProgress,
  simulateBountyLifecycle,
} from './bountyEngine';

test('computeSeedBounty enforces max(100000 * level^2, focusHours * 1000000) and never returns 0', () => {
  // Level 1, 0h -> 100,000 minimum floor
  assert.equal(computeSeedBounty(1, 0), 100_000);
  assert.equal(computeSeedBounty(0, 0), 100_000);

  // Level 10, 5h -> max(10M, 5M) = 10M
  assert.equal(computeSeedBounty(10, 5), 10_000_000);

  // Level 5, 12h -> max(2.5M, 12M) = 12M
  assert.equal(computeSeedBounty(5, 12), 12_000_000);
});

test('computeEarnedBounty matches exact formula with hardcore and capped 20d streak bonus', () => {
  // 60m normal, 0 streak -> exact 1,000,000
  assert.equal(computeEarnedBounty(60, false, 0), 1_000_000);

  // 30m hardcore, 10 streak -> 500,000 * 1.25 * 1.10 = 687,500
  assert.equal(computeEarnedBounty(30, true, 10), 687_500);

  // Streak capped at 20 -> 50d streak gives same +20% as 20d streak
  assert.equal(computeEarnedBounty(60, false, 20), 1_200_000);
  assert.equal(computeEarnedBounty(60, false, 50), 1_200_000);
});

test('getBountyTier handles all tiers and enforces Pirate King dual threshold (5B + 5000h)', () => {
  assert.equal(getBountyTier(100_000, 0), 'Rookie');
  assert.equal(getBountyTier(49_999_999, 100), 'Rookie');
  assert.equal(getBountyTier(50_000_000, 10), 'Supernova');
  assert.equal(getBountyTier(300_000_000, 100), 'Warlord');
  assert.equal(getBountyTier(1_000_000_000, 400), 'Yonko');

  // 5B+ without 5000 focus hours must stay Yonko
  assert.equal(getBountyTier(5_500_000_000, 4999.9), 'Yonko');
  // 5B+ with 5000+ focus hours unlocks Pirate King
  assert.equal(getBountyTier(5_000_000_000, 5000), 'Pirate King');
});

test('getNextBountyTierProgress formats exact progress such as "52M to Yonko"', () => {
  const prog = getNextBountyTierProgress(948_000_000, 200);
  assert.equal(prog.currentTier.name, 'Warlord');
  assert.equal(prog.nextTier?.name, 'Yonko');
  assert.equal(prog.remainingLabel, '52M to Yonko');
  assert.equal(prog.progressPercent, 93);

  const blockedKing = getNextBountyTierProgress(5_200_000_000, 4200);
  assert.equal(blockedKing.currentTier.name, 'Yonko');
  assert.equal(blockedKing.nextTier?.name, 'Pirate King');
  assert.equal(blockedKing.remainingLabel, '800h focus to Pirate King');
});

test('evaluateSeedAndDecay consumes weekly Streak Freeze once per week, decays thereafter, and respects 60% peak floor & 15% cap', () => {
  const day1 = new Date(2026, 11, 1); // Tue Dec 1 2026
  const day3 = new Date(2026, 11, 3); // Thu Dec 3 2026 (missed Dec 2 -> missed = 1)
  const day6 = new Date(2026, 11, 6); // Sun Dec 6 2026 (same ISO week! missed Dec 2..5 -> missed = 4)

  const seeded = evaluateSeedAndDecay(null, { level: 10, totalFocusHours: 20, now: day1 });
  assert.equal(seeded.seededNow, true);
  assert.equal(seeded.decay.record.bounty, 20_000_000);
  assert.equal(seeded.decay.record.peakBounty, 20_000_000);

  // Day 3: missed = 1, weekly Streak Freeze is available -> consumed, penalty skipped
  const freezeCheck = evaluateSeedAndDecay(seeded.decay.record, {
    level: 10,
    totalFocusHours: 20,
    now: day3,
  });
  assert.equal(freezeCheck.decay.freezeConsumed, true);
  assert.equal(freezeCheck.decay.decayed, false);
  assert.equal(freezeCheck.decay.record.bounty, 20_000_000);
  assert.equal(freezeCheck.decay.record.streakFreezeWeek, getIsoWeekKey(day3));

  // Calling again same day (day3) does not re-apply
  const sameDay = evaluateSeedAndDecay(freezeCheck.decay.record, {
    level: 10,
    totalFocusHours: 20,
    now: day3,
  });
  assert.equal(sameDay.decay.skippedSameDay, true);
  assert.equal(sameDay.decay.record.bounty, 20_000_000);

  // Day 6 (still same week, freeze already spent): missed = 4 => 4% drop (19,200,000), streakReset = true
  const decayCheck = evaluateSeedAndDecay(freezeCheck.decay.record, {
    level: 10,
    totalFocusHours: 20,
    now: day6,
  });
  assert.equal(decayCheck.decay.decayed, true);
  assert.equal(decayCheck.decay.streakReset, true);
  assert.equal(decayCheck.decay.droppedAmount, 800_000);
  assert.equal(decayCheck.decay.record.bounty, 19_200_000);
  assert.ok(decayCheck.decay.record.bounty >= decayCheck.decay.record.peakBounty * 0.6);

  // Long absence cap (100 missed days -> max 15% per trigger) and 0.6 * peakBounty floor
  let rolling = {
    ...decayCheck.decay.record,
    bounty: 12_500_000, // just above 0.6 * 20M = 12M
    lastActiveDate: '2026-01-01',
    lastDecayCheck: '2026-01-01',
    streakFreezeWeek: getIsoWeekKey(new Date(2026, 11, 17)),
  };
  const cappedFloor = evaluateSeedAndDecay(rolling, {
    level: 10,
    totalFocusHours: 20,
    now: new Date(2026, 11, 17),
  });
  assert.equal(cappedFloor.decay.record.bounty, 12_000_000);
});

test('applyBountyEarnToRecord updates peakBounty, tier, and poster formatting', () => {
  const earnRes = applyBountyEarnToRecord(
    {
      bounty: 347_000_000,
      peakBounty: 347_000_000,
      bountyTier: 'Warlord',
      bountyVersion: 1,
      lastActiveDate: '2026-12-16',
      lastDecayCheck: '2026-12-17',
      streakFreezeWeek: null,
    },
    {
      minutes: 60,
      isHardcore: false,
      streakDays: 0,
      level: 50,
      totalFocusHours: 200,
      now: new Date(2026, 11, 17),
    }
  );
  assert.equal(earnRes.earned, 1_000_000);
  assert.equal(earnRes.record.bounty, 348_000_000);
  assert.equal(earnRes.record.peakBounty, 348_000_000);
  assert.equal(formatPosterBounty(earnRes.record.bounty), '฿ 348,000,000');
});

test('diffLocalDateDays and simulateBountyLifecycle behave deterministically', () => {
  assert.equal(diffLocalDateDays('2026-12-15', '2026-12-17'), 2);
  const sim = simulateBountyLifecycle([
    { type: 'seed', level: 2, focusHours: 0.5, date: new Date(2026, 11, 10) },
    { type: 'earn', minutes: 60, hardcore: true, streak: 10, level: 2, totalFocusHours: 1.5, date: new Date(2026, 11, 10) },
  ]);
  assert.equal(sim.finalRecord.bounty, 500_000 + 1_375_000);
  assert.equal(sim.finalRecord.peakBounty, 1_875_000);
});
