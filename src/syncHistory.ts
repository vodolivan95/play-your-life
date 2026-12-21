export type SyncOperationStatus = 'started' | 'success' | 'failed' | 'blocked';

export type SyncOperation = {
  id: string;
  at: string;
  status: SyncOperationStatus;
  direction: 'push-pull' | 'read' | 'archive';
  changed?: number;
  warnings?: number;
  error?: string;
};

export type SyncHistory = {
  attemptAt?: string;
  successAt?: string;
  lastError?: string;
  operations?: SyncOperation[];
};

const validOperation = (value: unknown): value is SyncOperation => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Partial<SyncOperation>;
  return typeof item.id === 'string' && item.id.length >= 8 && item.id.length <= 100
    && typeof item.at === 'string' && Number.isFinite(Date.parse(item.at))
    && ['started', 'success', 'failed', 'blocked'].includes(item.status ?? '')
    && ['push-pull', 'read', 'archive'].includes(item.direction ?? '')
    && (item.changed === undefined || Number.isSafeInteger(item.changed))
    && (item.warnings === undefined || Number.isSafeInteger(item.warnings))
    && (item.error === undefined || typeof item.error === 'string');
};

export const isSyncHistory = (value: unknown): value is SyncHistory => {
  if (!value || typeof value !== 'object') return false;
  const { attemptAt, successAt, lastError, operations } = value as SyncHistory;
  return [attemptAt, successAt].every(time => time === undefined || typeof time === 'string' && Number.isFinite(Date.parse(time)))
    && (lastError === undefined || typeof lastError === 'string')
    && (operations === undefined || Array.isArray(operations) && operations.length <= 100 && operations.every(validOperation));
};

export const appendSyncOperation = (
  history: SyncHistory,
  operation: SyncOperation,
): SyncHistory => ({
  ...history,
  operations: [...(history.operations ?? []), operation].slice(-100),
});

export const syncHistoryDate = (time?: string) =>
  time && Number.isFinite(Date.parse(time)) ? new Date(time).toLocaleString('ru-RU') : 'Ещё нет';
