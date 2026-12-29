import test from 'node:test';
import assert from 'node:assert/strict';
import { monthLayout, monthTasks } from '../src/androidMonth.ts';

test('3, 11, 25 и 29 декабря помещаются в одном месяце с точными остатками', () => {
  const counts = Array(35).fill(1);
  counts[3] = 7; counts[11] = 8; counts[25] = 4; counts[29] = 5;
  const { rows } = monthLayout(counts, 520);
  assert.deepEqual(rows.map(row => row.limit), [5, 5, 1, 4, 5]);
  assert.deepEqual([3,11,25,29].map(i => counts[i] - rows[Math.floor(i/7)].limit), [2,3,0,0]);
  assert.ok(rows[2].size < rows[0].size);
  assert.deepEqual(monthLayout(Array(35).fill(7), 720).rows.map(r => r.limit), [4,4,4,4,4]);
});

test('без обрезки строк и накопления ошибок при раскрытии любой недели', () => {
  for (const weeks of [4,5,6]) for (const available of [240, 392, 477, 541, 667, 811]) {
    for (const load of [0,1,4,5,99]) {
      const { rows, height, step } = monthLayout(Array(weeks * 7).fill(load), available);
      let offset = 0;
      for (const row of rows) {
        assert.equal(row.top, offset);
        assert.ok(row.limit <= Math.min(load, 5) && row.limit >= Math.min(1, load));
        assert.ok(row.size >= 32 + row.limit * step && step >= 16);
        offset += row.size;
      }
      assert.equal(offset, height);
      assert.equal(height, Math.max(weeks * 48, available));
    }
  }
});

test('активные впереди, скрытие меняет счётчик и высоту, исходные задачи сохраняются', () => {
  const items = [true, false, false, true, true, true, true].map((done,id) => ({id, quest:{done}}));
  const visible = monthTasks(items, true);
  assert.deepEqual(visible.map(i => i.id), [1,2]);
  assert.deepEqual(monthTasks(items, false).map(i => i.id), [1,2,0,3,4,5,6]);
  const first = (n: number) => monthLayout([n,...Array(34).fill(1)], 610).rows[0];
  assert.ok(first(visible.length).size < first(items.length).size);
  assert.equal(items[0].id, 0);
});
