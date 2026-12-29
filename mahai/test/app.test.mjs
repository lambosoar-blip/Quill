// The real page in Chromium, twice, with the real sync service on this computer and a pretend Google. `node mahai/test/app.test.mjs [pictures]`
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { rmSync, mkdirSync } from 'node:fs';
import assert from 'node:assert';
const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = new URL('../../', import.meta.url).pathname, SERVICE = 'http://127.0.0.1:8798', PAGE = `http://127.0.0.1:8080/mahai/?service=${SERVICE}`, PICTURES = process.argv[2];
if (PICTURES) mkdirSync(PICTURES, { recursive: true });
rmSync(`${ROOT}sync-service/.wrangler`, { recursive: true, force: true });
const woken = [], maker = createServer((q, r) => { woken.push(q.url); r.writeHead(201); r.end(); }).listen(8796);
const kids = [spawn('npx', ['wrangler', 'dev', '--port', '8798', '--local', '--var', 'PUSH_TEST:http://127.0.0.1:8796'], { cwd: `${ROOT}sync-service`, detached: true, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } }),
  spawn('python3', ['-m', 'http.server', '8080', '--bind', '127.0.0.1'], { cwd: ROOT, detached: true, stdio: 'ignore' })];
const end = code => { kids.forEach(k => { try { process.kill(-k.pid); } catch { /* gone */ } }); maker.close(); process.exit(code); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, test, ms = 15000) => { for (const stop = Date.now() + ms; Date.now() < stop; await sleep(80)) if (await test()) return; throw new Error(`waited in vain: ${what}`); };

