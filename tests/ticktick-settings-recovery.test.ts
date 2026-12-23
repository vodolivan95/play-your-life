import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyTickTickSettings } from '../src/ticktickSettings.ts';
import { confirmTickTickSettings } from '../src/ticktickSettingsConfirm.ts';
import { bridgeRequestTimeoutMs } from '../src/ticktick.ts';

test('тайм-аут записи не вызывает повторную запись, если сервер уже сохранил связи', async () => {
  const pending = { ...emptyTickTickSettings(5), sphereLists: { health: 'health-list' } };
  let writes = 0;
  const observed = await confirmTickTickSettings(pending, async () => {
    writes++; throw new DOMException('signal timed out', 'TimeoutError');
  }, async () => ({ ...pending, revision: 6 }));
  assert.equal(writes, 1);
  assert.equal(observed.revision, 6);
});
test('конфликт двух устройств с разными настройками не перезаписывается', async () => {
  const pending = { ...emptyTickTickSettings(5), sphereLists: { health: 'health-list' } };
  await assert.rejects(confirmTickTickSettings(pending, async () => { throw new Error('Настройки изменены (409)'); },
    async () => ({ ...pending, revision: 6, sphereLists: { health: 'different-list' } })), /409/);
});
test('неизменившаяся ревизия не подтверждает потерянную запись', async () => {
  const pending = emptyTickTickSettings(5);
  await assert.rejects(confirmTickTickSettings(pending, async () => { throw new DOMException('signal timed out', 'TimeoutError'); },
    async () => pending), /signal timed out/);
});
test('архиву и записи связей даётся отдельный лимит ожидания; быстрые запросы не растягиваются', () => {
  assert.equal(bridgeRequestTimeoutMs('/calendar/completed?startDate=2026-10-01'), 120000);
  assert.equal(bridgeRequestTimeoutMs('/settings'), 60000);
  assert.equal(bridgeRequestTimeoutMs('/api/project'), 20000);
});
