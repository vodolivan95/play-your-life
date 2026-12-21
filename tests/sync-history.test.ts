import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendSyncOperation, isSyncHistory } from '../src/syncHistory.ts';

test('журнал синхронизации принимает операции и ограничивает размер', () => {
  let history = {};
  for (let i = 0; i < 105; i += 1) {
    history = appendSyncOperation(history, {
      id: `operation-${i}`,
      at: `2026-12-22T00:${String(i % 60).padStart(2, '0')}:00.000Z`,
      status: i === 104 ? 'failed' : 'success',
      direction: 'push-pull',
      ...(i === 104 ? { error: 'TickTick недоступен (503)' } : {}),
    });
  }
  assert.equal(history.operations?.length, 100);
  assert.equal(history.operations?.[0].id, 'operation-5');
  assert.equal(history.operations?.at(-1)?.status, 'failed');
  assert.equal(isSyncHistory(history), true);
});

test('повреждённая операция не считается валидной историей', () => {
  assert.equal(isSyncHistory({ operations: [{ id: 'x', at: 'bad', status: 'success', direction: 'push-pull' }] }), false);
  assert.equal(isSyncHistory({ lastError: 42 }), false);
});
