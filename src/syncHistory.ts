export type SyncHistory = { attemptAt?: string; successAt?: string };

export const isSyncHistory = (value: unknown): value is SyncHistory => {
  if (!value || typeof value !== 'object') return false;
  const { attemptAt, successAt } = value as SyncHistory;
  return [attemptAt, successAt].every(time => time === undefined || typeof time === 'string' && Number.isFinite(Date.parse(time)));
};

export const syncHistoryDate = (time?: string) =>
  time && Number.isFinite(Date.parse(time)) ? new Date(time).toLocaleString('ru-RU') : 'Ещё нет';
