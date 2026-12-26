import {
  addDoc,
  collection,
  doc,
  deleteField,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import type { Firestore, Unsubscribe } from 'firebase/firestore';

export type SharedSubtask = { id: string; title: string; done: boolean };
export type SharedTask = {
  id: string;
  name: string;
  notes?: string;
  sphere: 'together';
  startsAt?: string;
  dueAt?: string;
  deadlineAt?: string;
  priority?: 'low' | 'normal' | 'high';
  done: boolean;
  completedAt?: string;
  currentValue?: number;
  targetValue?: number;
  unit?: string;
  subtasks: SharedSubtask[];
  updatedAt?: unknown;
  updatedBy: string;
  revision: number;
  archived: boolean;
};
export type SharedMember = { name: string; joinedAt?: unknown };
export type SharedSpace = {
  id: string;
  name: string;
  ownerId: string;
  memberIds: string[];
  members: Record<string, SharedMember>;
  revision: number;
  createdAt?: unknown;
  updatedAt?: unknown;
};
export type SharedHistory = {
  id: string;
  taskId: string;
  actorId: string;
  action: string;
  changedFields: string[];
  summary: string;
  at?: unknown;
  revision: number;
};

const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function randomCode(length = 10) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return [...bytes].map(byte => codeAlphabet[byte % codeAlphabet.length]).join('');
}
function cleanName(name: string) {
  const value = [...name].filter(character => {
    const code = character.charCodeAt(0);
    return code >= 32 && code !== 127;
  }).join('').trim();
  if (!value || value.length > 120) throw new Error('Название задачи должно быть от 1 до 120 символов.');
  return value;
}
function spaceRef(database: Firestore, spaceId: string) {
  return doc(database, 'sharedSpaces', spaceId);
}
function taskRef(database: Firestore, spaceId: string, taskId: string) {
  return doc(database, 'sharedSpaces', spaceId, 'tasks', taskId);
}

export function sharedSpaceStorageKey(userId: string) {
  return `pyl-shared-space:${userId}`;
}
export function readSharedSpaceId(storage: Storage, userId: string) {
  try { return storage.getItem(sharedSpaceStorageKey(userId)); } catch { return null; }
}
export function rememberSharedSpaceId(storage: Storage, userId: string, spaceId: string) {
  try { storage.setItem(sharedSpaceStorageKey(userId), spaceId); } catch { /* облако остаётся источником данных */ }
}

