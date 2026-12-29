/** Local, privacy-preserving sync security helpers. No credentials or task data are stored. */
export type SyncDeviceKind = 'android' | 'web';
export type DeviceSession = {
  id: string;
  kind: SyncDeviceKind;
  label: string;
  createdAt: number;
  lastSeenAt: number;
  current?: boolean;
};
export type SyncNotice = { id: string; tone: 'info' | 'warning' | 'error'; text: string };
const MAX_AGE = 1000 * 60 * 60 * 24 * 30;
const key = (uid: string) => `pyl-sync-sessions:v1:${uid}`;
function safeId() {
  try { return crypto.randomUUID(); } catch { return `session-${Date.now()}-${Math.random().toString(16).slice(2)}`; }
}
function read(storage: Storage, uid: string): DeviceSession[] {
  try {
    const value = JSON.parse(storage.getItem(key(uid)) || '[]');
    if (!Array.isArray(value)) return [];
    return value.filter((row): row is DeviceSession => row && typeof row.id === 'string' &&
      (row.kind === 'android' || row.kind === 'web') && typeof row.label === 'string' &&
      Number.isFinite(row.createdAt) && Number.isFinite(row.lastSeenAt));
  } catch { return []; }
}
function write(storage: Storage, uid: string, rows: DeviceSession[]) {
  try { storage.setItem(key(uid), JSON.stringify(rows)); } catch { /* private storage may be unavailable */ }
}
export function registerDeviceSession(uid: string, kind: SyncDeviceKind, now = Date.now(), storage: Storage = localStorage) {
  const rows = read(storage, uid).filter(row => now - row.lastSeenAt < MAX_AGE);
  const id = (() => { try { return sessionStorage.getItem('pyl-sync-session-id') || ''; } catch { return ''; } })() || safeId();
  try { sessionStorage.setItem('pyl-sync-session-id', id); } catch { /* sessionStorage optional */ }
  const label = kind === 'android' ? 'Android-приложение' : 'Веб-браузер';
  const found = rows.find(row => row.id === id);
  const current: DeviceSession = found
    ? { ...found, kind, label, lastSeenAt: now }
    : { id, kind, label, createdAt: now, lastSeenAt: now };
  write(storage, uid, [...rows.filter(row => row.id !== id), current].sort((a, b) => b.lastSeenAt - a.lastSeenAt).slice(0, 12));
  return current;
}
export function listDeviceSessions(uid: string, now = Date.now(), storage: Storage = localStorage, currentId?: string) {
  const rows = read(storage, uid).filter(row => now - row.lastSeenAt < MAX_AGE);
  write(storage, uid, rows);
  return rows.sort((a, b) => b.lastSeenAt - a.lastSeenAt).map(row => ({ ...row, current: row.id === currentId }));
}
export function forgetDeviceSession(uid: string, id: string, storage: Storage = localStorage) {
  write(storage, uid, read(storage, uid).filter(row => row.id !== id));
}
export function syncSecurityNotices(status: string, online: boolean, queued = 0): SyncNotice[] {
  const notices: SyncNotice[] = [];
  if (!online) notices.push({ id: 'offline', tone: 'warning', text: 'Устройство не в сети. Изменения останутся в защищённой локальной очереди.' });
  if (status === 'conflict') notices.push({ id: 'conflict', tone: 'error', text: 'Обнаружены две версии данных. Выберите поля или версию, не перезаписывая данные автоматически.' });
  if (status === 'error') notices.push({ id: 'error', tone: 'error', text: 'Не удалось прочитать облачные данные. Скачайте резервную копию перед повтором.' });
  if (queued > 0) notices.push({ id: 'queue', tone: 'info', text: `Ожидают отправки: ${queued}. Повторная отправка выполняется безопасно и идемпотентно.` });
  if (!notices.length) notices.push({ id: 'secure', tone: 'info', text: 'Синхронизация подтверждена. Секреты и содержимое задач не попадают в технический отчёт.' });
  return notices;
}
