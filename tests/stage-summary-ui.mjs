import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
await mkdir('work/stage-summary', { recursive: true });
const server = spawn(
  process.execPath,
  [
    'node_modules/vite/bin/vite.js',
    '--host',
    '127.0.0.1',
    '--port',
    '5188',
    '--strictPort',
  ],
  { stdio: ['ignore', 'pipe', 'pipe'] },
);
let browser;
try {
  let output = '';
  server.stdout.on('data', (d) => {
    output += String(d);
  });
  server.stderr.on('data', (d) => {
    output += String(d);
  });
  let ready = false;
  for (let i = 0; i < 100 && server.exitCode === null; i++) {
    try {
      ready = (
        await fetch('http://127.0.0.1:5188/', {
          signal: AbortSignal.timeout(1000),
        })
      ).ok;
    } catch {
      /* Starting. */
    }
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(ready, output);
  browser = await chromium.launch({
    executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const android = process.env.VITE_ANDROID_APP === 'true';
  for (const width of android ? [412] : [390, 1440, 320]) {
    const context = await browser.newContext({
      viewport: { width, height: android ? 883 : width === 320 ? 640 : width < 600 ? 844 : 960 },
      isMobile: width < 600,
      hasTouch: width < 600,
      timezoneId: 'Europe/Moscow',
      reducedMotion: 'reduce',
    });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('http://127.0.0.1:5188/');
    const ids = await page.evaluate(async (width) => {
      const { newAccountGame } = await import('/src/accountGame.ts');
      const { saveGoal, saveStage, saveTask } = await import(
        '/src/planning.ts'
      );
      let s = newAccountGame('Тестовый игрок');
      s.profile.onboardingComplete = true;
      if(width===320) localStorage.setItem('play-your-life-home-theme','light');
      const { completeQuest } = await import('/src/game.ts');
      const { startFocus, finishFocus } = await import('/src/focusSessions.ts');
      s = saveGoal(s,{name:'Запуск сайта',sphere:'english',progressMode:'tasks',target:100,reward:200});
      const id=s.goals.at(-1).id;
      for (const [i,name] of ['Подготовка','Дизайн сайта','Вёрстка сайта','Запуск'].entries()) {
        s=saveStage(s,id,{name,status:i===0?'completed':i===1?'active':'planned',completionMode:i===0 || (width===320 && i===1)?'manual':'tasks',
          ...(i===1?{achievementTitle:'Дизайнер',startsAt:new Date(Date.now()-4*86400000).toISOString(),dueAt:new Date(Date.now()+2*86400000).toISOString()}: {})});
      }
      const [,b,c]=s.goals.at(-1).stages;
      if (width===412) b.id='pi-'+'a'.repeat(60);
      for(let i=0;i<14;i++) s=saveTask(s,{name:'Задача '+i,goalId:id,stageId:i<8?b.id:c.id,difficulty:'Simple',sphere:'english',estimateMinutes:30});
      const tasks=s.quests.filter(q=>q.stageId===b.id);
      for (let i=0;i<7;i++) {
        if(i<6) {
          const start=new Date(Date.now()-(7-i)*3600000);
          const minutes=i<5?35:25;
          s=finishFocus(startFocus(s,{taskId:tasks[i].id,minutes},start),{},new Date(+start+minutes*60000));
        }
        s=completeQuest(s,tasks[i].id);
      }
      localStorage.setItem('play-your-life-v1',JSON.stringify(s));
      return {id,b:b.id,c:c.id,last:tasks[7].name};
    },width);
    page.setDefaultTimeout(20000);
    await page.getByRole('button',{name:'Начать без аккаунта'}).click();
    const stage = (id) => page.evaluate(hash => { location.hash=hash; },'/goals/'+ids.id+'/stages/'+id);
    await stage(ids.b);
    await page.getByRole('button',{name:'Выполнить: '+ids.last, exact:true}).click();
    const dialog=page.locator('dialog.stage-finish[open]');
    await dialog.waitFor();
    await dialog.getByRole('button',{name:'5 из 5'}).click();
    await dialog.getByLabel('Затраты на этап в рублях').fill('5000');
    await dialog.locator('input[inputmode=decimal]').blur();
    await dialog.locator('.sf-scroll').evaluate(el=>{el.scrollTop=0;});
    assert.ok(await dialog.locator('.sf-scroll').evaluate(el=>el.scrollWidth===el.clientWidth));
    await page.screenshot({path:'work/stage-summary/'+width+'.png'});
    const summary = await dialog.innerText();
    assert.match(summary,/50%/);
    assert.match(summary,/8 из 8/);
    assert.match(summary,/3 ч 20 мин/);
    assert.ok(await dialog.evaluate(el => el.scrollWidth===el.clientWidth && el.querySelector('footer').getBoundingClientRect().bottom<=innerHeight+1));
    await dialog.locator('textarea').fill('Отправил макеты заказчику');
    await page.screenshot({path:'work/stage-summary/'+width+'-notes.png'});
    await dialog.locator('.sf-materials').click();
    await dialog.locator('input[type=file]').setInputFiles({name:'макет.txt',mimeType:'text/plain',buffer:Buffer.from('Макет')});
    await dialog.locator('.sf-next').click();
    assert.equal(await dialog.locator('.sf-preview p').count(),6);
    await dialog.getByRole('button',{name:'Завершить этап',exact:true}).click();
    await page.waitForURL('**/stages/'+ids.c);
    await stage(ids.b);
    const open=page.getByRole('button',{name:'Итоги этапа',exact:true}).first();
    await open.click();
    assert.equal(await dialog.locator('textarea').inputValue(),'Отправил макеты заказчику');
    assert.equal(await dialog.getByRole('button',{name:'5 из 5'}).getAttribute('aria-pressed'),'true');
    await dialog.locator('.sf-materials').click();
    await dialog.getByText('макет.txt').waitFor();
    await dialog.getByRole('button',{name:'К задачам'}).click();
    await page.reload();
    await page.getByRole('button',{name:'Начать без аккаунта'}).click();
    await stage(ids.b);
    await open.waitFor();
    assert.equal(await dialog.count(),0);
    await open.click();
    assert.equal(await dialog.getByLabel('Затраты на этап в рублях').inputValue(),'5000');
    if (android) {
      assert.equal(await page.evaluate(()=>!window.dispatchEvent(new Event('pyl-android-back',{cancelable:true}))),true);
      // Имитируем ответы Android на передачу файла больше одной порции.
      const transferred=await page.evaluate(async () => {
        const {androidSaveMaterial,inAndroidApp}=await import('/src/androidBridge.ts');
        if(!inAndroidApp) throw Error('Нужна Android-сборка');
        const {port1,port2}=new MessageChannel();
        window.dispatchEvent(new MessageEvent('message',{data:'pyl-native-v1',ports:[port1]}));
        const source=new Uint8Array(410001).map((_,i)=>i%256);
        const result=new Uint8Array(source.length);
        const received=new Promise((resolve,reject)=>{
          const timeout=setTimeout(()=>reject(Error('Не получен файл')),5000);
          port2.onmessage=event=>{
            const msg=JSON.parse(event.data);
            if(!msg.type.startsWith('material-')) return;
            let offset=0;
            if(msg.type==='material-part') {
              const bytes=Uint8Array.from(atob(msg.data),c=>c.charCodeAt(0));
              result.set(bytes,msg.offset);
              offset=msg.offset+bytes.length;
              if(offset===source.length) {
                clearTimeout(timeout);
                resolve(source.every((value,i)=>result[i]===value));
                return;
              }
            }
            port2.postMessage(JSON.stringify({type:'material-next',token:msg.token,offset}));
          };
        });
        await androidSaveMaterial('Тест.bin',new Blob([source]));
        return received;
      });
      assert.equal(transferred,true);
    } else await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    if (width===390) {
      // Последняя задача единственного этапа ведёт к существующим итогам проекта.
      const last = await page.evaluate(async () => {
        const { saveGoal, saveStage, saveTask } = await import('/src/planning.ts');
        let s=JSON.parse(localStorage.getItem('play-your-life-v1'));
        s=saveGoal(s,{name:'Второй проект',sphere:'english',progressMode:'tasks',target:100,reward:200});
        const goalId=s.goals.at(-1).id;
        s=saveStage(s,goalId,{name:'Один этап',status:'active',completionMode:'tasks'});
        const stageId=s.goals.at(-1).stages[0].id;
        s=saveTask(s,{name:'Публикация',goalId,stageId,sphere:'english',difficulty:'Simple'});
        localStorage.setItem('play-your-life-v1',JSON.stringify(s));
        return '/goals/'+goalId+'/stages/'+stageId;
      });
      await page.reload();
      await page.getByRole('button',{name:'Начать без аккаунта'}).click();
      await page.evaluate(hash=>{location.hash=hash;},last);
      await page.getByRole('button',{name:'Выполнить: Публикация',exact:true}).click();
      await dialog.getByText('Далее — итоги проекта').waitFor();
      await dialog.locator('button[type=submit]').click();
      await page.getByRole('dialog',{name:'Итоги проекта: Второй проект'}).waitFor();
      assert.deepEqual(errors,[]);
    }
    await context.close();
    console.log(width+'px OK');
  }
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
