import assert from 'node:assert/strict';
import test from 'node:test';
import { newAccountGame } from '../src/accountGame.ts';
import { applyTaskMetadataPatch, exactMetadataPatch } from '../src/taskMetadataPatch.ts';
import { inspectTaskConflict, parsePreparedTaskConflict, prepareTaskConflict } from '../src/taskConflictJournal.ts';
import type { Quest } from '../src/game.ts';

const uid = 'alice';
const quest = (id: string, patch: Partial<Quest> = {}): Quest =>
  ({id,name:id,done:false,sphere:'health',difficulty:'Medium',xp:20,
    rewardCoins:0,ownerId:uid,sourceType:'USER_CREATED', ...patch});
const cloud = {...newAccountGame('Черновик'),quests:[quest('held',{name:'Сайт'}),quest('sent')]};
const original = {...cloud,quests:[quest('held',{name:'Устройство'}),quest('sent',{notes:'Независимо'})]};
const candidate = {...cloud,quests:[cloud.quests[0],original.quests[1]]};
const before = {state:cloud,revision:7};

test('пересылает только метаполе одной карточки, оставляя исходную конфликтную ветку',() => {
  const marker = prepareTaskConflict(uid,original,before,candidate)!;
  assert.ok(marker);
  assert.equal(marker.retired,true);
  assert.equal(Object.hasOwn(marker,'state'),false);
  assert.deepEqual(marker.original,original);
  assert.deepEqual(marker.patch,{revision:7,changes:[{id:'sent',field:'notes',from:null,to:'Независимо'}]});
  assert.equal(marker.expected.state.quests[0].name,'Сайт');
  assert.equal(marker.original.quests[0].name,'Устройство');
  assert.deepEqual(applyTaskMetadataPatch(cloud,uid,marker.patch),candidate);
});

test('после холодного чтения или потери ответа подтверждает только точный снимок',() => {
  const marker = prepareTaskConflict(uid,original,before,candidate)!;
  const persisted = parsePreparedTaskConflict(uid,JSON.stringify(marker))!;
  assert.ok(persisted);
  assert.equal(parsePreparedTaskConflict('bob',JSON.stringify(marker)),null);
  assert.equal(parsePreparedTaskConflict(uid,JSON.stringify({...marker,expected:{...marker.expected,revision:9}})),null);
  assert.equal(inspectTaskConflict(persisted,null),'unconfirmed');
  assert.equal(inspectTaskConflict(persisted,before),'unchanged');
  assert.equal(inspectTaskConflict(persisted,{state:cloud,revision:8}),'different');
  assert.equal(inspectTaskConflict(persisted,{state:candidate,revision:9}),'different');
  assert.equal(inspectTaskConflict(persisted,{state:{...candidate,xp:1},revision:8}),'different');
  const resolved = inspectTaskConflict(persisted,{state:candidate,revision:8});
  assert.ok(typeof resolved !== 'string');
  assert.equal(resolved.kind,'task-conflict-confirmed-v1');
  assert.deepEqual(resolved.original,original);
});

test('отклоняет чужую, связанную, неизвестную, повторную и устаревшую правку',() => {
  const patch = exactMetadataPatch(uid,cloud,candidate,7)!;
  assert.equal(applyTaskMetadataPatch(cloud,'bob',patch),null);
  const old = {...cloud,quests:[cloud.quests[0],quest('sent',{notes:'изменилось'})]};
  assert.equal(applyTaskMetadataPatch(old,uid,patch),null);
  const linked = {...cloud,quests:[cloud.quests[0],quest('sent',{tickTickTaskId:'remote-id'})]};
  assert.equal(applyTaskMetadataPatch(linked,uid,patch),null);
  assert.equal(applyTaskMetadataPatch(cloud,uid,{revision:7,changes:[...patch.changes,...patch.changes]}),null);
  assert.equal(applyTaskMetadataPatch(cloud,uid,{revision:7,changes:[{...patch.changes[0],field:'rewardCoins'} as unknown as typeof patch.changes[number]]}),null);
  assert.equal(prepareTaskConflict(uid,original,before,{...candidate,coins:7}),null);
});
