// What keeps her data safe: backup, undo, no double tasks, changes on two devices at once, a new code, moving to her own address.
// Real pages in Chromium and the real service, with a pretend Google. `node mahai/test/care.test.mjs [pictures]`
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import assert from 'node:assert';
const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = new URL('../../', import.meta.url).pathname, LOCAL = 'http://127.0.0.1:8795', NEW = 'https://quill.lambosoar.workers.dev/', OLD = 'http://127.0.0.1:8085/mahai/?old', PICTURES = process.argv[2], kept = `/tmp/mahai-care-${process.pid}`;
if (PICTURES) mkdirSync(PICTURES, { recursive: true });
const kids = [spawn('npx', ['wrangler', 'dev', '--port', '8795', '--local', '--persist-to', kept], { cwd: `${ROOT}sync-service`, detached: true, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } }),
  spawn('python3', ['-m', 'http.server', '8085', '--bind', '127.0.0.1'], { cwd: ROOT, detached: true, stdio: 'ignore' })];
const end = code => { kids.forEach(k => { try { process.kill(-k.pid); } catch { /* gone */ } }); rmSync(kept, { recursive: true, force: true }); process.exit(code); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, test, ms = 15000) => { for (const stop = Date.now() + ms; Date.now() < stop; await sleep(80)) if (await test()) return; throw new Error(`waited in vain: ${what}`); };
const say = text => ({ parts: [{ text }] }), call = (name, args) => ({ parts: [{ functionCall: { name, args }, thoughtSignature: 's' }] });
let google = () => say('Fine.'), hurt = [], reachable = true;
async function device(browser, url, options = {}) {
  const context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Indian/Antananarivo', permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1000, height: 800 }, deviceScaleFactor: 2, acceptDownloads: true, ...options }), page = await context.newPage();
  page.on('pageerror', e => hurt.push(String(e))); page.on('console', m => { if (/Content.Security.Policy/i.test(m.text())) hurt.push(m.text()); });
  await context.route('https://generativelanguage.googleapis.com/**', route => {
    if (route.request().method() === 'GET') return route.fulfill({ body: '{}' });
    const body = route.request().postDataJSON(), a = google(body, body.contents.at(-1));
    return a.status ? route.fulfill({ status: a.status, body: '{"error":{"message":"limit"}}' }) : route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', ...a }, finishReason: 'STOP' }] })}\n\n` });
  });
  await context.route(`${NEW}**`, async route => { // the real address, answered by the service on this computer
    const q = route.request(); if (!d.online || !reachable) return route.abort();
    const r = await fetch(LOCAL + new URL(q.url()).pathname, { method: q.method(), headers: { Authorization: q.headers().authorization || '' }, body: q.postData() || undefined });
    const headers = Object.fromEntries(r.headers); delete headers['content-encoding']; delete headers['content-length']; await route.fulfill({ status: r.status, headers, body: Buffer.from(await r.arrayBuffer()) });
  });
  const d = { page, context, online: true, go: name => page.click(`#nav [data-view=${name}]`), shot: async name => { if (PICTURES) { await sleep(200); await page.screenshot({ path: `${PICTURES}/${name}.png` }); } },
    words: () => page.$$eval('.msg .words', n => n.map(x => x.textContent)), get: name => page.evaluate(name => new Promise(done => { const o = indexedDB.open('mahai', 1); o.onsuccess = () => { const g = o.result.transaction('kept').objectStore('kept').get(name); g.onsuccess = () => { o.result.close(); done(g.result ?? null); }; }; }), name),
    task: async title => ((await d.get('tasks')) || []).find(t => t.title === title),
    ask: async text => { await d.go('talk'); await page.fill('#say', text); await page.click('#send'); await until(`an answer to ${text}`, async () => await page.locator('.dots').count() === 0 && (await page.locator('.msg').last().getAttribute('class')).includes('her') || await page.isVisible('#notice')); await sleep(80); },
    sync: async () => { await page.evaluate(() => document.querySelector('#sync-now').click()); await sleep(500); }, twice: async b => { await b.click(); await b.click(); },
    begin: async () => { await page.waitForSelector('#key'); await page.fill('#key', 'good'); await page.click('#key-form button'); await page.waitForSelector('#who-text'); },
    change: async (title, fields) => { await d.go('tasks'); await page.locator('.task', { hasText: title }).getByRole('button', { name: 'Change' }).click(); for (const [id, v] of Object.entries(fields)) await page.fill(id, v); await page.click('#task-form .main'); await sleep(100); } };
  await page.goto(url); return d;
}
try {
  await until('the service', () => fetch(LOCAL).then(r => r.ok, () => false), 45000);
  const browser = await chromium.launch({ channel: 'chromium' });
  let a = await device(browser, OLD), p = a.page;
  // At the old address a newcomer is sent on; with the new one out of reach she simply works there.
  await until('sent on', async () => /MahAi has moved/.test(await p.textContent('body')));
  reachable = false; await p.reload(); await a.begin(); await p.fill('#who-name', 'Miora'); await p.click('#who-form button'); await p.waitForSelector('#say');
  const tomorrow = await p.evaluate(() => { const d = new Date(Date.now() + 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  const bank = { title: 'Call the bank', what: 'Call the bank.', kind: 'remind', every: 'once', date: tomorrow, time: '3:00 PM' };

  // saved, but the answer fails: said so, and trying again makes no second one
  let turn = 0; google = (b, last) => last.parts[0].functionResponse ? { status: 429 } : call('save_task', bank);
  await a.ask('Remind me tomorrow at three to call the bank'); await until('the notice', async () => /This is saved, though: Call the bank, Tomorrow, 15:00/.test(await p.textContent('#notice')));
  google = (b, last) => last.parts[0].functionResponse ? say('Tomorrow at three.') : call('save_task', { ...bank, title: 'Bank', time: '15:00' });
  await p.click('#notice button'); await until('the answer', async () => (await a.words()).at(-1) === 'Tomorrow at three.');
  assert.equal((await a.get('tasks')).length, 1); assert.equal((await a.task('Call the bank')).time, '15:00'); assert.equal((await a.task('Call the bank')).zone, 'Indian/Antananarivo'); assert.equal(await p.locator('.set').count(), 1);
  // two at the same time in one message are two; Undo takes back one of them; a note can be taken back too
  google = (b, last) => { if (!last.parts[0].functionResponse) { turn = 1; return { parts: [...call('save_task', { ...bank, title: 'Call Hery', what: 'Hery.' }).parts, ...call('save_task', { ...bank, title: 'Call Lala', what: 'Lala.' }).parts, ...call('remember', { note: 'Hery runs the garage.' }).parts] }; } return say('Both are set.'); };
  await a.ask('And Hery and Lala, same time'); assert.equal((await a.get('tasks')).length, 3); await a.shot('1-undo');
  await p.locator('.setrow', { hasText: 'Call Hery' }).getByRole('button', { name: 'Undo' }).click(); await until('taken back', async () => (await a.get('tasks')).length === 2); assert(!await a.task('Call Hery'));
  await p.locator('.setrow', { hasText: 'Noted' }).getByRole('button', { name: 'Undo' }).click(); await until('not kept', async () => (await a.get('notes')).length === 0); assert.deepEqual(await p.locator('.took').allTextContents(), ['Taken back: Call Hery', 'Not kept: Hery runs the garage.']);
  // undoing a change brings the old time back
  const id = (await a.task('Call Lala')).id; google = (b, last) => last.parts[0].functionResponse ? say('Moved.') : call('save_task', { ...bank, id, title: 'Call Lala', what: 'Lala.', time: '17:30' });
  await a.ask('Lala at half past five'); assert.equal((await a.task('Call Lala')).time, '17:30'); await p.locator('.setrow').last().getByRole('button', { name: 'Undo' }).click(); await until('back at three', async () => (await a.task('Call Lala')).time === '15:00');
  google = (b, last) => last.parts[0].functionResponse ? say(last.parts[0].functionResponse.response.result) : call('save_task', { ...bank, date: '2027-02-31' }); await a.ask('On 31 February'); assert.match((await a.words()).at(-1), /no such date/);

  // removed things can be brought back
  await a.go('notes'); await p.fill('#note-text', 'Prefers short mails.'); await p.click('#note-form button'); await a.twice(p.locator('.note').getByRole('button', { name: /Remove|again/ })); await until('removed', async () => (await a.get('notes')).length === 0);
  await a.go('settings'); await p.click('#bin-box summary'); assert.match(await p.textContent('#bin'), /Note removed, today\. Prefers short mails/); await p.locator('#bin').getByRole('button', { name: 'Bring back' }).first().click(); await until('back', async () => (await a.get('notes'))[0] === 'Prefers short mails.');

  // the backup: checked passwords, a file without anything readable in it
  await p.fill('#backup-word', 'short'); await p.click('#backup-form button'); assert.match(await p.textContent('#backup-state'), /eight/);
  await p.fill('#backup-word', 'vanilla and rain'); await p.fill('#backup-again', 'vanilla and rai'); await p.click('#backup-form button'); assert.match(await p.textContent('#backup-state'), /not the same/);
  await p.fill('#backup-again', 'vanilla and rain'); const [down] = await Promise.all([p.waitForEvent('download'), p.click('#backup-form button')]); const file = `/tmp/care-${process.pid}.json`; await down.saveAs(file);
  assert.match(down.suggestedFilename(), /^MahAi backup \d{4}-\d\d-\d\d\.json$/); assert(!/bank|Miora|good|short mails/.test(readFileSync(file, 'utf8').replace(/"about":"[^"]*"/, ''))); await until('the date', async () => /Last backup from this computer: today/.test(await p.textContent('#backup-last'))); await p.locator('#backup-head').scrollIntoViewIfNeeded(); await a.shot('2-backup');

  // moving: the way is shown, and the old place is emptied only when all has been passed on
  reachable = true; await p.reload(); await until('the hint', async () => /address of her own/.test(await p.textContent('#keep-hint'))); await a.shot('3-hint');
  await p.locator('#keep-hint button').click(); await a.twice(p.getByRole('button', { name: /Remove her from the old address|Is everything there/ })); await until('refused', async () => /Nothing was removed/.test(await p.textContent('#move'))); assert.equal((await a.get('notes')).length, 1);
  await p.getByRole('button', { name: 'Copy the sync code' }).click(); await until('the code', async () => /^(\w{5}-){4}\w{5}$/.test(await p.evaluate(() => navigator.clipboard.readText()))); const code = await p.evaluate(() => navigator.clipboard.readText());
  await p.locator('#move').scrollIntoViewIfNeeded(); await a.shot('4-move'); await p.getByRole('button', { name: 'Copy my Gemini key' }).click(); assert.equal(await p.evaluate(() => navigator.clipboard.readText()), 'good');
  const b = await device(browser, NEW), q = b.page; await b.begin(); await q.click('#arrive summary'); await q.fill('#arrive-code', code); await q.click('#arrive-form button'); await q.waitForSelector('#say');
  assert.deepEqual(await b.words(), await (async () => { await a.go('talk'); await sleep(200); return a.words(); })()); assert.equal((await b.get('tasks')).length, 2); assert.deepEqual(await b.get('notes'), ['Prefers short mails.']); await b.go('settings'); assert(!await q.isVisible('#move'));

  // changed on both while apart: each change survives
  a.online = b.online = false; await a.change('Call Lala', { '#t-title': 'Call Lala at home' }); await b.change('Call Lala', { '#t-time': '18:45' }); a.online = b.online = true;
  for (const d of [a, b, a, b]) await d.sync(); for (const d of [a, b]) { const t = await d.task('Call Lala at home'); assert.equal(t?.time, '18:45'); assert.equal((await d.get('tasks')).length, 2); }
  // the same thing changed on both: the later one wins, the other can be brought back
  a.online = b.online = false; await a.change('Call the bank', { '#t-time': '08:00' }); await sleep(30); await b.change('Call the bank', { '#t-time': '09:00' }); a.online = b.online = true;
  for (const d of [a, b, a, b]) await d.sync(); for (const d of [a, b]) assert.equal((await d.task('Call the bank')).time, '09:00'); assert((await a.get('bin')).some(x => x.why === 'replaced' && x.value.time === '08:00'));
  for (const d of [a, b]) { const n = (await d.get('sync')).rec; assert(Object.values(n).every(r => !r.d), 'nothing left to send'); }

  // a new code shuts the old device out; both keep what they have
  await b.go('settings'); await b.twice(q.getByRole('button', { name: /Change the code|Shut out/ })); await until('the new code', async () => /This is the new code/.test(await q.textContent('#sync-new'))); const fresh = await q.textContent('#sync-show'); assert.notEqual(fresh, code); await q.locator('#sync-new').scrollIntoViewIfNeeded(); await b.shot('5-code');
  await a.sync(); await until('the old one is out', async () => !(await a.get('sync'))); assert.equal((await a.get('tasks')).length, 2);
  await a.go('settings'); await p.fill('#sync-code', fresh); await p.click('#sync-form button'); await until('in again', async () => (await a.get('sync'))?.last); assert.equal((await b.get('tasks')).length, 2);
  await a.twice(p.getByRole('button', { name: /Remove her from the old address|Is everything there/ })); await until('gone', async () => /Her data is gone/.test(await p.textContent('body')));
  assert.equal(await p.evaluate(async () => (await indexedDB.databases()).filter(d => d.name === 'mahai').length), 0); await a.shot('6-gone'); await p.reload(); await until('still gone', async () => /MahAi has moved/.test(await p.textContent('body')));

  // the backup on a new device: a wrong password, another file, then everything; a second time adds nothing
  const c = await device(browser, NEW, { viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' }), r = c.page;
  await r.waitForSelector('#first-home'); await c.shot('7-first'); await c.begin(); await r.click('#from-backup summary'); await r.setInputFiles('#first-file', file); await r.fill('#first-word', 'vanilla and sun'); await r.click('#first-restore button'); await until('refused', async () => /password is not right/.test(await r.textContent('#first-state')));
  writeFileSync(`${file}.x`, '{"a":1}'); await r.setInputFiles('#first-file', `${file}.x`); await r.click('#first-restore button'); await until('not a backup', async () => /not a backup/.test(await r.textContent('#first-state')));
  await r.setInputFiles('#first-file', file); await r.fill('#first-word', 'vanilla and rain'); await r.click('#first-restore button'); await r.waitForSelector('#say'); assert((await c.words()).includes('Tomorrow at three.')); assert.equal((await c.get('tasks')).length, 2); assert.deepEqual(await c.get('notes'), ['Prefers short mails.']); assert.equal((await c.get('settings')).name, 'Miora');
  await c.go('settings'); await r.locator('details', { has: r.locator('#restore-form') }).locator('summary').click(); await r.setInputFiles('#restore-file', file); await r.fill('#restore-word', 'vanilla and rain'); await r.click('#restore-form button'); await until('nothing new', async () => /already here/.test(await r.textContent('#restore-state'))); await c.shot('8-restore');

  // on a journey the task keeps its moment and says whose time it is
  await c.context.newCDPSession(r).then(s => s.send('Emulation.setTimezoneOverride', { timezoneId: 'Europe/Paris' }).catch(() => {})); await c.context.close();
  const t = await device(browser, NEW, { timezoneId: 'Europe/Paris' }); await t.begin(); await t.page.click('#from-backup summary'); await t.page.setInputFiles('#first-file', file); await t.page.fill('#first-word', 'vanilla and rain'); await t.page.click('#first-restore button'); await t.page.waitForSelector('#say'); await t.go('tasks'); await until('Paris', async () => /Tomorrow, 13:00/.test(await t.page.textContent('#tasks'))); await t.shot('9-paris');
  await browser.close(); assert.deepEqual(hurt, []); console.log('All well.'); end(0);
} catch (error) { console.log(error, hurt); end(1); }
