import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';

await mkdir('work', { recursive: true });
const html = await readFile('dist/index.html', 'utf8');
const iconPath = html.match(/href="([^"?]+)favicon\.ico"/)[1];
const basePath = iconPath.slice(0, iconPath.indexOf('brand/'));
const origin = 'http://127.0.0.1:5175';
const home = new URL(basePath, origin).href;
async function artwork(page, selector) {
  const logos = page.locator(selector);
  assert.ok(await logos.count() > 0);
  for (const logo of await logos.all()) {
    const data = await logo.evaluate(async img => {
      await img.decode();
      const style = getComputedStyle(img);
      return { src: img.src, loaded: img.complete && img.naturalWidth > 0, fit: style.objectFit, mask: style.maskImage };
    });
    assert.equal(data.loaded, true);
    assert.equal(data.fit, 'contain');
    assert.equal(data.mask, 'none');
    assert.ok(data.src.startsWith(new URL(iconPath, origin).href));
  }
}
async function cityArtwork(page, selector, width, height) {
  await page.locator(selector).scrollIntoViewIfNeeded();
  const data = await page.locator(selector).evaluate(async img => {
    await img.decode();
    return { width:img.naturalWidth, height:img.naturalHeight, src:img.src };
  });
  assert.equal(data.width, width);
  assert.equal(data.height, height);
  assert.ok(data.src.startsWith(new URL(basePath + 'assets/', origin).href));
}
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '5175', '--strictPort'], { env: { ...process.env, VITE_BASE_PATH: basePath } });
let browser;
try {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(home)).ok) break; } catch { /* Server starting. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  for (const [width, height] of [[320,900], [390,900], [844,390], [768,900], [1366,768], [1440,900], [1440,700], [1440,600], [1920,1080]]) {
    const suffix = `${width}${height < 900 ? `-h${height}` : ''}`;
    const landscapePhone = width === 844;
    const mobile = width < 600 || landscapePhone;
    const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
    const safeArea = landscapePhone ? { top: 0, bottom: 24, left: 46, right: 46 }
      : { top: width === 320 ? 32 : 0, bottom: width === 320 ? 40 : 0, left: 0, right: 0 };
    if (mobile) {
      const session = await page.context().newCDPSession(page);
      await session.send('Emulation.setSafeAreaInsetsOverride', { insets: safeArea });
    }
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(home);
    await page.locator('.account-brand img').waitFor();
    assert.equal(await page.title(), 'PLAY YOUR LIFE 2.0');
    assert.equal(await page.locator('meta[name="description"]').getAttribute('content'), 'PLAY YOUR LIFE — игровая система развития жизни, проектов, привычек и достижений.');
    assert.equal(await page.locator('meta[name="theme-color"]').getAttribute('content'), '#070d20', 'По умолчанию тёмная тема');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    const logo = await page.locator('.account-brand img').evaluate(img => ({ loaded: img.complete && img.naturalWidth === 96, fit: getComputedStyle(img).objectFit, square: img.clientWidth === img.clientHeight }));
    assert.deepEqual(logo, { loaded: true, fit: 'contain', square: true });
    await artwork(page, '.account-brand .brand-logo');
    const favicon = await page.request.get(new URL(iconPath + 'favicon.ico', origin).href);
    assert.equal(favicon.ok(), true);
    const ico = await favicon.body();
    assert.equal(ico.readUInt16LE(2), 1);
    assert.equal(ico.readUInt16LE(4), 3);
    assert.deepEqual([ico[6], ico[22], ico[38]], [16, 32, 48]);
    for (const [selector, size] of [['link[rel="icon"][sizes="16x16"]',16], ['link[rel="icon"][sizes="32x32"]',32], ['link[rel="icon"][sizes="48x48"]',48], ['link[rel="icon"][sizes="192x192"]',192], ['link[rel="apple-touch-icon"]',180]]) {
      const href = await page.locator(selector).getAttribute('href');
      assert.equal(await page.evaluate(async ({href,size}) => { const img = new Image(); img.src = href; await img.decode(); return img.naturalWidth === size && img.naturalHeight === size; }, {href,size}), true);
    }
    const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
    const manifest = await (await page.request.get(new URL(manifestHref, page.url()).href)).json();
    assert.equal(manifest.name, 'PLAY YOUR LIFE 2.0');
    assert.equal(manifest.short_name, 'PLAY YOUR LIFE 2.0');
    assert.equal(manifest.display, 'standalone');
    assert.equal(new URL(manifest.id, new URL(manifestHref, page.url())).href, home);
    assert.equal(new URL(manifest.start_url, new URL(manifestHref, page.url())).href, home);
    assert.equal(new URL(manifest.scope, new URL(manifestHref, page.url())).href, home);
    for (const icon of manifest.icons) {
      const url = new URL(icon.src, new URL(manifestHref, page.url())).href;
      const [size] = icon.sizes.split('x').map(Number);
      assert.equal(await page.evaluate(async ({url,size}) => { const img = new Image(); img.src = url; await img.decode(); return img.naturalWidth === size && img.naturalHeight === size; }, {url,size}), true);
      assert.ok(url.startsWith(new URL(iconPath, origin).href));
    }
    await page.getByRole('button', { name: 'Регистрация', exact: true }).click();
    await page.getByRole('heading', { name: 'Зарегистрироваться', exact: true }).waitFor();
    assert.equal(await page.locator('.account-brand').isVisible(), true);
    await page.getByRole('button', { name: 'Вход', exact: true }).click();
    await page.getByRole('button', { name: 'Забыли пароль?' }).click();
    await page.getByRole('heading', { name: 'Восстановить пароль', exact: true }).waitFor();
    assert.equal(await page.locator('.account-brand').isVisible(), true);
    await page.reload();
    await page.locator('.account-brand').waitFor();
    await page.screenshot({ path: `work/logo-${suffix}.png`, fullPage: true });
    await page.getByRole('button', { name: 'Начать без аккаунта' }).click();
    await page.locator('.app-shell').waitFor();
    const demo = page.getByRole('button', { name: 'Сначала посмотреть демо', exact: true });
    if (await demo.isVisible()) await demo.click();
    const progress = await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('play-your-life-v1'));
      return JSON.stringify({ goals:state.goals, quests:state.quests, xp:state.xp, coins:state.coins });
    });
    if (!mobile) {
      if (height >= 880) {
        await page.addStyleTag({ content:'.mfm-pan, .mfm-car, .mfm-boat, .mfm-bird { animation:none !important; }' });
        await cityArtwork(page, '.pyl-city-card .mfm-pan', 1200, 675);
        assert.equal(await page.locator('.pyl-city-card').isVisible(), true);
      } else {
        assert.equal(await page.locator('.pyl-city-card').isVisible(), false);
      }
      assert.equal(await page.locator('.sidebar .play-wordmark').count(), 1);
      assert.equal(await page.locator('.sidebar .pyl-player').count(), 0); // 0.87.1: карточка игрока — в верхнем баннере
      const buttons = page.locator('.sidebar .pyl-menu-nav .pyl-nav-item');
      const sidebar = page.locator('.sidebar.pyl-menu');
      const fit = await sidebar.evaluate(el => ({
        scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
        bottom: el.getBoundingClientRect().bottom,
      }));
      assert.ok(fit.scrollHeight <= fit.clientHeight + 1, `Sidebar must not scroll at ${width}×${height}: ${JSON.stringify(fit)}`);
      const last = await buttons.last().boundingBox();
      assert.ok(last && last.y + last.height <= fit.bottom + 1, 'Last menu item must remain visible');
      assert.equal(await buttons.count(), 17); // 0.87.0: + «База знаний»; 0.89.9: + «Заметки»; 0.91.0: + «Моё будущее»
      for (const [index, id] of ['home','spheres','goals','tasks','calendar','focus','quests','budget','tree','achievements','future','shop','city','statistics','knowledge','notes','profile'].entries()) {
        const button = buttons.nth(index);
        const box = await button.boundingBox();
        assert.ok(box.y >= 0 && box.y + box.height <= height && box.height >= 24, `${id} must fit the sidebar`);
        await button.click();
        await page.locator(`main.screen-${id}`).waitFor();
        assert.equal(await button.getAttribute('aria-current'), 'page');
      }
      await page.locator('.sidebar .pyl-brand').click();
      await page.locator('main.screen-home').waitFor();
      await page.screenshot({ path: `work/logo-menu-${suffix}.png`, fullPage: true });
      await page.locator('.sidebar').screenshot({ path: `work/logo-sidebar-${suffix}.png` });
    } else {
      // 0.90.8: карта города в подвале убрана — в подвале логотип, название, версия и дата обновления.
      assert.equal(await page.locator('.mobile-city-footer').count(), 0);
      await page.locator('.home-mobile-intro').waitFor();
      await page.screenshot({ path: `work/logo-mobile-home-${suffix}.png`, animations: 'disabled' });
      assert.match(await page.locator('main.screen-home .footer').innerText(), /PLAY YOUR LIFE 2\.0[\s\S]*Версия \d+\.\d+\.\d+[\s\S]*Последнее обновление/);
      assert.equal(await page.locator('.dashboard-header .dashboard-theme .pyl-theme button').count(), 2);
      const navButtons = page.locator('.pyl-tabbar-quick .pyl-tab');
      assert.equal(await navButtons.count(), 6);
      const cells = await navButtons.evaluateAll(buttons => buttons.map(button => {
        const {top, left, right, bottom, width, height} = button.getBoundingClientRect();
        return {top, left, right, bottom, width, height};
      }));
      assert.equal(new Set(cells.map(cell => cell.top)).size, landscapePhone ? 1 : 2);
      assert.equal(new Set(cells.map(cell => cell.left)).size, landscapePhone ? 6 : 3);
      assert.ok(cells.every(cell => Math.abs(cell.width - cells[0].width) < 1 && Math.abs(cell.height - cells[0].height) < 1), 'Все шесть кнопок одинакового размера');
      assert.ok(cells.every(cell => cell.width >= 44 && cell.height >= 44 && cell.left >= safeArea.left && cell.right <= width - safeArea.right && cell.bottom <= height - safeArea.bottom), 'Кнопки нижней панели внутри безопасной области');
      const shellTop = await page.locator('.app-shell').evaluate(shell => Number.parseFloat(getComputedStyle(shell).paddingTop));
      assert.equal(shellTop, safeArea.top, 'Приложение учитывает верхнюю системную область');
      const routes = ['home', 'tasks', 'goals', 'focus', 'budget'];
      const labels = ['Главная', 'Мои задачи', 'Проекты', 'Фокус', 'Финансы', 'Ещё'];
      assert.deepEqual(await navButtons.locator(':scope > span:last-child').allInnerTexts(), labels);
      const icons = await navButtons.locator('img').evaluateAll(async images => {
        console.log('LOGO_NAV_IMAGES', images.map(image => ({src: image.getAttribute('src'), currentSrc: image.currentSrc, complete: image.complete, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight})));
        await Promise.all(images.map(image => image.decode()));
        return images.map(image => image.naturalWidth);
      });
      assert.equal(icons.length, 6);
      assert.ok(icons.every(width => width > 0));
      assert.equal(await navButtons.first().evaluate(button => getComputedStyle(button).borderTopColor), 'rgb(255, 220, 128)', 'Текущий раздел выделен золотой рамкой');
      for (const [index, id] of routes.entries()) {
        const button = navButtons.nth(index);
        await button.click();
        await page.locator(`main.screen-${id}`).waitFor();
        assert.equal(await button.getAttribute('aria-current'), 'page');
        if (id === 'budget') {
          const financeTabs = page.getByRole('group', { name: 'Раздел финансов', exact: true });
          await financeTabs.waitFor();
          assert.deepEqual(await financeTabs.getByRole('button').allTextContents(), ['Обзор', 'Операции', 'Планы', 'Аналитика']);
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `Вкладки «Финансов» не растягивают экран ${width}px`);
        }
        if (id === 'quests') {
          await page.locator('.hb-head').waitFor();
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `«Привычки» не растягивают экран ${width}px`);
        }
      }
      const more = page.locator('.pyl-tabbar-quick').getByRole('button', { name: 'Ещё', exact: true });
      await more.click();
      const sheet = await page.locator('.pyl-more').boundingBox();
      assert.ok(sheet && sheet.y >= safeArea.top && sheet.y + sheet.height <= cells[0].top, 'Шторка открывается между системной строкой и нижним меню');
      // Five sections live in the quick bar; the remaining eleven are in More.
      assert.equal(await page.locator('.pyl-more .pyl-more-item').count(), 11);
      assert.deepEqual((await page.locator('.pyl-more .pyl-more-item').allInnerTexts()).map(s => s.trim()).sort(),
        ['Календарь','Сферы жизни','Город','Дерево навыков','Достижения','Магазин','Ключевые итоги','База знаний','Заметки','Привычки','Профиль'].sort());
      for (const [name, id] of [['Привычки', 'quests'], ['Сферы жизни', 'spheres'], ['Ключевые итоги', 'statistics'], ['База знаний', 'knowledge'], ['Город', 'city']]) {
        await page.locator('.pyl-more').getByRole('button', { name, exact:true }).click();
        await page.locator(`main.screen-${id}`).waitFor();
        assert.equal(await page.locator('.pyl-more').count(), 0);
        assert.equal(await more.getAttribute('aria-current'), 'page');
        if (id !== 'city') await more.click();
      }
      await page.locator('.pyl-tabbar').getByRole('button', { name:'Главная', exact:true }).click();
      await page.locator('main.screen-home').waitFor();
      await page.evaluate(async () => {
        await document.fonts.ready;
        document.documentElement.style.scrollBehavior = 'auto';
        document.scrollingElement.scrollTop = document.scrollingElement.scrollHeight;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      await page.locator('main.screen-home').evaluate(element => element.scrollIntoView({ block: 'end' }));
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const wordmark = await page.locator('main.screen-home .footer').boundingBox();
      const nav = await page.locator('.pyl-tabbar').boundingBox();
      assert.ok(
        wordmark && nav && wordmark.y + wordmark.height <= nav.y,
        `Fixed navigation must not cover the footer wordmark (wordmark=${JSON.stringify(wordmark)}, nav=${JSON.stringify(nav)})`,
      );
      await page.locator('main.screen-home .footer').screenshot({ path: `work/logo-menu-${suffix}.png` });
      await page.screenshot({ path:`work/logo-footer-screen-${suffix}.png` });
    }
    assert.equal(await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('play-your-life-v1'));
      return JSON.stringify({ goals:state.goals, quests:state.quests, xp:state.xp, coins:state.coins });
    }), progress, 'Navigation artwork must not alter game progress');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.goto(home + '#city');
    await page.reload();
    await page.getByRole('button', { name: 'Начать без аккаунта' }).click();
    await page.locator('.app-shell').waitFor();
    assert.deepEqual(errors, []);
    console.log(`${width}×${height}: login, icons, sidebar/footer, live navigation, unchanged progress and route reload OK`);
    await page.close();
  }
} catch (error) {
  console.log('::error::' + String(error?.message ?? error).slice(0, 1200).replace(/\n/g, '%0A'));
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
