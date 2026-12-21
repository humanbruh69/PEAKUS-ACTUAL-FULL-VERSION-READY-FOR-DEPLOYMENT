import {
  doc,
  collection,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  updateDoc,
  onSnapshot,
  query,
  orderBy,
  limit,
  Unsubscribe,
} from 'firebase/firestore';
import { db, auth } from './firebase';
import { TimerState } from '../types';
import { pickNextHostMember, sortRoomMessagesChronologically } from './roomEngine';
import { clampSeasonLevel } from './levelEngine';
import { sanitizeAvatarEmoji, sanitizeAvatarPhotoUrl, sanitizeBio } from './profileEngine';
import type { BountyTierName } from './bountyConfig';
import { clampBountyValue, sanitizeBountyTier } from './bountyEngine';
import type { RoomSpace } from './spacesCatalog';

import {
  computeInfiniteElapsedMs,
  serializeRunsForFirestore,
  type FirestoreRunRange,
  type InfiniteFinishEvent,
} from './infiniteEngine';

export type { RoomSpace, InfiniteFinishEvent };

export interface StudyRoomTimer {
  mode?: 'pomodoro' | 'countdown' | 'infinite';
  status: string;
  phase: string;
  remainingMs: number;
  durationMs: number;
  cycle: number;
  startedAt: number | null;
  targetEndTime?: number | null;
  elapsedMs?: number;
  runs?: FirestoreRunRange[];
  runStart?: number | null;
  sessionId?: string | null;
  finishEvent?: {
    id: string;
    sessionId: string;
    finishedAt: number;
    totalElapsedMs: number;
    runs: FirestoreRunRange[];
  } | null;
}

export interface StudyRoom {
  code: string;
  name: string;
  hostId: string;
  hostName: string;
  timerMode: 'synced' | 'independent';
  nowMode?: boolean;
  timer?: StudyRoomTimer | null;
  locked?: boolean;
  closed?: boolean;
  maxMembers?: number;
  sharedGoalTitle?: string;
  sharedGoalTargetMs?: number;
  sharedSpace?: RoomSpace | null;
  mutedUserIds?: string[];
  kickedUserIds?: string[];
  createdAt: number;
  updatedAt: number;
  memberCount?: number;
}

export interface RoomMemberProfileSnapshot {
  highestLevel?: number;
  bio?: string;
  avatarEmoji?: string;
  avatarPhotoUrl?: string;
  totalFocusHours?: number;
  hardcorePercent?: number;
  streakDays?: number;
  bounty?: number;
  peakBounty?: number;
  bountyTier?: BountyTierName;
}

export interface RoomMemberTimerSnapshot {
  mode?: 'pomodoro' | 'countdown' | 'infinite';
  phase: 'focus' | 'short' | 'long';
  remainingMs: number;
  targetEndAt?: number | null;
  elapsedMs?: number;
  runStart?: number | null;
  nowMode?: boolean;
}

export interface RoomMember {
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
  currentTask?: string;
  activeTaskDone?: boolean;
  hardcoreMode?: boolean;
  level?: number;
  highestLevel?: number;
  bio?: string;
  avatarEmoji?: string;
  avatarPhotoUrl?: string;
  totalFocusHours?: number;
  hardcorePercent?: number;
  streakDays?: number;
  bounty?: number;
  peakBounty?: number;
  bountyTier?: BountyTierName;
  todayFocusMs: number;
  isHost: boolean;
  joinedAt: number;
  lastActive: number;
}

export interface RoomMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  type: 'chat' | 'reaction' | 'system' | 'nudge';
  createdAt: number;
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
  };
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
    },
    operationType,
    path,
  };
  console.warn('Firestore Room Error:', JSON.stringify(errInfo));
  throw new Error(errInfo.error);
}

/**
 * Generate a clean 6-character uppercase room code
 * Omit visually ambiguous characters (0, O, 1, I)
 */
