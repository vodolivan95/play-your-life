// Только локальная фикстура, внешние Firebase/TickTick/погода заблокированы.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { newAccountGame } from '../src/accountGame.ts';
import { completeQuest } from '../src/game.ts';
import { saveGoal, saveStage, saveTask } from '../src/planning.ts';
import { toggleMonthlyFocus } from '../src/monthlyFocus.ts';
import { completeHabit, saveHabit } from '../src/personalQuests.ts';

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dayAtNoon = new Date(`${today}T12:00:00+03:00`);
const tomorrowAtNoon = new Date(dayAtNoon.getTime() + 86400000);
let seed = newAccountGame('Тест главной');
seed.profile.onboardingComplete = true;
for (const name of ['Фокус А', 'Фокус Б', 'Фокус В', 'Запасная цель']) {
  seed = saveGoal(seed, { name, sphere: 'health', target: 100, reward: 100, progressMode: 'tasks' });
}
const ids = seed.goals.map(goal => goal.id);
const stageIds = {};
for (const id of ids.slice(0, 3)) {
  const goalName = seed.goals.find(goal => goal.id === id).name;
  seed = saveStage(seed, id, { name: `Этап ${goalName}`, status: 'active', completionMode: 'tasks', startsAt: '2026-11-01T00:00:00.000Z', dueAt: '2026-11-25T00:00:00.000Z' });
  stageIds[id] = seed.goals.find(goal => goal.id === id).stages.at(-1).id;
}
seed.goals.find(goal => goal.id === ids[1]).image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/5U8AAAAASUVORK5CYII=';
const longStage = seed.goals.find(goal => goal.id === ids[1]).stages.find(stage => stage.id === stageIds[ids[1]]);
longStage.name = 'Этап с очень длинным названием, которое раньше переносило содержимое и увеличивало высоту карточки';
longStage.completionCondition = 'Завершить сложный и подробный результат проекта без скачков интерфейса при переключении между проектами';
seed = saveTask(seed, { name: 'Шаг фокуса А', sphere: 'health', difficulty: 'Simple', goalId: ids[0], stageId: stageIds[ids[0]] });
for (const id of ids.slice(0, 3)) seed = toggleMonthlyFocus(seed, id);
seed = saveTask(seed, { id: 'checked-today', name: 'Завершённая сегодня', sphere: 'health', difficulty: 'Simple', dueAt: today });
seed = completeQuest(seed, 'checked-today');
seed = saveTask(seed, { name: 'Открытая сегодня', sphere: 'health', difficulty: 'Simple', dueAt: today });
seed = saveTask(seed, { id: 'declined-today', name: 'Отменённая сегодня', sphere: 'health', difficulty: 'Simple', dueAt: today });
seed.quests.find(task => task.id === 'declined-today').wontDo = true;
seed = saveTask(seed, { name: 'Открытая завтра', sphere: 'health', difficulty: 'Simple', dueAt: tomorrowAtNoon.toISOString().slice(0, 10) });
for (const title of ['Вода', 'Прогулка']) {
  seed = saveHabit(seed, { title, sphere: 'health', iconId: 'water', unit: 'раз', targetValue: 1, weekdays: [0, 1, 2, 3, 4, 5, 6], rewardCoins: 0 }, 'local');
  seed.habits.at(-1).timezoneMinutes = 180;
}
seed = completeHabit(seed, seed.habits[0].id, 'local');
const seedJson = JSON.stringify(seed);
const port = 5194;
const url = `http://127.0.0.1:${port}/?local-preview=1`;
const viewportWidths = process.env.PYL_VIEWPORTS ? process.env.PYL_VIEWPORTS.split(',').map(Number) : [1920, 1440, 1280, 900, 761, 760, 700, 651, 650, 390, 320];
if (process.env.PYL_SCREENSHOT_DIR) mkdirSync(process.env.PYL_SCREENSHOT_DIR, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
server.stdout.on('data', () => {});
server.stderr.on('data', () => {});
let browser;
try {
  let ready = false;
  for (const deadline = Date.now() + 40000; Date.now() < deadline && server.exitCode === null;) {
    try { if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) { ready = true; break; } } catch { /* Vite запускается. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'Vite не запустился');
  browser = await chromium.launch({ executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  for (const width of viewportWidths) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Europe/Moscow', reducedMotion: 'reduce' });
    await context.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort());
    await context.addInitScript(json => {
      sessionStorage.setItem('pyl-device-game', '1');
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
      if (!localStorage.getItem('play-your-life-v1')) localStorage.setItem('play-your-life-v1', json);
    }, seedJson);
    const page = await context.newPage();
    await page.clock.setFixedTime(dayAtNoon);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const enter = async () => {
      const home = page.locator('.home-dashboard');
      const start = page.getByRole('button', { name: 'Начать без аккаунта' });
      if (await start.isVisible({ timeout: 5000 }).catch(() => false)) await start.click();
      for (const label of ['Сначала посмотреть демо', 'Вернуться к текущей игре', 'Настроить позже']) {
        const fallback = page.getByRole('button', { name: label, exact: true });
        if (await fallback.isVisible({ timeout: 500 }).catch(() => false)) { await fallback.click(); break; }
      }
      if (!(await home.isVisible().catch(() => false))) {
        const homeButton = page.locator('.sidebar, .pyl-tabbar').getByRole('button', { name: /^Главная/ }).first();
        if (await homeButton.count()) await homeButton.click();
      }
      await home.waitFor({ state: 'attached' });
    };
    await page.goto(url);
    await enter();
    const tiles = await page.locator('.dashboard-header').locator(
      ':is(.dashboard-clock, .dashboard-date, .dashboard-search, .home-weather, .dashboard-metric, .dashboard-profile, .dashboard-theme .pyl-theme):visible',
    ).evaluateAll(elements => elements.map(element => {
      const { top, left, right, height } = element.getBoundingClientRect();
      return { top, left, right, height };
    }));
    const mobile = width <= 760;
    assert.equal(tiles.length, mobile ? 5 : 7);
    assert.ok(tiles.every(tile => tile.height === (mobile ? 44 : 52) && tile.left >= 0 && tile.right <= width + 1), `Размеры плиток верхней панели (${width}px)`);
    const rows = [...new Set(tiles.map(tile => tile.top))].sort((a, b) => a - b);
    if (width >= 1280) assert.equal(rows.length, 1);
    const intro = page.locator('.home-mobile-intro');
    const nav = page.getByRole('navigation', { name: 'Быстрый доступ' });
    assert.equal(await intro.isVisible(), mobile);
    if (mobile) {
      assert.equal(rows.length, 3);
      assert.deepEqual(rows.slice(1).map((top, i) => top - rows[i]), [50, 50]);
      assert.equal(await intro.locator('h2').innerText(), 'Добрый день, Тест главной! 👋');
      assert.equal(await intro.locator('time').getAttribute('dateTime'), today);
      assert.ok((await intro.locator('time').innerText()).toLowerCase().includes(new Intl.DateTimeFormat('ru-RU', { weekday: 'long', timeZone: 'Europe/Moscow' }).format(dayAtNoon)));
      await intro.getByRole('button', { name: 'Задачи, выполнено 1 из 2' }).waitFor();
      await intro.getByRole('button', { name: 'Привычки, выполнено 1 из 2' }).waitFor();
      // Прогресс дня сверху включает обе запланированные задачи; счётчик меню — только открытую.
      const tasksTile = nav.getByRole('button', { name: 'Мои задачи, на сегодня осталось 1', exact: true });
      assert.equal(await tasksTile.locator('.pyl-tab-badge').innerText(), '1', 'завершённая и отменённая задачи не входят в счётчик меню');
    }
    if (width === 390) {
      const quote = await intro.locator('p').innerText();
      await page.clock.setFixedTime(new Date(`${today}T18:00:00+03:00`));
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await intro.getByRole('heading', { name: 'Добрый вечер, Тест главной! 🌙' }).waitFor();
      assert.equal(await intro.locator('p').innerText(), quote);
      await page.clock.setFixedTime(tomorrowAtNoon);
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.waitForFunction(text => document.querySelector('.home-mobile-intro p')?.textContent !== text, quote);
      await nav.getByRole('button', { name: 'Мои задачи, на сегодня осталось 1', exact: true }).waitFor();
      await page.clock.setFixedTime(new Date(tomorrowAtNoon.getTime() + 86400000));
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      const emptyTasksTile = nav.getByRole('button', { name: 'Мои задачи', exact: true });
      await emptyTasksTile.waitFor();
      assert.equal(await emptyTasksTile.locator('.pyl-tab-badge').count(), 0);
      await page.clock.setFixedTime(dayAtNoon);
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

      await intro.getByRole('button', { name: 'Привычки, выполнено 1 из 2' }).click();
      await page.getByRole('img', { name: 'Сегодня выполнено 1 из 2' }).waitFor();
      await nav.getByRole('button', { name: 'Главная', exact: true }).click();
      await intro.getByRole('button', { name: 'Задачи, выполнено 1 из 2' }).click();
      await page.locator('main.screen-tasks').waitFor();
      await nav.getByRole('button', { name: 'Главная', exact: true }).click();
      const homeY = await page.evaluate(() => { window.scrollTo({ top: 420, behavior: 'instant' }); return window.scrollY; });
      assert.ok(homeY > 0);
      await nav.getByRole('button', { name: 'Проекты', exact: true }).click();
      await page.getByRole('combobox', { name: 'Сфера проекта' }).waitFor();
      const habitsY = await page.evaluate(() => { window.scrollTo({ top: 155, behavior: 'instant' }); return window.scrollY; });
      assert.ok(habitsY > 0);
      await nav.getByRole('button', { name: 'Главная', exact: true }).click();
      await page.waitForFunction(top => Math.abs(window.scrollY - top) <= 1, homeY);
      await nav.getByRole('button', { name: 'Проекты', exact: true }).click();
      await page.waitForFunction(top => Math.abs(window.scrollY - top) <= 1, habitsY);
      await nav.getByRole('button', { name: 'Главная', exact: true }).click();
    }
    assert.equal(await page.locator('.home-focus, .home-player, .home-spheres, .home-main-goal, .home-reward, .home-schedule, .home-habits').count(), 0);
    assert.equal(await page.locator('.account-bar').count(), 0, 'Панели аккаунта нет на главной');
    assert.equal(await page.locator('.home-today, .home-streak').count(), 2);
    await page.locator(".home-today .quest-info-open").first().click();
    await page.locator(".twin").getByRole("button", { name: "Закрыть", exact: true }).click();
    await page.locator(".home-today").waitFor();
    assert.equal(await page.locator('.hys-sphere-row').count(), 12);
    assert.equal(await page.locator('.peak-focus-switch button:not(.is-empty)').count(), 3);
    assert.equal(await page.locator('.peak-card-photo').count(), 1, 'В карточке показана обложка проекта');
    assert.ok(await page.locator('.peak-card-photo').evaluate(image => image.complete && image.naturalWidth > 0), 'Обложка проекта загружена');
    assert.equal(await page.locator('.peak-card').count(), 1, 'Подробная карточка находится внутри hero');
    assert.equal(await page.locator('.peak-card-time').count(), 1);
    assert.equal(await page.locator('.peak-card-tasks').count(), 1);
    assert.match(await page.locator('.peak-card-time-track').getAttribute('aria-valuenow'), /^\d+$/);
    assert.match(await page.locator('.peak-card-task-track').getAttribute('aria-valuenow'), /^\d+$/);
    const layout = await page.locator('.peak-stage').evaluate(stage => {
      const bounds = stage.getBoundingClientRect();
      const card = stage.querySelector('.peak-card').getBoundingClientRect();
      const main = document.querySelector('main.screen-home').getBoundingClientRect();
      const mainWrap = document.querySelector('.main-wrap').getBoundingClientRect();
      const peakCard = stage.querySelector('.peak-card');
      return { stageLeft: bounds.left, stageRight: bounds.right, stageTop: bounds.top, stageBottom: bounds.bottom, stageWidth: bounds.width, stageHeight: bounds.height, cardLeft: card.left, cardRight: card.right, cardTop: card.top, cardBottom: card.bottom, cardHeight: card.height, cardContentHeight: peakCard.scrollHeight, cardClientHeight: peakCard.clientHeight, bannerWidth: stage.parentElement.getBoundingClientRect().width, mainWidth: main.width, mainWrapWidth: mainWrap.width };
    });
    assert.ok(layout.cardContentHeight <= layout.cardClientHeight, `Содержимое карточки не обрезается (${width}px; ${layout.cardContentHeight}/${layout.cardClientHeight}px)`);
    if (layout.bannerWidth > 700) {
      assert.ok(layout.cardLeft > layout.stageLeft + layout.stageWidth * .5, 'Новый блок встроен справа от большого фонового hero');
      assert.ok(layout.cardBottom > layout.stageTop + layout.stageHeight * .5 && layout.cardBottom <= layout.stageBottom + 1, 'Новый блок расположен внизу внутри hero');
      assert.ok(layout.cardRight <= layout.stageRight + 1, 'Карточка не выходит за границы hero');
      assert.ok(Math.abs(layout.mainWidth - layout.mainWrapWidth) <= 1, 'Главная использует всю доступную ширину веб-контента');
    } else {
      assert.ok(layout.cardTop > layout.stageTop + layout.stageHeight * .3, 'При узкой фактической области карточка расположена ниже заголовка hero');
      assert.ok(layout.cardRight <= layout.stageRight + 1, 'Карточка не выходит за границы мобильного hero');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'Встроенная карточка не создаёт горизонтальную прокрутку');
    }
    if (width <= 760) {
      const projectSwitch = page.locator('.peak-focus-switch');
      await projectSwitch.scrollIntoViewIfNeeded();
      const reachable = await page.evaluate(() => {
        const selector = document.querySelector('.peak-focus-switch').getBoundingClientRect();
        const nav = document.querySelector('.pyl-tabbar').getBoundingClientRect();
        if (selector.bottom > nav.top) window.scrollBy(0, selector.bottom - nav.top + 12);
        const finalSelector = document.querySelector('.peak-focus-switch').getBoundingClientRect();
        return { selectorBottom: finalSelector.bottom, navTop: nav.top };
      });
      assert.ok(reachable.selectorBottom <= reachable.navTop, `Нижний переключатель проектов доступен над mobile nav (${width}px)`);
    }
    const geometryBeforeSwitch = await page.locator('.peak-stage, .peak-card').evaluateAll(([stage, card]) => {
      const a = stage.getBoundingClientRect(), b = card.getBoundingClientRect();
      return [a.top + window.scrollY, a.height, b.top + window.scrollY, b.height];
    });
    const projectB = page.locator('.peak-focus-switch button:not(.is-empty)').nth(1);
    await page.getByRole('button', { name: 'Следующий проект' }).click();
    assert.equal(await page.locator('.peak-card-count').innerText(), '2 / 3');
    assert.match(await page.locator('.peak-card').innerText(), /Фокус Б/);
    await page.getByRole('button', { name: 'Предыдущий проект' }).click();
    assert.equal(await page.locator('.peak-card-count').innerText(), '1 / 3');
    await projectB.click();
    assert.match(await page.locator('.peak-card').innerText(), /Фокус Б/);
    assert.equal(await projectB.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.peak-card-count').innerText(), '2 / 3');
    assert.match(await page.locator('.peak-card-photo').getAttribute('src'), /^data:image\/png;base64/);
    const geometryAfterSwitch = await page.locator('.peak-stage, .peak-card').evaluateAll(([stage, card]) => {
      const a = stage.getBoundingClientRect(), b = card.getBoundingClientRect();
      return [a.top + window.scrollY, a.height, b.top + window.scrollY, b.height];
    });
    assert.deepEqual(geometryAfterSwitch, geometryBeforeSwitch, `Hero и карточка не меняют положение/высоту при выборе проекта (${width}px)`);
    await page.getByRole('link', { name: /Открыть этап/ }).click();
    await page.waitForURL(`**/#/goals/${ids[1]}/stages/${stageIds[ids[1]]}`);
    await page.locator('.ss-hero h2').filter({ hasText: 'Этап с очень длинным названием' }).waitFor();
    await page.locator('.gw-banner-tools summary').click();
    await page.getByRole('button', { name: 'Убрать из главных проектов месяца', exact: true }).click();
    await page.waitForFunction(id => !JSON.parse(localStorage.getItem('play-your-life-v1')).monthlyFocus.goalIds.includes(id), ids[1]);
    // После снятия третье место свободно, можно назначить другой проект.
    await page.evaluate(id => { location.hash = `/goals/${id}`; }, ids[3]);
    await page.locator('.gw-project-hero h2').filter({ hasText: 'Запасная цель' }).waitFor();
    await page.locator('.gw-banner-tools summary').click();
    await page.getByRole('button', { name: 'Сделать главным проектом месяца', exact: true }).click();
    await page.waitForFunction(id => JSON.parse(localStorage.getItem('play-your-life-v1')).monthlyFocus.goalIds.includes(id), ids[3]);
    await page.evaluate(id => { location.hash = `/goals/${id}`; }, ids[1]);
    await page.locator('.gw-project-hero h2').filter({ hasText: 'Фокус Б' }).waitFor();
    await page.locator('.gw-banner-tools summary').click();
    assert.equal(await page.getByRole('button', { name: 'Сделать главным проектом месяца', exact: true }).isDisabled(), true, 'Четвёртая цель запрещена');
    // Аккаунт только в профиле, после возврата сохраняется новый выбор.
    await page.evaluate(() => { location.hash = '#profile'; });
    await page.locator('.profile-account .account-bar').waitFor();
    assert.equal(await page.locator('.account-bar').count(), 1);
    await page.evaluate(() => { location.hash = ''; });
    await page.locator('.home-dashboard').waitFor();
    assert.equal(await page.locator('.account-bar').count(), 0);
    await page.evaluate(() => { location.hash = ''; window.dispatchEvent(new HashChangeEvent('hashchange')); });
    await page.locator('.home-dashboard').waitFor();
    await page.locator('.peak-focus-switch button:not(.is-empty)').first().click();
    await page.getByRole('link', { name: /Открыть этап/ }).click();
    await page.waitForURL(`**/#/goals/${ids[0]}/stages/${stageIds[ids[0]]}`);
    await page.locator('.ss-hero h2').filter({ hasText: 'Этап Фокус А' }).waitFor();
    for (const theme of ['light', 'dark']) {
      await page.evaluate(async theme => {
        const { setMenuTheme } = await import('/src/menuTheme.ts');
        setMenuTheme(theme);
      }, theme);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `Нет горизонтальной прокрутки ${width}px ${theme}`);
    }
    await page.evaluate(() => { location.hash = ''; });
    await page.locator('.home-dashboard').waitFor();
    await page.reload();
    await enter();
    assert.match(await page.locator('.peak-focus-switch').innerText(), /Запасная цель/);
    assert.equal(await page.locator('.peak-focus-switch button').filter({ hasText: 'Фокус Б' }).count(), 0);
    if (process.env.PYL_SCREENSHOT_DIR) await page.locator('.peak-stage').screenshot({ path: `${process.env.PYL_SCREENSHOT_DIR}/next-peak-${width}.png` });
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`Главная ${width}px: блоки, переключение, переход, меню, лимит, профиль, сохранение — OK`);
  }
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
