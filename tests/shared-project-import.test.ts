import test from 'node:test';
import assert from 'node:assert/strict';
import type { Goal, Quest } from '../src/game.ts';
import { previewSharedProjectImport, sharedProjectSourceKey } from '../src/sharedProjectImport.ts';

const goal = (id: string, sphere: string): Goal => ({
  id, name: 'Проект', sphere, current: 0, target: 1, reward: 0, rewarded: false, created: '2026-12-26',
  description: 'не отправлять', stages: [{ id: 'm1', name: 'Первый этап', description: 'не отправлять', status: 'active' }],
});
const task = (id: string, partial: Partial<Quest> = {}): Quest => ({
  id, name: id, goalId: 'target', sphere: 'together', ownerId: 'one', stageId: 'm1', xp: 1, done: false,
  difficulty: 'Medium', notes: 'личные заметки', ...partial,
});

test('имеющийся проект из совместной сферы открывает только разрешённую проекцию', () => {
  const state = {
    goals: [goal('target', 'together'), goal('other', 'health')],
    quests: [
      task('keep'), task('no-stage', {stageId: 'nonexistent'}),
      task('direct-health', {sphere: 'health'}), task('foreign', { ownerId:'another' }),
      task('elsewhere', { goalId: 'other' }), task('archived', {planning:{archivedAt:'2026-12-25'}}),
    ],
  };
  const before = structuredClone(state);
  assert.deepEqual(previewSharedProjectImport(state, 'one', 'target'), {
    sourceKey: sharedProjectSourceKey('one','target'), sourceId: 'target', name: 'Проект',
    stages: [{ sourceId:'m1', name:'Первый этап' }],
    tasks: [{sourceId:'keep', name:'keep', done:false, sourceStageId:'m1'}, {sourceId:'no-stage', name:'no-stage', done:false, sourceStageId:null}],
  });
  assert.equal(previewSharedProjectImport(state, 'one', 'other'), null);
  assert.deepEqual(state, before);
});

test('источник стабилен, изолирован по владельцу, не зависит от заголовка; неоднозначность блокируется', () => {
  const target = goal('target', 'together');
  const before = previewSharedProjectImport({goals:[target], quests:[]}, 'one', 'target');
  const after = previewSharedProjectImport({goals:[{...target,name:'Другое название'}], quests:[]}, 'one', 'target');
  assert.equal(before?.sourceKey, after?.sourceKey);
  assert.notEqual(sharedProjectSourceKey('two','target'), before?.sourceKey);
  assert.notEqual(sharedProjectSourceKey('site/id','x'), sharedProjectSourceKey('site','id/x'));
  assert.equal(previewSharedProjectImport({goals:[target, target], quests:[]}, 'one', 'target'), null);
  assert.equal(previewSharedProjectImport({goals:[target], quests:[task('same'),task('same')]}, 'one', 'target'), null);
});

test('публикуется ограниченная выборка без исходных ID и скрытых полей', async () => {
  const { encodeSharedProjectCopy, decodeSharedProjectCopy, sharedProjectCopyId } = await import('../src/sharedProjectCopyPayload.ts');
  const preview = previewSharedProjectImport({goals:[goal('target','together')], quests:[task('done', {done:true})]}, 'one', 'target')!;
  const encoded = encodeSharedProjectCopy(preview);
  assert.deepEqual(decodeSharedProjectCopy(encoded), {stages:['Первый этап'],tasks:[{name:'done',stage:0,done:true}]});
  assert.equal(encoded.includes('target'),false);
  assert.equal(encoded.includes('m1'),false);
  assert.equal(decodeSharedProjectCopy('{"stages":[],"tasks":[{"name":"bad","stage":2,"done":false}]}'),null);
  assert.equal(decodeSharedProjectCopy('{"stages":[],"tasks":[],"private":"hidden"}'),null);
  assert.throws(() => encodeSharedProjectCopy({...preview,tasks:Array.from({length:61},(_,i)=>({...preview.tasks[0],sourceId:String(i)}))}));
  const id = await sharedProjectCopyId(preview.sourceKey);
  assert.match(id,/^[a-f0-9]{64}$/);
  assert.equal(id,await sharedProjectCopyId(preview.sourceKey));
  assert.notEqual(id,await sharedProjectCopyId(sharedProjectSourceKey('other','target')!));
});
