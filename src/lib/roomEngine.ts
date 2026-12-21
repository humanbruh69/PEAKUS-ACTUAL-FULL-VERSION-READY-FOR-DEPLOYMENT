import { normalizeRoomCode } from './studyRooms';

import type { FirestoreRunRange, InfiniteFinishEvent } from './infiniteEngine';

export interface RoomTimerSnapshot {
  mode?: 'pomodoro' | 'countdown' | 'infinite';
  status: string;
  phase: string;
  remainingMs: number;
  durationMs: number;
  cycle: number;
  startedAt: number | null;
  targetEndTime?: number | null;
  elapsedMs?: number;
  runs?: Array<[number, number] | FirestoreRunRange>;
  runStart?: number | null;
  sessionId?: string | null;
  finishEvent?: InfiniteFinishEvent | null;
}

export interface RoomMemberLike {
  userId: string;
  displayName: string;
  status: 'focusing' | 'break' | 'idle';
  timerMode?: 'pomodoro' | 'countdown' | 'infinite';
  timerPhase?: 'focus' | 'short' | 'long';
  timerRemainingMs?: number;
  timerTargetEndAt?: number | null;
  timerElapsedMs?: number;
  timerRunStart?: number | null;
  nowMode?: boolean;
  todayFocusMs: number;
  isHost: boolean;
  joinedAt: number;
  lastActive: number;
}

export interface RoomMessageLike {
  id: string;
  senderId: string;
  createdAt: number;
  type: 'chat' | 'reaction' | 'system' | 'nudge';
}

