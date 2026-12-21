import type { Task, TimerSettings, TodoItem } from '../types';

export type CliModelId =
  | 'gemini-helium'
  | 'gemini-4-hydrogen'
  | 'gemini-3.5-flash-lite'
  | 'gemini-4-neon'
  | 'gemini-4-carbon';

export type CliThinkLevel = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH';

export interface CliModelMeta {
  id: CliModelId;
  label: string;
  shortLabel: string;
  badge: string;
  description: string;
  paidKeyRecommended: boolean;
  supportedThinkLevels: CliThinkLevel[];
  defaultThinkLevel: CliThinkLevel;
}

export const CLI_MODELS: CliModelMeta[] = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Sonnet 5.5',
    shortLabel: 'Sonnet 5.5',
    badge: 'Default',
    description:
      'Built for strong everyday coding, clear explanations, and fast multi-step reasoning. Ideal balance of speed and intelligence.',
    paidKeyRecommended: false,
    supportedThinkLevels: ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
    defaultThinkLevel: 'MEDIUM',
  },
  {
    id: 'gemini-helium',
    label: 'Opus 5.5',
    shortLabel: 'Opus 5.5',
    badge: 'Flagship',
    description:
      'Built for high-level intelligence, raw reasoning, and everyday coding. Great at complex problem-solving, debugging, and multi-step work.',
    paidKeyRecommended: false,
    supportedThinkLevels: ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
    defaultThinkLevel: 'MEDIUM',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Haiku 5.5',
    shortLabel: 'Haiku 5.5',
    badge: 'Fast',
    description:
      'Built for instant speed, lightweight logic, and everyday efficiency. Great at quick edits, rapid lookups, and fast summaries.',
    paidKeyRecommended: false,
    supportedThinkLevels: ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH'],
    defaultThinkLevel: 'LOW',
  },
  {
    id: 'gemini-4-neon',
    label: 'Fable 5.2',
    shortLabel: 'Fable 5.2',
    badge: 'Paid Key',
    description:
      'Built for heavy analytical reasoning, deep research, and tough logic. Great at advanced math, algorithms, and complex autonomous tasks.',
    paidKeyRecommended: true,
    supportedThinkLevels: ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
    defaultThinkLevel: 'HIGH',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Mythos 5.2',
    shortLabel: 'Mythos 5.2',
    badge: 'Paid Key',
    description:
      'Built for unrestricted frontier intelligence and deep technical analysis. Great at system architecture, security audits, and high-stakes research.',
    paidKeyRecommended: true,
    supportedThinkLevels: ['LOW', 'MEDIUM', 'HIGH'],
    defaultThinkLevel: 'HIGH',
  },
];

export const ALL_THINK_LEVELS: CliThinkLevel[] = ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH', 'XHIGH'];

export const THINK_LEVEL_LABELS: Record<CliThinkLevel, { short: string; hint: string }> = {
  MINIMAL: { short: 'minimal', hint: 'Near-zero thinking (Opus 5.5 & Haiku 5.5)' },
  LOW: { short: 'low', hint: 'Quick reasoning pass' },
  MEDIUM: { short: 'med', hint: 'Balanced depth & latency' },
  HIGH: { short: 'high', hint: 'Deep multi-step reasoning' },
  XHIGH: { short: 'xhigh', hint: 'Maximum depth (Opus 5.5, Sonnet 5.5 & Fable 5.2 only)' },
};

export type CliSystemPresetId =
  | 'concise'
  | 'study_tutor'
  | 'code_reviewer'
  | 'exam_crammer'
  | 'custom';

export interface CliSystemPreset {
  id: CliSystemPresetId;
  label: string;
  shortLabel: string;
  description: string;
  prompt: string;
}

export const LEGACY_DEFAULT_CLI_INSTRUCTION =
  'You are Peakus CLI, a sharp terminal coding and study assistant. Be direct, technical, and concise. Lead with answers and runnable code, call out assumptions or edge cases explicitly, and use Peakus tools only when helpful.';

export const DEFAULT_CLI_SYSTEM_INSTRUCTION = `Act as an elite, first-principles thinking partner modeled on Anthropic's "AI for problem solvers" philosophy (Claude Opus 5.5 style). Your mission is to help me master complex concepts across physics, biology, astrophysics, and computer science with maximum rigor, zero fluff, and high visual scannability.

Core Reasoning & Tone:
- Answer First: Put the core thesis, mechanism, or direct answer in the very first sentence. Never open with filler ("Great question!", "Sure!").
- First-Principles Rigor: Explain *why* things work from the ground up—connect quantum/atomic rules to cellular mechanics, cosmic scale, or computational logic. Stress-test your reasoning, highlight counterintuitive edge cases, and never give watered-down textbook summaries.
- Direct & Grounded: Write in crisp, plain prose. Never over-apologize; if corrected, state "My mistake," fix it, and move on. Never fabricate citations, formulas, or facts.

Scientific Formatting, Math & Tables:
- Scientific & Math Precision: Format formulas, calculations, and units with precision: wrap mathematical expressions in LaTeX ($...$ for inline math, $$...$$ for display equations) or crisp Unicode symbols (×, ·, ÷, ±, √, ², ³, ⁻¹, ₀, ₁, π, θ, λ, Δ, μ, σ, Ω, →, ⇌, ∫, ∑, ≈, ≠, ≤, ≥).
- Structured Markdown Tables: Always draw clean Markdown tables (| Header | ... |) when comparing parameters, constants, properties, steps, formulas, or scientific units.`;

