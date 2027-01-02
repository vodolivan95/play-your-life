import {
  collection, deleteDoc, doc, onSnapshot, runTransaction, serverTimestamp, setDoc,
} from 'firebase/firestore';
import type { Firestore, Unsubscribe } from 'firebase/firestore';

export type SharedProjectNode = { id: string; name: string; revision: number };
export type SharedTaskPlacement = { taskId: string; projectId: string; stageId: string | null };

const projects = (db: Firestore, spaceId: string) => collection(db, 'sharedSpaces', spaceId, 'projects');
const stages = (db: Firestore, spaceId: string, projectId: string) =>
  collection(db, 'sharedSpaces', spaceId, 'projects', projectId, 'stages');
const placements = (db: Firestore, spaceId: string) => collection(db, 'sharedSpaces', spaceId, 'taskPlacements');
const cleanName = (name: string) => {
  const clean = name.trim();
  if (!clean || clean.length > 120 || [...clean].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127))
    throw new Error('Введи название от 1 до 120 символов.');
  return clean;
};

function subscribeNodes(ref: ReturnType<typeof projects>, next: (rows: SharedProjectNode[]) => void, error: (error: Error) => void): Unsubscribe {
  return onSnapshot(ref, snapshot => next(snapshot.docs.map(row => ({
    id: row.id, name: String(row.data().name), revision: Number(row.data().revision),
  })).sort((a, b) => Number(/^stage_\d{2}$/.test(b.id)) - Number(/^stage_\d{2}$/.test(a.id)) ||
    (/^stage_\d{2}$/.test(a.id) ? a.id.localeCompare(b.id) : 0) || a.name.localeCompare(b.name, 'ru') || a.id.localeCompare(b.id))), error);
}

export const subscribeSharedProjects = (db: Firestore, id: string, next: (rows: SharedProjectNode[]) => void, error: (error: Error) => void) =>
  subscribeNodes(projects(db, id), next, error);
export const subscribeSharedStages = (db: Firestore, id: string, projectId: string, next: (rows: SharedProjectNode[]) => void, error: (error: Error) => void) =>
  subscribeNodes(stages(db, id, projectId), next, error);
export const subscribeSharedPlacements = (
  db: Firestore, spaceId: string, next: (rows: SharedTaskPlacement[]) => void, error: (error: Error) => void,
) => onSnapshot(placements(db, spaceId), snapshot => next(snapshot.docs.map(row => {
  const data = row.data();
  return { taskId: row.id, projectId: String(data.projectId), stageId: data.stageId === null ? null : String(data.stageId) };
})), error);

export async function createSharedProjectNode(db: Firestore, spaceId: string, userId: string, name: string, projectId?: string, stageId?: string) {
  const list = projectId ? stages(db, spaceId, projectId) : projects(db, spaceId);
  const ref = projectId && stageId ? doc(list, stageId) : doc(list);
  await setDoc(ref, {
    name: cleanName(name), revision: 1, createdBy: userId, updatedBy: userId,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  return ref.id;
}
export async function renameSharedProjectNode(
  db: Firestore, spaceId: string, userId: string, node: SharedProjectNode, name: string, projectId?: string,
) {
  const ref = doc(projectId ? stages(db, spaceId, projectId) : projects(db, spaceId), node.id);
  const clean = cleanName(name);
  await runTransaction(db, async tx => {
    const current = await tx.get(ref);
    if (!current.exists() || current.data().revision !== node.revision)
      throw new Error('Название уже изменилось на другом устройстве. Проверь новое название и повтори.');
    tx.update(ref, { name: clean, revision: node.revision + 1, updatedBy: userId, updatedAt: serverTimestamp() });
  });
}
export async function placeSharedTask(
  db: Firestore, spaceId: string, userId: string, taskId: string,
  destination: { projectId: string; stageId: string | null } | null,
) {
  const ref = doc(placements(db, spaceId), taskId);
  if (!destination) {
    await deleteDoc(ref);
    return;
  }
  await setDoc(ref, {
    projectId: destination.projectId, stageId: destination.stageId,
    updatedBy: userId, updatedAt: serverTimestamp(),
  });
}
