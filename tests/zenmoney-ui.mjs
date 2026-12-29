import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';

const dir = 'work/zenmoney-ui';
const origin = 'http://127.0.0.1:5185';
const bridge = 'https://zenmoney-bridge.example';
const sampleToken = 'fixture-token-only-for-zenmoney';
const url = uid => origin + '/' + dir + '/harness.html?uid=' + uid;
await mkdir(dir, { recursive: true });
await writeFile(dir + '/harness.html', '<!DOCTYPE html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="./fixture.tsx"></script></html>');
await writeFile(dir + '/fixture.tsx', `
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../../src/App';
import { newAccountGame } from '../../src/accountGame';
import { addTransaction } from '../../src/finance';
import '../../src/styles.css';
import '../../src/interface.css';
import '../../src/components/AdaptiveLayout.css';
const uid = new URLSearchParams(location.search).get('uid');
const key = 'zen-fixture:' + uid;
function Fixture() {
  const [state, setState] = useState(() => {
    const saved = localStorage.getItem(key);
    if (saved) return JSON.parse(saved);
    const seed = newAccountGame('Проверка');
    seed.profile.onboardingComplete = true;
    return addTransaction(seed, { type: 'expense', amount: 25, categoryId: 'groceries', date: '2026-12-10', note: 'Ручная операция' });
  });
  useEffect(() => localStorage.setItem(key, JSON.stringify(state)), [state]);
  return <App state={state} onChange={setState} userId={uid === 'guest' ? undefined : uid} accountToken={uid === 'guest' ? undefined : async () => 'fixture-' + uid} />;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
`);
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5185', '--strictPort'], {
  env: { ...process.env, VITE_ZENMONEY_BRIDGE_URL: bridge }, stdio: 'ignore',
});
let browser;
try {
  let ready = false;
  for (let i = 0; i < 80 && !ready; i += 1) {
    ready = await fetch(url('one')).then(response => response.ok).catch(() => false);
    if (!ready) await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.ok(ready);
  browser = await chromium.launch({ executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 412, height: 883 }, isMobile: true, hasTouch: true });
  const connected = new Set();
  const reviewed = new Set();
  const calls = [];
  let amount = 25;
  let rateLimit = false;
  await context.route('**/*', route => {
    const request = route.request();
    const target = new URL(request.url());
    if (target.origin === origin) return route.continue();
    if (target.origin !== bridge) return route.abort();
    const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const uid = request.headers().authorization?.match(/^Bearer fixture-(one|two)$/)?.[1];
    assert.ok(uid, 'передан только токен проверяемого аккаунта');
    calls.push([uid, target.pathname]);
    let data;
    if (target.pathname === '/status') data = connected.has(uid) ? { connected: true, from: '2026-12-01' } : { connected: false };
    if (target.pathname === '/connect-token') {
      assert.equal(uid, 'one');
      const { token, from } = request.postDataJSON();
      assert.equal(from, '2026-12-01');
      if (token === 'invalid-fixture-token') return route.fulfill({ status: 401, headers, json: { code: 'zen-auth', error: 'Дзен-мани не принял токен.' } });
      assert.equal(token, sampleToken);
      connected.add(uid);
      data = { connected: true, from };
    }
    if (target.pathname === '/preview' && rateLimit)
      return route.fulfill({ status: 429, json: { error: 'Дзен-мани ограничил частоту запросов. Повторите через несколько минут.', code: 'rate-limit' }, headers });
    if (target.pathname === '/preview' || target.pathname === '/review') {
      assert.ok(connected.has(uid));
      if (target.pathname === '/review') {
        assert.equal(request.postDataJSON().previewId, 'review-fixture');
        reviewed.add(uid);
      }
      data = {
        syncedAt: new Date().toISOString(), from: request.postDataJSON().from, excluded: 1, excludedBy: { transfers: 1 },
        previewId: 'review-fixture', reviewRequired: !reviewed.has(uid),
        operations: [{ id: 'buy', type: 'expense', amount, date: '2026-12-10', createdAt: '2026-12-10T12:00:00Z', note: 'Операция из Дзен-мани · Ручная операция' }],
      };
    }
    if (target.pathname === '/connection') { connected.delete(uid); data = { connected: false }; }
    assert.ok(data);
    return route.fulfill({ status: 200, json: data, headers });
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-12T12:00:00Z'));
  const panel = page.getByRole('region', { name: 'Дзен-мани', exact: true });
  const finances = () => page.getByRole('navigation', { name: 'Быстрый доступ' }).getByRole('button', { name: 'Финансы', exact: true }).tap();
  const imported = page.locator('.fin-row').filter({ hasText: 'Операция из Дзен-мани' });
  await page.goto(url('one'));
  await finances();
  const settings = panel.getByRole('button', { name: 'Настройки Дзен-мани' });
  assert.equal(await settings.getAttribute('aria-expanded'), 'false');
  await settings.tap();
  const tokenInput = panel.getByLabel('Личный токен Дзен-мани');
  assert.equal(await tokenInput.getAttribute('type'), 'password');
  await tokenInput.fill('invalid-fixture-token');
  await panel.getByRole('button', { name: 'Подключить Дзен-мани' }).tap();
  await panel.getByRole('alert').getByText(/не принял токен/).waitFor();
  assert.equal(await tokenInput.inputValue(), '');
  await tokenInput.fill(sampleToken);
  await panel.getByRole('button', { name: 'Подключить Дзен-мани' }).tap();
  const preview = panel.getByRole('region', { name: 'Предпросмотр импорта' });
  await preview.getByText(/Возможные дубли/).waitFor();
  await preview.getByText(/переводы — 1/).waitFor();
  assert.equal(await tokenInput.count(), 0, 'поле токена закрыто после подключения');
  assert.equal(await page.evaluate(token => JSON.stringify(localStorage).includes(token) || JSON.stringify(sessionStorage).includes(token), sampleToken), false);
  assert.equal(await imported.count(), 0, 'предпросмотр ещё не добавил операции');
  await preview.getByRole('button', { name: 'Импортировать вместе с возможными дублями' }).tap();
  await imported.waitFor();
  await imported.getByRole('button').tap();
  const details = page.getByRole('dialog', { name: 'Операция из Дзен-мани' });
  await details.waitFor();
  assert.equal(await details.getByRole('button', { name: /изменить|удалить/i }).count(), 0);
  await details.getByRole('button', { name: 'Закрыть' }).tap();
  assert.match(await imported.innerText(), /25/);
  amount = 95;
  rateLimit = true;
  await panel.getByRole('button', { name: 'Синхронизировать сейчас' }).tap();
  await panel.getByRole('alert').getByText(/ограничил частоту/).waitFor();
  rateLimit = false;
  await panel.getByRole('button', { name: 'Повторить', exact: true }).tap();
  await panel.getByText('Изменённые операции · 1', { exact: true }).waitFor();
  await panel.getByRole('button', { name: 'Подтвердить импорт' }).tap();
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.fin-row')).some(row => row.textContent.includes('Операция из Дзен-мани') && row.textContent.includes('95')));
  assert.equal(await imported.count(), 1);
  assert.equal(await page.locator('.fin-list button.fin-row-main').filter({ hasText: 'Ручная операция', hasNotText: 'Дзен-мани' }).count(), 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await context.setOffline(true);
  await panel.getByText('Офлайн', { exact: true }).waitFor();
  await imported.waitFor();
  await context.setOffline(false);
  await panel.getByRole('button', { name: 'Отключить', exact: true }).waitFor();
  page.once('dialog', dialog => dialog.accept());
  await panel.getByRole('button', { name: 'Отключить', exact: true }).tap();
  await panel.getByText(/Загруженные операции сохранены/).waitFor();
  await imported.waitFor();
  await page.goto(url('two'));
  await finances();
  await settings.tap();
  await panel.getByRole('button', { name: 'Подключить Дзен-мани' }).waitFor();
  assert.equal(await imported.count(), 0);
  assert.deepEqual(calls.filter(([uid]) => uid === 'two'), [['two', '/status']]);
  await page.goto(url('guest'));
  await finances();
  await settings.tap();
  await panel.getByText(/Войдите в аккаунт Play Your Life/).waitFor();
  assert.deepEqual(errors, []);
  console.log('Дзен-мани: подключение, обновление без дубликата, офлайн, отключение и разные аккаунты проверены на мобильной раскладке.');
} finally {
  await browser?.close();
  server.kill();
}
