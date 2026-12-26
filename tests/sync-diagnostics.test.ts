import test from 'node:test';
import assert from 'node:assert/strict';
import { syncDiagnosticReport } from '../src/syncDiagnostics.ts';
import type { SyncDiagnosticInput } from '../src/syncDiagnostics.ts';

const sample: SyncDiagnosticInput = {
  client: 'android', online: true, status: 'offline', revision: 42, queued: 3,
  lastSuccessfulAt: Date.UTC(2026, 11, 26, 9, 0), localSaved: false,
};

test('diagnostic report uses only allow-listed fields even if caller adds personal data', () => {
  const input = { ...sample, email: 'private@example.test', token: 'secret-token', tasks: [{ name: 'Private task' }] };
  const report = syncDiagnosticReport(input);
  assert.match(report, /Клиент: Android/);
  assert.match(report, /Известная ревизия: №42/);
  assert.match(report, /Ожидают отправки: 3/);
  assert.match(report, /Последний успешный обмен: 2026-12-26T09:00:00\.000Z/);
  assert.match(report, /Локальный черновик: Не удалось сохранить/);
  assert.doesNotMatch(report, /private@example\.test|secret-token|Private task/);
});

test('diagnostics distinguish local offline, cloud errors, initial load and conflict', () => {
  const state = (overrides: Partial<SyncDiagnosticInput>) => Object.fromEntries(syncDiagnosticReport({ ...sample, ...overrides }).split('\n').map(line => line.split(/: (.*)/, 2)));
  assert.equal(state({ online: false })['Состояние обмена'], 'Устройство не в сети');
  assert.equal(state({ online: true })['Состояние обмена'], 'Не удалось обменяться с облаком');
  assert.equal(state({ status: 'error' })['Состояние обмена'], 'Ошибка загрузки из облака');
  assert.equal(state({ status: 'loading', revision: 0 })['Известная ревизия'], 'Неизвестна');
  assert.equal(state({ status: 'conflict', online: false, remoteRevision: 43 })['Состояние обмена'], 'Конфликт версий');
  assert.equal(state({ status: 'conflict', remoteRevision: 43 })['Облачная ревизия при конфликте'], '№43');
  assert.equal(state({ status: 'pending', remoteRevision: 43 })['Облачная ревизия при конфликте'], undefined);
  assert.equal(state({ status: 'conflict', queued: undefined })['Ожидают отправки'], 'Не подсчитаны');
});
