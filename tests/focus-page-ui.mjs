import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { newAccountGame } from '../src/accountGame.ts';
import { saveCustomQuest } from '../src/personalQuests.ts';

const url = 'http://127.0.0.1:5198/';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5198', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  let ready = false;
  for (const deadline = Date.now() + 30000; Date.now() < deadline && server.exitCode === null;) {
    try { ready = (await fetch(url, { signal: AbortSignal.timeout(1000) })).ok; } catch { /* Vite starts */ }
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.ok(ready);
  await mkdir('work/focus-page', { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined, args: ['--no-sandbox','--disable-dev-shm-usage'] });
  for (const width of [1440,390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Europe/Moscow' });
    await context.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    let game = newAccountGame('Проверка');
    game.profile.onboardingComplete = true;
    game = saveCustomQuest(game,{name:'Тестовая задача фокуса',sphere:'growth',difficulty:'Micro'},'local');
    await context.addInitScript(s => { if (!localStorage.getItem('play-your-life-v1')) localStorage.setItem('play-your-life-v1',s); },JSON.stringify(game));
    const page = await context.newPage();
    await page.goto(url+'#focus');
    const guest = page.getByRole('button',{name:'Начать без аккаунта'});
    const focus = page.locator('.glass-focus');
    await guest.or(focus).first().waitFor();
    if (await guest.isVisible()) await guest.click();
    await focus.waitFor();
    await focus.getByRole('button',{name:'Добавить интервал'}).click();
    await page.getByLabel('Часы',{exact:true}).fill('0');
    await page.getByLabel('Минуты',{exact:true}).fill('35');
    await page.getByRole('button',{name:'Добавить в быстрый доступ'}).click();
    await focus.getByRole('button',{name:'35 мин'}).waitFor();
    assert.equal(await focus.getByRole('timer').textContent(),'35:00');
    await focus.getByRole('button',{name:'Начать фокус'}).click();
    await focus.getByRole('button',{name:'Пауза',exact:true}).click();
    await focus.getByRole('button',{name:'Продолжить',exact:true}).waitFor();
    page.once('dialog',d=>d.accept());
    await focus.getByRole('button',{name:'Отменить без учёта'}).click();
    await focus.getByRole('button',{name:'Секундомер',exact:true}).click();
    assert.equal(await focus.getByRole('timer').textContent(),'00:00');
    await focus.getByRole('button',{name:'Помодоро',exact:true}).click();
    assert.ok(await focus.evaluate(el=>el.scrollWidth <= el.clientWidth+1),'Горизонтальный выход за экран');
    await page.screenshot({path:'work/focus-page/'+width+'.png',fullPage:true});
    await context.close();
  }
} finally { await browser?.close(); server.kill(); }
