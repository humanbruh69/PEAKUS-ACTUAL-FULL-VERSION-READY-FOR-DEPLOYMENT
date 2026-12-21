/**
 * offlineSyncOutbox.ts
 *
 * NOTE (stats rewrite): focus sessions, daily focus totals and the Bounty are NOT handled
 * here any more. Sessions sync through the append-only log in sessionSync.ts and all totals
 * are derived. The old max/"richer session wins" merges and additive bounty replays were
 * removed because they inflated stats.
 *
 * Durable per-user Offline Sync Outbox and deterministic merge utilities for Peakus.
 * Prevents completed focus sessions, daily focus stats, tasks, todos, and Bounty
 * earnings from vanishing when stale Firestore snapshots arrive or while offline.
 *
 * Edge cases handled:
 * - Browser restarts/reloads while offline retain dirty domains & pending bounty earns in localStorage.
 * - Stale remote `onSnapshot` payloads cannot drop locally completed sessions unless explicitly
 *   tombstoned via user delete (`deletedSessionIds`) or history clear (`clearedAt`).
 * - Concurrent offline/online edits across devices merge deterministically by ID and `updatedAt`.
 * - Dry-run planner (`planOfflineReconnectFlush`) simulates reconnect merges without mutating state.
 */

import type { Session, Task, TodoItem } from '../types';

export type OutboxSyncDomain =
  | 'settings'
  | 'savedLinks'
  | 'tasks'
  | 'todos'
  | 'todoPrefs'
  | 'history'
  | 'notes'
  | 'presets'
  | 'timer'
  | 'pomodoro'
  | 'dopamine'
  | 'displayName';

export interface PendingOfflineBountyEarn {
  id: string;
  minutes: number;
  isHardcore: boolean;
  streakDays: number;
  earnedAt: number;
}

export interface UserOfflineOutboxState {
  dirtyDomains: OutboxSyncDomain[];
  deletedSessionIds: Record<string, number>;
  clearedAt: number;
  pendingBountyEarns: PendingOfflineBountyEarn[];
  pendingProfileSync: boolean;
  updatedAt: number;
}

export interface FocusDayStatRecord {
  date: string;
  focusMinutes: number;
  focusMs: number;
  sessionCount: number;
  breakMinutes: number;
  breakMs: number;
}

export const OFFLINE_OUTBOX_STORAGE_KEY = 'peakus.offline_outbox.v1';
export const OFFLINE_TOMBSTONE_TTL_MS = 180 * 86400000;
export const MAX_TOMBSTONED_SESSION_IDS = 500;
export const MAX_PENDING_BOUNTY_EARNS = 200;

const VALID_DOMAINS = new Set<OutboxSyncDomain>([
  'settings',
  'savedLinks',
  'tasks',
  'todos',
  'todoPrefs',
  'history',
  'notes',
  'presets',
  'timer',
  'pomodoro',
  'dopamine',
  'displayName',
]);

type AllOutboxStore = Record<string, UserOfflineOutboxState>;

function createEmptyUserOutbox(): UserOfflineOutboxState {
  return {
    dirtyDomains: [],
    deletedSessionIds: {},
    clearedAt: 0,
    pendingBountyEarns: [],
    pendingProfileSync: false,
    updatedAt: 0,
  };
}

function readAllOutbox(): AllOutboxStore {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(OFFLINE_OUTBOX_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as AllOutboxStore;
  } catch {
    return {};
  }
}

function writeAllOutbox(store: AllOutboxStore): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(OFFLINE_OUTBOX_STORAGE_KEY, JSON.stringify(store));
  } catch {}
}

function sanitizeUserOutbox(
  raw: Partial<UserOfflineOutboxState> | undefined,
  now = Date.now()
): UserOfflineOutboxState {
  if (!raw || typeof raw !== 'object') return createEmptyUserOutbox();

  const dirtySet = new Set<OutboxSyncDomain>();
  if (Array.isArray(raw.dirtyDomains)) {
    for (const d of raw.dirtyDomains) {
      if (VALID_DOMAINS.has(d)) dirtySet.add(d);
    }
  }

  const deletedSessionIds: Record<string, number> = {};
  if (raw.deletedSessionIds && typeof raw.deletedSessionIds === 'object') {
    const entries = Object.entries(raw.deletedSessionIds)
      .filter(([, ts]) => Number.isFinite(Number(ts)) && now - Number(ts) <= OFFLINE_TOMBSTONE_TTL_MS)
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .slice(0, MAX_TOMBSTONED_SESSION_IDS);
    for (const [id, ts] of entries) {
      if (id) deletedSessionIds[id] = Number(ts);
    }
  }

  // Legacy queued bounty "earn" events are discarded: the bounty is derived from sessions now,
  // and replaying additive earns is exactly what double-counted it.
  const pendingBountyEarns: PendingOfflineBountyEarn[] = [];
  dirtySet.delete('history');

  return {
    dirtyDomains: Array.from(dirtySet),
    deletedSessionIds,
    clearedAt: Math.max(0, Number(raw.clearedAt) || 0),
    pendingBountyEarns,
    pendingProfileSync: !!raw.pendingProfileSync,
    updatedAt: Math.max(0, Number(raw.updatedAt) || 0),
  };
}

/**
 * Load a user's persisted offline outbox state from localStorage.
 */
export function loadUserOfflineOutbox(userId: string): UserOfflineOutboxState {
  if (!userId) return createEmptyUserOutbox();
  const all = readAllOutbox();
  return sanitizeUserOutbox(all[userId]);
}