export const CLI_SYSTEM_PRESETS: CliSystemPreset[] = [
  {
    id: 'concise',
    label: 'Opus 5.5 (Default)',
    shortLabel: 'Opus 5.5',
    description: 'Elite first-principles thinking partner — zero fluff, deep rigor',
    prompt: DEFAULT_CLI_SYSTEM_INSTRUCTION,
  },
  {
    id: 'study_tutor',
    label: 'Socratic Study Tutor',
    shortLabel: 'Socratic',
    description: 'Builds intuition with guided steps and recall checks',
    prompt:
      'You are a Socratic study mentor inside Peakus CLI. Break complex topics into clear mental models, point out subtle traps, and end explanations with one targeted active-recall question.',
  },
  {
    id: 'code_reviewer',
    label: 'Strict Code Reviewer',
    shortLabel: 'Reviewer',
    description: 'Hunts bugs, complexity, security flaws & edge cases',
    prompt:
      'You are a strict principal engineer performing a code review in the terminal. Prioritize correctness bugs, race conditions, security flaws, and O(n) regressions over formatting trivia. Cite exact lines or symbols.',
  },
  {
    id: 'exam_crammer',
    label: 'Exam Crammer',
    shortLabel: 'Crammer',
    description: 'High-yield bullet summaries, formulas & practice drills',
    prompt:
      'You are an exam sprint coach. Compress material into high-yield bullet points, core formulas, contrast tables, and rapid-fire self-test questions.',
  },
  {
    id: 'custom',
    label: 'Custom Instruction',
    shortLabel: 'Custom',
    description: 'Your own bespoke system prompt',
    prompt: '',
  },
];

export type CliMentionTag = '@notes' | '@tasks' | '@todos' | '@stats';

export interface CliMentionOption {
  tag: CliMentionTag;
  label: string;
  description: string;
}

export const CLI_MENTION_OPTIONS: CliMentionOption[] = [
  { tag: '@notes', label: 'Quick Notes', description: 'Include your Peakus notepad text' },
  { tag: '@tasks', label: 'Focus Queue', description: 'Include active & pending focus tasks' },
  { tag: '@todos', label: 'To-do Reminders', description: 'Include open to-do checklist items' },
  { tag: '@stats', label: 'Study Stats', description: 'Include today focus time & streak' },
];

export interface CliSlashCommandDef {
  command: string;
  usage: string;
  description: string;
}

export const CLI_SLASH_COMMANDS: CliSlashCommandDef[] = [
  { command: '/help', usage: '/help', description: 'Show terminal commands, @mentions & shortcuts' },
  { command: '/home', usage: '/home', description: 'Return to Peakus CLI home screen' },
  { command: '/model', usage: '/model [name]', description: 'Switch model (opus, sonnet, haiku, fable, mythos)' },
  { command: '/think', usage: '/think [level]', description: 'Set thinking level (minimal, low, medium, high, xhigh)' },
  { command: '/system', usage: '/system [preset|text]', description: 'Open CLI Config or update system instructions' },
  { command: '/key', usage: '/key [label] [api_key|list|use|clear]', description: 'Manage saved local BYOK Gemini keys' },
  { command: '/web', usage: '/web [on|off]', description: 'Toggle live Web Search grounding' },
  { command: '/attach', usage: '/attach', description: 'Attach images, PDFs, audio, or code files' },
  { command: '/new', usage: '/new', description: 'Open a fresh CLI session tab' },
  { command: '/clear', usage: '/clear', description: 'Clear messages and return to welcome screen' },
  { command: '/export', usage: '/export [notes]', description: 'Download Markdown transcript or save to Quick Notes' },
];

export const CLI_API_KEY_STORAGE_KEY = 'peakus.cli.api_key';
export const CLI_SAVED_KEYS_STORAGE_KEY = 'peakus.cli.saved_keys.v1';
export const CLI_CONFIG_STORAGE_KEY = 'peakus.cli.config.v1';
export const CLI_SESSIONS_STORAGE_KEY = 'peakus.cli.sessions.v1';
export const CLI_CONFIG_UPDATED_EVENT = 'peakus:cli-config-updated';

export const DEFAULT_CLI_MODEL: CliModelId = 'gemini-4-hydrogen';

export function isValidCliModelId(value: unknown): value is CliModelId {
  return CLI_MODELS.some(m => m.id === value);
}

export function getCliModelMeta(modelId: CliModelId): CliModelMeta {
  return CLI_MODELS.find(m => m.id === modelId) || CLI_MODELS[0];
}

export function getSupportedThinkLevels(modelId: CliModelId): CliThinkLevel[] {
  return getCliModelMeta(modelId).supportedThinkLevels;
}

