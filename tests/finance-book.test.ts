import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCategories,
  balance,
  blankPlan,
  budget,
  freshBook,
  parseMoney,
  planAt,
  previous,
  savePlan,
  series,
  sumParts,
  validBook,
  validParts,
} from '../src/financeBook.ts';
import type { FinanceTransaction, PaymentEntry } from '../src/finance.ts';
import { addCategory, financeCategories, validFinanceCategories } from '../src/finance.ts';
import { initialState } from '../src/game.ts';

const t: FinanceTransaction = {
  id: 'a',
  categoryId: 'other-expense',
  note: 'Магазин',
  amount: 84.01,
  date: '2026-01-02',
  type: 'expense',
  createdAt: '2026-01-02T00:00:00Z',
  source: 'zenmoney',
};
const d = {
  id: t.id,
  category: 'groceries',
  sphere: '',
  goal: '',
  stage: '',
  task: '',
  account: '',
  comment: '',
  skipDay: true,
  parts: [
    { name: 'Хлеб', cents: 4500 },
    { name: 'Фрукты', cents: 3901 },
  ],
};
test('Проверка точности суммы и разбивки', () => {
  assert.equal(parseMoney('1 055,12'), 105512);
  for (const v of ['-2', '1e2', '0,001', '2,', '.', '100000001']) assert.ok(Number.isNaN(parseMoney(v)));
  assert.ok(validParts(d.parts));
  assert.equal(sumParts(d.parts), 8401);
  assert.ok(!validParts([...d.parts, { name: ' хлеб ', cents: 100 }]));
  const b = freshBook();
  b.details.push(d);
  assert.ok(validBook(b));
  assert.ok(!validBook({ ...b, details: [d, d] }));
  assert.ok(!validBook({ ...b, plans: [{ ...blankPlan('2026-02-29'), limit: 250 }] }));
  assert.ok(!validBook({ ...b, accounts: [{ id: 'a', name: 'A', opening: '0', included: true }] }));
  assert.ok(!validBook({ ...b, plans: [{ ...blankPlan('2026-01'), limit: 500, parts: d.parts }] }));
});
test('Свойство пропуска дня не меняет месячный расход и данные источника', () => {
  const b = freshBook();
  b.details.push(d);
  const rows = applyCategories([t], b, financeCategories(initialState()));
  assert.equal(rows[0].categoryId, 'groceries');
  assert.equal(t.categoryId, 'other-expense');
  assert.equal(budget(b, rows, [], t.date).used, 0);
  assert.equal(budget(b, rows, [], '2026-01', 'groceries').used, 8401);
  assert.equal(series(rows, ['2026-01'])[0].net, -8401);
  assert.equal(applyCategories([{ ...t, amount: 90 }], b, financeCategories(initialState()))[0].amount, 90);
});
test('Категории на русском проходят валидацию и правило не меняет явно заданную категорию', () => {
  const s = addCategory(initialState(), { name: 'Хобби и отдых', type: 'expense', icon: '🎨' });
  assert.ok(validFinanceCategories(s.financeCategories));
  const b = freshBook();
  b.rules.push({ kind: 'expense', merchant: 'магазин', category: 'groceries' });
  const rows = applyCategories(
    [t, { ...t, categoryId: 'car' }, { ...t, type: 'income', categoryId: 'other-income' }],
    b,
    financeCategories(s),
  );
  assert.deepEqual(
    rows.map((x) => x.categoryId),
    ['groceries', 'car', 'other-income'],
  );
});
test('Перевод меняет счета без двойного учёта и не влияет на расходы', () => {
  const b = freshBook();
  b.accounts = [
    { id: 'a', name: 'A', opening: 10000, included: true },
    { id: 'b', name: 'Б', opening: 0, included: true },
  ];
  b.transfers.push({ id: 'm', from: 'a', to: 'b', date: t.date, cents: 1000 });
  assert.equal(balance(b, [t], '2026-01-01'), 10000);
  assert.equal(balance(b, [t], t.date), 1599);
  assert.equal(balance(b, [t], t.date, 'b'), 1000);
  b.accounts[1].included = false;
  assert.equal(balance(b, [t], t.date), 599);
  assert.equal(budget(b, [t], [], '2026-01').used, 8401);
});
test('Повтор, ручная замена, перенос и отмена на границе года', () => {
  let b = savePlan(freshBook(), { ...blankPlan('2025-12'), limit: 10000, repeat: true, carry: true });
  assert.equal(previous('2026-01'), '2025-12');
  assert.equal(budget(b, [t], [], '2026-02').limit, 11599);
  b = savePlan(b, { ...blankPlan('2026-03'), limit: 2500 });
  assert.equal(budget(b, [t], [], '2026-03').limit, 2500);
  assert.equal(budget(b, [t], [], '2026-04').limit, 12500);
  b = savePlan(b, blankPlan('2026-04'));
  assert.equal(budget(b, [t], [], '2026-05').limit, 0);
  assert.equal(previous('2024-03-01'), '2024-02-29');
});
test('Дневной авторасчёт, ручной день и гибкий бюджет с платежами', () => {
  const pay = [{ nextDate: '2026-01-13', amount: 10 }] as PaymentEntry[];
  let b = savePlan(freshBook(), { ...blankPlan('2026-01'), limit: 32000 });
  b = savePlan(b, { ...blankPlan('2026-01-01'), mode: 'auto', repeat: true });
  assert.equal(budget(b, [t], pay, '2026-01-05').limit, 1000);
  b = savePlan(b, { ...blankPlan('2026-01-03'), mode: 'flex', repeat: true });
  b = savePlan(b, { ...blankPlan('2026-01-04'), limit: 1000 });
  assert.equal(budget(b, [t], pay, '2026-01-03').limit, Math.floor((32000 - 8401 - 1000 - 1000) / 28));
  assert.equal(planAt(b.plans, '2026-01-04')?.mode, 'manual');
  assert.equal(planAt(b.plans, '2026-01-05')?.mode, 'flex');
});
test('Сброшенный будущий лимит не уменьшает число дней в гибком бюджете', () => {
  let b = savePlan(freshBook(), { ...blankPlan('2026-12'), limit: 310000 });
  b = savePlan(b, { ...blankPlan('2026-12-30'), mode: 'flex', repeat: true });
  b = savePlan(b, blankPlan('2026-12-31'));
  assert.equal(budget(b, [], [], '2026-12-30').limit, 155000);
});