function saveUserOfflineOutbox(userId: string, state: UserOfflineOutboxState): void {
  if (!userId) return;
  const all = readAllOutbox();
  all[userId] = sanitizeUserOutbox(state);
  writeAllOutbox(all);
}

/**
 * Count how many queued offline updates are awaiting cloud flush for a user.
 */
export function getUserOutboxPendingCount(userId: string | null | undefined): number {
  if (!userId) return 0;
  const outbox = loadUserOfflineOutbox(userId);
  return (
    outbox.dirtyDomains.filter(d => d !== 'history').length +
    (outbox.pendingProfileSync ? 1 : 0)
  );
}

/**
 * Mark specific cloud sync domains as dirty in durable offline storage.
 */
export function markOfflineOutboxDomains(
  userId: string,
  domains: OutboxSyncDomain[],
  now = Date.now()
): UserOfflineOutboxState {
  if (!userId || domains.length === 0) return loadUserOfflineOutbox(userId);
  const current = loadUserOfflineOutbox(userId);
  const set = new Set<OutboxSyncDomain>(current.dirtyDomains);
  for (const d of domains) {
    if (VALID_DOMAINS.has(d)) set.add(d);
  }
  const next: UserOfflineOutboxState = {
    ...current,
    dirtyDomains: Array.from(set),
    updatedAt: now,
  };
  saveUserOfflineOutbox(userId, next);
  return next;
}

/**
 * Clear specific domains from the persistent outbox after a confirmed online push.
 */
export function clearOfflineOutboxDomains(
  userId: string,
  domains: OutboxSyncDomain[],
  now = Date.now()
): UserOfflineOutboxState {
  if (!userId || domains.length === 0) return loadUserOfflineOutbox(userId);
  const current = loadUserOfflineOutbox(userId);
  const toRemove = new Set(domains);
  const next: UserOfflineOutboxState = {
    ...current,
    dirtyDomains: current.dirtyDomains.filter(d => !toRemove.has(d)),
    updatedAt: now,
  };
  saveUserOfflineOutbox(userId, next);
  return next;
}

/**
 * Check whether a specific domain has unpushed local changes in the offline outbox.
 */
export function hasOfflineOutboxDomain(userId: string, domain: OutboxSyncDomain): boolean {
  if (!userId) return false;
  return loadUserOfflineOutbox(userId).dirtyDomains.includes(domain);
}

/**
 * Record explicit session deletions (or clear-all) so remote merges never resurrect deleted rows.
 */
export function recordDeletedSessionTombstones(
  userId: string,
  sessionIds: string[],
  clearedAt?: number,
  now = Date.now()
): UserOfflineOutboxState {
  if (!userId) return createEmptyUserOutbox();
  const current = loadUserOfflineOutbox(userId);
  const deletedSessionIds = { ...current.deletedSessionIds };
  for (const id of sessionIds) {
    if (typeof id === 'string' && id) {
      deletedSessionIds[id] = now;
    }
  }
  const nextClearedAt = clearedAt ? Math.max(current.clearedAt, clearedAt) : current.clearedAt;
  const next: UserOfflineOutboxState = {
    ...current,
    deletedSessionIds,
    clearedAt: nextClearedAt,
    updatedAt: now,
  };
  saveUserOfflineOutbox(userId, next);
  return next;
}

/**
 * Mark or clear whether public profile metadata needs a push once back online.
 */
export function setOfflineProfileSyncPending(userId: string, pending: boolean): void {
  if (!userId) return;
  const current = loadUserOfflineOutbox(userId);
  saveUserOfflineOutbox(userId, {
    ...current,
    pendingProfileSync: pending,
    updatedAt: Date.now(),
  });
}

/**
 * Wipe a user's offline outbox (only on intentional logout or account deletion).
 */
export function clearUserOfflineOutbox(userId?: string): void {
  if (!userId) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(OFFLINE_OUTBOX_STORAGE_KEY);
      }
    } catch {}
    return;
  }
  const all = readAllOutbox();
  delete all[userId];
  writeAllOutbox(all);
}

/**
 * Deterministic union merge for Task arrays using `updatedAt` timestamps.
 */
export function mergeTasksByUpdatedAt(
  localTasks: Task[] = [],
  remoteTasks: Task[] = []
): Task[] {
  const byId = new Map<string, Task>();
  const orderIds: string[] = [];

  for (const t of [...localTasks, ...remoteTasks]) {
    if (!t || typeof t.id !== 'string') continue;
    if (!byId.has(t.id)) orderIds.push(t.id);
    const prev = byId.get(t.id);
    if (!prev || (Number(t.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
      byId.set(t.id, t);
    }
  }

  return orderIds.map(id => byId.get(id)!).filter(Boolean);
}

/**
 * Deterministic union merge for TodoItem arrays using `updatedAt` timestamps.
 */
export function mergeTodosByUpdatedAt(
  localTodos: TodoItem[] = [],
  remoteTodos: TodoItem[] = []
): TodoItem[] {
  const byId = new Map<string, TodoItem>();
  const orderIds: string[] = [];

  for (const t of [...localTodos, ...remoteTodos]) {
    if (!t || typeof t.id !== 'string') continue;
    if (!byId.has(t.id)) orderIds.push(t.id);
    const prev = byId.get(t.id);
    if (!prev || (Number(t.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
      byId.set(t.id, t);
    }
  }

  return orderIds.map(id => byId.get(id)!).filter(Boolean);
}
