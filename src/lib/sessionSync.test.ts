/**
 * sessionSync.test.ts — sync & merge guarantees of the append-only session log.
 * Uses an in-memory fake of Firestore with the same semantics (doc per session id,
 * server-assigned syncedAt, statsEpoch on the user doc).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SessionSyncEngine, type KeyValueStore, type RemoteSessionStore } from './sessionSync';
import { resolveSessions, validateSessionForWrite, msByDay, type SessionRecord } from './sessionLog';
import { computeStats } from './statsEngine';
import { deriveBountyRecord } from './bountyEngine';
import { Store } from './store';
import type { Session } from '../types';

const H = 3600000;
const M = 60000;

function memKV(): KeyValueStore {
  const m = new Map<string, string>();
  return { get: k => m.get(k) ?? null, set: (k, v) => void m.set(k, v), remove: k => void m.delete(k) };
}

class FakeCloud implements RemoteSessionStore {
  docs = new Map<string, SessionRecord & { syncedAt: number }>();
  epoch = { epoch: 0, resetAt: 0 };
  clock = 1_000;
  upsertCalls = 0;
  failFetch = false;
  /** simulate "write committed but ack lost" on the next upsert */
  loseNextAck = false;

  async fetchEpoch() {
    if (this.failFetch) throw new Error('offline');
    return { ...this.epoch };
  }
  async fetchSince(_uid: string, since: number | null) {
    if (this.failFetch) throw new Error('offline');
    const records: SessionRecord[] = [];
    let max: number | null = null;
    for (const d of this.docs.values()) {
      if (since === null || d.syncedAt >= since) {
        const { syncedAt, ...rec } = d;
        records.push(JSON.parse(JSON.stringify(rec)));
        if (max === null || syncedAt > max) max = syncedAt;
      }
    }
    return { records, maxSyncedAt: max };
  }
  async upsert(_uid: string, records: SessionRecord[]) {
    this.upsertCalls++;
    const rejectedIds: string[] = [];
    for (const r of records) {
      const err = validateSessionForWrite(r, Date.now());
      const existing = this.docs.get(r.id);
      if (err || (existing && existing.deleted && !r.deleted)) {
        rejectedIds.push(r.id); // mirrors security rules
        continue;
      }
      this.docs.set(r.id, { ...JSON.parse(JSON.stringify(r)), syncedAt: ++this.clock });
    }
    if (this.loseNextAck) {
      this.loseNextAck = false;
      throw new Error('network: ack lost');
    }
    return { rejectedIds };
  }
  liveCount(kind = 'focus') {
    return [...this.docs.values()].filter(d => !d.deleted && d.kind === kind).length;
  }
}

function device(cloud: FakeCloud | null, kv = memKV(), online = { v: true }) {
  return new SessionSyncEngine({ kv, remote: cloud, deviceId: 'dev_' + Math.random().toString(36).slice(2, 10), isOnline: () => online.v });
}

function focus(id: string, end: number, mins: number, extra: Partial<Session> = {}): Session {
  return { id, kind: 'focus', phase: 'focus', start: end - mins * M, end, ms: mins * M, completed: true, ...extra };
}

const base = new Date(2026, 11, 10, 12, 0).getTime(); // Dec 10 2026, 12:00 local
const totalFocus = (s: Session[]) => computeStats(s, [], 25, new Date(2026, 11, 18)).totalFocusMs;

test('duplicate push of the same session is counted once (retry after lost ack)', async () => {
  const cloud = new FakeCloud();
  const a = device(cloud);
  a.attach('u1');
  cloud.loseNextAck = true;
  a.append(focus('s_dup', base, 50));
  await a.sync(); // write lands but the ack is lost -> stays queued
  assert.equal(a.pendingCount(), 1);
  await a.sync(); // retried: idempotent upsert by id
  assert.equal(a.pendingCount(), 0);
  assert.equal(cloud.docs.size, 1);
  // same id appended again (double event) is a no-op
  a.append(focus('s_dup', base, 50));
  await a.sync();
  assert.equal(cloud.docs.size, 1);
  assert.equal(totalFocus(a.getSessions()), 50 * M);
});

test('an empty local cache never wipes or shrinks cloud data', async () => {
  const cloud = new FakeCloud();
  const a = device(cloud);
  a.attach('u1');
  for (let i = 0; i < 6; i++) a.append(focus('s' + i, base + i * H, 50)); // 5h
  await a.sync();
  assert.equal(cloud.liveCount(), 6);

  // fresh install / cleared cache / app reopened with 0-min cache
  const b = device(cloud);
  b.attach('u1');
  assert.equal(b.getSessions().length, 0);
  await b.sync();
  assert.equal(cloud.liveCount(), 6, 'cloud untouched');
  assert.equal(cloud.upsertCalls, 1, 'device B uploaded nothing');
  assert.equal(totalFocus(b.getSessions()), 300 * M);
});

test('nothing is pushed until the cloud has been pulled (offline open / failed pull)', async () => {
  const cloud = new FakeCloud();
  const online = { v: false };
  const a = device(cloud, memKV(), online);
  a.attach('u1');
  a.append(focus('s_off', base, 25));
  await a.sync();
  assert.equal(cloud.upsertCalls, 0, 'offline: queued only');
  online.v = true;
  cloud.failFetch = true;
  await a.sync();
  assert.equal(cloud.upsertCalls, 0, 'pull failed: still no push');
  cloud.failFetch = false;
  await a.sync();
  assert.equal(cloud.upsertCalls, 1);
  assert.equal(a.pendingCount(), 0);
});

