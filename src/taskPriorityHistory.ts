import type { GameState, Quest } from './game.ts';
import { updateTaskSettings } from './taskSettings.ts';

const LIMIT = 50;
const PER_TASK = 10;
const MAX_AGE = 30 * 86400 * 1000;
const labels = { low: 'Низкий', normal: 'Средний', high: 'Высокий' };
export type HistoryPriority = keyof typeof labels;
export type PriorityEdit = { id: string; taskId: string; before: HistoryPriority; after: HistoryPriority; at: number };
export const historyPriorityLabels = labels;
export const isHistoryPriority = (v: unknown): v is HistoryPriority => typeof v === 'string' && Object.hasOwn(labels, v);
const validId = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 160;
export function isPriorityHistory(v: unknown): v is PriorityEdit[] {
  return Array.isArray(v) && v.length <= LIMIT && v.every(row => row && Object.keys(row).length === 5 &&
    validId(row.id) && validId(row.taskId) && isHistoryPriority(row.before) && isHistoryPriority(row.after) &&
    row.before !== row.after && Number.isSafeInteger(row.at) && row.at > 0);
}
export function eligibleHistoryTask(q: Quest | undefined, owner: string): q is Quest & { priority: HistoryPriority } {
  return !!q && q.sourceType === 'USER_CREATED' && q.ownerId === owner && !q.done && !q.wontDo &&
    isHistoryPriority(q.priority) && !q.planning?.urgent && q.tickTickSync === false &&
    !q.tickTickTaskId && !q.tickTickListId && !q.tickTickSharedAt && !q.tickTickHistoryImported &&
    !q.tickTickReopenAt && !q.tickTickRepeatFlag;
}
export function visiblePriorityHistory(rows: PriorityEdit[], taskId: string, now: number): PriorityEdit[] {
  return rows.filter(r => r.taskId === taskId && r.at <= now && now - r.at <= MAX_AGE).slice(0, PER_TASK);
}
export function appendPriorityEdit(rows: PriorityEdit[], entry: PriorityEdit): PriorityEdit[] {
  if (!isPriorityHistory([entry]) || rows.some(row => row.id === entry.id)) return rows;
  let sameTask = 0;
  return [entry, ...rows].filter(row => row.at <= entry.at && entry.at - row.at <= MAX_AGE &&
    (row.taskId !== entry.taskId || ++sameTask <= PER_TASK)).slice(0, LIMIT);
}
function recordedPriorityEvent(state: GameState, row: PriorityEdit) {
  return state.events.some(e => e.id === row.id && e.sourceId === row.taskId && e.title === 'Изменено: приоритет');
}
export function priorityEditCommitted(state: GameState, owner: string, row: PriorityEdit) {
  const task = state.quests.find(q => q.id === row.taskId);
  return eligibleHistoryTask(task, owner) && task.priority === row.after && recordedPriorityEvent(state, row);
}
export function applyPriorityEdit(state: GameState, owner: string, row: PriorityEdit): GameState {
  const task = state.quests.find(q => q.id === row.taskId);
  if (!isPriorityHistory([row]) || !eligibleHistoryTask(task, owner) || task.priority !== row.before) return state;
  try { return updateTaskSettings(state, task.id, { priority: row.after, actionId: row.id }); }
  catch { return state; }
}
export function canUndoPriorityEdit(state: GameState, owner: string, row: PriorityEdit): boolean {
  if (owner !== 'local' || !priorityEditCommitted(state, owner, row)) return false;
  // Даже если значение снова стало таким же, более свежая правка приоритета блокирует отмену старой.
  const prefix = 'Изменено: ';
  for (let i = state.events.length - 1; i >= 0; i--) {
    const event = state.events[i];
    if (event.sourceId === row.taskId && event.kind === 'planning' &&
      event.title.startsWith(prefix) && event.title.slice(prefix.length).split(', ').includes('приоритет')) return event.id === row.id;
  }
  return false;
}
export function undoPriorityEdit(state: GameState, owner: string, row: PriorityEdit, newId: string, at: number): GameState {
  return canUndoPriorityEdit(state, owner, row)
    ? applyPriorityEdit(state, owner, { id: newId, taskId: row.taskId, before: row.after, after: row.before, at })
    : state;
}
