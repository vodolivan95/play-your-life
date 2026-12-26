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
export const smartListNameKey = (name: string) => name.trim().toLocaleLowerCase('ru-RU');
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function isAccountSmartLists(value: unknown): value is AccountSmartList[] {
  // The creation cap is local admission control, not a wire invariant: offline writers can exceed it.
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  for (const row of value) {
    if (!object(row) ||
        typeof row.id !== 'string' || !/^[0-9a-z_-]{1,80}$/i.test(row.id) ||
        typeof row.name !== 'string' || !row.name.trim() || row.name.length > 32 || !object(row.filters)) return false;
    if (ids.has(row.id)) return false;
    ids.add(row.id);
    const filters = row.filters;
    if (!keys.every(key => typeof filters[key] === typeof accountSmartFilterDefaults[key] &&
        (typeof filters[key] !== 'string' || filters[key].length <= 256)) ||
      (filters.query !== undefined && (typeof filters.query !== 'string' || filters.query.length > 100))) return false;
  }
  return true;
}

/** Наполняем только разрешённые поля; текущий текст поиска передаём по явному выбору. */
export function accountSmartFilters(value: AccountSmartFilters, includeQuery: boolean): AccountSmartFilters {
  return {
    ...Object.fromEntries(keys.map(key => [key, value[key]])) as typeof accountSmartFilterDefaults,
    ...(includeQuery && value.query?.trim() ? { query: value.query } : {}),
  };
}

export function saveAccountSmartList(state: GameState, preset: AccountSmartList, editing: boolean): GameState {
  const prior = state.accountSmartListsV1 ?? [];
  if (!isAccountSmartLists(prior)) return state;
  if (editing !== prior.some(item => item.id === preset.id)) return state;
  const before = prior.find(item => item.id === preset.id);
  if (!before && prior.length >= SMART_PRESET_LIMIT) return state;
  const name = smartListNameKey(preset.name);
  if ((!before || smartListNameKey(before.name) !== name) &&
      prior.some(item => item.id !== preset.id && smartListNameKey(item.name) === name)) return state;
  // Stale clients may edit known criteria without overwriting fields added by future clients.
  const filters = { ...before?.filters, ...accountSmartFilters(preset.filters, true) };
  if (!preset.filters.query?.trim()) delete filters.query;
  const row = { ...before, ...preset, filters };
  const next = before ? prior.map(item => item.id === preset.id ? row : item) : [...prior, row];
  return isAccountSmartLists(next) ? { ...state, accountSmartListsV1: next } : state;
}

export function removeAccountSmartList(state: GameState, id: string): GameState {
  const prior = state.accountSmartListsV1;
  return isAccountSmartLists(prior) && prior.some(item => item.id === id) ? { ...state, accountSmartListsV1: prior.filter(item => item.id !== id) } : state;
}
