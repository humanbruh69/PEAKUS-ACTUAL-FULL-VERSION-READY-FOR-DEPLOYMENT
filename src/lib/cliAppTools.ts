import type { Task, TimerPhase, TimerSettings, TimerState, TodoItem, TodoPriority } from '../types';
import {
  computeInfiniteElapsedMs,
  formatCountUpClock,
  pauseInfiniteTimer,
  resetInfiniteTimerState,
  startInfiniteTimer,
} from './infiniteEngine';

export interface PeakusStateFocusTask {
  id: string;
  title: string;
  estimateMinutes: number | null;
  status: 'completed' | 'pending';
  done: boolean;
  isActive: boolean;
}

export interface PeakusStateTodoItem {
  id: string;
  title: string;
  note: string;
  priority: TodoPriority;
  completed: boolean;
  status: 'todo' | 'in_progress' | 'done';
  remindAt: number | null;
}

export interface PeakusStateSnapshot {
  focusTasks: PeakusStateFocusTask[];
  todos: PeakusStateTodoItem[];
  notes: {
    content: string;
    lineCount: number;
    charCount: number;
  };
  pomodoro: {
    status: 'running' | 'paused' | 'idle';
    phase: 'focus' | 'shortBreak' | 'longBreak';
    mode: 'pomodoro' | 'countdown' | 'infinite';
    activeLabel: string;
    remainingMs: number;
    remainingFormatted: string;
    durationMs: number;
    cycle: number;
    configuredDurations: {
      focusMinutes: number;
      shortBreakMinutes: number;
      longBreakMinutes: number;
      countdownMinutes: number;
      cycles: number;
    };
    flowMode: boolean;
    hardcoreMode: boolean;
  };
  stats: {
    todayFocusMinutes: number;
    todayFocusMs: number;
    totalFocusMinutes: number;
    totalFocusMs: number;
    completedSessions: number;
    streakCount: number;
    streakGoalMinutes: number;
    bounty: number | null;
    bountyTier: string | null;
    themeLabel: string | null;
  };
}

export interface PeakusStateSnapshotInput {
  tasks: Task[];
  todos: TodoItem[];
  notes: string;
  timer: TimerState;
  timerSettings: TimerSettings;
  activeTaskId?: string | null;
  stats: {
    todayFocusMs: number;
    totalFocusMs: number;
    completedSessions: number;
    streakCount: number;
  };
  bounty?: number | null;
  bountyTier?: string | null;
  themeLabel?: string | null;
  now?: number;
}

export function formatRemainingClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function toExternalPomodoroPhase(phase: TimerPhase): 'focus' | 'shortBreak' | 'longBreak' {
  if (phase === 'short') return 'shortBreak';
  if (phase === 'long') return 'longBreak';
  return 'focus';
}

export function normalizePomodoroModeArg(raw: unknown): TimerPhase | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (key === 'focus' || key === 'work' || key === 'study') return 'focus';
  if (key === 'shortbreak' || key === 'short') return 'short';
  if (key === 'longbreak' || key === 'long') return 'long';
  return null;
}

