import type { Quest } from './game.ts';
import { canonical } from './stateFingerprint.ts';

export const taskCloudLabels = {
  saved: 'Подтверждено в облаке',
  waiting: 'Ждёт подтверждения облака',
  offline: 'Нет связи · в облаке не подтверждено',
  sending: 'Отправляется в облако',
  conflict: 'Конфликт версий задачи',
  editing: 'Текст ещё не сохранён',
} as const;
export type TaskCloudStatus = keyof typeof taskCloudLabels;

export type TaskCloudEvidence = {
  /** Только прочитанная с сервера или подтверждённая им версия; не локальный кэш. */
  confirmed: readonly Quest[] | null;
  /** Точная версия, переданная текущему запросу записи. */
  sending: readonly Quest[] | null;
};

const equal = (a: unknown, b: unknown) => a === b || canonical(a) === canonical(b);
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Подтверждённое расхождение одного поля, а не просто глобальная пауза отправки. */
function fieldsConflict(base: unknown, local: unknown, remote: unknown): boolean {
  if (equal(local, remote) || equal(base, local) || equal(base, remote)) return false;
  if (object(local) && object(remote) && (base === undefined || object(base))) {
    return [...new Set([...Object.keys(local), ...Object.keys(remote), ...Object.keys(base ?? {})])]
      .some(key => Object.hasOwn(local, key) || Object.hasOwn(remote, key)
        ? fieldsConflict((base as Record<string, unknown> | undefined)?.[key], local[key], remote[key]) : false);
  }
  // Для списков недостаточно отличия целого массива: элементы могли измениться независимо.
  if (Array.isArray(local) && Array.isArray(remote)) return false;
  return true;
}

export function taskCloudStatuses(
  tasks: readonly Quest[],
  { confirmed, sending }: TaskCloudEvidence,
  { online, conflictRemote = null }: { online: boolean; conflictRemote?: readonly Quest[] | null },
): ReadonlyMap<string, TaskCloudStatus> {
  const index = (list: readonly Quest[] | null) => new Map(list?.map(task => [task.id, task]));
  const baseById = index(confirmed), latestById = conflictRemote ? index(conflictRemote) : baseById;
  const sendingById = index(sending);
  return new Map(tasks.map(task => {
    const known = latestById.get(task.id);
    const status: TaskCloudStatus = known && equal(task, known) ? 'saved'
      : conflictRemote && confirmed && fieldsConflict(baseById.get(task.id), task, known) ? 'conflict'
      : !online ? 'offline'
      : equal(task, sendingById.get(task.id)) ? 'sending'
      : 'waiting';
    return [task.id, status];
  }));
}
