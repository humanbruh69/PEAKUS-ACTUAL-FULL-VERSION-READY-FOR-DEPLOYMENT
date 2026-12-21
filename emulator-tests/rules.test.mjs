import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, deleteDoc, serverTimestamp, getDoc } from 'firebase/firestore';
import fs from 'node:fs';
const env = await initializeTestEnvironment({ projectId: 'demo-peakus', firestore: { rules: fs.readFileSync(new URL('../firestore.rules', import.meta.url),'utf8'), host: '127.0.0.1', port: 8085 } });
const u = env.authenticatedContext('u1').firestore();
const other = env.authenticatedContext('u2').firestore();
const now = Date.now();
const sess = (o={}) => ({ id:'s1', userId:'u1', v:2, deviceId:'d_abcdef', kind:'focus', phase:'focus', start: now-3600000, end: now-600000, ms: 1500000, completed:true, hardcore:false, taskId:null, title:'Focus', createdAt: now, deleted:false, deletedAt:null, syncedAt: serverTimestamp(), ...o });
const results=[];
async function t(name, p, expectOk){ try { await (expectOk?assertSucceeds(p):assertFails(p)); results.push('PASS '+name);} catch(e){ results.push('FAIL '+name+' '+e.message.slice(0,150)); } }
const ref = (db,id='s1') => doc(db,'users','u1','sessions',id);
await t('create valid session', setDoc(ref(u), sess()), true);
await t('re-upsert identical (idempotent)', setDoc(ref(u), sess()), true);
await t('ms > end-start rejected', setDoc(ref(u,'s2'), sess({id:'s2', ms: 3600000})), false);
await t('ms > 24h rejected', setDoc(ref(u,'s3'), sess({id:'s3', start: now-30*3600000, ms: 25*3600000})), false);
await t('future session rejected', setDoc(ref(u,'s4'), sess({id:'s4', start: now+3600000, end: now+7200000, ms: 60000})), false);
await t('changing duration of existing rejected', setDoc(ref(u), sess({ms: 1000})), false);
await t('tombstone allowed', setDoc(ref(u), sess({deleted:true, deletedAt: now})), true);
await t('un-delete rejected', setDoc(ref(u), sess()), false);
await t('other user cannot write', setDoc(doc(other,'users','u1','sessions','x9'), sess({id:'x9'})), false);
await t('other user cannot read', getDoc(ref(other)), false);
await t('hard delete rejected', deleteDoc(ref(u)), false);
await t('runsFlat ok', setDoc(ref(u,'s5'), sess({id:'s5', runsFlat:[now-3600000, now-2100000]})), true);
// user doc
await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(),'users','u1'), { userId:'u1', history:{sessions:[{id:'a'}]}, pomodoro:{focusMinutes:25, focusStats:{x:{focusMs:1}}}, statsEpoch: 5, settings:{a:1} }); });
await t('user doc settings update ok', setDoc(doc(u,'users','u1'), { userId:'u1', settings:{a:2}, pomodoro:{focusMinutes:30}, updatedAt: now }, {merge:true}), true);
await t('overwrite history rejected', setDoc(doc(u,'users','u1'), { userId:'u1', history:{sessions:[]} }, {merge:true}), false);
await t('overwrite focusStats rejected', setDoc(doc(u,'users','u1'), { userId:'u1', pomodoro:{focusStats:{}} }, {merge:true}), false);
await t('change statsEpoch rejected', setDoc(doc(u,'users','u1'), { userId:'u1', statsEpoch: 0 }, {merge:true}), false);
await t('new user doc with history rejected', setDoc(doc(env.authenticatedContext('u3').firestore(),'users','u3'), { userId:'u3', history:{sessions:[]} }), false);
await t('new user doc clean ok', setDoc(doc(env.authenticatedContext('u3').firestore(),'users','u3'), { userId:'u3', settings:{}, pomodoro:{focusMinutes:25}, updatedAt: now }), true);
// public profile: bounty may go down now
const prof = (b, p) => ({ userId:'u1', displayName:'X', bio:'', avatarEmoji:'🔥', level:1, highestLevel:1, rawFocusHours:1, hardcorePercent:0, streakDays:0, sessionsCount:1, bounty:b, peakBounty:p, bountyTier:'Rookie', bountyVersion:1, lastActiveDate:null, lastDecayCheck:null, streakFreezeWeek:null, updatedAt: now });
await t('profile create', setDoc(doc(u,'publicProfiles','u1'), prof(5000000, 5000000)), true);
await t('profile bounty lowered (derived/reset)', setDoc(doc(u,'publicProfiles','u1'), prof(100000, 100000)), true);
await t('profile inconsistent (bounty < 60% peak) rejected', setDoc(doc(u,'publicProfiles','u1'), prof(100000, 900000)), false);
console.log(results.join('\n'));
await env.cleanup(); process.exit(0);
