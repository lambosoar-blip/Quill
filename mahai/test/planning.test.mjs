// Long answers, tasks without a day, the planning inside MahAi, and the locked keys. Run: node test/planning.test.mjs [folder for pictures]
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire('/')('playwright'), ROOT = new URL('../', import.meta.url).pathname, PICTURES = process.argv[2] || process.env.PICTURES, KIND = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
if (PICTURES) mkdirSync(PICTURES, { recursive: true });
const web = createServer((q, r) => { try { const f = q.url.split('?')[0].replace(/\/$/, '/index.html'), b = readFileSync(ROOT + f); r.writeHead(200, { 'content-type': KIND[f.split('.').pop()] || 'text/plain' }); r.end(b); } catch { r.writeHead(404); r.end(); } }).listen(8085);
const until = async (what, test) => { for (const stop = Date.now() + 8000; Date.now() < stop; await new Promise(r => setTimeout(r, 50))) if (await test().catch(() => 0)) return; throw new Error(`waited in vain: ${what}`); };
const browser = await chromium.launch({ channel: 'chromium' }); let bad = 1;
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, locale: 'en-GB', timezoneId: 'Indian/Antananarivo' }), p = await context.newPage(), asked = [], errors = [];
  p.on('pageerror', e => errors.push(String(e)));
  const shot = async (name, page = p) => { if (PICTURES) { await page.waitForTimeout(150); await page.screenshot({ path: `${PICTURES}/${name}.png` }); } };
  let google = () => 'Fine.';
  await context.route('https://generativelanguage.googleapis.com/**', route => { if (route.request().method() === 'GET') return route.fulfill({ body: '{}' }); const b = route.request().postDataJSON(); asked.push({ ...b, model: /models\/([^:]+)/.exec(route.request().url())[1] }); const x = google(b.contents.at(-1).parts.find(y => y.functionResponse)?.functionResponse.response.result, b), y = Array.isArray(x) ? { functionCall: { name: x[0], args: x[1] } } : { text: x.text || x };
    return route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [y] }, finishReason: x.cut ? 'MAX_TOKENS' : 'STOP' }] })}\n\n` }); });
  const ask = async words => { const n = await p.locator('.her').count(); await p.fill('#say', words); await p.click('#send'); await until(words, async () => await p.locator('.her').count() > n && await p.locator('.dots').count() === 0); }, last = () => p.locator('.her').last(), go = v => p.click(`#nav [data-view=${v}]`);
  await p.goto('http://127.0.0.1:8085/'); await p.fill('#key', 'k'); await p.click('#key-form button'); await p.fill('#who-name', 'Miora'); await p.click('#who-form button'); await p.waitForSelector('#say');

  // the key is not readable in what the browser stores, and comes back
  const raw = await p.evaluate(async () => { const v = await (await import('/src/store.js')).peek('settings'); return [Object.keys(v).sort().join(), new TextDecoder().decode(v.locked).includes('Miora')]; }); assert.deepEqual(raw, ['iv,locked', false]);
  await p.reload(); await p.waitForSelector('#say');
  // and one from before the lock is locked at the next start
  await p.evaluate(async () => { const s = await import('/src/store.js'), v = await s.kept('settings'); await new Promise(done => { const o = indexedDB.open('mahai', 1); o.onsuccess = () => { const t = o.result.transaction('kept', 'readwrite'); t.objectStore('kept').put(v, 'settings'); t.oncomplete = () => { o.result.close(); done(); }; }; }); });
  await p.reload(); await p.waitForSelector('#say'); await until('locked again', () => p.evaluate(async () => !!(await (await import('/src/store.js')).peek('settings')).locked));

  // small talk stays quick; a question with weight, or a file, gets time to think, room, and never the light model first
  await ask('Hi there'); const quick = asked.at(-1).generationConfig;
  const long = `## What it says\n\nThe lease runs **five years** from January, and the rent follows the index.\n\n| Clause | What it means | Weight |\n|---|---|---|\n| 7 | They can leave with a week\\u2019s notice | High |\n| 12 | You pay the roof | Medium |\n\n## What I would do\n\n1. Strike clause 7.\n2. Cap clause 12 at one month\\u2019s rent.\n\nThe rest is ordinary, which in a lease is a compliment.`.replace(/\\u2019/g, '\u2019');
  google = () => long; asked.length = 0; await p.setInputFiles('#pick', { name: 'Lease.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 pretend') }); await until('the file', async () => await p.locator('#tray .chip').count() === 1); await ask('What do you make of this?');
  assert.equal(asked.length, 1); const deep = asked[0]; assert.doesNotMatch(deep.model, /lite/); assert(deep.generationConfig.maxOutputTokens > 8000); assert.notDeepEqual(deep.generationConfig.thinkingConfig, quick.thinkingConfig);
  assert.equal(await last().locator('table tr').count(), 3); assert.equal(await last().locator('h3').count(), 2); assert.doesNotMatch(await last().textContent(), /\||##/); await shot('1-full');
  // an answer that was cut off goes on
  let part = 0; google = () => ++part === 1 ? { text: 'First half,', cut: true } : ' second half.'; await ask('Compare leasing and buying in detail'); assert.match(await last().textContent(), /First half,\s*second half\./);
  // more of the same, at a touch
  google = () => 'It is fine. '.repeat(20); await ask('And the van?'); assert.equal(await p.locator('.deeper').count(), 1); google = () => long; const n = await p.locator('.her').count(); await p.click('.deeper'); await until('more', async () => await p.locator('.her').count() > n && await p.locator('.dots').count() === 0); assert.doesNotMatch(asked.at(-1).model, /lite/);

  // a task without a day, by word of mouth
  google = r => r === undefined ? ['save_task', { title: 'New chairs', what: 'Order new chairs for the meeting room.', kind: 'remind', every: 'open' }] : 'It is on the list. The chairs can wait; most chairs do.'; await ask('Put new chairs on my list, no rush'); assert.match(await last().textContent(), /open date/i); await shot('2-open');
  // and by hand
  await go('tasks'); await p.click('#task-new'); await p.fill('#t-what', 'Think about the new logo'); await p.selectOption('#t-every', 'open'); assert(!await p.isVisible('#t-time')); assert(!await p.isVisible('#t-date')); await shot('3-form'); await p.click('#task-form .main'); await until('both', async () => await p.locator('.task').count() === 2);
  await p.click('#task-new'); await p.fill('#t-what', 'Read the board papers'); await p.selectOption('#t-every', 'weekdays'); await p.fill('#t-time', '08:15'); await p.click('#task-form .main'); await until('three', async () => await p.locator('.task').count() === 3);
  assert.match(await p.textContent('#tasks'), /Open date/); await shot('4-list');
  // give it a day
  await p.locator('.task', { hasText: 'logo' }).getByRole('button', { name: 'Give it a date' }).click(); assert.equal(await p.inputValue('#t-every'), 'once'); assert.doesNotMatch(await p.inputValue('#t-date'), /9999/); await p.fill('#t-time', '23:59'); await p.click('#task-form .main'); await until('dated', async () => await p.getByRole('button', { name: 'Give it a date' }).count() === 1);
  // the planning
  await p.click('[data-show=plan]'); await until('planning', async () => /Read the board papers/.test(await p.textContent('#planning')) && /New chairs/.test(await p.textContent('.pshelf, #planning'))); assert(!await p.isVisible('#tasks')); await shot('5-planning');
  await p.uncheck('#t-repeats'); await until('without repeats', async () => !/board papers/.test(await p.textContent('#planning'))); await p.check('#t-repeats');
  for (const v of ['week', 'month']) { await p.click(`[data-show=${v}]`); await until(v, async () => await p.locator(`.p${v}`).count() > 0); await shot(`6-${v}`); }
  const before = await p.textContent('.ptitle'); await p.click('#t-on'); await until('next month', async () => await p.textContent('.ptitle') !== before); await p.click('#t-today'); await until('this month', async () => await p.textContent('.ptitle') === before);
  await p.locator('#planning .bit', { hasText: 'chairs' }).first().click(); assert(await p.isVisible('#task-dialog')); assert.equal(await p.inputValue('#t-every'), 'open'); await p.keyboard.press('Escape');
  await p.reload(); await p.waitForSelector('#say'); await go('tasks'); await until('she remembers how the tasks are shown', async () => await p.locator('.pmonth').count() > 0);
  await p.setViewportSize({ width: 1240, height: 860 }); for (const v of ['month', 'week', 'plan', 'list']) { await p.click(`[data-show=${v}]`); await shot(`7-wide-${v}`); }
  // done, by word of mouth and by hand
  await go('talk'); const id = await p.evaluate(async () => (await (await import('/src/store.js')).kept('tasks')).find(t => t.title === 'New chairs').id); google = r => r === undefined ? ['finish_task', { id }] : 'Crossed off.';
  await ask('The chairs are ordered'); assert(JSON.stringify(asked.at(-1).systemInstruction).includes(id), 'she knows its number'); assert.match(await last().textContent(), /Done: New chairs/); await shot('8-ticked');
  await go('tasks'); await p.locator('.task', { hasText: 'logo' }).getByRole('button', { name: 'Done' }).click(); await shot('8-done');
  assert.deepEqual(errors, []); bad = 0; console.log('All well.');
} catch (e) { console.log(e); }
await browser.close(); web.close(); process.exit(bad);
