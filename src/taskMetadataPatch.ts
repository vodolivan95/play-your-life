import type { GameState, Quest } from './game.ts';
import { canonical } from './stateFingerprint.ts';
import { validateState } from './stateValidation.ts';

const fields = ['name', 'notes', 'priority', 'estimateMinutes', 'pinned'] as const;
type Field = typeof fields[number];
type Value = string | number | boolean | null;
export type MetadataChange = { id: string; field: Field; from: Value; to: Value };
export type MetadataPatch = { revision: number; changes: MetadataChange[] };

function value(q: Quest, field: Field): Value {
  return q[field] ?? null;
}
function valid(field: Field, input: unknown): input is Value {
  switch (field) {
    case 'name': return typeof input === 'string' && input.trim().length > 0 && input.length <= 100;
    case 'notes': return input === null || typeof input === 'string' && input.length <= 2000;
    case 'priority': return input === null || input === 'low' || input === 'normal' || input === 'high';
    case 'estimateMinutes': return input === null || typeof input === 'number' && Number.isFinite(input) && input >= 1 && input <= 43200;
    case 'pinned': return input === null || typeof input === 'boolean';
    default: return false;
  }
}
function personal(q: Quest, uid: string) {
  return !!uid && q.ownerId === uid && q.sphere !== 'together' &&
    !q.tickTickTaskId && !q.tickTickListId && !q.tickTickSharedAt && !q.tickTickHistoryImported &&
    !q.tickTickSync && !q.tickTickRepeatFlag && !q.tickTickReopenAt;
}

/** Pure projector. Rejects any unknown, stale, linked, foreign or empty operation. */
export function applyTaskMetadataPatch(raw: unknown, uid: string, patch: MetadataPatch): GameState | null {
  try {
    validateState(raw);
    if (raw.profile?.mode !== 'personal' || !Number.isSafeInteger(patch.revision) ||
      patch.revision < 1 || patch.revision >= Number.MAX_SAFE_INTEGER ||
      !Array.isArray(patch.changes) || patch.changes.length < 1 || patch.changes.length > 50) return null;
    const updated = structuredClone(raw) as GameState;
    const byId = new Map(updated.quests.map(q => [q.id, q]));
    if (byId.size !== updated.quests.length) return null;
    const touched = new Set<string>();
    for (const change of patch.changes) {
      const field = change.field;
      if (!fields.includes(field) || !valid(field, change.from) ||
        !valid(field, change.to) || change.to === change.from) return null;
      const q = byId.get(change.id);
      if (!q || !personal(q, uid) || value(q, field) !== change.from) return null;
      const key = JSON.stringify([change.id, field]);
      if (touched.has(key)) return null;
      touched.add(key);
      if (change.to === null) Reflect.deleteProperty(q, field);
      else Object.assign(q, { [field]: change.to });
    }
    validateState(updated);
    return updated;
  } catch { return null; }
}

export function exactMetadataPatch(
  uid: string, before: GameState, after: GameState, revision: number,
): MetadataPatch | null {
  const changes: MetadataChange[] = [];
  if (before.quests.length !== after.quests.length) return null;
  for (const [index, q] of before.quests.entries()) {
    const next = after.quests[index];
    if (q.id !== next.id) return null;
    for (const field of fields) {
      const from = value(q, field), to = value(next, field);
      if (from !== to) changes.push({id:q.id,field,from,to});
    }
  }
  const patch = {revision,changes};
  const candidate = applyTaskMetadataPatch(before,uid,patch);
  return candidate && canonical(candidate) === canonical(after) ? patch : null;
}
