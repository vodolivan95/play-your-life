import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OneDrive, scope, system, rootName, defaults, planFolders, DriveError, checksum, retryAfter } from '../src/attachments/drive.ts';
import { drain, stage, retry, seal, unseal, failed, describe, type Job, type Store } from '../src/attachments/queue.ts';
import { migrateAttachments } from '../src/attachments/migration.ts';
import { importLinks } from '../src/attachments/ticktick.ts';

const spheres = defaults.map(([id, name]) => ({ id, name }));
const target = { kind: 'task' as const, key: 'q1', sphere: 'health' };
const file = new File(['hello'], 'doc.txt', { type: 'text/plain' });
const auth = { uid: 'a', token: async () => ({ accessToken: 'test', scopes: [scope] }) };
const signal = () => new AbortController().signal;
const drive = (owner = 'a') => new OneDrive(owner, auth, () => owner, signal());
function memory() {
  const rows = new Map<string, Job>();
  const blobs = new Map<string, Blob>();
  const store: Store = {
    async jobs(owner) { return [...rows.values()].filter(j => j.owner === owner).map(j => structuredClone(j)); },
    async add(job, data) {
      const key = job.owner + job.meta.id;
      assert(!rows.has(key));
      rows.set(key, job); blobs.set(key, data);
    },
    async read(owner, id) { return blobs.get(owner + id); },
    async change(job, next) {
      const key = job.owner + job.meta.id;
      if (rows.get(key)?.revision !== job.revision) return false;
      if (next) rows.set(key, { ...next, revision: job.revision + 1 });
      else { rows.delete(key); blobs.delete(key); }
      return true;
    },
  };
  return store;
}
async function pending(store: Store, owner = 'a', id = 'id') {
  await stage(owner, target, file, id, store);
  const job = (await store.jobs(owner)).find(j => j.meta.id === id)!;
  await store.change(job, retry(job));
  return (await store.jobs(owner)).find(j => j.meta.id === id)!;
}
test('11 сфер, системные каталоги, стабильные номера, удаление и повторное добавление', () => {
  const plan = planFolders([], [...spheres, { id: 'tasks', name: 'Задачи' }]);
  assert.deepEqual(plan.map(r => r.name), ['01 Здоровье','02 Спорт','03 Саморазвитие','04 Финансы','05 Английский',
    '06 Карьера и бизнес','07 Семья и отношения','08 Досуг и хобби','09 Психология','10 Вождение','11 Общие задачи']);
  assert.deepEqual(system, ['Резервные копии','Экспорт','Входящие материалы','Конфликты синхронизации']);
  const rows = planFolders(plan, [...spheres, { id: 's12', name: 'Фильм/театр' }]);
  assert.equal(rows.at(-1)?.name, '12 Фильм_театр');
  rows[0].folderId = 'unchanged';
  const next = planFolders(rows, [{ id: 'health', name: 'Новое' }, { id: 's13', name: 'Дом' }]);
  assert.deepEqual(next[0], rows[0]);
  assert.equal(next[11].archived, true);
  assert.equal(next[12].number, 13);
  assert.deepEqual(planFolders(rows, spheres)[0], rows[0]);
});
test('корневая папка вне AppFolder, 404, 403, другой uid и расширенный токен исключают запись', async t => {
  const requests: string[] = [];
  let status = 200;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(url);
    assert(!init.method);
    assert.equal(decodeURIComponent(url), 'https://graph.microsoft.com/v1.0/me/drive/root:/' + rootName);
    return Response.json({ id: 'root', name: rootName, parentReference: { driveId: 'disk' }, folder: {} }, { status });
  });
  for (status of [200, 403, 404]) {
    const disk = drive();
    await assert.rejects(disk.probe(), { status: 403 });
    await assert.rejects(disk.prepare([]), { status: 403 });
  }
  await assert.rejects(drive('b').probe(), { status: 401 });
  const wide = new OneDrive('a', { ...auth, token: async () => ({ accessToken: 'test', scopes: [scope, 'Files.ReadWrite'] }) }, () => 'a', signal());
  await assert.rejects(wide.probe(), { status: 403 });
  assert.equal(requests.length, 3);
});
test('повторная синхронизация не плодит папки и файлы, при 412 отправляется копия, архив не затронут', async t => {
  const ids = new Map<string, Record<string, unknown>>();
  const byName = new Map<string, Record<string, unknown>>();
  let posts = 0, puts = 0;
  let reject = false;
  const missing = () => new Response(null, { status: 404 });
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = decodeURIComponent(new URL(url).pathname.split('/drive/')[1]);
    assert(!path.includes('01. АРХИВ'));
    if (path === 'root:/' + rootName)
      return Response.json({ id: 'r', name: rootName, folder: {}, specialFolder: { name: 'approot' }, parentReference: { driveId: 'disk' } });
    const parent = path.split('/')[1].replace(/:$/, '');
    const parentReference = { id: parent, driveId: 'disk' };
    if (init.method === 'POST') {
      const body = JSON.parse(String(init.body));
      assert.equal(body['@microsoft.graph.conflictBehavior'], 'fail');
      const id = 'folder' + ++posts;
      const row = { id, name: body.name, folder: {}, parentReference };
      byName.set('items/' + parent + ':/' + body.name, row);
      ids.set(id, row);
      return Response.json(row);
    }
    if (init.method === 'PUT') {
      assert.equal(new Headers(init.headers).get('If-None-Match'), '*');
      if (reject) { reject = false; return new Response(null, { status: 412 }); }
      const key = path.split(':/content')[0];
      const row = { name: key.split('/').at(-1), id: 'item' + ++puts, size: 5, file: {}, eTag: 'A', parentReference };
      byName.set(key, row); ids.set(row.id, row);
      return Response.json(row);
    }
    if (init.method === 'PATCH') {
      assert.equal(new Headers(init.headers).get('If-Match'), 'A');
      const { parentReference } = JSON.parse(String(init.body));
      return Response.json({ ...ids.get(parent), eTag: 'B', parentReference: { ...parentReference, driveId: 'disk' } });
    }
    assert(!init.method);
    if (path.endsWith('/content')) return new Response('hello');
    const row = path.includes(':/') ? byName.get(path) : ids.get(parent);
    return row ? Response.json(row) : missing();
  });
  const api = drive();
  await api.probe();
  const plan = planFolders([], spheres);
  const folders = await api.prepare(plan);
  await api.prepare(plan);
  assert.equal(posts, 16);
  const { meta } = await pending(memory());
  const first = await api.upload(meta, file, folders);
  assert.equal(first.status, 'synced');
  assert.deepEqual(await api.upload(meta, file, folders), first);
  assert.equal(puts, 1);
  const mismatch = await api.upload({ ...first, eTag: 'OTHER' }, file, folders);
  assert.match(mismatch.path, /_Система\/Конфликты синхронизации/);
  assert.equal(mismatch.status, 'conflict');
  reject = true;
  const conflict = await api.upload({ ...meta, id: 'another' }, file, folders);
  assert.equal(conflict.status, 'conflict');
  assert.equal(puts, 3);
  assert.equal((await api.archive(first, folders.get('health')!.id, folders.get(system[3])!)).status, 'archived');
});
test('ключ AES-GCM и дополнительная аутентификация привязаны к владельцу и вложению', async () => {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt','decrypt']);
  const encrypted = await seal(key, 'a', 'id', await file.arrayBuffer());
  assert.equal(key.extractable, false);
  assert.equal(new TextDecoder().decode(await unseal(key, 'a', 'id', encrypted)), 'hello');
  await assert.rejects(unseal(key, 'b', 'id', encrypted));
  await assert.rejects(unseal(key, 'a', 'id2', encrypted));
});
test('офлайн, повторный запуск, сеть, 429, backoff, подтверждение после сбоя Firestore и разные uid', async () => {
  const store = memory(), job = await pending(store);
  await pending(store, 'b');
  assert.equal(describe(job), 'Ожидает загрузки');
  let sends = 0, commits = 0;
  const run = (now: number, online = true) => drain(store, 'a', {
    async send(meta, blob) {
      assert.equal(await blob.text(), 'hello');
      if (++sends === 1) throw new DriveError(429, 'rate', 9000);
      return { ...meta, itemId: 'A', eTag: 'v1', status: 'synced' };
    },
    async publish(meta) {
      assert.equal(meta.itemId, 'A');
      if (++commits === 1) throw new Error('offline');
    },
  }, signal(), online, now);
  await run(0, false); assert.equal(sends, 0);
  await run(100); await run(9099); assert.equal(sends, 1);
  await run(9100); assert.equal(commits, 1);
  assert.ok(await store.read('a','id'));
  await run(12000);
  assert.equal(sends, 2); assert.equal(commits, 2);
  assert.equal(await store.read('a','id'), undefined);
  assert.equal((await store.jobs('b')).length, 1);
  assert.equal(retryAfter('10'), 10000);
  assert.equal(retryAfter('Thu, 01 Jan 1970 00:01:00 GMT', 1000), 59000);
  assert.equal(failed(job, new DriveError(401, ''), 0).phase, 'login');
  assert.equal(failed(job, new DriveError(403, ''), 0).phase, 'denied');
});
test('отмена во время отправки и повторная авторизация не уничтожают исходник', async () => {
  const store = memory(), job = await pending(store);
  const abort = new AbortController();
  await drain(store, 'a', { async send(meta) {
    abort.abort(); return { ...meta, itemId: 'A', eTag: '1' };
  }, async publish() { assert.fail(); } }, abort.signal, true);
  assert.ok(await store.read('a','id'));
  assert.equal(retry(failed(job, new DriveError(401, ''), 0)).phase, 'pending');
});
test('миграция старой фотографии и обложки повторяема, в игре остаётся ссылка', async () => {
  const store = memory();
  const url = 'data:image/png;base64,aGVsbG8=';
  const state = { quests: [{ id: 'q', sphere: 'health', coverImage: url, details: { attachments: [
    { id: 'f', url, type: 'photo', name: 'file.png' },
  ] } }] };
  const migrated = await migrateAttachments(state as never, 'a', store);
  assert(!JSON.stringify(migrated).includes('base64'));
  assert.equal(migrated.quests[0].details?.coverAttachmentId, migrated.quests[0].details?.attachments?.[0].id);
  await migrateAttachments(state as never, 'a', store);
  assert.equal((await store.jobs('a')).length, 1);
  assert.equal((await store.jobs('a'))[0].meta.checksum, await checksum(await file.arrayBuffer()));
  assert.equal(state.quests[0].coverImage, url);
});
test('TickTick: HTTPS, сохранение локальных полей, повтор и отсечение временных URL', () => {
  const remote = { content: '![фото](https://example.org/a.png)', attachments: [
    { url: 'https://example.org/b.pdf' }, { url: 'data:text/plain;base64,QQ==' }, { url: 'https://example.org/a?token=x' },
  ] };
  const { details } = importLinks(remote, { reminders: [5] });
  assert.equal(details?.attachments?.length, 2);
  assert.deepEqual(details?.reminders, [5]);
  assert.deepEqual(importLinks(remote, details), {});
});
test('точки добавления, восстановления и границы передачи файлов', () => {
  const src = (name: string) => readFileSync('src/' + name, 'utf8');
  for (const component of ['TaskWindow', 'QuickTaskForm', 'ProjectMaterials', 'RichEditor', 'AttachmentFiles'])
    assert.match(src('components/' + component + '.tsx'), /files\.add\(/);
  assert.match(src('components/TaskCreationForm.tsx'), /<TaskWindow/);
  assert.match(src('components/SphereNotes.tsx'), /sphere=\{sphereId\}/);
  assert.match(src('components/KnowledgeBase.tsx'), /<RichEditor sphere=/);
  for (const path of ['ticktick.ts', 'ticktickInbox.ts', 'components/TickTickInbox.tsx']) assert.match(src(path), /importLinks\(/);
  assert.match(src('firebaseSave.ts'), /await migrateAttachments/);
  assert.doesNotMatch(src('components/TaskWindow.tsx'), /readAsDataURL/);
  assert.doesNotMatch(src('attachments/session.ts'), /localStorage|sessionStorage|offline_access/);
});
