import { initializeApp } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator, doc, getDoc } from 'firebase/firestore';
import { createFirestoreSessionStore } from '../src/lib/sessionSyncFirestore';
import { SessionSyncEngine } from '../src/lib/sessionSync';
import { computeStats } from '../src/lib/statsEngine';

function mkDb(name: string) {
  const app = initializeApp({ projectId: 'demo-peakus', apiKey: 'x', appId: '1:1:web:' + name }, name);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8085, { mockUserToken: { user_id: 'u1' } });
  return db;
}
const kv = () => { const m = new Map<string,string>(); return { get:(k:string)=>m.get(k)??null, set:(k:string,v:string)=>void m.set(k,v), remove:(k:string)=>void m.delete(k) }; };
const M = 60000, now = Date.now();
const f = (id: string, end: number, mins: number, extra: any = {}) => ({ id, kind: 'focus' as const, phase: 'focus', start: end - mins * M, end, ms: mins * M, completed: true, ...extra });
const total = (e: SessionSyncEngine) => computeStats(e.getSessions(), [], 25).totalFocusMs / M;
const out: string[] = [];
const check = (name: string, cond: boolean, info = '') => out.push(`${cond ? 'PASS' : 'FAIL'} ${name} ${info}`);

const dbA = mkDb('a'), dbB = mkDb('b');
const A = new SessionSyncEngine({ kv: kv(), remote: createFirestoreSessionStore(dbA), deviceId: 'dev_aaaaaa' });
const B = new SessionSyncEngine({ kv: kv(), remote: createFirestoreSessionStore(dbB), deviceId: 'dev_bbbbbb' });
A.attach('u1'); B.attach('u1');
await A.sync(); await B.sync();
A.append(f('a1', now - 5 * 3600000, 50));
A.append(f('a2', now - 3 * 3600000, 30, { start: now - 3 * 3600000 - 40 * M, runs: [[now - 3 * 3600000 - 40 * M, now - 3 * 3600000 - 25 * M], [now - 3 * 3600000 - 15 * M, now - 3 * 3600000]] }));
B.append(f('b1', now - 2 * 3600000, 25));
await A.sync(); await B.sync(); await A.sync();
check('two devices converge', total(A) === total(B) && total(A) === 105, `A=${total(A)} B=${total(B)}`);
check('runs survive round-trip (runsFlat)', !!B.getSessions().find(s => s.id === 'a2')?.runs?.length);
await A.sync(); await A.sync();
check('repeated syncs keep total', total(A) === 105, `A=${total(A)}`);
// device with empty cache
const C = new SessionSyncEngine({ kv: kv(), remote: createFirestoreSessionStore(mkDb('c')), deviceId: 'dev_cccccc' });
C.attach('u1'); await C.sync();
check('empty-cache device pulls everything, wipes nothing', total(C) === 105, `C=${total(C)}`);
// live listener: B gets A's new session without explicit B.sync
A.append(f('a3', now - 60 * M, 20)); await A.sync();
await new Promise(r => setTimeout(r, 1500));
check('live listener delivers other-device session', total(B) === 125, `B=${total(B)}`);
// delete syncs
B.remove(['b1']); await B.sync(); await A.sync();
check('tombstone syncs', total(A) === 100, `A=${total(A)}`);
// invalid session never reaches cloud
const bad = A.append({ ...f('bad', now - M, 10), ms: 99 * 3600000 } as any);
check('invalid duration clamped/rejected locally', !bad || bad.ms <= bad.end - bad.start);
console.log(out.join('\n'));
process.exit(0);
