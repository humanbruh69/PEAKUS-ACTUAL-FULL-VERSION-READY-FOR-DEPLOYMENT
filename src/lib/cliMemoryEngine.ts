export type CliMemoryCategory = 'preference' | 'fact' | 'study' | 'project';

export const CLI_MEMORY_CATEGORIES: CliMemoryCategory[] = [
  'study',
  'preference',
  'fact',
  'project',
];

export const MAX_CLI_MEMORY_CONTENT_LENGTH = 1500;
export const MAX_PROMPT_MEMORIES = 20;

export interface CliMemoryItem {
  id: string;
  content: string;
  category: CliMemoryCategory;
  createdAtMs: number;
  updatedAtMs: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface CliMemoryEvent {
  action: 'saved' | 'updated' | 'deleted';
  id: string;
  category: CliMemoryCategory;
  content: string;
}

export function normalizeMemoryCategory(raw: unknown): CliMemoryCategory {
  if (typeof raw !== 'string') return 'fact';
  const cleaned = raw.trim().toLowerCase();
  if (
    cleaned === 'preference' ||
    cleaned === 'preferences' ||
    cleaned === 'pref'
  ) {
    return 'preference';
  }
  if (cleaned === 'study' || cleaned === 'learning' || cleaned === 'course' || cleaned === 'exam') {
    return 'study';
  }
  if (cleaned === 'project' || cleaned === 'work' || cleaned === 'coding') {
    return 'project';
  }
  if (cleaned === 'fact' || cleaned === 'personal' || cleaned === 'bio' || cleaned === 'goal') {
    return 'fact';
  }
  return 'fact';
}

export function isValidMemoryCategoryStrict(raw: unknown): raw is CliMemoryCategory {
  return (
    raw === 'preference' ||
    raw === 'fact' ||
    raw === 'study' ||
    raw === 'project'
  );
}

export function sanitizeMemoryContent(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, MAX_CLI_MEMORY_CONTENT_LENGTH);
}

export function normalizeTimestampValue(
  val: unknown,
  fallbackMs = Date.now()
): { ms: number; iso: string } {
  let ms = fallbackMs;

  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    ms = val;
  } else if (typeof val === 'string' && val.trim()) {
    const parsed = Date.parse(val.trim());
    if (Number.isFinite(parsed)) {
      ms = parsed;
    }
  } else if (val && typeof val === 'object') {
    const obj = val as {
      toMillis?: () => number;
      seconds?: number;
      nanoseconds?: number;
    };
    if (typeof obj.toMillis === 'function') {
      const m = obj.toMillis();
      if (Number.isFinite(m)) ms = m;
    } else if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      ms = Math.round(obj.seconds * 1000 + (Number(obj.nanoseconds || 0) / 1e6));
    }
  }

  return {
    ms,
    iso: new Date(ms).toISOString(),
  };
}

export function normalizeFirestoreMemoryDoc(
  id: string,
  data: Record<string, unknown> | undefined | null,
  fallbackMs = Date.now()
): CliMemoryItem | null {
  if (!id || !data || typeof data !== 'object') return null;
  const content = sanitizeMemoryContent(data.content);
  if (!content) return null;

  const category = normalizeMemoryCategory(data.category);
  const created = normalizeTimestampValue(data.createdAt, fallbackMs);
  const updated = normalizeTimestampValue(data.updatedAt, created.ms);

  return {
    id,
    content,
    category,
    createdAtMs: created.ms,
    updatedAtMs: updated.ms,
    createdAtIso: created.iso,
    updatedAtIso: updated.iso,
  };
}

export function sortMemoriesByUpdatedDesc(memories: CliMemoryItem[]): CliMemoryItem[] {
  return [...memories].sort((a, b) => {
    if (b.updatedAtMs !== a.updatedAtMs) {
      return b.updatedAtMs - a.updatedAtMs;
    }
    if (b.createdAtMs !== a.createdAtMs) {
      return b.createdAtMs - a.createdAtMs;
    }
    return a.id.localeCompare(b.id);
  });
}

export function searchCliMemories(
  memories: CliMemoryItem[],
  query?: string
): CliMemoryItem[] {
  const sorted = sortMemoriesByUpdatedDesc(memories);
  const cleanQuery = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (!cleanQuery) return sorted;

  const tokens = cleanQuery.split(/\s+/).filter(Boolean);
  return sorted.filter(item => {
    const haystack = `${item.category} ${item.content}`.toLowerCase();
    return haystack.includes(cleanQuery) || tokens.every(tok => haystack.includes(tok));
  });
}

export function formatMemoryPromptLine(memory: CliMemoryItem): string {
  const compactContent = memory.content.replace(/\s*\n+\s*/g, ' ').trim();
  return `[${memory.id}] (${memory.category}): ${compactContent}`;
}

export function buildMemorySystemInstructionBlock(
  memories: CliMemoryItem[],
  maxCount = MAX_PROMPT_MEMORIES
): string {
  const sorted = sortMemoriesByUpdatedDesc(memories).slice(0, Math.max(0, maxCount));

  const guidance = [
    'Long-Term Cloud Memory Guidelines:',
    '- You have persistent cloud memory across sessions via save_memory(content, category, replaceId?), search_memories(query), and delete_memory(id).',
    '- Proactively save durable user preferences, study goals, exam/project deadlines, recurring workflows, and key personal/project context (or whenever the user asks you to remember something). Avoid storing trivial one-off chatter.',
    '- When updating an existing fact visible in Saved Cloud Memories below, ALWAYS pass its id as replaceId to save_memory instead of creating a duplicate.',
  ].join('\n');

  if (sorted.length === 0) {
    return `${guidance}\n\nSaved Cloud Memories (0 stored yet): None.`;
  }

  const lines = sorted.map(formatMemoryPromptLine).join('\n');
  return `${guidance}\n\nSaved Cloud Memories (showing ${sorted.length} most recently updated):\n${lines}`;
}

export function formatMemoryRelativeTime(ms: number, now = Date.now()): string {
  const diff = Math.max(0, now - ms);
  if (diff < 60_000) return 'just now';
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ms).toLocaleDateString();
}
