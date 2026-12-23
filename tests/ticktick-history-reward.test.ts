import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newAccountGame } from '../src/accountGame.ts';
import { newConnection } from '../src/ticktick.ts';
import { importIncomingTasks } from '../src/ticktickInbox.ts';
import { backfillTaskCoins, owedTaskCoins, BACKFILL_PREFIX } from '../src/coinBackfill.ts';
import { repairTickTickHistoryDraft } from '../src/ticktickHistoryDraft.ts';
import { validateState } from '../src/stateValidation.ts';
import { completeQuest, reopenQuest } from '../src/game.ts';

function historical() {
  const base = newAccountGame('Тест');
  const connection = newConnection('https://bridge.example');
  const remote = { id: 'remote-history', projectId: 'list', title: 'История', status: 2,
    createdTime: '2026-10-01T10:00:00+0300', completedTime: '2026-10-02T12:00:00+0300' };
  const imported = importIncomingTasks(base, connection, [{ remote, projectId: 'list', sphere: 'health', sphereAssigned: true }], 'owner');
  return { base, connection, remote, imported };
}

test('завершённая история проходит полную валидацию и не начисляет монеты, XP, серию или повторную награду', () => {
  const { base, imported } = historical();
  const task = imported.state.quests[0];
  assert.ok(task.tickTickHistoryImported);
  assert.equal(task.rewardClaimedAt, task.completedAt);
  assert.equal(task.createdAt, '2026-10-01T07:00:00.000Z');
  validateState(imported.state);
  assert.deepEqual(owedTaskCoins(imported.state), { tasks: 0, coins: 0 });
  assert.equal(backfillTaskCoins(imported.state, 'owner').coins, 0);
  const reopened = reopenQuest(imported.state, task.id);
  const again = completeQuest(reopened, task.id);
  assert.equal(again.coins, base.coins);
  assert.equal(again.xp, base.xp);
  assert.equal(again.completed, base.completed);
  assert.deepEqual(again.activeDates, base.activeDates);
});

test('испорченный черновик 0.99.17 восстанавливает историю и только ложные начисления с подтвержденной базой', () => {
  const { base, imported } = historical();
  const legacy = { ...imported.state, quests: imported.state.quests.map(q => ({
    ...q, tickTickHistoryImported: undefined, rewardClaimedAt: undefined,
  })) };
  const damaged = backfillTaskCoins(legacy, 'owner').state;
  assert.ok(damaged.quests.some(q => q.id.startsWith(BACKFILL_PREFIX)));
  assert.throws(() => validateState(damaged));
  const repaired = repairTickTickHistoryDraft(damaged, base) as typeof damaged;
  validateState(repaired);
  assert.equal(repaired.quests.length, 1);
  assert.equal(repaired.quests[0].tickTickTaskId, 'remote-history');
  assert.equal(repaired.coins, base.coins);
  assert.equal(repaired.xp, base.xp);
  assert.equal(repaired.completed, base.completed);
  assert.deepEqual(repaired.activeDates, base.activeDates);
  assert.equal(backfillTaskCoins(repaired, 'owner').coins, 0);
  // При независимом изменении баланса автоматическая компенсация не применяется.
  const ambiguous = { ...damaged, coins: damaged.coins + 1 };
  assert.equal(repairTickTickHistoryDraft(ambiguous, base), ambiguous);
});
