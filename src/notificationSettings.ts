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
  allowedSpheres: string[];
  allowedProjects: string[];
};

export const defaultNotificationSettings: NotificationSettings = {
  defaultReminders: [0], snoozeMinutes: [5, 15, 30, 60],
  repeatUnacknowledged: false, repeatMinutes: 15, overdue: false, startOfTask: true,
  quietEnabled: false, quietFrom: '22:00', quietTo: '08:00', lockScreen: 'full',
  sound: true, vibrate: true, allowedSpheres: [], allowedProjects: [],
};
const KEY = 'pyl-notification-settings-v1';
const int = (v: unknown, fallback: number, min: number, max: number) => Number.isInteger(v) ? Math.min(max, Math.max(min, v as number)) : fallback;
export function normalizeNotificationSettings(value: unknown): NotificationSettings {
  const v = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const list = (x: unknown, fallback: number[]) => Array.isArray(x) ? [...new Set(x.filter(n => Number.isInteger(n) && n >= 0 && n <= 43200) as number[])].slice(0, 5) : fallback;
  const time = (x: unknown, fallback: string) => typeof x === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x) ? x : fallback;
  const snooze = list(v.snoozeMinutes, defaultNotificationSettings.snoozeMinutes).filter(n => n > 0 && n <= 1440);
  return {
    defaultReminders: list(v.defaultReminders, defaultNotificationSettings.defaultReminders),
    snoozeMinutes: snooze.length ? snooze : defaultNotificationSettings.snoozeMinutes,
    repeatUnacknowledged: v.repeatUnacknowledged === true,
    repeatMinutes: int(v.repeatMinutes, 15, 1, 1440), overdue: v.overdue === true, startOfTask: v.startOfTask !== false,
    quietEnabled: v.quietEnabled === true, quietFrom: time(v.quietFrom, '22:00'), quietTo: time(v.quietTo, '08:00'),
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
function minutes(value: string) {
  const [h, m] = value.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}
export function quietUntil(now = new Date(), settings = readNotificationSettings()) {
  if (!settings.quietEnabled || settings.quietFrom === settings.quietTo) return 0;
  const current = now.getHours() * 60 + now.getMinutes();
  const from = minutes(settings.quietFrom), to = minutes(settings.quietTo);
  const quiet = from < to ? current >= from && current < to : current >= from || current < to;
  if (!quiet) return 0;
  const end = new Date(now);
  if (from > to && current >= from) end.setDate(end.getDate() + 1);
  end.setHours(Math.floor(to / 60), to % 60, 0, 0);

  return end.getTime();
}
export function inQuietHours(now = new Date(), settings = readNotificationSettings()) {
  return quietUntil(now, settings) > 0;
}

// Browsers do not provide a separate lock-screen rendering; redact delivery itself.
export function notificationText(mode: NotificationSettings['lockScreen'], name: string, detail: string) {
  return mode === 'full' ? { title: name, body: detail }
    : { title: mode === 'hidden' ? 'Напоминание о задаче' : name, body: '' };
}
