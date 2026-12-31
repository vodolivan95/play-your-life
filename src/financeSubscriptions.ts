import type { GameState, Quest } from './game.ts';
import { dateKey, questRepeatAncestors } from './game.ts';
import { cents, parseMoney } from './financeBook.ts';
import type { Book, Detail } from './financeBook.ts';
import { payments, transactions } from './finance.ts';
import type { PaymentEntry, FinanceTransaction } from './finance.ts';
import { zenDate } from './zenMoneyProtocol.ts';

const rubles =
  /(?:^|[^\d.,])(\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)([.,]\d{1,2})?\s*(?:₽|руб(?:ля|лей|ль)?\.?|RUB)(?!\p{L})/giu;
function clean(name: string) {
  return name
    .toLocaleLowerCase('ru')
    .replace(rubles, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^задача\s+/u, '')
    .replace(/^(?:оплатить|оплата|продлить|продление)\s+/u, '')
    .replace(/^(?:подписку|подписки|подписка)\s+(?:на\s+)?/u, '');
}
export const subscriptionProjects = (s: GameState) =>
  s.goals.filter((goal) => {
    if (goal.sphere !== 'finance') return false;
    const title = goal.name.toLocaleLowerCase('ru').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return /^(?:проект )?(?:мои )?подписки$/u.test(title);
  });
export const subscriptionId = (id: string) => 'subscription:' + id;
function localDate(value?: string) {
  if (!value) return '';
  if (zenDate(value)) return value;
  const when = new Date(value);
  return Number.isNaN(when.getTime()) ? '' : dateKey(when);
}
function cost(q: Quest) {
  const matches = Array.from([q.name, q.notes].join('\n').matchAll(rubles));
  if (matches.length === 1) return parseMoney(matches[0][1] + (matches[0][2] || '')) || 0;
  return !matches.length && /^(₽|руб\.?|rub)$/i.test(q.unit?.trim() || '') ? parseMoney(String(q.targetValue)) || 0 : 0;
}
export function subscriptionDetail(q: Quest): Detail {
  return {
    id: subscriptionId(q.id),
    category: 'subscriptions',
    task: q.id,
    sphere: 'finance',
    goal: q.goalId || '',
    stage: q.stageId || '',
    parts: [],
    account: '',
    comment: '',
    skipDay: false,
  };
}
export type Subscription = {
  task: Quest;
  day: string;
  price: number;
  suggestion: number;
  match?: FinanceTransaction;
  paid: boolean;
};
export function subscriptionView(original: GameState, book: Book, owner: string, today: string) {
  const projects = subscriptionProjects(original);
  const goals = new Set(projects.map((g) => g.id));
  const tasks = original.quests.filter(
    (q) =>
      q.goalId &&
      goals.has(q.goalId) &&
      !q.wontDo &&
      (q.done || !q.planning?.archivedAt) &&
      (!q.ownerId || q.ownerId === owner),
  );
  const list: Subscription[] = [];
  const links = new Map<string, Detail>();
  if (!tasks.length) return { projects, state: original, list, links };
  const rows = transactions(original),
    scheduled = payments(original);
  const byId = new Map(book.details.map((d) => [d.id, d]));
  const assigned = new Map<string, FinanceTransaction>();
  const byName = new Map<string, FinanceTransaction[]>();
  for (const row of rows) {
    if (row.type !== 'expense') continue;
    const task = byId.get(row.id)?.task;
    if (task) {
      assigned.set(task, row);
      continue;
    }
    const key = clean(row.note || '');
    if (key) {
      const bucket = byName.get(key) ?? [];
      bucket.push(row);
      byName.set(key, bucket);
    }
  }
  const used = new Set<string>(),
    reserved = new Set<string>(),
    extra: FinanceTransaction[] = [],
    due: PaymentEntry[] = [];
  for (const task of tasks) {
    const detail = subscriptionDetail(task);
    const planned = localDate(task.dueAt) || localDate(task.startsAt);
    const day = task.done ? localDate(task.completedAt) || planned : planned;
    const name = clean(task.name);
    const payment = scheduled.find(
      (p) => p.group === 'subs' && name && clean(p.name) === name && p.nextDate === planned && !reserved.has(p.id),
    );
    if (payment) reserved.add(payment.id);
    const template = questRepeatAncestors(original.quests, task).map(parent => byId.get(subscriptionId(parent.id))).find(detail => detail?.price !== undefined);
    const price = byId.get(detail.id)?.price ?? template?.price ?? cost(task);
    const match =
      assigned.get(task.id) ??
      byName
        .get(name)
        ?.find((t) => !used.has(t.id) && cents(t.amount) === price && (t.date === day || t.date === planned));
    if (match) {
      used.add(match.id);
      links.set(match.id, { ...detail, id: match.id });
    } else if (price > 0 && day && task.done && day <= today) {
      extra.push({
        id: detail.id,
        source: 'manual',
        note: task.name,
        categoryId: 'subscriptions',
        amount: price / 100,
        type: 'expense',
        date: day,
        createdAt: task.completedAt || day + 'T12:00:00Z',
      });
      links.set(detail.id, detail);
    } else if (day && (!task.done || day > today)) {
      due.push({
        id: detail.id,
        group: 'subs',
        name: task.name,
        icon: '📱',
        amount: price ? price / 100 : (payment?.amount ?? null),
        autopay: false,
        interval: 'once',
        nextDate: day,
        createdAt: day + 'T12:00:00Z',
      });
    }
    list.push({
      task,
      day: match?.date || day,
      price: match ? cents(match.amount) : price,
      suggestion: cents(payment?.amount ?? 0),
      match,
      paid: !!match || !!(task.done && day && day <= today && price),
    });
  }
  list.sort(
    (a, b) => Number(a.paid) - Number(b.paid) || (a.paid ? b.day.localeCompare(a.day) : a.day.localeCompare(b.day)),
  );
  const financeTransactions = [
    ...rows.map((t) => (links.has(t.id) && !byId.get(t.id)?.category ? { ...t, categoryId: 'subscriptions' } : t)),
    ...extra,
  ];
  return {
    projects,
    list,
    links,
    state: {
      ...original,
      financeTransactions,
      financePayments: [...scheduled.filter((p) => !reserved.has(p.id)), ...due],
    },
  };
}
