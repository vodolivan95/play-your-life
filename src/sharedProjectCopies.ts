import { collection, deleteDoc, doc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { previewSharedProjectImport } from './sharedProjectImport.ts';
import type { ImportInput } from './sharedProjectImport.ts';
import { decodeSharedProjectCopy, encodeSharedProjectCopy, sharedProjectCopyId } from './sharedProjectCopyPayload.ts';
import type { SharedProjectCopy } from './sharedProjectCopyPayload.ts';

type CopyRow = SharedProjectCopy & { id: string; name: string; createdBy: string };
const copies = (db: Firestore, spaceId: string) => collection(db, 'sharedSpaces', spaceId, 'projectCopies');

export function subscribeSharedProjectCopies(db: Firestore, spaceId: string, next: (rows: CopyRow[]) => void, fail: () => void) {
  return onSnapshot(copies(db, spaceId), snapshot => next(snapshot.docs.flatMap(row => {
    const data = row.data();
    const decoded = decodeSharedProjectCopy(data.body);
    return decoded && typeof data.name === 'string' && typeof data.createdBy === 'string'
      ? [{ ...decoded, id: row.id, name: data.name, createdBy: data.createdBy }] : [];
  })), fail);
}

/** State is re-projected and must still match exactly what the user approved. */
export async function publishSharedProjectCopy(
  db: Firestore, spaceId: string, owner: string, state: ImportInput, projectId: string, approvedName: string, approvedBody: string,
) {
  const preview = previewSharedProjectImport(state, owner, projectId);
  if (!preview || preview.name !== approvedName || encodeSharedProjectCopy(preview) !== approvedBody)
    throw new Error('Проект изменился. Открой предварительный просмотр снова.');
  const ref = doc(copies(db, spaceId), await sharedProjectCopyId(preview.sourceKey));
  return runTransaction(db, async tx => {
    const current = await tx.get(ref);
    if (current.exists()) {
      if (current.data().createdBy !== owner) throw new Error('Эта запись принадлежит другому участнику.');
      return 'already-shared' as const;
    }
    tx.set(ref, { name: preview.name, body: approvedBody, schema: 1, createdBy: owner, createdAt: serverTimestamp() });
    return 'published' as const;
  });
}
export const withdrawSharedProjectCopy = (db: Firestore, spaceId: string, id: string) =>
  deleteDoc(doc(copies(db, spaceId), id));
