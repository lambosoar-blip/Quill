// Notes and Quill's texts in step, on the real page: a pretend Maya OS (the device of step.test.mjs) and the real sync service on port 8994.
// `node maya/test/insync.test.mjs [folder for pictures]`, with a service as in tasks.test.mjs.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert';
import { device } from './step.test.mjs';
const { chromium } = createRequire(import.meta.url)('playwright'), ROOT = new URL('../../', import.meta.url).pathname, PICTURES = process.argv[2], PORT = 8100 + Math.floor(Math.random() * 800), SITE = `http://127.0.0.1:${PORT}/`, SERVICE = 'http://127.0.0.1:8994';
if (PICTURES) mkdirSync(PICTURES, { recursive: true });
const site = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' }), sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, test, ms = 15000) => { for (const stop = Date.now() + ms; Date.now() < stop; await sleep(80)) { const r = await test(); if (r) return r; } throw new Error(`waited in vain: ${what}`); };
const browser = await chromium.launch({ channel: 'chromium' }), context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Indian/Antananarivo', viewport: { width: 390, height: 760 }, deviceScaleFactor: 2 });
let problems = 0, online = true, t0 = Date.now(), failed = 0;
await context.route('https://quill.lambosoar.workers.dev/**', async route => { if (!online) return route.abort(); const q = route.request(), r = await fetch(SERVICE + new URL(q.url()).pathname, { method: q.method(), headers: { Authorization: q.headers().authorization || '' }, body: q.postData() }); return route.fulfill({ status: r.status, headers: { 'access-control-allow-origin': '*' }, body: await r.text() }); });
const p = await context.newPage(); p.on('pageerror', e => { problems++; console.log('PAGE', String(e).slice(0, 300)); }); p.on('dialog', d => d.accept()); p.on('console', m => { if (/Step|step:/.test(m.text())) console.log('   ', m.text().slice(0, 300)); });
const shot = async n => { if (PICTURES) { await sleep(400); await p.screenshot({ path: `${PICTURES}/${n}.png` }); } }, ok = what => { console.log(`ok  ${what} (${Date.now() - t0} ms)`); t0 = Date.now(); };
const q = (f, a) => p.evaluate(new Function(`return async () => { const w = document.querySelector('.quill-frame').contentWindow, d = w.document; return await (${f})(w, d, ${JSON.stringify(a) ?? 'undefined'}); }`)());
const docs = () => p.evaluate(() => new Promise(done => { const o = indexedDB.open('quill', 1); o.onupgradeneeded = () => o.result.createObjectStore('docs', { keyPath: 'id' }); o.onsuccess = () => { const g = o.result.transaction('docs').objectStore('docs').getAll(); g.onsuccess = () => { o.result.close(); done(g.result); }; }; }));
const put = d => p.evaluate(d => new Promise(done => { const o = indexedDB.open('quill', 1); o.onupgradeneeded = () => o.result.createObjectStore('docs', { keyPath: 'id' }); o.onsuccess = () => { const t = o.result.transaction('docs', 'readwrite'); t.objectStore('docs').put(d); t.oncomplete = () => { o.result.close(); done(); }; }; }), d);
const doc = (id, html, at = Date.now()) => ({ id, title: html.replace(/<[^>]+>/g, ' ').trim().slice(0, 30), html, snippet: '', created: at, updated: at });
const wall = () => p.$$eval('.note-card textarea', all => all.map(x => x.value)), panel = async () => { await p.click('#menu-button'); await sleep(250); await p.click('#show-sync'); await sleep(350); }, shut = () => p.click('#close-sync'), texts = async () => { await p.evaluate(() => document.querySelector('#sync-to-texts').click()); await sleep(400); };
const now = async () => { await p.evaluate(() => document.querySelector('#sync-now').click()); await sleep(900); };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
try {
  await p.goto(`${SITE}maya/manifest.webmanifest`);
  await p.evaluate(async () => { const { openDB } = await import('/maya/src/storage.js'), db = await openDB(); for (const [key, value] of [['model', 'haiku'], ['traits', 'Dry and kind.'], ['geminiKey', 'g'], ['claudeKey', 'sk-ant-api03-test_Key']]) await db.put('settings', { key, value }); });
  await put(doc('one', '<h1>Chapter one</h1><p>The dog came late.</p>'));
  await p.goto(`${SITE}maya/`); await p.waitForSelector('#app:not(.hidden)'); await until('ready', () => p.isEnabled('#send'));
  await p.fill('#message-input', 'Note: buy milk'); await p.click('#send'); await sleep(300);
  await panel(); await p.click('#sync-begin'); await until('in step', async () => /In step/.test(await p.textContent('#sync-last'))); const code = await p.textContent('#sync-code');
  const pc = device('pc', { keeps: false }), both = async () => { await pc.go(code); await now(); await pc.go(code); await now(); }, arrives = async test => { for (let n = 0; n < 6 && !await test(); n++) { await both(); await sleep(500); } }; // a busy machine needs another round
  pc.write('s', 'card', '["from the computer",2]'); pc.write('q', 'Novel', `<h1>Novel</h1><p style="text-align:center"><span style="font-family: Georgia; font-size: 14pt">Once <b>upon</b></span></p><p><img src="${PNG}" width="40"></p><p>end</p>`);
  await both(); await both();
  assert.deepEqual(pc.all('s').sort(), ['["buy milk",0]', '["from the computer",2]'].sort()); assert.equal(pc.all('q').length, 1, 'texts stay until ticked'); assert.equal((await docs()).length, 1); ok('notes both ways by themselves; texts only when ticked');
  assert.equal(await p.textContent('#sync-notes-state'), 'On'); assert.equal(await p.textContent('#sync-texts-state'), 'Off'); await shot('0-settings'); await texts(); await p.click('#sync-texts'); await sleep(900); await both(); assert.equal((await docs()).length, 2); assert(pc.all('q').some(x => /The dog came late/.test(x)));
  const novel = (await docs()).find(d => /upon/.test(d.html)); assert(/<img/.test(novel.html) && /Georgia/.test(novel.html) && /center/.test(novel.html), novel.html.slice(0, 300)); await sleep(300); await shot('1-panel'); ok('texts both ways, with their picture and looks');
  await sleep(300); assert.equal(await p.locator('#texts-list input').count(), 2); await shot('2-choose'); await p.click('#close-texts'); await sleep(300);
  // Quill on the phone keeps the picture when the text is changed there
  await p.click('#open-quill'); if (await p.isVisible('.quill-start')) await p.click('.quill-start'); await until('the texts', async () => await q((w, d) => d.querySelectorAll('.doc-card').length).catch(() => 0) >= 2, 30000);
  await q((w, d) => [...d.querySelectorAll('.doc-card')].find(x => /Novel/.test(x.textContent)).click()); await sleep(600); assert(await q((w, d) => !!d.querySelector('#editor img'))); await shot('3-picture');
  await q((w, d) => d.getElementById('backBtn').click()); await sleep(600); assert.match(await q((w, d) => d.querySelector('.maya-sync').textContent), /^On your computer too$/); await shot('3-library'); await q((w, d) => d.querySelector('.maya-sync').click()); await sleep(400); assert(await p.isVisible('#texts-joined')); await shot('3-over-quill'); await p.click('#close-texts'); await sleep(300); ok('the switch is reached from Quill itself'); await q((w, d) => [...d.querySelectorAll('.doc-card')].find(x => /Novel/.test(x.textContent)).click()); await sleep(600);
  await q((w, d) => { const e = d.getElementById('editor'); e.lastElementChild.textContent = 'the end, said the phone'; e.dispatchEvent(new w.Event('input', { bubbles: true })); }); await sleep(1500);
  // the computer changes it too while it is open here: it waits, with a line that says so
  const at = [...pc.here.q].find(([, x]) => /upon/.test(x.body)); await q((w, d) => d.getElementById('backBtn').click()); await sleep(900); await both(); await arrives(() => /said the phone/.test(pc.here.q.get(at[0]).body)); assert(/said the phone/.test(pc.here.q.get(at[0]).body), pc.here.q.get(at[0]).body.slice(-200)); assert(/<img/.test(pc.here.q.get(at[0]).body)); ok('changed on the phone: the picture stays in it');
  await q((w, d) => [...d.querySelectorAll('.doc-card')].find(x => /Novel/.test(x.textContent)).click()); await sleep(500); pc.write('q', at[0], pc.here.q.get(at[0]).body.replace('Once', 'Twice')); await both();
  assert(!/Twice/.test(await q((w, d) => d.getElementById('editor').innerHTML))); assert(await p.isVisible('.quill-held')); await shot('4-waits'); await p.click('.quill-held .text-button'); await until('the new one', async () => /Twice/.test(await q((w, d) => d.getElementById('editor').innerHTML)), 9000); ok('changed on the computer while it is open here: waits, then shows');
  // both changed, apart
  online = false; await q((w, d) => { const e = d.getElementById('editor'); e.lastElementChild.textContent = 'phone words'; e.dispatchEvent(new w.Event('input', { bubbles: true })); }); await sleep(1500); await q((w, d) => d.getElementById('backBtn').click()); await sleep(500);
  pc.write('q', at[0], pc.here.q.get(at[0]).body.replace('said the phone', 'computer words')); await pc.go(code); online = true; await both(); await both();
  let all = (await docs()).map(d => d.html).join(); assert(/phone words/.test(all) && /computer words/.test(all)); assert.equal((await docs()).length, 3); assert(pc.all('q').join().includes('phone words') && pc.all('q').join().includes('computer words')); await shot('5-both'); ok('both changed: both versions on both');
  // removed on the computer
  const one = [...pc.here.q].find(([, x]) => /dog/.test(x.body))[0]; pc.remove('q', one); await both(); assert(!(await docs()).some(d => /dog/.test(d.html))); await p.click('.maya-back').catch(() => {}); await q((w, d) => d.querySelector('.maya-back')?.click()).catch(() => {}); await sleep(300);
  await panel(); await texts(); await p.evaluate(() => { for (const id of ['step-aside', 'step-happened']) document.getElementById(id).open = true; document.getElementById('step-aside').scrollIntoView(); }); await shot('6-aside'); assert(/Chapter one.*?, removed/.test(await p.textContent('#step-aside-list')), await p.textContent('#step-aside-list'));
  await p.evaluate(() => [...document.querySelectorAll('.aside-row')].find(x => /Chapter one/.test(x.textContent)).querySelector('button').click()); await sleep(500); await both(); assert((await docs()).some(d => /dog/.test(d.html)) && pc.all('q').some(x => /dog/.test(x))); ok('removed there: gone here, kept aside, and back');
  // removed on the phone; a card removed on the phone
  await p.click('#close-texts'); await sleep(300); await p.click('#open-quill'); await sleep(500); await q((w, d) => { w.confirm = () => true; const c = [...d.querySelectorAll('.doc-item')].find(x => /Chapter one/.test(x.textContent)); c.querySelector('.doc-del').click(); }); await sleep(800);
  const sure = await q((w, d) => [...d.querySelectorAll('button')].filter(b => b.offsetParent && /^(Delete|Yes, delete)/.test(b.textContent.trim())).map(b => b.textContent)); if (sure.length && (await docs()).some(d => /dog/.test(d.html))) await q((w, d) => [...d.querySelectorAll('button')].filter(b => b.offsetParent && /^Delete/.test(b.textContent.trim())).at(-1).click());
  await sleep(600); await both(); assert(!(await docs()).some(d => /dog/.test(d.html)), 'deleted on the phone'); assert(!pc.all('q').some(x => /dog/.test(x)), 'and on the computer'); await q((w, d) => d.querySelector('.maya-back').click()); await sleep(300);
  await p.click('#open-notes'); await sleep(300); await p.evaluate(() => [...document.querySelectorAll('.note-card')].find(c => /milk/.test(c.querySelector('textarea').value)).querySelector('.note-remove').click()); await sleep(300); await both(); assert.deepEqual(pc.all('s'), ['["from the computer",2]']);
  pc.write('s', 'card', '["from the computer, again",3]'); await both(); assert.deepEqual(await wall(), ['from the computer, again']); await shot('7-notes'); await p.click('#close-notes'); ok('removals from the phone, and a card changed on the computer');
  // the phone's storage for Quill is emptied by the system: nothing is removed elsewhere, and all comes back
  const n = pc.all('q').length; await p.evaluate(() => new Promise(done => { const o = indexedDB.open('quill', 1); o.onsuccess = () => { const t = o.result.transaction('docs', 'readwrite'); t.objectStore('docs').clear(); t.oncomplete = () => { o.result.close(); done(); }; }; })); await p.evaluate(() => { window.__past = Date.now; Date.now = () => window.__past() + 3600000; }); await both(); await both(); await p.evaluate(() => { Date.now = window.__past; }); assert.equal(pc.all('q').length, n); assert.equal((await docs()).length, n); ok('texts lost by the phone come back');
  // everything erased here: the computer keeps all
  await p.click('#menu-button'); await sleep(300); await p.click('#clear-all'); await until('erased', () => p.isVisible('#ask')); await sleep(800); await pc.go(code); assert.equal(pc.all('q').length, n); assert.equal(pc.all('s').length, 1); ok('erasing this iPhone removes nothing on the computer');
  assert.equal(problems, 0);
} catch (e) { failed = 1; console.log('FAILED', e.stack.slice(0, 700)); await shot('failed').catch(() => {}); }
await browser.close(); site.kill(); process.exit(failed);
