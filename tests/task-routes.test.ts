import assert from 'node:assert/strict';
import test from 'node:test';
import { findRoutedTask, readTaskRoute, taskRoute, taskShareUrl } from '../src/taskRoutes.ts';
import type { Quest } from '../src/game.ts';

const task = (patch: Partial<Quest> = {}): Quest =>
  ({id:'known', ownerId:'owner', name:'Не раскрывать', sphere:'tasks', xp:5, difficulty:'Simple', done:false, ...patch});

test('ссылка сохраняет точный ID, но не параметры страницы и аккаунта', () => {
  const id = 'ID /%Тест';
  const url = new URL(taskShareUrl(id, 'https://example.test/other?account=x#bad', '/play-your-life/?source=tracking#search'));
  assert.equal(url.origin,'https://example.test');
  assert.equal(url.pathname,'/play-your-life/');
  assert.equal(url.search,'');
  assert.equal(readTaskRoute(url.hash),id);
  assert.equal(url.hash,'#'+taskRoute(id));
  assert.equal(new URL(taskShareUrl(id,'https://example.test','https://outside.test/foreign?a=b')).origin,'https://example.test');
  assert.equal(readTaskRoute('#/tasks/%'),null);
});

test('маршрут открывает только точную доступную активную запись', () => {
  const data = [
    task(),
    task({id:'archived',planning:{archivedAt:'2026-03-01'}}),
    task({id:'another',ownerId:'another-owner'}),
    task({id:'legacy',ownerId:undefined}),
  ];
  assert.equal(findRoutedTask(data,'known','owner'),data[0]);
  assert.equal(findRoutedTask(data,'legacy','owner'),data[3]);
  for(const id of ['absent','Known','archived','another']) assert.equal(findRoutedTask(data,id,'owner'),null);
  assert.equal(findRoutedTask(data,'known','another-owner'),null);
});
