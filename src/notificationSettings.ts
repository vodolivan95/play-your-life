export type NotificationSettings = {
  defaultReminders: number[];
  snoozeMinutes: number[];
  repeatUnacknowledged: boolean;
  repeatMinutes: number;
  overdue: boolean;
  startOfTask: boolean;
  quietEnabled: boolean;
  quietFrom: string;
  quietTo: string;
  lockScreen: 'full' | 'title' | 'hidden';
  sound: boolean;
  vibrate: boolean;
  missedHours?: number;
  allowedSpheres: string[];
  allowedProjects: string[];
};

export const defaultNotificationSettings: NotificationSettings = {
  defaultReminders: [0], snoozeMinutes: [5, 15, 30, 60],
  repeatUnacknowledged: true, repeatMinutes: 15, overdue: false, startOfTask: true,
  quietEnabled: false, quietFrom: '22:00', quietTo: '08:00', lockScreen: 'full',
  sound: true, vibrate: true, missedHours: 24, allowedSpheres: [], allowedProjects: [],
};
const KEY = 'pyl-notification-settings-v1';
const int = (v: unknown, fallback: number, min: number, max: number) => Number.isInteger(v) ? Math.min(max, Math.max(min, v as number)) : fallback;
export function normalizeNotificationSettings(value: unknown): NotificationSettings {
  const v = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const list = (x: unknown, fallback: number[]) => Array.isArray(x) ? [...new Set(x.filter(n => Number.isInteger(n) && n >= 0 && n <= 43200) as number[])].slice(0, 5) : fallback;
  return {
    defaultReminders: list(v.defaultReminders, defaultNotificationSettings.defaultReminders),
    snoozeMinutes: list(v.snoozeMinutes, defaultNotificationSettings.snoozeMinutes),
    repeatUnacknowledged: typeof v.repeatUnacknowledged === 'boolean' ? v.repeatUnacknowledged : true,
    repeatMinutes: int(v.repeatMinutes, 15, 1, 1440), overdue: v.overdue !== false, startOfTask: v.startOfTask !== false,
    quietEnabled: v.quietEnabled === true, quietFrom: typeof v.quietFrom === 'string' ? v.quietFrom.slice(0, 5) : '22:00', quietTo: typeof v.quietTo === 'string' ? v.quietTo.slice(0, 5) : '08:00',
    missedHours: [1, 6, 24].includes(Number(v.missedHours)) ? Number(v.missedHours) : 24,
    lockScreen: v.lockScreen === 'title' || v.lockScreen === 'hidden' ? v.lockScreen : 'full', sound: v.sound !== false, vibrate: v.vibrate !== false,
    allowedSpheres: Array.isArray(v.allowedSpheres) ? v.allowedSpheres.filter(x => typeof x === 'string').slice(0, 50) as string[] : [],
    allowedProjects: Array.isArray(v.allowedProjects) ? v.allowedProjects.filter(x => typeof x === 'string').slice(0, 50) as string[] : [],
  };
}
export function readNotificationSettings(storage: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined) {
  if (!storage) return defaultNotificationSettings;
  try { return normalizeNotificationSettings(JSON.parse(storage.getItem(KEY) || 'null')); } catch { return defaultNotificationSettings; }
}
export function writeNotificationSettings(next: NotificationSettings, storage: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined) {
  const value = normalizeNotificationSettings(next);
  try { storage?.setItem(KEY, JSON.stringify(value)); window.dispatchEvent(new Event('pyl-notification-settings')); } catch { /* local-only preference */ }
  return value;
}
export function inQuietHours(now = new Date(), settings = readNotificationSettings()) {
  if (!settings.quietEnabled || settings.quietFrom === settings.quietTo) return false;
  const current = now.getHours() * 60 + now.getMinutes();
  const parse = (v: string) => { const [h, m] = v.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const from = parse(settings.quietFrom), to = parse(settings.quietTo);
  return from < to ? current >= from && current < to : current >= from || current < to;
}

export function notificationText(lockScreen: NotificationSettings['lockScreen'], title: string, body: string) {
  if (lockScreen === 'hidden') return { title: 'Напоминание о задаче', body: '' };
  if (lockScreen === 'title') return { title, body: '' };
  return { title, body };
}
