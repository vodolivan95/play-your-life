import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultNotificationSettings, inQuietHours, normalizeNotificationSettings, notificationText, quietUntil } from '../src/notificationSettings.ts';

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

test('quiet hours after midnight end this morning, not tomorrow', () => {
    const settings = { ...defaultNotificationSettings, quietEnabled: true };
    const morning = new Date(2026, 11, 29, 8).getTime();
    assert.equal(quietUntil(new Date(2026, 11, 29, 1, 15), settings), morning);
    assert.equal(quietUntil(new Date(2026, 11, 28, 22, 15), settings), morning);
    assert.equal(quietUntil(new Date(morning), settings), 0);
    assert.equal(quietUntil(new Date(2026, 11, 29, 14), { ...settings, quietFrom: '12:00', quietTo: '16:00' }), new Date(2026, 11, 29, 16).getTime());
});
test('invalid clock and zero snooze cannot be persisted', () => {
    const value = normalizeNotificationSettings({ quietFrom: '25:00', quietTo: '00:99', snoozeMinutes: [0, -1, 1441] });
    assert.equal(value.quietFrom, '22:00');
    assert.equal(value.quietTo, '08:00');
    assert.deepEqual(value.snoozeMinutes, [5, 15, 30, 60]);
});
test('redacted browser notification never carries the body, hidden never carries the task name', () => {
    assert.deepEqual(notificationText('title', 'Название', 'Детали'), { title: 'Название', body: '' });
    assert.deepEqual(notificationText('hidden', 'Название', 'Детали'), { title: 'Напоминание о задаче', body: '' });
});
