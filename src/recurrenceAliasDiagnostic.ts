import type { Quest } from './game.ts';
import { hash53 } from './stateFingerprint.ts';

export type RecurrenceAliasCandidate = { parentId: string; occurrenceIds: readonly string[] };

/**
 * Exact lineage and generated-ID shape are required. This is never proof that
 * conflicting edited/completed records may be collapsed. No mutation or dedup.
 */
export function findRecurrenceAliasCandidates(quests: readonly Quest[]): RecurrenceAliasCandidate[] {
  const byId = new Map<string, Quest>();
  const duplicateIds = new Set<string>();
  for (const task of quests) {
    if (byId.has(task.id)) duplicateIds.add(task.id);
    byId.set(task.id, task);
  }
  const groups = new Map<string, string[]>();
  for (const task of quests) {
    if (!task.repeatParentId || task.tickTickTaskId || task.tickTickRepeatFlag || task.tickTickHistoryImported)
      continue;
    const parent = byId.get(task.repeatParentId);
    if (!parent?.repeat || parent.id === task.id || task.ownerId !== parent.ownerId ||
      parent.tickTickTaskId || parent.tickTickRepeatFlag || parent.tickTickHistoryImported ||
      duplicateIds.has(task.id) || duplicateIds.has(parent.id)) continue;
    const prefix = `pyl-repeat-${hash53(parent.id).toString(36)}-`;
    if (!task.id.startsWith(prefix) || !/^(?:\d{4}-\d{2}-\d{2}|next(?:-[1-9]\d*)?)$/.test(task.id.slice(prefix.length)))
      continue;
    const group = groups.get(parent.id) ?? [];
    group.push(task.id);
    groups.set(parent.id, group);
  }
  return [...groups.entries()]
    .filter(([, ids]) => ids.length > 1)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([parentId, ids]) => ({ parentId, occurrenceIds: ids.sort() }));
}
