// Automatic checks for Quill for Windows. They start the real app, type, format, save
// and reopen files in every format, run the proofreader, try the clunky-sentence ideas
// against a pretend Gemini server, print, and take screenshots.
//
// QUILL_SHELL=tauri QUILL_EXE=...\Quill.exe   the installed Windows app (WebView2, through its debugging port)
// otherwise                                   the developer shell (Electron) on any computer
// QUILL_GECTOR_DIR=...                        the proofreader's files (the real model, or the small stand-in)
// QUILL_REAL_MODEL=1                          expect the real GECToR's answers
const { test, expect, _electron: electron, chromium } = require('@playwright/test');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SHOTS = path.join(ROOT, 'test-results', 'screenshots');
const FILES = path.join(ROOT, 'test-results', 'files');
const FX = path.join(__dirname, 'fixtures');
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(FILES, { recursive: true });
const TAURI = process.env.QUILL_SHELL === 'tauri';
const REAL = !!process.env.QUILL_REAL_MODEL;
const HAS_MODEL = !!process.env.QUILL_GECTOR_DIR || TAURI;

// A pretend Gemini: the first model is busy (503), the next one answers.
const calls = [];
function startMock() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const model = (/models\/([^:/]+):/.exec(req.url) || [])[1];
        calls.push({ model, key: req.headers['x-goog-api-key'] });
        const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
        if (req.headers['x-goog-api-key'] !== 'test-key') return send(400, { error: { message: 'API key not valid. Please pass a valid API key.' } });
        if (model === 'gemini-3.5-flash-lite') return send(503, { error: { message: 'The model is overloaded. Please try again later.' } });
        const listing = JSON.parse(JSON.parse(body).contents[0].parts[0].text.replace(/^Sentences:\n/, ''));
        const out = [];
        for (const { id, sentence } of listing) {
          if (sentence.startsWith('The rain, which')) {
            out.push({ id, why: 'The clauses pile up before the verb.', alternatives: [
              'The rain fell all night on the grey roofs, which had been mended in spring by the men from the village.',
              'All night the rain fell on the gray roofs the village men had mended in spring.',
            ] });
          }
          if (sentence.includes('\u201cStop,\u201d')) {
            out.push({ id, why: 'Too many words.', alternatives: ['She told him to stop, looking out at the yard.'] });
          }
        }
        send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] });
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// ---------------------------------------------------------------- starting the app

let server, win, harness;

async function startElectron(env) {
  const app = await electron.launch({ args: [ROOT], env });
  const page = await app.firstWindow();
  return {
    page,
    newWindow: (action) => Promise.all([app.waitForEvent('window'), action()]).then(([w]) => w),
    stop: () => app.evaluate(({ app: a }) => a.exit(0)).catch(() => {}),
    printPdf: async () => Buffer.from(await app.evaluate(async ({ BrowserWindow }) =>
      (await BrowserWindow.getAllWindows()[0].webContents.printToPDF({ preferCSSPageSize: true })).toString('base64')), 'base64'),
  };
}

async function startTauri(env) {
  const port = 9300 + Math.floor(Math.random() * 500);
  env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = `--remote-debugging-port=${port}`;
  try { require('child_process').execSync('taskkill /IM quill.exe /F', { stdio: 'ignore' }); } catch (e) { /* none running */ }
  const proc = spawn(process.env.QUILL_EXE, [], { env, stdio: 'ignore' });
  let exited = null;
  proc.on('exit', (code) => { exited = code; });
  let browser;
  for (let i = 0; i < 120 && !browser; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); } catch (e) { /* not up yet */ }
  }
  if (!browser) throw new Error(`Quill did not open its debugging port (${exited === null ? 'still running' : 'exited with ' + exited})`);
  const context = browser.contexts()[0];
  let page = context.pages()[0];
  for (let i = 0; i < 40 && !page; i++) { await new Promise((r) => setTimeout(r, 250)); page = context.pages()[0]; }
  return {
    page,
    newWindow: (action) => Promise.all([context.waitForEvent('page'), action()]).then(([w]) => w),
    stop: async () => { try { await browser.close(); } catch (e) { /* gone */ } proc.kill(); },
    printPdf: async () => {
      const cdp = await page.context().newCDPSession(page);
      const { data } = await cdp.send('Page.printToPDF', { preferCSSPageSize: true, printBackground: false });
      return Buffer.from(data, 'base64');
    },
  };
}

