import type { GameState } from './game.ts';
import { financeCategories, MAX_FINANCE_AMOUNT, MAX_FINANCE_CATEGORIES, MAX_FINANCE_NOTE, MAX_FINANCE_TRANSACTIONS, transactions } from './finance.ts';
import type { FinanceCategory, FinanceTransaction } from './finance.ts';
import { zenDate, zenId } from './zenMoneyProtocol.ts';
import type { ZenOperation, ZenSnapshot } from './zenMoneyProtocol.ts';

const cleanName = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');

export function possibleZenDuplicates(state: GameState, operations: ZenOperation[]) {
  const key = (row: Pick<FinanceTransaction, 'type' | 'date' | 'amount'>) =>
    `${row.type}:${row.date}:${Math.round(row.amount * 100)}`;
  const existing = new Set<string>();
  const manual = new Map<string, FinanceTransaction[]>();
  for (const row of transactions(state)) {
    if (row.source === 'zenmoney') { existing.add(row.id); continue; }
    const bucket = key(row);
    const matches = manual.get(bucket);
    if (matches) matches.push(row);
    else manual.set(bucket, [row]);
  }
  return operations.flatMap(incoming => {
    if (existing.has('zenmoney_' + incoming.id)) return [];
    const description = cleanName(incoming.note ?? '');
    const match = manual.get(key(incoming))?.find(row => {
      const saved = cleanName(row.note ?? '');
      return !saved || !description || saved === description ||
        (saved.length >= 4 && description.includes(saved)) || (description.length >= 4 && saved.includes(description));
    });
    return match ? [{ incoming, manual: match }] : [];
  });
}

const sameOperation = (old: FinanceTransaction | undefined, row: FinanceTransaction) =>
  old?.amount === row.amount && old.date === row.date && old.type === row.type &&
  old.categoryId === row.categoryId && old.note === row.note && old.createdAt === row.createdAt;

export function zenChanges(before: GameState, after: GameState) {
  const imported = (state: GameState) => new Map(transactions(state).filter(row => row.source === 'zenmoney').map(row => [row.id, row]));
  const previous = imported(before);
  const updated = imported(after);
  return {
    added: [...updated.values()].filter(row => !previous.has(row.id)),
    changed: [...updated.values()].filter(row => previous.has(row.id) && !sameOperation(previous.get(row.id), row)),
    missing: [...previous.values()].filter(row => !updated.has(row.id)),
  };
}

export function mergeZenMoney(state: GameState, snapshot: ZenSnapshot): GameState {
  if (!snapshot || !zenDate(snapshot.from) || !Array.isArray(snapshot.operations) || !Number.isFinite(Date.parse(snapshot.syncedAt)))
    throw new Error('Сервер вернул неполные данные Дзен-мани.');
  const current = transactions(state);
  const incomingIds = new Set(snapshot.operations.map(row => 'zenmoney_' + row?.id));
  const retained = current.filter(row => row.source !== 'zenmoney' || row.date < snapshot.from && !incomingIds.has(row.id));
  if (retained.length + snapshot.operations.length > MAX_FINANCE_TRANSACTIONS)
    throw new Error('В Финансах достигнут предел записей. Выбери более позднюю дату начала синхронизации.');
  const categoryKey = (type: FinanceCategory['type'], name: string) => type + ':' + cleanName(name);
  const available = financeCategories(state);
  const categoriesByName = new Map(available.map(category => [categoryKey(category.type, category.name), category.id]));
  const usedCategoryIds = new Set(available.map(category => category.id));
  const addedCategories: FinanceCategory[] = [];
  const usedIds = new Set(retained.map(row => row.id));
  const previous = new Map(current.filter(row => row.source === 'zenmoney' && (row.date >= snapshot.from || incomingIds.has(row.id))).map(row => [row.id, row]));
  const imported = snapshot.operations.map((row): FinanceTransaction => {
    if (!row || typeof row.id !== 'string' || !zenId.test(row.id) || !zenDate(row.date) || row.date < snapshot.from ||
      !Number.isFinite(row.amount) || row.amount < 0.01 || row.amount > MAX_FINANCE_AMOUNT ||
      (row.type !== 'income' && row.type !== 'expense') || !Number.isFinite(Date.parse(row.createdAt)))
      throw new Error('В ответе Дзен-мани есть некорректная операция. Данные не изменены.');
    const id = 'zenmoney_' + row.id;
    if (usedIds.has(id)) throw new Error('Дзен-мани вернул повторяющиеся операции. Данные не изменены.');
    usedIds.add(id);

    const name = typeof row.category === 'string' ? row.category.trim().slice(0, 40) : '';
    const key = categoryKey(row.type, name);
    let categoryId = categoriesByName.get(key);
    const proposedId = typeof row.categoryId === 'string' && zenId.test(row.categoryId) ? `zm-${row.type}-${row.categoryId}` : '';
    if (!categoryId && name && proposedId && !usedCategoryIds.has(proposedId) && usedCategoryIds.size < MAX_FINANCE_CATEGORIES) {
      categoryId = proposedId;
      usedCategoryIds.add(categoryId);
      categoriesByName.set(key, categoryId);
      addedCategories.push({ id: categoryId, name, icon: '🏷️', type: row.type, custom: true });
    }
    const note = typeof row.note === 'string' ? row.note.trim().slice(0, MAX_FINANCE_NOTE) : '';
    return {
      id,
      type: row.type,
      amount: Math.round(row.amount * 100) / 100,
      categoryId: categoryId ?? (row.type === 'expense' ? 'other-expense' : 'other-income'),
      date: row.date,
      ...(note ? { note } : {}),
      createdAt: new Date(row.createdAt).toISOString(),
      source: 'zenmoney',
    };
  });

  if (!addedCategories.length && imported.length === previous.size && imported.every(row => sameOperation(previous.get(row.id), row))) return state;

  return {
    ...state,
    financeTransactions: [...retained, ...imported],
    ...(addedCategories.length ? { financeCategories: [...(state.financeCategories ?? []), ...addedCategories] } : {}),
  };
}
