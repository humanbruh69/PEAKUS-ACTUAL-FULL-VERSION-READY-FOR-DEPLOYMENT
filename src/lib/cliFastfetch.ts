import type { Task, TimerSettings, TodoItem } from '../types';
import {
  CLI_SYSTEM_PRESETS,
  getCliModelMeta,
  maskGeminiKey,
  type CliModelId,
  type CliSystemPresetId,
  type CliThinkLevel,
} from './cliEngine';
import { formatPosterBounty } from './bountyEngine';

export interface FastfetchAsciiLine {
  text: string;
  tone: 'bright' | 'mid' | 'base';
}

export interface FastfetchSpecRow {
  key: string;
  label: string;
  value: string;
  tone?: 'accent' | 'ok' | 'warn' | 'muted';
}

export interface FastfetchPaletteSwatch {
  id: string;
  color: string;
  label: string;
}

export interface FastfetchInput {
  userName?: string;
  sessionTitle: string;
  modelId: CliModelId;
  thinkLevel: CliThinkLevel;
  webSearchEnabled: boolean;
  systemPresetId: CliSystemPresetId;
  activeInstructionName?: string;
  apiKey: string;
  serverKeyConfigured: boolean;
  notes: string;
  tasks: Task[];
  todos: TodoItem[];
  todayFocusMs: number;
  streakCount: number;
  timerSettings: TimerSettings;
  bounty?: number;
  bountyTier?: string;
  themeLabel?: string;
}

export interface FastfetchData {
  handle: string;
  host: string;
  divider: string;
  asciiLines: FastfetchAsciiLine[];
  rows: FastfetchSpecRow[];
  normalColors: FastfetchPaletteSwatch[];
  brightColors: FastfetchPaletteSwatch[];
}

export const PEAKUS_FASTFETCH_ASCII: FastfetchAsciiLine[] = [
  { text: '        /\\       ', tone: 'bright' },
  { text: '       /  \\      ', tone: 'bright' },
  { text: '      /\\   \\     ', tone: 'bright' },
  { text: '     /  \\   \\    ', tone: 'mid' },
  { text: '    /    \\   \\   ', tone: 'mid' },
  { text: '   /   ,, \\   \\  ', tone: 'mid' },
  { text: '  /   |  |  -\\ \\ ', tone: 'base' },
  { text: " /_-''    ''-_\\_\\", tone: 'base' },
];

export const FASTFETCH_NORMAL_SWATCHES: FastfetchPaletteSwatch[] = [
  { id: 'c0', color: '#1e2230', label: 'black' },
  { id: 'c1', color: '#e06c75', label: 'red' },
  { id: 'c2', color: '#4ade80', label: 'green' },
  { id: 'c3', color: '#e5c07b', label: 'yellow' },
  { id: 'c4', color: 'var(--cli-accent, #818cf8)', label: 'accent' },
  { id: 'c5', color: '#c678dd', label: 'magenta' },
  { id: 'c6', color: '#56b6c2', label: 'cyan' },
  { id: 'c7', color: '#cbd5e1', label: 'white' },
];

export const FASTFETCH_BRIGHT_SWATCHES: FastfetchPaletteSwatch[] = [
  { id: 'b0', color: '#475569', label: 'bright-black' },
  { id: 'b1', color: '#f87171', label: 'bright-red' },
  { id: 'b2', color: '#86efac', label: 'bright-green' },
  { id: 'b3', color: '#fbbf24', label: 'bright-yellow' },
  { id: 'b4', color: '#a5b4fc', label: 'bright-accent' },
  { id: 'b5', color: '#e879f9', label: 'bright-magenta' },
  { id: 'b6', color: '#67e8f9', label: 'bright-cyan' },
  { id: 'b7', color: '#f8fafc', label: 'bright-white' },
];

export function sanitizeCliHandle(rawName?: string): string {
  const cleaned = (rawName || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned) return 'focus';
  return cleaned.slice(0, 18);
}

