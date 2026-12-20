import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newAccountGame } from '../src/accountGame.ts';
import { targetDay, withDuration, dayWindows, timeLabel, clockTime } from '../src/dailyTools.ts';
import { applyBatch } from '../src/taskBatch.ts';
import { parseQuickTask } from '../src/quickTask.ts';
import { initialList, smartTasks, isPresets } from '../src/smartTasks.ts';
import { updateTaskSettings } from '../src/taskSettings.ts';
import { taskSchedule } from '../src/taskReminders.ts';
import type { Quest } from '../src/game.ts';

const today = '2026-12-22';
const stamp = (time: string) => Date.parse(today + 'T' + time);
const now = new Date(stamp('09:00'));
const parse = (s: string) => parseQuickTask(s,now);
const seed = newAccountGame('Проверка');
const q: Quest = { id:'1', name:'Годовой отчёт', ownerId:'a', done:false, xp:5, difficulty:'Simple', sphere:'tasks',
  startsAt:today + 'T10:00',dueAt:today + 'T11:00',details:{ reminders:[12],place:'Офис' },planning:{workflow:'doing'} };
const other = {...q, id:'2',name:'Черновик отчёта',startsAt:today + 'T10:30',dueAt:today + 'T12:15',planning:{dependencyIds:['1']}};
const game = {...seed,quests:[q,other]};
test('Разбор месяца, короткого дня, целого часа, недель и дней',()=>{
  assert.equal(parse('Встреча 3 января в 9').dueAt,'2027-01-03T09:00');
  assert.equal(parse('Кофе пт в 13 часов').dueAt,'2026-12-25T13:00');
  assert.equal(parse('Заказ через 2 недели').dueAt,'2027-01-05');
  assert.equal(parse('Заказ через 10 дней').dueAt,'2027-01-01');
  assert.deepEqual(parse('Отчёт 31 июня'),{name:'Отчёт 31 июня'});
  assert.deepEqual(parse('Книга пт через 2 недели'),{name:'Книга пт через 2 недели'});
});
test('Тихий режим и гибкое опережение не создают дополнительного автоматического сигнала',()=>{
  assert.deepEqual(parse('Заказ завтра в 9 без сигнала !закрепить'),{name:'Заказ',dueAt:'2026-12-23T09:00',details:{reminders:[]},pinned:true});
  assert.deepEqual(parse('Звонок 10:00 за 12 минут').details?.reminders,[12]);
  assert.equal(parse('Звонок 10:00 за 0 минут').dueAt,undefined);
  assert.equal(parse('Звонок 10:00 за 12 мин без сигнала').dueAt,undefined);
  assert.equal(parse('Звонок 10:00 за 43201 мин').dueAt,undefined);
});
test('Объединение пересечений, ограничение времени и исключение закрытых задач',()=>{
  const results = dayWindows([...game.quests,{...q,id:'3',done:true,startsAt:today+'T08:30'}],today,now.getTime(),25,'14:00');
  assert.deepEqual([...results.conflicts],['1','2']);
  assert.deepEqual(results.free,[{start:stamp('09:00'), end:stamp('10:00')},{start:stamp('12:15'),end:stamp('14:00')}]);
  assert.equal(results.next?.q.id,'1');
  assert.equal(dayWindows(game.quests,today,stamp('10:45'),30,'12:30').current.length,2);
  assert.equal(dayWindows(game.quests,today,stamp('10:45'),30,'12:30').free.length,0);
});
test('Длинный интервал, соседние блоки, одиночная отметка и полночь',()=>{
  const night = {...q,id:'3',startsAt:'2026-12-21T23:15',dueAt:today+'T10:00'};
  const single = {...q,id:'4',startsAt:undefined,dueAt:today+'T11:15'};
  const result = dayWindows([night,q,single],today,now.getTime(),20,'12:00');
  assert.equal(result.conflicts.size,0);
  assert.deepEqual(result.free,[{start:stamp('11:16'),end:stamp('12:00')}]);
  const boundary = {...single, dueAt: q.dueAt};
  const paired = dayWindows([q,boundary,{...boundary,id:'5'}],today,now.getTime(),20,'12:00');
  assert.deepEqual([...paired.conflicts],['4','5']);
  assert.equal(timeLabel(single,today),'11:15');
  assert.match(timeLabel(night,today),/21.*23:15.*10:00/);
});
test('Перенос сохраняет обе границы ночной задачи и сдвигает сигнал',()=>{
  const interval = {...q,startsAt:today+'T23:30',dueAt:'2026-12-23T00:15'};
  const result = updateTaskSettings({...game,quests:[interval]},interval.id,targetDay(interval,'2026-12-23')!);
  assert.equal(taskSchedule(result.quests)[0].at,Date.parse('2026-12-23T23:18'));
  assert.equal(clockTime(Date.parse(result.quests[0].dueAt!)),'00:15');
  assert.equal(withDuration(interval,90).dueAt,'2026-12-23T01:00');
  assert.equal(targetDay(interval,today),undefined);
});
test('Нет частичных изменений при чужом владельце, лимите дедлайна или отсутствии срока',()=>{
  const before = structuredClone(game);
  assert.throws(()=>applyBatch({...game,quests:[q,{...other,ownerId:'b'}]},'a',['1','2'],'pin',''));
  assert.throws(()=>applyBatch({...game,quests:[q,{...other,deadlineAt:today}]},'a',['1','2'],'week',''));
  assert.throws(()=>applyBatch({...game,quests:[q,{...other,startsAt:undefined,dueAt:undefined}]},'a',['1','2'],'week',''));
  assert.deepEqual(game,before);
});
test('Групповые операции сохраняют прочие поля и не затрагивают скрытые строки',()=>{
  let state = game;
  for (const [action,value] of [['pin',''],['review',''],['priority','critical'],['estimate','35'],['mute','']] as const)
    state = applyBatch(state,'a',['1'],action,value);
  assert.equal(state.quests[0].pinned,true);
  assert.equal(state.quests[0].estimateMinutes,35);
  assert.deepEqual(state.quests[0].planning,{workflow:'doing',urgent:true,needsReview:true});
  assert.deepEqual(state.quests[0].details,{reminders:[],place:'Офис'});
  assert.deepEqual(state.quests[1],other);
  for (const action of ['unpin','reviewed','auto','week'] as const) state = applyBatch(state,'a',['1'],action,'');
  assert.equal(taskSchedule(state.quests.slice(0,1))[0].at,Date.parse('2026-12-29T10:00'));
  assert.deepEqual(state.quests[0].details,{place:'Офис'});
  assert.ok(!state.quests[0].planning?.needsReview);
  assert.equal(applyBatch(state,'a',['1'],'clear','').quests[0].dueAt,undefined);
});
test('Новые условия поиска и совместимость подборок 0.98.0',()=>{
  const rows = [...game.quests, {...q,id:'3',pinned:true,deadlineAt:today,planning:{needsReview:true},name:'Годовой отчёт черновик'}];
  const find = (extra:Partial<typeof initialList>) => smartTasks(rows,seed,{...initialList,...extra},today).map(t=>t.id);
  assert.deepEqual(find({query:'"годовой отчет" -черновик'}),['1']);
  assert.deepEqual(find({workflow:'doing',time:'morning'}),['1']);
  assert.deepEqual(find({pinned:true,review:true,deadlineRange:'today'}),['3']);
  assert.deepEqual(find({period:'custom',from:today,to:today,blocked:'yes'}),['2']);
  assert.deepEqual(find({period:'custom',from:'2026-12-23'}),[]);
  assert.equal(isPresets([{name:'Мои',filters:{source:'all',sort:'pinned',completed:false,query:'',period:'',sphere:'',project:'',label:'',priority:'',length:'',reminder:'',repeating:false,checklist:false,deadline:false,flat:false}}]),true);
});
