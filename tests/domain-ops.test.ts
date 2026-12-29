import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

test('доменная операционная обвязка содержит health, maintenance, changelog и 404', () => {
  for (const file of ['public/api/health.json','public/maintenance.json','public/changelog.json','public/changelog.html','public/404.html']) assert.equal(existsSync(file), true, file);
  const health = JSON.parse(readFileSync('public/api/health.json','utf8')) as Record<string, unknown>;
  assert.equal(health.status, 'ok');
  assert.equal(health.domain, 'playyourlife.ru');
  const maintenance = JSON.parse(readFileSync('public/maintenance.json','utf8')) as Record<string, unknown>;
  assert.equal(maintenance.enabled, false);
  assert.match(readFileSync('public/changelog.html','utf8'), /История обновлений/);
  assert.match(readFileSync('public/404.html','utf8'), /Вернуться в приложение/);
});

test('экспорт и безопасная очистка локальных данных доступны в профиле', () => {
  const app = readFileSync('src/App.tsx','utf8');
  const controls = readFileSync('src/components/AccountDataControls.tsx','utf8');
  assert.match(app, /AccountDataControls/);
  assert.match(controls, /Экспортировать все данные/);
  assert.match(controls, /Очистить данные на устройстве/);
  assert.match(controls, /Облачные данные аккаунта не удалялись/i);
});
