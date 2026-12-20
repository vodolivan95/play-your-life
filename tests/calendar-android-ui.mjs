import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { newAccountGame } from '../src/accountGame.ts';

const url = 'http://127.0.0.1:5187/';
const server = spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5187','--strictPort'],{
  env:{...process.env,VITE_ANDROID_APP:'true'},stdio:'ignore',
});
const dir = 'work/calendar-views';
let browser, page;
try {
  await mkdir(dir,{recursive:true});
  for (let i=0;i<150;i++) {
    try { if ((await fetch(url)).ok) break; } catch { /* Vite is starting. */ }
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  browser = await chromium.launch({executablePath:process.env.LIFEGAME_CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
  for (const [width,height] of [[412,883],[320,640],[390,844]]) {
    page = await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,locale:'ru-RU',timezoneId:'Europe/Moscow'});
    page.setDefaultTimeout(30000);
    const errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    await page.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
    await page.clock.install({time:new Date('2026-12-20T10:18:00+03:00')});
    const game = newAccountGame('Проверка');
    game.profile.onboardingComplete=true;
    game.quests=[['Английский','english','20','09:00'],['Подготовить отчёт','career','20','11:30'],['Тренировка','sport','20','18:00'],['Бассейн','sport','15','10:00'],['Семья','family','19','17:00'],['Чтение','growth','17','19:00'],['Звонок','career','14','12:00'],['Прогулка','health','21','11:00'],['Звонок','career','21','11:30']].map(([name,sphere,d,h],i)=>({
      id:'test-'+i,name,sphere,dueAt:'2026-12-'+d+'T'+h,xp:5,difficulty:'Simple',done:false,
    }));
    game.quests.push({id:'extra',name:'Урок',sphere:'english',xp:5,difficulty:'Simple',done:false,estimateMinutes:30,priority:'high'});
    game.quests[1].notes='Разбор графиков';
    await page.addInitScript(({game,width})=>{
      localStorage.setItem('play-your-life-v1',JSON.stringify(game));
      localStorage.setItem('pyl-task-view:local','"calendar"');
      if (width===390) localStorage.setItem('play-your-life-home-theme','light');
    },{game,width});
    const button=(where,name)=>where.getByRole('button',{name,exact:true});
    const nav=page.locator('.pyl-tabbar');
    const calendar=page.locator('.tcal');
    const choose=async name=>{
      await calendar.locator('.cal-switch').tap();
      await button(calendar.locator('.cal-popover'),name).tap();
      await calendar.locator('.cal-popover').waitFor({state:'detached'});
      assert.equal(await calendar.locator('.cal-switch').getAttribute('aria-label'),'Вид календаря · '+name);
    };
    const snap=async name=>{
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.waitForTimeout(220);
      await page.screenshot({path:dir+'/'+name+'-'+width+'.png'});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' overflow '+width);
    };
    await page.goto(url,{waitUntil:"domcontentloaded",timeout:60000});
    await button(page,'Начать без аккаунта').click();
    await button(nav,'Календарь').waitFor();
    assert.deepEqual(await nav.locator('.pyl-tab > span:last-child').allTextContents(),['Главная','Календарь','Мои задачи','Проекты','Финансы','Ещё']);
    await button(nav,'Календарь').tap();
    await calendar.locator('.cal-task').first().waitFor();
    assert.equal(await calendar.locator('.cal-art').count(),3);
    assert.equal(await nav.locator('[aria-current=page]').innerText(),'Календарь');
    await snap('list');
    const tools = button(calendar,'Поиск и план дня');
    await tools.tap();
    const panel = calendar.locator('.ct-panel');
    await panel.getByLabel('Поиск по календарю').fill('графиков');
    assert.equal(await panel.locator('.ct-rows>div').count(),1);
    await panel.locator('summary').tap();
    await snap('filters');
    await button(panel,'К дате · Подготовить отчёт').tap();
    assert.equal(await calendar.locator('.cal-task').count(),1);
    await button(calendar,'Сбросить ×').tap();
    await tools.tap();
    await button(panel,'Вид списка').tap();
    await panel.getByLabel('Группировка').selectOption('sphere');
    await panel.getByLabel('Предпросмотр заметок').check();
    await button(panel,'Открыть список').tap();
    assert.equal(await calendar.locator('.cal-agenda h4').count(),3);
    await calendar.getByText('Разбор графиков').waitFor();
    await tools.tap();
    await button(panel,'Вид списка').tap();
    await button(panel,'По умолчанию').tap();
    await button(panel,'План дня').tap();
    await panel.getByLabel('Начало дня').fill('09:00');
    await panel.getByLabel('Конец дня').fill('19:00');
    await snap('planning');
    await button(panel,'В свободное время · Урок').tap();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('play-your-life-v1')).quests.find(t=>t.id==='extra')?.startsAt);
    await page.evaluate(()=>window.dispatchEvent(new Event('pyl-android-back',{cancelable:true})));
    await panel.waitFor({state:'detached'});
    assert.equal(await calendar.locator('.cal-task').count(),4);
    const slot = await page.evaluate(()=>JSON.parse(localStorage.getItem('play-your-life-v1')).quests.find(t=>t.id==='extra'));
    assert.equal(Date.parse(slot.dueAt)-Date.parse(slot.startsAt),30*60000);
    await page.locator('.toast').waitFor({state:'hidden'});
    await calendar.locator('.cal-switch').tap();
    assert.equal(await calendar.locator('.cal-popover button').count(),7);
    await snap('menu');
    await page.evaluate(()=>window.dispatchEvent(new Event('pyl-android-back',{cancelable:true})));
    await calendar.locator('.cal-popover').waitFor({state:'detached'});
    await choose('Неделя');
    assert.equal(await calendar.locator('.cal-board-day').count(),7);
    await snap('week');
    await button(calendar,'Неделя по часам').tap();
    assert.equal(await calendar.locator('.tcal-col').count(),7);
    await button(calendar,'Неделя по дням').tap();
    await button(calendar,'Открыть день 20 декабря').tap();
    await calendar.locator('.cal-now').waitFor();
    await snap('day');
    await choose('3 дня');
    assert.equal(await calendar.locator('.tcal-col').count(),3);
    const boxes = await calendar.locator('.tcal-col').nth(1).locator('.tcal-event').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect()));
    assert.equal(boxes.length,2);
    assert.ok(boxes[0].right <= boxes[1].left && boxes[0].bottom > boxes[1].top);
    assert.ok(await calendar.locator('.cal-clock').evaluateAll(nodes=>nodes.every(node=>node.getBoundingClientRect().bottom<=node.parentNode.getBoundingClientRect().bottom)));
    await snap('three');
    await choose('2 недели');
    assert.equal(await calendar.locator('.tcal-cell').count(),14);
    await choose('Год');
    assert.equal(await calendar.locator('.cal-year>button').count(),12);
    await snap('year');
    await calendar.locator('.cal-year>button').last().tap();
    await snap('month');
    await choose('Список');
    await button(calendar,'20 декабря, задач 4').tap();
    await calendar.locator('.cal-add').tap();
    const draft=page.locator('.task-editor-draft .twin');
    await draft.getByLabel('Название задачи').fill('Из календаря');
    await button(draft,'Создать задачу').tap();
    await draft.waitFor({state:'detached'});
    await calendar.locator('.cal-task').getByText('Из календаря').waitFor();
    await button(calendar,'Выполнить · Английский').tap();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('play-your-life-v1')).quests[0].done);
    await button(page.locator('.pyl-celebration'),'Продолжить →').tap();
    await nav.getByRole('button',{name:/^Мои задачи/}).tap();
    await page.locator('.gtl-smart').waitFor();
    assert.equal(await button(page.locator('.pyl-quest-modes'),'Календарь').count(),0);
    await button(nav,'Ещё').tap();
    await button(page.locator('.pyl-more-grid'),'Привычки').tap();
    await page.locator('.hb-page').waitFor();
    await button(nav,'Календарь').tap();
    await calendar.locator('.cal-agenda').waitFor();
    assert.deepEqual(errors,[]);
    console.log('Android calendar views OK',width);
    await page.close();
  }
} catch(error) {
  await page?.screenshot({path:dir+'/error.png'}).catch(()=>{});
  throw error;
} finally { await browser?.close();server.kill(); }