const asked = []; // every request to Google
const say = text => ({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] });
const call = (name, args) => ({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args }, thoughtSignature: 'sig' }] }, finishReason: 'STOP' }] });
let hurt = false;
let google = () => say('Fine.');
async function device(browser, options) {
  const context = await browser.newContext({ locale: 'en-GB', timezoneId: 'Indian/Antananarivo', permissions: ['notifications', 'clipboard-read', 'clipboard-write'], ...options }), page = await context.newPage();
  page.on('pageerror', e => { hurt = true; console.log('PAGE', e); });
  await context.route('https://generativelanguage.googleapis.com/**', route => {
    if (route.request().method() === 'GET') return route.fulfill({ status: route.request().headers()['x-goog-api-key'] === 'good' ? 200 : 400, body: '{"error":{"message":"API key not valid"}}' });
    const body = route.request().postDataJSON(), last = body.contents.at(-1); asked.push(body);
    const a = body.tools?.[0].google_search ? { status: 429 } : google(body, last, last.parts.at(-1).text || '');
    if (a.lost) return route.abort('connectionreset');
    if (a.status) return route.fulfill({ status: a.status, body: '{"error":{"message":"limit"}}' });
    return route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify(a)}\r\n\r\n` });
  });
  await context.route('https://mcp.parallel.ai/**', route => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, contentType: 'text/event-stream', body: `event: message\ndata: ${JSON.stringify({ result: { content: [{ type: 'text', text: JSON.stringify({ results: [{ title: 'Vanilla prices', url: 'https://www.example.com/vanilla', excerpts: ['Prices rose 4%.'], publish_date: '2026-12-20' }] }) }] } })}\n\n` }));
  await page.goto(PAGE);
  const d = { page, context, shot: async name => { if (PICTURES) { await sleep(150); await page.screenshot({ path: `${PICTURES}/${name}.png` }); } },
    go: name => page.click(`#nav [data-view=${name}]`), words: () => page.$$eval('.msg .words', n => n.map(x => x.textContent)),
    ask: async text => { const n = await page.locator('.her').count(); await page.fill('#say', text); await page.click('#send'); await until(`an answer to ${text}`, async () => await page.locator('.dots').count() === 0 && (await page.locator('.her').count() > n || await page.isVisible('#notice'))); await sleep(60); } };
  return d;
}
try {
  await until('the service', () => fetch(SERVICE).then(r => r.ok, () => false), 45000);
  const browser = await chromium.launch({ channel: 'chromium' });
  const phone = await device(browser, { viewport: { width: 390, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' });
  let p = phone.page;

  // setting up
  await p.waitForSelector('#key'); await phone.shot('1-key');
  await p.fill('#key', 'bad'); await p.click('#key-form button'); await until('the refusal', async () => /did not accept/.test(await p.textContent('#key-problem')));
  await p.fill('#key', 'good'); await p.click('#key-form button'); await p.waitForSelector('#who-text');
  assert(/dry sense of humour/.test(await p.inputValue('#who-text'))); await phone.shot('2-who');
  await p.fill('#who-name', 'Miora'); await p.click('#who-form button'); await p.waitForSelector('#say');
  assert(/Hello, Miora/.test((await phone.words())[0]));

  // what she writes before using a tool stays in the answer; a mere "one moment" does not
  const full = 'Take the lease. It costs more over five years, but it keeps the cash you need in March, and the van can go back when the contract ends.';
  const both = (text, ...c) => { const a = say(text); a.candidates[0].content.parts.push(...call(...c).candidates[0].content.parts); return a; };
  google = (body, last) => last.parts[0].functionResponse ? say('Noted, by the way.') : both(full, 'forget', { note: 'They are weighing a lease.' });
  await phone.ask('Lease or buy the van?'); assert.equal((await phone.words()).at(-1), `${full}Noted, by the way.`);
  google = (body, last) => last.parts[0].functionResponse ? say(full) : both('One moment.', 'forget', { note: 'The van is for deliveries.' });
  await phone.ask('And for deliveries?'); assert.equal((await phone.words()).at(-1), full);
  google = (body, last) => last.parts[0].functionResponse ? { candidates: [{ content: { role: 'model', parts: [] }, finishReason: 'STOP' }] } : both(full, 'forget', { note: 'Cash is tight in March.' });
  await phone.ask('Sure?'); assert.equal((await phone.words()).at(-1), full);

  // talk: a draft card, a lost connection, a search with its source, a note
  google = (body, last, text) => text.includes('mail') ? say('Here it is. I left out the word "synergy". You are welcome.\n\n```draft\nDear Mr Rakoto,\n\nThank you for your patience. The contract will reach you on Tuesday.\n\nKind regards,\nMiora\n```') : say('Fine.');
  await phone.ask('Write a short mail to Mr Rakoto: the contract comes Tuesday');
  assert.equal(await p.locator('.draft').count(), 1); assert(/called Miora/.test(asked.at(-1).systemInstruction.parts[0].text));
  await p.locator('.draft button').first().click(); assert(/^Dear Mr Rakoto[\s\S]*Miora$/.test(await p.evaluate(() => navigator.clipboard.readText())));
  let tries = 0; google = () => ++tries === 1 ? { lost: true } : say('Second time lucky.');
  await phone.ask('Are you there?'); assert(/Second time lucky/.test((await phone.words()).at(-1)));
  google = (body, last) => last.parts[0].functionResponse ? say('Vanilla is up **4%** this month [1]. Someone\u2019s pudding just got political.') : call('search_web', { question: 'Vanilla price in December 2026', phrases: ['vanilla price december 2026'] });
  await phone.ask('What is vanilla doing?'); assert.equal(await p.locator('.her sup a').last().getAttribute('href'), 'https://www.example.com/vanilla'); assert(asked.at(-1).contents.at(-2).parts[0].thoughtSignature, 'the signature goes back');
  google = (body, last) => last.parts[0].functionResponse ? say('Noted.') : call('remember', { note: 'Board meetings are on the first Monday' });
  await phone.ask('Board meetings are always on the first Monday.');
  // nothing in her words can become part of the page
  google = () => say('<img src=x onerror="window.hurt=1"> [x](javascript:alert(1))'); await phone.ask('Try me'); assert.equal(await p.locator('.her img').count(), 0); assert.equal(await p.evaluate(() => window.hurt), undefined);

  // files: a PDF and a photo go with the question and with the next one; an Office file is refused with a way out
  const pdf = Buffer.from('%PDF-1.4 pretend'), png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await p.setInputFiles('#pick', [{ name: 'Contract.pdf', mimeType: 'application/pdf', buffer: pdf }, { name: 'Whiteboard.png', mimeType: 'image/png', buffer: png }, { name: 'Budget.xlsx', mimeType: 'application/octet-stream', buffer: pdf }]);
  await until('the files', async () => await p.locator('#tray .chip').count() === 2); assert(/Budget.xlsx: she can.t read Office/.test(await p.textContent('#tray'))); await phone.shot('3b-files');
  google = () => say('Clause 7 lets them leave with a week\u2019s notice (page 3). I would not call that a contract so much as a mood.'); await phone.ask('Anything odd in this?');
  const kinds = body => body.contents.flatMap(c => c.parts).filter(x => x.inlineData).map(x => [x.inlineData.mimeType, Buffer.from(x.inlineData.data, 'base64').subarray(0, 4).toString('latin1')]);
  assert.deepEqual(kinds(asked.at(-1)), [['application/pdf', '%PDF'], ['image/jpeg', '\xff\xd8\xff\xe0']]); await phone.shot('3c-files');
  await phone.ask('And who signs it?'); assert.equal(kinds(asked.at(-1)).length, 2); assert.equal(await p.locator('#tray .chip').count(), 0);

  // a reminder: the mark appears only because it is saved
  const day = await p.evaluate(() => { const d = new Date(Date.now() + 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  google = (body, last) => last.parts[0].functionResponse ? say(/Saved/.test(last.parts[0].functionResponse.response.result) ? 'Tomorrow at 15:00. The bank won\u2019t know what hit it.' : 'Not saved.') : call('save_task', { title: 'Call the bank', what: 'Call the bank about the transfer.', kind: 'remind', every: 'once', date: day, time: '15:00' });
  await phone.ask('Remind me tomorrow at three to call the bank'); assert(/Reminder set: tomorrow, 15:00/.test(await p.locator('.set').last().textContent())); await phone.shot('3-talk');
  google = (body, last) => last.parts[0].functionResponse ? say(last.parts[0].functionResponse.response.result) : call('save_task', { title: 'Late', what: 'Too late', kind: 'remind', every: 'once', date: '2020-01-01', time: '15:00' });
  await phone.ask('Remind me yesterday'); assert(/already passed/.test((await phone.words()).at(-1))); assert.equal(await p.locator('.set').count(), 1);
  google = () => ({ status: 429 }); await phone.ask('Still there?'); assert(/limit/.test(await p.textContent('#notice')));
  google = () => say('Back again.'); await p.click('#notice button'); await until('the second try', async () => /Back again/.test((await phone.words()).at(-1)));

  // tasks by hand
  await phone.go('tasks'); await p.click('#task-new'); await phone.shot('4-task'); await p.selectOption('#t-every', 'week'); await p.fill('#t-what', 'Read the board papers'); await p.fill('#t-time', '08:15'); await p.click('#task-form .main');
  await until('the new task', async () => await p.locator('.task').count() === 2); await phone.shot('5-tasks');
  await phone.go('notes'); await until('the note', async () => /first Monday/.test(await p.textContent('#notes'))); await phone.shot('6-notes');

  // the second device takes the code
  await phone.go('settings'); await phone.shot('7-settings'); await p.click('#sync-start'); await until('the code', async () => /In step/.test(await p.textContent('#sync-last')));
  const code = await p.textContent('#sync-show'); assert.match(code, /^(\w{5}-){4}\w{5}$/);
  const desk = await device(browser, { viewport: { width: 1180, height: 760 }, deviceScaleFactor: 2, colorScheme: 'dark' }), q = desk.page;
  await q.fill('#key', 'good'); await q.click('#key-form button'); await q.click('#arrive summary');
  await q.fill('#arrive-code', code.replace(/^./, c => c === '2' ? '3' : '2')); await q.click('#arrive-form button'); await until('a wrong code', async () => /wrong letter/.test(await q.textContent('#arrive-problem')));
  await q.fill('#arrive-code', code.toLowerCase()); await q.click('#arrive-form button'); await q.waitForSelector('#say');
  await until('everything on the desk', async () => /Vanilla is up/.test((await desk.words()).join())); await sleep(300);
  assert.deepEqual(await desk.words(), await (async () => { await phone.go('talk'); await sleep(200); return phone.words(); })()); assert.equal(await q.locator('#next p').count(), 2); await desk.shot('8-desk');
  google = () => say('From the desk.'); await desk.ask('Hello from the desk'); assert.equal(kinds(asked.at(-1)).length, 0); assert(/no longer see/.test(JSON.stringify(asked.at(-1).contents))); await until('it on the phone', async () => { await p.evaluate(() => document.querySelector('#sync-now').click()); return (await phone.words()).includes('From the desk.'); });

  // reminders while closed: Apple's part is pretended, the rest is real
  await p.evaluate(() => { PushManager.prototype.subscribe = async function (o) { window.wokenWith = o.applicationServerKey.length; return { endpoint: 'http://127.0.0.1:8796/phone' }; }; });
  await phone.go('settings'); await p.click('#push-go'); await until('reminders on', async () => /also when MahAi is closed/.test(await p.textContent('#push-text')));
  assert.equal(await p.evaluate(() => window.wokenWith), 65); assert.equal(await p.textContent('#push-problem'), '');
  // The desk sets one for the coming minute; the phone, closed, is told by the service.
  await until('the desk to know', async () => { await q.evaluate(() => document.querySelector('#sync-now').click()); await sleep(400); return (await fetchKept(q, 'sync')).push; });
  const soon = await q.evaluate(() => { const d = new Date(Date.now() + (new Date().getSeconds() > 45 ? 120000 : 60000)); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; });
  await desk.go('tasks'); await q.click('#task-new'); await q.fill('#t-what', 'Leave for the airport'); await q.fill('#t-title', 'Airport'); await q.fill('#t-date', await q.evaluate(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10))); await q.fill('#t-time', soon); await q.click('#task-form .main');
  await until('the times at the service', async () => !!(await fetchKept(q, 'push'))?.posted);
  const worker = await p.evaluate(async () => (await navigator.serviceWorker.ready).active.scriptURL); assert(worker.endsWith('/mahai/sw.js'));
  await p.goto('about:blank'); // closed
  await until('the wake-up call', () => woken.length > 0, 130000); assert.deepEqual(woken, ['/phone']);
  await until('the reminder on the desk', async () => { await desk.go('talk'); return /Leave for the airport/.test((await desk.words()).at(-1)); }, 15000); await desk.shot('9-reminder');
  const cdp = await phone.context.newCDPSession(p); let where; cdp.on('ServiceWorker.workerRegistrationUpdated', e => { where = e.registrations.at(-1)?.registrationId || where; });
  await cdp.send('ServiceWorker.enable'); await p.goto('http://127.0.0.1:8080/mahai/icons/icon-192.png'); await until('the worker', () => where);
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: 'http://127.0.0.1:8080', registrationId: where, data: '' });
  const shown = () => p.evaluate(async () => (await (await navigator.serviceWorker.getRegistration('/mahai/')).getNotifications()).map(n => [n.title, n.body]));
  await until('the notification', async () => (await shown()).length > 0); assert.deepEqual(await shown(), [['Airport', 'Leave for the airport']]);
  // Opening the phone afterwards shows the reminder once.
  await p.goto(PAGE); await p.waitForSelector('#say'); await until('step', async () => (await phone.words()).includes('Leave for the airport')); await sleep(1500);
  assert.equal((await phone.words()).filter(w => w === 'Leave for the airport').length, 1);

  // opens without a connection
  await phone.context.setOffline(true); await p.reload(); await p.waitForSelector('#say'); assert((await phone.words()).length > 5); await phone.context.setOffline(false);
  // clearing goes for both, erasing ends sync and keeps everything
  await phone.go('settings'); await p.click('#clear-row button'); await p.click('#clear-row button'); await until('empty on the desk', async () => { await q.evaluate(() => document.querySelector('#sync-now').click()); return (await desk.words()).length === 0; });
  assert.equal((await fetchKept(q, 'notes')).length, 1);
  await phone.go('settings'); const erase = p.locator('#sync-buttons button').last(); await erase.click(); await erase.click(); await until('sync off', async () => p.isVisible('#sync-start'));
  await q.evaluate(() => document.querySelector('#sync-now').click()); await until('off on the desk', async () => !(await fetchKept(q, 'sync')));
  await browser.close(); assert(!hurt, 'no errors in the page'); console.log('All well.'); end(0);
} catch (error) { console.log(error); end(1); }

function fetchKept(page, name) { return page.evaluate(name => new Promise(done => { const ask = indexedDB.open('mahai', 1); ask.onsuccess = () => { const get = ask.result.transaction('kept').objectStore('kept').get(name); get.onsuccess = () => { ask.result.close(); done(get.result || null); }; }; }), name); }
