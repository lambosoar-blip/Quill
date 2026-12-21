const { test, expect, _electron: electron } = require('@playwright/test');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SHOTS = path.join(ROOT, 'test-results', 'screenshots');
const FILES = path.join(ROOT, 'test-results', 'files');
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(FILES, { recursive: true });

// A pretend Gemini: the first model says it's busy (503), the second answers.
const calls = [];
function startMock() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const model = (/models\/([^:/]+):/.exec(req.url) || [])[1];
        calls.push({ model, key: req.headers['x-goog-api-key'] });
        if (req.headers['x-goog-api-key'] !== 'test-key') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.' } }));
        }
        if (model === 'gemini-3.5-flash-lite') {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: { message: 'The model is overloaded. Please try again later.' } }));
        }
        const parsed = JSON.parse(body);
        const listing = JSON.parse(parsed.contents[0].parts[0].text.replace(/^Sentences:\n/, ''));
        const out = [];
        for (const { id, sentence } of listing) {
          if (sentence.includes('Their was')) out.push({ id, problem: 'Their', fix: 'There', why: 'Use "there" for existence.' });
          if (sentence.includes('the the')) out.push({ id, problem: 'the the', fix: 'the', why: 'This word is doubled.' });
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }));
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

let app, win, server;

test.beforeAll(async () => {
  server = await startMock();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'quill-test-'));
  const env = Object.assign({}, process.env, {
    QUILL_TEST: '1', QUILL_TEST_FAST: '1', QUILL_USER_DATA: userData,
    QUILL_GEMINI_URL: `http://127.0.0.1:${server.address().port}/v1beta/models/%s:generateContent`,
  });
  const exe = process.env.QUILL_EXE;
  app = exe ? await electron.launch({ executablePath: exe, args: [], env })
    : await electron.launch({ args: [ROOT], env });
  win = await app.firstWindow();
  await win.waitForFunction(() => window.quillReady === true);
});

test.afterAll(async () => {
  if (app) await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
  if (server) server.close();
});

const editorText = () => win.evaluate(() => document.getElementById('editor').innerText);

test('typing and formatting', async () => {
  await win.click('#editor');
  await win.keyboard.type('My Story');
  await win.keyboard.press('Enter');
  await win.keyboard.type('It was a quiet morning in the valley.');
  expect(await editorText()).toContain('It was a quiet morning');
  // title on the first line
  await win.keyboard.press('Control+Home');
  await win.keyboard.press('Control+Shift+T');
  expect(await win.locator('#editor h1').innerText()).toBe('My Story');
  // bold, once
  await win.keyboard.press('Control+End');
  await win.keyboard.press('Shift+Home');
  await win.keyboard.press('Control+B');
  const bold = await win.evaluate(() => window.quillTest.currentBlocks()[1].runs.every((r) => r.b));
  expect(bold).toBe(true);
  await win.keyboard.press('Control+B');
  const plain = await win.evaluate(() => window.quillTest.currentBlocks()[1].runs.every((r) => !r.b));
  expect(plain).toBe(true);
  // the toolbar shows when the pointer goes to the top
  await win.mouse.move(300, 5);
  await expect(win.locator('#toolbar')).toBeVisible();
  await win.screenshot({ path: path.join(SHOTS, '1-typing-toolbar.png') });
});