test.beforeAll(async () => {
  server = await startMock();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'quill-test-'));
  const env = Object.assign({}, process.env, {
    QUILL_TEST: '1', QUILL_USER_DATA: userData,
    QUILL_GEMINI_URL: `http://127.0.0.1:${server.address().port}/v1beta/models/%s:generateContent`,
  });
  harness = TAURI ? await startTauri(env) : await startElectron(env);
  win = harness.page;
  await win.waitForFunction(() => window.quillReady === true, null, { timeout: 60000 });
});

test.afterAll(async () => {
  if (harness) await harness.stop();
  if (server) server.close();
});

const editorText = () => win.evaluate(() => document.getElementById('editor').innerText);
const setDoc = (blocks) => win.evaluate((b) => window.quillTest.setContent(b), blocks);
const para = (text) => ({ kind: 'p', runs: [{ text }] });

// ---------------------------------------------------------------- the checks

test('typing and formatting', async () => {
  await win.click('#editor');
  await win.keyboard.type('My Story');
  await win.keyboard.press('Enter');
  await win.keyboard.type('It was a quiet morning in the valley');
  expect(await editorText()).toContain('It was a quiet morning');
  await win.keyboard.press('Control+Home');
  await win.keyboard.press('Control+Shift+T');
  expect(await win.locator('#editor h1').innerText()).toBe('My Story');
  await win.keyboard.press('Control+End');
  await win.keyboard.press('Shift+Home');
  await win.keyboard.press('Control+B');
  expect(await win.evaluate(() => window.quillTest.currentBlocks()[1].runs.every((r) => r.b))).toBe(true);
  await win.keyboard.press('Control+B');
  expect(await win.evaluate(() => window.quillTest.currentBlocks()[1].runs.every((r) => !r.b))).toBe(true);
  // F5 must never reload the page and lose the writing
  await win.keyboard.press('F5');
  await win.waitForTimeout(300);
  expect(await editorText()).toContain('It was a quiet morning');
  await win.mouse.move(300, 5);
  await expect(win.locator('#toolbar')).toBeVisible();
  await win.screenshot({ path: path.join(SHOTS, '1-typing-toolbar.png') });
});

test('pages: nothing runs into the bottom margin', async () => {
  const paras = [];
  for (let i = 0; i < 90; i++) paras.push({ kind: i % 15 === 0 ? 'heading' : 'p', runs: [{ text: `Paragraph ${i + 1}. ` + 'The river ran on past the mill and the old stone bridge. '.repeat(1 + (i % 5)) }] });
  await setDoc(paras);
  await win.waitForTimeout(400);
  const result = await win.evaluate(() => {
    const t = window.quillTest;
    const editor = document.getElementById('editor');
    const ph = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ph'));
    const step = ph + 24, content = ph - 192;
    const bad = [];
    for (const el of editor.children) {
      const top = el.offsetTop + parseFloat(getComputedStyle(el).paddingTop) - 96;
      const bottom = el.offsetTop + el.offsetHeight - 96;
      const page = Math.floor(top / step);
      if (bottom > page * step + content + 1 && el.offsetHeight < content) bad.push(el.innerText.slice(0, 20));
    }
    return { pages: t.pageCount(), pushes: t.pushes().size, bad };
  });
  expect(result.pages).toBeGreaterThan(3);
  expect(result.pushes).toBeGreaterThan(0);
  expect(result.bad).toEqual([]);
  await win.evaluate(() => { document.getElementById('scroller').scrollTop = 1000; });
  await win.screenshot({ path: path.join(SHOTS, '2-pages-a4.png') });
  await win.evaluate(() => window.quillTest.command('zoom', 1.5));
  await win.waitForTimeout(300);
  expect(await win.evaluate(() => window.quillTest.pageCount())).toBe(result.pages);
  await win.evaluate(() => window.quillTest.command('zoom', 1));
  await win.evaluate(() => window.quillTest.command('page', 'A5'));
  await win.waitForTimeout(300);
  expect(await win.evaluate(() => window.quillTest.pageCount())).toBeGreaterThan(result.pages);
  await win.evaluate(() => window.quillTest.command('page', 'A4'));
});

