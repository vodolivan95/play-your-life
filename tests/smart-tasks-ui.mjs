import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { newAccountGame } from '../src/accountGame.ts';
import { saveCustomQuest } from '../src/personalQuests.ts';

const url = 'http://127.0.0.1:5186/';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5186', '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  let ready = false;
  for (let i = 0; i < 180 && server.exitCode === null; i++) {
    try { if ((await fetch(url)).ok) { ready = true; break; } } catch { /* Starting */ }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.ok(ready);
  await mkdir('work/smart-tasks', { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  for (const width of [412, 320, 1366]) {
    const mobile = width < 500;
    const page = await browser.newPage({ viewport: { width, height: width === 320 ? 640 : 883 }, isMobile: mobile, hasTouch: mobile, timezoneId: 'Europe/Moscow' });
    page.setDefaultTimeout(18000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    let seed = newAccountGame('Проверка');
    seed.profile.onboardingComplete = true;
    seed.taskLabels = [{id:'work', name:'Работа'}];
    seed.quests = [];
    seed = saveCustomQuest(seed, {name:'Записаться к врачу', sphere:'tasks', difficulty:'Simple'}, 'local');
    await page.addInitScript(game => {
      if (!localStorage.getItem('play-your-life-v1')) localStorage.setItem('play-your-life-v1', JSON.stringify(game));
    }, seed);
    const button = (where, name) => where.getByRole('button', {name, exact:true});
    const signIn = async () => {
      await page.goto(url);
      await button(page, 'Начать без аккаунта').click();
    };
    const list = page.locator('.gtl-smart');
    const openList = async () => {
      await page.locator(mobile ? '.pyl-tabbar' : '.sidebar').getByRole('button', {name:/^Мои задачи/}).click();
      await button(page.locator('.pyl-quest-modes'), 'Список').click();
      await list.waitFor();
    };
    const fits = async locator => assert.ok(await locator.evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
      el.getBoundingClientRect().right <= innerWidth + 1 && el.getBoundingClientRect().left >= -1), 'width ' + width);
    await signIn();
    await button(page,'Быстрая задача').first().click();
    const quick = page.locator('.quick-task-form');
    await quick.getByLabel('Название задачи').fill('Созвон завтра с 9:15 до 11:00 за 15 мин !! на 15 мин #Работа');
    await quick.getByText('Созвон', {exact:true}).waitFor();
    await button(quick,'Оставить всё в названии').click();
    assert.equal(await quick.locator('.quick-preview').count(),0);
    await button(quick,'Распознать параметры').click();
    await fits(quick);
    await page.screenshot({path:'work/smart-tasks/quick-' + width + '.png'});
    await button(quick,'Сохранить').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('play-your-life-v1')).quests.length === 2);
    const q = await page.evaluate(() => JSON.parse(localStorage.getItem('play-your-life-v1')).quests.at(-1));
    assert.equal(q.name, 'Созвон');
    assert.equal(q.priority,'high');
    assert.equal(q.labelId,'work');
    assert.equal(q.estimateMinutes,15);
    assert.ok(q.startsAt.endsWith('09:15') && q.dueAt.endsWith('11:00'));
    assert.deepEqual(q.details.reminders,[15]);
    await openList();
    const filters = list.locator('.smart-list');
    await button(filters,'Фильтры').click();
    await filters.getByLabel('Период').selectOption('week');
    await filters.getByLabel('Метка').selectOption('work');
    await filters.getByLabel('Напоминание').selectOption('yes');
    await filters.getByLabel('Название умного списка').fill('Работа на неделю');
    await button(filters,'Сохранить').click();
    await button(filters,'Работа на неделю').waitFor();
    await fits(filters);
    await fits(list);
    await filters.scrollIntoViewIfNeeded();
    await page.screenshot({path:'work/smart-tasks/list-' + width + '.png'});
    assert.equal(await list.locator('.gtl-row').count(),1);
    await button(list,'Выбрать несколько').click();
    await button(list,'Выбрать все найденные').click();
    await button(list,'Перенести (1)').waitFor();
    await button(filters,'Сбросить').click();
    assert.equal(await list.locator('.gtl-row').count(),2);
    assert.equal(await button(list,'Перенести (1)').count(),0);
    await button(page.locator('.pyl-quest-modes'),'Задачи на сегодня').click();
    await button(page.locator('.pyl-quest-modes'),'Список').click();
    await button(filters,'Работа на неделю').click();
    assert.equal(await list.locator('.gtl-row').count(),1);
    await list.locator('.gtl-row').getByText('Созвон',{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('Quick input and saved filters OK at',width);
  }
} finally { await browser?.close(); server.kill(); }
