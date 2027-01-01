export const SYNC_PROTOCOL_VERSION = 1 as const;

export type SyncClient = 'web' | 'android' | 'watch';
export type SyncOperation = 'state' | 'attachment' | 'ack';

export type SyncEnvelope<T = unknown> = {
  schema: typeof SYNC_PROTOCOL_VERSION;
  operation: SyncOperation;
  operationId: string;
  clientId: string;
  client: SyncClient;
  baseRevision: number;
  createdAt: string;
  payload: T;
};

const id = (value: unknown, max: number) =>
  typeof value === 'string' && value.length >= 8 && value.length <= max && /^[A-Za-z0-9_.:-]+$/.test(value);

export function isSyncEnvelope(value: unknown): value is SyncEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Partial<SyncEnvelope>;
  return item.schema === SYNC_PROTOCOL_VERSION
    && ['state', 'attachment', 'ack'].includes(item.operation ?? '')
    && id(item.operationId, 160)
    && id(item.clientId, 160)
    && ['web', 'android', 'watch'].includes(item.client ?? '')
    && Number.isSafeInteger(item.baseRevision) && (item.baseRevision ?? -1) >= 0
    && typeof item.createdAt === 'string' && Number.isFinite(Date.parse(item.createdAt))
    && Object.hasOwn(item, 'payload') && item.payload !== undefined;
}

export function createSyncEnvelope<T>(
  input: Omit<SyncEnvelope<T>, 'schema' | 'createdAt'> & { createdAt?: string },
): SyncEnvelope<T> {
  const envelope: SyncEnvelope<T> = {
    schema: SYNC_PROTOCOL_VERSION,
    createdAt: input.createdAt ?? new Date().toISOString(),
    operation: input.operation,
    operationId: input.operationId,
    clientId: input.clientId,
    client: input.client,
    baseRevision: input.baseRevision,
    payload: input.payload,
  };
  if (!isSyncEnvelope(envelope)) throw new Error('Некорректный пакет синхронизации.');
  return envelope;
}