test('save and reopen in every format', async () => {
  await setDoc([
    { kind: 'title', runs: [{ text: 'The Lighthouse' }] },
    { kind: 'heading', runs: [{ text: 'Chapter One' }] },
    { kind: 'p', align: 'justify', runs: [{ text: 'She walked ' }, { text: 'quickly', i: true }, { text: ' to the ' }, { text: 'edge', b: true }, { text: ' and saw ' }, { text: 'red', color: '#c0392b' }, { text: ' sails, café, naïve, \u201cquoted\u201d.' }] },
    { kind: 'p', align: 'center', runs: [{ text: 'Centered in Arial 16', font: 'Arial', size: 16 }] },
    { kind: 'p', list: 'ul', runs: [{ text: 'first point' }] },
    { kind: 'p', list: 'ul', runs: [{ text: 'second point' }] },
    { kind: 'p', list: 'ol', runs: [{ text: 'numbered one' }] },
    { kind: 'p', runs: [{ text: 'underlined', u: true }, { text: ' and a link', href: 'https://example.com/' }] },
  ]);
  for (const ext of ['docx', 'rtf', 'odt', 'txt', 'md']) {
    const file = path.join(FILES, `sample.${ext}`);
    const res = await win.evaluate(async ({ ext, file }) => {
      const bytes = await window.quillTestWrite(ext, window.quillTest.currentBlocks());
      const w = await window.quill.writeFile(file, bytes);
      const back = await window.quillTestRead(ext, await window.quill.readFile(file));
      return { ok: w.ok, back };
    }, { ext, file });
    expect(res.ok, ext).toBe(true);
    const text = res.back.map((b) => b.runs.map((r) => r.text || '').join('')).join('\n');
    expect(text).toContain('The Lighthouse');
    expect(text).toContain('café, naïve, \u201cquoted\u201d');
    expect(text).toContain('second point');
    if (['docx', 'rtf', 'odt'].includes(ext)) {
      if (ext !== 'rtf') { expect(res.back[0].kind).toBe('title'); expect(res.back[1].kind).toBe('heading'); }
      const p = res.back.find((b) => b.runs.some((r) => r.text === 'quickly'));
      expect(p.runs.find((r) => r.text === 'quickly').i).toBe(true);
      expect(p.runs.find((r) => r.text === 'edge').b).toBe(true);
      expect(p.runs.find((r) => r.text === 'red').color).toBe('#c0392b');
      expect(p.align).toBe('justify');
      const arial = res.back.find((b) => b.runs.some((r) => /Arial 16/.test(r.text || '')));
      expect(arial.align).toBe('center');
      expect(arial.runs[0].font).toBe('Arial');
      expect(arial.runs[0].size).toBe(16);
      expect(res.back.filter((b) => b.list === 'ul').length).toBe(2);
      expect(res.back.filter((b) => b.list === 'ol').length).toBe(1);
    }
  }
  const second = await harness.newWindow(() => win.evaluate((p) => window.quill.openPath(p), path.join(FILES, 'sample.docx')));
  await second.waitForFunction(() => window.quillReady === true && document.querySelector('#editor h1'), null, { timeout: 60000 });
  expect(await second.locator('#editor h1').innerText()).toBe('The Lighthouse');
  expect(await second.title()).toContain('sample.docx');
  await second.screenshot({ path: path.join(SHOTS, '3-reopened-docx.png') });
  await second.evaluate(() => window.quill.closeNow()).catch(() => {});
});