export function generateRoomCode(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

/**
 * Clean & normalize a room code input (e.g. "focus-8" -> "FOCUS8")
 */
export function normalizeRoomCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

/**
 * Get current user display name
 */
export function getCurrentUserName(): string {
  const user = auth.currentUser;
  if (!user) return 'Anonymous Friend';
  if (user.displayName && user.displayName.trim()) return user.displayName.trim();
  if (user.email) return user.email.split('@')[0];
  return `Student-${user.uid.slice(0, 4)}`;
}

/**
 * Create a new Study Room in Firestore
 */
export async function createStudyRoom(
  name: string,
  timerMode: 'synced' | 'independent',
  currentTimer?: TimerState,
  customCode?: string,
  todayFocusMs: number = 0,
  activeTask?: string,
  options?: {
    sharedGoalTitle?: string;
    sharedGoalTargetMs?: number;
    maxMembers?: number;
    hardcoreMode?: boolean;
    isInfiniteMode?: boolean;
    nowMode?: boolean;
    level?: number;
    profile?: RoomMemberProfileSnapshot;
  }
): Promise<{ room: StudyRoom; member: RoomMember }> {
  const user = auth.currentUser;
  if (!user) throw new Error('Must be signed in to create a room');

  const rawCode = customCode ? normalizeRoomCode(customCode) : generateRoomCode();
  const code = rawCode.length >= 4 ? rawCode : generateRoomCode();
  const roomPath = `rooms/${code}`;

  const displayName = getCurrentUserName();
  const now = Date.now();
  const clampedLevel = clampSeasonLevel(options?.level ?? 1);
  const isInfinite = Boolean(options?.isInfiniteMode || currentTimer?.mode === 'infinite');
  // Infinite Mode rooms strictly disallow 'independent' — host-synced only.
  const effectiveTimerMode: 'synced' | 'independent' = isInfinite ? 'synced' : timerMode;
  const effectiveHardcore = isInfinite ? false : !!options?.hardcoreMode;
  const infiniteElapsedMs = isInfinite && currentTimer ? computeInfiniteElapsedMs(currentTimer, now) : 0;

  const newRoom: StudyRoom = {
    code,
    name: (name.trim() || `${displayName}'s Study Room`).slice(0, 80),
    hostId: user.uid,
    hostName: displayName,
    timerMode: effectiveTimerMode,
    nowMode: !!options?.nowMode,
    timer:
      effectiveTimerMode === 'synced'
        ? isInfinite
          ? {
              mode: 'infinite',
              status: currentTimer?.mode === 'infinite' ? currentTimer.status : 'idle',
              phase: 'focus',
              remainingMs: 0,
              durationMs: 0,
              cycle: currentTimer?.cycle || 0,
              startedAt: currentTimer?.mode === 'infinite' ? (currentTimer.startedAt ?? null) : null,
              targetEndTime: null,
              elapsedMs: infiniteElapsedMs,
              runs: currentTimer?.mode === 'infinite' ? serializeRunsForFirestore(currentTimer.runs) : [],
              runStart: currentTimer?.mode === 'infinite' ? (currentTimer.runStart ?? null) : null,
              sessionId: currentTimer?.mode === 'infinite' ? (currentTimer.sessionId ?? null) : null,
              finishEvent: null,
            }
          : currentTimer
          ? {
              mode: currentTimer.mode || 'pomodoro',
              status: currentTimer.status,
              phase: currentTimer.phase,
              remainingMs: currentTimer.remainingMs,
              durationMs: currentTimer.durationMs,
              cycle: currentTimer.cycle,
              startedAt: currentTimer.startedAt ?? null,
              targetEndTime: currentTimer.targetEndTime ?? null,
            }
          : null
        : null,
    locked: false,
    closed: false,
    maxMembers: Math.min(50, Math.max(2, options?.maxMembers || 12)),
    sharedGoalTitle: (options?.sharedGoalTitle || '').trim().slice(0, 100),
    sharedGoalTargetMs: Math.max(0, Number(options?.sharedGoalTargetMs) || 0),
    sharedSpace: null,
    mutedUserIds: [],
    kickedUserIds: [],
    createdAt: now,
    updatedAt: now,
    memberCount: 1,
  };

  const initialPhase: 'focus' | 'short' | 'long' =
    isInfinite
      ? 'focus'
      : currentTimer?.phase === 'short' || currentTimer?.phase === 'long'
      ? currentTimer.phase
      : 'focus';

  const initialMember: RoomMember = {
    userId: user.uid,
    displayName,
    status:
      currentTimer?.status === 'running'
        ? initialPhase === 'focus'
          ? 'focusing'
          : 'break'
        : 'idle',
    timerMode: isInfinite ? 'infinite' : currentTimer?.mode || 'pomodoro',
    timerPhase: initialPhase,
    timerRemainingMs: isInfinite ? 0 : Math.max(0, Number(currentTimer?.remainingMs) || 0),
    timerTargetEndAt:
      !isInfinite && currentTimer?.status === 'running' && typeof currentTimer.targetEndTime === 'number'
        ? currentTimer.targetEndTime
        : null,
    timerElapsedMs: isInfinite ? infiniteElapsedMs : 0,
    timerRunStart:
      isInfinite && currentTimer?.status === 'running' ? (currentTimer.runStart ?? now) : null,
    nowMode: !!options?.nowMode,
    currentTask: (activeTask || '').slice(0, 120),
    activeTaskDone: false,
    hardcoreMode: effectiveHardcore,
    level: clampedLevel,
    highestLevel: Math.max(clampedLevel, clampSeasonLevel(options?.profile?.highestLevel ?? clampedLevel)),
    bio: sanitizeBio(options?.profile?.bio),
    avatarEmoji: sanitizeAvatarEmoji(options?.profile?.avatarEmoji),
    avatarPhotoUrl: sanitizeAvatarPhotoUrl(options?.profile?.avatarPhotoUrl),
    totalFocusHours: Math.max(0, Number(options?.profile?.totalFocusHours) || 0),
    hardcorePercent: Math.min(100, Math.max(0, Math.round(Number(options?.profile?.hardcorePercent) || 0))),
    streakDays: Math.max(0, Math.floor(Number(options?.profile?.streakDays) || 0)),
    ...(typeof options?.profile?.bounty === 'number'
      ? {
          bounty: clampBountyValue(options.profile.bounty),
          peakBounty: clampBountyValue(options.profile.peakBounty ?? options.profile.bounty),
          bountyTier: sanitizeBountyTier(
            options.profile.bountyTier,
            options.profile.bounty,
            options.profile.totalFocusHours
          ),
        }
      : {}),
    todayFocusMs,
    isHost: true,
    joinedAt: now,
    lastActive: now,
  };

  try {
    await setDoc(doc(db, 'rooms', code), newRoom);
    await setDoc(doc(db, 'rooms', code, 'members', user.uid), initialMember);

    const welcomeMsg: RoomMessage = {
      id: `sys_${now}`,
      senderId: user.uid,
      senderName: 'Peakus',
      text: `🎉 Room "${newRoom.name}" created! Share code ${code} or invite link with friends.`,
      type: 'system',
      createdAt: now,
    };
    await setDoc(doc(db, 'rooms', code, 'messages', welcomeMsg.id), welcomeMsg);

    return { room: newRoom, member: initialMember };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, roomPath);
    throw err;
  }
}

