import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../src/game.ts';
import { confirmedGame, guardTickTickWrites } from '../src/ticktickGuard.ts';
import type { SyncAccount } from '../src/ticktickGuard.ts';
import { isSyncHistory } from '../src/syncHistory.ts';

test('обмен ждёт облако и использует обновлённую игру вместо старой копии', async () => {
  const fresh = initialState();
  const account: SyncAccount = {
    pending: false,
    current: { state: initialState(), status: 'pending', remote: null, localSaved: true, message: '' },
    async flush() {
      await Promise.resolve();
      this.current.state = fresh;
      this.current.status = 'saved';
    },
  };
  assert.equal(await confirmedGame(account), fresh);
  for (const status of ['offline', 'conflict', 'pending', 'error', 'saving', 'saved'] as const) {
    await assert.rejects(confirmedGame({
      ...account, current: { ...account.current, status }, pending: status === 'saved', async flush() {},
    }), /отложен/);
  }
});

test('перед записью проверяются ревизия связей и состояние игры после запроса', async () => {
  const game = initialState();
  let current = game;
  await guardTickTickWrites(game, () => current, 1, async () => 1)();
  await assert.rejects(guardTickTickWrites(game, () => current, 1, async () => 2), { name: 'AbortError' });
  await assert.rejects(guardTickTickWrites(game, () => current, 1, async () => {
    current = structuredClone(game);
    return 1;
  }), { name: 'AbortError' });
});

test('журнал читает старый формат и ограничивает размер записей', () => {
  assert.ok(isSyncHistory({ attemptAt: new Date().toISOString() }));
  assert.ok(isSyncHistory({ log: ['Успешно'] }));
  assert.ok(!isSyncHistory({ log: [null] }));
  assert.ok(!isSyncHistory({ log: Array(11).fill('Обмен') }));
});
