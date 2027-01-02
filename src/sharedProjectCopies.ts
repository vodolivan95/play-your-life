import { collection, doc, getDocsFromServer, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore';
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
    const live = await Promise.all(rows.map(({ ref }) => tx.get(doc(db, 'sharedSpaces', spaceId, 'projects', 'live_' + ref.id))));
    let published = 0;
    rows.forEach(({ ref, row }, index) => {
      if (live[index].exists()) {
        if (live[index].data()?.createdBy !== owner) throw new Error('Конфликт идентификатора проекта.');
        return;
      }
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

export const withdrawSharedProjectCopy = (db: Firestore, spaceId: string, id: string) =>
  runTransaction(db, async tx => {
    const project = await tx.get(doc(db, 'sharedSpaces', spaceId, 'projects', 'live_' + id));
    if (project.exists()) throw new Error('Перенос уже начат. Заверши его в совместных проектах.');
    tx.delete(doc(copies(db, spaceId), id));
  });

/** Firestore rules require existing parents before creating stages and placements.
 * Deterministic IDs let the owner resume after a disconnect without resetting edits.
 */
export async function activateSharedProjects(
  db: Firestore, spaceId: string, owner: string, approved: CopyRow[],
) {
  const space = doc(db, 'sharedSpaces', spaceId);
  for (const row of approved) {
    const copy = doc(copies(db, spaceId), row.id);
    const project = doc(space, 'projects', 'live_' + row.id);
    const stages = row.stages.map((_, i) => doc(project, 'stages', 'stage_' + String(i).padStart(2, '0')));
    const tasks = row.tasks.map((_, i) => doc(space, 'tasks', project.id + '_' + i));
    const node = (name: string) => ({
      name, revision: 1, createdBy: owner, updatedBy: owner, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    const check = async (tx: import('firebase/firestore').Transaction) => {
      const snapshot = await tx.get(copy);
      if (!snapshot.exists()) return false;
      const data = snapshot.data();
      const body = decodeSharedProjectCopy(data.body);
      if (data.createdBy !== owner || data.name !== row.name || !body ||
          JSON.stringify(body.stages) !== JSON.stringify(row.stages) ||
          JSON.stringify(body.tasks) !== JSON.stringify(row.tasks))
        throw new Error('Копия изменилась или принадлежит другому участнику.');
      return true;
    };
    const active = await runTransaction(db, async tx => {
      if (!await check(tx)) return false;
      const current = await tx.get(project);
      if (current.exists()) {
        if (current.data().createdBy !== owner) throw new Error('Конфликт идентификатора проекта.');
        return true;
      }
      tx.set(project, node(row.name));
      tasks.forEach((ref, i) => tx.set(ref, {
        name: row.tasks[i].name, sphere: 'together', done: row.tasks[i].done, subtasks: [],
        revision: 1, archived: false, updatedBy: owner, updatedAt: serverTimestamp(),
      }));
      return true;
    });
    if (!active) continue;
    if (stages.length) await runTransaction(db, async tx => {
      if (!await check(tx)) return;
      const prior = await Promise.all(stages.map(ref => tx.get(ref)));
      stages.forEach((ref, i) => { if (!prior[i].exists()) tx.set(ref, node(row.stages[i])); });
    });
    // Keep each transaction below the rules budget even with different stages.
    for (let start = 0; start < Math.max(1, tasks.length); start += 4) {
      const refs = tasks.slice(start, start + 4).map(ref => doc(space, 'taskPlacements', ref.id));
      await runTransaction(db, async tx => {
        if (!await check(tx)) return;
        const prior = await Promise.all(refs.map(ref => tx.get(ref)));
        refs.forEach((ref, index) => {
          const stage = row.tasks[start + index].stage;
          if (!prior[index].exists()) tx.set(ref, {
            projectId: project.id, stageId: stage === null ? null : stages[stage].id,
            updatedBy: owner, updatedAt: serverTimestamp(),
          });
        });
        if (start + 4 >= tasks.length) tx.delete(copy);
      });
    }
  }
}

export async function shareProjectsForEditing(
  db: Firestore, spaceId: string, owner: string, state: ImportInput, approved: ApprovedCopy[],
) {
  await publishAllSharedProjectCopies(db, spaceId, owner, state, approved);
  const rows = await Promise.all(approved.map(async item => ({
    ...decodeSharedProjectCopy(item.body)!, name: item.name, createdBy: owner,
    id: await sharedProjectCopyId(sharedProjectSourceKey(owner, item.id)!),
  })));
  await activateSharedProjects(db, spaceId, owner, rows);
}

/** Resume unfinished transfers before adding new projects. Never overwrite joint edits. */
export async function syncSharedSphere(db: Firestore, spaceId: string, owner: string, source: ImportInput, cancelled: () => boolean) {
  const pending = await getDocsFromServer(copies(db, spaceId));
  const mine = pending.docs.flatMap(snapshot => {
    const data = snapshot.data();
    const decoded = decodeSharedProjectCopy(data.body);
    return data.createdBy === owner && decoded
      ? [{ ...decoded, name: data.name, createdBy: owner, id: snapshot.id }] : [];
  });
  if (cancelled()) return;
  await activateSharedProjects(db, spaceId, owner, mine);
  const projects = source.goals.filter(goal => goal.sphere === 'together');
  if (!projects.length || cancelled()) return;
  const existing = await getDocsFromServer(collection(db, 'sharedSpaces', spaceId, 'projects'));
  const ids = new Set(existing.docs.filter(row => row.data().createdBy === owner).map(row => row.id));
  const errors: string[] = [];
  for (const goal of projects) {
    const key = sharedProjectSourceKey(owner, goal.id);
    if (key && ids.has('live_' + await sharedProjectCopyId(key))) continue;
    if (cancelled()) return;
    const input = { goals: [goal], quests: source.quests };
    try { await shareProjectsForEditing(db, spaceId, owner, input, previewAllSharedProjectCopies(input, owner)); }
    catch { errors.push(goal.name); }
  }
  if (errors.length) throw new Error('Не перенесены проекты: ' + errors.join(', '));
}