export function buildPeakusStateSnapshot(input: PeakusStateSnapshotInput): PeakusStateSnapshot {
  const now = input.now ?? Date.now();
  const activeTask = input.activeTaskId
    ? input.tasks.find(t => t.id === input.activeTaskId) || null
    : input.tasks.find(t => t.active && !t.done) || null;

  const isInfinite = input.timerSettings.mode === 'infinite' || input.timer.mode === 'infinite';
  const remainingMs = isInfinite
    ? computeInfiniteElapsedMs(input.timer, now)
    : input.timer.status === 'running' && input.timer.targetEndTime
    ? Math.max(0, input.timer.targetEndTime - now)
    : Math.max(0, input.timer.remainingMs);

  const notesContent = input.notes || '';
  const trimmedNotes = notesContent.trim();

  return {
    focusTasks: input.tasks.map(task => ({
      id: task.id,
      title: task.title,
      estimateMinutes: typeof task.estimate === 'number' ? task.estimate : null,
      status: task.done ? 'completed' : 'pending',
      done: Boolean(task.done),
      isActive: Boolean(activeTask && task.id === activeTask.id),
    })),
    todos: input.todos.map(td => ({
      id: td.id,
      title: td.title,
      note: td.note || '',
      priority: td.priority || 'medium',
      completed: Boolean(td.done),
      status: td.status || (td.done ? 'done' : 'todo'),
      remindAt: td.remindAt ?? null,
    })),
    notes: {
      content: notesContent,
      lineCount: trimmedNotes ? trimmedNotes.split('\n').length : 0,
      charCount: notesContent.length,
    },
    pomodoro: {
      status: input.timer.status,
      phase: toExternalPomodoroPhase(input.timer.phase),
      mode: input.timerSettings.mode,
      activeLabel: activeTask?.title || input.timerSettings.label || 'Focus',
      remainingMs,
      remainingFormatted: isInfinite ? formatCountUpClock(remainingMs) : formatRemainingClock(remainingMs),
      durationMs: input.timer.durationMs,
      cycle: input.timer.cycle,
      configuredDurations: {
        focusMinutes: input.timerSettings.focus,
        shortBreakMinutes: input.timerSettings.short,
        longBreakMinutes: input.timerSettings.long,
        countdownMinutes: input.timerSettings.countdown,
        cycles: input.timerSettings.cycles,
      },
      flowMode: Boolean(input.timerSettings.flowMode),
      hardcoreMode: Boolean(input.timerSettings.hardcoreMode),
    },
    stats: {
      todayFocusMinutes: Math.max(0, Math.round((input.stats.todayFocusMs || 0) / 60000)),
      todayFocusMs: Math.max(0, input.stats.todayFocusMs || 0),
      totalFocusMinutes: Math.max(0, Math.round((input.stats.totalFocusMs || 0) / 60000)),
      totalFocusMs: Math.max(0, input.stats.totalFocusMs || 0),
      completedSessions: Math.max(0, input.stats.completedSessions || 0),
      streakCount: Math.max(0, input.stats.streakCount || 0),
      streakGoalMinutes: Math.max(1, input.timerSettings.streakGoal || 30),
      bounty: typeof input.bounty === 'number' ? input.bounty : null,
      bountyTier: input.bountyTier || null,
      themeLabel: input.themeLabel || null,
    },
  };
}

export interface UpdateTodoItemArgs {
  id?: string;
  matchTitle?: string;
  completed?: boolean;
  toggleCompleted?: boolean;
  title?: string;
  priority?: string;
  note?: string;
}

function findItemByIdOrExactTitle<T extends { id: string; title: string }>(
  items: T[],
  id?: string,
  matchTitle?: string,
  allowIdAsExactTitle = false
): T | null {
  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (cleanId) {
    const byId = items.find(item => item.id === cleanId);
    if (byId) return byId;
  }

  const candidateTitle =
    typeof matchTitle === 'string' && matchTitle.trim()
      ? matchTitle.trim()
      : allowIdAsExactTitle && cleanId
      ? cleanId
      : '';
  if (!candidateTitle) return null;

  const exact = items.find(item => item.title.trim() === candidateTitle);
  if (exact) return exact;
  const lowered = candidateTitle.toLowerCase();
  return items.find(item => item.title.trim().toLowerCase() === lowered) || null;
}

