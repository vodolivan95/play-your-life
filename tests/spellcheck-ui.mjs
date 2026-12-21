import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

await mkdir('work', { recursive: true });
execFileSync(process.execPath, ['scripts/build-spell-dictionaries.mjs'], { stdio: 'inherit' });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5178', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
let browser;

async function replaceWord(page, field, word, expected, diagnostics) {
  const fieldId = `spellcheck-test-${expected}`;
  await field.evaluate((element, id) => { element.id = id; }, fieldId);
  if (diagnostics.view) await field.evaluate(el => {
    el.style.height = '46px';
    el.style.padding = '0 16px';
  });
  await field.focus();
  await field.fill(word);
  assert.equal(await field.inputValue(), word, 'Ввод должен сохраняться в поле до ответа проверки орфографии');
  try {
    await page.waitForFunction(value => Array.from(document.querySelectorAll('.spellcheck-error-word')).some(node => node.textContent === value), word, { timeout: 30000 });
  } catch (error) {
    console.error('Spellcheck diagnostics:', await page.evaluate(() => ({ url: location.href, body: document.body.innerText, fields: Array.from(document.querySelectorAll('input,textarea')).map(el => ({ tag: el.tagName, type: el.type, spellcheck: el.getAttribute('spellcheck'), active: el === document.activeElement, color: getComputedStyle(el).color, value: el.value })), overlay: Boolean(document.querySelector('.spellcheck-mirror')), popup: document.querySelector('.spellcheck-popover')?.textContent, workerError: document.documentElement.dataset.spellcheckError })), 'field events:', diagnostics.fieldEvents, 'page/worker errors:', diagnostics.errors, 'worker and dictionary requests:', diagnostics.responses);
    throw error;
  }
  const style = await field.evaluate(el => {
    const css = getComputedStyle(el);
    return [css.cursor, css.color, css.caretColor, css.webkitTextFillColor];
  });
  assert.equal(style[0], 'text');
  assert.equal(style[1], style[2]);
  assert.ok(style.slice(1).every(color => color !== 'rgba(0, 0, 0, 0)'));
  const underline = page.locator('.spellcheck-error-word').filter({ hasText: word }).first();
  const underlineStyle = await underline.evaluate(node => ({ style: getComputedStyle(node).textDecorationStyle, color: getComputedStyle(node).textDecorationColor }));
  assert.equal(underlineStyle.style, 'wavy', 'Ошибочное слово должно подчёркиваться волнистой линией');
  assert.equal(underlineStyle.color, 'rgb(220, 38, 38)', 'Подчёркивание должно быть красным');
  assert.equal(await field.inputValue(), word, 'Подсветка не должна менять исходный текст до выбора замены');
  const [fieldBox, overlayBox] = await Promise.all([field.boundingBox(), page.locator('.spellcheck-mirror').boundingBox()]);
  assert.ok(fieldBox && overlayBox, 'Поле и mirror overlay должны быть видимы');
  for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(fieldBox[key] - overlayBox[key]) < 2, `Overlay должен совпадать с полем (${key})`);
  if (diagnostics.view) {
    const mark = await underline.boundingBox();
    assert.ok(mark && Math.abs(mark.y + mark.height / 2 - fieldBox.y - fieldBox.height / 2) <= 2,
      'Подчёркнутое слово центрировано в высоком однострочном поле');
  }
  if (diagnostics.view && word === 'projct') await page.screenshot({ path: `work/spellcheck-${diagnostics.view}.png` });
  await field.evaluate((element, value) => {
    const start = element.value.indexOf(value) + Math.max(1, value.length - 1);
    element.setSelectionRange(start, start);
    const rect = element.getBoundingClientRect();
    element.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: rect.left + 20, clientY: rect.top + 12 }));
  }, word);
  const suggestion = page.locator('.spellcheck-suggestion').filter({ hasText: new RegExp(`^${expected}$`) });
  await suggestion.waitFor({ timeout: 15000 });
  await suggestion.click();
  await page.waitForFunction(({ id, value }) => document.getElementById(id)?.value === value, { id: fieldId, value: expected });
  assert.equal(await field.inputValue(), expected, 'Выбранная замена должна сохраниться в поле');
}

