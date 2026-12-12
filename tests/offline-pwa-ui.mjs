import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:5189';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '5189', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  let ready = false;
  for (let i = 0; i < 80 && !ready; i += 1) {
    try { ready = (await fetch(origin)).ok; } catch { /* Vite запускается. */ }
    if (!ready) await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.ok(ready, 'Тестовый сервер запущен');
  browser = await chromium.launch({ executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 412, height: 883 }, isMobile: true, hasTouch: true });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(origin);
  await page.getByRole('button', { name: 'Начать без аккаунта' }).click();
  await page.getByRole('button', { name: 'Сначала посмотреть демо' }).click();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
  assert.ok(await page.evaluate(async () => (await caches.keys()).some(key => key.startsWith('pyl-shell:'))));
  await page.getByRole('button', { name: 'Быстрая задача' }).tap();
  const quick = page.getByRole('dialog', { name: 'Быстрая задача' });
  await quick.getByRole('textbox', { name: 'Название задачи' }).fill('Задача для проверки без сети');
  await quick.getByRole('button', { name: 'Сохранить', exact: true }).tap();
  await quick.waitFor({ state: 'hidden' });
  await context.setOffline(true);
  await page.reload();
  const nav = page.getByRole('navigation', { name: 'Быстрый доступ' });
  await nav.getByRole('button', { name: /^Мои задачи/ }).tap();
  await page.getByRole('button', { name: /Задача для проверки без сети/ }).first().waitFor();
  await nav.getByRole('button', { name: 'Привычки', exact: true }).tap();
  await page.locator('.hb-page').waitFor();
  console.log('Веб-сборка запускается офлайн, локальная задача и ленивые разделы доступны.');
} finally {
  await browser?.close();
  server.kill();
}
