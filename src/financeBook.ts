import type { FinanceTransaction, PaymentEntry } from './finance.ts';
import { zenDate } from './zenMoneyProtocol.ts';

// Денежные поля книги — целые копейки. Операции FinanceTransaction остаются в рублях.
export type Part = { name: string; cents: number };
export type Detail = {
  id: string;
  category: string;
  parts: Part[];
  sphere: string;
  goal: string;
  stage: string;
  task: string;
  account: string;
  comment: string;
  skipDay: boolean;
  receipt?: string;
  price?: number;
};
export type Plan = {
  period: string;
  category: string;
  limit: number;
  parts: Part[];
  repeat: boolean;
  carry: boolean;
  threshold: number;
  mode: 'manual' | 'auto' | 'flex';
  income: number;
  reserve: number;
  required: number;
  target: number;
  weekday?: boolean;
};
export type Wallet = { id: string; name: string; opening: number; included: boolean };
export type Transfer = { id: string; date: string; from: string; to: string; cents: number };
export type Rule = { merchant: string; category: string; kind: string };
export type Book = {
  plans: Plan[];
  details: Detail[];
  accounts: Wallet[];
  transfers: Transfer[];
  rules: Rule[];
  favorites: string[];
  subs: { category: string; name: string }[];
};
export function freshBook(): Book {
  return { plans: [], details: [], accounts: [], transfers: [], rules: [], favorites: [], subs: [] };
}
export function blankPlan(period: string, category = ''): Plan {
  return {
    period,
    category,
    limit: 0,
    parts: [],
    repeat: false,
    carry: false,
    threshold: 80,
    mode: 'manual',
    income: 0,
    reserve: 0,
    required: 0,
    target: 0,
  };
}
export const cents = (r: number) => Math.round(r * 100);
export function parseMoney(input: string) {
  const raw = input
    .trim()
    .replace(/[\s\u00a0]/g, '')
    .replace(',', '.');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(raw)) return NaN;
  const n = cents(Number(raw));
  return n <= 1e10 ? n : NaN;
}
export const sumParts = (list: Part[]) => list.reduce((s, p) => s + p.cents, 0);
const str = (v: unknown) => typeof v === 'string' && v.length <= 300;
const cash = (v: number) => Number.isSafeInteger(v) && v >= 0 && v <= 1e10;
function list<T>(values: T[], max: number, check: (v: T) => boolean, key: (v: T) => string) {
  return (
    Array.isArray(values) &&
    values.length <= max &&
    values.every((x) => x != null && check(x)) &&
    new Set(values.map(key)).size === values.length
  );
}
export function validParts(parts: Part[]) {
  return list(
    parts,
    100,
    (p) => str(p.name) && !!p.name.trim() && p.name.length <= 60 && cash(p.cents) && p.cents > 0,
    (p) => p.name.trim().toLowerCase(),
  );
}
export function validBook(input: unknown): input is Book {
  if (!input || typeof input !== 'object') return false;
  const b = input as Book;
  return (
    list(
      b.plans,
      2500,
      (p) =>
        str(p.period) &&
        (/^\d{4}-(0[1-9]|1[012])$/.test(p.period) || zenDate(p.period)) &&
        str(p.category) &&
        [p.limit, p.income, p.reserve, p.target, p.required].every(cash) &&
        validParts(p.parts) &&
        sumParts(p.parts) <= p.limit &&
        ['manual', 'flex', 'auto'].includes(p.mode) &&
        typeof p.carry === 'boolean' &&
        typeof p.repeat === 'boolean' &&
        (p.weekday === undefined || typeof p.weekday === 'boolean') &&
        Number.isInteger(p.threshold) &&
        p.threshold >= 0 &&
        p.threshold <= 100,
      (p) => p.period + '|' + p.category,
    ) &&
    list(
      b.details,
      6000,
      (d) =>
        [d.id, d.category, d.account, d.sphere, d.goal, d.stage, d.task, d.comment].every(str) &&
        typeof d.skipDay === 'boolean' &&
        validParts(d.parts) &&
        (d.price === undefined || (cash(d.price) && d.price > 0)) &&
        (d.receipt === undefined || str(d.receipt)),
      (d) => d.id,
    ) &&
    list(
      b.accounts,
      100,
      (a) =>
        str(a.id) &&
        str(a.name) &&
        typeof a.opening === 'number' &&
        cash(Math.abs(a.opening)) &&
        typeof a.included === 'boolean',
      (a) => a.id,
    ) &&
    list(
      b.transfers,
      2000,
      (x) =>
        str(x.id) &&
        str(x.date) &&
        zenDate(x.date) &&
        str(x.from) &&
        str(x.to) &&
        x.from !== x.to &&
        cash(x.cents) &&
        x.cents > 0,
      (x) => x.id,
    ) &&
    list(
      b.rules,
      500,
      (r) => str(r.merchant) && str(r.category) && ['income', 'expense'].includes(r.kind),
      (r) => r.kind + ':' + r.merchant,
    ) &&
    list(b.favorites, 200, str, (f) => f) &&
    list(
      b.subs,
      500,
      (s) => str(s.name) && str(s.category) && !!s.name.trim() && s.name.length <= 60,
      (s) => s.category + '|' + s.name.toLowerCase(),
    )
  );
}
export function isUnsorted(t: FinanceTransaction) {
  return t.categoryId === 'other-' + t.type;
}
export function merchant(t: FinanceTransaction) {
  return (t.note || '').trim().toLocaleLowerCase('ru');
}
export function applyCategories(rows: FinanceTransaction[], book: Book, categories: { id: string; type: string }[]) {
  const map = new Map(book.details.map((d) => [d.id, d]));
  const rules = new Map(book.rules.map((r) => [r.kind + ':' + r.merchant, r.category]));
  return rows.map((t) => {
    const cat = map.get(t.id)?.category || (isUnsorted(t) && rules.get(t.type + ':' + merchant(t)));
    return cat && categories.some((k) => k.id === cat && k.type === t.type) ? { ...t, categoryId: cat } : t;
  });
}
export const signed = (row: FinanceTransaction) => cents(row.amount) * (row.type === 'expense' ? -1 : 1);
export function balance(b: Book, rows: FinanceTransaction[], date: string, account?: string) {
  const ids = new Set(b.accounts.filter((a) => (account ? a.id === account : a.included)).map((a) => a.id));
  const assignments = new Map(b.details.map((d) => [d.id, d.account]));
  let amount = b.accounts.reduce((v, a) => v + (ids.has(a.id) ? a.opening : 0), 0);
  for (const t of rows) if (t.date <= date && ids.has(assignments.get(t.id) || b.accounts[0]?.id)) amount += signed(t);
  for (const x of b.transfers)
    if (x.date <= date) amount += x.cents * (Number(ids.has(x.to)) - Number(ids.has(x.from)));
  return amount;
}
export const previous = (key: string, delta = -1) => {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + (d ? 0 : delta), d ? d + delta : 1));
  return dt.toISOString().slice(0, key.length);
};
const weekday = (key: string) => new Date(key + 'T12:00Z').getUTCDay();
export function planAt(plans: Plan[], period: string, category = '') {
  const same = plans.filter((p) => p.category === category && p.period.length === period.length);
  return (
    same.find((p) => p.period === period) ??
    same
      .filter(
        (p) =>
          (p.repeat || (p.limit === 0 && p.mode === 'manual')) &&
          p.period < period &&
          (!p.weekday || weekday(period) === weekday(p.period)),
      )
      .sort((a, b) => b.period.localeCompare(a.period))[0]
  );
}
export const pendingCents = (payments: PaymentEntry[], start: string, end: string) =>
  payments.reduce(
    (sum, p) => sum + (p.nextDate && p.nextDate >= start && p.nextDate <= end ? cents(p.amount ?? 0) : 0),
    0,
  );