try {
  let output = '';
  server.stdout.on('data', chunk => { output += String(chunk); });
  server.stderr.on('data', chunk => { output += String(chunk); });
  const deadline = Date.now() + 30000;
  let ready = false;
  while (Date.now() < deadline && server.exitCode === null) {
    try {
      const response = await fetch('http://127.0.0.1:5178/tests/fixtures/spellcheck.html', { signal: AbortSignal.timeout(1000) });
      if (response.ok) { ready = true; break; }
    } catch { /* Vite is still starting. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, `Vite не запустился: ${output}`);
  browser = await chromium.launch({ executablePath: process.env.LIFEGAME_CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  for (const mobile of [false, true]) {
    const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 } });
    const page = await context.newPage();
    const errors = [];
    const responses = [];
    const fieldEvents = [];
    await page.exposeFunction('recordSpellcheckEvent', event => fieldEvents.push(event));
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });
    page.on('requestfailed', request => { if (request.url().startsWith('http://127.0.0.1:5178/')) errors.push(`request failed: ${request.url()} ${request.failure()?.errorText}`); });
    page.on('response', response => { if (/spellcheck|worker/i.test(response.url())) responses.push(`${response.status()} ${response.url()}`); });
    page.on('worker', worker => responses.push(`worker started: ${worker.url()}`));
    await page.goto('http://127.0.0.1:5178/tests/fixtures/spellcheck.html');
    await page.evaluate(() => {
      for (const type of ['focusin', 'focusout', 'input', 'change']) document.addEventListener(type, event => {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
          void window.recordSpellcheckEvent({ type, value: event.target.value, active: document.activeElement === event.target, time: performance.now() });
        }
      }, true);
    });
    await replaceWord(page, page.getByLabel('Название задачи'), 'projct', 'project', { errors, responses, fieldEvents, view: mobile ? 'mobile' : 'desktop' });
    await replaceWord(page, page.getByLabel('Комментарий'), 'превет', 'привет', { errors, responses });
    const comment = page.getByLabel('Комментарий');
    await comment.focus();
    const measurements = await comment.evaluate(el => {
      const original = el.getBoundingClientRect.bind(el);
      let reads = 0;
      el.getBoundingClientRect = () => { reads++; return original(); };
      for (let i=0; i<80; i++) {
        el.setRangeText('а', el.value.length, el.value.length, 'end');
        el.dispatchEvent(new InputEvent('input', { bubbles:true, data:'а' }));
      }
      delete el.getBoundingClientRect;
      return reads;
    });
    assert.equal(measurements, 0, 'Нет синхронных измерений орфографии на каждый символ');
    assert.equal(await comment.inputValue(), 'привет' + 'а'.repeat(80));
    await comment.dispatchEvent('compositionstart');
    await comment.fill('превет');
    await page.waitForTimeout(450);
    assert.equal(await page.locator('.spellcheck-mirror:visible').count(), 0);
    await comment.dispatchEvent('compositionend');
    await page.locator('.spellcheck-mirror:visible .spellcheck-error-word').filter({ hasText: 'превет' }).waitFor();
    await page.evaluate(() => {
      const search = document.createElement('input');
      search.type = 'search';
      search.style.cssText = 'background:#071021;color:white';
      document.body.append(search);
      search.focus();
    });
    await page.keyboard.insertText('проект');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.insertText('с');
    assert.equal(await page.locator('input[type=search]').inputValue(), 'проекст');
    assert.equal(await page.locator('input[type=search]').evaluate(el => getComputedStyle(el).caretColor), 'rgb(255, 255, 255)');
    assert.deepEqual(errors, [], `Ошибки браузера на ${mobile ? 'телефоне' : 'desktop'}`);
    await context.close();
  }
  console.log('Кастомная spellcheck проверена на desktop и phone: RU/EN ошибки подчёркнуты красным, замены применяются к React-controlled input/textarea.');
} finally {
  await browser?.close();
  server.kill();
}