test('opens files made by Word, LibreOffice, pandoc and Mac TextEdit', async () => {
  const read = (name) => win.evaluate(async ({ ext, data }) => window.quillTestRead(ext, new Uint8Array(data)),
    { ext: name.split('.').pop(), data: Array.from(fs.readFileSync(path.join(FX, name))) });
  const textOf = (blocks) => blocks.map((b) => b.runs.map((r) => r.text || (r.img ? '[img]' : '')).join('')).join('\n');
  for (const name of ['word-made.docx', 'word-made.odt', 'word-made.rtf']) {
    const b = await read(name);
    const t = textOf(b);
    expect(t, name).toContain('Winter Notes');
    expect(t, name).toContain('Élodie smiled');
    expect(t, name).toContain('cell A');
    expect(t, name).toContain('[img]');
    const p = b.find((x) => x.runs.some((r) => r.text === 'softly'));
    expect(p.runs.find((r) => r.text === 'softly').i, name).toBe(true);
    expect(p.runs.find((r) => r.text === 'village').b, name).toBe(true);
    expect(p.runs.find((r) => r.text === 'lanterns').color, name).toBe('#1f6f3a');
    expect(p.align, name).toBe('justify');
    const courier = b.find((x) => x.runs.some((r) => /Courier line/.test(r.text || '')));
    expect(courier.runs[0].font, name).toBe('Courier New');
    expect(courier.runs[0].size, name).toBe(14);
  }
  expect(textOf(await read('word-made.doc'))).toContain('Élodie smiled');
  const pd = await read('pandoc-made.docx');
  expect(textOf(pd)).toContain('tomatoes');
  const te = await read('textedit.rtf');
  expect(textOf(te)).toContain('Café au lait');
  expect(te[0].align).toBe('center');
});

test('guards on suggestions', async () => {
  const r = await win.evaluate(() => {
    const g = window.quillTest.guards;
    const S = '\u201cHello,\u201d she said. She painted the room grey and their was a cat.';
    return {
      cap: g.blockedReason(S, { problem: 'she', fix: 'She' }),
      grey: g.blockedReason(S, { problem: 'grey', fix: 'gray' }),
      their: g.blockedReason(S, { problem: 'their', fix: 'there' }),
      quote: g.blockedReason(S, { problem: 'Hello,\u201d', fix: 'Hello,' }),
      apostrophe: g.blockedReason("It's the cat's bowl.", { problem: "It's", fix: 'Its' }),
      rewrite: g.fixRewrite('\u201cWait,\u201d she said, under the grey sky.', '\u201cWait,\u201d She said beneath the gray sky.'),
    };
  });
  expect(r.cap).toBe('capital after dialogue');
  expect(r.grey).toBe('spelling variant');
  expect(r.their).toBe(null);
  expect(r.quote).toBe('quotation mark');
  expect(r.apostrophe).toBe(null);
  expect(r.rewrite).toBe('\u201cWait,\u201d she said beneath the grey sky.');
});