export function buildRoomInviteUrl(code: string, origin: string, pathname = '/'): string {
  const cleanCode = normalizeRoomCode(code);
  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${cleanOrigin}${cleanPath}?room=${encodeURIComponent(cleanCode)}`;
}

export function extractInviteRoomCode(search: string): string | null {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const raw = params.get('room');
    if (!raw) return null;
    const clean = normalizeRoomCode(raw);
    return clean.length >= 4 ? clean : null;
  } catch {
    return null;
  }
}

export function computeSyncedTimerDisplay(
  timer: RoomTimerSnapshot | null | undefined,
  now = Date.now()
): {
  mode: 'pomodoro' | 'countdown' | 'infinite';
  status: 'idle' | 'running' | 'paused';
  phase: 'focus' | 'short' | 'long';
  remainingMs: number;
  durationMs: number;
  elapsedMs: number;
  cycle: number;
  startedAt: number | null;
  targetEndTime: number | null;
  runStart: number | null;
} | null {
  if (!timer) return null;
  const mode: 'pomodoro' | 'countdown' | 'infinite' =
    timer.mode === 'infinite' ? 'infinite' : timer.mode === 'countdown' ? 'countdown' : 'pomodoro';
  const status: 'idle' | 'running' | 'paused' =
    timer.status === 'running' ? 'running' : timer.status === 'paused' ? 'paused' : 'idle';
  const phase: 'focus' | 'short' | 'long' =
    mode === 'infinite'
      ? 'focus'
      : timer.phase === 'short'
      ? 'short'
      : timer.phase === 'long'
      ? 'long'
      : 'focus';

  let remainingMs = Math.max(0, Number(timer.remainingMs) || 0);
  const targetEndTime =
    status === 'running' && typeof timer.targetEndTime === 'number' && timer.targetEndTime > 0
      ? timer.targetEndTime
      : null;

  if (mode !== 'infinite' && status === 'running' && targetEndTime !== null) {
    remainingMs = Math.max(0, targetEndTime - now);
  }

  let baseElapsed = Math.max(0, Number(timer.elapsedMs) || 0);
  if (Array.isArray(timer.runs) && timer.runs.length > 0) {
    baseElapsed = timer.runs.reduce((acc, r) => {
      const s = Array.isArray(r) ? Number(r[0]) : Number((r as FirestoreRunRange).s);
      const e = Array.isArray(r) ? Number(r[1]) : Number((r as FirestoreRunRange).e);
      return Number.isFinite(s) && Number.isFinite(e) && e >= s ? acc + (e - s) : acc;
    }, 0);
  }
  const runStart =
    mode === 'infinite' && status === 'running' && typeof timer.runStart === 'number' && timer.runStart > 0
      ? timer.runStart
      : mode === 'infinite' && status === 'running' && typeof timer.startedAt === 'number' && timer.startedAt > 0
      ? timer.startedAt
      : null;
  const elapsedMs =
    mode === 'infinite' && status === 'running' && runStart !== null
      ? baseElapsed + Math.max(0, now - runStart)
      : baseElapsed;

  return {
    mode,
    status,
    phase,
    remainingMs: mode === 'infinite' ? 0 : remainingMs,
    durationMs: mode === 'infinite' ? 0 : Math.max(1000, Number(timer.durationMs) || remainingMs || 25 * 60000),
    elapsedMs,
    cycle: Math.max(0, Number(timer.cycle) || 0),
    startedAt: timer.startedAt ?? null,
    targetEndTime: mode === 'infinite' ? null : targetEndTime,
    runStart,
  };
}

export function sortMembersLeaderboard<T extends RoomMemberLike>(members: T[]): T[] {
  return [...members].sort((a, b) => {
    const focusDiff = (b.todayFocusMs || 0) - (a.todayFocusMs || 0);
    if (focusDiff !== 0) return focusDiff;
    const aFocusing = a.status === 'focusing' ? 1 : 0;
    const bFocusing = b.status === 'focusing' ? 1 : 0;
    if (bFocusing !== aFocusing) return bFocusing - aFocusing;
    if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
    return (a.joinedAt || 0) - (b.joinedAt || 0);
  });
}

export function computeRoomTotalFocusMs(members: Array<{ todayFocusMs?: number }>): number {
  return members.reduce((sum, m) => sum + Math.max(0, Number(m.todayFocusMs) || 0), 0);
}

export function pickNextHostMember<T extends { userId: string; joinedAt: number }>(
  members: T[],
  leavingUid: string,
  kickedUserIds: string[] = []
): T | null {
  const kicked = new Set(kickedUserIds);
  const candidates = members
    .filter(m => m.userId !== leavingUid && !kicked.has(m.userId))
    .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
  return candidates[0] ?? null;
}

export function computeUnreadMessagesCount(
  messages: RoomMessageLike[],
  currentUid: string | undefined,
  lastReadAt: number
): number {
  if (!currentUid) return 0;
  return messages.filter(
    m => m.senderId !== currentUid && m.createdAt > lastReadAt && m.type !== 'system'
  ).length;
}

export function sortRoomMessagesChronologically<T extends { id: string; createdAt: number }>(
  messages: T[]
): T[] {
  return [...messages].sort((a, b) => {
    const diff = (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
    if (diff !== 0) return diff;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

export function formatCompactTimer(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export interface MemberLiveCountdown {
  mode?: 'pomodoro' | 'countdown' | 'infinite';
  phase: 'focus' | 'short' | 'long';
  remainingMs: number;
  elapsedMs?: number;
  overtimeMs: number;
  isRunning: boolean;
  isBreakOvertime: boolean;
}

export function computeMemberLiveCountdown(
  member: Pick<
    RoomMemberLike,
    'status' | 'timerMode' | 'timerPhase' | 'timerRemainingMs' | 'timerTargetEndAt' | 'timerElapsedMs' | 'timerRunStart'
  >,
  now = Date.now()
): MemberLiveCountdown | null {
  if (member.timerMode === 'infinite') {
    const baseElapsed = Math.max(0, Number(member.timerElapsedMs) || 0);
    const isRunning = member.status === 'focusing';
    const elapsedMs =
      isRunning && typeof member.timerRunStart === 'number' && member.timerRunStart > 0
        ? baseElapsed + Math.max(0, now - member.timerRunStart)
        : baseElapsed;
    if (!isRunning && elapsedMs <= 0) return null;
    return {
      mode: 'infinite',
      phase: 'focus',
      remainingMs: 0,
      elapsedMs,
      overtimeMs: 0,
      isRunning,
      isBreakOvertime: false,
    };
  }

  const phase: 'focus' | 'short' | 'long' =
    member.timerPhase === 'short' || member.timerPhase === 'long'
      ? member.timerPhase
      : member.status === 'break'
      ? 'short'
      : 'focus';

  const isRunning = member.status === 'focusing' || member.status === 'break';

  if (isRunning && typeof member.timerTargetEndAt === 'number' && member.timerTargetEndAt > 0) {
    const diff = member.timerTargetEndAt - now;
    if (diff >= 0) {
      return {
        phase,
        remainingMs: diff,
        overtimeMs: 0,
        isRunning: true,
        isBreakOvertime: false,
      };
    }
    return {
      phase,
      remainingMs: 0,
      overtimeMs: -diff,
      isRunning: true,
      isBreakOvertime: member.status === 'break',
    };
  }

  if (typeof member.timerRemainingMs === 'number' && member.timerRemainingMs > 0) {
    return {
      phase,
      remainingMs: member.timerRemainingMs,
      overtimeMs: 0,
      isRunning: false,
      isBreakOvertime: false,
    };
  }

  return null;
}

export interface RoomAccountabilitySummary {
  totalMembers: number;
  focusingCount: number;
  breakCount: number;
  idleCount: number;
  overtimeBreakCount: number;
  activeFocusRatioPct: number;
  overtimeUserIds: string[];
}

export function computeRoomAccountabilitySummary(
  members: Array<
    Pick<RoomMemberLike, 'userId' | 'status' | 'timerPhase' | 'timerRemainingMs' | 'timerTargetEndAt'>
  >,
  now = Date.now()
): RoomAccountabilitySummary {
  let focusingCount = 0;
  let breakCount = 0;
  let idleCount = 0;
  const overtimeUserIds: string[] = [];

  for (const m of members) {
    if (m.status === 'focusing') {
      focusingCount++;
    } else if (m.status === 'break') {
      breakCount++;
      const countdown = computeMemberLiveCountdown(m, now);
      if (countdown?.isBreakOvertime || (countdown && countdown.remainingMs > 25 * 60000)) {
        overtimeUserIds.push(m.userId);
      }
    } else {
      idleCount++;
    }
  }

  const totalMembers = members.length;
  const activeFocusRatioPct =
    totalMembers > 0 ? Math.round((focusingCount / totalMembers) * 100) : 0;

  return {
    totalMembers,
    focusingCount,
    breakCount,
    idleCount,
    overtimeBreakCount: overtimeUserIds.length,
    activeFocusRatioPct,
    overtimeUserIds,
  };
}

