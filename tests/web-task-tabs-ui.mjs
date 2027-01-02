import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';

const dir = 'work/task-window';
const fixture = dir + '/web-unified-editor';
const origin = 'http://127.0.0.1:5199';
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
  return <TaskWindow state={state} taskId="english-1" today="2026-12-25" onChange={set} onClose={()=>{}} notify={()=>{}}/>;
}
createRoot(document.getElementById('root')).render(<Case/>);
`);
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5199', '--strictPort'], { stdio: 'ignore', env: { ...process.env } });
let browser;
try {
  let ready = false;
  for (const until = Date.now() + 30000; Date.now() < until;) {
    try { ready = (await fetch(origin, { signal: AbortSignal.timeout(1000) })).ok; } catch { /* wait for Vite */ }
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'Web test server started');
  browser = await chromium.launch({ executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600 });
    const page = await context.newPage();
    await page.goto(origin + '/' + fixture + '.html');
    const editor = page.locator('.twin');
    const tabs = editor.getByRole('tablist', { name: 'Разделы задачи' });
    await tabs.waitFor();
    assert.ok(await editor.evaluate(el => el.classList.contains('twin-android')), 'website uses the approved unified task editor');
    assert.equal(await editor.locator('.twin-toolbar img.twin-brand-logo').count(), 1, 'website shows the Play Your Life logo');
    assert.equal(await tabs.locator('.twin-task-tab-image').count(), 5, 'website uses the approved colorful tab icons');
    assert.deepEqual(await tabs.getByRole('tab').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label'))), ['Главное', 'Чек-листы', 'Фокус', 'Файлы', 'Ещё']);
    await editor.locator('.twin-android-summary').waitFor();
    await editor.locator('.twin-android-description').waitFor();
    await editor.locator('.twin-android-relations').waitFor();
    await tabs.getByRole('tab', { name: 'Фокус', exact: true }).click();
    await editor.locator('.focus-android-dial').waitFor();
    assert.equal(await editor.locator('.focus-android-target').count(), 1, 'website uses the branded focus timer');
    await tabs.getByRole('tab', { name: 'Ещё', exact: true }).click();
    assert.equal(await tabs.locator('.twin-more-icon').count(), 13, 'website keeps every approved additional section');
    await context.close();
  }
  console.log('PASS: unified approved task editor is used on the website at desktop and mobile widths.');
} finally {
  await browser?.close();
  server.kill();
  await Promise.all([rm(fixture + '.html', { force: true }), rm(fixture + '.tsx', { force: true })]);
}
