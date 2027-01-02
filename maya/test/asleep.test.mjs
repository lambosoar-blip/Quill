// Notes in step although the iPhone puts Maya to sleep: storage that breaks off or never answers, a request that hangs, a window left
// behind. What iOS does to a page that is put aside can't be had on this machine, so each of these is done to the page on purpose.
// `node maya/test/asleep.test.mjs [storage|silent|line|window]`, with a service as in tasks.test.mjs. PAGE=<repo> tries another version of the page.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert';
import { device } from './step.test.mjs';
const { chromium } = createRequire(import.meta.url)('playwright'), ROOT = process.env.PAGE ? `${process.env.PAGE}/` : new URL('../../', import.meta.url).pathname, PART = process.argv[2], PICTURES = '', PORT = 8100 + Math.floor(Math.random() * 800), SITE = `http://127.0.0.1:${PORT}/`, SERVICE = 'http://127.0.0.1:8994';
if (PICTURES) mkdirSync(PICTURES, { recursive: true });
const site = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' }), sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, test, ms = 15000) => { for (const stop = Date.now() + ms; Date.now() < stop; await sleep(80)) { const r = await test(); if (r) return r; } throw new Error(`waited in vain: ${what}`); };
const browser = await chromium.launch({ channel: 'chromium' }), context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Indian/Antananarivo', viewport: { width: 390, height: 760 }, deviceScaleFactor: 2 });
let stuck = false, problems = 0, online = true, t0 = Date.now(), failed = 0;
await context.route('https://quill.lambosoar.workers.dev/**', async route => { if (stuck) return new Promise(() => {}); if (!online) return route.abort(); const q = route.request(), r = await fetch(SERVICE + new URL(q.url()).pathname, { method: q.method(), headers: { Authorization: q.headers().authorization || '' }, body: q.postData() }); return route.fulfill({ status: r.status, headers: { 'access-control-allow-origin': '*' }, body: await r.text() }); });
const p = await context.newPage(); p.on('pageerror', e => { problems++; console.log('PAGE', String(e).slice(0, 300)); }); p.on('dialog', d => d.accept()); p.on('console', m => { if (/Step|step:/.test(m.text())) console.log('   ', m.text().slice(0, 300)); });
const shot = async n => { if (PICTURES) { await sleep(400); await p.screenshot({ path: `${PICTURES}/${n}.png` }); } }, ok = what => { console.log(`ok  ${what} (${Date.now() - t0} ms)`); t0 = Date.now(); };
const q = (f, a) => p.evaluate(new Function(`return async () => { const w = document.querySelector('.quill-frame').contentWindow, d = w.document; return await (${f})(w, d, ${JSON.stringify(a) ?? 'undefined'}); }`)());
const docs = () => p.evaluate(() => new Promise(done => { const o = indexedDB.open('quill', 1); o.onupgradeneeded = () => o.result.createObjectStore('docs', { keyPath: 'id' }); o.onsuccess = () => { const g = o.result.transaction('docs').objectStore('docs').getAll(); g.onsuccess = () => { o.result.close(); done(g.result); }; }; }));
const put = d => p.evaluate(d => new Promise(done => { const o = indexedDB.open('quill', 1); o.onupgradeneeded = () => o.result.createObjectStore('docs', { keyPath: 'id' }); o.onsuccess = () => { const t = o.result.transaction('docs', 'readwrite'); t.objectStore('docs').put(d); t.oncomplete = () => { o.result.close(); done(); }; }; }), d);
const doc = (id, html, at = Date.now()) => ({ id, title: html.replace(/<[^>]+>/g, ' ').trim().slice(0, 30), html, snippet: '', created: at, updated: at });
const wall = () => p.$$eval('.note-card textarea', all => all.map(x => x.value)), panel = async () => { await p.click('#menu-button'); await sleep(250); await p.click('#show-sync'); await sleep(350); }, shut = () => p.click('#close-sync');
const now = async () => { await p.evaluate(() => document.querySelector('#sync-now').click()); await sleep(900); };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
// The storage and the locks can be made to fail, and the page can be put aside.
const sleepy = () => { const t = IDBDatabase.prototype.transaction; window.__fail = { once: 0, silent: false }; let hidden = false; Object.defineProperty(document, 'hidden', { get: () => hidden }); Object.defineProperty(document, 'visibilityState', { get: () => hidden ? 'hidden' : 'visible' });
  window.__aside = yes => { hidden = yes; document.dispatchEvent(new Event('visibilitychange')); };
  IDBDatabase.prototype.transaction = function (...a) { if (this.name === 'maya-step' && (this.__born || 0) < (window.__fail.before || 0)) throw new DOMException('Connection to Indexed Database server lost. Refresh the page to try again', 'UnknownError'); const x = t.apply(this, a); if (this.name !== 'maya-step') return x; if (window.__fail.once > 0) { window.__fail.once--; setTimeout(() => { try { x.abort(); } catch { /* over */ } }, 0); }
    if (window.__fail.silent) { const f = { objectStore: () => new Proxy({}, { get: () => () => ({}) }) }; return f; } return x; };
  const o = IDBFactory.prototype.open; IDBFactory.prototype.open = function (...a) { const q = o.apply(this, a); q.addEventListener('success', () => { q.result.__born = Date.now(); window.__opened = (window.__opened || 0) + 1; if (window.__fail.silent && a[0] === 'maya-step') window.__fail.silent = false; }); return q; }; };