test('two devices working offline merge to the same totals', async () => {
  const cloud = new FakeCloud();
  const onA = { v: false };
  const onB = { v: false };
  const a = device(cloud, memKV(), onA);
  const b = device(cloud, memKV(), onB);
  a.attach('u1');
  b.attach('u1');
  a.append(focus('a1', base, 60));
  a.append(focus('a2', base + 2 * H, 30));
  b.append(focus('b1', base + 5 * H, 45));
  onA.v = true;
  onB.v = true;
  await a.sync();
  await b.sync();
  await a.sync();
  const ta = totalFocus(a.getSessions());
  const tb = totalFocus(b.getSessions());
  assert.equal(ta, 135 * M);
  assert.equal(tb, 135 * M);
  assert.deepEqual(a.getSessions().map(s => s.id), b.getSessions().map(s => s.id));
});

test('the same real time logged twice with different ids (two devices) counts once; days cap at 24h', () => {
  const s1 = focus('x1', base, 60);
  const s2 = focus('x2', base + 30 * M, 60); // overlaps 30 min
  const s3 = focus('x3', base, 60); // exact duplicate, other id
  const { sessions, issues } = resolveSessions([s1, s2, s3], base + 10 * H);
  assert.equal(totalFocus(sessions), 90 * M);
  assert.ok(issues.some(i => i.code === 'overlap_duplicate'));
  // 40 overlapping 3h sessions on one day can never exceed 24h
  const many = Array.from({ length: 40 }, (_, i) => focus('m' + i, new Date(2026, 11, 4, 3 + (i % 20), 0).getTime(), 180));
  const day = msByDay(resolveSessions(many, base).sessions).get('2026-12-04') || 0;
  assert.ok(day <= 24 * H, `day=${day / H}h`);
});

test('validation: duration must be <= end - start and <= 24h', () => {
  const now = Date.now();
  const ok = { ...focus('v1', now - H, 30), v: 2, deviceId: 'dev_123456', createdAt: now } as SessionRecord;
  assert.equal(validateSessionForWrite(ok, now), null);
  assert.ok(validateSessionForWrite({ ...ok, ms: 2 * H }, now)); // ms > span
  assert.ok(validateSessionForWrite({ ...ok, start: now - 30 * H, ms: 25 * H }, now)); // > 24h
  assert.ok(validateSessionForWrite({ ...ok, end: now + 2 * H, start: now + H }, now)); // future
});

test('regression: a 20-min session paused for days is NOT inflated to 95h (legacy store + resolver)', () => {
  const dec4 = new Date(2026, 11, 4, 9, 0).getTime();
  const raw: Session = { id: 's_x', kind: 'focus', start: dec4, end: dec4 + 95 * H + 23 * M, ms: 20 * M, completed: false };
  assert.equal(Store.normHistory({ sessions: [raw] }).sessions[0].ms, 20 * M);
  const { sessions } = resolveSessions([raw], dec4 + 200 * H);
  assert.equal(sessions[0].ms, 20 * M);
  const stats = computeStats(sessions, [], 25, new Date(2026, 11, 18));
  assert.equal(stats.dailyFocusMap.get('2026-12-04') || 0, 0, 'time is attributed to when it ran (end)');
  assert.equal(stats.totalFocusMs, 20 * M);
});

test('deletions sync as tombstones and cannot be resurrected by a stale device', async () => {
  const cloud = new FakeCloud();
  const a = device(cloud);
  const b = device(cloud);
  a.attach('u1');
  b.attach('u1');
  a.append(focus('d1', base, 40));
  await a.sync();
  await b.sync();
  assert.equal(b.getSessions().length, 1);
  b.remove(['d1']);
  await b.sync();
  await a.sync();
  assert.equal(a.getSessions().length, 0);
  assert.equal(totalFocus(a.getSessions()), 0);
});

test('admin reset (epoch bump) makes stale devices drop old stats but keep post-reset offline work', async () => {
  const cloud = new FakeCloud();
  const kv = memKV();
  const online = { v: true };
  const a = device(cloud, kv, online);
  a.attach('u1');
  a.append(focus('old1', base, 120));
  await a.sync();
  // admin reset: wipe docs, bump epoch
  cloud.docs.clear();
  const resetAt = base + 24 * H;
  cloud.epoch = { epoch: resetAt, resetAt };
  // device was offline, logged one session before and one after the reset
  online.v = false;
  a.append(focus('pre', base + 20 * H, 30));
  a.append(focus('post', base + 30 * H, 30));
  online.v = true;
  await a.sync();
  const ids = a.getSessions().map(s => s.id).sort();
  assert.deepEqual(ids, ['post']);
  assert.deepEqual([...cloud.docs.keys()], ['post']);
});

test('bounty is derived from sessions: deterministic, duplicates do not double it, deletions lower it', () => {
  const now = new Date(2026, 11, 12, 20, 0);
  const s = [focus('b1', base, 60), focus('b2', base + 3 * H, 60)];
  const r1 = deriveBountyRecord(s, msByDay(s), 25, 2, now);
  const dup = resolveSessions([...s, { ...s[0], id: 'b1_copy' }], now.getTime()).sessions;
  const r2 = deriveBountyRecord(dup, msByDay(dup), 25, 2, now);
  assert.equal(r1.bounty, r2.bounty);
  const one = [s[0]];
  const r3 = deriveBountyRecord(one, msByDay(one), 25, 1, now);
  assert.ok(r3.bounty < r1.bounty);
  // ~1M per hour (+1% streak bonus once the 25-min goal is met) on a 100k floor
  assert.ok(r1.bounty > 2_000_000 && r1.bounty < 2_200_000, String(r1.bounty));
});
