import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { newAccountGame } from '../src/accountGame.ts';
import { saveCustomQuest } from '../src/personalQuests.ts';

const url = 'http://127.0.0.1:5187/';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5187', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  let ready = false;
  for (const deadline = Date.now() + 30000; Date.now() < deadline && server.exitCode === null;) {
    try { ready = (await fetch(url, { signal: AbortSignal.timeout(1000) })).ok; } catch { /* wait for dev server */ }
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'Vite did not start');
  browser = await chromium.launch({ executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ timezoneId: 'Europe/Moscow', viewport: { width: 390, height: 844 }, isMobile: true });
  await context.grantPermissions(['notifications'], { origin: url });
  await context.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const now = new Date('2026-12-29T07:53:00+03:00');
  let seed = newAccountGame('Проверка');
  seed.profile.onboardingComplete = true;
  seed = saveCustomQuest(seed, { name: 'Личная тестовая задача', sphere: 'career', difficulty: 'Micro',
    startsAt: '2026-12-29T07:59:45+03:00', details: { reminders: [0] }, notes: 'Личные детали' }, 'local');
  await page.clock.install({ time: now });
  await page.addInitScript(({ state, real }) => {
    if (!localStorage.getItem('play-your-life-v1')) localStorage.setItem('play-your-life-v1', state);
    window.testNotifications = [];
    if (!real) Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    const nativeShow = ServiceWorkerRegistration.prototype.showNotification;
    ServiceWorkerRegistration.prototype.showNotification = async function (title, options) {
      if (real) await nativeShow.call(this, title, options);
      window.testNotifications.push({ title, body: options?.body, tag: options?.tag });
    };
  }, { state: JSON.stringify(seed), real: process.env.PYL_REAL_NOTIFICATION === '1' });
  await page.goto(url + '?local-preview=1#profile');
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js');
  });
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active);
  console.log('Notification service worker active');
  const panel = page.locator('.notification-settings-panel');
  await panel.locator(':scope > summary').click();
  await panel.getByLabel('Тихие часы (на сайте)').check();
  await panel.getByLabel('Экран блокировки').selectOption('hidden');
  await panel.getByLabel('Отсрочка по умолчанию').selectOption('30');
  await panel.getByRole('button', { name: 'Тестовое уведомление' }).click();
  const status = panel.getByRole('status');
  await status.waitFor();
  assert.match(await status.textContent(), /Запрос отправлен/, await page.evaluate(() => Notification.permission));
  assert.equal(await page.evaluate(() => window.testNotifications[0].tag), 'pyl-test-notification');
  const card = page.locator('dialog.pyl-alarm[open]');
  await page.clock.setSystemTime(new Date('2026-12-29T07:59:45+03:00'));
  await page.clock.fastForward(5000);
  assert.equal(await card.count(), 0, 'No notification before the end of quiet hours');
  await page.reload();
  await panel.locator(':scope > summary').click();
  assert.equal(await panel.getByLabel('Экран блокировки').inputValue(), 'hidden');
  assert.equal(await panel.getByLabel('Отсрочка по умолчанию').inputValue(), '30');
  assert.equal(await panel.getByLabel('Тихие часы (на сайте)').isChecked(), true);
  await page.clock.setSystemTime(new Date('2026-12-29T08:00:00+03:00'));
  await page.clock.fastForward(5000);
  await card.waitFor();
  for (let i = 0; i < 50 && !(await page.evaluate(() => window.testNotifications.length)); i++) await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual(await page.evaluate(() => window.testNotifications.map(({ title, body }) => [title, body])), [['Напоминание о задаче', '']]);
  await page.clock.fastForward(12000);
  assert.equal(await page.evaluate(() => window.testNotifications.length), 1, 'No duplicate OS notification');
  await card.getByRole('button', { name: 'Отсрочка' }).click();
  assert.equal(await card.locator('.pyl-alarm-delays button').nth(1).textContent(), '30 мин');
  const task = seed.quests.find(item => item.name === 'Личная тестовая задача');
  const tag = await page.evaluate(() => window.testNotifications[0].tag);
  await page.evaluate(({ tag }) => {
    const key = 'pyl-task-alerts:local';
    const alarms = new Map(JSON.parse(localStorage.getItem(key)));
    const alarm = tag.slice('local'.length);
    if (!alarms.has(alarm)) throw new Error('Invalid alarm fixture');
    alarms.set(alarm, -(Date.now() + 30000));
    localStorage.setItem(key, JSON.stringify([...alarms]));
    const settings = JSON.parse(localStorage.getItem('pyl-notification-settings-v1'));
    localStorage.setItem('pyl-notification-settings-v1', JSON.stringify({ ...settings, repeatUnacknowledged: true }));
  }, { tag });
  await page.goto(url + '?local-preview=1&from-test=notification#/tasks/' + encodeURIComponent(task.id) + '~pyl-ack=' + encodeURIComponent(tag));
  await page.waitForURL(current => current.hash === '#/tasks/' + encodeURIComponent(task.id));
  await page.waitForFunction(tag => new Map(JSON.parse(localStorage.getItem('pyl-task-alerts:local'))).get(tag.slice('local'.length)) === 0, tag);
  await page.clock.fastForward(35000);
  assert.equal(await page.evaluate(() => window.testNotifications.length), 0, 'Opening a notification from a cold tab cancels its scheduled repeat');
  assert.deepEqual(errors, []);
  console.log('Notification settings, persistence, browser notification request, quiet hours, privacy and no duplicate: OK');
} finally {
  await browser?.close();
  server.kill();
}
