// Test-only shadow planner. No application import or Firestore client dependency.
import type { GameState, Quest } from '../src/game.ts';
import { canonical } from '../src/stateFingerprint.ts';
import { validateState } from '../src/stateValidation.ts';

type Snapshot = { revision: number; state: GameState };
const fields = ['name','notes','priority','estimateMinutes','pinned'] as const;
type Field = typeof fields[number];
type Change = [Field, string | number | boolean | null];
type Op = { id: string; edit: Change[] } | { id: string; put: Quest } | { id: string; removed: true };
type Delta = { from: number; to: number; ids: string[]; ops: Op[] };
export const SHADOW_LIMITS = { operations:50, bytes:64 * 1024, cards:2000 } as const;

const equal = (a: unknown,b: unknown) => a === b || canonical(a) === canonical(b);
const size = (delta: Delta) => new TextEncoder().encode(JSON.stringify(delta)).length;
const owned = (q: Quest | undefined, uid: string) => q?.ownerId === uid && q.sphere !== 'together' &&
  !q.tickTickTaskId && !q.tickTickSharedAt && !q.tickTickListId && !q.tickTickHistoryImported;
const validName = (q: Quest) => q.name.trim().length > 0 && q.name.length <= 100;
const map = (quests: Quest[]) => new Map(quests.map(q => [q.id,q]));

function index(state: GameState) {
  validateState(state);
  if (state.profile.mode !== 'personal' || state.quests.length > SHADOW_LIMITS.cards) return null;
  const byId = map(state.quests);
  return byId.size === state.quests.length && !byId.has('') ? byId : null;
}

function patch(q: Quest, changes: Change[]) {
  const next = {...q};
  for (const [field, value] of changes) {
    if (value === null) Reflect.deleteProperty(next,field);
    else Object.assign(next,{[field]:value});
  }
  return next;
}

/** One source of truth: only build hints from consecutive authoritative rows. */
export function taskShadowDelta(uid: string, before: Snapshot, after: Snapshot): Delta | null {
  try {
    if (!uid || !Number.isSafeInteger(before.revision) || before.revision < 1 ||
      !Number.isSafeInteger(after.revision) || after.revision !== before.revision + 1) return null;
    const a = index(before.state), b = index(after.state);
    if (!a || !b) return null;
    const {quests: _left, ...beforeRest} = before.state;
    const {quests: _right, ...afterRest} = after.state;
    void _left; void _right;
    if (!equal(beforeRest,afterRest)) return null;
    const ops: Op[] = [];
    for (const id of new Set([...a.keys(),...b.keys()])) {
      const was = a.get(id), now = b.get(id);
      if (equal(was,now)) continue;
      if ((was && !owned(was,uid)) || (now && (!owned(now,uid) || !validName(now)))) return null;
      if (!now) ops.push({id,removed:true});
      else if (!was) ops.push({id,put:now});
      else {
        const edit: Change[] = [];
        for (const key of fields) if (was[key] !== now[key]) edit.push([key,now[key] ?? null]);
        if (!equal(patch(was,edit),now)) return null;
        ops.push({id,edit});
      }
      if (ops.length > SHADOW_LIMITS.operations) return null;
    }
    const result = {from:before.revision,to:after.revision,ids:after.state.quests.map(q => q.id),ops};
    return size(result) <= SHADOW_LIMITS.bytes ? structuredClone(result) : null;
  } catch { return null; }
}

/** Internal fixture replay, never updates live state or interprets a stale revision. */
function replay(before: Snapshot, hint: Delta) {
  if (hint.from !== before.revision || hint.to !== before.revision + 1) return null;
  const current = map(before.state.quests);
  for (const op of hint.ops) {
    if ('put' in op) current.set(op.id,op.put);
    else if ('removed' in op) current.delete(op.id);
    else {
      const previous = current.get(op.id);
      if (!previous) return null;
      current.set(op.id,patch(previous,op.edit));
    }
  }
  const quests = hint.ids.flatMap(id => current.get(id) ?? []);
  return quests.length === current.size ? {...before.state,quests} : null;
}

export function verifyShadowDelta(uid: string,before: Snapshot,hint: unknown,authoritative: Snapshot) {
  try {
    const exact = taskShadowDelta(uid,before,authoritative);
    if (exact && equal(exact,hint) && equal(replay(before,exact),authoritative.state))
      return { status:'verified-shadow', bytes:size(exact), count:exact.ops.length } as const;
  } catch { /* Corrupt or incompatible hints never replace the checkpoint. */ }
  return { status:'use-full' } as const;
}

/** Advisory comparison only; never removes/restores a card or uses timestamps to guess. */
export function classifyDeletedTask(
  uid: string,before: Snapshot,confirmedDeleted: Snapshot,baseTask: Quest | undefined,local: Quest | undefined,
) {
  const hint = taskShadowDelta(uid,before,confirmedDeleted);
  if (!hint || !local || !baseTask || local.id !== baseTask.id ||
    !hint.ops.some(op => op.id === local.id && 'removed' in op)) return 'unknown';
  const original = before.state.quests.find(q => q.id === local.id);
  if (!owned(local,uid) || !validName(local) || !equal(original,baseTask)) return 'unknown';
  if (equal(baseTask,local)) return 'unchanged-old-copy';
  try { validateState({...before.state, quests:before.state.quests.map(q => q.id === local.id ? local : q)}); }
  catch { return 'unknown'; }
  const edit: Change[] = [];
  for (const key of fields) if (baseTask[key] !== local[key]) edit.push([key,local[key] ?? null]);
  return edit.length && equal(patch(baseTask,edit),local) ? 'manual-edit-conflict' : 'unknown';
}
