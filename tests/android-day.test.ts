import { parseQuickTask } from '../src/quickTask.ts';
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

test('Диктовка и ввод без даты учитывают выбранный день, явная дата важнее',()=>{
  const now=new Date(2026,11,24,10);
  assert.equal(parseQuickTask('Звонок 10:00–11:00',now,[],day).startsAt,day+'T10:00');
  assert.equal(parseQuickTask('Звонок завтра в 10:00',now,[],day).dueAt,'2026-12-25T10:00');
});
test('Перенос сохраняет одиночное время, изменение длительности создаёт интервал',()=>{
  const state=newAccountGame('Проверка');
  const q={...task,startsAt:undefined};
  state.quests=[q];
  const next=adjustTime(state,'local',q,day,855,915);
  assert.equal(next.quests[0].startsAt,undefined);
  assert.equal(rangeLabel(dayItems(next.quests,day)[0]),'14:15');
  assert.throws(()=>adjustTime(next,'local',q,day,840,870,true),/изменилась/);
  const expanded=adjustTime(next,'local',next.quests[0],day,855,930,true);
  assert.equal(rangeLabel(dayItems(expanded.quests,day)[0]),'14:15–15:30');
  const midnight={...task,...interval(day,1380,1440)};
  assert.equal(dayItems([midnight],'2026-12-27').length,0);
  state.quests=[midnight];
  assert.equal(rangeLabel(dayItems(adjustTime(state,'local',midnight,day,1380,1425,true).quests,day)[0]),'23:00–23:45');
});
