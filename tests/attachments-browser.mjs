// Изолированный origin с реальным IndexedDB, без учётных данных и внешних запросов.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { chromium } from 'playwright';
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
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
} finally { await browser.close(); }
