export type SyncHistory = { attemptAt?: string; successAt?: string; log?: string[] };

export const isSyncHistory = (value: unknown): value is SyncHistory => {
  if (!value || typeof value !== 'object') return false;
  const { attemptAt, successAt, log } = value as SyncHistory;
  if (log !== undefined && (!Array.isArray(log) || log.length > 10 || !log.every(line => typeof line === 'string' && line.length <= 160))) return false;
  return [attemptAt, successAt].every(time => time === undefined || typeof time === 'string' && Number.isFinite(Date.parse(time)));
};

export const syncHistoryDate = (time?: string) =>
  time && Number.isFinite(Date.parse(time)) ? new Date(time).toLocaleString('ru-RU') : 'Ещё нет';
