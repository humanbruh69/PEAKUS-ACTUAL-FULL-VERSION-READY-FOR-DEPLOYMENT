/**
 * sessionSync.ts — offline-first, idempotent sync of the append-only session log.
 *
 * Guarantees
 *  1. Append-only: a finished session is written once as its own document
 *     `users/{uid}/sessions/{sessionId}`. Nothing ever writes or adds to a total.
 *  2. Idempotent: uploads are upserts keyed by the client-generated session id. Pushing the
 *     same session twice (lost ack, retry, two tabs) leaves exactly one document.
 *  3. Pull before push: after every app start / sign-in / reconnect the engine first pulls
 *     the cloud log; only then may it upload the local queue. The local cache is never
 *     uploaded as a whole, so an empty/stale cache cannot wipe or shrink cloud data.
 *  4. Offline queue: new sessions and deletions are stored in localStorage immediately and
 *     flushed when the device is online again.
 *  5. Reset epochs: an admin reset bumps `users/{uid}.statsEpoch`. A device holding a cache
 *     from an older epoch discards it (keeping only sessions recorded after the reset), so
 *     stale devices cannot resurrect wiped stats.
 */

import type { Session } from '../types';
import {
  SESSION_SCHEMA_VERSION,
  clipNewSessionAgainst,
  repairSession,
  resolveSessions,
  validateSessionForWrite,
  type SessionRecord,
} from './sessionLog';

/* ------------------------------------------------------------------ storage abstraction */

export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export function browserKeyValueStore(): KeyValueStore {
  const mem = new Map<string, string>();
  const ls = (() => {
    try {
      if (typeof localStorage === 'undefined') return null;
      const t = '__peakus_kv_t';
      localStorage.setItem(t, '1');
      localStorage.removeItem(t);
      return localStorage;
    } catch {
      return null;
    }
  })();
  return {
    get: k => (ls ? ls.getItem(k) : mem.get(k) ?? null),
    set: (k, v) => {
      if (ls) {
        try {
          ls.setItem(k, v);
          return;
        } catch (e) {
          console.warn('[sessionSync] localStorage write failed, keeping in memory', e);
        }
      }
      mem.set(k, v);
    },
    remove: k => {
      if (ls) ls.removeItem(k);
      mem.delete(k);
    },
  };
}

/* ------------------------------------------------------------------ remote abstraction */

export interface RemoteEpoch {
  epoch: number;
  resetAt: number;
}

export interface RemoteSessionStore {
  /** Server-authoritative read of the user's stats epoch (users/{uid}.statsEpoch). */
  fetchEpoch(uid: string): Promise<RemoteEpoch>;
  /** Server-authoritative read of all session docs changed at/after `sinceMs` (null = all). */
  fetchSince(uid: string, sinceMs: number | null): Promise<{ records: SessionRecord[]; maxSyncedAt: number | null }>;
  /** Idempotent upsert by session id. Returns ids that were permanently rejected (e.g. rules). */
  upsert(uid: string, records: SessionRecord[]): Promise<{ rejectedIds: string[] }>;
  /** Live updates for docs changed after `sinceMs`. */
  listen?(
    uid: string,
    sinceMs: number,
    onRecords: (records: SessionRecord[], maxSyncedAt: number | null) => void
  ): () => void;
}

/* ------------------------------------------------------------------ local state */

interface LocalLogState {
  v: 2;
  epoch: number;
  records: Record<string, SessionRecord>;
  pending: Record<string, number>; // id -> queuedAt
  cursor: number | null; // max server syncedAt seen
}

export const SESSION_LOG_KEY_PREFIX = 'peakus.sessionlog.v2.';
export const DEVICE_ID_KEY = 'peakus.device_id';
const GUEST_UID = '__guest__';
const PUSH_CHUNK = 400;

function emptyState(): LocalLogState {
  return { v: 2, epoch: 0, records: {}, pending: {}, cursor: null };
}

export interface SessionSyncStatus {
  uid: string | null;
  pulled: boolean;
  syncing: boolean;
  pendingCount: number;
  lastError: string | null;
  lastSyncedAt: number | null;
}

export interface SessionSyncOptions {
  kv: KeyValueStore;
  remote?: RemoteSessionStore | null;
  deviceId?: string;
  isOnline?: () => boolean;
  now?: () => number;
  onEpochReset?: (uid: string, epoch: RemoteEpoch) => void;
}

