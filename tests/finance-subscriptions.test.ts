import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completeQuest, initialState } from '../src/game.ts';
import type { GameState, Quest } from '../src/game.ts';
import { subscriptionView, subscriptionDetail } from '../src/financeSubscriptions.ts';
import { budget, freshBook, series } from '../src/financeBook.ts';
import { payments, transactions } from '../src/finance.ts';

const today = '2026-01-31';
function fixture() {
  const state = initialState();
  state.goals = [{ ...state.goals[0], name: '📅 Подписки', id: 'sub', sphere: 'finance' }];
  state.quests = [
    {
      ...state.quests[0],
      name: 'Оплатить Музыка — 249,90 ₽',
      id: 'music',
      sphere: 'finance',
      goalId: 'sub',
      dueAt: today + 'T10:00',
      done: false,
      repeat: 'monthly',
    } as Quest,
  ];
  return state;
}
function view(state: GameState, book = freshBook()) {
  return subscriptionView(state, book, 'local', today);
}
test('Оплата сначала в плане, после выполнения в расходах, при переоткрытии снова в плане', () => {
  const s = fixture(),
    book = freshBook();
  const planned = view(s);
  assert.equal(payments(planned.state)[0].amount, 249.9);
  assert.equal(transactions(planned.state).length, 0);
  s.quests[0].done = true;
  s.quests[0].completedAt = today + 'T12:15:00';
  const paid = view(s);
  assert.equal(payments(paid.state).length, 0);
  assert.equal(budget(book, transactions(paid.state), [], today, 'subscriptions').used, 24990);
  assert.equal(series(transactions(paid.state), ['2026-01'])[0].expense, 24990);
  assert.equal(transactions(s).length, 0);
  s.quests[0].done = false;
  assert.equal(transactions(view(s).state).length, 0);
});
test('Списание из Дзен-мани заменяет расчёт по задаче, явная связь важнее названия', () => {
  const s = fixture(),
    book = freshBook();
  s.quests[0].done = true;
  s.financeTransactions = [
    {
      id: 'bank',
      categoryId: 'other-expense',
      note: 'Музыка',
      type: 'expense',
      date: today,
      amount: 249.9,
      source: 'zenmoney',
      createdAt: today + 'T13:00:00Z',
    },
  ];
  const computed = view(s);
  assert.equal(computed.list[0].match?.id, 'bank');
  assert.equal(transactions(computed.state).length, 1);
  assert.equal(transactions(computed.state)[0].categoryId, 'subscriptions');
  assert.equal(s.financeTransactions[0].categoryId, 'other-expense');
  s.financeTransactions[0].note = 'Иное название';
  book.details.push({ ...subscriptionDetail(s.quests[0]), id: 'bank' });
  assert.equal(transactions(view(s, book).state).length, 1);
});
test('Цена хранится в профиле. Уведомление с датой и номером не считается суммой', () => {
  const s = fixture(),
    b = freshBook();
  const task = s.quests[0];
  task.name = 'Сервис 24 · 31.01';
  assert.equal(view(s).list[0].price, 0);
  b.details.push({ ...subscriptionDetail(task), price: 23050 });
  s.quests.push({ ...task, repeatParentId: task.id, id: 'feb', dueAt: '2026-02-28T10:00' });
  assert.deepEqual(
    view(s, b).list.map((x) => x.price),
    [23050, 23050],
  );
  s.goals[0].sphere = 'sport';
  assert.equal(view(s, b).list.length, 0);
});
test('Оплата в конце месяца оставляет одно напоминание на последний день февраля', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 0, 31, 11).getTime() });
  const s = fixture();
  const next = completeQuest(s, 'music');
  assert.equal(next.quests.find((x) => x.repeatParentId === 'music')?.dueAt, '2026-02-28T10:00');
  assert.equal(transactions(view(next).state).length, 1);
  assert.equal(payments(view(next).state).length, 1);
});
test('Архив не резервирует деньги. Изменение реестра не меняет подтверждённый расход', () => {
  const s = fixture(),
    book = freshBook(),
    task = s.quests[0];
  task.name = 'Музыка';
  task.planning = { archivedAt: '2026-01-30T12:00:00Z' };
  assert.equal(view(s).list.length, 0);
  delete task.planning;
  s.financePayments = [
    {
      id: 'p',
      name: 'Музыка',
      icon: '🎵',
      amount: 150,
      interval: 1,
      group: 'subs',
      nextDate: today,
      autopay: true,
      createdAt: today + 'T10:00:00Z',
    },
  ];
  assert.equal(payments(view(s).state).length, 1);
  const suggestion = view(s).list[0].suggestion;
  assert.equal(suggestion, 15000);
  book.details.push({ ...subscriptionDetail(task), price: suggestion });
  task.done = true;
  s.financePayments[0].nextDate = '2026-02-28';
  assert.equal(transactions(view(s, book).state)[0].amount, 150);
});
test('Старое повторение без номера не создаёт второе списание за тот же месяц', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 1, 28, 12).getTime() });
  const s = fixture();
  s.quests.push({ ...s.quests[0], id: 'legacy', repeatParentId: 'music', dueAt: '2026-02-28T10:00' });
  const next = completeQuest(s, 'legacy');
  assert.equal(next.quests.find((x) => x.repeatParentId === 'legacy')?.dueAt, '2026-03-28T10:00');
});

test('Стоимость подписки наследуется через несколько повторов', () => {
  const s = fixture(), book = freshBook();
  const task = s.quests[0];
  task.name = 'Музыка';
  book.details.push({ ...subscriptionDetail(task), price: 23050 });
  s.quests.push({ ...task, repeatParentId: task.id, repeatSequence: 1, id: 'feb', dueAt: '2026-02-28T10:00' });
  s.quests.push({ ...task, repeatParentId: 'feb', repeatSequence: 2, id: 'mar', dueAt: '2026-03-31T10:00' });
  assert.deepEqual(view(s, book).list.map(x => x.price), [23050, 23050, 23050]);
});

test('Префикс, кавычки и значок не мешают найти проект подписок в сфере финансов', () => {
  const state = fixture();
  for (const name of ['Подписки', 'Мои подписки', '📌 Проект «Мои подписки»', 'Проект: “ПОДПИСКИ”']) {
    state.goals[0].name = name;
    const { projects, list } = view(state);
    assert.deepEqual(projects.map(p => p.id), ['sub']);
    assert.equal(list.length, 1);
  }
  state.goals[0].name = 'Проект «Мои подписки на новости»';
  assert.equal(view(state).projects.length, 0);
  state.goals[0].name = 'Проект «Подписки»';
  state.goals[0].sphere = 'health';
  assert.equal(view(state).projects.length, 0);
});
