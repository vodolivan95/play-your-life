import type { SaveRow } from './accountPersistence.ts';
import { canonical } from './stateFingerprint.ts';
import { validateState } from './stateValidation.ts';
import { reviewIndependentTaskEdits, type TaskEditGroup } from './taskMerge.ts';

export type ConflictPreviewInput = {
  base: SaveRow;
  local: SaveRow['state'];
  cloud: SaveRow;
};
type HeldCard = { id: string; fields: TaskEditGroup[] };
export type TaskConflictPlan = {
  kind: 'preview';
  candidate: SaveRow;
  safeIds: string[];
  held: HeldCard[];
} | { kind: 'stop'; reason: 'older-cloud' | 'cross-record' | 'unknown-card' | 'dependent-card' | 'invalid' };

const equal = (a: unknown, b: unknown) => a === b || canonical(a) === canonical(b);

/** A candidate is a read-only preview. Nothing in this module can send a write. */
export function planAccountTaskConflict({ base, local, cloud }: ConflictPreviewInput): TaskConflictPlan {
  if (!Number.isSafeInteger(cloud.revision) || cloud.revision <= base.revision) return { kind: 'stop', reason: 'older-cloud' };
  const { quests: old, ...oldAccount } = base.state;
  const { quests: edited, ...editedAccount } = local;
  if (!equal(oldAccount, editedAccount) || !equal(old.map(q => q.id), edited.map(q => q.id)))
    return { kind: 'stop', reason: 'cross-record' };
  const cloudTasks = cloud.state.quests;
  const remoteById = new Map(cloudTasks.map(q => [q.id, q]));
  if (remoteById.size !== cloudTasks.length || new Set(edited.map(q => q.id)).size !== edited.length)
    return { kind: 'stop', reason: 'unknown-card' };
  const replacements = new Map<string, typeof edited[number]>();
  const held: HeldCard[] = [];

  for (const [index, edit] of edited.entries()) {
    const ancestor = old[index];
    if (equal(ancestor, edit)) continue;
    const remote = remoteById.get(edit.id);
    // Don't infer identity for a card already deleted in the cloud. Never
    // send even metadata for TickTick-linked or shared cards through this path.
    if (!remote) return { kind: 'stop', reason: 'unknown-card' };
    if ([ancestor, edit, remote].some(q => q.tickTickTaskId || q.tickTickSharedAt || q.sphere === 'together'))
      return { kind: 'stop', reason: 'dependent-card' };
    const { decisions, candidate } = reviewIndependentTaskEdits(ancestor, edit, remote);
    const fields = decisions.filter(d => d.source !== 'cloud');
    const allowed = new Set(fields.flatMap<keyof typeof edit>(d => d.independent ? d.fields : []));
    if (decisions.some(d => !d.independent) ||
      [...new Set([...Object.keys(ancestor), ...Object.keys(edit)])].some(key =>
        !allowed.has(key as keyof typeof edit) && !equal(Reflect.get(ancestor, key), Reflect.get(edit, key))))
      return { kind: 'stop', reason: 'dependent-card' };
    const conflicting = fields.filter(d => d.source === 'conflict').map(d => d.group);
    if (conflicting.length) held.push({ id: edit.id, fields: conflicting });
    else if (!equal(candidate, remote)) replacements.set(edit.id, candidate);
  }

  for (const q of replacements.values()) {
    if (!q.name.trim() || q.name.length > 100 || (q.notes?.length ?? 0) > 2000 ||
      (q.estimateMinutes !== undefined && (!Number.isFinite(q.estimateMinutes) || q.estimateMinutes < 1 || q.estimateMinutes > 43200)))
      return { kind: 'stop', reason: 'invalid' };
  }
  const candidate = { ...cloud.state, quests: cloudTasks.map(q => replacements.get(q.id) ?? q) };
  try { validateState(candidate); } catch { return { kind: 'stop', reason: 'invalid' }; }
  return { kind: 'preview', candidate: { state: structuredClone(candidate), revision: cloud.revision }, safeIds: Array.from(replacements.keys()), held };
}