test('proofreader on this computer (GECToR)', async () => {
  test.skip(!HAS_MODEL, 'no proofreader files given');
  await setDoc([para('')]);
  await win.click('#editor');
  const sentence = REAL ? 'Their was a cat sleeping on the the windowsill.' : 'Their was a cat. However it go home.';
  await win.keyboard.type(sentence + ' The colour of the sky was grey. ');
  await win.waitForFunction((n) => window.quillTest.proof().marks.filter((m) => m.issue.kind === 'fix').length >= n, REAL ? 2 : 3, { timeout: 180000 });
  const marks = await win.evaluate(() => window.quillTest.proof().marks.map((m) => [m.issue.problem, m.issue.fix]));
  console.log('proofreader marks', JSON.stringify(marks));
  // the guard keeps British spelling, so only the real mistakes are marked
  expect(marks.some(([p]) => /grey|colour/.test(p))).toBe(false);
  expect(marks).toContainEqual(['Their', 'There']);
  await win.screenshot({ path: path.join(SHOTS, '4-proofreader-marks.png') });
  // clicking the underlined word opens the bubble, every time
  const where = () => win.evaluate(() => {
    const r = [...CSS.highlights.get('ai')][0].getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  let box = await where();
  await win.mouse.click(box.x, box.y);
  await expect(win.locator('#bubble')).toBeVisible();
  await win.screenshot({ path: path.join(SHOTS, '5-proofreader-bubble.png') });
  await win.locator('#bubble .pill').click();
  await expect(win.locator('#bubble')).toBeHidden();
  expect((await editorText()).startsWith('There was a cat')).toBe(true);
  box = await where();
  await win.mouse.click(box.x, box.y);
  await expect(win.locator('#bubble')).toBeVisible();
  await win.locator('#bubble .pill').click();
  const after = await editorText();
  await win.keyboard.press('Control+Z');
  await win.waitForTimeout(200);
  expect(await editorText()).not.toBe(after);
});

test('smoother sentences from Gemini, with the guards', async () => {
  await win.evaluate(async () => { await window.quill.setKey('test-key'); await window.quill.setSetting('styleOn', true); });
  await setDoc([para('')]);
  await win.click('#editor');
  calls.length = 0;
  await win.keyboard.type('The rain, which had fallen all night on the grey roofs that the men from the village had mended in spring, was cold. \u201cStop,\u201d she said, looking out at the yard. ');
  await win.waitForFunction(() => window.quillTest.proof().marks.some((m) => m.issue.kind === 'clunky'), null, { timeout: 60000 });
  await win.waitForTimeout(500);
  expect(calls[0].model).toBe('gemini-3.5-flash-lite');
  expect(calls.some((c) => c.model === 'gemini-flash-lite-latest')).toBe(true);
  const ideas = await win.evaluate(() => window.quillTest.proof().marks.filter((m) => m.issue.kind === 'clunky').map((m) => m.issue.alternatives));
  // the rewrite that dropped the dialogue's quotation marks never shows
  expect(ideas.length).toBe(1);
  // "gray" in an idea goes back to the writer's "grey"
  expect(ideas[0][1]).toContain('grey roofs');
  const box = await win.evaluate(() => {
    const r = [...CSS.highlights.get('ai-style')][0].getClientRects()[0];
    return { x: r.left + 30, y: r.top + r.height / 2 };
  });
  await win.mouse.click(box.x, box.y);
  await expect(win.locator('#bubble .alt').first()).toBeVisible();
  await win.screenshot({ path: path.join(SHOTS, '6-smoother-sentence.png') });
  await win.locator('#bubble .alt').nth(1).click();
  expect(await editorText()).toContain('All night the rain fell on the grey roofs');
  await win.evaluate(() => window.quill.setSetting('styleOn', false));
});

test('printing makes real pages', async () => {
  const paras = [];
  for (let i = 0; i < 60; i++) paras.push(para('A line of the story that goes on for a while to fill the page. '.repeat(3)));
  await setDoc(paras);
  await win.waitForTimeout(300);
  const pdf = await harness.printPdf();
  fs.writeFileSync(path.join(FILES, 'print.pdf'), pdf);
  expect(pdf.slice(0, 4).toString()).toBe('%PDF');
  expect((pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length).toBeGreaterThan(2);
});

test('asks before closing unsaved work', async () => {
  const other = await harness.newWindow(() => win.evaluate(() => window.quill.newWindow()));
  await other.waitForFunction(() => window.quillReady === true, null, { timeout: 60000 });
  await other.click('#editor');
  await other.keyboard.type('Unsaved words');
  await other.waitForTimeout(300);
  other.evaluate(() => window.quill.requestClose()).catch(() => {});
  await expect(other.locator('#modal')).toBeVisible();
  await other.screenshot({ path: path.join(SHOTS, '7-save-changes.png') });
  await other.locator('#modal button', { hasText: 'Cancel' }).click();
  await other.waitForTimeout(300);
  expect(await other.evaluate(() => document.getElementById('editor').innerText)).toContain('Unsaved words');
  other.evaluate(() => window.quill.requestClose()).catch(() => {});
  await expect(other.locator('#modal')).toBeVisible();
  const closed = other.waitForEvent('close');
  // the window can close before the click finishes, which is what we want
  await other.locator('#modal button', { hasText: "Don't Save" }).click().catch(() => {});
  await closed;
});

test('fonts on this computer', async () => {
  const fonts = await win.evaluate(() => window.quill.fonts());
  if (process.platform === 'win32') {
    expect(fonts).toContain('Arial');
    expect(fonts).toContain('Georgia');
  }
});
