import assert from 'node:assert/strict';
import test from 'node:test';
import { homeGreeting, nextHomeUpdate } from '../src/homeGreeting.ts';

test('приветствие использует имя профиля и местное время на границах периодов', () => {
  const cases = [
    [4, 59, 'Доброй ночи, Иван! ✨'], [5, 0, 'Доброе утро, Иван! ☀️'],
    [11, 59, 'Доброе утро, Иван! ☀️'], [12, 0, 'Добрый день, Иван! 👋'],
    [17, 59, 'Добрый день, Иван! 👋'], [18, 0, 'Добрый вечер, Иван! 🌙'],
    [22, 59, 'Добрый вечер, Иван! 🌙'], [23, 0, 'Доброй ночи, Иван! ✨'],
  ] as const;
  for (const [hour, minute, expected] of cases) {
    assert.equal(homeGreeting(new Date(2026, 11, 11, hour, minute), ' Иван '), expected);
  }
  assert.equal(homeGreeting(new Date(2026, 11, 11, 9), ' '), 'Доброе утро! ☀️');
});

test('последний период обновляется в полночь, чтобы сменились дата и фраза', () => {
  assert.deepEqual(nextHomeUpdate(new Date(2026, 11, 11, 4, 59)), new Date(2026, 11, 11, 5));
  assert.deepEqual(nextHomeUpdate(new Date(2026, 11, 11, 23, 59)), new Date(2026, 11, 12));
});
