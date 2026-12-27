// Изолированный origin с реальным IndexedDB, без учётных данных и внешних запросов.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { chromium } from 'playwright';
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  let android = false, origin = 'https://files.test', callback = '';
  const client = '12345678-4321-4321-4321-123456789012';
  const context = page.context();
  let challenge = '', exchanged = false;
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (url.origin === 'https://login.microsoftonline.com') {
      const expected = 'https://graph.microsoft.com/Files.ReadWrite';
      if (path === '/consumers/oauth2/v2.0/authorize') {
        const query = url.searchParams;
        assert.equal(query.get('client_id'), client);
        assert.equal(query.get('scope'), expected);
        assert.equal(query.get('code_challenge_method'), 'S256');
        assert.equal(query.get('redirect_uri'), callback);
        challenge = query.get('code_challenge');
        const target = query.get('redirect_uri') + '#code=test-one-time&state=' + query.get('state');
        return route.fulfill({ contentType: 'text/html', body: '<script>location.replace(' + JSON.stringify(target) + ')</script>' });
      }
      if (path === '/consumers/oauth2/v2.0/token' && request.method() === 'POST') {
        const params = new URLSearchParams(request.postData());
        assert.equal(params.get('scope'), expected);
        assert.equal(params.get('redirect_uri'), callback);
        assert.equal(params.get('code'), 'test-one-time');
        assert(!params.has('client_secret'));
        const bytes = new TextEncoder().encode(params.get('code_verifier'));
        assert.equal(Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('base64url'), challenge);
        exchanged = true;
        return route.fulfill({ headers: { 'Access-Control-Allow-Origin': origin },
          json: { access_token: 'fixture', scope: expected, expires_in: 3600 } });
      }
    }
    if (url.origin !== origin) return route.abort();
    if (url.origin + path === callback) return route.fulfill({ contentType: 'text/html', body: readFileSync('public/onedrive-return.html', 'utf8') });
    if (path === '/session.ts' || path === '/androidBridge.ts') {
      const name = path === '/session.ts' ? 'src/attachments/session.ts' : 'src/androidBridge.ts';
      const env = JSON.stringify({ VITE_ONEDRIVE_CLIENT_ID: client, VITE_ANDROID_APP: String(android), BASE_URL: '/play-your-life/' });
      const body = stripTypeScriptTypes(readFileSync(name, 'utf8')).replaceAll('import.meta.env', '(' + env + ')');
      return route.fulfill({ contentType: 'text/javascript', body });
    }
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    if (!['/drive.ts','/queue.ts'].includes(path)) return route.abort();
    return route.fulfill({ contentType: 'text/javascript', body:
      stripTypeScriptTypes(readFileSync('src/attachments' + path, 'utf8')) });
  });
  await page.goto('https://files.test/');
  const staged = await page.evaluate(async () => {
    const { cache, stage, drain, retry } = await import('/queue.ts');
    const file = new File(['secret body'], 'note.txt', { type: 'text/plain' });
    await stage('alice', { kind: 'note', key: 'note', sphere: 'health' }, file, 'note');
    const [job] = await cache.jobs('alice');
    await cache.change(job, retry(job));
    await drain(cache, 'alice', {}, new AbortController().signal, false);
    return { jobs: await cache.jobs('alice'), other: await cache.jobs('bob'), local: localStorage.length };
  });
  assert.equal(staged.jobs.length, 1);
  assert.equal(staged.other.length, 0);
  assert.equal(staged.local, 0);
  assert(!JSON.stringify(staged.jobs).includes('secret body'));
  await page.reload();
  const result = await page.evaluate(async () => {
    const { cache, drain } = await import('/queue.ts');
    const sent = [];
    const publish = [];
    const cross = await cache.read('bob', 'note');
    await drain(cache, 'alice', {
      async send(meta, data) {
        sent.push(await data.text());
        return { ...meta, itemId: 'item', status: 'synced', eTag: 'A', path: '/note.txt', driveId: 'd' };
      },
      async publish(meta) { publish.push(meta); },
    }, new AbortController().signal, true);
    return { sent, publish, leaked: !!cross, left: (await cache.jobs('alice')).length, bytes: !!await cache.read('alice', 'note') };
  });
  assert.deepEqual(result.sent, ['secret body']);
  assert.equal(result.publish.length, 1);
  assert.equal(result.leaked, false);
  assert.equal(result.left, 0);
  assert.equal(result.bytes, false);
  assert(!JSON.stringify(result.publish).includes('secret body'));
  for (const [site, path] of [['https://vodolivan95.github.io', '/play-your-life/'], ['https://playyourlife.ru', '/']]) {
    origin = site;
    callback = site + path + 'onedrive-return.html';
    exchanged = false;
    await page.goto(site + '/');
    const webLogin = await page.evaluate(async () => {
      const { connect } = await import('/session.ts');
      const control = new AbortController();
      const account = await connect('alice', control.signal);
      const token = await account.token(false);
      control.abort();
      const rejected = await account.token(false).then(() => false, e => e.status === 401);
      return { scopes: token.scopes, rejected, local: localStorage.length, session: sessionStorage.length };
    });
    assert(exchanged);
    assert.deepEqual(webLogin, { scopes: ['Files.ReadWrite'], rejected: true, local: 0, session: 0 });
  }
  origin = 'https://files.test';
  android = true;
  await page.goto(origin + '/');
  const nativeLogin = await page.evaluate(async () => {
    const { connect } = await import('/session.ts');
    const channel = new MessageChannel();
    window.dispatchEvent(new MessageEvent('message', { source: null, data: 'pyl-native-v1', ports: [channel.port1] }));
    const events = [];
    channel.port2.onmessage = event => {
      const { type, token } = JSON.parse(event.data);
      events.push(type);
      const reply = (id, scope) => channel.port2.postMessage(JSON.stringify({ type: 'onedrive-result', token: id,
        result: { access_token: 'fixture', scope, expires_in: 3600 } }));
      reply('wrong', 'Files.ReadWrite.All');
      reply(token, events.length === 1 ? 'Files.ReadWrite' : 'Files.ReadWrite.AppFolder');
    };
    const signal = new AbortController().signal;
    const account = await connect('alice', signal);
    const token = await account.token(false);
    const denied = await connect('alice', signal).then(() => false, e => e.status === 403);
    return { events, scopes: token.scopes, denied, local: localStorage.length, session: sessionStorage.length };
  });
  assert.deepEqual(nativeLogin, { events: ['onedrive-start', 'onedrive-start'], scopes: ['Files.ReadWrite'], denied: true, local: 0, session: 0 });
} finally { await browser.close(); }
