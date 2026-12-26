import { collection, deleteDoc, doc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { previewSharedProjectImport, sharedProjectSourceKey } from './sharedProjectImport.ts';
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

type ApprovedCopy = { id: string; name: string; body: string };

export function previewAllSharedProjectCopies(state: ImportInput, owner: string): ApprovedCopy[] {
  const projects = state.goals.filter(goal => goal.sphere === 'together');
  if (projects.length > 50) throw new Error('За один раз можно открыть до 50 проектов.');
  return projects.map(goal => {
    const preview = previewSharedProjectImport(state, owner, goal.id);
    if (!preview) throw new Error('Не удалось подготовить один из проектов. Доступ не изменён.');
    return { id: goal.id, name: preview.name, body: encodeSharedProjectCopy(preview) };
  });
}

/** Only approved snapshots, written atomically; an exact retry never creates duplicates. */
export async function publishAllSharedProjectCopies(
  db: Firestore, spaceId: string, owner: string, state: ImportInput, approved: ApprovedCopy[],
) {
  const current = previewAllSharedProjectCopies(state, owner);
  if (!current.length || JSON.stringify(current) !== JSON.stringify(approved))
    throw new Error('Список проектов изменился. Открой предварительный просмотр снова.');
  const rows = await Promise.all(current.map(async row => ({
    row,
    ref: doc(copies(db, spaceId), await sharedProjectCopyId(sharedProjectSourceKey(owner, row.id)!)),
  })));
  return runTransaction(db, async tx => {
    const previous = await Promise.all(rows.map(({ ref }) => tx.get(ref)));
    let published = 0;
    rows.forEach(({ ref, row }, index) => {
      const prior = previous[index];
      if (prior.exists()) {
        const data = prior.data();
        if (data.createdBy !== owner || data.name !== row.name || data.body !== row.body)
          throw new Error('Есть устаревшая копия. Отзови к ней доступ перед повторной публикацией.');
        return;
      }
      tx.set(ref, { name: row.name, body: row.body, schema: 1, createdBy: owner, createdAt: serverTimestamp() });
      published++;
    });
    return published;
  });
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
