import type { SaveRow } from './accountPersistence.ts';
import type { MetadataPatch } from './taskMetadataPatch.ts';
import type { GameState } from './game.ts';
import { exactMetadataPatch } from './taskMetadataPatch.ts';
import { canonical } from './stateFingerprint.ts';
import { validateState } from './stateValidation.ts';

type Prepared = {
  userId: string;
  // Old draft readers must refuse this envelope. No root "state" property.
  retired: true;
  kind: 'task-conflict-prepared-v1';
  original: GameState;
  before: SaveRow;
  expected: SaveRow;
  patch: MetadataPatch;
};
type Confirmed = Omit<Prepared,'kind'> & { kind: 'task-conflict-confirmed-v1' };

export function prepareTaskConflict(uid: string, original: GameState, before: SaveRow, after: GameState): Prepared | null {
  try {
    validateState(original);
    if (original.profile.mode !== 'personal' || original.quests.some(q => q.ownerId && q.ownerId !== uid))
      return null;
    const patch = exactMetadataPatch(uid,before.state,after,before.revision);
    if (!patch) return null;
    return structuredClone({userId:uid, retired:true, kind:'task-conflict-prepared-v1',
      original, before, expected:{state:after, revision:before.revision + 1}, patch});
  } catch { return null; }
}

export function parsePreparedTaskConflict(uid: string, raw: string): Prepared | null {
  try {
    const marker = JSON.parse(raw);
    if (marker?.kind !== 'task-conflict-prepared-v1' || marker.userId !== uid || marker.retired !== true ||
      Object.hasOwn(marker,'state')) return null;
    const known = prepareTaskConflict(uid,marker.original,marker.before,marker.expected.state);
    return known && canonical(known) === canonical(marker) ? known : null;
  } catch { return null; }
}

export function inspectTaskConflict(journal: Prepared, row: SaveRow | null): 'unconfirmed' | 'unchanged' | 'different' | Confirmed {
  if (!row) return 'unconfirmed';
  if (row.revision === journal.expected.revision && canonical(row.state) === canonical(journal.expected.state))
    return {...journal, kind:'task-conflict-confirmed-v1'};
  if (row.revision === journal.before.revision && canonical(row.state) === canonical(journal.before.state))
    return 'unchanged';
  return 'different';
}
