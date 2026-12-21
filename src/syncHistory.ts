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

export type OutboxOperation = {
  id: string;
  path: string;
  method: 'POST' | 'PUT' | 'DELETE';
  createdAt: string;
  attempts: number;
  lastError?: string;
};

export type SyncHistory = {
  attemptAt?: string;
  successAt?: string;
  lastError?: string;
  operations?: SyncOperation[];
  outbox?: OutboxOperation[];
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

const validOutbox = (value: unknown): value is OutboxOperation => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Partial<OutboxOperation>;
  return typeof item.id === 'string' && /^[\w:.-]{8,200}$/.test(item.id)
    && typeof item.path === 'string' && item.path.length > 0 && item.path.length <= 500
    && ['POST', 'PUT', 'DELETE'].includes(item.method ?? '')
    && typeof item.createdAt === 'string' && Number.isFinite(Date.parse(item.createdAt))
    && typeof item.attempts === 'number' && Number.isSafeInteger(item.attempts) && item.attempts >= 0
    && (item.lastError === undefined || typeof item.lastError === 'string');
};

export const isSyncHistory = (value: unknown): value is SyncHistory => {
  if (!value || typeof value !== 'object') return false;
  const { attemptAt, successAt, lastError, operations, outbox } = value as SyncHistory;
  return [attemptAt, successAt].every(time => time === undefined || typeof time === 'string' && Number.isFinite(Date.parse(time)))
    && (lastError === undefined || typeof lastError === 'string')
    && (operations === undefined || Array.isArray(operations) && operations.length <= 100 && operations.every(validOperation))
    && (outbox === undefined || Array.isArray(outbox) && outbox.length <= 100 && outbox.every(validOutbox));
};

export const appendSyncOperation = (
  history: SyncHistory,
  operation: SyncOperation,
): SyncHistory => ({
  ...history,
  operations: [...(history.operations ?? []), operation].slice(-100),
});

export const enqueueOutbox = (history: SyncHistory, operation: OutboxOperation): SyncHistory => ({
  ...history,
  outbox: [...(history.outbox ?? []).filter(item => item.id !== operation.id), operation].slice(-100),
});

export const acknowledgeOutbox = (history: SyncHistory, operationId: string): SyncHistory => ({
  ...history,
  outbox: (history.outbox ?? []).filter(item => item.id !== operationId),
});

export const failOutbox = (history: SyncHistory, operationId: string, error: string): SyncHistory => ({
  ...history,
  outbox: (history.outbox ?? []).map(item => item.id === operationId
    ? { ...item, attempts: item.attempts + 1, lastError: error }
    : item),
});

export const syncHistoryDate = (time?: string) =>
  time && Number.isFinite(Date.parse(time)) ? new Date(time).toLocaleString('ru-RU') : 'Ещё нет';
