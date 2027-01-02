import assert from 'node:assert/strict';
import test from 'node:test';
import { newAccountGame } from '../src/accountGame.ts';
import type { Quest } from '../src/game.ts';
import { mergeStates } from '../src/stateMerge.ts';
import { validateState } from '../src/stateValidation.ts';
import { classifyTaskEdits, reviewIndependentTaskEdits } from '../src/taskMerge.ts';

const base: Quest = {
  id: 'one', name: 'Задача', notes: 'Заметка', done: false, sphere: 'health', xp: 20,
  difficulty: 'Medium', sourceType: 'USER_CREATED', ownerId: 'owner', rewardCoins: 0,
};
const game = (task: Quest) => ({ ...newAccountGame('Черновик'), quests: [task] });

test('разные поля одной карточки сохраняются в обоих направлениях, как в старом автослиянии', () => {
  const local: Quest = { ...base, name: 'Мобильный', estimateMinutes: 45 };
  const cloud: Quest = { ...base, priority: 'high', pinned: true };
  for (const [device, server] of [[local, cloud], [cloud, local]]) {
    const { candidate, decisions } = reviewIndependentTaskEdits(base, device, server);
    assert.deepEqual(candidate, { ...base, name: 'Мобильный', estimateMinutes: 45, priority: 'high', pinned: true });
    assert.deepEqual(candidate, mergeStates(game(base), game(device), game(server)).quests[0]);
    assert.ok(decisions.every(item => item.independent && item.source !== 'conflict'));
    assert.doesNotThrow(() => validateState(game(candidate)));
  }
});

test('противоположные правки названия явно конфликтуют, отдельное описание остаётся в предварительном кандидате', () => {
  const local = Object.freeze({ ...base, name: 'Телефон', notes: 'Локальная заметка' });
  const cloud = Object.freeze({ ...base, name: 'Сайт' });
  const old = mergeStates(game(base), game(local), game(cloud)).quests[0];
  const { candidate, decisions } = reviewIndependentTaskEdits(base, local, cloud);
  assert.equal(old.name, 'Телефон', 'прежняя политика выбирает текущее устройство');
  assert.equal(candidate.name, 'Сайт', 'предварительный кандидат не перетирает облачное поле');
  assert.equal(candidate.notes, local.notes);
  assert.equal(local.name, 'Телефон', 'конфликтующая правка не исчезла из локального снимка');
  assert.equal(decisions.find(item => item.group === 'title')?.source, 'conflict');
});

test('одинаковое изменение на двух устройствах не конфликтует; системные метки не относятся к редактированию', () => {
  const local: Quest = { ...base, name: 'Новый', updatedAt: '2026-12-20', version: 3, syncStatus: 'pending' };
  const cloud: Quest = { ...base, name: 'Новый', updatedAt: '2026-12-22', version: 4, syncStatus: 'synced' };
  const { candidate, decisions } = reviewIndependentTaskEdits(base, local, cloud);
  assert.deepEqual(decisions.map(({ group, source }) => ({ group, source })), [{ group: 'title', source: 'equal' }]);
  assert.deepEqual(candidate, cloud);
});

test('удаление необязательного поля не возвращает облачное старое значение', () => {
  const { notes: ignored, ...local } = base;
  assert.equal(ignored, 'Заметка');
  const { candidate, decisions } = reviewIndependentTaskEdits(base, local, { ...base, pinned: true });
  assert.equal(Object.hasOwn(candidate, 'notes'), false);
  assert.equal(candidate.pinned, true);
  assert.equal(decisions.find(item => item.group === 'notes')?.source, 'local');
});

test('начало и окончание, изменённые разными устройствами, не смешиваются в неверный интервал', () => {
  const start = { ...base, startsAt: '2026-12-26T10:00', dueAt: '2026-12-26T14:00', goalId: 'project', stageId: 'stage' };
  const local = { ...start, startsAt: '2026-12-26T13:00', stageId: 'next-stage' };
  const cloud = { ...start, dueAt: '2026-12-26T11:00' };
  const { candidate, decisions } = reviewIndependentTaskEdits(start, local, cloud);
  assert.equal(decisions.find(item => item.group === 'planning')?.source, 'conflict');
  assert.deepEqual(candidate, cloud);
});

test('изменение этапа без конфликта всё равно не переносится в кандидат без проверки проекта', () => {
  const change = { ...base, goalId: 'project', stageId: 'stage' };
  const { candidate, decisions } = reviewIndependentTaskEdits(base, change, base);
  assert.equal(candidate.stageId, undefined);
  assert.equal(decisions.find(item => item.group === 'planning')?.independent, false);
  assert.equal(decisions.find(item => item.group === 'planning')?.source, 'local');
});

test('локальные пункты чек-листа не подменяют подтверждённое завершение и награду', () => {
  const initial = { ...base, subtasks: [{ id: 'a', title: 'Пункт', done: false }] };
  const local: Quest = { ...initial, priority: 'high', subtasks: [{ id: 'a', title: 'Новый текст', done: false }] };
  const cloud: Quest = { ...initial, done: true, completedAt: '2026-12-26T11:00', rewardClaimed: true,
    rewardLocked: true, subtasks: [{ id: 'a', title: 'Пункт', done: true }] };
  const { candidate, decisions } = reviewIndependentTaskEdits(initial, local, cloud);
  assert.equal(decisions.find(item => item.group === 'completion')?.source, 'conflict');
  assert.deepEqual(candidate, { ...cloud, priority: 'high' });
  assert.notEqual(candidate.subtasks, cloud.subtasks, 'кандидат не разделяет изменяемые вложенные объекты');
});

test('смена владельца или привязки TickTick запрещает подставлять локальные данные в облачную карточку', () => {
  for (const cloud of [{ ...base, ownerId: 'other' }, { ...base, tickTickTaskId: 'different' }]) {
    const { candidate, decisions } = reviewIndependentTaskEdits(base, { ...base, name: 'Новый' }, cloud);
    assert.deepEqual(candidate, cloud);
    assert.ok(decisions.some(row => row.group === 'identity' || row.group === 'ticktick'));
  }
  assert.throws(() => classifyTaskEdits(base, { ...base, id: 'wrong' }, base), /одна и та же задача/);
});

test('срочность и приоритет не создают новую критичность из двух правок', () => {
  const initial: Quest = {...base, priority:'normal', planning:{urgent:false}};
  const high: Quest = {...initial, priority:'high'};
  const urgent: Quest = {...initial, planning:{urgent:true}};
  for (const [device, server] of [[high,urgent],[urgent,high]]) {
    const { candidate, decisions } = reviewIndependentTaskEdits(initial,device,server);
    assert.deepEqual(candidate,server);
    assert.equal(decisions.find(item=>item.group==='priority')?.independent,false);
    assert.equal(candidate.priority === 'high' && candidate.planning?.urgent === true,false);
  }
});

test('без смены срочности независимый приоритет не теряется из-за другого планирования', () => {
  const initial: Quest = {...base,priority:'normal',planning:{urgent:false}};
  const local: Quest = {...initial,priority:'high'};
  const cloud: Quest = {...initial,planning:{urgent:false,needsReview:true}};
  const { candidate, decisions } = reviewIndependentTaskEdits(initial,local,cloud);
  assert.deepEqual(candidate,{...cloud,priority:'high'});
  assert.equal(decisions.find(item=>item.group==='priority')?.independent,true);
});
