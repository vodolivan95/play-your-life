import { isAccountSmartLists } from './accountSmartLists.ts';
import type { GameState } from './game.ts';
import { canonical } from './stateFingerprint.ts';

const collections = { quests: 'Задача', goals: 'Проект', habits: 'Привычка', financeTransactions: 'Финансовая запись', financePayments: 'Платёж', accountSmartListsV1: 'Умный список' } as const;
type Collection = keyof typeof collections;
type Entry = { id: string; name?: string; title?: string; note?: string };
const equal = (a: unknown, b: unknown) => a === b || canonical(a) === canonical(b);

export type PendingAccountRecord = { collection: Collection; id: string; label: string; action: 'добавление' | 'изменение' | 'удаление' };

export function pendingAccountRecords(local: GameState, base: GameState): PendingAccountRecord[] {
  return (Object.keys(collections) as Collection[]).flatMap(collection => {
    if (collection === 'accountSmartListsV1' &&
      (!isAccountSmartLists(local[collection] ?? []) || !isAccountSmartLists(base[collection] ?? []))) return [];
    const current = new Map((local[collection] ?? []).map(item => [item.id, item as Entry]));
    const previous = new Map((base[collection] ?? []).map(item => [item.id, item as Entry]));
    return [...new Set([...current.keys(), ...previous.keys()])].flatMap(id => {
      const a = current.get(id);
      const b = previous.get(id);
      if (equal(a, b)) return [];
      const item = a ?? b;
      return [{ collection, id, label: `${collections[collection]} · ${item?.name ?? item?.title ?? item?.note ?? id}`, action: a ? b ? 'изменение' as const : 'добавление' as const : 'удаление' as const }];
    });
  });
}

export function withPendingRecord(base: GameState, local: GameState, record: Pick<PendingAccountRecord, 'collection' | 'id'>): GameState {
  if (record.collection === 'accountSmartListsV1' &&
    (!isAccountSmartLists(local[record.collection] ?? []) || !isAccountSmartLists(base[record.collection] ?? []))) return base;
  const current = (local[record.collection] ?? []).find(item => item.id === record.id);
  const previous = base[record.collection] ?? [];
  const rest = previous.filter(item => item.id !== record.id);
  const index = previous.findIndex(item => item.id === record.id);
  if (current) rest.splice(index < 0 ? rest.length : index, 0, current);
  return { ...base, [record.collection]: rest };
}

type ItemKey = { id: string; field: 'id' | 'transactionId' };
type Segment = string | ItemKey;
export type AccountField = { id: string; path: Segment[]; local: unknown; cloud: unknown };
const unsafe = new Set(['__proto__', 'constructor', 'prototype']);
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function differingAccountFields(local: GameState, cloud: GameState): AccountField[] {
  const result: AccountField[] = [];
  function visit(a: unknown, b: unknown, path: Segment[]) {
    if (equal(a, b)) return;
    if (object(a) && object(b) && path.length < 7) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (!unsafe.has(key)) visit(a[key], b[key], [...path, key]);
      }
      return;
    }
    if (Array.isArray(a) && Array.isArray(b) && path.length < 7 && (a.length || b.length)) {
      const field = (['id', 'transactionId'] as const).find(key => [...a, ...b].every(item => object(item) && typeof item[key] === 'string'));
      if (field) {
        const left = new Map(a.map(item => [String(item[field]), item]));
        const right = new Map(b.map(item => [String(item[field]), item]));
        for (const id of new Set([...left.keys(), ...right.keys()])) visit(left.get(id), right.get(id), [...path, { id, field }]);
        return;
      }
    }
    result.push({ id: JSON.stringify(path), path, local: a, cloud: b });
  }
  visit(local, cloud, []);
  return result;
}

export function resolveAccountFields(local: GameState, cloud: GameState, fromCloud: ReadonlySet<string>): GameState {
  const candidate = structuredClone(local);
  function replace(node: unknown, path: Segment[], value: unknown): unknown {
    const [head, ...rest] = path;
    if (head === undefined) return structuredClone(value);
    if (typeof head === 'string' && !unsafe.has(head) && object(node)) {
      if (!rest.length && value === undefined) delete node[head];
      else node[head] = replace(node[head], rest, value);
    } else if (typeof head !== 'string' && Array.isArray(node)) {
      const index = node.findIndex(item => object(item) && item[head.field] === head.id);
      if (index < 0 && value !== undefined && !rest.length) node.push(structuredClone(value));
      else if (index >= 0 && value === undefined && !rest.length) node.splice(index, 1);
      else if (index >= 0) node[index] = replace(node[index], rest, value);
    }
    return node;
  }
  for (const field of differingAccountFields(local, cloud)) if (fromCloud.has(field.id)) replace(candidate, field.path, field.cloud);
  return candidate;
}