export async function createSharedSpace(database: Firestore, userId: string, name: string, memberName = name) {
  const id = `shared_${userId}_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const now = serverTimestamp();
  await setDoc(spaceRef(database, id), {
    name: cleanName(name), ownerId: userId, memberIds: [userId],
    members: { [userId]: { name: cleanName(memberName), joinedAt: now } },
    revision: 1, createdAt: now, updatedAt: now,
  });
  return id;
}

export async function createSharedInvite(database: Firestore, spaceId: string, userId: string) {
  const code = randomCode();
  const invite = doc(database, 'sharedSpaceInvites', code);
  const now = serverTimestamp();
  await setDoc(invite, { spaceId, createdBy: userId, createdAt: now, expiresAt: new Date(Date.now() + 7 * 86400000 - 10 * 60000) });
  return code;
}

export async function acceptSharedInvite(database: Firestore, code: string, userId: string, name: string) {
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(normalized)) throw new Error('Код приглашения должен содержать 10 символов.');
  const inviteRef = doc(database, 'sharedSpaceInvites', normalized);
  const invite = await runTransaction(database, async transaction => {
    const invitation = await transaction.get(inviteRef);
    if (!invitation.exists()) throw new Error('Приглашение не найдено или уже недействительно.');
    const data = invitation.data();
    if (data.createdBy === userId) throw new Error('Введи код другого пользователя.');
    if (data.usedBy || data.expiresAt?.toMillis?.() < Date.now()) throw new Error('Приглашение уже использовано или просрочено.');
    const target = spaceRef(database, data.spaceId as string);
    const space = await transaction.get(target);
    if (!space.exists()) throw new Error('Общее пространство больше не существует.');
    const current = space.data();
    if (current.memberIds.includes(userId)) return data.spaceId as string;
    if (current.memberIds.length >= 2) throw new Error('В этом пространстве уже два участника.');
    const nextMembers = [...current.memberIds, userId];
    transaction.update(target, {
      memberIds: nextMembers,
      [`members.${userId}`]: { name: cleanName(name), joinedAt: serverTimestamp() },
      joinCode: normalized,
      revision: Number(current.revision) + 1,
      updatedAt: serverTimestamp(),
    });
    transaction.update(inviteRef, { usedBy: userId, usedAt: serverTimestamp() });
    return data.spaceId as string;
  });
  return invite;
}

export function subscribeSharedSpace(database: Firestore, spaceId: string, onSpace: (space: SharedSpace) => void, onError: (error: Error) => void): Unsubscribe {
  return onSnapshot(spaceRef(database, spaceId), snapshot => {
    if (!snapshot.exists()) { onError(new Error('Общее пространство не найдено.')); return; }
    onSpace({ id: snapshot.id, ...snapshot.data() } as SharedSpace);
  }, error => onError(error));
}
export function subscribeSharedTasks(database: Firestore, spaceId: string, onTasks: (tasks: SharedTask[]) => void, onError: (error: Error) => void): Unsubscribe {
  const tasks = query(collection(database, 'sharedSpaces', spaceId, 'tasks'), orderBy('updatedAt', 'desc'));
  return onSnapshot(tasks, snapshot => onTasks(snapshot.docs.map(item => ({ id: item.id, ...item.data() }) as SharedTask)), error => onError(error));
}
export function subscribeSharedHistory(database: Firestore, spaceId: string, onHistory: (history: SharedHistory[]) => void, onError: (error: Error) => void): Unsubscribe {
  const history = query(collection(database, 'sharedSpaces', spaceId, 'history'), orderBy('at', 'desc'), limit(20));
  return onSnapshot(history, snapshot => onHistory(snapshot.docs.map(item => ({ id: item.id, ...item.data() }) as SharedHistory)), error => onError(error));
}

export async function createSharedTask(database: Firestore, spaceId: string, userId: string, name: string) {
  const ref = doc(collection(database, 'sharedSpaces', spaceId, 'tasks'));
  const title = cleanName(name);
  const historyRef = doc(collection(database, 'sharedSpaces', spaceId, 'history'));
  const now = serverTimestamp();
  const batch = writeBatch(database);
  batch.set(ref, {
    name: title, sphere: 'together', done: false, subtasks: [], revision: 1,
    archived: false, updatedBy: userId, updatedAt: now,
  });
  batch.set(historyRef, {
    taskId: ref.id, actorId: userId, action: 'created', changedFields: ['name'], summary: `Создана задача «${title}»`, revision: 1, at: now,
  });
  await batch.commit();
  return ref.id;
}

export async function updateSharedTask(database: Firestore, spaceId: string, userId: string, task: SharedTask, patch: Partial<SharedTask>, summary: string) {
  const ref = taskRef(database, spaceId, task.id);
  const historyRef = doc(collection(database, 'sharedSpaces', spaceId, 'history'));
  await runTransaction(database, async transaction => {
    const currentSnapshot = await transaction.get(ref);
    if (!currentSnapshot.exists()) throw new Error('Общая задача удалена другим участником.');
    const current = currentSnapshot.data() as SharedTask;
    const completionOnly = typeof patch.done === 'boolean'
      && Object.keys(patch).every(key => key === 'done' || key === 'completedAt');
    // Two clients can confirm the same checkbox before either sees the other's update.
    // The second confirmation must not change completion time, revision or history.
    if (completionOnly && current.done === patch.done && current.archived === task.archived) return;
    if (Number(current.revision) !== task.revision) throw new Error('Задача изменена другим участником. Обновите список и повторите.');
    const next = { ...current, ...patch, updatedBy: userId, revision: task.revision + 1, updatedAt: serverTimestamp() };
    delete (next as Partial<SharedTask>).id;
    transaction.update(ref, next.done ? next : { ...next, completedAt: deleteField() });
    transaction.set(historyRef, {
      taskId: task.id, actorId: userId, action: 'updated', changedFields: Object.keys(patch), summary, revision: task.revision + 1, at: serverTimestamp(),
    });
  });
}

export async function addSharedComment(database: Firestore, spaceId: string, taskId: string, userId: string, text: string) {
  const value = [...text].filter(character => {
    const code = character.charCodeAt(0);
    return code >= 32 && code !== 127;
  }).join('').trim();
  if (!value || value.length > 1000) throw new Error('Комментарий должен быть от 1 до 1000 символов.');
  await addDoc(collection(database, 'sharedSpaces', spaceId, 'tasks', taskId, 'comments'), {
    authorId: userId, text: value, at: serverTimestamp(), updatedAt: serverTimestamp(),
  });
}
