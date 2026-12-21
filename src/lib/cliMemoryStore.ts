import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { buildFirestoreErrorInfo, OperationType } from './cloudSync';
import {
  normalizeFirestoreMemoryDoc,
  normalizeMemoryCategory,
  sanitizeMemoryContent,
  sortMemoriesByUpdatedDesc,
  type CliMemoryCategory,
  type CliMemoryItem,
} from './cliMemoryEngine';

const PREVIEW_MEMORIES_KEY = 'peakus.cli.preview_memories.v1';
const PREVIEW_MEMORIES_EVENT = 'peakus:preview-memories-updated';

function readPreviewMemories(): CliMemoryItem[] {
  try {
    const raw = localStorage.getItem(PREVIEW_MEMORIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortMemoriesByUpdatedDesc(
      parsed
        .map(item =>
          item && typeof item === 'object'
            ? normalizeFirestoreMemoryDoc(String((item as CliMemoryItem).id || ''), item as Record<string, unknown>)
            : null
        )
        .filter((x): x is CliMemoryItem => Boolean(x))
    );
  } catch {
    return [];
  }
}

function writePreviewMemories(items: CliMemoryItem[]): void {
  try {
    localStorage.setItem(PREVIEW_MEMORIES_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent(PREVIEW_MEMORIES_EVENT));
  } catch {
    // ignore storage quota failures
  }
}

export function formatReadableFirestoreError(error: unknown, fallbackAction: string): string {
  const raw = error instanceof Error ? error.message : String(error || '');
  const code = (error as { code?: string } | null)?.code || '';
  const lower = `${code} ${raw}`.toLowerCase();

  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return `Permission denied while trying to ${fallbackAction}. Ensure you are signed in and Firestore rules are deployed.`;
  }
  if (lower.includes('client is offline') || lower.includes('unavailable') || lower.includes('network')) {
    return `Firestore is offline or unreachable while trying to ${fallbackAction}. Check your connection and retry.`;
  }
  if (lower.includes('not-found') || lower.includes('no document to update')) {
    return `That memory no longer exists in Firestore.`;
  }
  if (lower.includes('quota')) {
    return `Firestore free-tier quota exceeded for today while trying to ${fallbackAction}.`;
  }
  return raw ? `Memory error (${fallbackAction}): ${raw}` : `Failed to ${fallbackAction}.`;
}

export function subscribeUserMemories(
  uid: string | null | undefined,
  options: { isPreviewBypass?: boolean } = {},
  handlers: {
    onData: (items: CliMemoryItem[]) => void;
    onError: (message: string) => void;
  }
): Unsubscribe {
  if (!uid) {
    if (options.isPreviewBypass) {
      handlers.onData(readPreviewMemories());
      const onUpdate = () => handlers.onData(readPreviewMemories());
      window.addEventListener(PREVIEW_MEMORIES_EVENT, onUpdate);
      return () => {
        window.removeEventListener(PREVIEW_MEMORIES_EVENT, onUpdate);
      };
    }
    handlers.onData([]);
    return () => {};
  }

  const colPath = `users/${uid}/memories`;
  try {
    const q = query(
      collection(db, 'users', uid, 'memories'),
      orderBy('updatedAt', 'desc'),
      limit(150)
    );

    return onSnapshot(
      q,
      snapshot => {
        const mapped = snapshot.docs
          .map(d =>
            normalizeFirestoreMemoryDoc(
              d.id,
              d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>
            )
          )
          .filter((item): item is CliMemoryItem => Boolean(item));
        handlers.onData(sortMemoriesByUpdatedDesc(mapped));
      },
      error => {
        const info = buildFirestoreErrorInfo(error, OperationType.LIST, colPath);
        console.error('Firestore Error: ', JSON.stringify(info));
        handlers.onError(formatReadableFirestoreError(error, 'sync cloud memories'));
      }
    );
  } catch (error) {
    const info = buildFirestoreErrorInfo(error, OperationType.LIST, colPath);
    console.error('Firestore Error: ', JSON.stringify(info));
    handlers.onError(formatReadableFirestoreError(error, 'subscribe to cloud memories'));
    return () => {};
  }
}

