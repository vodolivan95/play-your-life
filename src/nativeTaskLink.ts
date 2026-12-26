import { readTaskRoute, taskShareUrl } from './taskRoutes.ts';

export const publicTaskOrigin = 'https://vodolivan95.github.io';
export const publicTaskBase = '/play-your-life/';
export const androidTaskPackage = 'life.playyourlife.android';

// У сгенерированных приложением ID (включая UUID) один канонический ASCII-путь.
// Другие старые ID по-прежнему открываются обычной HTTPS-ссылкой без Android Intent.
const nativeTaskId = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;

export function nativeTaskIntentHref(hash: string, origin: string, path: string, userAgent: string, inApp: boolean): string | null {
  if (inApp || !/\bAndroid\b/i.test(userAgent) || origin !== publicTaskOrigin || path !== publicTaskBase) return null;
  const id = readTaskRoute(hash);
  if (!id || !nativeTaskId.test(id) || encodeURIComponent(id) !== id) return null;
  const fallback = taskShareUrl(id, publicTaskOrigin, publicTaskBase);
  return `intent://task/open/${encodeURIComponent(id)}#Intent;scheme=pyl-task;package=${androidTaskPackage};S.browser_fallback_url=${encodeURIComponent(fallback)};end`;
}