/**
 * Join an existing Study Room by code
 */
export async function joinStudyRoom(
  code: string,
  currentTimerStatus: 'focusing' | 'break' | 'idle' = 'idle',
  activeTask?: string,
  todayFocusMs: number = 0,
  hardcoreMode: boolean = false,
  level: number = 1,
  profile?: RoomMemberProfileSnapshot,
  timerSnapshot?: RoomMemberTimerSnapshot
): Promise<{ room: StudyRoom; member: RoomMember }> {
  const user = auth.currentUser;
  if (!user) throw new Error('Must be signed in to join a room');

  const normalized = normalizeRoomCode(code);
  const roomPath = `rooms/${normalized}`;

  try {
    const roomSnap = await getDoc(doc(db, 'rooms', normalized));
    if (!roomSnap.exists()) {
      throw new Error(`Room with code "${normalized}" was not found. Please check the code.`);
    }

    const room = roomSnap.data() as StudyRoom;
    if (room.closed) {
      throw new Error('This study room has been closed by the host.');
    }
    if (room.kickedUserIds?.includes(user.uid)) {
      throw new Error('You were removed from this study room by the host.');
    }
    const isHost = room.hostId === user.uid;
    if (room.locked && !isHost) {
      throw new Error('This room is currently locked by the host.');
    }

    const membersSnap = await getDocs(collection(db, 'rooms', normalized, 'members'));
    const maxMembers = room.maxMembers || 12;
    const alreadyMember = membersSnap.docs.some(d => d.id === user.uid);
    const activeCount = membersSnap.docs.filter(d => {
      const m = d.data() as RoomMember;
      return Date.now() - (m.lastActive || 0) < 15 * 60 * 1000;
    }).length;
    if (!alreadyMember && !isHost && activeCount >= maxMembers) {
      throw new Error(`This room is full (${maxMembers}/${maxMembers} members).`);
    }

    const displayName = getCurrentUserName();
    const now = Date.now();
    const clampedLevel = clampSeasonLevel(level);

    const member: RoomMember = {
      userId: user.uid,
      displayName,
      status: currentTimerStatus,
      ...(timerSnapshot
        ? {
            timerMode: timerSnapshot.mode || 'pomodoro',
            timerPhase: timerSnapshot.phase,
            timerRemainingMs: Math.max(0, Number(timerSnapshot.remainingMs) || 0),
            timerTargetEndAt: timerSnapshot.targetEndAt ?? null,
            timerElapsedMs: Math.max(0, Number(timerSnapshot.elapsedMs) || 0),
            timerRunStart: timerSnapshot.runStart ?? null,
            nowMode: !!timerSnapshot.nowMode,
          }
        : {}),
      currentTask: (activeTask || '').slice(0, 120),
      activeTaskDone: false,
      hardcoreMode: room.timer?.mode === 'infinite' ? false : hardcoreMode,
      level: clampedLevel,
      highestLevel: Math.max(clampedLevel, clampSeasonLevel(profile?.highestLevel ?? clampedLevel)),
      bio: sanitizeBio(profile?.bio),
      avatarEmoji: sanitizeAvatarEmoji(profile?.avatarEmoji),
      avatarPhotoUrl: sanitizeAvatarPhotoUrl(profile?.avatarPhotoUrl),
      totalFocusHours: Math.max(0, Number(profile?.totalFocusHours) || 0),
      hardcorePercent: Math.min(100, Math.max(0, Math.round(Number(profile?.hardcorePercent) || 0))),
      streakDays: Math.max(0, Math.floor(Number(profile?.streakDays) || 0)),
      ...(typeof profile?.bounty === 'number'
        ? {
            bounty: clampBountyValue(profile.bounty),
            peakBounty: clampBountyValue(profile.peakBounty ?? profile.bounty),
            bountyTier: sanitizeBountyTier(profile.bountyTier, profile.bounty, profile.totalFocusHours),
          }
        : {}),
      todayFocusMs,
      isHost,
      joinedAt: now,
      lastActive: now,
    };

    await setDoc(doc(db, 'rooms', normalized, 'members', user.uid), member);
    await updateDoc(doc(db, 'rooms', normalized), {
      updatedAt: now,
      memberCount: alreadyMember ? activeCount : activeCount + 1,
    }).catch(() => {});

    if (!room.mutedUserIds?.includes(user.uid)) {
      const joinMsg: RoomMessage = {
        id: `sys_join_${user.uid.slice(0, 6)}_${now}`,
        senderId: user.uid,
        senderName: displayName,
        text: `${displayName} joined the study room 👋`,
        type: 'system',
        createdAt: now,
      };
      await setDoc(doc(db, 'rooms', normalized, 'messages', joinMsg.id), joinMsg).catch(() => {});
    }

    return { room, member };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, roomPath);
    throw err;
  }
}

