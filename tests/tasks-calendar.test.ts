import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addDays,
  calendarDays,
  calendarItem,
  mergeCalendarItems,
  calendarSegmentsForDay,
  timedColumnsForDay,
  daySummary,
  itemsForDay,
  mondayOf,
  nextItem,
  questsForCalendarDay,
  reconcileCalendar,
  shiftAnchor,
  tickTickCalendarItems,
  weekLoad,
} from '../src/tasksCalendar.ts';
import type { Quest } from '../src/game.ts';

const quest = (over: Partial<Quest>): Quest => ({
  id: 'q',
  name: 'Задача',
  sphere: 'health',
  xp: 20,
  done: false,
  difficulty: 'medium',
  ...over,
});

test('календарь: недели начинаются с понедельника', () => {
  assert.equal(mondayOf('2026-10-18'), '2026-10-12');
  assert.equal(mondayOf('2026-10-12'), '2026-10-12');
  assert.equal(addDays('2026-10-31', 1), '2026-11-01');
});

test('календарь: число дней в видах', () => {
  assert.equal(calendarDays('day', '2026-10-18').length, 1);
  assert.deepEqual(calendarDays('week', '2026-10-18')[0], '2026-10-12');
  assert.equal(calendarDays('twoWeeks', '2026-10-18').length, 14);
  const month = calendarDays('month', '2026-10-18');
  assert.equal(month.length % 7, 0);
  assert.equal(month[0], '2026-09-28');
  assert.equal(month.length, 35);
  assert.equal(calendarDays('month', '2026-11-10').length, 42);
});

test('календарь: стрелки сдвигают день, неделю, две недели и месяц', () => {
  assert.equal(shiftAnchor('day', '2026-10-18', 1), '2026-10-19');
  assert.equal(shiftAnchor('week', '2026-10-18', -1), '2026-10-11');
  assert.equal(shiftAnchor('twoWeeks', '2026-10-18', 1), '2026-11-01');
  assert.equal(shiftAnchor('month', '2026-10-18', 1), '2026-11-01');
  assert.equal(shiftAnchor('month', '2026-01-31', -1), '2025-12-01');
});

test('календарь: задача без срока не попадает в календарь', () => {
  assert.equal(calendarItem(quest({})), undefined);
  const item = calendarItem(quest({ dueAt: '2026-10-20' }));
  assert.equal(item?.day, '2026-10-20');
  assert.equal(item?.start, undefined);
});

test('календарь: время берётся из срока и начала с временем', () => {
  const local = (h: number, m: number) => new Date(2026, 9, 20, h, m).toISOString();
  for (const [startsAt,dueAt] of [['2026-10-20T00:00','2026-10-20T00:30'],[local(0,0),local(0,30)]]) {
    const midnight = calendarItem(quest({startsAt,dueAt}));
    assert.deepEqual([midnight?.start,midnight?.end], ['00:00','00:30']);
  }
  const due = calendarItem(quest({ dueAt: local(15, 0) }));
  assert.equal(due?.start, '15:00');
  assert.equal(due?.end, '16:00');
  const range = calendarItem(quest({ startsAt: local(9, 30), dueAt: local(11, 0) }));
  assert.equal(range?.start, '09:30');
  assert.equal(range?.end, '11:00');
});

test('календарь: многодневный timed-период показывает начало, продолжение и конец через границу месяца', () => {
  const startsAt = new Date(2026, 9, 30, 9, 15).toISOString();
  const dueAt = new Date(2026, 10, 2, 16, 45).toISOString();
  const item = calendarItem(quest({ id: 'span', startsAt, dueAt }));
  assert.ok(item);
  assert.equal(item.day, '2026-11-02', 'базовая запись остаётся прикреплена к сроку');
  assert.equal(item.start, undefined, 'интервал через полночь не становится фиктивным часовым событием');
  assert.equal(item.end, undefined);
  assert.equal(item.spanStartDay, '2026-10-30');
  assert.equal(item.spanEndDay, '2026-11-02');
  assert.equal(item.spanStartTime, '09:15');
  assert.equal(item.spanEndTime, '16:45');
  const items = [item];
  assert.deepEqual(calendarSegmentsForDay(items, '2026-10-29'), []);
  assert.equal(calendarSegmentsForDay(items, '2026-10-30')[0].spanPart, 'start');
  assert.equal(calendarSegmentsForDay(items, '2026-10-31')[0].spanPart, 'middle');
  assert.equal(calendarSegmentsForDay(items, '2026-11-01')[0].spanPart, 'middle');
  assert.equal(calendarSegmentsForDay(items, '2026-11-02')[0].spanPart, 'end');
  assert.deepEqual(itemsForDay(items, '2026-10-31'), [], 'обычный список задач и summary не размножаются по сегментам');
  assert.equal(daySummary(items, '2026-10-31').plan, 0);
  assert.equal(daySummary(items, '2026-11-02').plan, 20);
  assert.deepEqual(calendarSegmentsForDay(items, '2026-11-03'), []);
});

