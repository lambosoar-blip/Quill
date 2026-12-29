// The page as the Windows app shows it, with a pretend app behind it. `node mahai/test/pc.test.mjs [pictures]`
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert';
const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = new URL('../', import.meta.url).pathname, PICTURES = process.argv[2], KIND = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', webmanifest: 'application/json' };
if (PICTURES) mkdirSync(PICTURES, { recursive: true });
const web = createServer((q, r) => { try { const f = q.url.split('?')[0].replace(/\/$/, '/index.html'), b = readFileSync(ROOT + f); r.writeHead(200, { 'content-type': KIND[f.split('.').pop()] || 'text/plain' }); r.end(b); } catch { r.writeHead(404); r.end(); } }).listen(8081);
const until = async (what, test) => { for (const stop = Date.now() + 8000; Date.now() < stop; await new Promise(r => setTimeout(r, 50))) if (await test().catch(() => 0)) return; throw new Error(`waited in vain: ${what}`); };
const files = mkdtempSync(`${tmpdir()}/mahai-`); let bad = 1;
const browser = await chromium.launch({ channel: 'chromium' });
try {
  const p = await browser.newPage({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 2 }), done = [], asked = [], cells = [[1, 1, null, 'Total']];
  for (let r = 2; r <= 9; r++) cells.push([r, 1, null, r * 10], [r, 2, r === 5 ? null : `=A${r}*2`, r * 20]);
  const office = { status: { excel: { installed: true } }, excel_read: { name: 'Budget.xlsx', front: 'Sales', selected: 'B5', sheets: [{ name: 'Sales', hidden: false, hiddenRows: [], hiddenCols: [], cells }] }, excel_change: { copy: 'C:\\Users\\M\\Documents\\MahAi copies\\Budget.xlsx', trouble: [], undo: { document: 'Budget.xlsx', old: [{}] } }, excel_undo: {}, word_read: { name: 'Letter.docx', text: 'Dear Sir', selected: '' } };
  await p.exposeFunction('pretend', (command, args) => { done.push([command, args]); if (command === 'seal') return `sealed ${args.text}`; if (command === 'unseal') return args.sealed.slice(7); if (command !== 'office') return true; if (args.what === 'mail_list') throw new Error('Outlook is not open'); return office[args.what]; });
  await p.addInitScript(() => { window.__TAURI_INTERNALS__ = { invoke: (c, a) => window.pretend(c, a) }; });
  const errors = []; p.on('pageerror', e => errors.push(String(e)));
  let google;
  await p.route('https://generativelanguage.googleapis.com/**', route => { if (route.request().method() === 'GET') return route.fulfill({ body: '{}' }); const b = route.request().postDataJSON(); asked.push(b); const x = google(b.contents.at(-1).parts[0].functionResponse?.response.result);
    return route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [typeof x === 'string' ? { text: x } : { functionCall: { name: x[0], args: x[1] } }] }, finishReason: 'STOP' }] })}\n\n` }); });
  const use = async (tool, args = {}, words = 'There you are.') => { let heard; google = r => r === undefined ? [tool, args] : (heard = r, words); const n = await p.locator('.her').count(); await p.fill('#say', `Please: ${tool}`); await p.keyboard.press('Enter'); await until(tool, async () => await p.locator('.her').count() > n && await p.locator('.dots').count() === 0); return heard; };
  const changes = () => done.filter(d => d[1]?.what === 'excel_change'), last = () => p.locator('.plan').last();
  await p.goto('http://127.0.0.1:8081/'); await p.fill('#key', 'k'); await p.click('#key-form button'); await p.fill('#who-name', 'Miora'); await p.click('#who-form button'); await p.waitForSelector('#say');

  assert.match(await use('read_excel'), /not allowed/); assert(!done.some(d => d[0] === 'office'), 'Office stays closed until allowed');
  google = r => r === undefined ? ['audit_excel', {}] : 'One thing matters: **B5** holds a typed 100 where its neighbours calculate.'; await p.getByRole('button', { name: 'Let MahAi use Office' }).click(); await until('the card', () => p.locator('.plan').isVisible());
  assert.match(asked.at(-1).contents.at(-1).parts[0].functionResponse.response.result, /Sales, B5 \(likely\)/); assert.equal(changes().length, 0);
  if (PICTURES) await p.screenshot({ path: `${PICTURES}/pc-audit.png` });
  await last().getByRole('button', { name: 'Do it' }).click(); await until('done', async () => /Done\. A copy/.test(await last().textContent())); assert.equal(changes()[0][1].args.marks[0].cell, 'B5'); assert.match(changes()[0][1].args.now, /^\d{4}-\d\d-\d\d \d\d\.\d\d$/);
  await last().getByRole('button', { name: 'Take it back' }).click(); await until('back', async () => /Taken back/.test(await last().textContent()));

  await use('change_excel', { title: 'Repair B5', cells: [{ sheet: 'Sales', cell: '$B$5', value: '=A5*2' }] }); await last().getByRole('button', { name: 'No' }).click(); await until('no', async () => /Left as it was/.test(await last().textContent())); assert.equal(changes().length, 1);
  await use('office_status'); assert(JSON.stringify(asked.at(-1).contents).includes('The user said no.'), 'she knows the answer');
  assert.match(await use('change_excel', { title: 'x', cells: [{ sheet: 'Sales', cell: 'B5', value: '=cmd|\'/c calc\'!A1' }] }), /Not possible/);
  assert.match(await use('list_mail'), /did not work: Outlook is not open/); assert.match(await use('change_word', { title: 'x', edits: [{ find: 'Dear Madam', replace: 'y' }] }), /not in the document/);

  execFileSync('python3', [`${ROOT}test/office/make.py`, files]); const { readdirSync } = await import('node:fs'); // an Office file joined to a message
  const book = readdirSync(files).find(f => f.endsWith('.xlsx')); await p.setInputFiles('#pick', `${files}/${book}`); await until('the file', async () => (await p.textContent('body')).includes(book)); google = () => 'Read.'; await p.fill('#say', 'And this?'); await p.keyboard.press('Enter'); await until('the reading', async () => JSON.stringify(asked.at(-1).contents).includes('WHAT FIXED RULES FOUND'));

  await p.click('#nav [data-view=settings]'); await until('the settings', async () => await p.isChecked('#s-office') && await p.isChecked('#s-start')); if (PICTURES) await p.screenshot({ path: `${PICTURES}/pc-settings.png` });
  assert.match(await p.evaluate(async () => (await (await import('/src/store.js')).peek('settings')).locked), /^sealed .*"key":"k"/, 'Windows locks the key'); await p.reload(); await p.waitForSelector('#say'); // and opens it again
  await p.evaluate(() => window.mahaiTick()); assert.deepEqual(errors, []); bad = 0; console.log('All well.');
} catch (e) { console.log(e); }
await browser.close(); web.close(); process.exit(bad);
