import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newAccountGame } from '../src/accountGame.ts';
import { saveCustomQuest } from '../src/personalQuests.ts';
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
    { ...task, details: {} }]), []);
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
