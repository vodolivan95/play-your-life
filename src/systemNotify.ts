import { androidNotificationPermission, androidReminder, inAndroidApp, requestAndroidNotifications } from './androidBridge.ts';
import { BRAND_ASSET_ROOT } from './brandAssets.ts';

/* PLAY YOUR LIFE 2.0 — системные уведомления телефона и компьютера (без сервера):
 * приходят, пока игра открыта или свёрнута. На Android их показывает сервис-воркер public/sw.js. */
const base = () => (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || './';
const clickKey = 'pyl-task-alarm-clicks';
const clickSuffix = '~pyl-ack=';
function pendingClicks(): { tag: string; at: number }[] {
  try {
    const rows: unknown = JSON.parse(sessionStorage.getItem(clickKey) || '[]');
    return Array.isArray(rows) ? rows.filter(row => row && typeof row.tag === 'string' && row.at > Date.now() - 86400000) : [];
  } catch { return []; }
}
export function acknowledgeSystemClicks(tags: ReadonlySet<string>) {
  const rows = pendingClicks();
  const hits = rows.filter(row => tags.has(row.tag));
  if (hits.length) {
    try { sessionStorage.setItem(clickKey, JSON.stringify(rows.filter(row => !tags.has(row.tag)))); } catch { /* one-shot only */ }
  }
  return hits.map(row => row.tag);
}
const openedNotification = (tag?: string) => {
  if (tag && tag.length <= 2048) {
    try { sessionStorage.setItem(clickKey, JSON.stringify([...pendingClicks(), { tag, at: Date.now() }].slice(-32))); } catch { /* live event fallback */ }
    window.dispatchEvent(new CustomEvent('pyl-notification-opened', { detail: tag }));
  }
};
const icon = () => `${base()}${BRAND_ASSET_ROOT}icon-192.png`;

export const notificationsSupported = () => inAndroidApp || typeof window !== 'undefined' && 'Notification' in window;
export const notificationPermission = (): NotificationPermission | 'unsupported' => inAndroidApp ? androidNotificationPermission() : (notificationsSupported() ? Notification.permission : 'unsupported');

export async function askNotificationPermission(): Promise<boolean> {
  if (inAndroidApp) return requestAndroidNotifications();
  if (!notificationsSupported()) return false;
  try { return (await Notification.requestPermission()) === 'granted'; } catch { return false; }
}

export function registerNotificationWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || location.protocol === 'file:' || inAndroidApp) return;
  const clickAt = location.hash.lastIndexOf(clickSuffix);
  if (clickAt >= 0 && location.hash.startsWith('#/tasks/')) {
    const hash = location.hash.slice(0, clickAt);
    const tag = location.hash.slice(clickAt + clickSuffix.length);
    history.replaceState(history.state, '', location.pathname + location.search + hash);
    try { openedNotification(decodeURIComponent(tag)); } catch { /* invalid link */ }
  }
  if (!import.meta.env?.PROD) return;
  navigator.serviceWorker.register(`${base()}sw.js`).catch(() => undefined);
  // Нажатие на уведомление при открытой игре: переходим по ссылке внутри приложения.
  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data as { type?: string; url?: string; tag?: string } | undefined;
    if (data?.type === 'pyl-open' && data.url) { openedNotification(data.tag); const hash = new URL(data.url).hash; if (hash) location.hash = hash; }
  });
}

/** Показать системное уведомление. hash — раздел игры, который откроется по нажатию (например, «#our/chat»). */
export async function showSystemNotification(title: string, body: string, hash = '', tag?: string, silent?: boolean): Promise<boolean> {
  if (inAndroidApp) return androidReminder(title, body, hash, tag);
  if (notificationPermission() !== 'granted') return false;
  const url = new URL(hash || '', location.href).toString();
  const options: NotificationOptions = { body, icon: icon(), badge: icon(), tag, silent, data: { url, taskAlarm: hash.startsWith('#/tasks/') } };
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    if (reg) { await reg.showNotification(title, options); return true; }
    const n = new Notification(title, options);
    n.onclick = () => { openedNotification(tag); window.focus(); if (hash) location.hash = hash; n.close(); };
    return true;
  } catch { return false; }
}

/** Неделя года (понедельник — первый день): ключ для «раз в неделю». */
export function weekKey(d = new Date()): string {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = x.getUTCDay() || 7;
  x.setUTCDate(x.getUTCDate() + 4 - day);
  const y = x.getUTCFullYear();
  const w = Math.ceil(((x.getTime() - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

/** Пора ли напомнить о психологии: пятница, с 10:00, и на этой неделе ещё не напоминали. */
export function psychologyReminderDue(now: Date, lastWeek: string | null): boolean {
  return now.getDay() === 5 && now.getHours() >= 10 && lastWeek !== weekKey(now);
}

/** Ссылка из уведомления «#open=<раздел>» → id раздела игры. */
export const readOpenRoute = (hash: string) => /^#open=([a-z0-9-]+)$/.exec(hash)?.[1] ?? null;
