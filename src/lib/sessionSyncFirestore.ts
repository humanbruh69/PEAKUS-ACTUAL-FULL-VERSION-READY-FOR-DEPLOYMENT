/**
 * Firestore adapter for the session log: `users/{uid}/sessions/{sessionId}`.
 * All reads used for the pull are server reads (never the IndexedDB cache), so "pulled"
 * really means "we have seen what the cloud has".
 */
import {
  type Firestore,
  Timestamp,
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import type { SessionRecord } from './sessionLog';
import { SessionSyncEngine, browserKeyValueStore, type RemoteSessionStore } from './sessionSync';

/** Re-read a little before the cursor to tolerate commit-order races. */
const CURSOR_OVERLAP_MS = 2 * 60 * 1000;

function toRecord(id: string, data: any): { rec: SessionRecord; syncedAt: number | null } {
  const syncedAt =
    data?.syncedAt && typeof data.syncedAt.toMillis === 'function' ? data.syncedAt.toMillis() : null;
  const { syncedAt: _ignored, userId: _uid, ...rest } = data || {};
  return { rec: { ...(rest as SessionRecord), id }, syncedAt };
}

function toFirestoreDoc(uid: string, r: SessionRecord): Record<string, any> {
  const out: Record<string, any> = {
    id: r.id,
    userId: uid,
    v: r.v,
    deviceId: r.deviceId,
    kind: r.kind,
    phase: r.phase ?? r.kind,
    start: r.start,
    end: r.end,
    ms: r.ms,
    completed: !!r.completed,
    hardcore: !!r.hardcore,
    taskId: r.taskId ?? null,
    title: (r.title ?? '').slice(0, 200),
    createdAt: r.createdAt,
    deleted: !!r.deleted,
    deletedAt: r.deletedAt ?? null,
    syncedAt: serverTimestamp(),
  };
  if (typeof r.plannedMs === 'number' && Number.isFinite(r.plannedMs)) out.plannedMs = r.plannedMs;
  // Firestore does not support nested arrays: store runs as a flat [a0, b0, a1, b1, ...] list.
  if (Array.isArray(r.runs) && r.runs.length) out.runsFlat = r.runs.flat();
  return out;
}

function fromFirestoreRuns(rec: any): SessionRecord {
  if (Array.isArray(rec.runsFlat)) {
    const runs: [number, number][] = [];
    for (let i = 0; i + 1 < rec.runsFlat.length; i += 2) runs.push([rec.runsFlat[i], rec.runsFlat[i + 1]]);
    const { runsFlat: _r, ...rest } = rec;
    return { ...rest, runs } as SessionRecord;
  }
  return rec as SessionRecord;
}

export function createFirestoreSessionStore(db: Firestore): RemoteSessionStore {
  return {
  async fetchEpoch(uid) {
    const snap = await getDocFromServer(doc(db, 'users', uid));
    const d: any = snap.exists() ? snap.data() : {};
    return { epoch: Number(d.statsEpoch) || 0, resetAt: Number(d.statsResetAt) || 0 };
  },

  async fetchSince(uid, sinceMs) {
    const col = collection(db, 'users', uid, 'sessions');
    const q =
      sinceMs === null
        ? col
        : query(col, where('syncedAt', '>=', Timestamp.fromMillis(Math.max(0, sinceMs - CURSOR_OVERLAP_MS))));
    const snap = await getDocsFromServer(q);
    let maxSyncedAt: number | null = null;
    const records: SessionRecord[] = [];
    snap.forEach(d => {
      const { rec, syncedAt } = toRecord(d.id, d.data());
      records.push(fromFirestoreRuns(rec));
      if (syncedAt !== null && (maxSyncedAt === null || syncedAt > maxSyncedAt)) maxSyncedAt = syncedAt;
    });
    return { records, maxSyncedAt };
  },

  async upsert(uid, records) {
    const rejectedIds: string[] = [];
    try {
      const batch = writeBatch(db);
      for (const r of records) batch.set(doc(db, 'users', uid, 'sessions', r.id), toFirestoreDoc(uid, r));
      await batch.commit();
      return { rejectedIds };
    } catch (err: any) {
      if (err?.code !== 'permission-denied') throw err;
    }
    // A batch is all-or-nothing: retry one by one so a single invalid/conflicting doc
    // (e.g. a session another device already deleted) cannot block the whole queue.
    for (const r of records) {
      try {
        await setDoc(doc(db, 'users', uid, 'sessions', r.id), toFirestoreDoc(uid, r));
      } catch (err: any) {
        if (err?.code === 'permission-denied') rejectedIds.push(r.id);
        else throw err;
      }
    }
    return { rejectedIds };
  },

  listen(uid, sinceMs, onRecords) {
    const q = query(
      collection(db, 'users', uid, 'sessions'),
      where('syncedAt', '>', Timestamp.fromMillis(Math.max(0, sinceMs - CURSOR_OVERLAP_MS)))
    );
    return onSnapshot(
      q,
      { includeMetadataChanges: false },
      snap => {
        if (snap.metadata.fromCache) return; // only trust server-confirmed data
        let maxSyncedAt: number | null = null;
        const records: SessionRecord[] = [];
        snap.docChanges().forEach(ch => {
          if (ch.type === 'removed') return;
          const { rec, syncedAt } = toRecord(ch.doc.id, ch.doc.data());
          records.push(fromFirestoreRuns(rec));
          if (syncedAt !== null && (maxSyncedAt === null || syncedAt > maxSyncedAt)) maxSyncedAt = syncedAt;
        });
        if (records.length) onRecords(records, maxSyncedAt);
      },
      err => console.warn('[sessionSync] live listener error', err)
    );
  },
  };
}

export const firestoreSessionStore: RemoteSessionStore = createFirestoreSessionStore(db);

/** App-wide singleton. */
export const sessionSync = new SessionSyncEngine({
  kv: browserKeyValueStore(),
  remote: firestoreSessionStore,
});

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void sessionSync.sync());
}
