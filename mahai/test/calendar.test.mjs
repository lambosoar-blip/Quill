// The planning calendar: which task falls on which day, and the one-file page with the real sync service on this computer.
// `node mahai/test/calendar.test.mjs [pictures]`
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert';
process.env.TZ = 'Indian/Antananarivo';
const { between, days, monthDays, waiting, weekStart, good } = await import('../src/plan.js'), { hmac, lock, dice } = await import('../src/locks.js'), { makeCode, showCode } = await import('../src/sync.js'), { hm, ymd } = await import('../src/words.js');
const ROOT = new URL('../../', import.meta.url).pathname, PICTURES = process.argv[2], LOCAL = 'http://127.0.0.1:8794', on = (...a) => new Date(...a).getTime(); if (PICTURES) mkdirSync(PICTURES, { recursive: true });

// the days
const now = on(2026, 11, 29, 12), base = { kind: 'remind', since: now }, set = [
  { ...base, id: '1', title: 'Bank', every: 'once', date: '2026-12-30', time: '15:00' }, { ...base, id: '2', title: 'Old', every: 'once', date: '2026-12-28', time: '09:00', paused: true, done: true }, { ...base, id: '3', title: 'Off', every: 'day', time: '10:00', paused: true },
  { ...base, id: '4', title: 'Work', every: 'weekdays', time: '08:00', last: on(2026, 11, 29, 8) }, { ...base, id: '5', title: 'Paris', every: 'once', date: '2026-12-31', time: '23:30', zone: 'Europe/Paris' }, { ...base, id: '6', title: 'End', every: 'month', day: 31, time: '18:00' }, { ...base, id: '7', title: 'Water', every: 'hours', hours: 2, time: '09:00' }];
const from = weekStart(now), list = between(set, from, from + 7 * 864e5, now), text = days(list, from, 7).map(d => d.items.map(x => `${hm(x.at)} ${x.task.title}${x.done ? ' (done)' : ''}`).join(', '));
assert.deepEqual([ymd(from), ...text], ['2026-12-28', '09:00 Old (done)', '08:00 Work (done)', '08:00 Work, 15:00 Bank', '08:00 Work, 18:00 End', '01:30 Paris, 08:00 Work', '', '']);
assert.deepEqual(waiting(set).map(t => t.title), ['Off']); assert.equal(between(set, from, from + 7 * 864e5, now, false).length, 3);
assert.deepEqual([monthDays(now), monthDays(on(2027, 1, 10)), monthDays(on(2027, 4, 1))].map(m => [ymd(m.from), m.count]), [['2026-11-30', 35], ['2027-02-01', 28], ['2027-04-26', 42]]); assert(!good({ title: 'x', every: 'once' }) && !good({ every: 'day', time: '10:00' }));