/**
 * Leave a Study Room cleanly, handing off host if others remain
 */
export async function leaveStudyRoom(
  code: string,
  knownMembers: RoomMember[] = [],
  roomSnapshot?: StudyRoom | null
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !code) return;

  const normalized = normalizeRoomCode(code);
  const displayName = getCurrentUserName();
  const now = Date.now();

  try {
    let room = roomSnapshot;
    if (!room) {
      const snap = await getDoc(doc(db, 'rooms', normalized));
      room = snap.exists() ? (snap.data() as StudyRoom) : null;
    }

    if (room && room.hostId === user.uid) {
      let membersList = knownMembers;
      if (!membersList.length) {
        const mSnap = await getDocs(collection(db, 'rooms', normalized, 'members'));
        membersList = mSnap.docs.map(d => d.data() as RoomMember);
      }
      const nextHost = pickNextHostMember(membersList, user.uid, room.kickedUserIds || []);
      if (nextHost) {
        // Promote member FIRST while leaving user is still hostId on parent doc
        await updateDoc(doc(db, 'rooms', normalized, 'members', nextHost.userId), {
          isHost: true,
        }).catch(() => {});
        await updateDoc(doc(db, 'rooms', normalized), {
          hostId: nextHost.userId,
          hostName: nextHost.displayName,
          updatedAt: now,
          memberCount: Math.max(1, membersList.length - 1),
        });
        await setDoc(doc(db, 'rooms', normalized, 'messages', `sys_host_${now}`), {
          id: `sys_host_${now}`,
          senderId: user.uid,
          senderName: displayName,
          text: `👑 ${displayName} left — ${nextHost.displayName} is now the host.`,
          type: 'system',
          createdAt: now,
        } satisfies RoomMessage).catch(() => {});
      } else {
        await updateDoc(doc(db, 'rooms', normalized), {
          closed: true,
          updatedAt: now,
          memberCount: 0,
        }).catch(() => {});
        await deleteDoc(doc(db, 'rooms', normalized)).catch(() => {});
      }
    } else if (room && !room.mutedUserIds?.includes(user.uid) && !room.kickedUserIds?.includes(user.uid)) {
      await setDoc(doc(db, 'rooms', normalized, 'messages', `sys_leave_${user.uid.slice(0, 6)}_${now}`), {
        id: `sys_leave_${user.uid.slice(0, 6)}_${now}`,
        senderId: user.uid,
        senderName: displayName,
        text: `${displayName} left the room.`,
        type: 'system',
        createdAt: now,
      } satisfies RoomMessage).catch(() => {});
      await updateDoc(doc(db, 'rooms', normalized), {
        updatedAt: now,
        memberCount: Math.max(1, (room.memberCount || 1) - 1),
      }).catch(() => {});
    }

    await deleteDoc(doc(db, 'rooms', normalized, 'members', user.uid)).catch(() => {});
  } catch (err) {
    console.warn('Error leaving room:', err);
  }
}

