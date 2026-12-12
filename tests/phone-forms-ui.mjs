import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:5187';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5187', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  let ready = false;
  for (let i = 0; i < 80 && !ready; i += 1) {
    try { ready = (await fetch(origin)).ok; } catch { /* Vite запускается. */ }
    if (!ready) await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.ok(ready, 'Тестовый сервер запущен');
  browser = await chromium.launch({ executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });

  for (const [width, height] of [[320, 650], [360, 800], [412, 883]]) {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 28, bottom: 32 } });
    if (width === 412) await session.send('Emulation.setEmulatedOSTextScale', { scale: 2 });
    await page.goto(origin);
    await page.getByRole('button', { name: 'Начать без аккаунта' }).click();
    await page.getByRole('button', { name: 'Сначала посмотреть демо' }).click();
    const nav = page.getByRole('navigation', { name: 'Быстрый доступ' });

    await nav.getByRole('button', { name: 'Финансы', exact: true }).tap();
    await page.getByRole('button', { name: 'Добавить запись' }).tap();
    const expense = page.getByRole('dialog', { name: 'Новая запись' });
    await expense.getByRole('textbox', { name: 'Сумма, ₽' }).fill('125,50');
    await expense.getByPlaceholder('Например, магазин или повод').fill('Кофе после прогулки');
    // Уменьшение доступной высоты проверяет прокрутку формы при открытой клавиатуре.
    if (width === 412) await page.setViewportSize({ width, height: 460 });
    await expense.getByRole('button', { name: 'Добавить', exact: true }).tap();
    await expense.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => localStorage.getItem('play-your-life-v1')?.includes('Кофе после прогулки'));
    await page.setViewportSize({ width, height });

    if (width === 412) {
      await page.getByRole('tab', { name: 'Платежи', exact: true }).tap();
      await page.getByRole('button', { name: 'Добавить платёж' }).tap();
      const payment = page.getByRole('dialog', { name: 'Новый платёж' });
      await payment.getByPlaceholder('Например, VPN').fill('Домашний интернет');
      await payment.getByRole('button', { name: 'Добавить', exact: true }).tap();
      await payment.waitFor({ state: 'hidden' });
      await page.getByRole('button', { name: /^Домашний интернет след\. платёж/ }).waitFor();
    }

    await nav.getByRole('button', { name: 'Привычки', exact: true }).tap();
    await page.getByRole('button', { name: /Новая привычка/ }).first().tap();
    const habit = page.getByRole('dialog', { name: 'Новая привычка' });
    const title = habit.getByRole('textbox', { name: /Название/ });
    await title.fill('Стакан воды');
    assert.ok(await title.evaluate(input => {
      const field = input.getBoundingClientRect();
      const form = input.closest('.hb-form').getBoundingClientRect();
      return field.left >= form.left && field.right <= form.right && form.right <= innerWidth;
    }), `${width}px: поле названия внутри формы`);
    await habit.getByRole('button', { name: 'Готово', exact: true }).tap();
    await habit.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Отметить: Стакан воды', exact: true }).tap();
    const toast = await page.locator('.toast').boundingBox();
    const dock = await nav.boundingBox();
    assert.ok(toast && dock && toast.y + toast.height <= dock.y, `${width}px: сообщение выше панели`);

    if (width === 412) {
      const more = nav.getByRole('button', { name: 'Ещё', exact: true });
      const sheet = page.getByRole('dialog', { name: 'Ещё', exact: true });
      await more.focus();
      await page.keyboard.press('Enter');
      await sheet.waitFor();
      await page.keyboard.press('Tab');
      assert.equal(await sheet.evaluate(element => element.contains(document.activeElement)), true);
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'hidden' });
      assert.equal(await more.evaluate(element => element === document.activeElement), true);
      await more.tap();
      assert.equal(await page.evaluate(() => window.dispatchEvent(new Event('pyl-android-back', { cancelable: true }))), false);
      await sheet.waitFor({ state: 'hidden' });

      await nav.getByRole('button', { name: 'Главная', exact: true }).tap();
      const projects = page.getByRole('button', { name: /К своим проектам/ });
      await projects.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await projects.tap();
      await page.locator('main.screen-goals').waitFor();

      await nav.getByRole('button', { name: /^Мои задачи/ }).tap();
      const calendar = page.locator('.pyl-quest-modes').getByRole('button', { name: 'Календарь', exact: true });
      await calendar.tap();
      await nav.getByRole('button', { name: 'Привычки', exact: true }).tap();
      await page.locator('.hb-page').waitFor();
      await nav.getByRole('button', { name: /^Мои задачи/ }).tap();
      assert.equal(await calendar.getAttribute('aria-pressed'), 'true');
      await page.reload();
      await page.getByRole('button', { name: 'Начать без аккаунта' }).click();
      await calendar.waitFor();
      assert.equal(await calendar.getAttribute('aria-pressed'), 'true');
      await nav.getByRole('button', { name: 'Финансы', exact: true }).tap();
      await page.getByRole('tab', { name: 'Платежи', exact: true, selected: true }).waitFor();
      await page.evaluate(() => window.scrollTo({ top: 150, behavior: 'instant' }));
      await page.waitForFunction(() => window.scrollY >= 100);
      await page.reload();
      await page.getByRole('button', { name: 'Начать без аккаунта' }).click();
      await page.getByRole('tab', { name: 'Платежи', exact: true, selected: true }).waitFor();
      await page.waitForFunction(() => window.scrollY >= 100);

      await page.setViewportSize({ width: 883, height: 412 });
      const tiles = await nav.locator('.pyl-tab').evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().top));
      assert.equal(tiles.length, 6);
      assert.equal(new Set(tiles).size, 1, 'панель в альбомной ориентации занимает один ряд');
      assert.ok((await nav.boundingBox()).height < 100);
    }
    console.log(`${width}×${height}: расходы, привычки и нижнее меню — OK`);
    await page.context().close();
  }
} finally {
  await browser?.close();
  server.kill();
}
