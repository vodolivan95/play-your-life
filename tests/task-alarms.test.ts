import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newAccountGame } from '../src/accountGame.ts';
import { saveCustomQuest } from '../src/personalQuests.ts';
import { defaultNotificationSettings } from '../src/notificationSettings.ts';
import { taskSchedule, reminderTime, webAlarmQueue } from '../src/taskReminders.ts';

const today = new Date(2026, 11, 5, 10, 30);
const now = today.getTime();
const task = saveCustomQuest(newAccountGame('Тест'), {
  name: 'Подготовить презентацию', difficulty: 'Micro', sphere: 'tasks', startsAt: today.toISOString(),
  dueAt: new Date(now + 90 * 60000).toISOString(), details: { reminders: [0, 15] }
}, 'anna').quests[0];

test('напоминания принадлежат конкретному аккаунту, сроку и интервалу', () => {
  assert.deepEqual(taskSchedule([task], 'ivan'), []);
  const alarms = taskSchedule([task], 'anna');
  assert.deepEqual(alarms.map(r => r.at), [now - 900000, now]);
  assert.equal(reminderTime(alarms[0], today), 'Сегодня, 10:30 – 12:00');
  const moved = taskSchedule([{ ...task, dueAt: '2026-12-06' }]);
  assert.notEqual(moved[0].key, alarms[0].key);
  assert.notEqual(alarms[0].key, alarms[1].key);
  assert.equal(taskSchedule([{ ...task, name: 'Новое название' }])[0].key, alarms[0].key);
});

test('без времени напоминание в 09:00 по местному времени, закрытые и отменённые задачи исключены', () => {
  const simple = { ...task, startsAt: undefined, dueAt: '2026-12-05' };
  assert.equal(new Date(taskSchedule([simple])[1].at).getHours(), 9);
  assert.deepEqual(taskSchedule([{ ...task, done: true }, { ...task, wontDo: true },
    { ...task, planning: { archivedAt: today.toISOString() } }, { ...simple, dueAt: undefined },
    { ...task, details: { reminders: [] } }]), []);
});

test('отсрочка сохраняется при перезагрузке, не меняет задачу и не создаёт дубли', () => {
  const alarms = taskSchedule([task]);
  const first = webAlarmQueue(alarms, new Map(), now);
  assert.deepEqual(first.active, [alarms[1]]);
  assert.deepEqual(webAlarmQueue(alarms, first.memory, now + 1000).active, []);
  first.memory.set(alarms[1].key, now + 900000);
  const persisted = new Map<string, number>(JSON.parse(JSON.stringify([...first.memory])));
  assert.deepEqual(webAlarmQueue(alarms, persisted, now + 899999).active, []);
  const again = webAlarmQueue(alarms, persisted, now + 900000);
  assert.deepEqual(again.active, first.active);
  assert.deepEqual(webAlarmQueue(alarms, again.memory, now + 901000).active, []);
  assert.equal(task.startsAt, today.toISOString());
  assert.equal(webAlarmQueue([], persisted, now).memory.size, 0);
});

test('в карточке есть сфера, проект, важность и текст без адреса вложения', () => {
  const [alarm] = taskSchedule([{ ...task, sphere: 'growth', priority: 'high', planning: { urgent: true }, goalId: 'goal', stageId: 'step',
    notes: '**Собрать** цифры ![График](https://example.org/chart)' }], 'anna', [{ id: 'goal', name: 'Презентация', stages: [{ id: 'step', name: 'Слайды' }] }]);
  assert.match(alarm.sphere, /Саморазвитие/);
  assert.equal(alarm.project, 'Презентация');
  assert.equal(alarm.stage, 'Слайды');
  assert.equal(alarm.priority, 'Критичный');
  assert.equal(alarm.priorityColor, '#ff5b78');
  assert.equal(alarm.description, 'Собрать цифры График');
  assert.equal(alarm.key, taskSchedule([task])[0].key);
});

test('изменение приоритета обновляет цвет и подпись того же сигнала с сохранением отсрочки', () => {
  const [first] = taskSchedule([task]);
  const memory = new Map([[first.key, now + 60000]]);
  for (const [priority, urgent, text, color] of [
    ['low', false, 'Низкий', '#20d887'], [undefined, false, 'Средний', '#ffdb44'],
    ['high', false, 'Высокий', '#ff9d49'], ['high', true, 'Критичный', '#ff5b78'],
    ['normal', true, 'Средний', '#ffdb44'],
  ] as const) {
    const [alarm] = taskSchedule([{ ...task, priority, planning: { urgent } }]);
    assert.equal(alarm.key, first.key);
    assert.equal(alarm.priority, text);
    assert.equal(alarm.priorityColor, color);
    assert.deepEqual(webAlarmQueue([alarm], memory, now).active, []);
    assert.deepEqual(webAlarmQueue([alarm], memory, now + 60000).active, [alarm]);
  }
});

test('этап берётся только из связанного проекта', () => {
  const goals = [{ id: 'a', name: 'А', stages: [{ id: 'step', name: 'Чужой этап' }] }, { id: 'b', name: 'Б' }];
  const [alarm] = taskSchedule([{ ...task, goalId: 'b', stageId: 'step' }], 'anna', goals);
  assert.equal(alarm.project, 'Б');
  assert.equal(alarm.stage, undefined);
});

