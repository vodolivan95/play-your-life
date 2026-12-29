import test from 'node:test';
import assert from 'node:assert/strict';
import {dayDefaults as p, dayBlocks, clusters, dayLoad, dayScale, isDayPrefs, shiftBlock, clock} from '../src/dayLayout.ts';
const task=(id:string,a:number,b:number)=>({quest:{id,name:id,sphere:'career',done:false,difficulty:'Simple',xp:5},day:'2026-12-29',start:clock(a),end:clock(b)});
const tasks=[task('work',600,1140),task('meet',660,750),task('call',690,780),task('lunch',780,840)];
const blocks=dayBlocks(tasks,p);
test('Длинный фон не сужает встречи. Обед начинается на границе',()=>{
  assert.equal(blocks[0].mode,'rail');
  const groups=clusters(blocks.slice(1),dayScale(blocks,p).position);
  assert.deepEqual(groups.map(g=>g.ends.length),[2,1]);
  assert.equal(dayBlocks(tasks,{...p,overrides:{work:'pin'}})[0].mode,'pin');
  assert.equal(dayBlocks(tasks.slice(0,2),p)[0].mode,'background');
  assert.equal(dayBlocks(tasks.slice(0,1),p)[0].mode,'column');
});
test('Загрузка по объединению интервалов и переключатель фона',()=>{
  const load=dayLoad(tasks,blocks,p);
  assert.equal(load.busy,180);
  assert.equal(load.free,720);
  assert.deepEqual([...load.conflicts],['meet','call']);
  assert.deepEqual(load.gaps,[{start:420,end:660},{start:840,end:1320}]);
  assert.equal(dayLoad(tasks,blocks,{...p,countBackground:true}).busy,540);
});
test('Шкала обратима после сжатия, переноса и смены масштаба',()=>{
  for(const height of [24,32,70,150]){
    const s=dayScale(blocks,{...p,height,fold:true,compactGaps:true});
    for(let i=0;i<=1440;i++) assert.ok(Math.abs(s.time(s.position(i))-i)<1e-6);
  }
  assert.deepEqual(shiftBlock(blocks[1],'move',900),{start:1349,end:1439});
  assert.deepEqual(shiftBlock(blocks[1],'start',300),{start:735,end:750});
  assert.deepEqual(shiftBlock(blocks[1],'end',-500),{start:660,end:675});
});
test('Сохранённые виды проходят валидацию',()=>{
  assert.ok(isDayPrefs(p));
  for (const bad of [{from:22},{overrides:null},{overrides:{x:'unknown'}},{step:0},{height:-3}]) assert.ok(!isDayPrefs({...p,...bad}));
});
