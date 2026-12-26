import assert from 'node:assert/strict';
import test from 'node:test';
import { newAccountGame } from '../src/accountGame.ts';
import { AccountSave, type SaveRow } from '../src/accountPersistence.ts';
import { planAccountTaskConflict } from '../src/accountTaskConflictPlan.ts';
import type { Quest } from '../src/game.ts';

const task = (id: string, patch: Partial<Quest> = {}): Quest =>
  ({ id, name: id, done: false, sphere:'health', xp: 20, difficulty:'Medium', sourceType:'USER_CREATED', ownerId:'owner', rewardCoins:0, ...patch });
const state = (quests: Quest[]) => ({ ...newAccountGame('Черновик'), quests });
const base = { revision: 1, state: state([task('held'), task('safe')]) };
const changed = (a: Partial<Quest>, b: Partial<Quest>, from = base.state) => ({
  ...from, quests: from.quests.map(q => ({...q, ...(q.id === 'held' ? a : b)})),
});
const local = changed({ name:'Телефон', notes:'локальная заметка' }, { notes:'новая заметка' });
const server = (revision = 2): SaveRow => ({
  revision, state:changed({ name:'Сайт' }, { priority:'high' }),
});

test('готовит только подтверждённую независимую карточку, удерживает весь конфликт', () => {
  const cloud = server();
  const result = planAccountTaskConflict({ base, local, cloud });
  assert.equal(result.kind, 'preview');
  if (result.kind !== 'preview') return;
  assert.deepEqual(result.safeIds, ['safe']);
  assert.deepEqual(result.held, [{id:'held', fields:['title']}]);
  assert.equal(result.candidate.revision, cloud.revision);
  assert.deepEqual(result.candidate.state.quests, changed({ name:'Сайт' }, { notes:'новая заметка', priority:'high' }).quests);
  assert.equal(local.quests[0].notes, 'локальная заметка');
  assert.equal(cloud.state.quests[1].notes, undefined);
});

test('потерянный ответ: новая облачная копия уже содержит независимое изменение', () => {
  const cloud = { revision:3, state:changed({ name:'Сайт' }, { notes:'новая заметка', priority:'high' }) };
  const proposal = planAccountTaskConflict({ base, local, cloud });
  assert.equal(proposal.kind, 'preview');
  if (proposal.kind !== 'preview') return;
  assert.deepEqual(proposal.safeIds, []);
  assert.deepEqual(proposal.held, [{id:'held', fields:['title']}]);
});

test('останавливается при непроверенной ревизии, зависимости и исчезнувшей карточке', () => {
  for (const [draft, cloud, reason] of [
    [local, server(1), 'older-cloud'],
    [{ ...local, xp:5 }, server(), 'cross-record'],
    [changed({}, { dueAt:'2026-12-26' }), server(), 'dependent-card'],
    [local, { revision:2, state:{ ...base.state, quests:[base.state.quests[1]] } }, 'unknown-card'],
    [changed({}, { tickTickTaskId:'linked' }), server(), 'dependent-card'],
    [changed({}, { goalId:'another' }), server(), 'dependent-card'],
    [changed({}, { done:true }), server(), 'dependent-card'],
    [changed({}, { name:'' }), server(), 'invalid'],
  ] as const) assert.deepEqual(planAccountTaskConflict({ base, local:draft, cloud }), {kind:'stop', reason});
});

const memory = (items = new Map<string,string>()): Storage => ({
  get length() { return items.size; }, getItem: key => items.get(key) ?? null,
  setItem: (key,value) => {items.set(key,value);}, removeItem: key => {items.delete(key);},
  key: i => Array.from(items.keys())[i] ?? null, clear: () => {items.clear();},
});

test('AccountSave читает сервер заново, не отправляет черновик и отменяет устаревший результат', async () => {
  let load: (direct?: boolean) => Promise<SaveRow | null> = async () => base;
  let writes = 0;
  let release: (_: SaveRow) => void = () => undefined;
  const storage = memory();
  const engine = new AccountSave('owner', {
    load: direct => load(direct),
    save: async () => { writes++; throw new Error('No write in preview'); },
    create: async () => { writes++; throw new Error('No create in preview'); },
  }, storage, 'preview');
  try {
    await engine.start();
    engine.change(local);
    load = async () => { throw new Error('offline'); };
    assert.equal(await engine.previewTaskConflict(planAccountTaskConflict), null);
    load = async direct => {
      assert.equal(direct, true);
      return server();
    };
    assert.equal((await engine.previewTaskConflict(planAccountTaskConflict))?.kind,'preview');
    load = direct => {
      assert.equal(direct, true);
      return new Promise(resolve => { release = resolve; });
    };
    const previous = engine.previewTaskConflict(planAccountTaskConflict);
    engine.change(changed({}, {notes:'только что изменилось'}, local));
    release(server());
    assert.equal(await previous, null);
    load = async () => server();
    const next = await engine.previewTaskConflict(planAccountTaskConflict);
    assert.equal(next?.kind === 'preview' && next.candidate.state.quests[1].notes, 'только что изменилось');
    assert.equal(writes, 0);
    const raw = storage.getItem('play-your-life-account:owner:draft:preview');
    assert.equal(raw && JSON.parse(raw).state.quests[0].name, 'Телефон');
  } finally { engine.dispose(); }
});

test('холодный запуск с двумя независимыми черновиками не планирует отправку', async () => {
  const seed = (name:string, at:number) => JSON.stringify({userId:'owner', revision:1, savedAt:at,
    sent:[], lineage:[], base:base.state, state:changed({name},{})});
  const storage = memory(new Map([
    ['play-your-life-account:owner:draft:a', seed('другая ветка', 10)],
    ['play-your-life-account:owner:draft:b', seed('новая ветка', 20)],
  ]));
  let writes = 0, reads = 0;
  const engine = new AccountSave('owner', {
    load: async () => { reads++; return server(); },
    save: async () => { writes++; return null; },
    create: async () => { writes++; throw new Error('No create'); },
  }, storage, 'cold');
  try {
    await engine.start();
    assert.equal(engine.current.status, 'conflict');
    assert.equal(await engine.previewTaskConflict(planAccountTaskConflict), null);
    assert.equal(reads, 1);
    assert.equal(writes, 0);
    assert.equal(storage.length >= 2, true);
  } finally { engine.dispose(); }
});
