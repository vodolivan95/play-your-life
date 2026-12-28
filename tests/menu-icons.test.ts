import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { menuIconSrc, type LiquidIconId } from '../src/menuIcons.ts';

const ids: LiquidIconId[] = ['home', 'budget', 'quests', 'spheres', 'tree', 'achievements', 'future', 'shop', 'city', 'psychology', 'statistics', 'knowledge', 'notes', 'profile', 'theme', 'tasks', 'calendar', 'goals', 'focus', 'more', 'plan', 'monthly', 'ourChat', 'ourCalendar', 'ourPlaces', 'ourMeetings'];

test('Liquid Color: все разделы имеют плитку и тот же компактный символ', () => {
  for (const id of ids) {
    const full = menuIconSrc(id);
    const compact = menuIconSrc(id, true);
    if (full.startsWith('android-nav/')) {
      assert.equal(compact, full, id);
      continue;
    }
    assert.ok(full.startsWith('data:image/svg+xml;utf8,'));
    assert.equal(menuIconSrc(id), full);
    const tile = decodeURIComponent(full.split(',')[1] ?? '');
    const mark = decodeURIComponent(compact.split(',')[1] ?? '');
    assert.match(tile, /viewBox="0 0 64 64"/);
    assert.ok(tile.includes('fill="url(#tile)"'), id);
    assert.ok(!mark.includes('fill="url(#tile)"'), id);
    const symbol = mark.split('</defs>')[1]?.replace('</svg>', '');
    assert.ok(symbol && tile.includes(symbol), id);
    assert.ok(!tile.includes('undefined'), id);
  }
  assert.notEqual(menuIconSrc('home'), menuIconSrc('budget'));
});

test('байты значков совпадают с 0.99.27 для всех ID, компактного режима и резервного значка', () => {
  const values = [...ids, 'unknown-example' as LiquidIconId].flatMap(id => [
    menuIconSrc(id), menuIconSrc(id, true),
  ]);
  console.log('MENU_ICON_HASH', createHash('sha256').update(JSON.stringify(values)).digest('hex'));
  assert.equal(createHash('sha256').update(JSON.stringify(values)).digest('hex'),
    'f6d2a216c55106a6540ef2c9d66a5955408072bbab9e1c96332b1a5be1110702');
});