export class SessionSyncEngine {
  private kv: KeyValueStore;
  private remote: RemoteSessionStore | null;
  private isOnline: () => boolean;
  private now: () => number;
  private onEpochReset?: (uid: string, epoch: RemoteEpoch) => void;
  readonly deviceId: string;

  private uid: string | null = null;
  private state: LocalLogState = emptyState();
  /** In-memory only: has the cloud been pulled since this uid was attached? Gate for pushes. */
  private pulledThisRun = false;
  private chain: Promise<void> = Promise.resolve();
  private listeners = new Set<(sessions: Session[]) => void>();
  private statusListeners = new Set<(s: SessionSyncStatus) => void>();
  private resolvedCache: Session[] | null = null;
  private unlisten: (() => void) | null = null;
  private status: SessionSyncStatus = {
    uid: null,
    pulled: false,
    syncing: false,
    pendingCount: 0,
    lastError: null,
    lastSyncedAt: null,
  };

  constructor(opts: SessionSyncOptions) {
    this.kv = opts.kv;
    this.remote = opts.remote ?? null;
    this.isOnline = opts.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
    this.now = opts.now ?? (() => Date.now());
    this.onEpochReset = opts.onEpochReset;
    this.deviceId = opts.deviceId ?? this.loadOrCreateDeviceId();
  }

  setRemote(remote: RemoteSessionStore | null) {
    this.remote = remote;
  }

  setEpochResetHandler(fn: (uid: string, epoch: RemoteEpoch) => void) {
    this.onEpochReset = fn;
  }

  private loadOrCreateDeviceId(): string {
    const existing = this.kv.get(DEVICE_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{6,64}$/.test(existing)) return existing;
    const id =
      'd_' +
      (typeof crypto !== 'undefined' && typeof (crypto as any).randomUUID === 'function'
        ? (crypto as any).randomUUID().replace(/-/g, '')
        : Math.random().toString(36).slice(2) + Date.now().toString(36));
    this.kv.set(DEVICE_ID_KEY, id);
    return id;
  }

  /* ---------------------------------------------------------------- persistence */

  private key(uid: string | null) {
    return SESSION_LOG_KEY_PREFIX + (uid || GUEST_UID);
  }

  private load(uid: string | null): LocalLogState {
    try {
      const raw = this.kv.get(this.key(uid));
      if (!raw) return emptyState();
      const p = JSON.parse(raw);
      if (!p || p.v !== 2 || typeof p.records !== 'object') return emptyState();
      return {
        v: 2,
        epoch: Number(p.epoch) || 0,
        records: p.records || {},
        pending: p.pending && typeof p.pending === 'object' ? p.pending : {},
        cursor: Number.isFinite(Number(p.cursor)) && p.cursor !== null ? Number(p.cursor) : null,
      };
    } catch {
      return emptyState();
    }
  }

  private save() {
    this.kv.set(this.key(this.uid), JSON.stringify(this.state));
  }

  /* ---------------------------------------------------------------- lifecycle */

  /** Attach to a user (or null for guest/local mode). Loads that user's local cache only. */
  attach(uid: string | null) {
    if (this.unlisten) {
      this.unlisten();
      this.unlisten = null;
    }
    this.uid = uid;
    this.state = this.load(uid);
    this.pulledThisRun = false;
    this.resolvedCache = null;
    this.setStatus({ uid, pulled: false, pendingCount: this.pendingCount(), lastError: null });
    this.emit();
  }

  /**
   * Detach (sign-out). Synced records are dropped from this device; sessions that were never
   * uploaded are KEPT under that user's key so they are not lost by a sign-out while offline.
   */
  detach() {
    if (this.unlisten) {
      this.unlisten();
      this.unlisten = null;
    }
    if (this.uid) {
      const keep: Record<string, SessionRecord> = {};
      for (const id of Object.keys(this.state.pending)) {
        if (this.state.records[id]) keep[id] = this.state.records[id];
      }
      this.state = { ...this.state, records: keep, cursor: null };
      this.save();
    }
    this.uid = null;
    this.state = emptyState();
    this.pulledThisRun = false;
    this.resolvedCache = null;
    this.setStatus({ uid: null, pulled: false, pendingCount: 0 });
    this.emit();
  }

