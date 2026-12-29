import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import worker, { ZenMoneyAccount } from '../integrations/zenmoney/worker.ts';
import type { Env } from '../integrations/zenmoney/worker.ts';

const app = 'https://app.example';
const bridge = 'https://bridge.example';
const project = 'demo-play-your-life';
const today = '2026-12-12';
const addr = 'https://api.zenmoney.ru';

test('OAuth Дзен-мани изолирован по Firebase UID, проверяет state и держит токены на сервере', async t => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const signIn = (uid: string) => {
    const enc = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const plain = enc({ alg: 'RS256', kid: 'mock-key' }) + '.' + enc({
      sub: uid, aud: project, iss: 'https://securetoken.google.com/' + project, iat: now - 1, auth_time: now - 1, exp: now + 60,
    });
    return plain + '.' + sign('sha256', Buffer.from(plain), privateKey).toString('base64url');
  };
  const oauthAccounts = new Map<string, ZenMoneyAccount>();
  const ref = (id: string) => ({ toString: () => id });
  const env: Env = {
    APP_URL: app + '/game/',
    SECONDARY_APP_URL: 'https://playyourlife.ru/',
    FIREBASE_PROJECT_ID: project,
    ZENMONEY_CALLBACK_URL: bridge + '/callback',
    ZENMONEY_CLIENT_ID: 'test-id',
    ZENMONEY_CLIENT_SECRET: 'test-secret',
    ZEN_ACCOUNTS: {
      idFromName: name => ref(createHash('sha256').update(name).digest('hex')),
      idFromString: ref,
      get(id) {
        const key = id.toString();
        let account = oauthAccounts.get(key);
        if (!account) {
          const values = new Map<string, unknown>();
          account = new ZenMoneyAccount({ storage: {
            get: async <T>(key: string) => values.get(key) as T | undefined,
            put: async (key, value) => { values.set(key, structuredClone(value)); },
            delete: async key => values.delete(key),
          } }, env);
          oauthAccounts.set(key, account);
        }
        return account;
      },
    },
  };
  const api = (path: string, user: string, method = 'GET', body?: object, origin = app) => worker.fetch(new Request(bridge + path, {
    method, headers: { Origin: origin, Authorization: 'Bearer ' + signIn(user), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env);
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  let calls = 0;
  let refreshes = 0;
  let writes = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.startsWith('https://www.googleapis.com/'))
      return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'mock-key' }] });
    if (url === addr + '/oauth2/token/') {
      const form = init?.body as URLSearchParams;
      assert.equal(form.get('client_secret'), env.ZENMONEY_CLIENT_SECRET);
      if (form.get('grant_type') === 'refresh_token') {
        refreshes++;
        assert.equal(form.get('refresh_token'), 'server-refresh');
        return Response.json({ access_token: 'fresh-provider', expires_in: 3600 });
      }
      assert.equal(form.get('code'), 'one-time-code');
      assert.equal(form.get('redirect_uri'), env.ZENMONEY_CALLBACK_URL);
      writes++;
      return Response.json({ access_token: 'old-provider', refresh_token: 'server-refresh', expires_in: 1 });
    }
    assert.equal(url, addr + '/v8/diff/');
    const authHeader = new Headers(init?.headers).get('Authorization');
    assert.equal(init?.redirect, 'error');
    if (authHeader === 'Bearer rejected-fixture') return Response.json({ error: 'rejected-fixture' }, { status: 401 });
    if (authHeader === 'Bearer broken-payload') return Response.json({ raw: 'broken-payload' });
    assert.ok(authHeader === 'Bearer fresh-provider' || authHeader === 'Bearer personal-fixture');
    assert.deepEqual(Object.keys(JSON.parse(String(init?.body))).sort(), ['currentClientTimestamp', 'serverTimestamp']);
    calls++;
    return Response.json({ serverTimestamp: 123, user: [{ id: 1 }], instrument: [{ id: 2, shortTitle: 'RUB' }], transaction: [{ date: today, id: 'purchase', income: 0, outcome: 50, outcomeInstrument: 2 }] });
  };

  assert.equal((await api('/status', 'one', 'GET', undefined, 'https://foreign.example')).status, 403);
  assert.equal((await worker.fetch(new Request(bridge + '/status', { headers: { Origin: app, Authorization: 'Bearer not-firebase' } }), env)).status, 401);
  assert.equal((await api('/connect', 'one', 'POST', { from: '2026-02-31' })).status, 400);
  const start = await api('/connect', 'one', 'POST', { from: today });
  assert.equal(start.headers.get('Cache-Control'), 'no-store');
  const auth = new URL((await start.json()).url);
  assert.equal(auth.origin, addr);
  const state = auth.searchParams.get('state')!;
  const cb = (value: string) => worker.fetch(new Request(bridge + '/callback?' + new URLSearchParams({ state: value, code: 'one-time-code' })), env);
  assert.equal((await cb(state + 'x')).headers.get('Location'), app + '/game/#zenmoney=failed');
  assert.equal(writes, 0);
  assert.equal((await cb(state)).headers.get('Location'), app + '/game/#zenmoney=connected');
  assert.equal((await cb(state)).headers.get('Location'), app + '/game/#zenmoney=failed');
  assert.equal(writes, 1);
  assert.deepEqual(await (await api('/status', 'one')).json(), { connected: true, from: today });
  assert.deepEqual(await (await api('/status', 'two')).json(), { connected: false });
  assert.equal((await api('/sync', 'two', 'POST', { from: today })).status, 409);
  const snapshot = await (await api('/preview', 'one', 'POST', { from: today })).json();
  assert.equal(snapshot.reviewRequired, true);
  assert.equal(snapshot.operations[0].amount, 50);
  assert.equal((await api('/review', 'one', 'POST', { from: today, previewId: 'ошибочный' })).status, 409);
  assert.equal((await api('/review', 'two', 'POST', { from: today, previewId: snapshot.previewId })).status, 409);
  assert.equal((await api('/review', 'one', 'POST', { from: today, previewId: snapshot.previewId })).status, 200);
  assert.equal((await (await api('/preview', 'one', 'POST', { from: today })).json()).reviewRequired, false);
  assert.doesNotMatch(JSON.stringify(snapshot), /provider|server-refresh/);
  assert.equal(refreshes, 1);
  assert.equal(calls, 1);
  assert.equal((await api('/connection', 'one', 'DELETE')).status, 200);
  assert.deepEqual(await (await api('/status', 'one')).json(), { connected: false });
  delete env.ZENMONEY_CLIENT_ID;
  delete env.ZENMONEY_CLIENT_SECRET;
  delete env.ZENMONEY_CALLBACK_URL;
  const webOrigin = 'https://playyourlife.ru';
  const preflight = await worker.fetch(new Request(bridge + '/connect-token', { method: 'OPTIONS', headers: { Origin: webOrigin } }), env);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), webOrigin);
  const attempt = (token: string, from = today) => api('/connect-token', 'one', 'POST', { token, from }, webOrigin);
  assert.equal((await api('/connect', 'one', 'POST', { from: today })).status, 503);
  assert.equal((await attempt('token with spaces')).status, 400);
  assert.equal((await attempt('a'.repeat(4100))).status, 413);
  assert.equal((await worker.fetch(new Request(bridge + '/connect-token', { method: 'POST', headers: { Origin: webOrigin } }), env)).status, 401);
  const linked = await attempt('personal-fixture');
  assert.equal(linked.status, 200);
  assert.deepEqual(await linked.json(), { connected: true, from: today });
  const denied = await attempt('rejected-fixture', '2026-12-01');
  assert.equal(denied.status, 401);
  assert.doesNotMatch(await denied.text(), /rejected-fixture/);
  const malformed = await attempt('broken-payload', '2026-12-01');
  assert.equal(malformed.status, 502);
  assert.doesNotMatch(await malformed.text(), /broken-payload/);
  assert.deepEqual(await (await api('/status', 'one')).json(), { connected: true, from: today });
  assert.deepEqual(await (await api('/status', 'two')).json(), { connected: false });
  const firstPreview = await (await api('/preview', 'one', 'POST', { from: today })).json();
  assert.equal(firstPreview.reviewRequired, true);
  assert.equal(firstPreview.operations[0].amount, 50);
  assert.doesNotMatch(JSON.stringify(firstPreview), /personal-fixture/);
  assert.equal(refreshes, 1, 'личный токен не запускает OAuth refresh');
  assert.equal((await api('/connection', 'one', 'DELETE')).status, 200);
  assert.deepEqual(await (await api('/status', 'one')).json(), { connected: false });
});