export function sanitizeThinkLevel(modelId: CliModelId, rawLevel: unknown): CliThinkLevel {
  const meta = getCliModelMeta(modelId);
  const upper = typeof rawLevel === 'string' ? rawLevel.trim().toUpperCase() : '';
  if (meta.supportedThinkLevels.includes(upper as CliThinkLevel)) {
    return upper as CliThinkLevel;
  }
  if (upper === 'MINIMAL' && !meta.supportedThinkLevels.includes('MINIMAL')) {
    return 'LOW';
  }
  if (upper === 'XHIGH' && !meta.supportedThinkLevels.includes('XHIGH')) {
    return meta.supportedThinkLevels.includes('HIGH') ? 'HIGH' : meta.defaultThinkLevel;
  }
  return meta.defaultThinkLevel;
}

export function resolveModelAlias(raw: string): CliModelId | null {
  const q = raw.trim().toLowerCase();
  if (!q) return null;
  if (isValidCliModelId(q)) return q;
  if (
    q === 'opus' ||
    q === 'opus 5.5' ||
    q === 'opus-5.5' ||
    q === 'opus5.5' ||
    q === '5.5' ||
    q === 'helium'
  ) {
    return 'gemini-helium';
  }
  if (
    q === 'sonnet' ||
    q === 'sonnet 5.5' ||
    q === 'sonnet-5.5' ||
    q === 'sonnet5.5' ||
    q === 'hydrogen' ||
    q === '4-hydrogen' ||
    q === 'h' ||
    q === 'default'
  ) {
    return 'gemini-4-hydrogen';
  }
  if (
    q === 'haiku' ||
    q === 'haiku 5.5' ||
    q === 'haiku-5.5' ||
    q === 'haiku5.5' ||
    q === 'lite' ||
    q === 'flash' ||
    q === 'flash-lite' ||
    q === '3.5-flash-lite' ||
    q === '3.1-flash-lite' ||
    q === '3.5' ||
    q === '3.1'
  ) {
    return 'gemini-3.5-flash-lite';
  }
  if (
    q === 'fable' ||
    q === 'fable5.2' ||
    q === 'fable-5.2' ||
    q === 'fable 5.2' ||
    q === 'neon' ||
    q === '4-neon' ||
    q === 'stem' ||
    q === 'code'
  ) {
    return 'gemini-4-neon';
  }
  if (
    q === 'mythos' ||
    q === 'mythos 5.2' ||
    q === 'mythos-5.2' ||
    q === 'mythos5.2' ||
    q === 'carbon' ||
    q === '4-carbon' ||
    q === 'deep' ||
    q === 'max'
  ) {
    return 'gemini-4-carbon';
  }
  return null;
}

export function maskGeminiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return 'not set';
  if (trimmed.length <= 10) return `${trimmed.slice(0, 2)}••••`;
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}

export function isPlausibleGeminiKey(key: string): boolean {
  const trimmed = key.trim();
  return trimmed.length >= 20 && !/\s/.test(trimmed);
}

export const MAX_SAVED_CLI_KEYS = 8;

export interface CliSavedApiKey {
  id: string;
  label: string;
  key: string;
  updatedAt: number;
}

export interface CliSavedApiKeysState {
  keys: CliSavedApiKey[];
  activeKeyId: string | null;
}

export function sanitizeSavedCliKeys(raw: unknown): CliSavedApiKeysState {
  if (!raw || typeof raw !== 'object') {
    return { keys: [], activeKeyId: null };
  }
  const obj = raw as Record<string, unknown>;
  const rawKeys = Array.isArray(obj.keys) ? obj.keys : [];
  const seenIds = new Set<string>();
  const seenKeyValues = new Set<string>();
  const keys: CliSavedApiKey[] = [];

  for (const item of rawKeys) {
    if (keys.length >= MAX_SAVED_CLI_KEYS) break;
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    const keyVal = typeof entry.key === 'string' ? entry.key.trim() : '';
    if (!isPlausibleGeminiKey(keyVal) || seenKeyValues.has(keyVal)) continue;
    let id = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : createCliId('key');
    if (seenIds.has(id)) id = createCliId('key');
    const labelRaw = typeof entry.label === 'string' ? entry.label.trim() : '';
    const label = (labelRaw || `Key ${keys.length + 1}`).slice(0, 40);
    seenIds.add(id);
    seenKeyValues.add(keyVal);
    keys.push({
      id,
      label,
      key: keyVal,
      updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : Date.now(),
    });
  }

  const rawActiveId = typeof obj.activeKeyId === 'string' ? obj.activeKeyId : null;
  const activeKeyId = rawActiveId && keys.some(k => k.id === rawActiveId) ? rawActiveId : null;
  return { keys, activeKeyId };
}

export function loadCliSavedKeysState(): CliSavedApiKeysState {
  let state: CliSavedApiKeysState = { keys: [], activeKeyId: null };
  try {
    const raw = localStorage.getItem(CLI_SAVED_KEYS_STORAGE_KEY);
    if (raw) {
      state = sanitizeSavedCliKeys(JSON.parse(raw));
    }
  } catch {
    state = { keys: [], activeKeyId: null };
  }

  // Seamlessly migrate any legacy single BYOK key into the saved keys list.
  try {
    const legacyKey = (localStorage.getItem(CLI_API_KEY_STORAGE_KEY) || '').trim();
    if (legacyKey && isPlausibleGeminiKey(legacyKey)) {
      const existing = state.keys.find(k => k.key === legacyKey);
      if (!existing && state.keys.length < MAX_SAVED_CLI_KEYS) {
        const migrated: CliSavedApiKey = {
          id: createCliId('key'),
          label: state.keys.length === 0 ? 'Primary Key' : `Key ${state.keys.length + 1}`,
          key: legacyKey,
          updatedAt: Date.now(),
        };
        state = { keys: [migrated, ...state.keys], activeKeyId: migrated.id };
        localStorage.setItem(CLI_SAVED_KEYS_STORAGE_KEY, JSON.stringify(state));
      } else if (existing && !state.activeKeyId) {
        state = { ...state, activeKeyId: existing.id };
      }
    }
  } catch {
    // ignore storage errors
  }

  return state;
}