export function applyUpdateTodoItem(
  todos: TodoItem[],
  args: UpdateTodoItemArgs,
  now = Date.now()
): { nextTodos: TodoItem[]; updated: TodoItem; summary: string } {
  const target = findItemByIdOrExactTitle(todos, args.id, args.matchTitle, true);
  if (!target) {
    throw new Error('Todo item not found. Call get_peakus_state first to inspect valid IDs or exact titles.');
  }

  let nextDone = Boolean(target.done);
  if (typeof args.completed === 'boolean') {
    nextDone = args.completed;
  } else if (args.toggleCompleted) {
    nextDone = !target.done;
  }

  const nextTitle =
    typeof args.title === 'string' && args.title.trim()
      ? args.title.trim().slice(0, 140)
      : target.title;

  let nextPriority: TodoPriority = target.priority || 'medium';
  if (typeof args.priority === 'string') {
    const p = args.priority.trim().toLowerCase();
    if (p === 'low' || p === 'medium' || p === 'high') {
      nextPriority = p;
    }
  }

  let nextNote = target.note;
  if (typeof args.note === 'string') {
    const trimmed = args.note.trim().slice(0, 400);
    nextNote = trimmed || undefined;
  }

  const updated: TodoItem = {
    ...target,
    title: nextTitle,
    done: nextDone,
    status: nextDone ? 'done' : target.status === 'done' ? 'todo' : target.status || 'todo',
    priority: nextPriority,
    note: nextNote,
    updatedAt: now,
  };

  const nextTodos = todos.map(td => (td.id === target.id ? updated : td));
  const changes: string[] = [];
  if (nextDone !== Boolean(target.done)) {
    changes.push(nextDone ? 'marked completed' : 'marked active');
  }
  if (nextTitle !== target.title) changes.push(`renamed to "${nextTitle}"`);
  if (nextPriority !== (target.priority || 'medium')) changes.push(`priority ${nextPriority}`);
  if (nextNote !== target.note) changes.push(nextNote ? 'note updated' : 'note cleared');

  const summary =
    changes.length > 0
      ? `Updated to-do "${updated.title}" (${changes.join(', ')}).`
      : `Updated to-do "${updated.title}".`;

  return { nextTodos, updated, summary };
}

export function applyDeleteTodoItem(
  todos: TodoItem[],
  args: { id?: string; matchTitle?: string }
): { nextTodos: TodoItem[]; deleted: TodoItem; summary: string } {
  const target = findItemByIdOrExactTitle(todos, args.id, args.matchTitle, false);
  if (!target) {
    throw new Error('Todo item not found. Call get_peakus_state to verify its id.');
  }
  return {
    nextTodos: todos.filter(td => td.id !== target.id),
    deleted: target,
    summary: `Deleted to-do "${target.title}".`,
  };
}

export interface UpdateFocusTaskArgs {
  id?: string;
  matchTitle?: string;
  completed?: boolean;
  toggleCompleted?: boolean;
  title?: string;
  estimateMinutes?: number | null;
}

export function applyUpdateFocusTask(
  tasks: Task[],
  args: UpdateFocusTaskArgs,
  now = Date.now()
): { nextTasks: Task[]; updated: Task; summary: string } {
  const target = findItemByIdOrExactTitle(tasks, args.id, args.matchTitle, false);
  if (!target) {
    throw new Error('Focus task not found. Call get_peakus_state first to inspect valid task IDs.');
  }

  let nextDone = Boolean(target.done);
  if (typeof args.completed === 'boolean') {
    nextDone = args.completed;
  } else if (args.toggleCompleted) {
    nextDone = !target.done;
  }

  const nextTitle =
    typeof args.title === 'string' && args.title.trim()
      ? args.title.trim().slice(0, 140)
      : target.title;

  let nextEstimate = target.estimate ?? null;
  if (args.estimateMinutes === null || args.estimateMinutes === 0) {
    nextEstimate = null;
  } else if (typeof args.estimateMinutes === 'number' && Number.isFinite(args.estimateMinutes)) {
    nextEstimate = Math.max(5, Math.min(240, Math.round(args.estimateMinutes)));
  }

  const updated: Task = {
    ...target,
    title: nextTitle,
    done: nextDone,
    doneAt: nextDone ? (target.doneAt || now) : null,
    estimate: nextEstimate,
    updatedAt: now,
  };

  const nextTasks = tasks.map(t => (t.id === target.id ? updated : t));
  const changes: string[] = [];
  if (nextDone !== Boolean(target.done)) {
    changes.push(nextDone ? 'marked completed' : 'marked pending');
  }
  if (nextTitle !== target.title) changes.push(`renamed to "${nextTitle}"`);
  if (nextEstimate !== (target.estimate ?? null)) {
    changes.push(nextEstimate ? `estimate ${nextEstimate}m` : 'estimate cleared');
  }

  const summary =
    changes.length > 0
      ? `Updated focus task "${updated.title}" (${changes.join(', ')}).`
      : `Updated focus task "${updated.title}".`;

  return { nextTasks, updated, summary };
}

