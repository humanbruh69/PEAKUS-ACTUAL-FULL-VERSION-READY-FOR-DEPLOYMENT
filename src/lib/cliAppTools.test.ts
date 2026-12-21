import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS } from './constants';
import type { Task, TimerState, TodoItem } from '../types';
import {
  applyControlPomodoroAction,
  applyDeleteFocusTask,
  applyDeleteTodoItem,
  applyUpdateFocusTask,
  applyUpdateTodoItem,
  buildPeakusStateSnapshot,
} from './cliAppTools';

const SAMPLE_TASKS: Task[] = [
  {
    id: 'task-1',
    title: 'Derive Navier-Stokes equations',
    done: false,
    estimate: 45,
    createdAt: 1000,
    updatedAt: 1000,
    subtasks: [],
    active: true,
  },
  {
    id: 'task-2',
    title: 'Review OS paging slides',
    done: true,
    estimate: 25,
    createdAt: 1000,
    updatedAt: 2000,
    doneAt: 2000,
    subtasks: [],
  },
];

const SAMPLE_TODOS: TodoItem[] = [
  {
    id: 'todo-1',
    title: 'Submit physics problem set',
    note: 'Problems 1-4 due Friday',
    priority: 'high',
    done: false,
    status: 'todo',
    tags: [],
    subtasks: [],
    remindAt: null,
    createdAt: 1000,
    updatedAt: 1000,
  },
  {
    id: 'todo-2',
    title: 'Order lab notebook',
    priority: 'low',
    done: true,
    status: 'done',
    tags: [],
    subtasks: [],
    remindAt: null,
    createdAt: 1000,
    updatedAt: 2000,
  },
];

test('buildPeakusStateSnapshot captures tasks, todos, notes, live timer remaining time, and stats', () => {
  const now = 1_700_000_000_000;
  const timer: TimerState = {
    phase: 'short',
    status: 'running',
    durationMs: 5 * 60000,
    remainingMs: 5 * 60000,
    targetEndTime: now + 185_000, // 3m 05s left
    cycle: 2,
  };

  const snap = buildPeakusStateSnapshot({
    tasks: SAMPLE_TASKS,
    todos: SAMPLE_TODOS,
    notes: 'Line A\nLine B',
    timer,
    timerSettings: { ...DEFAULTS.timer, label: 'Deep Study', flowMode: true },
    activeTaskId: 'task-1',
    stats: {
      todayFocusMs: 75 * 60000,
      totalFocusMs: 420 * 60000,
      completedSessions: 9,
      streakCount: 6,
    },
    bounty: 348_000_000,
    bountyTier: 'Warlord',
    themeLabel: 'focus / cafe',
    now,
  });

  assert.equal(snap.focusTasks.length, 2);
  assert.deepEqual(snap.focusTasks[0], {
    id: 'task-1',
    title: 'Derive Navier-Stokes equations',
    estimateMinutes: 45,
    status: 'pending',
    done: false,
    isActive: true,
  });
  assert.equal(snap.focusTasks[1].status, 'completed');

  assert.equal(snap.todos.length, 2);
  assert.equal(snap.todos[0].completed, false);
  assert.equal(snap.todos[0].priority, 'high');
  assert.equal(snap.todos[0].note, 'Problems 1-4 due Friday');

  assert.equal(snap.notes.content, 'Line A\nLine B');
  assert.equal(snap.notes.lineCount, 2);

  assert.equal(snap.pomodoro.status, 'running');
  assert.equal(snap.pomodoro.phase, 'shortBreak');
  assert.equal(snap.pomodoro.activeLabel, 'Derive Navier-Stokes equations');
  assert.equal(snap.pomodoro.remainingMs, 185_000);
  assert.equal(snap.pomodoro.remainingFormatted, '03:05');
  assert.equal(snap.pomodoro.configuredDurations.focusMinutes, DEFAULTS.timer.focus);
  assert.equal(snap.pomodoro.flowMode, true);

  assert.equal(snap.stats.todayFocusMinutes, 75);
  assert.equal(snap.stats.totalFocusMinutes, 420);
  assert.equal(snap.stats.completedSessions, 9);
  assert.equal(snap.stats.streakCount, 6);
  assert.equal(snap.stats.bounty, 348_000_000);
  assert.equal(snap.stats.bountyTier, 'Warlord');
});

