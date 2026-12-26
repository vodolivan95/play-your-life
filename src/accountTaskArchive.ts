import type { AccountDraftStore } from './accountDraftStore.ts';
import type { Quest } from './game.ts';
import { validateState } from './stateValidation.ts';

const SCAN = 200, MAX = 18, MAX_SIZE = 4_000_000;
type Row = { key: string; raw: string };
type TaskView = Pick<Quest, 'name' | 'notes' | 'startsAt' | 'dueAt' | 'deadlineAt' | 'done' | 'wontDo'>;
type Copy = { savedAt: number; tasks: Array<{id: string; view: TaskView}> };
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const validTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 8.64e15;

function decode(row: Row, uid: string): Copy | null {
  const account = `play-your-life-account:${uid}:`;
  if (!row.key.startsWith(account) || row.raw.length > MAX_SIZE) return null;
  try {
    const key = row.key.slice(account.length);
    const legacy = /^cache:(?:retired|recovery):(\d+)-\d+$/.exec(key);
    const wrapped = /^draft:[^:]+$|^cache:retired-indexed:\d+:[^:]+$/.test(key);
    if (!legacy && !wrapped) return null;
    const parsed: unknown = JSON.parse(row.raw);
    if (!record(parsed)) return null;
    const savedAt = legacy ? Number(legacy[1]) : parsed.savedAt;
    if (!validTime(savedAt)) return null;
    if (wrapped && (parsed.retired !== true || parsed.userId !== uid ||
      typeof parsed.revision !== 'number' || !Number.isSafeInteger(parsed.revision) || parsed.revision < 1)) return null;
    // Legacy envelopes have no owner field. A task in them is eligible only
    // under the exact account namespace AND with an explicit same-user owner.
    if (legacy && parsed.userId !== undefined && parsed.userId !== uid) return null;
    const state = wrapped ? parsed.state : parsed;
    validateState(state);
    if (state.profile?.mode !== 'personal') return null;
    const ids = new Set<string>();
    const tasks: Copy['tasks'] = [];
    for (const q of state.quests) {
      if (!q.id || ids.has(q.id)) return null;
      ids.add(q.id);
      if (q.ownerId !== uid || q.sphere === 'together') continue;
      const { name, notes, startsAt, dueAt, deadlineAt, done, wontDo } = q;
      tasks.push({ id: q.id, view: { name, notes, startsAt, dueAt, deadlineAt, done, wontDo } });
    }
    return tasks.length ? { savedAt, tasks } : null;
  } catch { return null; }
}

export async function listTaskArchive(
  uid: string, storage: Pick<Storage, 'getItem' | 'key' | 'length'>, index?: Pick<AccountDraftStore, 'read'>,
): Promise<{ copies: Copy[]; incomplete: boolean }> {
  if (!uid || uid.includes(':')) return { copies: [], incomplete: true };
  const root = `play-your-life-account:${uid}:`;
  const copies: Copy[] = [];
  let incomplete = false;
  function collect(row: Row) {
    const copy = decode(row, uid);
    if (copy) copies.push(copy);
  }
  try {
    const keys: string[] = [];
    if (storage.length > SCAN) incomplete = true;
    for (let i = 0; i < Math.min(storage.length, SCAN); i++) {
      const key = storage.key(i);
      if (key?.startsWith(root) && /^(?:cache:(?:retired|recovery|retired-indexed):|draft:)/.test(key.slice(root.length))) keys.push(key);
    }
    if (keys.length > MAX) incomplete = true;
    for (const key of keys.slice(-MAX)) {
      const raw = storage.getItem(key);
      if (raw) collect({ key, raw });
    }
  } catch { incomplete = true; }
  if (index) {
    for (const prefix of [root + 'draft:', root + 'cache:retired-indexed:']) {
      try {
        const rows = await index.read(prefix, MAX + 1);
        if (rows.length > MAX) incomplete = true;
        for (const row of rows.slice(0, MAX)) collect(row);
      } catch { incomplete = true; }
    }
  }
  if (copies.length > MAX) incomplete = true;
  copies.sort((a,b) => b.savedAt - a.savedAt);
  return { copies: copies.slice(0, MAX), incomplete };
}

export function previewArchivedTask(copy: Copy | undefined, id: string): TaskView | undefined {
  const task = copy?.tasks.find(task => task.id === id);
  return task ? { ...task.view } : undefined;
}

export function exportArchivedTask(copy: Copy | undefined, id: string): string | undefined {
  const task = previewArchivedTask(copy, id);
  return task ? JSON.stringify({ format: 'play-your-life-task-extract', version: 1, savedAt: copy!.savedAt, task }, null, 2) : undefined;
}
