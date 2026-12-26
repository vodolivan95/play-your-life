import test from 'node:test';
import assert from 'node:assert/strict';
import { newAccountGame } from '../src/accountGame.ts';
import { saveCustomQuest } from '../src/personalQuests.ts';
import { updateTaskSettings } from '../src/taskSettings.ts';
import { appendPriorityEdit, applyPriorityEdit, canUndoPriorityEdit, isPriorityHistory, priorityEditCommitted, undoPriorityEdit, visiblePriorityHistory, type PriorityEdit } from '../src/taskPriorityHistory.ts';

function fixture(owner = 'local') {
  const full = saveCustomQuest(newAccountGame('Проверка'), { name: 'Задача', sphere: 'sport', difficulty: 'Medium', rewardCoins: 20 }, owner);
  const state = { ...full, quests: full.quests.map(q => ({ ...q, tickTickSync: false as const })) };
  const entry: PriorityEdit = { id: 'priority-1', taskId: state.quests[0].id, before: 'normal', after: 'high', at: 10000 };
  return { state, entry };
}
test('отмена — новая условная правка: не затрагивает название, награды и задачу другого владельца', () => {
  const { state, entry } = fixture();
  assert.equal(applyPriorityEdit(state, 'other', entry), state);
  assert.equal(priorityEditCommitted(state, 'local', entry), false);
  const changed = applyPriorityEdit(state, 'local', entry);
  assert.equal(priorityEditCommitted(changed, 'local', entry), true);
  const renamed = updateTaskSettings(changed, entry.taskId, { name: 'Другое название' });
  assert.equal(canUndoPriorityEdit(renamed, 'local', entry), true);
  const undone = undoPriorityEdit(renamed, 'local', entry, 'priority-undo', entry.at + 1);
  assert.deepEqual(undone.quests[0], { ...renamed.quests[0], priority: 'normal' });
  assert.equal(undone.events.at(-1)?.id, 'priority-undo');
  assert.equal(undone.coins, state.coins);
  assert.equal(undone.coinTransactions, state.coinTransactions);
  assert.equal(undone.completed, state.completed);
  assert.equal(undoPriorityEdit(undone, 'local', entry, 'again', entry.at + 2), undone);
});
test('новая правка того же поля, завершение, привязка TickTick и аккаунт блокируют отмену', () => {
  const { state, entry } = fixture();
  const changed = applyPriorityEdit(state, 'local', entry);
  const low = updateTaskSettings(changed, entry.taskId, { priority: 'low' });
  const high = updateTaskSettings(low, entry.taskId, { priority: 'high' });
  assert.equal(undoPriorityEdit(high, 'local', entry, 'priority-undo', entry.at + 1), high);
  for (const patch of [{ done: true }, { tickTickTaskId: 'external' }, { tickTickSync: undefined }]) {
    const blocked = { ...changed, quests: changed.quests.map(q => ({ ...q, ...patch })) };
    assert.equal(undoPriorityEdit(blocked, 'local', entry, 'priority-undo', entry.at + 1), blocked);
  }
  const account = fixture('account');
  const accountChanged = applyPriorityEdit(account.state, 'account', account.entry);
  assert.equal(priorityEditCommitted(accountChanged, 'account', account.entry), true);
  assert.equal(undoPriorityEdit(accountChanged, 'account', account.entry, 'priority-undo', entry.at + 1), accountChanged);
});
test('личные поля не сохраняются; история ограничена по объёму и давности', () => {
  const { entry } = fixture();
  assert.equal(isPriorityHistory([{ ...entry, notes: 'Личные данные' }]), false);
  let rows: PriorityEdit[] = [];
  for (let i = 0; i < 80; i++) rows = appendPriorityEdit(rows, { ...entry, id: 'entry-' + i, at: entry.at + i });
  assert.equal(rows.length, 10);
  for (let i = 0; i < 80; i++) rows = appendPriorityEdit(rows, { ...entry, id: 'other-' + i, taskId: 'task-' + i, at: entry.at + 100 + i });
  assert.equal(rows.length, 50);
  assert.equal(visiblePriorityHistory([{ ...entry, at: 1 }], entry.taskId, 31 * 86400 * 1000).length, 0);
});
