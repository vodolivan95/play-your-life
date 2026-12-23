import { startStopwatch, finishFocus, focusRecords } from '../src/focusSessions.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newAccountGame } from '../src/accountGame.ts';
import { AccountSave } from '../src/accountPersistence.ts';
import type { SaveDriver, SaveRow } from '../src/accountPersistence.ts';
import { playerProgress, spheres } from '../src/game.ts';
import type { GameState } from '../src/game.ts';
import { restoreBackup, stateStorageKey } from '../src/backup.ts';
import { saveTask } from '../src/planning.ts';
class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  key(i: number) {
    return [...this.items.keys()][i] ?? null;
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  clear() {
    this.items.clear();
  }
}
function driver(initial: SaveRow | null = null) {
  let row = initial;
  let offline = false;
  const api: SaveDriver = {
    async load() {
      if (offline) throw Error('offline');
      return row;
    },
    async create(state) {
      if (offline) throw Error('offline');
      row ??= { state, revision: 1 };
      return row;
    },
    async save(state, revision) {
      if (offline) throw Error('offline');
      if (!row || row.revision !== revision) return null;
      row = { state, revision: revision + 1 };
      return row;
    },
  };
  return {
    api,
    get row() {
      return row;
    },
    replace(next: SaveRow) {
      row = next;
    },
    offline(value: boolean) {
      offline = value;
    },
  };
}
const factory = () => newAccountGame('Игрок');
test('повтор отдельной записи оставляет другие изменения в очереди', async () => {
  const cloud = driver();
  const engine = new AccountSave('test', cloud.api, new MemoryStorage());
  await engine.start(factory);
  const first = saveTask(engine.current.state!, { id: 'one', name: 'Первая', sphere: 'health', difficulty: 'Simple' });
  engine.change(saveTask(first, { id: 'two', name: 'Вторая', sphere: 'health', difficulty: 'Simple' }));
  await engine.retryRecord(engine.pendingRecords.find(record => record.id === 'one')!);
  assert.deepEqual(cloud.row!.state.quests.map(task => task.id), ['one']);
  assert.deepEqual(engine.pendingRecords.map(record => record.id), ['two']);
  await engine.flush();
  assert.deepEqual(cloud.row!.state.quests.map(task => task.id), ['one', 'two']);
  engine.dispose();
});
test('новый аккаунт: 0 XP и лайфкоинов, все 9 сфер нулевые, нет демо-проектов', () => {
  const state = factory();
  assert.equal(state.xp, 0);
  assert.equal(state.coins, 0);
  assert.equal(playerProgress(state).level, 1);
  assert.equal(state.completed, 0);
  assert.deepEqual(state.goals, []);
  assert.deepEqual(state.quests, []);
  assert.deepEqual(state.events, []);
  for (const sphere of spheres) assert.equal(state.spheres[sphere.id].xp, 0);
  assert.equal(restoreBackup(JSON.stringify(state)).profile.mode, 'personal');
});
test('новый пользователь не наследует сохранения другого аккаунта или гостя', async () => {
  const storage = new MemoryStorage(),
    first = driver(),
    second = driver();
  storage.setItem(stateStorageKey, JSON.stringify({ ...factory(), xp: 999 }));
  const a = new AccountSave('a', first.api, storage, 'a');
  await a.start(factory);
  a.change({ ...a.current.state!, xp: 35 });
  await a.flush();
  a.dispose();
  const b = new AccountSave('b', second.api, storage, 'b');
  await b.start(factory);
  assert.equal(b.current.state!.xp, 0);
  b.dispose();
  const again = new AccountSave('a', first.api, storage, 'again');
  await again.start(factory);
  assert.equal(again.current.state!.xp, 35);
  again.dispose();
});
test('перезагрузка после офлайн-изменений отправляет сохранённый прогресс', async () => {
  const storage = new MemoryStorage(),
    cloud = driver(),
    a = new AccountSave('a', cloud.api, storage, 'tab1');
  await a.start(factory);
  cloud.offline(true);
  a.change({ ...a.current.state!, xp: 20, coins: 5 });
  await a.flush();
  assert.equal(a.current.status, 'offline');
  a.dispose();
  const b = new AccountSave('a', cloud.api, storage, 'tab2');
  await b.start(factory);
  assert.equal(b.current.state!.xp, 20);
  cloud.offline(false);
  await b.flush();
  assert.equal(cloud.row!.state.xp, 20);
  assert.equal(b.current.status, 'saved');
  b.dispose();
});
test('без сети и локальной копии существующая игра не заменяется пустой', async () => {
  const cloud = driver({ state: { ...factory(), xp: 150 }, revision: 9 });
  cloud.offline(true);
  const a = new AccountSave('a', cloud.api, new MemoryStorage(), 'tab');
  await a.start(factory);
  assert.equal(a.current.state, null);
  assert.equal(a.current.status, 'error');
  assert.equal(cloud.row!.state.xp, 150);
  a.dispose();
});
test('правки двух устройств с одной общей точкой сливаются автоматически, без вопроса игроку', async () => {
  const cloud = driver(),
    a = new AccountSave('a', cloud.api, new MemoryStorage(), 'tab');
  await a.start(factory);
  const localQuest = {
    id: 'q-local', name: 'С телефона', sphere: 'english', xp: 20,
    done: true, difficulty: 'Medium',
  };
  a.change({ ...a.current.state!, xp: 20, quests: [localQuest] });
  // «Другое устройство» сохранило свою правку поверх той же версии (revision 1).
  const remoteQuest = {
    id: 'q-remote', name: 'С компьютера', sphere: 'health', xp: 30,
    done: true, difficulty: 'Hard',
  };
  cloud.replace({
    state: { ...factory(), xp: 30, quests: [remoteQuest] },
    revision: 2,
  });
  await a.flush();
  // Конфликтного экрана больше нет — обе задачи на месте, суммы накопительных
  // полей (xp) сложены, а не затёрты одна другой.
  assert.equal(a.current.status, 'saved');
  assert.equal(a.current.remote, null);
  assert.equal(a.current.state!.xp, 50);
  assert.deepEqual(
    a.current.state!.quests.map((q) => q.id).sort(),
    ['q-local', 'q-remote'],
  );
  assert.equal(cloud.row!.state.xp, 50);
  a.dispose();
});
/**
 * Облачная версия, которую структурное автослияние (`src/stateMerge.ts`) не сможет
 * принять: независимо от xp здесь портится сфера «health» (highScore меньше score),
 * что отклонит `validateState()` после слияния. Так тест ниже проверяет настоящий,
 * неразрешимый автоматически конфликт — расхождение одного только xp теперь
 * сливается само по себе (см. тест выше).
 */
