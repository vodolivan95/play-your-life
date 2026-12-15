import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newAccountGame } from '../src/accountGame.ts';
import { addTransaction, financeCategories, transactions } from '../src/finance.ts';
import { validateState } from '../src/stateValidation.ts';
import { mergeZenMoney, possibleZenDuplicates } from '../src/zenMoneyFinance.ts';
import { zenSnapshot } from '../integrations/zenmoney/provider.ts';

const today = '2026-12-12';
const epoch = new Date(today + 'T12:00:00Z');
const rubles = { incomeInstrument: 2, outcomeInstrument: 2 };
const supermarket = { date: today, ...rubles, income: 0, outcome: 23.75, payee: 'Рынок', id: 'buy', tag: ['food'] };
const metadata = { serverTimestamp: 123, user: [{ id: 1 }], instrument: [{ id: 2, shortTitle: 'RUB' }], tag: [{ id: 'food', title: 'Продукты на неделю' }] };

test('из Дзен-мани поступают рублёвые доходы и расходы, переводы не раздувают оборот', () => {
  const snapshot = zenSnapshot({ ...metadata, transaction: [
    supermarket,
    { ...supermarket, id: 'transfer', income: 23.75 },
    { ...supermarket, id: 'old', date: '2026-12-01' },
    { ...supermarket, id: 'currency', outcomeInstrument: 1 },
    { ...supermarket, id: 'undo', deleted: true },
    { ...supermarket, id: 'hold', hold: true },
    { ...supermarket, id: 'salary', tag: null, payee: 'Оклад', income: 1000, outcome: 0 },
    { ...supermarket, id: 'deleted-via-diff' },
  ], deletion: [{ id: 'deleted-via-diff', object: 'transaction' }] }, today, epoch);
  assert.deepEqual(snapshot.operations.map(op => [op.id, op.type, op.amount, op.category]), [
    ['buy', 'expense', 23.75, 'Продукты на неделю'], ['salary', 'income', 1000, undefined],
  ]);
  assert.equal(snapshot.excluded, 3);
  assert.deepEqual(snapshot.excludedBy, { transfers: 1, currencies: 1, pending: 1, amounts: 0 });
  assert.throws(() => zenSnapshot({ ...metadata, transaction: [{ ...supermarket, date: '2026-02-31' }] }, today), /date/);
  assert.throws(() => zenSnapshot({ ...metadata, instrument: [] }, today), /Incomplete/);
});

test('возможный дубль равен ручной операции по дате, типу, копейкам и описанию', () => {
  const manual = addTransaction(newAccountGame('Учёт'), {
    type: 'expense', amount: 23.75, categoryId: 'groceries', date: today, note: 'Рынок',
  }, epoch);
  const snapshot = zenSnapshot({ ...metadata, transaction: [
    { ...supermarket, comment: 'Овощи' },
    { ...supermarket, id: 'other-market', payee: 'Доставка' },
  ] }, today, epoch);
  assert.deepEqual(possibleZenDuplicates(manual, snapshot.operations).map(row => row.incoming.id), ['buy']);
  assert.equal(possibleZenDuplicates(mergeZenMoney(manual, snapshot), snapshot.operations).length, 0);
});

test('замена снимка обновляет и удаляет импортированное, сохраняет ручные и более старые операции', () => {
  const manual = addTransaction(newAccountGame('Учёт'), { type: 'expense', amount: 5, categoryId: 'groceries', date: today }, epoch);
  const old = { ...supermarket, id: 'old', date: '2026-12-01' };
  const full = zenSnapshot({ ...metadata, transaction: [supermarket, old] }, old.date, epoch);
  const first = mergeZenMoney(manual, full);
  validateState(first);
  assert.equal(mergeZenMoney(first, full), first);
  assert.equal(financeCategories(first).filter(row => row.name === 'Продукты на неделю').length, 1);
  const changed = zenSnapshot({ ...metadata, transaction: [{ ...supermarket, outcome: 25 }] }, today, epoch);
  const second = mergeZenMoney(first, changed);
  assert.deepEqual(transactions(second).map(row => [row.source, row.amount]), [
    ['manual', 5], ['zenmoney', 23.75], ['zenmoney', 25],
  ]);
  const moved = zenSnapshot({ ...metadata, transaction: [{ ...old, date: today }] }, today, epoch);
  const third = mergeZenMoney(second, moved);
  assert.deepEqual(transactions(third).filter(row => row.source === 'zenmoney').map(row => [row.id, row.date]), [['zenmoney_old', today]]);
  assert.throws(() => mergeZenMoney(third, { ...moved, operations: [...moved.operations, ...moved.operations] }), /повторяющиеся/);
  const cleared = mergeZenMoney(third, { ...moved, operations: [] });
  assert.deepEqual(transactions(cleared), transactions(manual));
});
