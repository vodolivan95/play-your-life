import assert from 'node:assert/strict';
import test from 'node:test';
import { newAccountGame } from '../src/accountGame.ts';
import { AccountSave } from '../src/accountPersistence.ts';
import { backupText, restoreBackup } from '../src/backup.ts';
import type { Quest } from '../src/game.ts';
import { mergeStates } from '../src/stateMerge.ts';
import { classifyDeletedTask, SHADOW_LIMITS, taskShadowDelta, verifyShadowDelta } from '../experiments/task-sync-shadow.ts';

const uid = 'alice';
const quest = (id: string, patch: Partial<Quest> = {}): Quest =>
  ({id,name:id,sphere:'health',done:false,difficulty:'Medium',xp:20,rewardCoins:0,ownerId:uid,sourceType:'USER_CREATED', ...patch});
const game = {...newAccountGame('Черновик'),quests:[quest('one'),quest('two')]};
const before = {revision:4,state:game};

test('точная one-step дельта передаёт независимые поля, но применяется только как проверка полного снимка',() => {
  const state = {...game, quests:[quest('one',{notes:'Новая заметка'}),quest('three')]};
  const after = {revision:5,state};
  const hint = taskShadowDelta(uid,before,after);
  assert.deepEqual(hint?.ops, [
    {id:'one',edit:[['notes','Новая заметка']]},
    {id:'two',removed:true},
    {id:'three',put:quest('three')},
  ]);
  assert.equal(verifyShadowDelta(uid,before,hint,after).status,'verified-shadow');
  assert.equal(verifyShadowDelta(uid,before,{...hint,ops:[]},after).status,'use-full');
  assert.equal(verifyShadowDelta(uid,before,null,after).status,'use-full');
  assert.equal(verifyShadowDelta(uid,before,hint,{...after,revision:6}).status,'use-full');
  assert.equal(verifyShadowDelta(uid,before,hint,{revision:5,state:{...game,coins:7}}).status,'use-full');
  const corrupt = {hint:{}}; corrupt.hint = corrupt;
  assert.equal(verifyShadowDelta(uid,before,corrupt,after).status,'use-full');
  assert.deepEqual(game.quests,[quest('one'),quest('two')]);
});

test('исторический читатель не нуждается в дельте; старое слияние может вернуть реально отредактированную запись',() => {
  const expected = {...game,quests:[quest('one')]};
  const legacyOld = restoreBackup(backupText(game));
  const remote = restoreBackup(backupText(expected));
  const changedOld = {...legacyOld,quests:[quest('one'),quest('two',{notes:'Моя новая правка'})]};
  assert.deepEqual(mergeStates(legacyOld,legacyOld,remote).quests.map(q=>q.id),['one']);
  assert.ok(mergeStates(legacyOld,changedOld,remote).quests.some(q=>q.id==='two'));
  const gone = {revision:5,state:expected};
  assert.equal(classifyDeletedTask(uid,before,gone,game.quests[1],game.quests[1]),'unchanged-old-copy');
  assert.equal(classifyDeletedTask(uid,before,gone,game.quests[1],changedOld.quests[1]),'manual-edit-conflict');
  assert.equal(classifyDeletedTask(uid,before,gone,game.quests[1],quest('two',{ownerId:'another'})),'unknown');
  assert.equal(classifyDeletedTask(uid,before,gone,game.quests[1],quest('two',{name:''})),'unknown');
  assert.deepEqual(restoreBackup(backupText(remote)).quests.map(q=>q.id),['one']);
});

test('ограничивает размер/работу, не принимает связанную карточку и не расширяет частичный повтор',() => {
  const bulk = Array.from({length:SHADOW_LIMITS.operations+1},(_,i)=>quest('card'+i));
  const changed = bulk.map(q => ({...q,notes:'отдельное изменение'}));
  assert.equal(taskShadowDelta(uid,{revision:1,state:{...game,quests:bulk}},{revision:2,state:{...game,quests:changed}}),null);
  const large = bulk.slice(0,40).map(q=>({...q,notes:'ш'.repeat(1000)}));
  assert.equal(taskShadowDelta(uid,{revision:1,state:{...game,quests:bulk.slice(0,40)}},{revision:2,state:{...game,quests:large}}),null);
  const linked = {revision:5,state:{...game,quests:[quest('one',{tickTickTaskId:'remote'}),quest('two')]}};
  assert.equal(taskShadowDelta(uid,before,linked),null);
  const only = {revision:5,state:{...game,quests:[quest('one',{pinned:true}),quest('two')]}};
  const full = {revision:5,state:{...game,quests:[quest('one',{pinned:true}),quest('two',{notes:'Другой успех'})]}};
  const sentOne = taskShadowDelta(uid,before,only);
  assert.equal(verifyShadowDelta(uid,before,sentOne,only).status,'verified-shadow');
  assert.equal(verifyShadowDelta(uid,before,sentOne,full).status,'use-full');
  assert.equal(verifyShadowDelta(uid,only,sentOne,{...full,revision:6}).status,'use-full');
});

test('контроллер полно-снимочного клиента читает обе версии; после CAS-отказа обнаружена реальная возможность возврата правки',async () => {
  const values = new Map<string,string>();
  const storage: Storage = {
    get length() { return values.size; }, getItem:key=>values.get(key)??null,
    setItem:(key,val)=>{values.set(key,val);}, removeItem:key=>{values.delete(key);},
    key:i=>Array.from(values.keys())[i]??null, clear:()=>values.clear(),
  };
  let cloud = before;
  const attempts: number[] = [];
  const driver = {
    load:async()=>cloud,
    create:async()=>{assert.fail('never create a game from a shadow hint');},
    save:async (state:typeof game,revision:number) => {
      attempts.push(revision);
      if (revision !== cloud.revision) return null;
      cloud = {state,revision:revision+1};
      return cloud;
    },
  };
  const editor = new AccountSave(uid,driver,storage,'editor');
  try {
    await editor.start();
    editor.change({...game,quests:[quest('one'),quest('two',{notes:'Правка офлайн'})]});
    cloud = {revision:5,state:{...game,quests:[quest('one')]}};
    await editor.flush();
    assert.deepEqual(attempts,[4,5]);
    assert.equal(cloud.state.quests.find(q=>q.id==='two')?.notes,'Правка офлайн',
      'legacy auto-merge preserves a real edited card; a tombstone cannot guess that this edit should be dropped');
  } finally { editor.dispose(); }
});
