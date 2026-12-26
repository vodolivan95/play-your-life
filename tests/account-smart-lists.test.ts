import test from 'node:test';
import assert from 'node:assert/strict';
import { accountSmartFilters, isAccountSmartLists, removeAccountSmartList, saveAccountSmartList } from '../src/accountSmartLists.ts';
import { newAccountGame } from '../src/accountGame.ts';
import { backupText, restoreBackup } from '../src/backup.ts';
import { initialList } from '../src/smartTasks.ts';
import { mergeStates } from '../src/stateMerge.ts';
import { pendingAccountRecords } from '../src/accountDiff.ts';

test('общий список не включает текущий поиск, сортировку и группировку без явного выбора', () => {
  const view = { ...initialList, period: 'week', query: 'временная фраза', sort: 'deadline', flat: true };
  const shared = accountSmartFilters(view, false);
  assert.equal(shared.period, 'week');
  assert.equal(Object.hasOwn(shared, 'query'), false);
  assert.equal(Object.hasOwn(shared, 'sort'), false);
  assert.equal(Object.hasOwn(shared, 'flat'), false);
  const opted = accountSmartFilters(view, true);
  assert.equal(opted.query, 'временная фраза');
  assert.equal(Object.hasOwn(opted, 'sort'), false);
  assert.equal(view.query, 'временная фраза');
  assert.equal(view.flat, true);
});

test('старое состояние не мигрируется принудительно; явная запись, переименование и удаление проходят резервную копию', () => {
  const baseline = restoreBackup(backupText(newAccountGame('Проверка')));
  assert.equal(baseline.accountSmartListsV1, undefined);
  const created = saveAccountSmartList(baseline, { id: 'list-1', name: 'На неделю', filters: accountSmartFilters(initialList, false) }, false);
  assert.equal(created.accountSmartListsV1?.length, 1);
  assert.equal(pendingAccountRecords(created, baseline)[0]?.collection, 'accountSmartListsV1');
  const rename = saveAccountSmartList(created, { ...created.accountSmartListsV1![0], name: 'На выходные' }, true);
  assert.deepEqual(restoreBackup(backupText(rename)).accountSmartListsV1, rename.accountSmartListsV1);
  assert.equal(rename.accountSmartListsV1?.[0].id, 'list-1');
  assert.deepEqual(removeAccountSmartList(rename, 'list-1').accountSmartListsV1, []);
  assert.equal(removeAccountSmartList(rename, 'missing'), rename);
  const duplicate = saveAccountSmartList(rename, { ...rename.accountSmartListsV1![0], id: 'other', name: 'НА ВЫХОДНЫЕ' }, false);
  assert.equal(duplicate, rename);
  assert.equal(isAccountSmartLists([{ ...rename.accountSmartListsV1![0], filters: { ...rename.accountSmartListsV1![0].filters, flat: true } }]), false);
});

test('отдельно добавленные списки сливаются по устойчивым ID без изменения задач', () => {
  const base = newAccountGame('Два клиента');
  const mobile = saveAccountSmartList(base, { id: 'phone', name: 'Мобильный', filters: accountSmartFilters(initialList, false) }, false);
  const web = saveAccountSmartList(base, { id: 'web', name: 'Веб', filters: accountSmartFilters(initialList, false) }, false);
  const merged = mergeStates(base, mobile, web);
  assert.deepEqual(merged.accountSmartListsV1?.map(row => row.id).sort(), ['phone', 'web']);
  assert.deepEqual(merged.quests, base.quests);
});
