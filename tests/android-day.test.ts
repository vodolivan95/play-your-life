import test from 'node:test';
import assert from 'node:assert/strict';
import { dayItems, freeHours, interval, rangeLabel, adjustTime } from '../src/androidDay.ts';
import { timedColumnsForDay } from '../src/tasksCalendar.ts';
import type { Quest } from '../src/game.ts';
import { newAccountGame } from '../src/accountGame.ts';

const day='2026-12-26';
const task:Quest={id:'a',name:'Проверка',sphere:'health',difficulty:'Simple',done:false,xp:5,...interval(day,780,840)};
test('Лента и календарь используют один интервал, даже при пересечении',()=>{
  const second={...task,id:'b',...interval(day,810,870)};
  const items=dayItems([task,second,{...task,id:'no',wontDo:true}],day);
  assert.deepEqual(items.map(rangeLabel),['13:00–14:00','13:30–14:30']);
  assert.deepEqual(timedColumnsForDay(items,day).map(x=>x.lanes),[2,2]);
  assert.deepEqual(freeHours(items).filter(m=>m>=720 && m<960),[720,900]);
});
test('Одна отметка не получает вымышленного окончания, дата без часов отделена',()=>{
  assert.deepEqual(dayItems([{...task,startsAt:undefined},{...task,id:'b',dueAt:day,startsAt:undefined}],day).map(rangeLabel),['14:00','Без времени']);
});
test('Ночной интервал и защита от устаревшей правки',()=>{
  const night={...task,startsAt:day+'T23:30',dueAt:'2026-12-27T00:30'};
  assert.equal(rangeLabel(dayItems([night],day)[0]),'23:30–24:00');
  assert.equal(rangeLabel(dayItems([night],'2026-12-27')[0]),'00:00–00:30');
  assert.equal(interval(day,1380,1440).dueAt,'2026-12-27T00:00');
  const state=newAccountGame('Проверка');
  state.quests=[{...task,done:true}];
  assert.throws(()=>adjustTime(state,'local',task,day,700,780),/изменилась/);
  assert.throws(()=>interval(day,780,760));
});