export function buildFastfetchData(input: FastfetchInput): FastfetchData {
  const handle = sanitizeCliHandle(input.userName);
  const host = 'peakus';
  const titleLen = Math.max(12, Math.min(28, `${handle}@${host}`.length));
  const divider = '─'.repeat(titleLen);

  const modelMeta = getCliModelMeta(input.modelId);
  const presetMeta = CLI_SYSTEM_PRESETS.find(p => p.id === input.systemPresetId) || CLI_SYSTEM_PRESETS[0];

  const pendingTasks = input.tasks.filter(t => !t.done).length;
  const doneTasks = input.tasks.filter(t => t.done).length;
  const openTodos = input.todos.filter(td => !td.done).length;
  const todayMins = Math.max(0, Math.round(input.todayFocusMs / 60000));
  const noteLines = input.notes.trim() ? input.notes.trim().split('\n').length : 0;

  const trimmedKey = input.apiKey.trim();
  const keyValue = trimmedKey
    ? `BYOK (${maskGeminiKey(trimmedKey)})`
    : input.serverKeyConfigured
    ? 'server-managed'
    : 'not configured';
  const keyTone: FastfetchSpecRow['tone'] = trimmedKey
    ? 'ok'
    : input.serverKeyConfigured
    ? 'accent'
    : 'warn';

  const rows: FastfetchSpecRow[] = [
    { key: 'os', label: 'OS', value: 'PeakusOS · Focus Studio' },
    { key: 'shell', label: 'Shell', value: `peakus-cli (${input.sessionTitle})` },
    {
      key: 'model',
      label: 'Model',
      value: `${modelMeta.shortLabel} · think:${input.thinkLevel.toLowerCase()}`,
      tone: 'accent',
    },
    {
      key: 'search',
      label: 'Web',
      value: input.webSearchEnabled ? 'enabled (live lookup)' : 'off',
      tone: input.webSearchEnabled ? 'ok' : 'muted',
    },
    { key: 'key', label: 'Key', value: keyValue, tone: keyTone },
    {
      key: 'preset',
      label: 'Preset',
      value:
        input.systemPresetId === 'custom' && input.activeInstructionName?.trim()
          ? `Custom · ${input.activeInstructionName.trim()}`
          : presetMeta.label,
    },
    {
      key: 'tasks',
      label: 'Queue',
      value: `${pendingTasks} focus · ${doneTasks} done · ${openTodos} todo`,
    },
    {
      key: 'focus',
      label: 'Focus',
      value: `${todayMins}m today · ${input.streakCount}d streak`,
    },
    {
      key: 'timer',
      label: 'Timer',
      value: `${input.timerSettings.focus}m focus / ${input.timerSettings.short}m short / ${input.timerSettings.long}m long`,
    },
  ];

  if (typeof input.bounty === 'number' && input.bounty > 0) {
    rows.push({
      key: 'bounty',
      label: 'Bounty',
      value: `${formatPosterBounty(input.bounty)}${input.bountyTier ? ` (${input.bountyTier})` : ''}`,
    });
  }

  if (noteLines > 0) {
    rows.push({
      key: 'notes',
      label: 'Notes',
      value: `${noteLines} line${noteLines === 1 ? '' : 's'} ready via @notes`,
    });
  }

  if (input.themeLabel) {
    rows.push({
      key: 'theme',
      label: 'Theme',
      value: input.themeLabel,
    });
  }

  return {
    handle,
    host,
    divider,
    asciiLines: PEAKUS_FASTFETCH_ASCII,
    rows,
    normalColors: FASTFETCH_NORMAL_SWATCHES,
    brightColors: FASTFETCH_BRIGHT_SWATCHES,
  };
}

export function formatFastfetchPlainText(data: FastfetchData): string {
  const header = `${data.handle}@${data.host}`;
  const specLines = data.rows.map(r => `${r.label.padEnd(7)} ${r.value}`);
  return [header, data.divider, ...specLines].join('\n');
}
