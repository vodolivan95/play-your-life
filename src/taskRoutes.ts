import type { Quest } from './game.ts';

/**
 * Хеш-роут для прямой ссылки на задачу (пункт «Копировать ссылку» в меню «⋯» задачи) —
 * по образцу `goalRoutes.ts`: сохраняет прямые ссылки и перезагрузку страницы на статичном
 * GitHub Pages.
 */
export function taskRoute(taskId: string) {
  return `/tasks/${encodeURIComponent(taskId)}`;
}
export function readTaskRoute(hash = window.location.hash): string | null {
  const match = /^#\/tasks\/([^/]+)$/.exec(hash);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

/** Публичный веб-адрес: только origin, базовый путь приложения и хеш точной задачи. */
export function taskShareUrl(taskId: string, origin: string, basePath: string): string {
  const url = new URL(new URL(origin).origin);
  const base = new URL(basePath, url);
  if (base.origin === url.origin) url.pathname = base.pathname;
  url.hash = taskRoute(taskId);
  return url.href;
}

/** Ссылка указывает на запись, но не даёт прав на неё. */
export function findRoutedTask(quests: Quest[], taskId: string, ownerId: string): Quest | null {
  const task = quests.find(q => q.id === taskId);
  if (!task || (task.ownerId && task.ownerId !== ownerId) || task.planning?.archivedAt) return null;
  return task;
}