test('pages: nothing runs into the bottom margin', async () => {
  const result = await win.evaluate(async () => {
    const t = window.quillTest;
    const paras = [];
    for (let i = 0; i < 90; i++) {
      paras.push({ kind: i % 15 === 0 ? 'heading' : 'p', runs: [{ text: `Paragraph ${i + 1}. ` + 'The river ran on past the mill and the old stone bridge. '.repeat(1 + (i % 5)) }] });
    }
    t.setContent(paras);
    await new Promise((r) => setTimeout(r, 400));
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
  // zoom keeps the same pages
  await win.evaluate(() => window.quillTest.command('zoom', 1.5));
  await win.waitForTimeout(300);
  expect(await win.evaluate(() => window.quillTest.pageCount())).toBe(result.pages);
  await win.screenshot({ path: path.join(SHOTS, '3-zoom-150.png') });
  await win.evaluate(() => window.quillTest.command('zoom', 1));
  // A5 pages are smaller, so there are more of them
  await win.evaluate(() => window.quillTest.command('page', 'A5'));
  await win.waitForTimeout(300);
  expect(await win.evaluate(() => window.quillTest.pageCount())).toBeGreaterThan(result.pages);
  await win.evaluate(() => window.quillTest.command('page', 'none'));
  await win.waitForTimeout(200);
  await win.screenshot({ path: path.join(SHOTS, '4-no-pages.png') });
  await win.evaluate(() => window.quillTest.command('page', 'A4'));
});

test('save and reopen in every format', async () => {
  await win.evaluate(() => {
    window.quillTest.setContent([
      { kind: 'title', runs: [{ text: 'The Lighthouse' }] },
      { kind: 'heading', runs: [{ text: 'Chapter One' }] },
      { kind: 'p', align: 'justify', runs: [{ text: 'She walked ' }, { text: 'quickly', i: true }, { text: ' to the ' }, { text: 'edge', b: true }, { text: ' and saw ' }, { text: 'red', color: '#c0392b' }, { text: ' sails, café, naïve, \u201cquoted\u201d.' }] },
      { kind: 'p', align: 'center', runs: [{ text: 'Centered in Arial 16', font: 'Arial', size: 16 }] },
      { kind: 'p', list: 'ul', runs: [{ text: 'first point' }] },
      { kind: 'p', list: 'ul', runs: [{ text: 'second point' }] },
      { kind: 'p', list: 'ol', runs: [{ text: 'numbered one' }] },
      { kind: 'p', runs: [{ text: 'underlined', u: true }, { text: ' and a link', href: 'https://example.com/' }] },
    ]);
  });
  for (const ext of ['docx', 'rtf', 'odt', 'txt', 'md']) {
    const file = path.join(FILES, `sample.${ext}`);
    const res = await win.evaluate(async ({ ext, file }) => {
      const blocks = window.quillTest.currentBlocks();
      const bytes = await window.quillTestWrite(ext, blocks);
      const w = await window.quill.writeFile(file, bytes);
      const back = await window.quillTestRead(ext, bytes);
      return { ok: w.ok, back };
    }, { ext, file });
    expect(res.ok).toBe(true);
    const text = res.back.map((b) => b.runs.map((r) => r.text || '').join('')).join('\n');
    expect(text).toContain('The Lighthouse');
    expect(text).toContain('café, naïve, \u201cquoted\u201d');
    expect(text).toContain('second point');
    if (['docx', 'rtf', 'odt'].includes(ext)) {
      const kinds = res.back.map((b) => b.kind);
      if (ext !== 'rtf') { expect(kinds[0]).toBe('title'); expect(kinds[1]).toBe('heading'); }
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
    if (ext === 'md') {
      expect(res.back[0].kind).toBe('title');
      expect(res.back.filter((b) => b.list === 'ul').length).toBe(2);
    }
  }
  // open a saved Word file through the app: it arrives in a new window
  const [second] = await Promise.all([
    app.waitForEvent('window'),
    win.evaluate((p) => window.quill.testOpen(p), path.join(FILES, 'sample.docx')),
  ]);
  await second.waitForFunction(() => window.quillReady === true && document.querySelector('#editor h1'));
  expect(await second.locator('#editor h1').innerText()).toBe('The Lighthouse');
  expect(await second.title()).toContain('sample.docx');
  await second.screenshot({ path: path.join(SHOTS, '5-reopened-docx.png') });
  await second.evaluate(() => window.quill.docState({ dirty: false }));
  await second.close();
});

test('AI proofreader: busy model falls through, suggestions, accept', async () => {
  await win.evaluate(() => window.quill.testSetKey('test-key'));
  await win.evaluate(() => {
    window.quillTest.setContent([{ kind: 'p', runs: [{ text: 'Their was a cat sleeping on the the windowsill. The sun was warm.' }] }]);
  });
  await win.waitForFunction(() => window.quillTest.proof() && true);
  calls.length = 0;
  await win.evaluate(() => window.quillTest.command('ai-all'));
  // the "N AI suggestions" message box is native; wait for the marks instead
  await win.waitForFunction(() => window.quillTest.proof().marks.length === 2, null, { timeout: 30000 });
  expect(calls[0].model).toBe('gemini-3.5-flash-lite');
  expect(calls.some((c) => c.model === 'gemini-flash-lite-latest')).toBe(true);
  await win.evaluate(() => window.quillTest.proof().showNext());
  await expect(win.locator('#bubble')).toBeVisible();
  await win.screenshot({ path: path.join(SHOTS, '6-ai-bubble.png') });
  // click on the underlined word opens the bubble too
  await win.evaluate(() => window.quillTest.proof().closeBubble());
  const box = await win.evaluate(() => {
    const p = window.quillTest.proof();
    const r = [...CSS.highlights.get('ai')][0].getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await win.mouse.click(box.x, box.y);
  await expect(win.locator('#bubble')).toBeVisible();
  await win.locator('#bubble .pill').click();
  await expect(win.locator('#bubble')).toBeHidden();
  const text = await editorText();
  expect(text.startsWith('There was a cat')).toBe(true);
  expect(await win.evaluate(() => window.quillTest.proof().marks.length)).toBe(1);
  // click the second one again: the bubble opens every time, not only once
  const box2 = await win.evaluate(() => {
    const r = [...CSS.highlights.get('ai')][0].getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await win.mouse.click(box2.x, box2.y);
  await expect(win.locator('#bubble')).toBeVisible();
  await win.locator('#bubble .pill').click();
  expect(await editorText()).toContain('on the windowsill');
  expect(await editorText()).not.toContain('the the');
  // Ctrl+Z puts the AI's change back
  await win.keyboard.press('Control+Z');
  expect(await editorText()).toContain('the the');
});

test('printing makes real pages', async () => {
  await win.evaluate(() => {
    const paras = [];
    for (let i = 0; i < 60; i++) paras.push({ kind: 'p', runs: [{ text: 'A line of the story that goes on for a while to fill the page. '.repeat(3) }] });
    window.quillTest.setContent(paras);
  });
  await win.waitForTimeout(300);
  const pdf = Buffer.from(await win.evaluate(async () => Array.from(await window.quill.testPdf('A4'))));
  fs.writeFileSync(path.join(FILES, 'print.pdf'), pdf);
  expect(pdf.slice(0, 4).toString()).toBe('%PDF');
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  expect(pages).toBeGreaterThan(2);
});

test('fonts on this computer', async () => {
  const fonts = await win.evaluate(() => window.quill.fonts());
  if (process.platform === 'win32') {
    expect(fonts).toContain('Arial');
    expect(fonts).toContain('Georgia');
  }
});

test('opens files made by Word, LibreOffice, pandoc and Mac TextEdit', async () => {
  const FX = path.join(__dirname, 'fixtures');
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
    expect(courier.align, name).toBe('center');
    if (!name.endsWith('.rtf')) {
      expect(b[0].kind, name).toBe('title');
      expect(b[1].kind, name).toBe('heading');
      expect(b.filter((x) => x.list === 'ul').length, name).toBe(2);
      expect(b.filter((x) => x.list === 'ol').length, name).toBe(1);
    }
  }
  const pd = await read('pandoc-made.docx');
  expect(pd[0].kind).toBe('heading');
  expect(textOf(pd)).toContain('tomatoes');
  const md = await read('notes.md');
  expect(md[0].kind).toBe('title');
  expect(md.find((x) => x.kind === 'heading').runs[0].text).toBe('Beds');
  expect(md.find((x) => x.runs.some((r) => r.href)).runs.find((r) => r.href).href).toBe('https://example.com');
  const te = await read('textedit.rtf');
  expect(textOf(te)).toContain('Café au lait');
  expect(textOf(te)).toContain('\u201cquotes\u201d');
  expect(te[0].align).toBe('center');
  expect(te[0].runs[0].b).toBe(true);
  expect(te[0].runs[0].size).toBe(24);
  expect(te.flatMap((x) => x.runs).find((r) => r.text === 'red words').color).toBe('#c0392b');
  // an old .doc goes through the main process (text only)
  const [w2] = await Promise.all([
    app.waitForEvent('window'),
    win.evaluate((p) => window.quill.testOpen(p), path.join(FX, 'word-made.doc')),
  ]);
  await w2.waitForFunction(() => window.quillReady === true && document.getElementById('editor').innerText.includes('Winter'));
  expect(await w2.evaluate(() => document.getElementById('editor').innerText)).toContain('Élodie smiled');
  await w2.close();
});
