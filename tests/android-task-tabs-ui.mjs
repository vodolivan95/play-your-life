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
      const project = root.querySelector('select[aria-label="Проект"]');
      return !!(title.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        !!(project.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    }), "Android tabs follow task name and project selector");
    const logo = editor.locator('.twin-toolbar img.twin-brand-logo');
    await logo.waitFor();
    assert.ok(await logo.evaluate(img => img.decode().then(() => img.naturalWidth > 0 && /brand\/emblem-.*\/logo-96\.png$/.test(img.getAttribute("src")))), "official app logo loaded");
    assert.equal(await tabs.getByRole("tab", { name: "Задача", exact: true }).getAttribute("aria-selected"), "true");
    await editor.locator(".task-location summary").click();
    const cover = editor.locator('.twin-cover');
    const sphere = editor.getByRole('region', { name: 'Выбор сферы задачи' });
    await cover.waitFor();
    await sphere.waitFor();
    assert.equal(await sphere.getByRole('button').count(), 12);
    await editor.locator(".task-location summary").click();
    const expectedOrder = ['Задача', 'План', 'Фокус', 'Ещё'];
    assert.deepEqual(await tabs.getByRole('tab').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label'))), expectedOrder);
    for (const width of [320, 360, 390, 412, 844]) {
      await page.setViewportSize({ width, height: width === 844 ? 412 : 844 });
      const layout = await tabs.evaluate(el => {
        const titleBox = el.closest(".twin").querySelector("textarea[aria-label='Название задачи']").getBoundingClientRect();
        if (titleBox.bottom > el.getBoundingClientRect().top + 1) return { invalid: true, reason: "menu overlaps task name" };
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
      assert.deepEqual(layout, { rows: [4], overflow: false }, '4 glass tabs at ' + width);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    for (const title of expectedOrder) {
      const tab = tabs.getByRole('tab', { name: title, exact: true });
      await tab.click();
      assert.equal(await tab.getAttribute('aria-selected'), 'true');
      assert.equal(await editor.getAttribute('data-mobile-tab'), title);
      assert.equal(await cover.count(), title === "Задача" ? 1 : 0);
      assert.equal(await editor.locator(".twin-sphere-picker").count(), title === "Задача" ? 1 : 0);
      assert.equal(await editor.locator(".twin-mobile-checklist").isVisible(), title === "Задача");
      assert.equal(await editor.locator(".twin-mobile-planning").isVisible(), title === "План");
      assert.equal(await editor.locator(".twin-mobile-focus").isVisible(), title === "Фокус");
      assert.equal(await editor.locator(".twin-mobile-tags").isVisible(), title === "Ещё");
    }
    assert.equal(await tabs.locator(".task-glass-icon svg").count(), 4);
    await tabs.getByRole("tab", {name:"Задача"}).click();
    await editor.locator(".task-plan-link").click();
    assert.equal(await editor.getAttribute("data-mobile-tab"), "План");
    await tabs.getByRole("tab", {name:"Задача"}).click();
    for (const name of [/Файлы/, /Заметки/]) {
      const button = editor.locator(".task-materials").getByRole("button", {name});
      await button.click();
      assert.equal(await button.getAttribute("aria-pressed"), "true");
      await button.click();
      assert.equal(await button.getAttribute("aria-pressed"), "false");
    }
    assert.equal(await editor.getByText(/TickTick/i).count(), 0);
    await tabs.screenshot({ path: dir + '/android-tabs-' + (draft ? 'create' : 'edit') + '.png' });
    await context.close();
  }
} finally {
  await browser?.close();
  server.kill();
  await Promise.all([rm(fixture + '.html', { force: true }), rm(fixture + '.tsx', { force: true })]);
}