/**
 * Host closes the study room for all participants
 */
export async function closeStudyRoom(code: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !code) return;
  const normalized = normalizeRoomCode(code);
  try {
    await updateDoc(doc(db, 'rooms', normalized), {
      closed: true,
      updatedAt: Date.now(),
    });
    await deleteDoc(doc(db, 'rooms', normalized)).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `rooms/${normalized}`);
  }
}

/**
 * Host transfers host privileges to another active member
 */
export async function transferRoomHost(
  code: string,
  newHostUid: string,
  newHostName: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !code || newHostUid === user.uid) return;
  const normalized = normalizeRoomCode(code);
  const now = Date.now();
  try {
    await updateDoc(doc(db, 'rooms', normalized, 'members', newHostUid), { isHost: true });
    await updateDoc(doc(db, 'rooms', normalized), {
      hostId: newHostUid,
      hostName: newHostName,
      updatedAt: now,
    });
    await updateDoc(doc(db, 'rooms', normalized, 'members', user.uid), { isHost: false }).catch(() => {});
    await setDoc(doc(db, 'rooms', normalized, 'messages', `sys_xfer_${now}`), {
      id: `sys_xfer_${now}`,
      senderId: user.uid,
      senderName: getCurrentUserName(),
      text: `👑 ${newHostName} was promoted to Room Host.`,
      type: 'system',
      createdAt: now,
    } satisfies RoomMessage).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${normalized}`);
  }
}

/**
 * Host kicks a member from the room
 */
export async function kickRoomMember(
  code: string,
  targetUid: string,
  targetName: string,
  currentKicked: string[] = []
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !code || targetUid === user.uid) return;
  const normalized = normalizeRoomCode(code);
  const now = Date.now();
  const nextKicked = Array.from(new Set([...currentKicked, targetUid])).slice(0, 50);
  try {
    await updateDoc(doc(db, 'rooms', normalized), {
      kickedUserIds: nextKicked,
      updatedAt: now,
    });
    await deleteDoc(doc(db, 'rooms', normalized, 'members', targetUid)).catch(() => {});
    await setDoc(doc(db, 'rooms', normalized, 'messages', `sys_kick_${now}`), {
      id: `sys_kick_${now}`,
      senderId: user.uid,
      senderName: getCurrentUserName(),
      text: `🛡️ ${targetName} was removed from the room.`,
      type: 'system',
      createdAt: now,
    } satisfies RoomMessage).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${normalized}`);
  }
}

/**
 * Host mutes or unmutes a member in room chat
 */
