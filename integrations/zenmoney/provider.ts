import { zenDate, zenId } from '../../src/zenMoneyProtocol.ts';
import type { ZenOperation, ZenSnapshot } from '../../src/zenMoneyProtocol.ts';

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value);
const field = (value: unknown, length: number) => typeof value === 'string' ? value.trim().slice(0, length) : '';
const rows = (value: unknown): Row[] => {
  if (!Array.isArray(value) || !value.every(isRow)) throw new Error('Invalid diff');
  return value;
};

export function zenSnapshot(data: unknown, from: string, now = new Date()): ZenSnapshot {
  if (!isRow(data) || typeof data.serverTimestamp !== 'number' || !Number.isFinite(data.serverTimestamp) || data.serverTimestamp <= 0)
    throw new Error('Invalid diff');
  const instruments = rows(data.instrument);
  const rubles = new Set(instruments.filter(row => row.shortTitle === 'RUB').map(row => row.id));
  if (!rubles.size || !rows(data.user).length) throw new Error('Incomplete diff');
  const tags = new Map(rows(data.tag ?? []).map(row => [row.id, row.title]));
  const merchants = new Map(rows(data.merchant ?? []).map(row => [row.id, row.title]));
  const deleted = new Set(rows(data.deletion ?? []).filter(row => row.object === 'transaction').map(row => row.id));
  const operations: ZenOperation[] = [];
  const seen = new Set<string>();
  const excludedBy = { transfers: 0, currencies: 0, pending: 0, amounts: 0 };
  for (const row of rows(data.transaction ?? [])) {
    if (row.deleted === true || deleted.has(row.id)) continue;
    if (!zenDate(row.date)) throw new Error('Invalid operation date');
    if (row.date < from) continue;
    if (row.hold === true) { excludedBy.pending++; continue; }
    if (typeof row.income !== 'number' || typeof row.outcome !== 'number' ||
      !Number.isFinite(row.income) || !Number.isFinite(row.outcome) || row.income < 0 || row.outcome < 0)
      throw new Error('Invalid operation amounts');
    if (row.income > 0 && row.outcome > 0) { excludedBy.transfers++; continue; }
    const income = row.income > 0;
    const amount = income ? row.income : row.outcome;
    if (amount < 0.01 || amount > 100_000_000) { excludedBy.amounts++; continue; }
    if (!rubles.has(income ? row.incomeInstrument : row.outcomeInstrument)) { excludedBy.currencies++; continue; }
    if (typeof row.id !== 'string' || !zenId.test(row.id) || seen.has(row.id)) throw new Error('Invalid operation id');
    seen.add(row.id);
    const tag = Array.isArray(row.tag) ? row.tag.find(id => typeof id === 'string' && zenId.test(id) && typeof tags.get(id) === 'string') : undefined;
    const category = field(tags.get(tag), 40);
    const payee = field(merchants.get(row.merchant), 160) || field(row.payee, 160);
    const note = [payee, field(row.comment, 300)].filter(Boolean).join(' · ').slice(0, 300);
    const created = typeof row.created === 'number' ? new Date(row.created * 1000) : new Date(Number.NaN);
    operations.push({
      id: row.id,
      date: row.date,
      type: income ? 'income' : 'expense',
      amount,
      createdAt: Number.isFinite(created.getTime()) ? created.toISOString() : row.date + 'T00:00:00.000Z',
      ...(category ? { category, categoryId: tag } : {}),
      ...(note ? { note } : {}),
    });
  }
  const excluded = Object.values(excludedBy).reduce((sum, count) => sum + count, 0);
  return { from, operations, excluded, excludedBy, syncedAt: now.toISOString() };
}