export async function saveCloudMemory(
  uid: string | null | undefined,
  input: {
    content: string;
    category?: unknown;
    replaceId?: string;
    existingMemories?: CliMemoryItem[];
    isPreviewBypass?: boolean;
  }
): Promise<{
  memory: CliMemoryItem;
  action: 'saved' | 'updated';
  summary: string;
}> {
  const cleanContent = sanitizeMemoryContent(input.content);
  if (!cleanContent) {
    throw new Error('Memory content cannot be empty.');
  }
  const category: CliMemoryCategory = normalizeMemoryCategory(input.category);
  const cleanReplaceId =
    typeof input.replaceId === 'string' && input.replaceId.trim()
      ? input.replaceId.trim()
      : '';

  if (cleanReplaceId && !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanReplaceId)) {
    throw new Error(`Invalid memory id "${cleanReplaceId}".`);
  }

  if (!uid) {
    if (!input.isPreviewBypass) {
      throw new Error('Sign in with your Peakus account to save memories to Firestore.');
    }
    const now = Date.now();
    const cur = readPreviewMemories();
    if (cleanReplaceId) {
      const existing = cur.find(m => m.id === cleanReplaceId);
      if (!existing) {
        throw new Error(`Memory "${cleanReplaceId}" not found.`);
      }
      const updated: CliMemoryItem = {
        ...existing,
        content: cleanContent,
        category,
        updatedAtMs: now,
        updatedAtIso: new Date(now).toISOString(),
      };
      writePreviewMemories(sortMemoriesByUpdatedDesc(cur.map(m => (m.id === cleanReplaceId ? updated : m))));
      return {
        memory: updated,
        action: 'updated',
        summary: `Updated ${category} memory [${updated.id}].`,
      };
    }

    const created: CliMemoryItem = {
      id: `mem_${now}_${Math.random().toString(36).slice(2, 7)}`,
      content: cleanContent,
      category,
      createdAtMs: now,
      updatedAtMs: now,
      createdAtIso: new Date(now).toISOString(),
      updatedAtIso: new Date(now).toISOString(),
    };
    writePreviewMemories(sortMemoriesByUpdatedDesc([created, ...cur]));
    return {
      memory: created,
      action: 'saved',
      summary: `Saved ${category} memory [${created.id}].`,
    };
  }

  const colPath = `users/${uid}/memories`;

  if (cleanReplaceId) {
    const docPath = `${colPath}/${cleanReplaceId}`;
    const existing = input.existingMemories?.find(m => m.id === cleanReplaceId);
    try {
      await updateDoc(doc(db, 'users', uid, 'memories', cleanReplaceId), {
        content: cleanContent,
        category,
        updatedAt: serverTimestamp(),
      });
      const now = Date.now();
      const updated: CliMemoryItem = {
        id: cleanReplaceId,
        content: cleanContent,
        category,
        createdAtMs: existing?.createdAtMs ?? now,
        updatedAtMs: now,
        createdAtIso: existing?.createdAtIso ?? new Date(now).toISOString(),
        updatedAtIso: new Date(now).toISOString(),
      };
      return {
        memory: updated,
        action: 'updated',
        summary: `Updated ${category} memory [${cleanReplaceId}].`,
      };
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.UPDATE, docPath);
      console.error('Firestore Error: ', JSON.stringify(info));
      throw new Error(formatReadableFirestoreError(error, `update memory ${cleanReplaceId}`));
    }
  }

  try {
    const docRef = await addDoc(collection(db, 'users', uid, 'memories'), {
      content: cleanContent,
      category,
      userId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = Date.now();
    const created: CliMemoryItem = {
      id: docRef.id,
      content: cleanContent,
      category,
      createdAtMs: now,
      updatedAtMs: now,
      createdAtIso: new Date(now).toISOString(),
      updatedAtIso: new Date(now).toISOString(),
    };
    return {
      memory: created,
      action: 'saved',
      summary: `Saved ${category} memory [${docRef.id}].`,
    };
  } catch (error) {
    const info = buildFirestoreErrorInfo(error, OperationType.CREATE, colPath);
    console.error('Firestore Error: ', JSON.stringify(info));
    throw new Error(formatReadableFirestoreError(error, 'save memory'));
  }
}

export async function deleteCloudMemory(
  uid: string | null | undefined,
  rawId: string,
  options: {
    existingMemories?: CliMemoryItem[];
    isPreviewBypass?: boolean;
  } = {}
): Promise<{
  deletedId: string;
  deletedMemory?: CliMemoryItem;
  summary: string;
}> {
  const cleanId = typeof rawId === 'string' ? rawId.trim() : '';
  if (!cleanId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) {
    throw new Error('Provide a valid memory id to delete.');
  }

  const known = options.existingMemories?.find(m => m.id === cleanId);

  if (!uid) {
    if (!options.isPreviewBypass) {
      throw new Error('Sign in with your Peakus account to delete cloud memories.');
    }
    const cur = readPreviewMemories();
    const found = cur.find(m => m.id === cleanId);
    if (!found) {
      throw new Error(`Memory "${cleanId}" not found.`);
    }
    writePreviewMemories(cur.filter(m => m.id !== cleanId));
    return {
      deletedId: cleanId,
      deletedMemory: found,
      summary: `Deleted ${found.category} memory [${cleanId}].`,
    };
  }

  const docPath = `users/${uid}/memories/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'memories', cleanId));
    return {
      deletedId: cleanId,
      deletedMemory: known,
      summary: known
        ? `Deleted ${known.category} memory [${cleanId}].`
        : `Deleted memory [${cleanId}].`,
    };
  } catch (error) {
    const info = buildFirestoreErrorInfo(error, OperationType.DELETE, docPath);
    console.error('Firestore Error: ', JSON.stringify(info));
    throw new Error(formatReadableFirestoreError(error, `delete memory ${cleanId}`));
  }
}
