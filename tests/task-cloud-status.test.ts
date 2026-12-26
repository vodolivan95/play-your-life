import assert from 'node:assert/strict';
import test from 'node:test';
import { AccountSave, type SaveDriver, type SaveRow } from '../src/accountPersistence.ts';
import { newAccountGame } from '../src/accountGame.ts';
import type { GameState, Quest } from '../src/game.ts';
import { taskCloudStatuses } from '../src/taskCloudStatus.ts';

const task = (id: string, patch: Partial<Quest> = {}): Quest =>
  ({ id, name:'Одинаковое название', sphere:'tasks', xp:5, done:false, difficulty:'Simple', ...patch });

function store(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; }, clear: () => values.clear(),
    key: i => [...values.keys()][i] ?? null, getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); }, removeItem: key => { values.delete(key); },
  };
}

test('повтор одной записи не помечает отправляемой чужую карточку или более новую правку', async () => {
  const original: GameState = { ...newAccountGame('Игрок'), quests:[task('a'),task('b'),task('c')] };
  const writes: Array<{ payload: GameState; resolve: (row: SaveRow) => void }> = [];
  const driver: SaveDriver = {
    load: async () => ({state:original,revision:1}),
    create: async () => { throw Error('Не создаём игру'); },
    save: payload => new Promise(resolve => writes.push({payload,resolve})),
  };
  const engine = new AccountSave('fixture',driver,store(),'fixture-writer');
  const statuses = () => Object.fromEntries(taskCloudStatuses(engine.current.state!.quests, engine.taskSyncEvidence, {online:true}));
  try {
    await engine.start();
    assert.deepEqual(statuses(),{a:'saved',b:'saved',c:'saved'});
    engine.change({...original,quests:[task('a',{notes:'первая'}),task('b',{notes:'вторая'}),task('c')]});
    const record = engine.pendingRecords.find(row => row.id === 'a');
    assert.ok(record);
    const first = engine.retryRecord(record);
    assert.deepEqual(statuses(),{a:'sending',b:'waiting',c:'saved'});
    engine.change({...engine.current.state!,quests:[task('a',{notes:'ещё новая'}),task('b',{notes:'вторая'}),task('c')]});
    assert.deepEqual(statuses(),{a:'waiting',b:'waiting',c:'saved'});
    assert.equal(writes[0].payload.quests.find(q => q.id === 'a')?.notes,'первая');
    writes[0].resolve({state:writes[0].payload,revision:2});
    await first;
    assert.deepEqual(statuses(),{a:'waiting',b:'waiting',c:'saved'});
    const all = engine.flush();
    assert.deepEqual(statuses(),{a:'sending',b:'sending',c:'saved'});
    writes[1].resolve({state:writes[1].payload,revision:3});
    await all;
    assert.deepEqual(statuses(),{a:'saved',b:'saved',c:'saved'});
  } finally { engine.dispose(); }
});

test('локальный кэш при открытии офлайн не объявляется подтверждённым сервером', async () => {
  const initial: GameState = {...newAccountGame('Игрок'),quests:[task('cached')]};
  const storage = store();
  const driver: SaveDriver = {
    load: async () => ({state:initial,revision:1}),
    create: async () => { throw Error('Не создаём игру'); },
    save: async () => { throw Error('Нет записи'); },
  };
  const first = new AccountSave('fixture',driver,storage,'online');
  await first.start();
  first.dispose();
  const second = new AccountSave('fixture', {...driver,load:async () => {throw Error('offline');}},storage,'offline');
  try {
    await second.start();
    assert.equal(second.current.status,'offline');
    assert.equal(second.taskSyncEvidence.confirmed,null);
    assert.equal(taskCloudStatuses(second.current.state!.quests,second.taskSyncEvidence,{online:false}).get('cached'),'offline');
  } finally { second.dispose(); }
});

test('глобальный конфликт не перекрашивает соседние карточки и независимые изменения', () => {
  const a=task('a'), b=task('b'), c=task('c');
  const local=[{...a,notes:'локально'},{...b,name:'Новое название'},c];
  const cloud=[{...a,notes:'облако'},{...b,notes:'облачная заметка'},c];
  const result=taskCloudStatuses(local,{confirmed:[a,b,c],sending:null},{online:true,conflictRemote:cloud});
  assert.deepEqual(Object.fromEntries(result),{a:'conflict',b:'waiting',c:'saved'});
  assert.equal(taskCloudStatuses(local,{confirmed:null,sending:null},{online:true,conflictRemote:cloud}).get('a'),'waiting');
});
