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
  assert.equal(isAccountSmartLists([{ ...rename.accountSmartListsV1![0], filters: { ...rename.accountSmartListsV1![0].filters, source: false } }]), false);
});

test('отдельно добавленные списки сливаются по устойчивым ID без изменения задач', () => {
  const base = newAccountGame('Два клиента');
  const mobile = saveAccountSmartList(base, { id: 'phone', name: 'Мобильный', filters: accountSmartFilters(initialList, false) }, false);
  const web = saveAccountSmartList(base, { id: 'web', name: 'Веб', filters: accountSmartFilters(initialList, false) }, false);
  const merged = mergeStates(base, mobile, web);
  assert.deepEqual(merged.accountSmartListsV1?.map(row => row.id).sort(), ['phone', 'web']);
  assert.deepEqual(merged.quests, base.quests);
});

test('конкурентные одинаковые имена и превышение локального лимита не портят аккаунт', () => {
  const baseline = newAccountGame('Лимит');
  const filters = accountSmartFilters(initialList, false);
  const base = { ...baseline, accountSmartListsV1: Array.from({ length: 19 }, (_, i) => ({ id: 'list-' + i, name: 'Список ' + i, filters })) };
  const mobile = saveAccountSmartList(base, { id: 'phone', name: 'Одинаковый', filters }, false);
  const web = saveAccountSmartList(base, { id: 'web', name: 'ОДИНАКОВЫЙ', filters }, false);
  const merged = mergeStates(base, mobile, web);
  assert.equal(restoreBackup(backupText(merged)).accountSmartListsV1?.length, 21);
  assert.equal(saveAccountSmartList(merged, { id: 'next', name: 'Новый', filters }, false), merged);
  assert.equal(saveAccountSmartList(merged, { ...merged.accountSmartListsV1!.find(row => row.id === 'phone')!, filters: { ...filters, period: 'today' } }, true).accountSmartListsV1?.find(row => row.id === 'phone')?.filters.period, 'today');
});

test('незнакомые будущие поля сохраняются в аккаунте и не влияют на применяемые фильтры', () => {
  const filters = { ...accountSmartFilters(initialList, false), futureFlag: true, query: 'вчера', flat: true };
  const row = { id: 'future', name: 'Будущее', filters, futureOption: true };
  const base = restoreBackup(backupText({ ...newAccountGame('Флаги'), accountSmartListsV1: [row] }));
  assert.deepEqual(base.accountSmartListsV1?.[0], row);
  const updated = saveAccountSmartList(base, { id: row.id, name: row.name, filters: accountSmartFilters(initialList, false) }, true);
  assert.deepEqual(updated.accountSmartListsV1?.[0], { ...row, filters: { ...accountSmartFilters(initialList, false), futureFlag: true, flat: true } });
  assert.equal(Object.hasOwn(accountSmartFilters(filters, true), 'futureFlag'), false);
  assert.equal(Object.hasOwn(accountSmartFilters(filters, true), 'flat'), false);
});

test('несовместимые данные списка не отвергают резервную копию аккаунта и не портят очередь задач', () => {
  const malformed = { unsupported: true };
  const expected = newAccountGame('Локальные задачи');
  const raw = { ...expected, accountSmartListsV1: malformed } as unknown as typeof expected;
  const decoded = restoreBackup(backupText(raw));
  assert.deepEqual(decoded.accountSmartListsV1, malformed);
  assert.deepEqual(decoded.quests, expected.quests);
  assert.deepEqual(pendingAccountRecords(decoded, expected), []);
  assert.equal(saveAccountSmartList(decoded, { id: 'list', name: 'Неделя', filters: accountSmartFilters(initialList, false) }, false), decoded);
  assert.equal(removeAccountSmartList(decoded, 'list'), decoded);
});
