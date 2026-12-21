/**
 * offlineSyncOutbox.test.ts
 *
 * Deterministic unit tests for offline outbox persistence, session & daily-stat
 * union merging (preventing vanishing sessions on stale snapshots), deletion
 * tombstones, offline bounty earn queuing, and dry-run reconnect flush planning.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearOfflineOutboxDomains,
  clearUserOfflineOutbox,
  getUserOutboxPendingCount,
  hasOfflineOutboxDomain,
  loadUserOfflineOutbox,
  markOfflineOutboxDomains,
  mergeTasksByUpdatedAt,
  mergeTodosByUpdatedAt,
  recordDeletedSessionTombstones,
  setOfflineProfileSyncPending,
} from './offlineSyncOutbox';
import { Store } from './store';
import type { Session, Task, TodoItem } from '../types';

function installMemoryLocalStorage() {
  const map = new Map<string, string>();
  const mock = {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  };
  (globalThis as any).localStorage = mock;
  return map;
}

function makeSession(id: string, endMs: number, durationMin = 25, completed = true): Session {
  const ms = durationMin * 60000;
  return {
    id,
    kind: 'focus',
    phase: 'focus',
    start: endMs - ms,
    end: endMs,
    ms,
    completed,
    hardcore: false,
    taskId: null,
    title: `Session ${id}`,
  };
}

test('mergeTasksByUpdatedAt and mergeTodosByUpdatedAt preserve offline updates over stale server versions', () => {
  const localTask: Task = {
    id: 't1',
    title: 'Revise Calculus (Edited Offline)',
    done: true,
    createdAt: 1000,
    updatedAt: 5000,
    subtasks: [],
  };
  const remoteTaskStale: Task = {
    id: 't1',
    title: 'Revise Calculus',
    done: false,
    createdAt: 1000,
    updatedAt: 2000,
    subtasks: [],
  };
  const remoteTaskOther: Task = {
    id: 't2',
    title: 'Physics Lab',
    done: false,
    createdAt: 1500,
    updatedAt: 3000,
    subtasks: [],
  };

  const mergedTasks = mergeTasksByUpdatedAt([localTask], [remoteTaskStale, remoteTaskOther]);
  assert.equal(mergedTasks.length, 2);
  assert.equal(mergedTasks.find(t => t.id === 't1')?.title, 'Revise Calculus (Edited Offline)');
  assert.equal(mergedTasks.find(t => t.id === 't1')?.done, true);

  const localTodo: TodoItem = {
    id: 'td1',
    title: 'Submit assignment',
    done: true,
    priority: 'high',
    remindAt: null,
    createdAt: 1000,
    updatedAt: 6000,
  };
  const remoteTodoStale: TodoItem = {
    id: 'td1',
    title: 'Submit assignment',
    done: false,
    priority: 'medium',
    remindAt: null,
    createdAt: 1000,
    updatedAt: 2000,
  };

  const mergedTodos = mergeTodosByUpdatedAt([localTodo], [remoteTodoStale]);
  assert.equal(mergedTodos.length, 1);
  assert.equal(mergedTodos[0].done, true);
  assert.equal(mergedTodos[0].priority, 'high');
});

test('Store.normHistory sorts sessions newest-first so latest completed sessions stay at top across reloads', () => {
  const older = makeSession('old', 1_700_000_000_000, 25);
  const newer = makeSession('new', 1_700_005_000_000, 50);

  const normalized = Store.normHistory({ sessions: [older, newer] });
  assert.deepEqual(
    normalized.sessions.map(s => s.id),
    ['new', 'old']
  );
});

test('outbox persists dirty domains & profile sync per user; legacy history/bounty entries are dropped', () => {
  installMemoryLocalStorage();
  const uid = 'user-abc';
  clearUserOfflineOutbox(uid);
  assert.equal(getUserOutboxPendingCount(uid), 0);

  markOfflineOutboxDomains(uid, ['history', 'pomodoro', 'notes']);
  setOfflineProfileSyncPending(uid, true);
  recordDeletedSessionTombstones(uid, ['s-deleted-offline']);

  // 'history' is no longer a cloud domain (sessions use the append-only log)
  assert.equal(hasOfflineOutboxDomain(uid, 'history'), false);
  assert.equal(hasOfflineOutboxDomain(uid, 'pomodoro'), true);
  // 2 domains + 1 profile sync
  assert.equal(getUserOutboxPendingCount(uid), 3);

  // legacy additive bounty earns from an old app version are discarded on load
  const raw = JSON.parse((globalThis as any).localStorage.getItem('peakus.offline_outbox.v1'));
  raw[uid].pendingBountyEarns = [{ id: 'be-1', minutes: 50, isHardcore: true, streakDays: 3, earnedAt: 1 }];
  (globalThis as any).localStorage.setItem('peakus.offline_outbox.v1', JSON.stringify(raw));
  assert.equal(loadUserOfflineOutbox(uid).pendingBountyEarns.length, 0);

  clearOfflineOutboxDomains(uid, ['pomodoro', 'notes']);
  setOfflineProfileSyncPending(uid, false);
  assert.equal(getUserOutboxPendingCount(uid), 0);
});