  getUid() {
    return this.uid;
  }

  hasPulled() {
    return this.pulledThisRun;
  }

  /* ---------------------------------------------------------------- reads */

  getRecords(): SessionRecord[] {
    return Object.values(this.state.records);
  }

  /** Canonical, validated, non-overlapping sessions (newest first). */
  getSessions(): Session[] {
    if (!this.resolvedCache) this.resolvedCache = resolveSessions(this.getRecords(), this.now()).sessions;
    return this.resolvedCache;
  }

  pendingCount(): number {
    return Object.keys(this.state.pending).length;
  }

  subscribe(fn: (sessions: Session[]) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  subscribeStatus(fn: (s: SessionSyncStatus) => void): () => void {
    this.statusListeners.add(fn);
    fn(this.status);
    return () => this.statusListeners.delete(fn);
  }

  getStatus(): SessionSyncStatus {
    return this.status;
  }

  private emit() {
    this.resolvedCache = null;
    const sessions = this.getSessions();
    this.listeners.forEach(fn => {
      try {
        fn(sessions);
      } catch (e) {
        console.error(e);
      }
    });
  }

  private setStatus(partial: Partial<SessionSyncStatus>) {
    this.status = { ...this.status, ...partial };
    this.statusListeners.forEach(fn => {
      try {
        fn(this.status);
      } catch {}
    });
  }

  /* ---------------------------------------------------------------- writes (local first) */

  /**
   * Append a finished session. It is validated, clipped so it cannot overlap already-logged
   * time, stored locally and queued for upload. Returns the stored record or null if rejected.
   */
  append(session: Session): SessionRecord | null {
    const clipped = clipNewSessionAgainst(session, this.getSessions());
    if (!clipped) return null;
    if (this.state.records[clipped.id]) return this.state.records[clipped.id]; // idempotent
    const record: SessionRecord = {
      ...clipped,
      v: SESSION_SCHEMA_VERSION,
      deviceId: this.deviceId,
      createdAt: this.now(),
      deleted: false,
      deletedAt: null,
    };
    const reason = validateSessionForWrite(record, this.now());
    if (reason) {
      console.warn('[sessionSync] rejected session', record.id, reason);
      return null;
    }
    this.state.records[record.id] = record;
    this.state.pending[record.id] = this.now();
    this.save();
    this.setStatus({ pendingCount: this.pendingCount() });
    this.emit();
    this.scheduleSync();
    return record;
  }

  /** Delete sessions (user action). Stored as tombstones so the deletion syncs to all devices. */
  remove(ids: string[]) {
    let changed = false;
    const ts = this.now();
    for (const id of ids) {
      const r = this.state.records[id];
      if (!r || r.deleted) continue;
      this.state.records[id] = { ...r, deleted: true, deletedAt: ts };
      this.state.pending[id] = ts;
      changed = true;
    }
    if (!changed) return;
    this.save();
    this.setStatus({ pendingCount: this.pendingCount() });
    this.emit();
    this.scheduleSync();
  }

  /* ---------------------------------------------------------------- merge */

  /** Merge records coming from the cloud. Pure union by id; a tombstone always wins. */
  mergeRemote(records: SessionRecord[], maxSyncedAt: number | null) {
    let changed = false;
    for (const raw of records) {
      if (!raw || typeof raw.id !== 'string') continue;
      const local = this.state.records[raw.id];
      if (!local) {
        this.state.records[raw.id] = raw;
        changed = true;
        continue;
      }
      if (raw.deleted && !local.deleted) {
        this.state.records[raw.id] = raw;
        changed = true;
      }
      // remote copy of a record we still have pending == our upload landed
      if (this.state.pending[raw.id] && !!raw.deleted === !!local.deleted) {
        delete this.state.pending[raw.id];
        changed = true;
      }
    }
    if (maxSyncedAt !== null && (this.state.cursor === null || maxSyncedAt > this.state.cursor)) {
      this.state.cursor = maxSyncedAt;
      changed = true;
    }
    if (changed) {
      this.save();
      this.setStatus({ pendingCount: this.pendingCount() });
      this.emit();
    }
  }

  /** Apply a (possibly new) server epoch. Returns true when the local cache was reset. */
  applyEpoch(epoch: RemoteEpoch): boolean {
    if (!this.uid) return false;
    if ((epoch.epoch || 0) === (this.state.epoch || 0)) return false;
    const keptRecords: Record<string, SessionRecord> = {};
    const keptPending: Record<string, number> = {};
    for (const id of Object.keys(this.state.pending)) {
      const r = this.state.records[id];
      // Only sessions recorded entirely after the reset survive (offline work done post-reset).
      if (r && !r.deleted && r.start >= (epoch.resetAt || 0)) {
        keptRecords[id] = r;
        keptPending[id] = this.state.pending[id];
      }
    }
    this.state = { v: 2, epoch: epoch.epoch || 0, records: keptRecords, pending: keptPending, cursor: null };
    this.save();
    this.setStatus({ pendingCount: this.pendingCount() });
    this.emit();
    try {
      this.onEpochReset?.(this.uid, epoch);
    } catch {}
    return true;
  }

  /* ---------------------------------------------------------------- sync */

  private syncTimer: any = null;
  scheduleSync(delayMs = 300) {
    if (!this.uid || !this.remote) return;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      void this.sync();
    }, delayMs);
  }

  /** Pull (server-authoritative), then push the queue. Serialised; safe to call any time. */
  sync(): Promise<void> {
    const run = async () => {
      const uid = this.uid;
      const remote = this.remote;
      if (!uid || !remote) return;
      if (!this.isOnline()) {
        this.setStatus({ syncing: false, pendingCount: this.pendingCount() });
        return;
      }
      this.setStatus({ syncing: true, lastError: null });
      try {
        // 1) PULL — epoch first, then the log. No push happens unless this succeeds.
        const epoch = await remote.fetchEpoch(uid);
        if (this.uid !== uid) return;
        this.applyEpoch(epoch);
        const { records, maxSyncedAt } = await remote.fetchSince(uid, this.state.cursor);
        if (this.uid !== uid) return;
        this.mergeRemote(records, maxSyncedAt);
        this.pulledThisRun = true;
        this.setStatus({ pulled: true });
        this.ensureListening();

        // 2) PUSH — only individual queued records, never the whole cache.
        const ids = Object.keys(this.state.pending);
        for (let i = 0; i < ids.length; i += PUSH_CHUNK) {
          const chunk = ids
            .slice(i, i + PUSH_CHUNK)
            .map(id => this.state.records[id])
            .filter((r): r is SessionRecord => !!r);
          if (!chunk.length) continue;
          const { rejectedIds } = await remote.upsert(uid, chunk);
          if (this.uid !== uid) return;
          const rejected = new Set(rejectedIds);
          for (const r of chunk) {
            delete this.state.pending[r.id];
            if (rejected.has(r.id)) {
              console.warn('[sessionSync] cloud permanently rejected session', r.id);
            }
          }
          this.save();
        }
        this.setStatus({ syncing: false, lastSyncedAt: this.now(), pendingCount: this.pendingCount() });
      } catch (err) {
        this.setStatus({
          syncing: false,
          lastError: err instanceof Error ? err.message : String(err),
          pendingCount: this.pendingCount(),
        });
      }
    };
    this.chain = this.chain.then(run, run);
    return this.chain;
  }

  private ensureListening() {
    if (this.unlisten || !this.remote?.listen || !this.uid) return;
    const uid = this.uid;
    const since = this.state.cursor ?? this.now();
    this.unlisten = this.remote.listen(uid, since, (records, maxSyncedAt) => {
      if (this.uid !== uid) return;
      this.mergeRemote(records, maxSyncedAt);
    });
  }

  /** Import legacy local sessions (guest/local-preview mode only). Repairs inflated durations. */
  importLegacyLocal(sessions: Session[]) {
    if (this.uid) return; // signed-in users get their history from the cloud migration
    if (Object.keys(this.state.records).length) return;
    for (const s of sessions) {
      const r = repairSession(s);
      if (!r) continue;
      this.state.records[r.id] = {
        ...r,
        v: SESSION_SCHEMA_VERSION,
        deviceId: this.deviceId,
        createdAt: r.end,
        deleted: false,
        deletedAt: null,
      };
    }
    this.save();
    this.emit();
  }
}
