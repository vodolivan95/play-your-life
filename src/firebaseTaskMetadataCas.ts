import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { applyTaskMetadataPatch } from './taskMetadataPatch.ts';
import type { MetadataPatch } from './taskMetadataPatch.ts';

/** Test-only candidate driver: no archive/image writes, economy migration, or user-facing caller. */
export async function compareAndSetTaskMetadata(
  db: Firestore, uid: string, patch: MetadataPatch,
): Promise<number | null> {
  const ref = doc(db,'players',uid);
  const immutable = structuredClone(patch);
  return runTransaction(db,async tx => {
    const current = await tx.get(ref);
    if (!current.exists() || current.get('revision') !== immutable.revision) return null;
    const candidate = applyTaskMetadataPatch(current.get('state'),uid,immutable);
    if (!candidate) return null;
    const revision = immutable.revision + 1;
    tx.update(ref,{
      'state.quests': candidate.quests,
      revision, updatedAt:serverTimestamp(), recordChanges:[], rewardProofs:{},
    });
    return revision;
  });
}