export async function toggleMuteRoomMember(
  code: string,
  targetUid: string,
  targetName: string,
  currentMuted: string[] = []
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !code || targetUid === user.uid) return false;
  const normalized = normalizeRoomCode(code);
  const isMuted = currentMuted.includes(targetUid);
  const nextMuted = isMuted
    ? currentMuted.filter(id => id !== targetUid)
    : Array.from(new Set([...currentMuted, targetUid])).slice(0, 50);
  const now = Date.now();
  try {
    await updateDoc(doc(db, 'rooms', normalized), {
      mutedUserIds: nextMuted,
      updatedAt: now,
    });
    await setDoc(doc(db, 'rooms', normalized, 'messages', `sys_mute_${now}`), {
      id: `sys_mute_${now}`,
      senderId: user.uid,
      senderName: getCurrentUserName(),
      text: isMuted ? `🔊 ${targetName} can chat again.` : `🔇 ${targetName} was muted by host.`,
      type: 'system',
      createdAt: now,
    } satisfies RoomMessage).catch(() => {});
    return !isMuted;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${normalized}`);
    return isMuted;
  }
}

/**
 * Host updates room lock, capacity, or shared goal
 */
export async function updateRoomSettings(
  code: string,
  patch: Partial<
    Pick<
      StudyRoom,
      | 'locked'
      | 'maxMembers'
      | 'sharedGoalTitle'
      | 'sharedGoalTargetMs'
      | 'nowMode'
    >
  >
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !code) return;
  const normalized = normalizeRoomCode(code);
  try {
    await updateDoc(doc(db, 'rooms', normalized), {
      ...patch,
      updatedAt: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${normalized}`);
  }
}

/**
 * Host updates or clears the shared Room Space (synced YouTube video background for all members)
 */
