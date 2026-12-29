import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, isUpdateAvailable, validateUpdateManifest } from '../src/appUpdates.ts';

test('compares dotted versions numerically', () => {
  assert.equal(compareVersions('0.99.40.10', '0.99.40.2'), 1);
  assert.equal(compareVersions('0.99.40', '0.99.40.0'), 0);
  assert.equal(compareVersions('1.0.0', '1.0.1'), -1);
});

test('detects only newer valid releases', () => {
  assert.equal(isUpdateAvailable('0.99.40', { version: '0.99.41' }), true);
  assert.equal(isUpdateAvailable('0.99.41', { version: '0.99.41' }), false);
  assert.equal(isUpdateAvailable('dev', { version: '0.99.41' }), false);
});

test('validates static update manifest', () => {
  const manifest = validateUpdateManifest({ schema: 1, app: 'play-your-life', generatedAt: '2026-12-29', latest: { version: '0.99.41' }, releases: [] });
  assert.equal(manifest.latest.version, '0.99.41');
  assert.throws(() => validateUpdateManifest({ schema: 1, app: 'other', latest: { version: '1.0.0' }, releases: [] }));
  assert.throws(() => validateUpdateManifest({ schema: 1, app: 'play-your-life', latest: { version: '1.0.0', sha256: 'bad' }, releases: [] }));
});
