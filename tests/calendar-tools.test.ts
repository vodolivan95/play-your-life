import test from 'node:test';
import assert from 'node:assert/strict';
import { type Quest, type Goal } from '../src/game.ts';
import { agendaDefaults, agendaGroups, availability, backlog, emptySearch, findEvents, isAgendaSettings, isSavedSearch, priority } from '../src/calendarTools.ts';
import { calendarItems, tickTickCalendarItems } from '../src/tasksCalendar.ts';

const today = '2026-12-20';
const now = new Date(today+'T12:00');
const task = (id:string, fields:Partial<Quest>={}):Quest=>({
  id,name:id,sphere:'career',difficulty:'Simple',xp:5,done:false,dueAt:today,...fields,
});
const context = { goals:[{id:'p',name:'Клиент',stages:[{id:'s',name:'Защита'}]}] as Goal[],
  labels:[{id:'l',name:'Срочно'}], pending:new Set(['A']) };
const a = task('A',{goalId:'p',stageId:'s',notes:'Годовой отчёт',labelId:'l',priority:'high',
  pinned:true,repeat:'weekly',subtasks:[{id:'1',title:'Таблицы',done:false}],deadlineAt:today});
const b = task('B',{dueAt:today+'T14:30',tickTickSharedAt:'2026-01-01',estimateMinutes:10});
const c = task('C',{startsAt:'2026-12-18',dueAt:'2026-12-22',done:true});
const remote = tickTickCalendarItems([{remote:{id:'r',title:'Звонок',projectId:'pr',dueDate:'2026-12-21',repeatFlag:'FREQ=DAILY'},projectId:'pr',sphere:'health'}]);
const events = [...calendarItems([a,b,c]),...remote];
function search(fields:Partial<typeof emptySearch>) {
  return findEvents(events,{...emptySearch,...fields},context,today,now).map(i=>i.quest.id);
}
test('поиск по фразе, заметке, пункту, проекту, этапу и метке',()=>{
  assert.deepEqual(search({query:'"годовой отчет" таблицы защита клиент срочно -черновик'}),['A']);
  assert.deepEqual(search({query:'"годовой отчет" -таблицы'}),[]);
  assert.deepEqual(search({query:'-Звонок'}),['A','B','C']);
});
test('фильтры календаря пересекаются и не меняют исходные задачи',()=>{
  assert.deepEqual(search({label:'l',stage:'s',project:'p',priority:'high',sphere:'career',pending:true,
    timing:'all',repeating:true,deadline:true,checklist:true,pinned:true,reminder:'no',source:'local'}),['A']);
  assert.deepEqual(search({status:'done',timing:'span',project:'-'}),['C']);
  assert.deepEqual(search({source:'remote',repeating:true}),['ticktick:r']);
  assert.deepEqual(search({source:'linked',timing:'clock',reminder:'yes'}),['B']);
  assert.deepEqual(search({source:'remote',reminder:'no'}),[]);
  assert.equal(priority({...a,planning:{urgent:true}}),'critical');
  assert.equal(events.length,4);
});
test('периоды включают пересекающиеся задачи единожды, неверные границы ничего не показывают',()=>{
  assert.deepEqual(search({period:'custom',from:today,to:today}),['A','B','C']);
  assert.deepEqual(search({period:'custom',from:today,to:'2026-12-19'}),[]);
  assert.deepEqual(search({period:'tomorrow'}),['C','ticktick:r']);
  assert.deepEqual(search({period:'week'}),['A','B','C','ticktick:r']);
  assert.deepEqual(search({period:'past'}),['C']);
  assert.deepEqual(search({period:'late'}),[]);
});
test('скользящие 24 часа граничат в текущую минуту без повторов',()=>{
  const items = calendarItems(['2026-12-19T12:00','2026-12-20T11:59','2026-12-20T12:00','2026-12-21T11:59','2026-12-21T12:00'].map((dueAt,i)=>task(String(i),{dueAt})));
  const ids = (period:string)=>findEvents(items,{...emptySearch,period},context,today,now).map(i=>i.quest.id);
  assert.deepEqual(ids('next24'),['2','3']);
  assert.deepEqual(ids('last24'),['0','1']);
});
test('группировка и сортировка не переставляют исходные элементы',()=>{
  const list = calendarItems([c,b,a]);
  const sort = (order:string)=>agendaGroups(list,{...agendaDefaults,sort:order},context)[0][1].map(i=>i.quest.id);
  assert.deepEqual(sort('priority'),['A','B','C']);
  assert.deepEqual(sort('estimate'),['B','A','C']);
  assert.deepEqual(sort('pin'),['A','B','C']);
  assert.deepEqual(sort('name'),['A','B','C']);
  assert.deepEqual(agendaGroups(list,{...agendaDefaults,group:'project'},context).map(g=>g[0]),['Без проекта','Клиент']);
  assert.deepEqual(agendaGroups(list,{...agendaDefaults,group:'label'},context).map(g=>g[0]),['Без метки','Срочно']);
  assert.deepEqual(agendaGroups(list,{...agendaDefaults,group:'time'},context).map(g=>g[0]),['Весь день','День']);
  assert.deepEqual(list.map(i=>i.quest.id),['C','B','A']);
});
test('вложенные пересечения занимают время один раз, соседние блоки не конфликтуют',()=>{
  const items = calendarItems([['07:00','10:00'],['09:45','11:30'],['10:00','11:00'],['11:30','13:00'],['16:00','23:00']].map(([start,end],i)=>
    task(String(i),{startsAt:today+'T'+start,dueAt:today+'T'+end})));
  const result = availability(items,today,agendaDefaults,today,now);
  assert.equal(result.busy,540);
  assert.deepEqual(result.gaps,[{start:780,end:960}]);
  assert.deepEqual(result.conflicts.map(i=>i.quest.id),['0','1','2']);
});
test('ночной интервал, выбранные часы, выполненные дела и прошлые даты',()=>{
  const items = calendarItems([task('Ночь',{startsAt:today+'T18:00',dueAt:'2026-12-21T09:00'}),a,{...b,done:true}]);
  assert.deepEqual(availability(items,today,agendaDefaults,today,now).gaps,[{start:721,end:1080}]);
  assert.deepEqual(availability(items,'2026-12-21',agendaDefaults,today,now).gaps,[{start:540,end:1200}]);
  assert.deepEqual(availability(items,'2026-12-19',agendaDefaults,today,now).gaps,[]);
});
test('планирование исключает архив, отказы и выполненные задачи',()=>{
  const list = [task('заём',{dueAt:undefined}),task('долг',{dueAt:'2026-12-01'}),task('x',{dueAt:undefined,wontDo:true}),
    task('y',{dueAt:undefined,planning:{archivedAt:today}}),task('z',{dueAt:undefined,done:true})];
  assert.deepEqual(backlog(list,today,false,'ЗАЕМ').map(q=>q.id),['заём']);
  assert.deepEqual(backlog(list,today,true,'').map(q=>q.id),['долг']);
  assert.ok(isAgendaSettings(agendaDefaults));
  for (const patch of [{start:'25:00'},{end:'07:00'},{sort:'other'},{gap:'0'},{compact:1}]) assert.ok(!isAgendaSettings({...agendaDefaults,...patch}));
});

test('календарь не загружает повреждённые или посторонние параметры поиска',()=>{
  assert.equal(isSavedSearch({...emptySearch,query:'Звонок'}),true);
  for (const bad of [null, [], {}, {...emptySearch,query:2}, {...emptySearch,query:'я'.repeat(257)}, {...emptySearch,other:true}]) {
    assert.equal(isSavedSearch(bad),false);
  }
});
