import type { GameState } from './game.ts';

export const SMART_PRESET_LIMIT = 20;
export const extraSmartFilters = {
  pinned: false, workflow: '', blocked: '', time: '', deadlineRange: '', stage: '', review: false, from: '', to: '',
};
export const accountSmartFilterDefaults = {
  source: 'all', completed: false, period: '', sphere: '', project: '', label: '', priority: '',
  length: '', reminder: '', repeating: false, checklist: false, deadline: false, ...extraSmartFilters,
};
export type AccountSmartFilters = typeof accountSmartFilterDefaults & { query?: string };
export type AccountSmartList = { id: string; name: string; filters: AccountSmartFilters };
const keys = Object.keys(accountSmartFilterDefaults) as (keyof typeof accountSmartFilterDefaults)[];
const normalizedName = (name: string) => name.trim().toLocaleLowerCase('ru-RU');
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function isAccountSmartLists(value: unknown): value is AccountSmartList[] {
  if (!Array.isArray(value) || value.length > SMART_PRESET_LIMIT) return false;
  const ids = new Set<string>(), names = new Set<string>();
  for (const row of value) {
    if (!object(row) || Object.keys(row).length !== 3 ||
        typeof row.id !== 'string' || !/^[0-9a-z_-]{1,80}$/i.test(row.id) ||
        typeof row.name !== 'string' || !row.name.trim() || row.name.length > 32 || !object(row.filters)) return false;
    const name = normalizedName(row.name);
    if (ids.has(row.id) || names.has(name)) return false;
    ids.add(row.id);
    names.add(name);
    const filters = row.filters;
    if (Object.keys(filters).length !== keys.length + Number(filters.query !== undefined) ||
      !keys.every(key => typeof filters[key] === typeof accountSmartFilterDefaults[key] &&
        (typeof filters[key] !== 'string' || filters[key].length <= 256)) ||
      (filters.query !== undefined && (typeof filters.query !== 'string' || filters.query.length > 100))) return false;
  }
  return true;
}

/** Наполняем только разрешённые поля; текущий текст поиска передаём по явному выбору. */
export function accountSmartFilters(value: typeof accountSmartFilterDefaults & { query: string }, includeQuery: boolean): AccountSmartFilters {
  return {
    ...Object.fromEntries(keys.map(key => [key, value[key]])) as typeof accountSmartFilterDefaults,
    ...(includeQuery && value.query.trim() ? { query: value.query } : {}),
  };
}

export function saveAccountSmartList(state: GameState, preset: AccountSmartList, editing: boolean): GameState {
  const prior = state.accountSmartListsV1 ?? [];
  if (editing !== prior.some(item => item.id === preset.id)) return state;
  const next = editing ? prior.map(item => item.id === preset.id ? preset : item) : [...prior, preset];
  return isAccountSmartLists(next) ? { ...state, accountSmartListsV1: next } : state;
}

export function removeAccountSmartList(state: GameState, id: string): GameState {
  const prior = state.accountSmartListsV1;
  return prior?.some(item => item.id === id) ? { ...state, accountSmartListsV1: prior.filter(item => item.id !== id) } : state;
}