const { chromium } = createRequire(import.meta.url)('playwright'), store = mkdtempSync(`${tmpdir()}/planning-`), file = `${store}/MahAi Planning.html`;
execFileSync('node', [`${ROOT}mahai/calendar/single.mjs`, file, LOCAL]);
const service = spawn('npx', ['wrangler', 'dev', '--port', '8794', '--local', '--persist-to', `${store}/s`], { cwd: `${ROOT}sync-service`, detached: true, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
const until = async (what, test, ms = 10000) => { for (const stop = Date.now() + ms; Date.now() < stop; await new Promise(r => setTimeout(r, 80))) if (await Promise.resolve().then(test).catch(() => 0)) return; throw new Error(`waited in vain: ${what}`); };
let bad = 1, browser, offline = false;
try {
  // a MahAi that shares a message, a note and tasks
  const code = makeCode(dice(24)), key = n => hmac(null, code.slice(0, 24), `mahai ${n}`), [room, auth, enc, mac, name] = await Promise.all(['room', 'auth', 'enc', 'mac', 'name'].map(key)), sent = [];
  const share = async (records, create) => { const put = await Promise.all(records.map(async x => { const id = (await hmac(name, null, x.k)).slice(0, 32); return { id, blob: await lock(enc, mac, id, JSON.stringify(x)) }; })); const r = await fetch(`${LOCAL}/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` }, body: JSON.stringify({ room: room.slice(0, 32), device: 'aaaaaaaaaaaaaaaa', since: 0, put, ...(create && { create }) }) }); assert.equal(r.status, 200); return (await r.json()).seq; };
  await until('the service', () => fetch(LOCAL).then(r => r.ok), 45000);
  const real = Date.now(), later = n => ymd(real + n * 864e5), task = (id, title, more) => ({ k: `k:${id}`, t: real, v: { title, what: `${title}, please.`, kind: 'remind', every: 'once', time: '15:00', date: later(1), since: real, ...more } });
  let seq = await share([{ k: 'm:1', t: 1, v: { from: 'me', text: 'A secret thing', at: 1 } }, { k: 'n:x', t: 1, v: 'A secret note' }, task('a', 'Call the bank'), task('b', '<img src=x onerror=alert(1)>', { every: 'day', kind: 'search' }), task('c', 'Broken', { time: 'soon' }), task('d', 'Far away', { date: later(40) }), task('e', 'Still water', { every: 'hours', hours: 3 })], true);

  browser = await chromium.launch(); const context = await browser.newContext({ viewport: { width: 1240, height: 860 }, deviceScaleFactor: 2, timezoneId: 'Indian/Antananarivo' }), p = await context.newPage(), errors = [];
  p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); p.on('dialog', d => { errors.push('a dialog'); d.dismiss(); });
  await context.route('https://quill.lambosoar.workers.dev/**', async route => { if (offline) return route.abort(); const q = route.request(); sent.push(q.postDataJSON()); const r = await fetch(LOCAL + new URL(q.url()).pathname, { method: 'POST', headers: { Authorization: q.headers().authorization }, body: q.postData() }); await route.fulfill({ status: r.status, headers: { 'access-control-allow-origin': '*' }, body: await r.text() }); });
  await p.goto(`file://${encodeURI(file)}`); if (PICTURES) await p.screenshot({ path: `${PICTURES}/1-enter.png` });
  await p.fill('#code', 'ABC'); assert.equal(await p.textContent('#code-count'), '3 of 25 characters'); await p.click('#open'); await until('refused', async () => /Only 3 of the 25/.test(await p.textContent('#code-problem')));
  await p.fill('#code', showCode(makeCode(dice(24)))); await p.click('#open'); await until('unknown', async () => /no MahAi is sharing/.test(await p.textContent('#code-problem')));  // Maya's code, and a code copied with the words around it
  const other = makeCode(dice(24)), mk = n => hmac(null, other.slice(0, 24), `maya ${n}`); await fetch(`${LOCAL}/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await mk('auth')}` }, body: JSON.stringify({ room: (await mk('room')).slice(0, 32), device: 'aaaaaaaaaaaaaaaa', since: 0, put: [], create: true }) });
  await p.fill('#code', `The code is: ${showCode(other)}. Keep it safe`); assert.equal(await p.inputValue('#code'), showCode(other)); await p.click('#open'); await until('told apart', async () => /This is Maya.s code/.test(await p.textContent('#code-problem')));
  errors.length = 0; // the browser itself notes the 404
  await p.fill('#code', showCode(code).toLowerCase()); await p.click('#open'); await p.waitForSelector('.pday'); const all = () => p.textContent('#app');
  assert.match(await all(), /15:00Call the bank/); assert.match(await all(), /Later, once.*Far away/); assert.match(await p.textContent('.pstrip'), /Still water, every 3 hours/); assert(!/secret|Broken/.test(await p.content())); assert.equal(await p.locator('#page img').count(), 0);
  await p.locator('.pitem', { hasText: 'Call the bank' }).click(); assert.match(await p.textContent('#card'), /Tomorrow, 15:00/); await p.keyboard.press('Escape');
  // moved and removed in MahAi
  seq = await share([{ ...task('a', 'Call the bank', { time: '16:10' }), t: real + 5 }, { k: 'k:d', t: real + 5, v: null }]); await p.evaluate(() => { const old = Date.now; Date.now = () => old() + 60000; document.dispatchEvent(new Event('visibilitychange')); }); await until('the change', async () => /16:10Call the bank/.test(await all()) && !/Far away/.test(await all()));
  assert(sent.every(b => b.put.length === 0 && !b.create), 'it only reads'); assert.equal(await share([]), seq);
  await p.reload(); await p.waitForSelector('.pday'); await p.click('#close'); assert(await p.isVisible('#enter')); await p.reload(); assert(await p.isVisible('#code')); assert(!await p.isVisible('#app'));
  // at an address the code is remembered: in a new tab, without a connection, until it is told to forget
  const HOME = 'https://planning.test/calendar/', kinds = { html: 'text/html', js: 'text/javascript', css: 'text/css' }; await context.route('https://planning.test/**', r => { const f = new URL(r.request().url()).pathname.replace(/\/$/, '/index.html'); try { r.fulfill({ contentType: kinds[f.split('.').pop()], body: readFileSync(`${ROOT}mahai${f}`) }); } catch { r.fulfill({ status: 204 }); } });
  const one = await context.newPage(); await one.goto(HOME); assert.match(await one.textContent('#code-kept'), /remembers/); await one.fill('#code', showCode(code)); await one.click('#open'); await one.waitForSelector('.pday'); await one.close();
  const two = await context.newPage(); await two.goto(HOME); await two.waitForSelector('.pday'); assert.match(await two.textContent('#app'), /16:10Call the bank/);
  offline = true; await two.reload(); await until('the code still there', async () => await two.inputValue('#code') === showCode(code) && /No connection/.test(await two.textContent('#code-problem'))); await two.click('#example'); await two.click('#close'); offline = false; await two.reload(); await two.waitForSelector('.pday');
  await two.click('#app >> text=Forget the code'); assert(await two.isVisible('#enter')); await two.reload(); await two.waitForSelector('#enter'); assert.equal(await two.inputValue('#code'), ''); assert(!JSON.stringify(await two.evaluate(() => ({ ...localStorage }))).includes(code)); await two.close();
  // the views, in the example
  await p.click('#example'); if (PICTURES) await p.screenshot({ path: `${PICTURES}/2-planning.png` }); await p.click('[data-view=week]'); assert.equal(await p.locator('.pweek td').count(), 21); if (PICTURES) await p.screenshot({ path: `${PICTURES}/3-week.png` });
  await p.click('#on'); await p.click('[data-view=month]'); assert(await p.locator('.pmonth .bit').count() > 10); if (PICTURES) await p.screenshot({ path: `${PICTURES}/4-month.png` }); const n = await p.locator('.bit').count(); await p.uncheck('#repeats'); assert(await p.locator('.bit').count() < n); await p.check('#repeats'); await p.click('#today');
  if (PICTURES) { for (const v of ['plan', 'week', 'month']) { await p.click(`[data-view=${v}]`); await p.pdf({ path: `${PICTURES}/${v}.pdf`, preferCSSPageSize: true, printBackground: false }); } await p.setViewportSize({ width: 390, height: 800 }); await p.click('[data-view=plan]'); await p.screenshot({ path: `${PICTURES}/5-phone.png` }); }
  assert.deepEqual(errors, []); bad = 0; console.log('All well.');
} catch (e) { console.log(e); }
await browser?.close(); try { process.kill(-service.pid); } catch { /* gone */ } rmSync(store, { recursive: true, force: true }); process.exit(bad);