test('todo and focus task update/delete helpers mutate cleanly by id or exact title', () => {
  // Update todo by id: toggle & edit
  const tdRes1 = applyUpdateTodoItem(
    SAMPLE_TODOS,
    { id: 'todo-1', toggleCompleted: true, priority: 'medium', note: 'Submitted PDF' },
    5000
  );
  assert.equal(tdRes1.updated.done, true);
  assert.equal(tdRes1.updated.status, 'done');
  assert.equal(tdRes1.updated.priority, 'medium');
  assert.equal(tdRes1.updated.note, 'Submitted PDF');

  // Update todo by exact title match (case-insensitive)
  const tdRes2 = applyUpdateTodoItem(
    SAMPLE_TODOS,
    { matchTitle: 'submit physics problem set', title: 'Submit Physics PS #4' },
    6000
  );
  assert.equal(tdRes2.updated.id, 'todo-1');
  assert.equal(tdRes2.updated.title, 'Submit Physics PS #4');

  // Delete todo by id
  const tdDel = applyDeleteTodoItem(SAMPLE_TODOS, { id: 'todo-2' });
  assert.equal(tdDel.nextTodos.length, 1);
  assert.equal(tdDel.deleted.id, 'todo-2');

  assert.throws(() => applyDeleteTodoItem(SAMPLE_TODOS, { id: 'missing-id' }), /not found/i);

  // Update focus task by id
  const taskUpd = applyUpdateFocusTask(
    SAMPLE_TASKS,
    { id: 'task-1', completed: true, estimateMinutes: 60 },
    7000
  );
  assert.equal(taskUpd.updated.done, true);
  assert.equal(taskUpd.updated.doneAt, 7000);
  assert.equal(taskUpd.updated.estimate, 60);

  // Delete focus task by id
  const taskDel = applyDeleteFocusTask(SAMPLE_TASKS, { id: 'task-2' });
  assert.equal(taskDel.nextTasks.length, 1);
  assert.equal(taskDel.deleted.id, 'task-2');
});

test('applyControlPomodoroAction supports start, pause, reset, switch modes, and respects hardcore mode', () => {
  const now = 1_700_000_000_000;
  const getDur = (phase: 'focus' | 'short' | 'long') =>
    phase === 'focus' ? 25 * 60000 : phase === 'short' ? 5 * 60000 : 15 * 60000;

  const idleTimer: TimerState = {
    phase: 'focus',
    status: 'idle',
    durationMs: 25 * 60000,
    remainingMs: 25 * 60000,
    targetEndTime: null,
    cycle: 0,
  };

  // Start
  const started = applyControlPomodoroAction(idleTimer, DEFAULTS.timer, getDur, { action: 'start' }, now);
  assert.equal(started.nextTimer.status, 'running');
  assert.equal(started.nextTimer.targetEndTime, now + 25 * 60000);

  // Pause 10 seconds later
  const paused = applyControlPomodoroAction(
    started.nextTimer,
    DEFAULTS.timer,
    getDur,
    { action: 'pause' },
    now + 10_000
  );
  assert.equal(paused.nextTimer.status, 'paused');
  assert.equal(paused.nextTimer.remainingMs, 25 * 60000 - 10_000);
  assert.equal(paused.nextTimer.targetEndTime, null);

  // Switch to longBreak
  const switched = applyControlPomodoroAction(
    paused.nextTimer,
    DEFAULTS.timer,
    getDur,
    { action: 'switch', mode: 'longBreak' },
    now + 12_000
  );
  assert.equal(switched.nextTimer.phase, 'long');
  assert.equal(switched.nextTimer.status, 'idle');
  assert.equal(switched.nextTimer.remainingMs, 15 * 60000);

  // Reset back to shortBreak
  const reset = applyControlPomodoroAction(
    switched.nextTimer,
    DEFAULTS.timer,
    getDur,
    { action: 'reset', mode: 'shortBreak' },
    now + 13_000
  );
  assert.equal(reset.nextTimer.phase, 'short');
  assert.equal(reset.nextTimer.status, 'idle');
  assert.equal(reset.nextTimer.remainingMs, 5 * 60000);

  // Hardcore blocks pause/reset/switch
  assert.throws(
    () =>
      applyControlPomodoroAction(
        started.nextTimer,
        { ...DEFAULTS.timer, hardcoreMode: true },
        getDur,
        { action: 'pause' },
        now + 15_000
      ),
    /Hardcore Mode/i
  );
});
