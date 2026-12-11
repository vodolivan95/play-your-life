import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5175','--strictPort'],{stdio:'ignore'});
for(let i=0;i<60;i++){try{if((await fetch('http://127.0.0.1:5175')).ok)break;}catch{/* Vite запускается. */}await new Promise(r=>setTimeout(r,250));}
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
await mkdir('work/live-city',{recursive:true});
let browser;
const results=[];
async function waitForTooltipOpacity(page,tooltip,label) {
 let opacity=0;
 for(let attempt=0;attempt<70;attempt++) {
  opacity=await tooltip.evaluate(node=>Number.parseFloat(getComputedStyle(node).opacity));
  if(opacity>.95)return;
  await page.waitForTimeout(30);
 }
 assert.ok(opacity>.95,`${label}: подсказка не стала видимой (opacity ${opacity})`);
}
async function checkBuildingTooltips(page) {
 const contract=await page.locator('.coastal-map').evaluate(map=>{
  const mapRect=map.getBoundingClientRect(),none=value=>!value||value==='none';
  return [...map.querySelectorAll('.coastal-building-zone')].map(zone=>{
   const button=zone.querySelector(':scope > .coastal-building'),tooltip=zone.querySelector(':scope > .coastal-building-tooltip');
   const chain=[];let ancestor=tooltip;
   while(ancestor) {
    const style=getComputedStyle(ancestor);
    chain.push({tag:ancestor.tagName,className:ancestor.className,clipPath:style.clipPath,maskImage:style.maskImage,webkitMaskImage:style.webkitMaskImage});
    if(ancestor===map)break;
    ancestor=ancestor.parentElement;
   }
   const zoneRect=zone.getBoundingClientRect(),tooltipRect=tooltip?.getBoundingClientRect();
   const tooltipStyle=tooltip&&getComputedStyle(tooltip),buttonStyle=button&&getComputedStyle(button),zoneStyle=getComputedStyle(zone);
   return {
    id:button?.dataset.building,buttonDirect:button?.parentElement===zone,tooltipDirect:tooltip?.parentElement===zone,tooltipCount:zone.querySelectorAll(':scope > .coastal-building-tooltip').length,
    clipPath:buttonStyle?.clipPath,buttonPointerEvents:buttonStyle?.pointerEvents,zonePointerEvents:zoneStyle.pointerEvents,
    tooltipInsideButton:!!button?.contains(tooltip),ariaHidden:tooltip?.getAttribute('aria-hidden'),tooltipPointerEvents:tooltipStyle?.pointerEvents,
    boxSizing:tooltipStyle?.boxSizing,tooltipWidth:tooltipRect?.width,zoneWidth:zoneRect.width,
    fullRectInMap:!!tooltipRect&&tooltipRect.left>=mapRect.left-.5&&tooltipRect.top>=mapRect.top-.5&&tooltipRect.right<=mapRect.right+.5&&tooltipRect.bottom<=mapRect.bottom+.5,
    reachesMap:chain.at(-1)?.tag==='DIV'&&chain.at(-1)?.className.includes('coastal-map'),
    unclipped:chain.every(item=>none(item.clipPath)&&none(item.maskImage)&&none(item.webkitMaskImage)),chain,
   };
  });
 });
 assert.equal(contract.length,12,'двенадцать оболочек подсказок зданий (0.89.15)');
 assert.deepEqual(contract.map(item=>item.id).sort(),['career','driving','english','family','finance','growth','health','hobby','psychology','sport','tasks','together']);
 for(const item of contract) {
  assert.ok(item.buttonDirect,`${item.id}: кнопка — прямой потомок оболочки`);
  assert.equal(item.tooltipCount,1,`${item.id}: одна явная подсказка`);
  assert.ok(item.tooltipDirect,`${item.id}: подсказка — sibling кнопки`);
  assert.equal(item.tooltipInsideButton,false,`${item.id}: подсказка не потомок кнопки`);
  assert.match(item.clipPath??'',/^polygon\(/,`${item.id}: polygon hitbox сохранён на кнопке`);
  assert.equal(item.zonePointerEvents,'none',`${item.id}: оболочка не увеличивает область клика`);
  assert.equal(item.buttonPointerEvents,'auto',`${item.id}: кнопка принимает события`);
  assert.equal(item.ariaHidden,'true',`${item.id}: подсказка скрыта от accessibility tree`);
  assert.equal(item.tooltipPointerEvents,'none',`${item.id}: подсказка не перехватывает клик`);
  assert.equal(item.boxSizing,'border-box',`${item.id}: ширина подсказки учитывает padding`);
  assert.ok((item.tooltipWidth??Infinity)<=(item.zoneWidth??0)+.5,`${item.id}: подсказка не шире зоны здания`);
  assert.ok(item.fullRectInMap,`${item.id}: прямоугольник подсказки целиком в карте`);
  assert.ok(item.reachesMap&&item.unclipped,`${item.id}: до карты нет clip-path или mask (${JSON.stringify(item.chain)})`);
 }
 const togetherZone=page.locator('.coastal-building-zone:has(> .coastal-building[data-building="career"])'),together=togetherZone.locator(':scope > .coastal-building'),togetherTooltip=togetherZone.locator(':scope > .coastal-building-tooltip');
 const psychologyZone=page.locator('.coastal-building-zone:has(> .coastal-building[data-building="psychology"])'),psychology=psychologyZone.locator(':scope > .coastal-building'),psychologyTooltip=psychologyZone.locator(':scope > .coastal-building-tooltip');
 const scrollPosition=await page.locator('.coastal-scroll').evaluate(node=>({left:node.scrollLeft,top:node.scrollTop}));
 try {
  if(await page.evaluate(()=>innerWidth>=1000)) {
   const box=await together.boundingBox();assert.ok(box,'Карьера видна на desktop');
   await together.hover({position:{x:box.width*.5,y:box.height*.5}});
   await waitForTooltipOpacity(page,togetherTooltip,'hover Карьеры');
   await togetherZone.screenshot({path:'work/live-city/together-tooltip.png'});
   const corner=await togetherZone.evaluate(zone=>{
    const button=zone.querySelector('.coastal-building'),tooltip=zone.querySelector('.coastal-building-tooltip'),rect=zone.getBoundingClientRect(),hit=document.elementFromPoint(rect.left+2,rect.top+2);
    return {building:hit?.closest('.coastal-building')===button,tooltip:hit===tooltip||hit?.closest('.coastal-building-tooltip')===tooltip};
   });
   assert.equal(corner.building,false,'угол outside polygon не стал прямоугольной областью кнопки');
   assert.equal(corner.tooltip,false,'pointer-events:none не возвращает подсказку в hit-test угла');
  }
  await psychology.scrollIntoViewIfNeeded();
  await page.keyboard.press('Tab');
  await psychology.focus();
  assert.equal(await psychology.evaluate(button=>button.matches(':focus-visible')),true,'Психология получила keyboard focus-visible');
  await waitForTooltipOpacity(page,psychologyTooltip,'keyboard focus Психологии');
 } finally {
  await psychology.evaluate(button=>button.blur());
  const mapBox=await page.locator('.coastal-map').boundingBox();assert.ok(mapBox,'карта существует для ухода мыши');
  await page.mouse.move(mapBox.x+5,mapBox.y+5);
  await page.locator('.coastal-scroll').evaluate((node,position)=>{node.scrollLeft=position.left;node.scrollTop=position.top;},scrollPosition);
 }
}
try {
 browser=await chromium.launch({executablePath:process.env.LIFEGAME_CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
 const context=await browser.newContext({viewport:{width:1440,height:1100},hasTouch:true});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5175/?room-demo=sport');
 await page.locator('.live-city-canvas[data-ready=true]').waitFor();
 assert.equal(await page.locator('.coastal-building').count(),12);
 assert.equal(await page.locator('.coastal-pin').count(),12,'уровни подписаны над всеми зданиями');
 assert.equal(await page.locator('[data-building="psychology"], [data-pin="psychology"]').count(),2);
 assert.equal(await page.locator('.coastal-districts').getByText('Психология',{exact:true}).count(),1);
 assert.equal(await page.locator('.park-marker,.park-tooltip,.park-panel,.park-walk-path,[data-park-zone]').count(),0,'park UI absent desktop');
 assert.ok((await page.locator('.coastal-map > img').getAttribute('src')).includes('city-islands'));
 const profile=await page.evaluate(async()=>{const {islandProfile}=await import('/src/cityLive/islandMap.ts');return {id:islandProfile.id,fountains:islandProfile.fountains.length,waterfalls:islandProfile.waterfalls.length,storageKey:islandProfile.storageKey};});
 assert.equal(profile.id,'islands');
 const start=await page.locator('.live-city-canvas').getAttribute('data-stats');
 // Новые межостровные трассы короткие: за 30 секунд агенты успевают выйти и смениться.
 // Перемещение конкретного агента проверяем раньше, затем проверяем непрерывный поток.
 await page.waitForTimeout(2200);
 const initial=JSON.parse(start),short=JSON.parse(await page.locator('.live-city-canvas').getAttribute('data-stats'));
 for(const kind of ['road','water','pedestrian'])assert.ok(short.positions.some(p=>p.kind===kind&&initial.positions.some(b=>b.id===p.id&&Math.hypot(b.x-p.x,b.y-p.y)>.0001)),kind+' перемещается');
 await page.waitForTimeout(27800);
	 const after=JSON.parse(await page.locator('.live-city-canvas').getAttribute('data-stats'));
	 const before=JSON.parse(start);
	 for(const kind of ['road','water','pedestrian'])assert.ok(after.positions.some(p=>p.kind===kind&&p.speed>1),kind+' продолжает движение');
	 console.log("30-second profile",JSON.stringify({elapsed:after.elapsed,fps:after.fps,renderMs:after.renderMs,simulationMs:after.simulationMs,quality:after.quality,counts:after.counts}));
	 await checkBuildingTooltips(page);
	 await page.locator(".coastal-map").screenshot({path:"work/live-city/profile.png"});
 // Спрайты жителей в браузере: внутри силуэта почти нет прозрачных пикселей (фигуры не «призраки»).
 const opacity=await page.evaluate(async()=>{const out={};for(const name of ['knight','barbarian','mage','rogue','hooded']){
  const image=new Image();image.src=`/src/assets/city-people/kaykit-${name}.webp`;await image.decode();
  const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
  const data=ctx.getImageData(0,0,canvas.width,canvas.height).data,cell=canvas.width/8;let solid=0,faint=0;
  for(let y=2;y<canvas.height-2;y++)for(let x=2;x<canvas.width-2;x++){const a=data[(y*canvas.width+x)*4+3];if(a<=128)continue;
   let all=true;for(const [dx,dy] of [[-2,0],[2,0],[0,-2],[0,2]])if(data[((y+dy)*canvas.width+x+dx)*4+3]<=128){all=false;break;}
   if(!all)continue;solid++;if(a<200)faint++;}
  out[name]={cell,share:faint/Math.max(1,solid)};}return out;});
 for(const [name,m] of Object.entries(opacity))assert.ok(m.share<.05,`Спрайт ${name} прозрачный: ${m.share}`);
 assert.ok(after.elapsed>before.elapsed+15);assert.equal(after.profile,'islands');assert.equal(after.fountains,profile.fountains);assert.equal(after.waterfalls,profile.waterfalls);
 await page.locator('.coastal-map').screenshot({path:'work/live-city/desktop-day.png'});
 results.push({width:1440,stats:after});
 for(const width of [360,390,412,430]) {
  await page.setViewportSize({width,height:900});
  await page.locator('.coastal-map').scrollIntoViewIfNeeded();
  await page.waitForTimeout(1300);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow '+width);
 const bounds=await page.locator('.coastal-building').evaluateAll(nodes=>nodes.map(n=>{const b=n.getBoundingClientRect();return {w:b.width,h:b.height};}));
 assert.ok(bounds.every(b=>b.w>=44&&b.h>=44),'touch targets '+width);
 assert.equal(await page.locator('.park-marker,.park-tooltip,.park-panel,.park-walk-path,[data-park-zone]').count(),0,'park UI absent mobile '+width);
 const canvasBounds=await page.locator('.live-city-canvas').boundingBox();const mapBounds=await page.locator('.coastal-map').boundingBox();
 assert.ok(Math.abs(canvasBounds.width-mapBounds.width)<1);assert.ok(Math.abs(canvasBounds.height-mapBounds.height)<1);
 const mobileStats=JSON.parse(await page.locator('.live-city-canvas').getAttribute('data-stats'));
  // AUTO начинает с medium на телефоне, но обязан перейти в low при падении FPS.
  // Проверяем мобильный потолок, не запрещая рабочую адаптацию на медленном GPU.
  assert.ok(['medium','low'].includes(mobileStats.quality), 'mobile AUTO quality '+width);
  assert.equal(mobileStats.paused,false);
  const pixelRatio=await page.evaluate(()=>Math.min(2,devicePixelRatio));
  assert.ok(await page.locator('.live-city-canvas').evaluate((node,ratio)=>node.width>=Math.min(1400,node.getBoundingClientRect().width*ratio)-1,pixelRatio),'sharp canvas '+width);
  await page.waitForTimeout(2200);
  const moving=JSON.parse(await page.locator('.live-city-canvas').getAttribute('data-stats'));
	  assert.ok(moving.elapsed>mobileStats.elapsed,'mobile simulation advances '+width);
	  for(const kind of ['road','pedestrian'])assert.ok(moving.positions.some(p=>p.kind===kind&&mobileStats.positions.some(b=>b.id===p.id&&Math.hypot(b.x-p.x,b.y-p.y)>.0001)),kind+' mobile movement '+width);
	  assert.ok(moving.positions.some(p=>p.kind==='water'&&p.speed>1),'water mobile movement '+width);
	  await checkBuildingTooltips(page);
	  await page.locator('.coastal-map').screenshot({path:'work/live-city/mobile-'+width+'.png'});
  results.push({width,stats:JSON.parse(await page.locator('.live-city-canvas').getAttribute('data-stats'))});
 }
 await page.getByRole('combobox',{name:'Время города',exact:true}).selectOption('night');
 await page.getByRole('combobox',{name:'Погода города',exact:true}).selectOption('rain');
 await page.waitForTimeout(8000);
 await page.locator('.coastal-map').screenshot({path:'work/live-city/mobile-night-rain.png'});
 await page.getByRole('combobox',{name:'Погода города',exact:true}).selectOption('clear');
 await page.getByRole('combobox',{name:'Время города',exact:true}).selectOption('day');
 await page.getByRole('button',{name:'Увеличить карту',exact:true}).click();
 await page.waitForTimeout(1000);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const canvasBounds=await page.locator('.live-city-canvas').boundingBox(),mapBounds=await page.locator('.coastal-map').boundingBox();assert.ok(Math.abs(canvasBounds.width-mapBounds.width)<1);
 await page.getByRole('button',{name:'Весь остров',exact:true}).click();
 // Actual multi-touch events and wheel zoom scale the common map coordinate system.
 await page.locator('.coastal-scroll').scrollIntoViewIfNeeded();
 const touch=await context.newCDPSession(page),region=await page.locator('.coastal-scroll').boundingBox();
 const cx=region.x+region.width/2,cy=Math.max(50,Math.min(650,region.y+region.height/2));
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:cx-35,y:cy},{x:cx+35,y:cy}]});
 await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:cx-65,y:cy},{x:cx+65,y:cy}]});
 await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(300);
 assert.ok(await page.locator('.coastal-map').evaluate(node=>parseFloat(node.style.width)>150),'pinch enlarges map');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.getByRole('button',{name:'Весь остров',exact:true}).click();
 await page.locator('.coastal-scroll').scrollIntoViewIfNeeded();const wheelBounds=await page.locator('.coastal-scroll').boundingBox();
 await page.mouse.move(wheelBounds.x+wheelBounds.width/2,Math.max(50,Math.min(650,wheelBounds.y+wheelBounds.height/2)));await page.mouse.wheel(0,-100);await page.waitForTimeout(300);
 assert.ok(await page.locator('.coastal-map').evaluate(node=>parseFloat(node.style.width)>100),'wheel enlarges map');
 await page.getByRole('button',{name:'Весь остров',exact:true}).click();
 await page.getByRole('button',{name:'⏸ Пауза',exact:true}).click();
 await page.locator('.coastal-map').scrollIntoViewIfNeeded();await page.waitForTimeout(1200);const paused=JSON.parse(await page.locator('.live-city-canvas').getAttribute('data-stats'));
 await page.waitForTimeout(1200);const paused2=JSON.parse(await page.locator('.live-city-canvas').getAttribute('data-stats'));assert.equal(paused.elapsed,paused2.elapsed);
 await page.getByRole('button',{name:'▶ Продолжить',exact:true}).click();
 for(const [id,title] of [['growth','Саморазвитие'],['health','Здоровье'],['finance','Финансы'],['english','Английский'],['driving','Вождение'],['together','Общие дела'],['career','Карьера и бизнес'],['family','Семья и отношения'],['hobby','Хобби'],['tasks','Задачи'],['psychology','Психология']]) {const button=page.locator('[data-building="'+id+'"]');await button.scrollIntoViewIfNeeded();await button.click();
  await page.locator('section[aria-label="3D-комната '+title+'"]').waitFor();await page.getByRole('button',{name:'Вернуться из комнаты',exact:true}).click();}
 await page.goto('http://127.0.0.1:5175/?room-demo=sport&city-dev=1');
 await page.locator('.city-dev-tools summary').click();await page.getByLabel('Дороги',{exact:true}).check();await page.getByLabel('FPS',{exact:true}).check();
 await page.getByLabel('ID маршрута',{exact:true}).fill('browser-test');await page.getByRole('button',{name:'Расставить точки',exact:true}).click();
 assert.equal(await page.locator('[data-park-zone]').count(),0,'park buttons do not intercept DEV route editing');
 const canvas=page.locator('.live-city-canvas');await canvas.click({position:{x:40,y:100}});await canvas.click({position:{x:80,y:110}});await canvas.click({position:{x:120,y:140}});
 await page.getByRole('button',{name:'SAVE',exact:true}).click();assert.ok(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).some(r=>r.id==='browser-test'),profile.storageKey));
 assert.equal(await page.evaluate(()=>localStorage.getItem('play-your-life-live-city-routes-wide-v1')),null,'Старые маршруты не перезаписываются');
 await page.reload();await page.locator('.city-dev-tools summary').click();assert.equal(await page.locator('option[value="browser-test"]').count(),1);
 await page.getByRole('button',{name:'Исходные маршруты',exact:true}).click();
 assert.equal(await page.evaluate(key=>localStorage.getItem(key),profile.storageKey),null);
 assert.deepEqual(errors,[]);await context.close();
 // Reduced motion removes ambient effects and lowers budget, without freezing the transport.
 const reducedContext=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3,reducedMotion:'reduce'});
 const reducedPage=await reducedContext.newPage();await reducedPage.goto('http://127.0.0.1:5175/?room-demo=sport');
 await reducedPage.locator('.coastal-map').scrollIntoViewIfNeeded();await reducedPage.locator('.live-city-canvas[data-ready=true]').waitFor();
 const stopped=JSON.parse(await reducedPage.locator('.live-city-canvas').getAttribute('data-stats'));assert.equal(stopped.paused,false);assert.equal(stopped.reduced,true);assert.equal(stopped.quality,'low');
 await reducedPage.waitForTimeout(4000);
 const resumed=JSON.parse(await reducedPage.locator('.live-city-canvas').getAttribute('data-stats'));assert.equal(resumed.paused,false);assert.ok(resumed.elapsed>stopped.elapsed+1);
 for(const kind of ['road','water','pedestrian'])assert.ok(resumed.positions.some(p=>p.kind===kind&&stopped.positions.some(b=>b.id===p.id&&Math.hypot(b.x-p.x,b.y-p.y)>.0001)),kind+' resumes under reduced motion');
 assert.ok(await reducedPage.locator('.live-city-canvas').evaluate(node=>node.width>=node.getBoundingClientRect().width*2-1));
 await reducedPage.locator('.coastal-map').screenshot({path:'work/live-city/mobile-resumed.png'});await reducedContext.close();
 // Карточки: новый аккаунт только локальный, тот же путь, что в существующих quests-ui.
 const cardsContext=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const cards=await cardsContext.newPage();
 await cards.goto('http://127.0.0.1:5175/');
 await cards.evaluate(async()=>{const {newAccountGame}=await import('/src/accountGame.ts');const state=newAccountGame('Тест города');state.profile.onboardingComplete=true;state.coins=237;state.xp=400;localStorage.setItem('play-your-life-v1',JSON.stringify(state));});
 await cards.getByRole('button',{name:'Продолжить игру на этом устройстве'}).click();
 const oldSave=await cards.evaluate(()=>localStorage.getItem('play-your-life-v1'));
 await cards.locator('.home-dashboard').waitFor();
 assert.equal(await cards.locator('.home-spheres').count(),0,'Карточки сфер убраны с главной по правкам пользователя');
 await cards.locator('.pyl-tabbar').getByRole('button', { name: 'Ещё', exact: true }).click();
 await cards.locator('.pyl-more').getByRole('button',{name:/^Сферы жизни/}).click();
 await cards.locator('.sph-grid').scrollIntoViewIfNeeded();await cards.locator('.sph-grid img').first().waitFor();
 const sphereCount=await cards.evaluate(async()=>{const {spheres}=await import('/src/game.ts');return spheres.length;});
 assert.equal(await cards.locator('.sph-grid img[data-building-source="master-city"]').count(),sphereCount-3,'Девять зданий вырезаны с мастер-карты; Психология, Семья и Карьера имеют отдельные иллюстрации');
 assert.equal(await cards.locator('.sph-grid img[data-building-source="generated-placeholder"]').count(),3,'Психология, Семья и Карьера используют отдельные иллюстрации');
 assert.equal(await cards.locator('.sph-grid canvas').count(),0);
 for(const photo of await cards.locator('.sph-grid img[data-sphere]').all()){await photo.scrollIntoViewIfNeeded();await photo.evaluate(image=>image.decode());}
 assert.ok(await cards.evaluate(async()=>{const {sphereAssets}=await import('/src/sphereAssets.ts');return [...document.querySelectorAll('.sph-grid img[data-sphere]')].every(image=>image.naturalWidth>0&&image.getAttribute('src')===sphereAssets[image.dataset.sphere].buildingThumbnail);}),'Все фотографии загружены и соответствуют реестру');
 assert.equal(await cards.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await cards.locator('.sph-grid').screenshot({path:'work/live-city/sphere-cards-mobile.png'});
 await cards.locator('.pyl-tabbar').getByRole('button',{name:/^Главная/}).click();
 for(const width of [360,390,412,430]){await cards.setViewportSize({width,height:844});assert.equal(await cards.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'home overflow '+width);}
 await cards.reload();await cards.getByRole('button',{name:'Продолжить игру на этом устройстве'}).click();assert.equal(await cards.evaluate(()=>localStorage.getItem('play-your-life-v1')),oldSave);
 await cardsContext.close();await writeFile('work/live-city/browser-result.json',JSON.stringify({passed:true,results,errors},null,2));console.log(JSON.stringify({passed:true,viewports:results.map(r=>({width:r.width,fps:r.stats.fps,quality:r.stats.quality,counts:r.stats.counts})),errors},null,2));
} catch (error) {console.log('::error title=Live city UI::'+String(error.stack||error).slice(0,2500).replace(/%/g,'%25').replace(/\r/g,'%0D').replace(/\n/g,'%0A'));throw error;} finally {await browser?.close();if(server.exitCode===null&&server.signalCode===null){const stopped=once(server,'exit');server.kill('SIGTERM');await stopped;}}
