import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newAccountGame } from '../src/accountGame.ts';
import { saveCustomQuest } from '../src/personalQuests.ts';
import { parseQuickTask } from '../src/quickTask.ts';
import { deadlineText, initialList, isPresets, smartTasks, type SmartList } from '../src/smartTasks.ts';
import { taskSchedule } from '../src/taskReminders.ts';
import { completeQuest, type Quest } from '../src/game.ts';

const now = new Date(2026, 11, 31, 23, 45);
const labels = [{id:'work',name:'Работа'}, {id:'home',name:'Мой дом'}];
const parse = (s: string) => parseQuickTask(s, now, labels);

test('Одна строка создаёт ровно одну задачу и один сигнал до начала ночного интервала', () => {
  const task = parse('Отчёт завтра с 23:30 до 1:15 за 15 мин !!! на 45 мин #работа');
  assert.deepEqual(task, {name:'Отчёт', startsAt:'2027-01-01T23:30', dueAt:'2027-01-02T01:15', priority:'high', planning:{urgent:true}, estimateMinutes:45, labelId:'work', details:{reminders:[15]}});
  const game = newAccountGame('Проверка');
  game.taskLabels = labels;
  const next = saveCustomQuest(game,{...task, sphere:'tasks', difficulty:'Simple'}, 'u1');
  const scheduled = taskSchedule(next.quests, 'u1');
  assert.equal(scheduled.length,1);
  assert.equal(scheduled[0].at, new Date(2027,0,1,23,15).getTime());
  assert.equal(scheduled[0].priority, 'Критичный');
  assert.equal(taskSchedule(next.quests,'u2').length,0);
});
test('Локальные дни, следующий год, через полночь, метка из двух слов, повторы', () => {
  assert.deepEqual(parse('Звонок через 30 минут'),{name:'Звонок',dueAt:'2027-01-01T00:15'});
  assert.equal(parse('Звонок в пятницу в 8:05').dueAt,'2027-01-01T08:05');
  assert.equal(parse('Звонок 2.01').dueAt,'2027-01-02');
  assert.equal(parse('Звонок 29.02.2028').dueAt,'2028-02-29');
  assert.deepEqual(parse('Полив по будням #«Мой дом»'),{name:'Полив',dueAt:'2026-12-31',repeat:'weekdays',labelId:'home'});
  assert.equal(parse('Сверка каждый месяц').repeat,'monthly');
  assert.equal(parse('План каждую неделю').repeat,'weekly');
  assert.equal(parse('Почта каждый день').repeat,'daily');
  assert.equal(parse('Звонок послезавтра в 10:00 за 1 час').details?.reminders?.[0],60);
  assert.equal(parse('Звонок сегодня 10:00–11:00').startsAt,'2026-12-31T10:00');
});
test('Не теряем неоднозначные фразы, незнакомые метки и некорректные даты', () => {
  for (const name of ['Завтра', 'Отчёт за 10 минут','Книга завтра сегодня', 'Тест 31.02', 'Старт завтра в 25:45', 'Старт 25:70', 'Сегодня в 10:00', 'Тест #новая', 'Купить молоко', 'А завтра через час в 10:00 в 12:00', 'Старт в 12:00 или 13:30', 'Звонок 10:10-10:10', 'Задача на 0 минут']) {
    assert.deepEqual(parse(name),{name});
  }
});

const state = {goals:[], taskLabels:labels};
const today = '2026-12-31';
const base: Quest = {id:'1', name:'Сверка', sphere:'tasks', xp:10, difficulty:'Simple', done:false};
const tasks: Quest[] = [
  {...base,startsAt:'2026-12-28T12:15',dueAt:'2027-01-01T12:15',priority:'high',planning:{urgent:true},estimateMinutes:30,deadlineAt:'2027-01-02'},
  {...base,id:'2',name:'Отчёт',labelId:'work',dueAt:'2027-01-06T16:30',tickTickSharedAt:'2026-12-26',tickTickRepeatFlag:'RRULE:FREQ=DAILY',details:{reminders:[]},estimateMinutes:10,subtasks:[{id:'one',title:'Проверить прибыль',done:false}]},
  {...base,id:'3',dueAt:'2027-01-07',done:true},
  {...base,id:'4',planning:{archivedAt:today}},
  {...base,id:'5',dueAt:'2027-01-07'},
  {...base,id:'6',dueAt:'2026-12-30',repeat:'weekly'},
  {...base,id:'7'},
];
const ids = (filter: Partial<SmartList>) => smartTasks(tasks,state,{...initialList,...filter},today).map(q => q.id);
test('Семь календарных дней, многодневная задача без дублей, завершённые и архив', () => {
  assert.deepEqual(ids({period:'week'}),['1','2']);
  assert.deepEqual(ids({period:'tomorrow'}),['1']);
  assert.deepEqual(ids({period:'late'}),['6']);
  assert.deepEqual(ids({period:'none'}),['7']);
  assert.deepEqual(ids({completed:true}),['1','2','3','5','6','7']);
  assert.deepEqual(ids({deadline:true}),['1']);
  assert.equal(deadlineText(tasks[0],today),'До дедлайна 2 дня');
});
test('Сочетание фильтров, поиск по чек-листу, автоматический и выключенный сигнал', () => {
  assert.deepEqual(ids({query:'прибыль отчет',source:'ticktick',priority:'normal',length:'15',label:'work',checklist:true,reminder:'no',repeating:true}),['2']);
  assert.deepEqual(ids({priority:'critical',reminder:'yes'}),['1']);
  assert.deepEqual(ids({source:'game',repeating:true}),['6']);
  assert.deepEqual(ids({length:'30',sort:'estimate'}),['2','1']);
  assert.deepEqual(ids({period:'week',sort:'time'}),['1','2']);
  assert.deepEqual(ids({sort:'priority'}).slice(0,1),['1']);
  assert.deepEqual(tasks.map(t=>t.id),['1','2','3','4','5','6','7']);
});
test('Повреждённые или неполные настройки списка не применяются', () => {
  assert.equal(isPresets([{name:'Мои',filters:initialList}]),true);
  assert.equal(isPresets([{name:'Мои',filters:{}}]),false);
  assert.equal(isPresets([null]),false);
});

test('Повтор из быстрого ввода сохраняет время, ночной интервал и выбранный сигнал', t => {
  const friday = new Date(2026, 11, 18, 8);
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 19, 2).getTime() });
  const repeat = (text: string) => {
    const input = parseQuickTask(text, friday);
    const game = saveCustomQuest(newAccountGame('Проверка'), { ...input, sphere: 'tasks', difficulty: 'Simple' }, 'u1');
    const task = game.quests.at(-1)!;
    const updated = completeQuest(game, task.id);
    const copies = updated.quests.filter(q => q.repeatParentId === task.id);
    assert.equal(copies.length, 1);
    return taskSchedule(copies, 'u1');
  };
  const morning = repeat('Разминка по будням 09:00');
  assert.equal(morning.length, 1);
  assert.equal(morning[0].at, new Date(2026, 11, 21, 9).getTime());
  const night = repeat('Смена каждый день 23:30–01:15 за 12 минут');
  assert.equal(night.length, 1);
  assert.equal(night[0].at, new Date(2026, 11, 19, 23, 18).getTime());
  assert.equal(night[0].end, new Date(2026, 11, 20, 1, 15).getTime());
  assert.equal(repeat('Разминка каждый день 09:00 без сигнала').length, 0);
  assert.equal(repeat('Запись каждый день').length, 0);
});
