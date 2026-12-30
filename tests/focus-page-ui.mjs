import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { newAccountGame } from '../src/accountGame.ts';
import { saveCustomQuest } from '../src/personalQuests.ts';

const android = process.env.VITE_ANDROID_APP === 'true';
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
  for (const width of android ? [390,320,360,412,844] : [390,1440,1280,768,430,360,320]) {
    const context = await browser.newContext({ isMobile:android, hasTouch:android, viewport: { width, height: width===320 ? 568 : width===1280 ? 800 : 900 }, timezoneId: 'Europe/Moscow' });
    await context.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    let game = newAccountGame('Проверка');
    game.profile.onboardingComplete = true;
    game = saveCustomQuest(game,{name:'Тестовая задача фокуса',sphere:'growth',difficulty:'Micro'},'local');
    game.goals.push({id:'goal1',name:'Английский для путешествий',sphere:'growth',current:0,target:100,created:'2026-01-01',reward:0,rewarded:false,
      stages:[{id:'stage1',name:'Разговорная практика'}]});
    Object.assign(game.quests[0],{goalId:'goal1',stageId:'stage1',name:width===320 ? 'ДлинноеНазвание'.repeat(7) : 'Подготовить диалог для занятия'});
    game.goals.push({...game.goals[0],id:'health1',sphere:'health',name:'Здоровый сон',
      stages:[{id:'one',name:'План'},{id:'two',name:'Режим'}]},
      {...game.goals[0],id:'health2',sphere:'health',name:'Питание',stages:[]});
    for (const [id,goalId,stageId] of [['Сон','health1','one'],['Отдых','health1','two'],['Свет','health1'],['Вода','health2'],['Зарядка']]) {
      game.quests.push({id,name:id,goalId,stageId,sphere:'health',xp:5,difficulty:'Simple',done:false});
    }
    await context.addInitScript(s => { if (!localStorage.getItem('play-your-life-v1')) localStorage.setItem('play-your-life-v1',s); },JSON.stringify(game));
    const page = await context.newPage();
    if (width===390) {
      await page.clock.install();
      await page.addInitScript(()=>localStorage.setItem('play-your-life-home-theme','light'));
    }
    await page.goto(url+'#focus');
    const guest = page.getByRole('button',{name:'Начать без аккаунта'});
    const focus = page.locator('.glass-focus');
    await guest.or(focus).first().waitFor();
    if (await guest.isVisible()) await guest.click();
    await focus.waitFor();
    assert.ok(await focus.evaluate(el=>el.scrollWidth <= el.clientWidth+1),'Горизонтальный выход за экран');
    if (android) {
      assert.ok(await focus.evaluate(el=>el.classList.contains('gf-android')), 'Android timer design');
      assert.equal(await focus.getByRole('timer').textContent(),'25:00');
      assert.ok(await focus.locator('.gf-clock img').evaluate(img=>img.getAttribute('src').includes('/brand/emblem-')), 'Original emblem');
      assert.equal(await focus.locator('.gf-rim-marker').count(),0);
      assert.ok(await focus.locator('.gf-dial').evaluate(el=>el.getBoundingClientRect().width <= el.closest('.gf-timer').getBoundingClientRect().width + 1));
    }
    const ring = focus.locator('.gf-progress-ring');
    const dialPercent = async () => Number((await ring.getAttribute('stroke-dasharray')).split(' ')[0]);
    const waitForPercent = (value, tolerance = 0) => page.waitForFunction(({ value, tolerance }) => Math.abs(Number(document.querySelector('.gf-progress-ring').getAttribute('stroke-dasharray').split(' ')[0]) - value) <= tolerance, { value, tolerance });
    assert.equal(await dialPercent(), 0, 'Кольцо пустое до старта');
    assert.equal(await ring.getAttribute('stroke-opacity'), '0');
    assert.equal(await focus.locator('.gf-dial').evaluate(el=>getComputedStyle(el).boxShadow), 'none');
    assert.equal(await focus.locator('.gf-dial svg').evaluate(el=>getComputedStyle(el).filter), 'none');
    assert.equal(await ring.evaluate(el=>getComputedStyle(el).strokeWidth), '16px');
    await focus.locator('.gf-links button').nth(2).waitFor();
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.querySelectorAll('.glass-focus img')].map(img=>img.decode().catch(()=>{}))); });
    assert.ok(await focus.evaluate(el=>el.scrollWidth <= el.clientWidth+1));
    await page.screenshot({path:'work/focus-page/'+(android?'android-':'')+width+'.png',fullPage:true});
    if (width===1440) {
      assert.equal(await focus.evaluate(el=>getComputedStyle(el).colorScheme),'dark');
      const dashboardLight = page.locator('.dashboard-theme .pyl-theme button').nth(1);
      if (await dashboardLight.count()) {
        await dashboardLight.click();
      } else {
        const moreButton = page.getByRole('button', { name: 'Ещё', exact: true });
        if (await moreButton.count()) await moreButton.click();
        const lightTheme = page.locator('.pyl-more-theme-inline .pyl-theme button').nth(1);
        if (await lightTheme.count()) await lightTheme.click();
        else await page.locator('.pyl-theme button').nth(1).click();
      }
      await page.screenshot({path:'work/focus-page/light-1440.png',fullPage:true});
    }
    if (width===390 || width===1440) {
      assert.equal(await focus.evaluate(el=>getComputedStyle(el).colorScheme),'light');
      assert.equal(await focus.locator('.gf-clock').evaluate(el=>getComputedStyle(el).color),'rgb(19, 46, 82)');
    }
    if (width===390) {
      await focus.locator('.gf-history').scrollIntoViewIfNeeded();
      assert.ok(await focus.locator('.gf-history').evaluate(el=>el.getBoundingClientRect().bottom <= document.querySelector('.pyl-tabbar').getBoundingClientRect().top));
      await page.screenshot({path:'work/focus-page/'+(android?'android-':'')+'history.png'});
    }
    if (width===390 || width===1440) {
      const field = name=>focus.getByRole('combobox',{name,exact:true});
      const options = name=>field(name).locator('option').allTextContents();
      const taskName = 'Задача для фокуса';
      assert.deepEqual(await options('Проект'),['Английский для путешествий','Без проекта']);
      await field('Сфера').selectOption('health');
      assert.deepEqual(await options('Проект'),['Здоровый сон','Питание','Без проекта']);
      assert.deepEqual(await options('Этап'),['План','Режим','Без этапа']);
      assert.deepEqual(await options(taskName),['Сон']);
      await focus.getByRole('button',{name:'Найти задачу'}).click();
      await focus.getByLabel('Поиск задачи').fill('Отдых');
      assert.deepEqual(await options(taskName),['Нет совпадений']);
      assert.ok(await focus.locator('.gf-start').isDisabled());
      await field('Этап').selectOption('two');
      assert.equal(await focus.getByLabel('Поиск задачи').count(),0);
      assert.deepEqual(await options(taskName),['Отдых']);
      await field('Этап').selectOption('');
      assert.deepEqual(await options(taskName),['Свет']);
      await field('Проект').selectOption('health2');
      assert.deepEqual(await options('Этап'),['Без этапа']);
      assert.deepEqual(await options(taskName),['Вода']);
      await field('Проект').selectOption('');
      assert.deepEqual(await options(taskName),['Зарядка']);
      await field('Сфера').selectOption('sport');
      assert.ok(await focus.locator('.gf-start').isDisabled());
      await field('Сфера').selectOption('growth');
    }
    if (width===768) {
      await focus.locator('.gf-links button').nth(2).click();
      await page.waitForURL('**/#/goals/goal1/stages/stage1');
    }
    if (![390,1440].includes(width)) { await context.close(); continue; }
    await focus.getByRole('button',{name:'Добавить интервал'}).click();
    assert.equal(await focus.locator('.gf-dialog').evaluate(el=>getComputedStyle(el).colorScheme),'light');
    await page.getByLabel('Часы',{exact:true}).fill('0');
    await page.getByLabel('Минуты',{exact:true}).fill('35');
    await page.getByRole('button',{name:'Добавить в быстрый доступ'}).click();
    await focus.getByRole('button',{name:'35 мин'}).waitFor();
    assert.equal(await focus.getByRole('timer').textContent(),'35:00');
    await focus.getByRole('button',{name:'Начать фокус'}).click();
    assert.equal(await focus.locator('.gf-task select:disabled').count(),4);
    if (width===390) {
      await page.clock.fastForward(5 * 60 * 1000);
      await waitForPercent(100 * 5 / 35, 0.19);
      assert.ok(Math.abs(await dialPercent() - 100 * 5 / 35) < 0.2, '5 из 35 минут');
    }
    await focus.getByRole('button',{name:'Пауза',exact:true}).click();
    await focus.getByRole('button',{name:'Продолжить',exact:true}).waitFor();
    if (width===390) {
      const pausedPercent = await dialPercent();
      await page.clock.fastForward(60000);
      assert.equal(await dialPercent(), pausedPercent, 'Пауза фиксирует заполнение');
      await focus.getByRole('button',{name:'Продолжить',exact:true}).click();
      await page.clock.fastForward(5 * 60 * 1000);
      await waitForPercent(100 * 10 / 35, 0.19);
      assert.ok(Math.abs(await dialPercent() - 100 * 10 / 35) < 0.2, 'Продолжение учитывает рабочее время');
      await page.clock.fastForward(26 * 60 * 1000);
      await waitForPercent(100);
      assert.equal(await dialPercent(), 100, 'Полный оборот после окончания выбранного интервала');
    }
    page.once('dialog',d=>d.accept());
    await focus.getByRole('button',{name:'Отменить без учёта'}).click();
    await waitForPercent(0);
    assert.equal(await dialPercent(), 0, 'Сброс очищает кольцо');
    await focus.getByRole('button',{name:'Секундомер',exact:true}).click();
    assert.equal(await focus.getByRole('timer').textContent(),'00:00');
    await focus.getByRole('button',{name:'Помодоро',exact:true}).click();
    assert.ok(await focus.evaluate(el=>el.scrollWidth <= el.clientWidth+1),'Горизонтальный выход за экран');
    if (width===390) {
      const click = name => focus.getByRole('button',{name,exact:true}).click();
      await click('Задача');
      await page.getByPlaceholder('Созвон завтра в 10:30').fill('Отчёт по проекту');
      await page.locator('.quick-task-actions button[type=submit]').click();
      await focus.locator('option:checked').filter({hasText:'Отчёт по проекту'}).waitFor({state:'attached'});
      const created = await page.evaluate(()=>JSON.parse(localStorage.getItem('play-your-life-v1')).quests.find(q=>q.name==='Отчёт по проекту'));
      assert.deepEqual([created.sphere,created.goalId,created.stageId],['growth','goal1','stage1']);
      await click('Найти задачу');
      await focus.getByLabel('Поиск задачи').fill('диалог');
      assert.equal(await focus.locator('#gf-task-select option').count(),1);
      await click('Найти задачу');
      await click('Настройки фокуса');
      await focus.getByLabel('Автопереход на отдых и работу').check();
      await focus.getByLabel('Циклы',{exact:true}).fill('2');
      await focus.getByLabel('Короткий перерыв, мин').fill('1');
      await focus.getByLabel('Интервал 1, мин').fill('1');
      await click('Сохранить');
      await click('1 мин');
      await click('Начать фокус');
      await page.clock.fastForward(62000);
      await focus.getByText('Время перерыва').waitFor();
      await click('Пауза');
      await page.reload();
      await guest.or(focus).first().waitFor();
      if (await guest.isVisible()) await guest.click();
      await click('Продолжить');
      await page.clock.fastForward(62000);
      await focus.getByText('2 из 2').waitFor();
      await focus.getByRole('button',{name:'Пауза',exact:true}).waitFor();
      assert.equal(await focus.locator('tbody tr').count(),1);
      await focus.getByText('Фильтры истории').click();
      await focus.getByLabel('Фильтр истории').selectOption('interrupted');
      assert.equal(await focus.locator('tbody tr').count(),0);
      await page.clock.fastForward(62000);
      await focus.getByText('Время перерыва').waitFor();
      assert.match(await focus.getByRole('timer').textContent(),/^(15:00|14:5[0-9])$/);
      await focus.getByLabel('Фильтр истории').selectOption('completed');
      assert.equal(await focus.locator('tbody tr').count(),2);
      await focus.getByLabel('Период').selectOption('year');
      await focus.getByText('Статистика за период').click();
      await focus.getByText('По сферам').click();
      assert.ok(await focus.evaluate(el=>el.scrollWidth <= el.clientWidth+1));
    }
    await context.close();
  }
} finally { await browser?.close(); server.kill(); }
