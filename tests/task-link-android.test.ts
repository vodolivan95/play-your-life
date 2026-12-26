import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { androidTaskPackage, nativeTaskIntentHref, publicTaskBase, publicTaskOrigin } from '../src/nativeTaskLink.ts';
import { taskRoute, taskShareUrl } from '../src/taskRoutes.ts';

test('явный Android Intent направлен только в основной пакет, с чистой HTTPS-ссылкой', () => {
  const id = 'Exact.Task_1~';
  const href = nativeTaskIntentHref('#'+taskRoute(id), publicTaskOrigin, publicTaskBase, 'Chrome on Android', false);
  assert.equal(href, `intent://task/open/${id}#Intent;scheme=pyl-task;package=${androidTaskPackage};S.browser_fallback_url=${encodeURIComponent(taskShareUrl(id,publicTaskOrigin,publicTaskBase))};end`);
  assert.equal(taskShareUrl(id,publicTaskOrigin,publicTaskBase), publicTaskOrigin + publicTaskBase + '#' + taskRoute(id));
});

test('нет кнопки в Android WebView, другом браузере, непубличном пути или для небезопасного ID', () => {
  const invoke = (hash: string, origin = publicTaskOrigin, path = publicTaskBase, agent = 'Android', native = false) =>
    nativeTaskIntentHref(hash,origin,path,agent,native);
  assert.equal(invoke('#/tasks/id', publicTaskOrigin, publicTaskBase, 'Android', true),null);
  assert.equal(invoke('#/tasks/id', publicTaskOrigin, publicTaskBase, 'Desktop'),null);
  assert.equal(invoke('#/tasks/id', 'https://other.invalid'),null);
  assert.equal(invoke('#/tasks/id', publicTaskOrigin, '/elsewhere'),null);
  for (const hash of ['#profile','#/tasks/','#/tasks/id%2Fchild','#/tasks/id%0A','#/tasks/id%3Baction%3Dopen','#/tasks/%', '#/tasks/' + 'a'.repeat(129)]) {
    assert.equal(invoke(hash),null);
  }
});

test('манифест и холодный/теплый вход Android используют отдельный VIEW без extras или действий', () => {
  const read = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const gradle = read('android/app/build.gradle.kts');
  assert.match(gradle, /applicationId = "life\.playyourlife\.android"/);
  assert.equal(androidTaskPackage,'life.playyourlife.android');
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  const view = (manifest.match(/<intent-filter>[\s\S]*?<\/intent-filter>/g) ?? []).find(value => value.includes('android.intent.action.VIEW'));
  assert.ok(view?.includes('android.intent.category.BROWSABLE'));
  assert.ok(view?.includes('android:scheme="pyl-task" android:host="task" android:pathPrefix="/open/"'));
  assert.doesNotMatch(view!, /ACTION_SEND|android\.intent\.action\.SEND|android:autoVerify/);
  const activity = read('android/app/src/main/java/life/playyourlife/android/MainActivity.java');
  const cold = activity.slice(activity.indexOf('if (Intent.ACTION_VIEW.equals(launch'), activity.indexOf('pendingShare = saved == null ? readShare(launch)'));
  const warm = activity.slice(activity.indexOf('if (Intent.ACTION_VIEW.equals(intent'), activity.indexOf('setIntent(intent);'));
  for (const branch of [cold,warm]) {
    assert.match(branch,/TaskLinkRoute\.fromViewData/);
    assert.match(branch,/return;/);
    assert.doesNotMatch(branch,/get\w*Extra|TaskScheduler|readShare/);
  }
  assert.match(warm,/web\.loadUrl\(target\)/);
  assert.match(warm,/new Event\('hashchange'\)/);
  assert.match(cold,/saved == null/);
});