export function spent(rows: FinanceTransaction[], book: Book, key: string, cat = '') {
  const skipped = new Set(key.length === 10 ? book.details.filter((x) => x.skipDay).map((d) => d.id) : []);
  return rows.reduce(
    (v, t) =>
      v +
      (t.type === 'expense' && t.date.startsWith(key) && (!cat || t.categoryId === cat) && !skipped.has(t.id)
        ? cents(t.amount)
        : 0),
    0,
  );
}
export function budget(
  book: Book,
  rows: FinanceTransaction[],
  payments: PaymentEntry[],
  period: string,
  category = '',
) {
  const day = period.length === 10,
    month = period.slice(0, 7);
  const p = planAt(book.plans, period, category) ?? blankPlan(period, category);
  const before = previous(period);
  const old = planAt(book.plans, before, category);
  const carry =
    p.carry && old && old.mode === 'manual' ? Math.max(0, old.limit - spent(rows, book, before, category)) : 0;
  const used = spent(rows, book, period, category);
  let base = p.limit;
  if (day && p.mode !== 'manual' && !category) {
    const master = budgetMonth(book, rows, month);
    const end = new Date(Date.UTC(+period.slice(0, 4), +period.slice(5, 7), 0)).toISOString().slice(0, 10);
    const days = +end.slice(-2);
    const flexible = p.mode === 'flex';
    const start = flexible ? period : month + '-01';
    const paid = flexible
      ? spent(
          rows.filter((t) => t.date < period),
          book,
          month,
        )
      : 0;
    const due = pendingCents(payments, start, end);
    let left = master.limit - paid - Math.max(master.required, due);
    let count = days - Number(start.slice(-2)) + 1;
    if (flexible)
      for (let date = previous(period, 1); date <= end; date = previous(date, 1)) {
        const fixed = planAt(book.plans, date);
        if (fixed?.mode === 'manual' && fixed.limit > 0) {
          left -= fixed.limit;
          count--;
        }
      }
    base = Math.max(0, Math.floor(left / Math.max(1, count)));
  }
  return { p: { ...p, period }, limit: base + carry, used, carry, remaining: base + carry - used };
}
function budgetMonth(book: Book, rows: FinanceTransaction[], month: string) {
  const p = planAt(book.plans, month) ?? blankPlan(month);
  const prev = previous(month);
  return {
    ...p,
    limit: p.limit + (p.carry ? Math.max(0, (planAt(book.plans, prev)?.limit || 0) - spent(rows, book, prev)) : 0),
  };
}
export function savePlan(book: Book, p: Plan): Book {
  return { ...book, plans: [...book.plans.filter((x) => x.category !== p.category || x.period !== p.period), p] };
}
export function series(rows: FinanceTransaction[], periods: string[]) {
  const buckets = new Map(periods.map((key) => [key, { key, income: 0, expense: 0, net: 0 }]));
  for (const row of rows) {
    const bucket = buckets.get(row.date.slice(0, periods[0]?.length));
    if (bucket) {
      bucket[row.type] += cents(row.amount);
      bucket.net += signed(row);
    }
  }
  return [...buckets.values()];
}

