import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';

const dir = 'work/task-window';
const fixture = dir + '/android-tab-grid';
const origin = 'http://127.0.0.1:5198';
await mkdir(dir, { recursive: true });
await writeFile(fixture + '.html', '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script type="module" src="/' + fixture + '.tsx"></script>');
await writeFile(fixture + '.tsx', `
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { installDatePicker } from '../../src/datePicker';
installDatePicker();
import TaskWindow from '../../src/components/TaskWindow';
import { initialState } from '../../src/game';
import '../../src/styles.css';
function Case() {
  const [state, set] = useState(initialState);
  const draft = new URLSearchParams(location.search).has('draft');
  return <div className={draft ? 'task-editor-draft' : ''}><TaskWindow state={state} taskId="english-1" today="2026-12-25" onChange={set} onClose={()=>{}} notify={()=>{}} draftMode={draft} onDraftText={draft ? ()=>{} : undefined} submitLabel={draft ? 'Создать задачу' : undefined}/></div>;
}
createRoot(document.getElementById('root')!).render(<Case/>);
`);
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5198', '--strictPort'], { stdio: 'ignore', env: { ...process.env, VITE_ANDROID_APP: 'true' } });
let browser;
try {
  let ready = false;
  for (const until = Date.now() + 30000; Date.now() < until;) {
    try { ready = (await fetch(origin, { signal: AbortSignal.timeout(1000) })).ok; } catch { /* wait for Vite */ }
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'Android test server started');
  browser = await chromium.launch({ executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  for (const draft of [true, false]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await page.goto(origin + '/' + fixture + '.html' + (draft ? '?draft=1' : ''));
    const editor = page.locator('.twin-android');
    const tabs = editor.getByRole('tablist', { name: 'Разделы задачи' });
    await tabs.waitFor();
    assert.ok(await tabs.evaluate(el => {
      const root = el.closest(".twin");
      const title = root.querySelector('textarea[aria-label="Название задачи"]');
      return !!(el.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING);
    }), "Android tabs precede the task title");
    const logo = editor.locator('.twin-toolbar img.twin-brand-logo');
    await logo.waitFor();
    assert.ok(await logo.evaluate(img => img.decode().then(() => img.naturalWidth > 0 && /brand\/emblem-.*\/logo-96\.png$/.test(img.getAttribute("src")))), "official app logo loaded");
    if (draft) assert.equal(await tabs.getByRole("tab", { name: "Главное", exact: true }).getAttribute("aria-selected"), "true");
    else await tabs.getByRole("tab", { name: "Главное", exact: true }).click();
    await editor.getByRole('button',{name:'Промежуток'}).tap({timeout:6000});
    for (const label of ['Дата начала','Дата окончания']) {
      const field = editor.getByRole('button',{name:label,exact:true});
      const before = await field.textContent({timeout:5000});
      await field.tap({timeout:5000});
      const picker = page.locator('dialog.pyl-date[open]');
      await picker.getByText('Завтра').tap({timeout:5000});
      if (label === 'Дата начала') {
        const selected = await picker.locator('.pd-grid .pd-on').getAttribute('aria-label');
        await picker.getByText('Готово').tap();
        assert.equal(await field.textContent(), selected.split('-').reverse().join('.'));
      } else {
        await picker.getByText('Отмена').tap();
        assert.equal(await field.textContent(),before);
      }
      assert.equal(await picker.count(),0);
    }
    // Dynamic date inputs elsewhere in forms use the same dialog on touch.
    await page.evaluate(()=>{
      const sample = document.createElement('input');
      sample.type='date';
      sample.id='touch-day';
      sample.value='2028-02-01';
      sample.required=true;
      sample.style.cssText='position:fixed;top:10px;left:10px;z-index:2147483647;background:white';
      document.body.append(sample);
    });
    const sample = page.locator('#touch-day');
    await sample.tap({timeout:5000});
    const calendar = page.locator('dialog.pyl-date[open]');
    assert.ok(await calendar.getByLabel('Убрать дату').isDisabled({timeout:5000}));
    await calendar.locator('[aria-label="2028-02-29"]').tap();
    await calendar.getByText('Готово').tap();
    assert.equal(await sample.inputValue(),'2028-02-29');
    await sample.evaluate(el=>el.remove());
    const cover = editor.locator('.twin-cover');
    const summary = editor.locator('.twin-android-summary');
    const description = editor.locator('.twin-android-description');
    const relations = editor.locator('.twin-android-relations');
    await cover.waitFor();
    await summary.waitFor();
    await description.waitFor();
    await relations.waitFor();
    assert.ok(await tabs.evaluate(el => {
      const root = el.closest(".twin");
      const sequence = [el, root.querySelector('textarea[aria-label="Название задачи"]'),
        root.querySelector('.twin-android-summary'), root.querySelector('.twin-android-description'),
        root.querySelector('.twin-android-relations')];
      return sequence.every((node, i) => i === 0 || !!(sequence[i-1].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING));
    }), "Android main order: tabs, name, summary, description, relations");
    assert.equal(await relations.locator('select').count(), 3);
    assert.equal(await tabs.locator('.twin-task-tab-image').count(), 5);
    await tabs.locator('.twin-task-tab-image').evaluateAll(images => Promise.all(images.map(image => image.decode())));
    assert.equal(await tabs.locator('[aria-label="Фокус"] .twin-task-tab-image').count(), 1);
    assert.equal(await editor.getByText(/TickTick/i).count(), 0);
    const expectedOrder = ['Главное', 'Чек-листы', 'Фокус', 'Файлы', 'Ещё'];
    assert.deepEqual(await tabs.getByRole('tab').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label'))), expectedOrder);
    for (const width of [320, 360, 390, 412, 844]) {
      await page.setViewportSize({ width, height: width === 844 ? 412 : 844 });
      const layout = await tabs.evaluate(el => {
        const titleBox = el.closest(".twin").querySelector("textarea[aria-label='Название задачи']").getBoundingClientRect();
        if (el.getBoundingClientRect().bottom > titleBox.top + 1) return { invalid: true, reason: "menu overlaps task name" };
        const rows = new Map();
        for (const button of el.querySelectorAll('button')) {
          const box = button.getBoundingClientRect();
          const y = Math.round(box.top);
          rows.set(y, (rows.get(y) || 0) + 1);
          const label = button.querySelector(".twin-tab-label");
          if (box.height < 44 || box.width < 40 || !label || label.scrollWidth > label.clientWidth + 1 || getComputedStyle(label).whiteSpace !== "nowrap" || getComputedStyle(label).textAlign !== "center") return { invalid: true, label: label?.textContent, width: box.width, height: box.height, labelWidth: label?.clientWidth, scrollWidth: label?.scrollWidth, whiteSpace: label && getComputedStyle(label).whiteSpace, textAlign: label && getComputedStyle(label).textAlign, navWidth: el.clientWidth };
        }
        return { rows: [...rows.values()], overflow: el.scrollWidth > el.clientWidth + 1 };
      });
      assert.equal(layout.overflow, false, 'tabs layout at ' + width + ': ' + JSON.stringify(layout));
      assert.ok(layout.rows.length <= 2 && layout.rows.reduce((sum, n) => sum + n, 0) === expectedOrder.length, 'compact tab layout at ' + width);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    for (const title of expectedOrder) {
      const tab = tabs.getByRole('tab', { name: title, exact: true });
      await tab.click();
      assert.equal(await tab.getAttribute('aria-selected'), 'true');

      assert.equal(await cover.count(), title === 'Главное' || title === 'Файлы' ? 1 : 0, 'cover on main and files: ' + title);
      assert.equal(await summary.count(), title === 'Главное' ? 1 : 0, 'summary only on main: ' + title);
      assert.equal(await description.count(), title === 'Главное' ? 1 : 0, 'description only on main: ' + title);
      assert.equal(await relations.count(), title === 'Главное' ? 1 : 0, 'relations only on main: ' + title);
      if (title === 'Чек-листы') assert.equal(await editor.locator('.twin-android-checklist-head').count(), 1, 'checklist progress panel');
      if (title === 'Фокус') {
        await editor.locator('.focus-android-dial').waitFor();
        assert.equal(await editor.locator('.focus-android-dial img.brand-logo').count(), 1, 'branded focus target');
      }
      if (title === 'Файлы') assert.equal(await editor.locator('.twin-android-files-heading').count(), 1, 'files heading');
      if (title === 'Ещё') {
        const moreLabels = await editor.getByRole('menuitem').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')));
        assert.deepEqual(moreLabels, ['Описание', 'Заметки', 'История', 'Место', 'Теги', 'Люди', 'Награда', 'Комментарии', 'Связи', 'Повторение', 'Пользовательские поля', 'Архив', 'Дублировать']);
        assert.equal(await editor.locator('.twin-more-icon').count(), 13, 'approved colorful More icons');
      }
    }
    await tabs.screenshot({ path: dir + '/android-tabs-' + (draft ? 'create' : 'edit') + '.png' });
    await context.close();
  }
} finally {
  await browser?.close();
  server.kill();
  await Promise.all([rm(fixture + '.html', { force: true }), rm(fixture + '.tsx', { force: true })]);
}
