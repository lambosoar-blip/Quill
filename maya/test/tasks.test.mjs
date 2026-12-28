// Tasks and reminders: the real page, the real Mac mind and the real sync service, with a pretend Google and a pretend Apple.
// Run `npm install` in sync-service first, then `node maya/test/tasks.test.mjs [folder for pictures]`.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, rmSync, mkdirSync } from 'node:fs';
import { createHmac, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import vm from 'node:vm';
import assert from 'node:assert';
process.env.TZ = 'Indian/Antananarivo';
const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = new URL('../../', import.meta.url).pathname, SERVICE = 'http://127.0.0.1:8794', PAGE = 'http://127.0.0.1:8084/maya/', PICTURES = process.argv[2], hex = h => Buffer.from(h, 'hex');
if (PICTURES) mkdirSync(PICTURES, { recursive: true });
const woken = [], apple = createServer((q, r) => { woken.push(q.url); r.writeHead(201); r.end(); }).listen(8793), kept = `/tmp/maya-tasks-${process.pid}`;
const kids = [spawn('npx', ['wrangler', 'dev', '--port', '8794', '--local', '--persist-to', kept, '--var', 'PUSH_TEST:http://127.0.0.1:8793'], { cwd: `${ROOT}sync-service`, detached: true, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } }),
  spawn('python3', ['-m', 'http.server', '8084', '--bind', '127.0.0.1'], { cwd: ROOT, detached: true, stdio: 'ignore' })];
const end = code => { kids.forEach(k => { try { process.kill(-k.pid); } catch { /* gone */ } }); apple.close(); rmSync(kept, { recursive: true, force: true }); process.exit(code); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, test, ms = 15000) => { for (const stop = Date.now() + ms; Date.now() < stop; await sleep(100)) if (await test()) return; throw new Error(`waited in vain: ${what}`); };

