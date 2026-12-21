import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRoomInviteUrl,
  extractInviteRoomCode,
  computeSyncedTimerDisplay,
  sortMembersLeaderboard,
  computeRoomTotalFocusMs,
  pickNextHostMember,
  computeUnreadMessagesCount,
  sortRoomMessagesChronologically,
  formatCompactTimer,
  computeMemberLiveCountdown,
  computeRoomAccountabilitySummary,
} from './roomEngine';

test('buildRoomInviteUrl and extractInviteRoomCode roundtrip cleanly', () => {
  const url = buildRoomInviteUrl('focus8', 'https://peakus.com/');
  assert.equal(url, 'https://peakus.com/?room=FOCUS8');

  const query = new URL(url).search;
  assert.equal(extractInviteRoomCode(query), 'FOCUS8');
  assert.equal(extractInviteRoomCode('?room=ab-cd_12'), 'ABCD12');
  assert.equal(extractInviteRoomCode('?room=ab'), null);
  assert.equal(extractInviteRoomCode('?autostart=1'), null);
});

test('computeSyncedTimerDisplay computes drift-free remaining time from targetEndTime when running', () => {
  const now = 1700000000000;
  const running = computeSyncedTimerDisplay(
    {
      status: 'running',
      phase: 'focus',
      remainingMs: 25 * 60000,
      durationMs: 25 * 60000,
      cycle: 1,
      startedAt: now - 10000,
      targetEndTime: now + 123456,
    },
    now
  );
  assert.ok(running);
  assert.equal(running.status, 'running');
  assert.equal(running.remainingMs, 123456);
  assert.equal(running.targetEndTime, now + 123456);

  const paused = computeSyncedTimerDisplay(
    {
      status: 'paused',
      phase: 'short',
      remainingMs: 180000,
      durationMs: 300000,
      cycle: 2,
      startedAt: now - 120000,
      targetEndTime: null,
    },
    now
  );
  assert.ok(paused);
  assert.equal(paused.status, 'paused');
  assert.equal(paused.phase, 'short');
  assert.equal(paused.remainingMs, 180000);
  assert.equal(paused.targetEndTime, null);
});

test('sortMembersLeaderboard ranks by todayFocusMs descending then focusing status', () => {
  const members = [
    { userId: 'u1', displayName: 'Host', status: 'idle' as const, todayFocusMs: 600000, isHost: true, joinedAt: 1, lastActive: 10 },
    { userId: 'u2', displayName: 'Grinder', status: 'focusing' as const, todayFocusMs: 3600000, isHost: false, joinedAt: 2, lastActive: 10 },
    { userId: 'u3', displayName: 'Starter', status: 'focusing' as const, todayFocusMs: 600000, isHost: false, joinedAt: 3, lastActive: 10 },
  ];
  const sorted = sortMembersLeaderboard(members);
  assert.deepEqual(
    sorted.map(m => m.userId),
    ['u2', 'u3', 'u1']
  );
  assert.equal(computeRoomTotalFocusMs(members), 4800000);
});

test('pickNextHostMember selects longest-tenured active member excluding leaving & kicked users', () => {
  const members = [
    { userId: 'host', joinedAt: 100 },
    { userId: 'kicked', joinedAt: 150 },
    { userId: 'next', joinedAt: 200 },
    { userId: 'later', joinedAt: 300 },
  ];
  const nextHost = pickNextHostMember(members, 'host', ['kicked']);
  assert.equal(nextHost?.userId, 'next');
  assert.equal(pickNextHostMember([{ userId: 'host', joinedAt: 100 }], 'host'), null);
});

test('computeUnreadMessagesCount counts only non-system messages from others after lastReadAt', () => {
  const msgs = [
    { id: '1', senderId: 'other', createdAt: 100, type: 'chat' as const },
    { id: '2', senderId: 'me', createdAt: 200, type: 'chat' as const },
    { id: '3', senderId: 'other', createdAt: 250, type: 'system' as const },
    { id: '4', senderId: 'other', createdAt: 300, type: 'reaction' as const },
    { id: '5', senderId: 'other2', createdAt: 400, type: 'chat' as const },
  ];
  assert.equal(computeUnreadMessagesCount(msgs, 'me', 150), 2);
});

test('sortRoomMessagesChronologically orders descending recent messages oldest-to-newest with id tie-breaker', () => {
  const recentWindowDesc = [
    { id: 'msg_105', createdAt: 1050 },
    { id: 'msg_104b', createdAt: 1040 },
    { id: 'msg_104a', createdAt: 1040 },
    { id: 'msg_103', createdAt: 1030 },
  ];
  const sorted = sortRoomMessagesChronologically(recentWindowDesc);
  assert.deepEqual(
    sorted.map(m => m.id),
    ['msg_103', 'msg_104a', 'msg_104b', 'msg_105']
  );
  assert.equal(recentWindowDesc[0].id, 'msg_105');
});

test('computeMemberLiveCountdown and computeRoomAccountabilitySummary track focusing, break overtime, and idle ratios', () => {
  const now = 1700000000000;
  assert.equal(formatCompactTimer(125000), '2:05');
  assert.equal(formatCompactTimer(3661000), '1:01:01');

  const members = [
    {
      userId: 'u1',
      status: 'focusing' as const,
      timerPhase: 'focus' as const,
      timerTargetEndAt: now + 15 * 60000,
    },
    {
      userId: 'u2',
      status: 'break' as const,
      timerPhase: 'short' as const,
      timerTargetEndAt: now - 8 * 60000, // 8m past break end
    },
    {
      userId: 'u3',
      status: 'idle' as const,
      timerPhase: 'focus' as const,
      timerRemainingMs: 20 * 60000,
    },
  ];

  const c1 = computeMemberLiveCountdown(members[0], now);
  assert.equal(c1?.isRunning, true);
  assert.equal(c1?.remainingMs, 15 * 60000);
  assert.equal(c1?.isBreakOvertime, false);

  const c2 = computeMemberLiveCountdown(members[1], now);
  assert.equal(c2?.isBreakOvertime, true);
  assert.equal(c2?.overtimeMs, 8 * 60000);

  const c3 = computeMemberLiveCountdown(members[2], now);
  assert.equal(c3?.isRunning, false);
  assert.equal(c3?.remainingMs, 20 * 60000);

  const summary = computeRoomAccountabilitySummary(members, now);
  assert.equal(summary.totalMembers, 3);
  assert.equal(summary.focusingCount, 1);
  assert.equal(summary.breakCount, 1);
  assert.equal(summary.idleCount, 1);
  assert.equal(summary.overtimeBreakCount, 1);
  assert.deepEqual(summary.overtimeUserIds, ['u2']);
  assert.equal(summary.activeFocusRatioPct, 33);
});

