import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planUser, DELETE } from './plan';

const H = 3600000, M = 60000;
const now = new Date(2026, 11, 18, 12).getTime();
const dec = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
const f = (id: string, end: number, ms: number, extra: any = {}) => ({ id, kind: 'focus', start: end - ms, end, ms, completed: true, ...extra });

// Legacy doc reproducing the reported damage: an inflated paused session (95h23m on Dec 4),
// duplicates with different ids, and a polluted focusStats map.
const legacyUser = {
  settings: { timer: { streakGoal: 25 } },
  history: {
    sessions: [
      f('ok1', dec(10, 10), 50 * M),
      f('ok2', dec(10, 12), 50 * M),
      f('dupOfOk2', dec(10, 12), 50 * M),
      { id: 'inflated', kind: 'focus', start: dec(4, 9), end: dec(4, 9) + 95 * H + 23 * M, ms: 95 * H + 23 * M, completed: false },
    ],
  },
  pomodoro: { focusMinutes: 25, focusStats: { '2026-12-04': { focusMs: 95 * H } } },
};
const profile = { bounty: 353_000_000, peakBounty: 353_000_000, rawFocusHours: 353, level: 40 };
const base = { uid: 'u1', userDoc: legacyUser, profileDoc: profile, existingSessionDocs: [{ id: 'stale', kind: 'focus' }] };
const opts = { dropImpossible: false, maxSessionHours: 10, maxDayHours: 16, now };

test('reset: wipes all stats, keeps account/settings, bumps epoch', () => {
  const p = planUser(base as any, { ...opts, mode: 'reset' });
  assert.equal(p.writeSessions.length, 0);
  assert.deepEqual(p.deleteSessionIds, ['stale']);
  assert.equal(p.userUpdate.history, DELETE);
  assert.equal(p.userUpdate['pomodoro.focusStats'], DELETE);
  assert.equal(p.userUpdate.statsEpoch, now);
  assert.equal(p.userUpdate.statsResetAt, now);
  assert.ok(!('settings' in p.userUpdate));
  assert.equal(p.profileUpdate!.bounty, 100000);
  assert.equal(p.profileUpdate!.rawFocusHours, 0);
  assert.equal(p.profileUpdate!.bountyTier, 'Rookie');
});

test('rebuild: repairs durations, counts duplicates once, keeps every day <= 24h', () => {
  const p = planUser(base as any, { ...opts, mode: 'rebuild' });
  const ids = p.writeSessions.map(s => s.id).sort();
  assert.equal(ids.filter(i => i === 'ok2' || i === 'dupOfOk2').length, 1, 'duplicate counted once');
  assert.ok(p.report.newMaxDayHours <= 24);
  for (const s of p.writeSessions) assert.ok(s.ms <= s.end - s.start && s.ms <= 24 * H);
  assert.ok(p.report.newFocusHours < p.report.legacyFocusHoursAsStored);
  assert.ok(p.profileUpdate!.bounty < profile.bounty);
});

test('rebuild --drop-impossible: drops the 95h "session" entirely', () => {
  const p = planUser(base as any, { ...opts, mode: 'rebuild', dropImpossible: true });
  assert.ok(!p.writeSessions.some(s => s.id === 'inflated'));
  assert.equal(p.report.newFocusHours, 1.67); // 2 x 50 min
  assert.ok(p.report.droppedSessions.some(d => d.id === 'inflated'));
});

test('planner is idempotent: running rebuild on its own output changes nothing', () => {
  const p1 = planUser(base as any, { ...opts, mode: 'rebuild', dropImpossible: true });
  const again = { ...base, userDoc: { settings: legacyUser.settings }, existingSessionDocs: p1.writeSessions };
  const p2 = planUser(again as any, { ...opts, mode: 'rebuild', dropImpossible: true });
  assert.deepEqual(p2.writeSessions, p1.writeSessions);
  assert.equal(p2.deleteSessionIds.length, 0);
});