export async function updateRoomSpace(
  code: string,
  space: RoomSpace | null
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !code) return;
  const normalized = normalizeRoomCode(code);
  const now = Date.now();
  const sanitizedSpace: RoomSpace | null = space
    ? {
        youtubeId: space.youtubeId.trim().slice(0, 20),
        title: (space.title || 'Room Space').trim().slice(0, 80),
        author: (space.author || 'YouTube').trim().slice(0, 50),
        category: (space.category || 'lofi').trim().slice(0, 24),
        setByUid: user.uid,
        setByName: getCurrentUserName().slice(0, 60),
        updatedAt: now,
        startedAt: Number.isFinite(space.startedAt) ? Number(space.startedAt) : now,
        anchorSeconds: Number.isFinite(space.anchorSeconds)
          ? Math.max(0, Math.round(Number(space.anchorSeconds) * 10) / 10)
          : 0,
        ...(Number.isFinite(space.durationSeconds) && Number(space.durationSeconds) > 0
          ? { durationSeconds: Math.round(Number(space.durationSeconds) * 10) / 10 }
          : {}),
      }
    : null;

  try {
    await updateDoc(doc(db, 'rooms', normalized), {
      sharedSpace: sanitizedSpace,
      updatedAt: now,
    });
    const sysText = sanitizedSpace
      ? `🌄 ${getCurrentUserName()} set the room space to "${sanitizedSpace.title}"`
      : `🎨 ${getCurrentUserName()} cleared the shared room space.`;
    await setDoc(doc(db, 'rooms', normalized, 'messages', `sys_space_${now}`), {
      id: `sys_space_${now}`,
      senderId: user.uid,
      senderName: getCurrentUserName(),
      text: sysText.slice(0, 360),
      type: 'system',
      createdAt: now,
    } satisfies RoomMessage).catch(() => {});
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${normalized}`);
  }
}

/**
 * Host anchors the shared room Space playback timestamp so everyone stays at the same position simultaneously
 */
export async function syncRoomSpacePosition(
  code: string,
  space: RoomSpace,
  anchorSeconds: number,
  durationSeconds?: number
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !code || !space?.youtubeId) return;
  const normalized = normalizeRoomCode(code);
  const now = Date.now();
  const safeAnchor = Number.isFinite(anchorSeconds)
    ? Math.max(0, Math.round(anchorSeconds * 10) / 10)
    : 0;
  const safeDur =
    typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0
      ? Math.round(durationSeconds * 10) / 10
      : space.durationSeconds;

  const syncedSpace: RoomSpace = {
    youtubeId: space.youtubeId.trim().slice(0, 20),
    title: (space.title || 'Room Space').trim().slice(0, 80),
    author: (space.author || 'YouTube').trim().slice(0, 50),
    category: (space.category || 'lofi').trim().slice(0, 24),
    setByUid: space.setByUid || user.uid,
    setByName: (space.setByName || getCurrentUserName()).slice(0, 60),
    updatedAt: now,
    startedAt: now,
    anchorSeconds: safeAnchor,
    ...(safeDur && safeDur > 0 ? { durationSeconds: safeDur } : {}),
  };

  try {
    await updateDoc(doc(db, 'rooms', normalized), {
      sharedSpace: syncedSpace,
      updatedAt: now,
    });
  } catch (err) {
    console.warn('Sync space position error:', err);
  }
}

/**
 * Update member live presence (heartbeat, status, active task, hardcore flag, profile flex stats)
 */
export async function updateMemberPresence(
  code: string,
  status: 'focusing' | 'break' | 'idle',
  currentTask?: string,
  todayFocusMs?: number,
  hardcoreMode?: boolean,
  activeTaskDone?: boolean,
  level?: number,
  profile?: RoomMemberProfileSnapshot,
  timerSnapshot?: RoomMemberTimerSnapshot
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !code) return;

  const normalized = normalizeRoomCode(code);
  const memberRef = doc(db, 'rooms', normalized, 'members', user.uid);

  const updates: Partial<RoomMember> = {
    userId: user.uid,
    displayName: getCurrentUserName(),
    status,
    lastActive: Date.now(),
  };
  if (currentTask !== undefined) updates.currentTask = currentTask.slice(0, 120);
  if (todayFocusMs !== undefined) updates.todayFocusMs = todayFocusMs;
  if (hardcoreMode !== undefined) updates.hardcoreMode = hardcoreMode;
  if (activeTaskDone !== undefined) updates.activeTaskDone = activeTaskDone;
  if (level !== undefined) updates.level = clampSeasonLevel(level);
  if (timerSnapshot) {
    updates.timerMode = timerSnapshot.mode || 'pomodoro';
    updates.timerPhase = timerSnapshot.phase;
    updates.timerRemainingMs = Math.max(0, Number(timerSnapshot.remainingMs) || 0);
    updates.timerTargetEndAt = timerSnapshot.targetEndAt ?? null;
    if (timerSnapshot.elapsedMs !== undefined) {
      updates.timerElapsedMs = Math.max(0, Number(timerSnapshot.elapsedMs) || 0);
    }
    if (timerSnapshot.runStart !== undefined) {
      updates.timerRunStart = timerSnapshot.runStart ?? null;
    }
    if (timerSnapshot.nowMode !== undefined) {
      updates.nowMode = !!timerSnapshot.nowMode;
    }
  }
  if (profile) {
    if (profile.highestLevel !== undefined) updates.highestLevel = clampSeasonLevel(profile.highestLevel);
    if (profile.bio !== undefined) updates.bio = sanitizeBio(profile.bio);
    if (profile.avatarEmoji !== undefined) updates.avatarEmoji = sanitizeAvatarEmoji(profile.avatarEmoji);
    if (profile.avatarPhotoUrl !== undefined) updates.avatarPhotoUrl = sanitizeAvatarPhotoUrl(profile.avatarPhotoUrl);
    if (profile.totalFocusHours !== undefined) updates.totalFocusHours = Math.max(0, Number(profile.totalFocusHours) || 0);
    if (profile.hardcorePercent !== undefined) updates.hardcorePercent = Math.min(100, Math.max(0, Math.round(Number(profile.hardcorePercent) || 0)));
    if (profile.streakDays !== undefined) updates.streakDays = Math.max(0, Math.floor(Number(profile.streakDays) || 0));
    if (typeof profile.bounty === 'number') updates.bounty = clampBountyValue(profile.bounty);
    if (typeof profile.peakBounty === 'number') updates.peakBounty = clampBountyValue(profile.peakBounty);
    if (profile.bountyTier) {
      updates.bountyTier = sanitizeBountyTier(
        profile.bountyTier,
        updates.bounty ?? profile.bounty ?? 100000,
        profile.totalFocusHours
      );
    }
  }

  try {
    await setDoc(memberRef, updates, { merge: true });
  } catch (err) {
    console.warn('Presence update error:', err);
  }
}

/**
 * Broadcast timer update (for Host in synced rooms) with drift-free targetEndTime and optional Infinite finishEvent
 */
export async function broadcastRoomTimer(
  code: string,
  timer: TimerState,
  finishEvent?: InfiniteFinishEvent | null
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !code) return;

  const normalized = normalizeRoomCode(code);
  const roomRef = doc(db, 'rooms', normalized);
  const isInfinite = timer.mode === 'infinite';

  const payload: StudyRoomTimer = isInfinite
    ? {
        mode: 'infinite',
        status: timer.status,
        phase: 'focus',
        remainingMs: 0,
        durationMs: 0,
        cycle: timer.cycle,
        startedAt: timer.startedAt ?? null,
        targetEndTime: null,
        elapsedMs: computeInfiniteElapsedMs(timer),
        runs: serializeRunsForFirestore(timer.runs),
        runStart: timer.runStart ?? null,
        sessionId: timer.sessionId ?? null,
        ...(finishEvent !== undefined
          ? {
              finishEvent: finishEvent
                ? {
                    id: finishEvent.id,
                    sessionId: finishEvent.sessionId,
                    finishedAt: finishEvent.finishedAt,
                    totalElapsedMs: finishEvent.totalElapsedMs,
                    runs: serializeRunsForFirestore(finishEvent.runs),
                  }
                : null,
            }
          : {}),
      }
    : {
        mode: timer.mode || 'pomodoro',
        status: timer.status,
        phase: timer.phase,
        remainingMs: timer.remainingMs,
        durationMs: timer.durationMs,
        cycle: timer.cycle,
        startedAt: timer.startedAt ?? null,
        targetEndTime: timer.targetEndTime ?? null,
      };

  try {
    await setDoc(
      roomRef,
      {
        timer: payload,
        updatedAt: Date.now(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('Broadcast timer error:', err);
  }
}

/**
 * Send chat message, emoji reaction, nudge, or system milestone in the study room
 */
export async function sendRoomMessage(
  code: string,
  text: string,
  type: 'chat' | 'reaction' | 'system' | 'nudge' = 'chat'
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to send messages.');
  if (!code || !text.trim()) return;

  const normalized = normalizeRoomCode(code);
  const now = Date.now();
  const rand = Math.random().toString(36).slice(2, 6);
  const id = `msg_${user.uid.slice(0, 5)}_${now}_${rand}`;

  const message: RoomMessage = {
    id,
    senderId: user.uid,
    senderName: getCurrentUserName(),
    text: text.trim().slice(0, 360),
    type,
    createdAt: now,
  };

  try {
    await setDoc(doc(db, 'rooms', normalized, 'messages', id), message);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `rooms/${normalized}/messages`);
  }
}

/**
 * Send an encouraging accountability nudge to an idle member
 */
export async function sendRoomNudge(
  code: string,
  targetName: string,
  reason: 'idle' | 'break-overtime' = 'idle'
): Promise<void> {
  const senderName = getCurrentUserName();
  const text =
    reason === 'break-overtime'
      ? `☕ ${senderName} nudged ${targetName}: Break time's up — back to focus!`
      : `👋 ${senderName} nudged ${targetName}: Time to start focusing!`;
  await sendRoomMessage(code, text, 'nudge');
}