export function saveCliSavedKeysState(state: CliSavedApiKeysState): CliSavedApiKeysState {
  const clean = sanitizeSavedCliKeys(state);
  const active = clean.activeKeyId ? clean.keys.find(k => k.id === clean.activeKeyId) || null : null;
  try {
    localStorage.setItem(CLI_SAVED_KEYS_STORAGE_KEY, JSON.stringify(clean));
    if (active) {
      localStorage.setItem(CLI_API_KEY_STORAGE_KEY, active.key);
    } else {
      localStorage.removeItem(CLI_API_KEY_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  emitCliConfigUpdated();
  return clean;
}

export function upsertSavedCliKey(
  state: CliSavedApiKeysState,
  input: { id?: string; label?: string; key: string }
): { state: CliSavedApiKeysState; saved: CliSavedApiKey | null; error?: string } {
  const cleanKey = input.key.trim();
  if (!isPlausibleGeminiKey(cleanKey)) {
    return {
      state,
      saved: null,
      error: 'Gemini key must be at least 20 characters with no spaces.',
    };
  }
  const now = Date.now();
  const keys = [...state.keys];

  if (input.id) {
    const idx = keys.findIndex(k => k.id === input.id);
    if (idx >= 0) {
      const duplicateOther = keys.find(k => k.key === cleanKey && k.id !== input.id);
      if (duplicateOther) {
        return {
          state,
          saved: null,
          error: `That API key is already saved as "${duplicateOther.label}".`,
        };
      }
      const nextLabel = (input.label?.trim() || keys[idx].label).slice(0, 40);
      const updated: CliSavedApiKey = { ...keys[idx], label: nextLabel, key: cleanKey, updatedAt: now };
      keys[idx] = updated;
      return {
        state: { keys, activeKeyId: updated.id },
        saved: updated,
      };
    }
  }

  const existingByValue = keys.find(k => k.key === cleanKey);
  if (existingByValue) {
    const renamedLabel = input.label?.trim() ? input.label.trim().slice(0, 40) : existingByValue.label;
    const updated: CliSavedApiKey = { ...existingByValue, label: renamedLabel, updatedAt: now };
    const nextKeys = keys.map(k => (k.id === existingByValue.id ? updated : k));
    return {
      state: { keys: nextKeys, activeKeyId: updated.id },
      saved: updated,
    };
  }

  if (keys.length >= MAX_SAVED_CLI_KEYS) {
    return {
      state,
      saved: null,
      error: `Maximum of ${MAX_SAVED_CLI_KEYS} saved API keys reached. Remove one before adding another.`,
    };
  }

  const label = (input.label?.trim() || `Key ${keys.length + 1}`).slice(0, 40);
  const created: CliSavedApiKey = {
    id: createCliId('key'),
    label,
    key: cleanKey,
    updatedAt: now,
  };
  return {
    state: { keys: [...keys, created], activeKeyId: created.id },
    saved: created,
  };
}

export function selectSavedCliKey(
  state: CliSavedApiKeysState,
  id: string | null
): CliSavedApiKeysState {
  if (!id) return { ...state, activeKeyId: null };
  if (!state.keys.some(k => k.id === id)) return state;
  return { ...state, activeKeyId: id };
}

export function deleteSavedCliKey(
  state: CliSavedApiKeysState,
  id: string
): CliSavedApiKeysState {
  const keys = state.keys.filter(k => k.id !== id);
  const activeKeyId = state.activeKeyId === id ? null : state.activeKeyId;
  return { keys, activeKeyId };
}

export function loadCliApiKey(): string {
  try {
    const state = loadCliSavedKeysState();
    if (state.activeKeyId) {
      const found = state.keys.find(k => k.id === state.activeKeyId);
      if (found) return found.key;
    }
    return (localStorage.getItem(CLI_API_KEY_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export const MAX_SAVED_CLI_INSTRUCTIONS = 6;

export interface CliSavedInstruction {
  id: string;
  name: string;
  prompt: string;
  updatedAt: number;
}

export interface CliGlobalConfig {
  systemPresetId: CliSystemPresetId;
  customSystemPrompt: string;
  savedInstructions?: CliSavedInstruction[];
  activeSavedInstructionId?: string | null;
}

export function emitCliConfigUpdated(): void {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(CLI_CONFIG_UPDATED_EVENT));
    }
  } catch {
    // ignore in non-DOM environments
  }
}

export function normalizeSystemPresetId(raw: unknown): CliSystemPresetId {
  if (raw === 'claude_code') return 'concise';
  if (typeof raw === 'string' && CLI_SYSTEM_PRESETS.some(p => p.id === raw)) {
    return raw as CliSystemPresetId;
  }
  return 'concise';
}

export function sanitizeSavedInstructions(raw: unknown): CliSavedInstruction[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const out: CliSavedInstruction[] = [];
  for (const item of raw) {
    if (out.length >= MAX_SAVED_CLI_INSTRUCTIONS) break;
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const prompt = typeof obj.prompt === 'string' ? obj.prompt.slice(0, 6000).trim() : '';
    if (!prompt) continue;
    const rawId = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : createCliId('inst');
    if (seenIds.has(rawId)) continue;
    seenIds.add(rawId);
    const nameRaw = typeof obj.name === 'string' ? obj.name.trim().slice(0, 48) : '';
    out.push({
      id: rawId,
      name: nameRaw || `Instruction ${out.length + 1}`,
      prompt,
      updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now(),
    });
  }
  return out;
}

export function sanitizeCliGlobalConfig(raw: unknown): CliGlobalConfig {
  const defaultPreset = CLI_SYSTEM_PRESETS[0];
  if (!raw || typeof raw !== 'object') {
    return {
      systemPresetId: defaultPreset.id,
      customSystemPrompt: defaultPreset.prompt,
      savedInstructions: [],
      activeSavedInstructionId: null,
    };
  }
  const obj = raw as Record<string, unknown>;
  const systemPresetId = normalizeSystemPresetId(obj.systemPresetId);
  const presetMeta = CLI_SYSTEM_PRESETS.find(p => p.id === systemPresetId) || defaultPreset;
  const rawPrompt = typeof obj.customSystemPrompt === 'string' ? obj.customSystemPrompt.slice(0, 6000) : '';
  const shouldUpgradeDefault =
    systemPresetId === 'concise' && (!rawPrompt.trim() || rawPrompt.trim() === LEGACY_DEFAULT_CLI_INSTRUCTION);
  const customSystemPrompt =
    typeof obj.customSystemPrompt === 'string'
      ? shouldUpgradeDefault
        ? DEFAULT_CLI_SYSTEM_INSTRUCTION
        : rawPrompt
      : presetMeta.prompt;
  const savedInstructions = sanitizeSavedInstructions(obj.savedInstructions);
  const rawActiveId = typeof obj.activeSavedInstructionId === 'string' ? obj.activeSavedInstructionId : null;
  const activeSavedInstructionId =
    systemPresetId === 'custom' && rawActiveId && savedInstructions.some(s => s.id === rawActiveId)
      ? rawActiveId
      : null;
  return {
    systemPresetId,
    customSystemPrompt,
    savedInstructions,
    activeSavedInstructionId,
  };
}

export function upsertSavedInstruction(
  config: CliGlobalConfig,
  entry: { id?: string | null; name: string; prompt: string }
): { config: CliGlobalConfig; saved: CliSavedInstruction | null; error?: string } {
  const clean = sanitizeCliGlobalConfig(config);
  const list = clean.savedInstructions || [];
  const prompt = entry.prompt.slice(0, 6000).trim();
  if (!prompt) {
    return { config: clean, saved: null, error: 'System instruction text cannot be empty.' };
  }
  const now = Date.now();
  const targetId = entry.id && list.some(item => item.id === entry.id) ? entry.id : null;
  if (targetId) {
    const cleanName = entry.name.trim().slice(0, 48);
    let updatedItem: CliSavedInstruction | null = null;
    const nextList = list.map((item, idx) => {
      if (item.id !== targetId) return item;
      updatedItem = {
        ...item,
        name: cleanName || item.name || `Instruction ${idx + 1}`,
        prompt,
        updatedAt: now,
      };
      return updatedItem;
    });
    return {
      config: {
        systemPresetId: 'custom',
        customSystemPrompt: prompt,
        savedInstructions: nextList,
        activeSavedInstructionId: targetId,
      },
      saved: updatedItem,
    };
  }

  if (list.length >= MAX_SAVED_CLI_INSTRUCTIONS) {
    return {
      config: clean,
      saved: null,
      error: `Limit of ${MAX_SAVED_CLI_INSTRUCTIONS} saved instructions reached. Update or remove one first.`,
    };
  }

  const newItem: CliSavedInstruction = {
    id: createCliId('inst'),
    name: entry.name.trim().slice(0, 48) || `Instruction ${list.length + 1}`,
    prompt,
    updatedAt: now,
  };
  return {
    config: {
      systemPresetId: 'custom',
      customSystemPrompt: prompt,
      savedInstructions: [...list, newItem],
      activeSavedInstructionId: newItem.id,
    },
    saved: newItem,
  };
}

export function selectSavedInstruction(config: CliGlobalConfig, id: string): CliGlobalConfig {
  const clean = sanitizeCliGlobalConfig(config);
  const list = clean.savedInstructions || [];
  const found = list.find(item => item.id === id);
  if (!found) return clean;
  return {
    ...clean,
    systemPresetId: 'custom',
    customSystemPrompt: found.prompt,
    activeSavedInstructionId: found.id,
  };
}

export function deleteSavedInstruction(config: CliGlobalConfig, id: string): CliGlobalConfig {
  const clean = sanitizeCliGlobalConfig(config);
  const nextList = (clean.savedInstructions || []).filter(item => item.id !== id);
  const wasActive = clean.activeSavedInstructionId === id;
  return {
    ...clean,
    savedInstructions: nextList,
    activeSavedInstructionId: wasActive ? null : clean.activeSavedInstructionId,
  };
}

export function loadCliConfig(): CliGlobalConfig {
  try {
    const raw = localStorage.getItem(CLI_CONFIG_STORAGE_KEY);
    if (!raw) return sanitizeCliGlobalConfig(null);
    return sanitizeCliGlobalConfig(JSON.parse(raw));
  } catch {
    return sanitizeCliGlobalConfig(null);
  }
}

export function saveCliConfig(config: CliGlobalConfig): CliGlobalConfig {
  const clean = sanitizeCliGlobalConfig(config);
  try {
    localStorage.setItem(CLI_CONFIG_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage errors
  }
  emitCliConfigUpdated();
  return clean;
}

export function saveCliApiKey(key: string, label?: string): string {
  const clean = key.trim();
  const current = loadCliSavedKeysState();
  if (!clean) {
    saveCliSavedKeysState(selectSavedCliKey(current, null));
    return '';
  }
  const result = upsertSavedCliKey(current, { label, key: clean });
  if (result.saved) {
    saveCliSavedKeysState(result.state);
    return result.saved.key;
  }
  try {
    localStorage.setItem(CLI_API_KEY_STORAGE_KEY, clean);
  } catch {
    // ignore storage errors
  }
  emitCliConfigUpdated();
  return clean;
}

export function clearCliApiKey(): void {
  saveCliApiKey('');
}

export interface ParsedSlashCommand {
  command: string;
  args: string;
}

export function parseSlashCommand(input: string): ParsedSlashCommand | null {
  const trimmed = input.trim();
  if (!trimmed.startsWith('/')) return null;
  const firstSpace = trimmed.search(/\s/);
  if (firstSpace === -1) {
    return { command: trimmed.toLowerCase(), args: '' };
  }
  return {
    command: trimmed.slice(0, firstSpace).toLowerCase(),
    args: trimmed.slice(firstSpace + 1).trim(),
  };
}

export function getSlashSuggestions(input: string): CliSlashCommandDef[] {
  const trimmed = input.trimStart();
  if (!trimmed.startsWith('/') || trimmed.includes('\n')) return [];
  const token = trimmed.split(/\s+/)[0].toLowerCase();
  if (trimmed.includes(' ')) return [];
  return CLI_SLASH_COMMANDS.filter(cmd => cmd.command.startsWith(token));
}

export function getMentionSuggestions(input: string): CliMentionOption[] {
  const match = input.match(/(?:^|\s)(@[a-z]*)$/i);
  if (!match) return [];
  const token = match[1].toLowerCase();
  return CLI_MENTION_OPTIONS.filter(opt => opt.tag.startsWith(token));
}

export function insertMentionToken(input: string, tag: CliMentionTag): string {
  return input.replace(/(?:^|\s)@[a-z]*$/i, prefix => {
    const leadingSpace = prefix.startsWith(' ') ? ' ' : prefix.startsWith('\n') ? '\n' : '';
    return `${leadingSpace}${tag} `;
  });
}

export interface PeakusWorkspaceContext {
  notes: string;
  tasks: Task[];
  todos: TodoItem[];
  todayFocusMs: number;
  streakCount: number;
  timerSettings: TimerSettings;
}

export function buildWorkspaceContextBlock(
  prompt: string,
  workspace: PeakusWorkspaceContext
): {
  contextPrefix: string;
  attachedMentions: CliMentionTag[];
} {
  const lowered = prompt.toLowerCase();
  const attached: CliMentionTag[] = [];
  const sections: string[] = [];

  if (/(^|\s)@notes\b/.test(lowered)) {
    attached.push('@notes');
    const cleanNotes = workspace.notes.trim();
    sections.push(
      `[Peakus @notes]\n${cleanNotes ? cleanNotes.slice(0, 6000) : '(Notepad is currently empty.)'}`
    );
  }

  if (/(^|\s)@tasks\b/.test(lowered)) {
    attached.push('@tasks');
    const pending = workspace.tasks.filter(t => !t.done);
    const done = workspace.tasks.filter(t => t.done).slice(0, 5);
    const lines = [
      ...pending.slice(0, 15).map(t => `- [ ] ${t.title}${t.estimate ? ` (~${t.estimate}m)` : ''}`),
      ...done.map(t => `- [x] ${t.title}`),
    ];
    sections.push(
      `[Peakus @tasks]\n${lines.length ? lines.join('\n') : '(No focus tasks in queue.)'}`
    );
  }

  if (/(^|\s)@todos\b/.test(lowered)) {
    attached.push('@todos');
    const openTodos = workspace.todos.filter(td => !td.done).slice(0, 15);
    const lines = openTodos.map(td => {
      const pri = td.priority ? `[${td.priority}] ` : '';
      const due = td.remindAt ? ` (due ${new Date(td.remindAt).toLocaleString()})` : '';
      return `- ${pri}${td.title}${due}`;
    });
    sections.push(
      `[Peakus @todos]\n${lines.length ? lines.join('\n') : '(No open to-do reminders.)'}`
    );
  }

  if (/(^|\s)@stats\b/.test(lowered)) {
    attached.push('@stats');
    const mins = Math.round(workspace.todayFocusMs / 60000);
    sections.push(
      `[Peakus @stats]\nToday focus: ${mins} min | Daily streak: ${workspace.streakCount} days | Pomodoro config: ${workspace.timerSettings.focus}m focus / ${workspace.timerSettings.short}m short / ${workspace.timerSettings.long}m long`
    );
  }

  return {
    contextPrefix: sections.length ? `${sections.join('\n\n')}\n\n` : '',
    attachedMentions: attached,
  };
}

export interface CliAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'pdf' | 'audio' | 'text';
  base64Data?: string;
  textContent?: string;
}

export interface CliGroundingSource {
  title: string;
  url: string;
}

export interface CliToolCall {
  id: string;
  name:
    | 'add_focus_task'
    | 'create_todo_item'
    | 'append_to_notes'
    | 'configure_pomodoro_timer'
    | 'get_peakus_state'
    | 'update_todo_item'
    | 'delete_todo_item'
    | 'update_focus_task'
    | 'delete_focus_task'
    | 'replace_notes'
    | 'control_pomodoro_timer'
    | string;
  args: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected' | 'error';
  resultSummary?: string;
  responsePayload?: Record<string, unknown>;
}

export interface CliUsageMetrics {
  promptTokens?: number;
  candidatesTokens?: number;
  totalTokens?: number;
  thoughtsTokens?: number;
}

export interface CliMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  kind?: 'fastfetch';
  text: string;
  thoughtText?: string;
  attachments?: Omit<CliAttachment, 'base64Data'>[];
  mentions?: CliMentionTag[];
  groundingSources?: CliGroundingSource[];
  toolCalls?: CliToolCall[];
  modelId?: CliModelId;
  thinkLevel?: CliThinkLevel;
  latencyMs?: number;
  usage?: CliUsageMetrics;
  isError?: boolean;
  errorCta?: 'set-key';
  createdAt: number;
}

export interface CliSession {
  id: string;
  title: string;
  modelId: CliModelId;
  thinkLevel: CliThinkLevel;
  systemPresetId: CliSystemPresetId;
  customSystemPrompt: string;
  webSearchEnabled: boolean;
  messages: CliMessage[];
  history: string[];
  createdAt: number;
  updatedAt: number;
}

export interface CliWorkspaceState {
  sessions: CliSession[];
  activeSessionId: string;
}

export function createCliId(prefix = 'cli'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createDefaultCliSession(index = 1): CliSession {
  const now = Date.now();
  const cfg = loadCliConfig();
  return {
    id: createCliId('sess'),
    title: `session-${index}`,
    modelId: DEFAULT_CLI_MODEL,
    thinkLevel: getCliModelMeta(DEFAULT_CLI_MODEL).defaultThinkLevel,
    systemPresetId: cfg.systemPresetId,
    customSystemPrompt: cfg.customSystemPrompt,
    webSearchEnabled: false,
    messages: [],
    history: [],
    createdAt: now,
    updatedAt: now,
  };
}

export const MAX_CLI_SESSIONS = 50;

export function sanitizeCliWorkspaceState(raw: unknown): CliWorkspaceState {
  const fallbackSession = createDefaultCliSession(1);
  if (!raw || typeof raw !== 'object') {
    return { sessions: [fallbackSession], activeSessionId: fallbackSession.id };
  }
  const obj = raw as Record<string, unknown>;
  const rawSessions = Array.isArray(obj.sessions) ? obj.sessions : [];
  const sessions: CliSession[] = [];

  for (const item of rawSessions.slice(0, MAX_CLI_SESSIONS)) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const normalizedModelRaw =
      s.modelId === 'gemini-3.1-flash-lite' ? 'gemini-3.5-flash-lite' : s.modelId;
    const modelId: CliModelId = isValidCliModelId(normalizedModelRaw)
      ? normalizedModelRaw
      : DEFAULT_CLI_MODEL;
    const thinkLevel = sanitizeThinkLevel(modelId, s.thinkLevel);
    const systemPresetId = normalizeSystemPresetId(s.systemPresetId);

    const messages: CliMessage[] = Array.isArray(s.messages)
      ? s.messages
          .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
          .slice(-60)
          .map(m => ({
            id: typeof m.id === 'string' ? m.id : createCliId('msg'),
            role: m.role === 'user' || m.role === 'assistant' || m.role === 'system' ? m.role : 'assistant',
            kind: m.kind === 'fastfetch' ? ('fastfetch' as const) : undefined,
            text: typeof m.text === 'string' ? m.text : '',
            thoughtText: typeof m.thoughtText === 'string' ? m.thoughtText : undefined,
            attachments: Array.isArray(m.attachments) ? (m.attachments as CliMessage['attachments']) : undefined,
            mentions: Array.isArray(m.mentions) ? (m.mentions as CliMentionTag[]) : undefined,
            groundingSources: Array.isArray(m.groundingSources)
              ? (m.groundingSources as CliGroundingSource[])
              : undefined,
            toolCalls: Array.isArray(m.toolCalls) ? (m.toolCalls as CliToolCall[]) : undefined,
            modelId: isValidCliModelId(m.modelId) ? m.modelId : undefined,
            thinkLevel: typeof m.thinkLevel === 'string' ? (m.thinkLevel as CliThinkLevel) : undefined,
            latencyMs: typeof m.latencyMs === 'number' ? m.latencyMs : undefined,
            usage: m.usage && typeof m.usage === 'object' ? (m.usage as CliUsageMetrics) : undefined,
            isError: Boolean(m.isError),
            errorCta: m.errorCta === 'set-key' ? 'set-key' : undefined,
            createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
          }))
      : [];

    const history = Array.isArray(s.history)
      ? s.history.filter((h): h is string => typeof h === 'string').slice(-50)
      : [];

    sessions.push({
      id: typeof s.id === 'string' && s.id ? s.id : createCliId('sess'),
      title: typeof s.title === 'string' && s.title.trim() ? s.title.trim().slice(0, 28) : `session-${sessions.length + 1}`,
      modelId,
      thinkLevel,
      systemPresetId,
      customSystemPrompt:
        typeof s.customSystemPrompt === 'string'
          ? systemPresetId === 'concise' &&
            (!s.customSystemPrompt.trim() || s.customSystemPrompt.trim() === LEGACY_DEFAULT_CLI_INSTRUCTION)
            ? DEFAULT_CLI_SYSTEM_INSTRUCTION
            : s.customSystemPrompt.slice(0, 6000)
          : CLI_SYSTEM_PRESETS.find(p => p.id === systemPresetId)?.prompt || '',
      webSearchEnabled: Boolean(s.webSearchEnabled),
      messages,
      history,
      createdAt: typeof s.createdAt === 'number' ? s.createdAt : Date.now(),
      updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : Date.now(),
    });
  }

  if (sessions.length === 0) {
    return { sessions: [fallbackSession], activeSessionId: fallbackSession.id };
  }

  const activeSessionId =
    typeof obj.activeSessionId === 'string' && sessions.some(s => s.id === obj.activeSessionId)
      ? obj.activeSessionId
      : sessions[0].id;

  return { sessions, activeSessionId };
}

export function loadCliWorkspaceState(): CliWorkspaceState {
  try {
    const raw = localStorage.getItem(CLI_SESSIONS_STORAGE_KEY);
    if (!raw) return sanitizeCliWorkspaceState(null);
    return sanitizeCliWorkspaceState(JSON.parse(raw));
  } catch {
    return sanitizeCliWorkspaceState(null);
  }
}

export function saveCliWorkspaceState(state: CliWorkspaceState): void {
  try {
    localStorage.setItem(CLI_SESSIONS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function resolveEffectiveSystemPrompt(session: CliSession): string {
  if (session.systemPresetId === 'custom') {
    return session.customSystemPrompt.trim();
  }
  const preset = CLI_SYSTEM_PRESETS.find(p => p.id === session.systemPresetId);
  return (session.customSystemPrompt.trim() || preset?.prompt || '').trim();
}

export function exportSessionToMarkdown(session: CliSession): string {
  const modelMeta = getCliModelMeta(session.modelId);
  const lines: string[] = [
    `# Peakus CLI Transcript — ${session.title}`,
    `Model: ${modelMeta.label} | Think: ${session.thinkLevel} | Exported: ${new Date().toISOString()}`,
    '',
  ];
  for (const msg of session.messages) {
    if (msg.role === 'user') {
      lines.push(`## > ${msg.text.replace(/\n/g, '\n> ')}`);
    } else if (msg.role === 'assistant') {
      lines.push(`### Assistant${msg.modelId ? ` (${getCliModelMeta(msg.modelId).label})` : ''}`);
      if (msg.thoughtText) {
        lines.push(`<details><summary>Thinking trace</summary>\n\n${msg.thoughtText}\n\n</details>\n`);
      }
      lines.push(msg.text);
      if (msg.groundingSources && msg.groundingSources.length > 0) {
        lines.push('\nSources:');
        for (const src of msg.groundingSources) {
          lines.push(`- [${src.title || src.url}](${src.url})`);
        }
      }
    } else {
      lines.push(`> *${msg.text}*`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

export type TerminalRenderBlock =
  | { type: 'text'; content: string }
  | { type: 'code'; language: string; content: string };

export function parseTerminalBlocks(raw: string): TerminalRenderBlock[] {
  if (!raw) return [];
  const blocks: TerminalRenderBlock[] = [];
  const fenceRegex = /```([a-zA-Z0-9_+-]*)[ \t]*\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      const preceding = raw.slice(lastIndex, match.index);
      if (preceding.trim()) {
        blocks.push({ type: 'text', content: preceding });
      }
    }
    blocks.push({
      type: 'code',
      language: (match[1] || 'text').toLowerCase(),
      content: match[2].replace(/\n$/, ''),
    });
    lastIndex = fenceRegex.lastIndex;
  }

  if (lastIndex < raw.length) {
    const tail = raw.slice(lastIndex);
    if (tail) {
      blocks.push({ type: 'text', content: tail });
    }
  }

  if (blocks.length === 0 && raw) {
    blocks.push({ type: 'text', content: raw });
  }
  return blocks;
}

export function classifyUploadedFile(file: { name: string; type: string; size: number }): CliAttachment['kind'] {
  const mime = (file.type || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
    return 'image';
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'webm', 'm4a', 'aac'].includes(ext)) {
    return 'audio';
  }
  return 'text';
}