const code = async () => { await panel(); await p.click('#sync-begin'); await until('in step', async () => /In step/.test(await p.textContent('#sync-last'))); const c = await p.textContent('#sync-code'); await shut(); return c; };
const cards = () => p.evaluate(() => new Promise(done => { const o = indexedDB.open('maya-things', 1); o.onsuccess = () => { const g = o.result.transaction('notes').objectStore('notes').getAll(); g.onsuccess = () => { o.result.close(); done(g.result.map(n => n.text)); }; }; }));
const start = async () => { await p.goto(`${SITE}maya/manifest.webmanifest`); await p.evaluate(async () => { const { openDB } = await import('/maya/src/storage.js'), db = await openDB(); for (const [key, value] of [['model', 'haiku'], ['traits', 'Dry and kind.'], ['geminiKey', 'g'], ['claudeKey', 'sk-ant-api03-test_Key']]) await db.put('settings', { key, value }); });
  await p.goto(`${SITE}maya/`); await p.waitForSelector('#app:not(.hidden)'); await until('ready', () => p.isEnabled('#send')); await p.evaluate(sleepy); };
const comes = async (pc, c, word, most = 60000) => { pc.write('s', word, `["${word}",1]`); await pc.go(c); const at = Date.now(); await until(`${word} comes`, async () => (await cards()).includes(word), most); return Math.round((Date.now() - at) / 1000); };
const goes = async (pc, c, word, most = 60000) => { await p.fill('#message-input', `Note: ${word}`); await p.click('#send'); const at = Date.now(); await until(`${word} goes`, async () => { await pc.go(c); return pc.all('s').join().includes(word); }, most); return Math.round((Date.now() - at) / 1000); };
const parts = {
  async storage(pc, c) { await p.evaluate(() => { window.__fail.once = 1; }); ok(`a write that broke off: the next card comes after ${await comes(pc, c, 'after the break')} s`); ok(`and goes after ${await goes(pc, c, 'broken here')} s`);
    await p.evaluate(() => { window.__fail.before = Date.now() + 1; }); ok(`the storage was lost while asleep: comes after ${await comes(pc, c, 'after the loss')} s`); },
  async silent(pc, c) { await p.evaluate(() => { window.__fail.silent = true; }); ok(`storage that never answers: comes after ${await comes(pc, c, 'after the silence', 90000)} s`); ok(`and goes after ${await goes(pc, c, 'silent here')} s`); },
  async line(pc, c) { stuck = true; await p.fill('#message-input', 'Note: written and left'); await p.click('#send'); await sleep(3000); await p.evaluate(() => window.__aside(true)); await sleep(1500); stuck = false; await p.evaluate(() => window.__aside(false)); ok(`a request that hung while asleep: comes after ${await comes(pc, c, 'after the sleep', 40000)} s`); await until('the other goes', async () => { await pc.go(c); return pc.all('s').join().includes('written and left'); }, 20000); ok('and what was written before goes'); },
  async window(pc, c) { const other = await context.newPage(); await other.goto(`${SITE}maya/manifest.webmanifest`); await p.goto(`${SITE}maya/manifest.webmanifest`); await sleep(400); await other.evaluate(() => { navigator.locks.request('maya-step', () => new Promise(() => {})); }); await sleep(300); await p.goto(`${SITE}maya/`); await until('ready', () => p.isEnabled('#send')); ok(`a window left behind: comes after ${await comes(pc, c, 'in spite of the window')} s`); ok(`and goes after ${await goes(pc, c, 'here too')} s`); }
};
try {
  await start(); const c = await code(), pc = device('pc', {}); ok(`at first: comes after ${await comes(pc, c, 'the first')} s`); await parts[PART](pc, c);
} catch (error) { failed = 1; console.log('FAILED', error.message, '|', await p.evaluate(() => [document.querySelector('#step-last')?.textContent, document.querySelector('#step-problem')?.textContent].join(' / ')).catch(() => '')); }
assert.equal(problems, 0); await browser.close(); site.kill(); console.log(failed ? 'FAILED' : 'all well'); process.exit(failed);
