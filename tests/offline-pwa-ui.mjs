import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:5191';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '5191', '--strictPort'], { stdio: 'ignore' });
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
  const [offlineFont, offlineTrophy] = await page.evaluate(async () => {
    const key = (await caches.keys()).find(name => name.startsWith('pyl-shell:'));
    if (!key) return [null, null];
    const keys = await (await caches.open(key)).keys();
    return [
      /\/assets\/manrope-cyrillic-ext-wght-normal-[\w-]+\.woff2$/,
      /\/assets\/stage-trophy-[\w-]+\.svg$/,
    ].map(pattern => keys.find(request => pattern.test(new URL(request.url).pathname))?.url ?? null);
  });
  assert.ok(offlineFont, 'Вынесенный шрифт предзагрузился в офлайн-оболочку');
  assert.ok(offlineTrophy, 'SVG награды предзагружен на первом посещении');
  await page.getByRole('button', { name: 'Быстрая задача' }).tap();
  const quick = page.getByRole('dialog', { name: 'Быстрая задача' });
  await quick.getByRole('textbox', { name: 'Название задачи' }).fill('Задача для проверки без сети');
  await quick.getByRole('button', { name: 'Сохранить', exact: true }).tap();
  await quick.waitFor({ state: 'hidden' });
  await page.evaluate(() => {
    const createdAt = new Date().toISOString();
    localStorage.setItem('pyl-knowledge-v1:local', JSON.stringify({
      spaces: [{ id: 'travel', name: 'Путешествия', createdAt }],
      articles: [{ id: 'a', title: 'Путеводитель', spaceId: 'travel', parentId: null,
        html: '<p>Зимний маршрут</p>', createdAt, updatedAt: createdAt, author: 'Тест' }],
    }));
    localStorage.setItem('pyl-sphere-notes-v1:local', JSON.stringify({
      notes: [{ id: 'n', title: 'Список вещей', sphereId: 'sport',
        html: '<p>Термобельё</p>', createdAt, updatedAt: createdAt, author: 'Тест' }],
    }));
  });
  await context.setOffline(true);
  assert.ok(await page.evaluate(async url => (await fetch(url)).ok, offlineFont), 'Шрифт отдаётся из кэша без сети');
  assert.ok(await page.evaluate(async url => (await fetch(url)).ok, offlineTrophy), 'SVG награды доступен офлайн');
  await page.reload();
  const nav = page.getByRole('navigation', { name: 'Быстрый доступ' });
  const search = page.locator('#dashboard-search-input');
  await search.fill('зимний маршрут');
  const guideResult = page.locator('.dashboard-search-result').filter({ hasText: 'Путеводитель' });
  await guideResult.waitFor({ state: 'visible' });
  await guideResult.click();
  await page.locator('main h1').filter({ hasText: 'Путеводитель' }).waitFor();
  await nav.getByRole('button', { name: 'Главная' }).tap();
  await search.fill('термобельё');
  const packingResult = page.locator('.dashboard-search-result').filter({ hasText: 'Список вещей' });
  await packingResult.waitFor({ state: 'visible' });
  await packingResult.click();
  await page.getByLabel('Заголовок заметки').fill('Список для похода');
  await page.locator('.sn-editor').getByLabel('Закрыть', { exact: true }).tap();
  await nav.getByRole('button', { name: 'Главная' }).tap();
  await page.reload();
  await search.fill('для похода');
  await page.locator('.dashboard-search-result').filter({ hasText: 'Список для похода' }).waitFor();
  await search.fill('');
  await nav.getByRole('button', { name: /^Мои задачи/ }).tap();
  await page.getByRole('button', { name: /Задача для проверки без сети/ }).first().waitFor();
  await nav.getByRole('button', { name: 'Ещё', exact: true }).tap();
  await page.locator('.pyl-more').getByRole('button', { name: 'Привычки', exact: true }).tap();
  await page.locator('.hb-page').waitFor();
  await page.goto(origin + '/#focus');
  await page.reload();
  const focus = page.locator('.glass-focus');
  const sphere = focus.getByRole('combobox', { name: 'Сфера', exact: true });
  const project = focus.getByRole('combobox', { name: 'Проект', exact: true });
  await sphere.selectOption('tasks');
  if (await project.isEnabled()) await project.selectOption('');
  const task = focus.getByRole('combobox', { name: 'Задача для фокуса', exact: true });
  await task.selectOption({ label: 'Задача для проверки без сети' });
  const taskId = await task.inputValue();
  await focus.getByRole('button', { name: 'Начать фокус' }).tap();
  await focus.getByRole('button', { name: 'Пауза', exact: true }).tap();
  await focus.getByRole('button', { name: 'Продолжить' }).waitFor();
  await page.reload();
  await focus.getByRole('button', { name: 'Продолжить' }).waitFor();
  assert.equal(await task.inputValue(), taskId);
  assert.equal(await sphere.inputValue(), 'tasks');
  assert.equal(await project.inputValue(), '');
  console.log('Веб-сборка запускается офлайн, локальная задача и ленивые разделы доступны.');
} finally {
  await browser?.close();
  server.kill();
}
