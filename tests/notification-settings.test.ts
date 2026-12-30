import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultNotificationSettings, inQuietHours, normalizeNotificationSettings } from '../src/notificationSettings.ts';

test('notification settings keep safe defaults and clamp user values', () => {
  const value = normalizeNotificationSettings({ defaultReminders: [0, 0, -2, 99999], repeatMinutes: 99999, lockScreen: 'bad' });
  assert.deepEqual(value.defaultReminders, [0]);
  assert.equal(value.repeatMinutes, 1440);
  assert.equal(value.lockScreen, 'full');
});
test('quiet hours support schedules crossing midnight', () => {
  const settings = { ...defaultNotificationSettings, quietEnabled: true, quietFrom: '22:00', quietTo: '08:00' };
  assert.equal(inQuietHours(new Date('2026-01-01T23:00:00'), settings), true);
  assert.equal(inQuietHours(new Date('2026-01-01T07:59:00'), settings), true);
  assert.equal(inQuietHours(new Date('2026-01-01T12:00:00'), settings), false);
});

test('missed notification window is bounded to supported choices', () => {
  assert.equal(normalizeNotificationSettings({ missedHours: 6 }).missedHours, 6);
  assert.equal(normalizeNotificationSettings({ missedHours: -1 }).missedHours, 24);
  assert.equal(normalizeNotificationSettings({ missedHours: 99999 }).missedHours, 24);
});