/**
 * Real-time listener for Room Document
 */
export function subscribeToStudyRoom(
  code: string,
  onRoom: (room: StudyRoom | null) => void
): Unsubscribe {
  const normalized = normalizeRoomCode(code);
  const roomRef = doc(db, 'rooms', normalized);

  return onSnapshot(
    roomRef,
    snap => {
      if (!snap.exists()) {
        onRoom(null);
        return;
      }
      onRoom(snap.data() as StudyRoom);
    },
    err => {
      console.warn('Room subscribe error:', err);
    }
  );
}

/**
 * Real-time listener for Room Members
 */
export function subscribeToRoomMembers(
  code: string,
  onMembers: (members: RoomMember[]) => void
): Unsubscribe {
  const normalized = normalizeRoomCode(code);
  const membersRef = collection(db, 'rooms', normalized, 'members');

  return onSnapshot(
    membersRef,
    snap => {
      const list: RoomMember[] = [];
      const now = Date.now();
      snap.forEach(d => {
        const m = d.data() as RoomMember;
        if (now - m.lastActive < 15 * 60 * 1000) {
          list.push(m);
        }
      });
      list.sort((a, b) => {
        if (a.isHost && !b.isHost) return -1;
        if (!a.isHost && b.isHost) return 1;
        return a.joinedAt - b.joinedAt;
      });
      onMembers(list);
    },
    err => {
      console.warn('Members subscribe error:', err);
    }
  );
}

/**
 * Real-time listener for Room Messages (streams latest 120 messages in chronological order)
 */
export function subscribeToRoomMessages(
  code: string,
  onMessages: (messages: RoomMessage[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const normalized = normalizeRoomCode(code);
  const messagesQuery = query(
    collection(db, 'rooms', normalized, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(120)
  );

  return onSnapshot(
    messagesQuery,
    snap => {
      const list: RoomMessage[] = [];
      snap.forEach(d => {
        list.push(d.data() as RoomMessage);
      });
      onMessages(sortRoomMessagesChronologically(list));
    },
    err => {
      console.warn('Messages subscribe error:', err);
      onError?.(err);
    }
  );
}