export function applyDeleteFocusTask(
  tasks: Task[],
  args: { id?: string; matchTitle?: string }
): { nextTasks: Task[]; deleted: Task; summary: string } {
  const target = findItemByIdOrExactTitle(tasks, args.id, args.matchTitle, false);
  if (!target) {
    throw new Error('Focus task not found. Call get_peakus_state to verify its id.');
  }
  return {
    nextTasks: tasks.filter(t => t.id !== target.id),
    deleted: target,
    summary: `Deleted focus task "${target.title}".`,
  };
}

export interface ControlPomodoroArgs {
  action: string;
  mode?: string;
}

export function applyControlPomodoroAction(
  timer: TimerState,
  settings: TimerSettings,
  getPhaseDurationMs: (phase: TimerPhase) => number,
  args: ControlPomodoroArgs,
  now = Date.now()
): { nextTimer: TimerState; actionTaken: 'start' | 'pause' | 'reset' | 'switch'; summary: string } {
  const rawAction = String(args.action || '').trim().toLowerCase();
  const action: 'start' | 'pause' | 'reset' | 'switch' | null =
    rawAction === 'start' || rawAction === 'resume'
      ? 'start'
      : rawAction === 'pause' || rawAction === 'stop'
      ? 'pause'
      : rawAction === 'reset'
      ? 'reset'
      : rawAction === 'switch' || rawAction === 'mode' || rawAction === 'phase'
      ? 'switch'
      : null;

  if (!action) {
    throw new Error(`Invalid timer action "${args.action}". Use start, pause, reset, or switch.`);
  }

  const requestedPhase = args.mode !== undefined ? normalizePomodoroModeArg(args.mode) : null;
  if (args.mode !== undefined && !requestedPhase) {
    throw new Error(`Invalid timer mode "${args.mode}". Use focus, shortBreak, or longBreak.`);
  }

  const isHardcore = Boolean(settings.hardcoreMode) && settings.mode !== 'infinite';
  const isInfinite = settings.mode === 'infinite' || timer.mode === 'infinite';

  if (isInfinite) {
    if (action === 'switch') {
      throw new Error('Infinite Mode counts up continuously and has no break phases.');
    }
    if (action === 'pause') {
      if (timer.status !== 'running') {
        const cur = computeInfiniteElapsedMs(timer, now);
        return {
          nextTimer: timer,
          actionTaken: 'pause',
          summary: `Infinite timer is already ${timer.status} (${formatCountUpClock(cur)} elapsed).`,
        };
      }
      const nextTimer = pauseInfiniteTimer(timer, now);
      return {
        nextTimer,
        actionTaken: 'pause',
        summary: `Paused Infinite timer at ${formatCountUpClock(computeInfiniteElapsedMs(nextTimer, now))}.`,
      };
    }
    if (action === 'reset') {
      return {
        nextTimer: resetInfiniteTimerState(timer.cycle),
        actionTaken: 'reset',
        summary: 'Reset Infinite timer to 00:00.',
      };
    }
    // start
    if (timer.status === 'running') {
      return {
        nextTimer: timer,
        actionTaken: 'start',
        summary: `Infinite timer is already running (${formatCountUpClock(computeInfiniteElapsedMs(timer, now))}).`,
      };
    }
    const nextTimer = startInfiniteTimer(timer, now);
    return {
      nextTimer,
      actionTaken: 'start',
      summary: `Started Infinite timer (${formatCountUpClock(computeInfiniteElapsedMs(nextTimer, now))}).`,
    };
  }

  if (action === 'pause') {
    if (isHardcore) {
      throw new Error('Cannot pause timer while Hardcore Mode is active.');
    }
    if (timer.status !== 'running') {
      return {
        nextTimer: timer,
        actionTaken: 'pause',
        summary: `Timer is already ${timer.status} (${formatRemainingClock(timer.remainingMs)} remaining).`,
      };
    }
    const rem = timer.targetEndTime ? Math.max(0, timer.targetEndTime - now) : timer.remainingMs;
    const nextTimer: TimerState = {
      ...timer,
      status: 'paused',
      remainingMs: rem,
      targetEndTime: null,
    };
    return {
      nextTimer,
      actionTaken: 'pause',
      summary: `Paused ${toExternalPomodoroPhase(nextTimer.phase)} timer at ${formatRemainingClock(rem)}.`,
    };
  }

  if (action === 'reset') {
    if (isHardcore) {
      throw new Error('Cannot reset timer via CLI while Hardcore Mode is active.');
    }
    const targetPhase = requestedPhase || timer.phase;
    const dur = getPhaseDurationMs(targetPhase);
    const nextTimer: TimerState = {
      ...timer,
      status: 'idle',
      phase: targetPhase,
      remainingMs: dur,
      durationMs: dur,
      targetEndTime: null,
      startedAt: null,
      sessionStartedAt: null,
      interrupted: false,
    };
    return {
      nextTimer,
      actionTaken: 'reset',
      summary: `Reset ${toExternalPomodoroPhase(targetPhase)} timer to ${formatRemainingClock(dur)}.`,
    };
  }

  if (action === 'switch') {
    if (!requestedPhase) {
      throw new Error('Switching timer mode requires mode: focus, shortBreak, or longBreak.');
    }
    if (isHardcore && requestedPhase !== timer.phase) {
      throw new Error('Cannot switch timer phase while Hardcore Mode is active.');
    }
    const dur = getPhaseDurationMs(requestedPhase);
    const nextTimer: TimerState = {
      ...timer,
      status: 'idle',
      phase: requestedPhase,
      remainingMs: dur,
      durationMs: dur,
      targetEndTime: null,
      startedAt: null,
      sessionStartedAt: null,
    };
    return {
      nextTimer,
      actionTaken: 'switch',
      summary: `Switched timer to ${toExternalPomodoroPhase(requestedPhase)} (${formatRemainingClock(dur)}).`,
    };
  }

  // action === 'start'
  const switchingOnStart = Boolean(requestedPhase && requestedPhase !== timer.phase);
  if (switchingOnStart && isHardcore) {
    throw new Error('Cannot switch timer phase while Hardcore Mode is active.');
  }
  const targetPhase = requestedPhase || timer.phase;
  const dur = getPhaseDurationMs(targetPhase);
  const effectiveRem = switchingOnStart
    ? dur
    : timer.status === 'running' && timer.targetEndTime
    ? Math.max(0, timer.targetEndTime - now)
    : timer.remainingMs <= 0
    ? dur
    : timer.remainingMs;

  if (timer.status === 'running' && !switchingOnStart) {
    return {
      nextTimer: timer,
      actionTaken: 'start',
      summary: `${toExternalPomodoroPhase(targetPhase)} timer is already running (${formatRemainingClock(effectiveRem)} left).`,
    };
  }

  const nextTimer: TimerState = {
    ...timer,
    status: 'running',
    phase: targetPhase,
    remainingMs: effectiveRem,
    durationMs: switchingOnStart || timer.remainingMs <= 0 ? dur : timer.durationMs,
    targetEndTime: now + effectiveRem,
    startedAt: switchingOnStart ? now : timer.startedAt || now,
    sessionStartedAt: switchingOnStart ? now : timer.sessionStartedAt || now,
    interrupted: false,
  };
  return {
    nextTimer,
    actionTaken: 'start',
    summary: `Started ${toExternalPomodoroPhase(targetPhase)} timer (${formatRemainingClock(effectiveRem)}).`,
  };
}