// При одновременной правке одного лимита нельзя объединять суммы двух разбивок.
// Сравниваем целые записи, сохраняя независимые изменения на обоих устройствах.
export function mergeBooks(
  base: Book | undefined,
  local: Book,
  remote: Book,
  equal: (a: unknown, b: unknown) => boolean,
): Book {
  const before = base ?? freshBook();
  function reconcile<T>(left: T[], right: T[], old: T[], key: (v: T) => string): T[] {
    const map = (items: T[]) => new Map(items.map((x) => [key(x), x]));
    const a = map(left),
      b = map(right),
      origin = map(old);
    const result: T[] = [];
    for (const id of new Set([...b.keys(), ...a.keys()])) {
      const l = a.get(id),
        r = b.get(id),
        o = origin.get(id);
      if (l !== undefined && r !== undefined) result.push(o !== undefined && equal(l, o) ? r : l);
      else {
        const survivor = l ?? r;
        if (survivor !== undefined && (o === undefined || !equal(survivor, o))) result.push(survivor);
      }
    }
    return result;
  }
  return {
    plans: reconcile(local.plans, remote.plans, before.plans, (p) => p.period + '|' + p.category),
    details: reconcile(local.details, remote.details, before.details, (d) => d.id),
    accounts: reconcile(local.accounts, remote.accounts, before.accounts, (a) => a.id),
    transfers: reconcile(local.transfers, remote.transfers, before.transfers, (t) => t.id),
    rules: reconcile(local.rules, remote.rules, before.rules, (r) => r.kind + ':' + r.merchant),
    favorites: reconcile(local.favorites, remote.favorites, before.favorites, (id) => id),
    subs: reconcile(local.subs, remote.subs, before.subs, (s) => s.category + '|' + s.name.toLowerCase()),
  };
}
