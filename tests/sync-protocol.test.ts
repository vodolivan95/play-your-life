import assert from 'node:assert/strict';
import test from 'node:test';
import { createSyncEnvelope, isSyncEnvelope } from '../src/syncProtocol.ts';

test('sync contract accepts web, Android and future Watch clients', () => {
  for (const client of ['web', 'android', 'watch'] as const) {
    const envelope = createSyncEnvelope({
      operation: 'state',
      operationId: client + '-operation-1',
      clientId: client + '-device-1',
      client,
      baseRevision: 4,
      payload: { changed: ['quests'] },
      createdAt: '2027-01-01T00:00:00.000Z',
    });
    assert.equal(envelope.schema, 1);
    assert.equal(isSyncEnvelope(envelope), true);
  }
});

test('sync contract rejects malformed or replay-unsafe identifiers', () => {
  const valid = createSyncEnvelope({
    operation: 'ack',
    operationId: 'web-operation-2',
    clientId: 'web-device-2',
    client: 'web',
    baseRevision: 0,
    payload: { accepted: true },
  });
  for (const value of [
    { ...valid, schema: 2 },
    { ...valid, operationId: 'x' },
    { ...valid, client: 'tablet' },
    { ...valid, baseRevision: -1 },
    { ...valid, createdAt: 'not-a-date' },
    { ...valid, payload: undefined },
  ]) assert.equal(isSyncEnvelope(value), false);
});

test('sync contract keeps operation id stable for idempotent retries', () => {
  const first = createSyncEnvelope({
    operation: 'attachment',
    operationId: 'android-upload-123',
    clientId: 'android-device-1',
    client: 'android',
    baseRevision: 8,
    payload: { fileId: 'file-1', checksum: 'abc' },
    createdAt: '2027-01-01T00:00:00.000Z',
  });
  const retry = { ...first, createdAt: '2027-01-01T00:00:05.000Z' };
  assert.equal(retry.operationId, first.operationId);
  assert.equal(retry.clientId, first.clientId);
  assert.equal(isSyncEnvelope(retry), true);
});