test('время само создаёт один сигнал, включая срок без времени начала', () => {
  const timed = { ...task, details: undefined };
  assert.deepEqual(taskSchedule([timed]).map(r => r.at), [now]);
  assert.equal(taskSchedule([timed])[0].key, taskSchedule([task])[1].key);
  for (const startsAt of [undefined, '2026-12-05']) {
    assert.deepEqual(taskSchedule([{ ...timed, startsAt }]).map(r => r.at), [now + 90 * 60000]);
  }
  assert.equal(taskSchedule([{ ...timed, startsAt: '2026-12-05T00:00' }])[0].at, new Date(2026, 11, 5).getTime());
  assert.deepEqual(taskSchedule([{ ...timed, startsAt: undefined, dueAt: '2026-12-05' }]), []);
  assert.deepEqual(taskSchedule([{ ...timed, startsAt: '2026-12-05', dueAt: undefined }]), []);
  assert.deepEqual(taskSchedule([timed], 'ivan'), []);
});

test('ручной выбор заменяет автоматический сигнал, снятый сигнал не возвращается', () => {
  assert.deepEqual(taskSchedule([{ ...task, details: { reminders: [15] } }]).map(r => r.at), [now - 900000]);
  const muted = { ...task, details: { reminders: [] } };
  assert.deepEqual(taskSchedule([muted]), []);
  assert.deepEqual(taskSchedule([{ ...muted, startsAt: '2026-12-05T10:40' }]), []);
});

test('интервал через полночь сохраняет обе границы и не даёт второй сигнал при окончании', () => {
  const startsAt = '2026-12-05T23:45';
  const dueAt = '2026-12-06T01:15';
  const start = Date.parse(startsAt);
  const end = Date.parse(dueAt);
  const alarms = taskSchedule([{ ...task, startsAt, dueAt, details: undefined }]);
  assert.equal(alarms.length, 1);
  assert.deepEqual([alarms[0].at, alarms[0].start, alarms[0].end], [start, start, end]);
  assert.match(reminderTime(alarms[0], new Date(start)), /Сегодня, 23:45 – 6 .+01:15/);
  const early = webAlarmQueue(alarms, new Map(), start - 1000);
  assert.deepEqual(early.active, []);
  const due = webAlarmQueue(alarms, early.memory, start);
  assert.deepEqual(due.active, alarms);
  assert.deepEqual(webAlarmQueue(alarms, due.memory, end).active, []);
});

test('интервал 10:30–12:00 при напоминании за 15 минут и в момент начала', () => {
  const alarms = taskSchedule([task]);
  const early = webAlarmQueue(alarms, new Map(), now - 15 * 60000);
  assert.deepEqual(early.active, [alarms[0]]);
  assert.equal(reminderTime(early.active[0], today), 'Сегодня, 10:30 – 12:00');
  const atStart = webAlarmQueue(alarms, early.memory, now);
  assert.deepEqual(atStart.active, [alarms[1]]);
  assert.equal(reminderTime(atStart.active[0], today), 'Сегодня, 10:30 – 12:00');
  assert.deepEqual(webAlarmQueue(alarms, atStart.memory, now + 90 * 60000).active, []);
});

test('сохранённый перенос переживает долгую паузу, выключение повтора не отменяет ручную отсрочку', () => {
  const [alarm] = taskSchedule([task]);
  const later = now + 60 * 60000;
  assert.deepEqual(webAlarmQueue([alarm], new Map([[alarm.key, now + 60000]]), later, false).active, [alarm]);
  assert.deepEqual(webAlarmQueue([alarm], new Map([[alarm.key, -(now + 60000)]]), later, false).active, []);
  assert.deepEqual(webAlarmQueue([alarm], new Map([[alarm.key, -(now + 60000)]]), later, true).active, [alarm]);
  assert.deepEqual(webAlarmQueue([alarm], new Map([[alarm.key, 0]]), later, true).active, []);
});
test('настройка начала не отключает явные сигналы; проект фильтруется по ID, не названию', () => {
  const settings = { ...defaultNotificationSettings, startOfTask: false, allowedProjects: ['a'] };
  const goals = [{ id: 'a', name: 'Одинаковое название' }, { id: 'b', name: 'Одинаковое название' }];
  const tasks = [{ ...task, dueAt: undefined, goalId: 'a' }, { ...task, id: 'second', goalId: 'b' }];
  assert.deepEqual(taskSchedule(tasks, 'anna', goals, settings).map(r => r.at), [now - 900000, now]);
  assert.equal(taskSchedule(tasks, 'anna', [goals[1]], settings).length, 4, 'A stale project filter must not silence another project or account');
});
test('разовое напоминание о просрочке учитывает конец местного дня и явное отключение', () => {
  const settings = { ...defaultNotificationSettings, overdue: true };
  const dateOnly = { ...task, startsAt: undefined, dueAt: '2026-12-05', details: undefined };
  const [alarm] = taskSchedule([dateOnly], 'anna', [], settings);
  assert.match(alarm.name, /^Просрочено:/);
  assert.equal(alarm.at, new Date(2026, 11, 6).getTime());
  assert.deepEqual(taskSchedule([{ ...dateOnly, details: { reminders: [] } }], 'anna', [], settings), []);
});
