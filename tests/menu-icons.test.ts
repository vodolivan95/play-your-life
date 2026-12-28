import test from 'node:test';
import assert from 'node:assert/strict';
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

test('согласованный набор иконок использует единые прозрачные исходники', () => {
  const generated = ['home', 'budget', 'quests', 'spheres', 'tree', 'achievements', 'future', 'shop', 'city', 'psychology', 'statistics', 'knowledge', 'notes', 'profile', 'theme', 'tasks', 'calendar', 'focus', 'more'] as LiquidIconId[];
  for (const id of generated) {
    const src = menuIconSrc(id);
    assert.ok(src.startsWith('android-nav/') && (src.endsWith('.png') || (id === 'profile' && src.endsWith('.svg'))), id);
    assert.equal(menuIconSrc(id, true), src, id);
  }
  assert.equal(menuIconSrc('goals'), menuIconSrc('plan'));
});
