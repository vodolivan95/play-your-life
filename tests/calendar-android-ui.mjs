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
    for (const [date,total] of [['03',7],['11',8]]) {
      for (let i=0;i<total;i++) game.quests.push({
        id:'busy-'+date+'-'+i, name:'Дело '+date+' '+i, sphere:'career', xp:5, difficulty:'Simple',
        dueAt:'2026-12-'+date+'T1'+i+':00', done:i<3,
      });
    }
    game.quests[1].notes='Разбор графиков';
    // Прошлая плановая дата не отменяет явно заданный будущий дедлайн.
    game.quests[3].deadlineAt='2026-12-26';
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
    assert.deepEqual(await nav.locator('.pyl-tab').evaluateAll(tabs=>tabs.map(tab=>(tab.getAttribute('aria-label') || tab.textContent || '').replace(/, на сегодня осталось \d+$/, '').trim())),['Мои задачи','Календарь','Проекты','Фокус','Ещё']);
    const sheet=page.locator('.pyl-more');
    const grid=sheet.locator('.pyl-more-grid');
    const more=button(nav,'Ещё');
    const bounds=await nav.boundingBox();
    const lens=nav.locator(".pyl-tab-lens");
    assert.equal(await nav.locator(".pyl-crystal-icon img").count(),5);
    assert.equal(await lens.evaluate(el=>getComputedStyle(el).transitionDuration),"0.35s");
    assert.ok(bounds.height>=56 && bounds.height<=64,JSON.stringify(bounds));
    assert.ok(await nav.locator('.pyl-tab').evaluateAll(tabs=>tabs.every(t=>t.offsetTop===tabs[0].offsetTop && t.offsetHeight>=44 && t.scrollWidth<=t.clientWidth+1)));
    assert.equal(await nav.locator('.pyl-tab-badge').innerText(),'3');
    await more.tap();
    await button(grid,'Главная').waitFor();
    await button(grid,'Финансы').waitFor();
    assert.equal(await button(grid,'Психология').count(),0);
    await snap('more');
    assert.equal(await lens.evaluate(el=>el.style.transform),"translateX(400%)");
    assert.ok(await grid.locator(".pyl-crystal-icon img").evaluateAll(async images=>{ await Promise.all(images.map(img=>img.decode())); return images.length>=12; }));
    const heading=await sheet.locator('.pyl-more-heading').boundingBox();
    await page.mouse.move(width/2,heading.y+12);
    await page.mouse.down();
    await page.mouse.move(width/2,heading.y+90,{steps:5});
    await page.mouse.up();
    await sheet.waitFor({state:'detached'});
    await more.tap();
    await page.evaluate(()=>window.dispatchEvent(new Event('pyl-android-back',{cancelable:true})));
    await sheet.waitFor({state:'detached'});
    await more.tap();
    await button(sheet,'Изменить').tap();
    await button(grid,'Финансы').tap();
    await button(nav,'Проекты').tap();
    await button(sheet,'Готово').tap();
    assert.equal(await button(nav,'Финансы').count(),1);
    await button(sheet,'Изменить').tap();
    await button(grid,'Проекты').tap();
    await button(nav,'Финансы').tap();
    await button(sheet,'Готово').tap();
    await button(grid,'Финансы').tap();
    await page.locator('.screen-budget').waitFor();
    assert.equal(await more.getAttribute('aria-current'),'page');
    await more.tap();
    await button(grid,'Главная').tap();
    await page.locator('.screen-home').waitFor();
    await page.locator('footer.footer').waitFor();
    await button(nav,'Фокус').tap();
    const focus=page.locator('.pyl-focus-page');
    await focus.getByRole('combobox',{name:'Сфера',exact:true}).selectOption('career');
    await focus.getByRole('combobox', { name: 'Задача для фокуса', exact: true }).selectOption('test-1');
    await snap('focus');
    await button(focus,'Начать фокус').tap();
    await button(focus,'Пауза').tap();
    await button(nav,'Проекты').tap();
    await page.locator('.screen-goals').waitFor();
    await button(nav,'Фокус').tap();
    await button(focus,'Продолжить').waitFor();
    assert.equal(await focus.getByRole('combobox', { name: 'Задача для фокуса', exact: true }).inputValue(),'test-1');
    await snap('focus-paused');
    page.once('dialog',dialog=>dialog.accept());
    await button(focus,'Отменить без учёта').tap();
    await button(focus,'Начать фокус').waitFor();
    await button(nav,'Календарь').tap();
    await calendar.locator('.tcal-grid').waitFor();
    assert.equal(await page.locator('footer.footer').count(),0);
    assert.equal(await calendar.locator('.cal-title').innerText(),'Декабрь 2026');
    await snap('default-month');
    const dayButton=d=>calendar.locator('[data-day="2026-12-'+d+'"] .tcal-num');
    const dayPanel=calendar.locator('.month-day');
    const startY=(await dayButton(20).boundingBox()).y;
    await dayButton(20).tap();
    await page.waitForTimeout(380);
    assert.equal(await dayPanel.locator('li').count(),3);
    const dayPalette = await dayPanel.evaluate(el => ({
      bg: getComputedStyle(el).backgroundColor,
      fg: getComputedStyle(el).color,
      meta: getComputedStyle(el.querySelector('.month-task small')).color,
    }));
    assert.deepEqual(dayPalette, width === 390
      ? { bg: 'rgba(255, 255, 255, 0.92)', fg: 'rgb(24, 35, 52)', meta: 'rgb(82, 99, 123)' }
      : { bg: 'rgb(24, 36, 60)', fg: 'rgb(255, 255, 255)', meta: 'rgb(195, 206, 232)' });
    const top=(await calendar.locator('.tcal-grid').boundingBox()).y;
    assert.ok(Math.abs((await dayButton(20).boundingBox()).y-top)<2);
    const card=await dayPanel.boundingBox();
    assert.ok(card.y>top+44 && card.y+card.height<=(await dayButton(21).boundingBox()).y);
    await snap('day-open');
    await dayButton(19).tap();
    assert.equal(await dayPanel.locator('.month-task span').innerText(),'Семья');
    await page.evaluate(()=>window.dispatchEvent(new Event('pyl-android-back',{cancelable:true})));
    await page.waitForTimeout(320);
    assert.ok(Math.abs((await dayButton(20).boundingBox()).y-startY)<2);
    await dayButton(31).tap();
    await page.waitForTimeout(360);
    await dayButton(31).tap();
    assert.equal(await dayPanel.locator('li').count(),0);
    await page.waitForTimeout(300);
    const plus=await calendar.locator('.cal-add-top').boundingBox();
    const calendarBox=await calendar.boundingBox();
    assert.ok(plus && plus.y>=calendarBox.y && plus.y+plus.height<=bounds.y, 'Создание задачи в верхней панели календаря');
    const monthBox=await calendar.locator('.tcal-grid').boundingBox();
    const gap=bounds.y-monthBox.y-monthBox.height;
    assert.ok(gap>=0 && gap<=8, 'Отступ до панели '+gap);
    const busy=calendar.locator('[data-day="2026-12-03"]');
    const busy11=calendar.locator('[data-day="2026-12-11"]');
    assert.equal(await busy.locator('.tcal-more').innerText(),'+2');
    assert.equal(await busy11.locator('.tcal-more').innerText(),'+3');
    assert.equal(await busy.locator('.tcal-chip').count(),5);
    assert.equal(await busy.locator('.tcal-chip.is-done').evaluate(el=>getComputedStyle(el).textDecorationLine),'none');
    assert.equal(await busy.locator('.tcal-chip').first().innerText(),'Дело 03 3');
    assert.ok(await calendar.locator('.tcal-chip').evaluateAll(nodes=>nodes.every(el=>
      el.getBoundingClientRect().bottom<=el.closest('.tcal-cell').getBoundingClientRect().bottom+1)));
    await busy11.locator('.tcal-more').tap();
    await page.waitForTimeout(330);
    assert.equal(await dayPanel.locator('li').count(),8);
    assert.ok(Math.abs((await dayButton(11).boundingBox()).y-top)<2);
    assert.equal(await calendar.locator('.cal-add-top').getAttribute('aria-label'),'Новая задача на 11 декабря');
    await dayButton(11).tap();
    await page.waitForTimeout(320);
    const toggle=async () => {
      await button(calendar,'Действия календаря').tap();
      await calendar.getByRole('switch',{name:'Скрыть выполненные'}).tap();
    };
    await toggle();
    assert.equal(await busy.locator('.tcal-chip').count(),4);
    assert.equal(await calendar.locator('.tcal-more,.tcal-chip.is-done').count(),0);
    await toggle();
    await button(calendar,'Действия календаря').tap();
    await button(calendar,'Предыдущий месяц').tap();
    assert.equal(await calendar.locator('.tcal-cell').count(),42);
    await snap('six-weeks');
    await button(calendar,'Действия календаря').tap();
    await button(calendar,'Сегодня').tap();
    assert.equal(await calendar.locator('.tcal-cell').count(),35);
    await choose('Список');
    await calendar.locator('.cal-task').first().waitFor();
    assert.equal(await calendar.locator('.cal-art').count(),3);
    assert.equal(await nav.locator('[aria-current=page]').getAttribute('aria-label'),'Календарь');
    await snap('list');
    const tools = button(calendar,'Поиск и план дня');
    await tools.tap();
    const panel = calendar.locator('.ct-panel');
    const backFromTools = async () => {
      assert.equal(await page.evaluate(()=>!window.dispatchEvent(new Event('pyl-android-back',{cancelable:true}))),true,'нативный Back обработан календарём');
      await panel.waitFor({state:'detached'});
      assert.equal(await nav.locator('[aria-current=page]').getAttribute('aria-label'),'Календарь','Back закрывает панель, а не страницу календаря');
      assert.equal(await calendar.locator('.cal-switch').getAttribute('aria-label'),'Вид календаря · Список');
    };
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
    assert.equal(await button(panel,'Не запланировано').locator('b').textContent(),'1');
    assert.equal(await panel.locator('.ct-rows>div').filter({hasText:'Урок'}).count(),1);
    await panel.getByLabel('Начало дня').fill('09:00');
    await panel.getByLabel('Конец дня').fill('19:00');
    await snap('planning');
    await button(panel,'В свободное время · Урок').tap();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('play-your-life-v1')).quests.find(t=>t.id==='extra')?.startsAt);
    await backFromTools();
    assert.equal(await calendar.locator('.cal-task').count(),4);
    await tools.tap();
    await button(panel,'План дня').tap();
    assert.equal(await button(panel,'Не запланировано').locator('b').textContent(),'0');
    await backFromTools();
    const slot = await page.evaluate(()=>JSON.parse(localStorage.getItem('play-your-life-v1')).quests.find(t=>t.id==='extra'));
    assert.equal(Date.parse(slot.dueAt)-Date.parse(slot.startsAt),30*60000);
    await page.locator('.toast').waitFor({state:'hidden'});
    await calendar.locator('.cal-switch').tap();
    assert.equal(await calendar.locator('.cal-popover button').count(),8);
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
    const daySheet=calendar.locator('dialog.dy-sheet');
    const dayPanelOpen=async title=>{
      await button(calendar,'Действия календаря').tap();
      await button(calendar.locator('.cal-popover'),title).tap();
      await daySheet.waitFor();
    };
    await dayPanelOpen('Длинные задачи');
    await daySheet.getByRole('button',{name:/^Полоса/}).tap();
    await snap('day-long');
    await button(daySheet,'Готово').tap();
    await dayPanelOpen('Пересечение задач');
    await daySheet.locator('select').first().selectOption('group');
    await button(daySheet,'Готово').tap();
    await dayPanelOpen('Мои представления');
    await daySheet.getByLabel('Название представления').fill('Рабочая неделя');
    await button(daySheet,'Сохранить текущий вид').tap();
    await button(daySheet,'Все задачи').tap();
    await dayPanelOpen('Мои представления');
    await button(daySheet,'Рабочая неделя').tap();
    const prefs=await page.evaluate(()=>JSON.parse(localStorage.getItem('pyl-day-layout-v1:local')));
    assert.equal(prefs.long,'rail');
    assert.equal(prefs.overlap,'group');
    await dayPanelOpen('Вид дня');
    await button(daySheet,'Подробно').tap();
    await button(daySheet,'Готово').tap();
    await dayPanelOpen('Загрузка и свободное время');
    await daySheet.locator('progress').waitFor();
    await button(daySheet,'Готово').tap();
    if (width===412) {
      await calendar.locator('.cal-add-top').tap();
      const draft=page.locator('.task-editor-draft .twin');
      await draft.getByLabel('Название задачи').waitFor();
      await draft.getByRole('tab',{name:'Планирование',exact:true}).tap();
      const timeField=draft.getByLabel('Время окончания',{exact:true});
      await timeField.tap();
      const timeDialog=page.getByRole('dialog',{name:'Время окончания',exact:true});
      await timeDialog.waitFor();
      await timeDialog.getByRole('button',{name:'Выбрать часы',exact:true,pressed:true}).waitFor();
      const fit=await timeDialog.boundingBox();
      assert.ok(fit&&fit.x>=0&&fit.y>=0&&fit.x+fit.width<=width+1&&fit.y+fit.height<=height+1);
      await timeDialog.getByRole('button',{name:'14 часов',exact:true}).tap();
      await timeDialog.getByRole('button',{name:'35 минут',exact:true}).tap();
      await timeDialog.getByRole('button',{name:'Готово',exact:true}).tap();
      assert.equal(await timeField.inputValue(),'14:35');
      await timeField.tap();
      await timeDialog.getByRole('button',{name:'Очистить',exact:true}).tap();
      assert.equal(await timeField.inputValue(),'');
      await button(draft,'Отмена').tap();
      await draft.waitFor({state:'detached'});
      const area=await calendar.locator('.dy-scroll').boundingBox();
      await page.mouse.move(area.x+area.width-22,area.y+100);
      await page.mouse.down();
      await page.mouse.move(area.x+35,area.y+100,{steps:10});
      await page.mouse.up();
      await calendar.locator('.dy-group').tap();
      await daySheet.getByText(/^Прогулка/).waitFor();
      await button(daySheet,'Готово').tap();
      await button(calendar,'Сегодня').tap();
    }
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
    const mobile=page.locator('.mt-root');
    const tabs=mobile.locator('.mt-tabs button');
    assert.equal(await tabs.count(),6);
    await snap('tasks-list');
    if(width===412) {
      await mobile.getByLabel('Найти задачу',{exact:true}).fill('Тренировка');
      await button(mobile,'Фильтры').tap();
      const query=mobile.getByLabel('Поиск по задачам и чек-листам',{exact:true});
      assert.equal(await query.inputValue(),'Тренировка');
      await query.fill('');
      await mobile.locator('.gtl-row').filter({hasText:'Подготовить отчёт'}).first().waitFor({state:'attached'});
      await button(mobile,'‹ К списку').tap();
      await mobile.getByLabel('Найти задачу',{exact:true}).fill('');
      await mobile.locator('.mt-chips button').filter({hasText:'Просрочено'}).tap();
      assert.equal(await mobile.locator('.mt-entry').filter({hasText:'Бассейн'}).count(),0);
      await button(mobile,'Фильтры').tap();
      await mobile.locator('.gtl-row').filter({hasText:'Чтение'}).first().waitFor({state:'attached'});
      assert.equal(await mobile.locator('.gtl-row').filter({hasText:'Бассейн'}).count(),0);
      await button(mobile,'Просрочено · Сбросить ×').tap();
      await mobile.locator('.gtl-row').filter({hasText:'Бассейн'}).first().waitFor({state:'attached'});
      await button(mobile,'‹ К списку').tap();
    }
    for (const [index,target,name] of [[0,'.mt-budget','plan'],[2,'.mt-note','inbox'],[4,'.life-planner','life'],[5,'.mt-summary','stats'],[1,'.mt-quick','today']]) {
      await tabs.nth(index).tap();
      await mobile.locator(target).first().waitFor();
      assert.equal(await tabs.nth(index).getAttribute('aria-pressed'),'true');
      assert.ok(await tabs.evaluateAll(items=>items.every(el=>el.clientWidth+1>=el.scrollWidth)),name+' tabs '+width);
      await snap('tasks-'+name);
    }
    assert.ok(await mobile.locator('.mt-progress').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Подпись прогресса '+width);
    assert.ok(await mobile.locator('.mt-entry').evaluateAll(entries=>entries.length>0 && entries.every(el=>{
      const time=el.querySelector('time');
      return time && Math.abs(el.getBoundingClientRect().right-time.getBoundingClientRect().right)<2;
    })),'Выравнивание времени '+width);
    await button(mobile,'Календарь').tap();
    await mobile.locator('.mt-viewport').waitFor();
    assert.ok(await mobile.locator('.mt-event').count()>0);
    await snap('tasks-timeline');
    if(width===412) {
      const resizeOrMove = async (label,dy) => {
        const grip=button(mobile,label);
        await grip.scrollIntoViewIfNeeded();
        const box=await grip.boundingBox();
        assert.ok(box);
        const x=box.x+box.width/2,y=box.y+box.height/2;
        await page.mouse.move(x,y);
        await page.mouse.down();
        await page.mouse.move(x,y+dy,{steps:5});
        await page.mouse.up();
      };
      await resizeOrMove('Перенести: Подготовить отчёт',14);
      await mobile.locator('.mt-event-label').filter({hasText:'Подготовить отчёт'}).getByText('11:45',{exact:true}).waitFor();
      await resizeOrMove('Изменить длительность: Подготовить отчёт',14);
      await mobile.locator('.mt-event-label').filter({hasText:'Подготовить отчёт'}).getByText('11:45–13:00',{exact:true}).waitFor();
    }
    await tabs.nth(3).tap();
    await tabs.nth(1).tap();
    await mobile.locator('.mt-viewport').waitFor();
    await button(mobile,'Лента').tap();
    await tabs.nth(3).tap();
    assert.equal(await button(page.locator('.pyl-quest-modes'),'Календарь').count(),0);
    await button(nav,'Ещё').tap();
    await button(page.locator('.pyl-more-grid'),'Привычки').tap();
    await page.locator('.hb-page').waitFor();
    await button(nav,'Календарь').tap();
    await calendar.locator('.cal-agenda').waitFor();
    assert.equal(await page.evaluate(()=>!window.dispatchEvent(new Event('pyl-android-back',{cancelable:true}))),true);
    await page.locator('.hb-page').waitFor();
    // Touch gestures run last, so CDP touch injection does not interfere with later tap fixtures.
    await button(nav,'Календарь').tap();
    await choose('Месяц');
    await calendar.locator('.tcal-grid').waitFor();
    // Real touch input in Chromium, not HTML5 mouse drag. Move a task and restore it.
    const touchSession=await page.context().newCDPSession(page);
    const dragMonthTask=async(from,to)=>{
      const source=calendar.locator('.tcal-cell[data-day="'+from+'"] .tcal-chip').filter({hasText:'Семья'});
      const destination=calendar.locator('.tcal-cell[data-day="'+to+'"]');
      const a=await source.boundingBox(),b=await destination.boundingBox();
      assert.ok(a && b);
      const x=a.x+a.width/2,y=a.y+a.height/2,tx=b.x+b.width/2,ty=b.y+b.height/2;
      await touchSession.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      for(let i=1;i<=5;i++)await touchSession.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+(tx-x)*i/5,y:y+(ty-y)*i/5}]});
      await touchSession.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await destination.locator('.tcal-chip').filter({hasText:'Семья'}).waitFor();
      assert.equal(await page.locator('.twin').count(),0);
    };
    await dragMonthTask('2026-12-19','2026-12-18');
    await dragMonthTask('2026-12-18','2026-12-19');


    await touchSession.detach();
    assert.deepEqual(errors,[]);
    console.log('Android calendar views OK',width);
    await page.close();
  }
} catch(error) {
  await page?.screenshot({path:dir+'/error.png'}).catch(()=>{});
  throw error;
} finally { await browser?.close();server.kill(); }