test('календарь: date-only диапазон включительно проходит через границу года без времени', () => {
  const item = calendarItem(quest({ id: 'all-day-span', startsAt: '2026-12-31', dueAt: '2027-01-02' }));
  assert.ok(item);
  assert.equal(item.spanStartDay, '2026-12-31');
  assert.equal(item.spanEndDay, '2027-01-02');
  assert.equal(item.spanStartTime, undefined);
  assert.equal(item.spanEndTime, undefined);
  assert.equal(calendarSegmentsForDay([item], '2027-01-01')[0].spanPart, 'middle');
  assert.equal(calendarSegmentsForDay([item], '2027-01-02')[0].spanPart, 'end');
});

test('календарь: дневной список — сначала без времени, потом по времени', () => {
  const local = (h: number) => new Date(2026, 9, 20, h, 0).toISOString();
  const items = [
    calendarItem(quest({ id: 'a', name: 'В два', dueAt: local(14) })),
    calendarItem(quest({ id: 'b', name: 'Весь день', dueAt: '2026-10-20' })),
    calendarItem(quest({ id: 'c', name: 'В десять', dueAt: local(10) })),
    calendarItem(quest({ id: 'd', name: 'Другой день', dueAt: '2026-10-21' })),
  ].filter((item) => item !== undefined);
  assert.deepEqual(itemsForDay(items, '2026-10-20').map((i) => i.quest.id), ['b', 'c', 'a']);
});

test('список на сегодня включает только задачи, назначенные на точный день календаря', () => {
  const tasks = [
    quest({ id: 'yesterday', dueAt: '2026-10-19' }),
    quest({ id: 'today-later', name: 'Позже', dueAt: '2026-10-20T14:00:00' }),
    quest({ id: 'today-all-day', name: 'Весь день', dueAt: '2026-10-20' }),
    quest({ id: 'tomorrow', dueAt: '2026-10-21' }),
    quest({ id: 'undated' }),
  ];
  assert.deepEqual(
    questsForCalendarDay(tasks, '2026-10-20').map((q) => q.id),
    ['today-all-day', 'today-later'],
  );
});

test('календарь показывает новые датированные задачи TickTick без импорта в игру и не показывает задачи без даты', () => {
  const items = tickTickCalendarItems([
    { projectId: 'work', sphere: 'health', remote: { id: 'remote-all-day', projectId: 'work', title: 'Событие на весь день', dueDate: '2026-10-28T00:00:00+0300' } },
    { projectId: 'work', sphere: 'health', remote: { id: 'remote-timed', projectId: 'work', title: 'Встреча', dueDate: '2026-10-28T19:30:00+0300' } },
    { projectId: 'work', sphere: 'health', remote: { id: 'remote-undated', projectId: 'work', title: 'Без даты' } },
  ]);
  const timedDate = new Date('2026-10-28T19:30:00+0300');
  const timedClock = `${String(timedDate.getHours()).padStart(2, '0')}:${String(timedDate.getMinutes()).padStart(2, '0')}`;
  assert.deepEqual(items.map((item) => [item.remoteId, item.day, item.start, item.source]), [
    ['remote-all-day', '2026-10-28', undefined, 'ticktick'],
    ['remote-timed', items[1].day, timedClock, 'ticktick'],
  ]);
  assert.equal(items[0].quest.id, 'ticktick:remote-all-day');
  assert.equal(items[0].quest.xp, 0, 'календарная проекция не выдаёт игровую награду');
});