function unmergeable(state: GameState): GameState {
  return {
    ...state,
    spheres: { ...state.spheres, health: { xp: 0, score: 5, highScore: 3, previousScore: 0 } },
  };
}
test('когда автослияние невозможно (структурно несовместимые правки), остаётся ручной выбор, а не тихая порча данных', async () => {
  const cloud = driver(),
    a = new AccountSave('a', cloud.api, new MemoryStorage(), 'tab');
  await a.start(factory);
  a.change({ ...a.current.state!, xp: 20 });
  cloud.replace({ state: unmergeable({ ...factory(), xp: 50 }), revision: 2 });
  await a.flush();
  // Автослияние честно не берётся за эту пару (результат не прошёл бы validateState) —
  // игра не закрывает глаза молча и не шлёт в облако испорченное состояние, а ждёт
  // явного выбора, как и раньше.
  assert.equal(a.current.status, 'conflict');
  assert.equal(a.current.state!.xp, 20);
  assert.equal(a.current.remote!.state.xp, 50);
  await a.chooseLocal();
  assert.equal(cloud.row!.state.xp, 20);
  a.dispose();
});
test('принятие облачной версии оставляет резервную копию местных изменений', async () => {
  const storage = new MemoryStorage(),
    cloud = driver(),
    a = new AccountSave('a', cloud.api, storage, 'tab');
  await a.start(factory);
  a.change({ ...a.current.state!, xp: 20 });
  cloud.replace({ state: unmergeable({ ...factory(), xp: 90 }), revision: 2 });
  await a.flush();
  assert.equal(a.current.status, 'conflict');
  await a.chooseRemote();
  assert.equal(a.current.state!.xp, 90);
  assert.ok(
    [...Array(storage.length)].some((_, i) =>
      storage.key(i)!.includes(':recovery:'),
    ),
  );
  a.dispose();
});
test('изменение во время отправки не теряется после ответа сервера', async () => {
  const cloud = driver();
  let release!: () => void;
  let started!: () => void;
  const begun = new Promise<void>((resolve) => {
    started = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let first = true;
  const api: SaveDriver = {
    ...cloud.api,
    async save(state: GameState, revision: number) {
      if (first) {
        first = false;
        started();
        await gate;
      }
      return cloud.api.save(state, revision);
    },
  };
  const a = new AccountSave('a', api, new MemoryStorage(), 'tab');
  await a.start(factory);
  a.change({ ...factory(), xp: 20 });
  const saving = a.flush();
  await begun;
  a.change({ ...factory(), xp: 55 });
  release();
  await saving;
  assert.equal(cloud.row!.state.xp, 55);
  assert.equal(cloud.row!.revision, 3);
  a.dispose();
});
test('завершившийся запрос старого аккаунта не обновляет отключённую игру', async () => {
  let release!: (row: SaveRow) => void;
  const pending = new Promise<SaveRow>((resolve) => {
    release = resolve;
  });
  const cloud = driver();
  const a = new AccountSave(
    'a',
    { ...cloud.api, load: () => pending },
    new MemoryStorage(),
    'tab',
  );
  let notifications = 0;
  a.subscribe(() => notifications++);
  const starting = a.start(factory);
  a.dispose();
  release({ state: { ...factory(), xp: 100 }, revision: 4 });
  await starting;
  assert.equal(notifications, 0);
  assert.equal(a.current.state, null);
});

test('Отправить в облако: после сбоя отправляет правку и ждёт подтверждения', async () => {
  const storage = new MemoryStorage();
  const cloud = driver();
  const engine = new AccountSave('me', cloud.api, storage);
  await engine.start(factory);
  cloud.offline(true);
  engine.change({ ...engine.current.state!, xp: 15 });
  await engine.synchronize();
  assert.equal(engine.current.status, 'offline');
  assert.equal(cloud.row!.state.xp, 0);
  assert.ok(engine.pending);
  cloud.offline(false);
  await Promise.all([engine.synchronize(), engine.synchronize()]);
  assert.equal(cloud.row!.state.xp, 15);
  assert.equal(cloud.row!.revision, 2);
  assert.equal(engine.current.status, 'saved');
  assert.equal(engine.pending, false);
  engine.dispose();
});

test('Отправка с экрана ошибки игнорирует чужую и битую копии, перечитывает свой черновик', async () => {
  const storage = new MemoryStorage();
  const cloud = driver();
  const engine = new AccountSave('me', cloud.api, storage);
  cloud.offline(true);
  await engine.start(factory);
  cloud.offline(false);
  const draft = { userId: 'me', revision: 1, savedAt: 123, state: { ...factory(), xp: 14 } };
  storage.setItem('play-your-life-account:me:draft:other', JSON.stringify({ ...draft, userId: 'other' }));
  storage.setItem('play-your-life-account:me:draft:broken', '{');
  await engine.synchronize();
  assert.match(engine.current.message, /Ничего не отправлено/);
  assert.equal(cloud.row, null);
  cloud.replace({ state: factory(), revision: 1 });
  storage.setItem('play-your-life-account:me:draft:valid', JSON.stringify(draft));
  await engine.synchronize();
  assert.equal(engine.current.status, 'saved');
  assert.equal(cloud.row?.state.xp, 14);
  engine.dispose();
});

test('Ручная отправка останавливается при конфликте', async () => {
  const cloud = driver();
  const engine = new AccountSave('me', cloud.api, new MemoryStorage());
  await engine.start(factory);
  engine.change({ ...factory(), profile: { ...factory().profile, name: 'Здесь' } });
  cloud.replace({ state: unmergeable(newAccountGame('Там')), revision: 2 });
  await engine.synchronize();
  await engine.synchronize();
  assert.equal(engine.current.status, 'conflict');
  assert.equal(cloud.row!.state.profile.name, 'Там');
  assert.equal(engine.current.state!.profile.name, 'Здесь');
  engine.dispose();
});

test('Офлайн-фокус переживает закрытие, после подключения объединяется с историей второго устройства один раз', async () => {
  const storage = new MemoryStorage();
  const base = saveTask(factory(), {id:'task',name:'Проверка',sphere:'health',difficulty:'Simple'});
  const cloud = driver({state:base, revision:1});
  const first = new AccountSave('player', cloud.api, storage, 'first');
  await first.start(factory);
  const at = (m:number) => new Date(2026, 10, 10, 12, m);
  cloud.offline(true);
  first.change(startStopwatch(base, {taskId:'task'}, at(0), 'phone'));
  await first.flush();
  assert.equal(first.current.status, 'offline');
  first.dispose();
  const reopened = new AccountSave('player', cloud.api, storage, 'reopened');
  await reopened.start(factory);
  assert.equal(reopened.current.state?.focusSession?.id, 'phone');
  reopened.change(finishFocus(reopened.current.state!, {}, at(4)));
  await reopened.flush();
  cloud.replace({state:finishFocus(startStopwatch(base,{taskId:'task'},at(5),'web'),{},at(7)), revision:2});
  cloud.offline(false);
  await reopened.flush();
  await reopened.synchronize();
  assert.equal(reopened.current.status, 'saved');
  assert.deepEqual(focusRecords(cloud.row!.state).map(r=>r.seconds), [120,240]);
  reopened.dispose();
});