const two = n => String(n).padStart(2, '0'), day = t => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; }, clock = t => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
function macMaya() { // brain.js as in the Mac app, with the network of this computer
  const files = {}, notes = [], host = {
    clock: Date.now, read: n => (n in files ? files[n] : null), write: (n, t) => { files[n] = t; }, wait: (id, ms) => setTimeout(() => box.Brain.httpDone(id), ms),
    http: (id, method, url, headers, body) => {
      if (!url.startsWith(SERVICE)) return setTimeout(() => box.Brain.httpDone(id, 200, '{}', '', ''));
      fetch(url, { method, headers: JSON.parse(headers), body }).then(async r => box.Brain.httpDone(id, r.status, await r.text(), '', ''), () => box.Brain.httpDone(id, 0, '', '', ''));
    },
    changed() {}, notify: (a, b) => notes.push([a, b]), speak() {}, hush() {}, open() {}, log: s => console.log('Mac:', s), onScreen: () => false, files() {}, login() {}, atLogin: () => false, voices: () => '[]', sync: SERVICE,
    dice: n => [...randomBytes(n)], hmac: (key, code, text) => createHmac('sha256', key ? hex(key) : code).update(text).digest('hex'),
    lock(enc, mac, id, words) { const iv = randomBytes(16), c = createCipheriv('aes-256-cbc', hex(enc), iv), b = Buffer.concat([Buffer.from([1]), iv, c.update(words), c.final()]); return Buffer.concat([b, createHmac('sha256', hex(mac)).update(b).update(id).digest()]).toString('base64'); },
    unlock(enc, mac, id, blob) { const b = Buffer.from(blob, 'base64').subarray(0, -32), d = createDecipheriv('aes-256-cbc', hex(enc), b.subarray(1, 17)); return Buffer.concat([d.update(b.subarray(17)), d.final()]).toString(); }
  };
  const box = vm.createContext({ host }); for (const f of ['maya/src/sync.js', 'mac/Maya/app/brain.js']) vm.runInContext(readFileSync(ROOT + f, 'utf8'), box);
  const m = { notes, do: (name, a) => box.Brain.command(name, JSON.stringify(a || {})), tick: () => box.Brain.tick(), state: () => JSON.parse(box.Brain.state()), task: title => m.state().tasks.find(t => t.title === title) };
  box.Brain.start(); m.do('set', { name: 'life', value: false }); m.do('pauseTask', { id: m.state().tasks[0].id });
  return m;
}
try {
  await until('the service', () => fetch(SERVICE).then(r => r.ok, () => false), 45000);
  const browser = await chromium.launch({ channel: 'chromium' }), context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Indian/Antananarivo', permissions: ['notifications'], viewport: { width: 390, height: 760 }, deviceScaleFactor: 2 });
  await context.addInitScript(() => { PushManager.prototype.subscribe = async () => ({ endpoint: 'http://127.0.0.1:8793/phone' }); });
  await context.route('https://quill.lambosoar.workers.dev/**', async route => { const q = route.request(), r = await fetch(SERVICE + new URL(q.url()).pathname, { method: q.method(), headers: { Authorization: q.headers().authorization || '' }, body: q.postData() || undefined }).catch(() => null); return r ? route.fulfill({ status: r.status, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: await r.text() }) : route.abort(); });
  let google = () => ({ text: 'Hm.' }), problems = 0; const asked = [];
  await context.route('https://generativelanguage.googleapis.com/**', route => { const headers = { 'access-control-allow-origin': '*' }; if (route.request().method() === 'GET') return route.fulfill({ headers, body: '{}' }); const b = route.request().postDataJSON(), r = b.contents.at(-1).parts[0].functionResponse?.response.result; asked.push({ model: /models\/(.*?):/.exec(route.request().url())[1], b });
    return route.fulfill({ headers, contentType: 'text/event-stream', body: `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [google(r)] }, finishReason: 'STOP' }] })}\n\n` }); });
  const p = await context.newPage(); p.on('pageerror', e => { problems++; console.log('PAGE', e); }); p.on('dialog', d => d.accept());
  const shot = async n => { if (PICTURES) { await sleep(350); await p.screenshot({ path: `${PICTURES}/${n}.png` }); } };
  const theirs = () => p.evaluate(() => new Promise(done => { const o = indexedDB.open('maya-local-db'); o.onsuccess = () => { const g = o.result.transaction('settings').objectStore('settings').get('theirs'); g.onsuccess = () => { o.result.close(); done(g.result?.value || {}); }; }; }));
  const ask = async (text, tool, args, end = 'There.') => { let heard; google = r => r === undefined && tool ? { functionCall: { name: tool, args }, thoughtSignature: 'sig' } : (heard = r, { text: end }); const n = await p.locator('.message.assistant').count(); await p.fill('#message-input', text); await p.click('#send'); await until(text, async () => await p.locator('.message.assistant').count() > n && await p.isEnabled('#send')); return heard; };
  const said = () => p.$$eval('.message.assistant', all => all.map(x => x.textContent)), panel = async name => { await p.click('#menu-button'); await p.click(`#show-${name}`); await sleep(300); }, shut = name => p.click(`#close-${name}`);

  await p.goto(PAGE); await p.click('#ask-later'); await p.check('input[value=gemini]'); await p.fill('#key-input', 'k'); await p.click('#load-model'); await p.waitForSelector('#message-input'); await until('ready', () => p.isEnabled('#send'));
  // on the iPhone alone: a reminder from the conversation, and an honest no to a look-up
  const tomorrow = Date.now() + 864e5;
  assert.match(await ask('Remind me tomorrow at three to call the bank', 'save_task', { title: 'Call the bank', what: 'Call the bank about the transfer.', kind: 'remind', every: 'once', date: day(tomorrow), time: '15:00' }, 'Tomorrow at three, the bank. I shall be insufferable about it.'), /^Saved: once, \d{4}-\d\d-\d\d at 15:00\. Next time: tomorrow at 15:00\. While Maya is closed/);
  assert.match((await said()).at(-1), /insufferable about it\.Call the bank · tomorrow at 15:00Remind me also/); await shot('1-asked');
  assert.match(JSON.stringify(asked.at(-1).b.contents), /"thoughtSignature":"sig"/); assert.deepEqual(asked.at(-1).b.tools[0].functionDeclarations.map(t => t.name), ['save_task', 'delete_task']);
  assert.match(await ask('And look up the news every day', 'save_task', { title: 'News', what: 'The news', kind: 'search', every: 'day', time: '08:00' }), /Not saved: Here only reminders/);
  assert.match(await ask('Yesterday?', 'save_task', { title: 'Old', what: 'Old', kind: 'remind', every: 'once', date: '2020-01-01', time: '08:00' }), /already passed/);
  // allowed with the button under her answer; this switches the sync on
  await p.locator('.message button', { hasText: 'Remind me also' }).first().click(); await panel('tasks'); await until('reminders on', async () => /also when Maya is closed/.test(await p.textContent('#tasks-reminding'))); assert.match(await p.textContent('#tasks-list'), /Call the bankNext: tomorrow at 15:00/); await shot('2-tasks'); await shut('tasks');
  // the Mac joins: it gets the task, and the iPhone may now ask for look-ups
  await panel('sync'); const code = await p.textContent('#sync-code'); await shut('sync');
  const mac = macMaya(); mac.do('setKey', { key: 'k' }); await sleep(100); mac.do('begin', { name: 'Lam', personality: '' }); mac.do('syncJoin', { code });
  await until('the task on the Mac', () => mac.task('Call the bank')); assert.equal(mac.task('Call the bank').next, new Date(`${day(tomorrow)}T15:00:00+03:00`).getTime());
  const step = async () => { await p.evaluate(() => document.querySelector('#sync-now').click()); mac.do('syncNow'); await sleep(400); };
  await until('the Mac to be known', async () => { await step(); return (await theirs())['p:mac']; });
  assert.match(await ask('Now look up the news every day', 'save_task', { title: 'News', what: 'The news in Antananarivo', kind: 'search', every: 'day', time: '08:00' }), /Saved: every day at 08:00/); await until('the look-up on the Mac', async () => { await step(); return mac.task('News')?.kind === 'search'; });
  // changed on the Mac, seen on the iPhone; deleted on the iPhone, gone on the Mac
  mac.do('saveTask', { id: mac.task('News').id, time: '07:15' }); await until('the change', async () => { await step(); return Object.values(await theirs()).some(t => t.time === '07:15'); });
  const id = mac.task('News').id; assert.equal(await ask('Forget the news', 'delete_task', { id }), 'Deleted.'); await until('gone on the Mac', async () => { await step(); return !mac.task('News'); }); assert(mac.task('Call the bank'));

  // set on the Mac for the coming minute: the closed iPhone is woken, and opening it shows the reminder once
  const at = Math.ceil((Date.now() + 12000) / 60000) * 60000; mac.do('saveTask', { title: 'Oven', what: 'Take the bread out.', kind: 'remind', every: 'once', date: day(at), time: clock(at) });
  await until('both in step', async () => { await step(); return Object.values(await theirs()).some(t => t.title === 'Oven'); }); await sleep(800); await p.goto('about:blank');
  await until('the wake-up call', () => woken.length, 80000); assert.deepEqual(woken, ['/phone']);
  const worker = await context.newPage(), cdp = await context.newCDPSession(worker); let where; cdp.on('ServiceWorker.workerRegistrationUpdated', e => { where = e.registrations.find(r => r.scopeURL.endsWith('/maya/'))?.registrationId || where; });
  await cdp.send('ServiceWorker.enable'); await worker.goto(`${PAGE}icons/icon-192.png`); await until('the worker', () => where);
  await worker.evaluate(to => new Promise(done => { const o = indexedDB.open('maya-local-db'); o.onsuccess = () => { const s = o.result.transaction('settings', 'readwrite').objectStore('settings'), g = s.get('pass'); g.onsuccess = () => { g.result.value.address = to; s.put(g.result).onsuccess = () => { o.result.close(); done(); }; }; }; }), SERVICE);
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: 'http://127.0.0.1:8084', registrationId: where, data: '' });
  const shown = () => worker.evaluate(async () => (await (await navigator.serviceWorker.getRegistration('/maya/')).getNotifications()).map(n => [n.title, n.body])); await until('the notification', async () => (await shown()).length); assert.deepEqual(await shown(), [['Oven', 'Take the bread out.']]); await worker.close();
  mac.tick(); await until('the reminder on the Mac', () => mac.notes.some(n => n[0] === 'Oven')); await p.goto(PAGE); await p.waitForSelector('.message'); await until('the reminder on the iPhone', async () => (await said()).some(t => /Take the bread out/.test(t))); await step(); await step(); mac.tick(); await sleep(500);
  assert.equal((await said()).filter(t => /Take the bread out/.test(t)).length, 1); assert.equal(mac.state().messages.filter(m => /bread out/.test(m.text)).length, 1); assert.equal(mac.notes.filter(n => n[0] === 'Oven').length, 1); assert(mac.task('Oven').paused); await shot('3-given');
  await browser.close(); assert.equal(problems, 0); console.log('All well.'); end(0);
} catch (error) { console.log(error); end(1); }