test('календарь TickTick сохраняет исходные Europe/Moscow даты и часы независимо от зоны браузера', () => {
  const previousTimezone = process.env.TZ;
  process.env.TZ = 'UTC';
  try {
    const items = tickTickCalendarItems([
      { projectId: 'work', sphere: 'health', remote: {
        id: 'doctor', projectId: 'work', title: 'Запись к врачу',
        startDate: '2026-11-05T12:00:17+0300', dueDate: '2026-11-05T14:30:17+0300', timeZone: 'Europe/Moscow',
      } },
      { projectId: 'work', sphere: 'health', remote: {
        id: 'early', projectId: 'work', title: 'Ранняя встреча',
        dueDate: '2026-11-05T02:30:00+0300', timeZone: 'Europe/Moscow',
      } },
      { projectId: 'work', sphere: 'health', remote: {
        id: 'all-day', projectId: 'work', title: 'Весь день',
        dueDate: '2026-11-05T00:00:00+0300', timeZone: 'Europe/Moscow',
      } },
    ]);
    assert.deepEqual(items.map(item => [item.day, item.start, item.end]), [
      ['2026-11-05', '12:00', '14:30'],
      ['2026-11-05', '02:30', '03:30'],
      ['2026-11-05', undefined, undefined],
    ]);
  } finally {
    if (previousTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = previousTimezone;
  }
});

test('многодневная запись TickTick отображается сегментом в каждом покрытом дне и остаётся read-only', () => {
  const [item] = tickTickCalendarItems([
    { projectId: 'work', sphere: 'health', remote: {
      id: 'remote-span', projectId: 'work', title: 'Интервал TickTick',
      startDate: '2026-10-28T12:00:00+0300', dueDate: '2026-10-31T12:00:00+0300',
    } },
  ]);
  assert.ok(item);
  const middle = calendarSegmentsForDay([item], '2026-10-29')[0];
  assert.equal(middle?.source, 'ticktick');
  assert.equal(middle?.remoteId, 'remote-span');
  assert.equal(middle?.spanPart, 'middle');
  assert.equal(middle?.quest.xp, 0);
});

test('календарь: сводка дня, ближайшая задача и нагрузка недели', () => {
  const items = [
    calendarItem(quest({ id: 'a', dueAt: '2026-10-18', done: true, xp: 10 })),
    calendarItem(quest({ id: 'b', dueAt: '2026-10-18', xp: 30 })),
    calendarItem(quest({ id: 'c', dueAt: '2026-10-20' })),
  ].filter((item) => item !== undefined);
  const summary = daySummary(items, '2026-10-18');
  assert.equal(summary.count, 2);
  assert.equal(summary.done, 1);
  assert.equal(summary.percent, 50);
  assert.equal(summary.plan, 40);
  assert.equal(summary.earned, 10);
  assert.equal(nextItem(items, new Date(2026, 9, 18, 12, 0))?.quest.id, 'b');
  const load = weekLoad(items, '2026-10-18');
  assert.equal(load.length, 7);
  assert.equal(load[6].count, 2);
  assert.equal(weekLoad(items, '2026-10-20')[1].count, 1);
});

test('календарь: список, високосный год и три дня через границу года', () => {
  const leap = calendarDays('year', '2028-02-29');
  assert.equal(leap.length, 366);
  assert.equal(leap.at(-1), '2028-12-31');
  assert.equal(shiftAnchor('year', '2028-02-29', 1), '2029-02-01');
  assert.deepEqual(calendarDays('list', '2026-12-20'), calendarDays('month', '2026-12-20'));
  assert.deepEqual(calendarDays('threeDays', '2026-12-31'), ['2026-12-31','2027-01-01','2027-01-02']);
  assert.equal(shiftAnchor('threeDays', '2027-01-03', -1), '2026-12-31');
});

test('календарь: пересечения занимают соседние колонки, затем ширина восстанавливается', () => {
  const day = '2026-12-20';
  const items = [['09:00','10:00'],['09:30','11:30'],['10:00','11:00'],['11:30','12:00']]
    .map(([start,end],i) => ({day,start,end,quest:quest({id:String(i)})}));
  const blocks = timedColumnsForDay([...items.reverse(), {day,quest:quest({})}], day);
  assert.deepEqual(blocks.map(b => [b.lane,b.lanes]), [[0,2],[1,2],[0,2],[0,1]]);
});

test('календарь: связанная завершённая задача и её копия из кэша отображаются один раз', () => {
  const title = 'Повторяющаяся задача';
  const date = '2026-12-09';
  const local = quest({ id: 'local', name: title, done: true, dueAt: date, tickTickTaskId: 'linked' });
  const unrelated = quest({ id: 'unrelated', name: title, done: true, dueAt: date });
  const incoming = ['linked', 'another'].map(id => ({
    projectId: 'p', sphere: 'health', remote: { id, projectId: 'p', title, dueDate: date, status: 2 },
  }));
  const items = mergeCalendarItems([local, unrelated], incoming);
  assert.deepEqual(itemsForDay(items, date).map(x => x.quest.id), ['local', 'unrelated', 'ticktick:another']);
  assert.equal(items[0].quest, local, 'сохраняем действия и статус локальной карточки');
  assert.equal(incoming.length, 2, 'исходный кэш не изменяется');
});

test('календарь: внешняя запись с датой остаётся, если локальная связанная задача без даты', () => {
  const local = quest({ tickTickTaskId: 'linked' });
  const incoming = [{ projectId: 'p', sphere: 'health', remote: { id: 'linked', projectId: 'p', title: 'Внешняя', dueDate: '2026-12-09' } }];
  assert.deepEqual(mergeCalendarItems([local], incoming).map(x => x.quest.id), ['ticktick:linked']);
});

test('календарь: подтверждённая внешняя дата важнее старой даты того же ID из кэша', () => {
  const snapshot = { id: 'moved', projectId: 'p', title: 'Переехала', dueDate: '2026-12-10', status: 2 };
  const incoming = [
    { projectId: 'p', sphere: 'health', remote: snapshot },
    { projectId: 'p', sphere: 'health', remote: { ...snapshot, dueDate: '2026-12-09' } },
  ];
  const items = mergeCalendarItems([], incoming);
  assert.deepEqual(items.map(x => [x.remoteId, x.day]), [['moved', '2026-12-10']]);
});


test('календарь: при получении облачной связи пересчитывает снимок без скрытия отдельного повторения', () => {
  const local = quest({ id: 'local', dueAt: '2026-12-10', done: true });
  const remote = { id: 'linked', projectId: 'p', title: local.name, dueDate: '2026-12-09', status: 2 };
  const cached = [
    { projectId: 'p', sphere: 'health' as const, remote },
    { projectId: 'p', sphere: 'health' as const, remote: { ...remote, id: 'next-occurrence' } },
  ];
  const before = reconcileCalendar([], {}, new Map(), cached);
  assert.equal(mergeCalendarItems(before.local, before.remote).length, 2);
  const links = { local: { remoteId: 'linked', local: '', remote: '' } };
  const after = reconcileCalendar([local], links, new Map(), cached);
  assert.deepEqual(mergeCalendarItems(after.local, after.remote).map(x => [x.quest.id, x.day]), [
    ['local', '2026-12-10'], ['ticktick:next-occurrence', '2026-12-09'],
  ]);
  assert.equal(cached.length, 2);
});

test('календарь: подтверждённое снятие даты или удаление не возвращает строку из кэша', () => {
  const local = quest({ id: 'local', dueAt: '2026-12-09' });
  const remote = { id: 'linked', projectId: 'p', title: local.name, dueDate: local.dueAt, status: 2 };
  const cached = [{ projectId: 'p', sphere: 'health' as const, remote }];
  const links = { local: { remoteId: 'linked', local: '', remote: '' } };
  for (const confirmed of [null, { ...remote, dueDate: undefined }]) {
    const snapshot = new Map([['linked', { localDue: local.dueAt, localDone: local.done, remote: confirmed }]]);
    const hidden = reconcileCalendar([local], links, snapshot, cached);
    assert.deepEqual(mergeCalendarItems(hidden.local, hidden.remote), []);
    const moved = reconcileCalendar([{ ...local, dueAt: '2026-12-10' }], links, snapshot, cached);
    assert.deepEqual(mergeCalendarItems(moved.local, moved.remote).map(x => x.day), ['2026-12-10']);
  }
});


test('календарь: изменённая дата TickTick открывает карточку точно связанной задачи', () => {
  const local = quest({ id: 'my-task', dueAt: '2026-12-09' });
  const external = { id: 'remote-1', title: local.name, dueDate: '2026-12-10', projectId: 'p' };
  const recurring = {remote:{...external,id:'remote-2'},projectId:'p',sphere: 'health' as const};
  const links = { [local.id]: { remoteId: external.id, local: '', remote: '' } };
  const dates = new Map([[external.id, {localDone:local.done, localDue:local.dueAt, remote:external}]]);
  const projection = reconcileCalendar([local], links, dates, [recurring]);
  assert.equal(projection.local.length, 0);
  assert.deepEqual(projection.remote.map(item => [item.remote.id, item.localQuestId]), [
    ['remote-1', 'my-task'], ['remote-2', undefined],
  ]);
  assert.deepEqual(mergeCalendarItems(projection.local, projection.remote).map(item => item.day), ['2026-12-10','2026-12-10']);
});
