import test from 'node:test';
import assert from 'node:assert/strict';
import { registerDeviceSession, listDeviceSessions, forgetDeviceSession, syncSecurityNotices } from '../src/syncSecurity.ts';
function storage() { const data = new Map<string,string>(); return { get length(){return data.size;}, key(i:number){return [...data.keys()][i] ?? null;}, getItem(k:string){return data.get(k) ?? null;}, setItem(k:string,v:string){data.set(k,v);}, removeItem(k:string){data.delete(k);}, clear(){data.clear();} } as Storage; }
test('sync security helpers', async (t) => {
  await t.test('registers and expires local device sessions without secrets', () => {
    const s = storage();
    const first = registerDeviceSession('u', 'web', 1000, s);
    assert.equal(listDeviceSessions('u', 1001, s, first.id).length, 1);
    assert.equal(listDeviceSessions('u', 1000 + 1000 * 60 * 60 * 24 * 31, s).length, 0);
  });
  await t.test('can forget an old device entry', () => {
    const s = storage();
    const first = registerDeviceSession('u2', 'android', 1000, s);
    const second = registerDeviceSession('u2', 'web', 2000, s);
    forgetDeviceSession('u2', first.id, s);
    assert.deepEqual(listDeviceSessions('u2', 2001, s).map(x => x.id), [second.id]);
  });
  await t.test('returns actionable notices for offline conflicts', () => {
    const rows = syncSecurityNotices('conflict', false, 2);
    assert.deepEqual(rows.map(x => x.id), ['offline', 'conflict', 'queue']);
  });
});
