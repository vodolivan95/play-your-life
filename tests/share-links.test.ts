import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PYL_NOREPLY_EMAIL,
  PYL_SUPPORT_EMAIL,
  healthUrl,
  inviteUrl,
  projectShareUrl,
  shortUrl,
  statusUrl,
  supportMailto,
  taskShareUrl,
} from '../src/shareLinks.ts';

test('canonical custom-domain links encode identifiers', () => {
  assert.equal(taskShareUrl(' task/123 '), 'https://playyourlife.ru/share/task/task%2F123');
  assert.equal(projectShareUrl('project one'), 'https://playyourlife.ru/share/project/project%20one');
  assert.equal(inviteUrl('abc-123'), 'https://playyourlife.ru/invite/abc-123');
  assert.equal(shortUrl('Go AbC'), 'https://playyourlife.ru/go/Go%20AbC');
});

test('status and health URLs can use a preview origin', () => {
  assert.equal(statusUrl('https://preview.example/'), 'https://preview.example/status');
  assert.equal(healthUrl('https://preview.example/'), 'https://preview.example/health.json');
});

test('branded email hooks remain free and deterministic', () => {
  assert.equal(PYL_SUPPORT_EMAIL, 'support@playyourlife.ru');
  assert.equal(PYL_NOREPLY_EMAIL, 'noreply@playyourlife.ru');
  assert.equal(supportMailto('Помощь'), 'mailto:support@playyourlife.ru?subject=%D0%9F%D0%BE%D0%BC%D0%BE%D1%89%D1%8C');
});
