import assert from 'node:assert/strict';
import test from 'node:test';
import { newAccountGame } from '../src/accountGame.ts';
import { exportArchivedTask, listTaskArchive, previewArchivedTask } from '../src/accountTaskArchive.ts';
import type { Quest } from '../src/game.ts';

const uid = 'owner';
const root = 'play-your-life-account:owner:';
const quest = (id: string, patch: Partial<Quest> = {}): Quest =>
  ({id, name:'Одинаковое название', done:false, sphere:'health', xp:20, difficulty:'Medium',
    sourceType:'USER_CREATED', ownerId:uid, rewardCoins:0, ...patch});
const game = (...quests: Quest[]) => ({...newAccountGame('Личное имя профиля'), quests});
const wrap = (state: ReturnType<typeof game>, patch = {}) =>
  JSON.stringify({userId:uid, revision:3, retired:true, savedAt:20, state, ...patch});
function readStorage(items: Record<string,string>) {
  const keys = Object.keys(items);
  return { length:keys.length, key:(i:number) => keys[i] ?? null, getItem:(key:string) => items[key] ?? null,
    setItem() {assert.fail('write local');}, removeItem() {assert.fail('delete local');} };
}

test('точный выбор одной из одноимённых задач из прежней копии', async () => {
  const snapshot = game(quest('a', {notes:'Первая'}), quest('b', {notes:'Нужная', dueAt:'2026-03-30', tickTickTaskId:'remote-hidden'}));
  const raw = JSON.stringify(snapshot);
  const items = {[root+'cache:retired:15-1']:raw};
  const archive = await listTaskArchive(uid,readStorage(items));
  assert.equal(archive.copies.length,1);
  const [copy] = archive.copies;
  assert.equal(previewArchivedTask(copy,'a')?.notes,'Первая');
  assert.equal(previewArchivedTask(copy,'b')?.notes,'Нужная');
  assert.equal(exportArchivedTask(copy,'missing'),undefined);
  assert.deepEqual(JSON.parse(exportArchivedTask(copy,'b')!), {
    format:'play-your-life-task-extract', version:1, savedAt:15,
    task:{name:'Одинаковое название',notes:'Нужная',dueAt:'2026-03-30',done:false},
  });
  assert.equal(items[root+'cache:retired:15-1'],raw);
  assert.equal(snapshot.quests[1].tickTickTaskId,'remote-hidden');
});

test('пропускает активные, чужие, испорченные и неоднозначные записи', async () => {
  const kept = game(quest('owner-card'),quest('foreign',{ownerId:'another'}),
    quest('no-owner',{ownerId:undefined,sourceType:undefined}));
  const archive = await listTaskArchive(uid,readStorage({
    [root+'cache:recovery:16-1']: JSON.stringify(kept),
    ['play-your-life-account:another:cache:retired:99-1']: JSON.stringify(kept),
    [root+'cache:retired:17-1']: '{oops',
    [root+'cache:retired:18-1']: JSON.stringify(game(quest('dup'),quest('dup'))),
    [root+'draft:foreign']:wrap(kept,{userId:'another'}),
    [root+'draft:active']:wrap(kept,{retired:false}),
    [root+'draft:unchecked']:wrap(kept,{revision:0}),
  }));
  assert.deepEqual(archive.copies.map(copy => copy.tasks.map(task => task.id)),[['owner-card']]);
});

test('показывает архивную копию IndexedDB без записи или обращения к облаку',async () => {
  const state = game(quest('kept'));
  const storage = readStorage({});
  let reads = 0;
  const index = {
    read:async (prefix:string, limit?:number) => {
      reads++;
      assert.equal(limit,19);
      if (prefix.endsWith('retired-indexed:')) throw new Error('Временно недоступно');
      return [{key:root+'draft:archived',raw:wrap(state)}, {key:root+'draft:active',raw:wrap(state,{retired:false})}];
    },
    put:async () => assert.fail('indexed write'),
    removeIfUnchanged:async () => assert.fail('indexed delete'),
    retireIfUnchanged:async () => assert.fail('indexed retire'),
  };
  const archive = await listTaskArchive(uid,storage,index);
  assert.equal(archive.incomplete,true);
  assert.equal(reads,2);
  assert.deepEqual(archive.copies.map(copy => copy.tasks.map(task => task.id)),[['kept']]);
  assert.match(exportArchivedTask(archive.copies[0],'kept')!, /Одинаковое название/);
});

test('ограничивает чтение архивов и не сканирует ключи чужого аккаунта',async () => {
  const raw = JSON.stringify(game(quest('known')));
  const items = Object.fromEntries(Array.from({length:25},(_,i) => [root+'cache:retired:'+String(i+1)+'-1',raw]));
  const archive = await listTaskArchive(uid,readStorage(items));
  assert.equal(archive.incomplete,true);
  assert.equal(archive.copies.length,18);
  assert.equal(archive.copies[0].savedAt,25);
  assert.deepEqual(await listTaskArchive('invalid:owner',readStorage(items)),{copies:[],incomplete:true});
});
