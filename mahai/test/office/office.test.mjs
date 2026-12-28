// Reading Office files and the Excel audit, in a real browser. `node mahai/test/office/office.test.mjs`
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert';
const { chromium } = createRequire(import.meta.url)('playwright'), HERE = new URL('.', import.meta.url).pathname, dir = mkdtempSync(`${tmpdir()}/office-`);
execFileSync('python3', [`${HERE}make.py`, dir]);
const server = spawn('python3', ['-m', 'http.server', '8081', '--bind', '127.0.0.1'], { cwd: `${HERE}../../`, stdio: 'ignore' }), browser = await chromium.launch();
let bad = 1;
try {
  await new Promise(r => setTimeout(r, 500));
  const page = await browser.newPage(); await page.goto('http://127.0.0.1:8081/manifest.webmanifest');
  const read = name => readFileSync(`${dir}/${name}`).toString('base64');
  const got = await page.evaluate(async ([x, w, p]) => {
    const { readExcel, readWord, readSlides, slidesText } = await import('/src/ooxml.js'), { audit, sheetText, relative, moved } = await import('/src/audit.js');
    const buffer = b => Uint8Array.from(atob(b), c => c.charCodeAt(0)).buffer, sheets = await readExcel(buffer(x));
    return { audit: audit(sheets), text: sheetText(sheets[0]), word: await readWord(buffer(w)), slides: slidesText(await readSlides(buffer(p))),
      small: [relative('=SUM($A$1:B2)+LOG10(C3)&"A1"&\'A1 b\'!D4', 3, 3), moved("=$A1+B$2*Tax2024", 2, 1)] };
  }, [read('Sales.xlsx'), read('Contract.docx'), read('Board.pptx')]);
  assert.deepEqual(got.small, ['=SUM(R1C1:R[-1]C[-1])+LOG10(R[0]C[0])&"A1"&\'A1 b\'!R[1]C[1]', '=$A3+C$2*Tax2024']);
  assert.match(got.text, /E3: \S* ?\{=D3\*1\.2375\}/); assert.match(got.text, /F2: 2026-01-02/);
  assert.match(got.word, /^Contract\nThe supplier shall deliver by Friday\.\nPrice\n4 000$/); assert.match(got.slides, /Slide 1\nResults\nSales up\nCosts down\nNotes: Smile here[\s\S]*Slide 2\nPlans/);
  const lines = got.audit.findings.map(f => `${f.sheet} ${f.cell} ${f.kind}`); console.log(got.audit.findings.map(f => `${f.sheet}!${f.cell} ${f.kind} (${f.certainty}): ${f.text}`).join('\n'));
  assert.deepEqual(lines.sort(), ['Old  hidden', 'Sales 2026  hidden', 'Sales 2026 C4 text', 'Sales 2026 D12 short', 'Sales 2026 D6 typed', 'Sales 2026 D9 different', 'Sales 2026 E2:E11 buried', 'Sales 2026 G2 link', 'Sales 2026 H2 error'].sort());
  bad = 0; console.log('All well.');
} catch (e) { console.log(e); }
await browser.close(); server.kill(); process.exit(bad);
