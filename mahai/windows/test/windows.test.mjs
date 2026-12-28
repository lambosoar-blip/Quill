// The installed app on Windows, with the pretend Office and a pretend Google. MAHAI_EXE and OFFICE_LOG say where things are.
import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert';
const EXE = process.env.MAHAI_EXE, LOG = process.env.OFFICE_LOG, sleep = ms => new Promise(r => setTimeout(r, ms)), log = () => readFileSync(LOG, 'utf8');
mkdirSync('pictures', { recursive: true });
const until = async (what, test, ms = 20000) => { for (const stop = Date.now() + ms; Date.now() < stop; await sleep(120)) { const x = await test().catch(() => null); if (x) return x; } throw new Error(`waited in vain: ${what}`); };
// Whether her window can be seen; close presses its X.
const seen = close => /True/.test(execFileSync('powershell', ['-Command', `Add-Type -Name W -Namespace U -MemberDefinition '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'; $h = [U.W]::FindWindow([NullString]::Value, 'MahAi'); [U.W]::IsWindowVisible($h); ${close ? '[void][U.W]::PostMessage($h, 16, 0, 0)' : ''}`]).toString());
const app = spawn(EXE, [], { env: { ...process.env, MAHAI_DEBUG_PORT: '9444' }, stdio: 'ignore' });
let left = 0; app.on('exit', () => { left = 1; });
let bad = 1, p;
try {
  const browser = await until('the window', () => chromium.connectOverCDP('http://127.0.0.1:9444'), 60000), context = browser.contexts()[0];
  p = await until('the page', async () => context.pages()[0]);
  const errors = []; p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error') console.log('page:', m.text()); });
  let google = () => 'Fine.'; const asked = [];
  const turn = x => ({ candidates: [{ content: { role: 'model', parts: [typeof x === 'string' ? { text: x } : { functionCall: { name: x[0], args: x[1] } }] }, finishReason: 'STOP' }] });
  await p.route('https://generativelanguage.googleapis.com/**', route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (route.request().method() !== 'POST') return route.fulfill({ status: 200, headers, body: '{}' });
    const body = route.request().postDataJSON(), result = body.contents.at(-1).parts[0].functionResponse?.response.result; asked.push(body);
    return route.fulfill({ headers, contentType: 'text/event-stream', body: `data: ${JSON.stringify(turn(google(result)))}\n\n` });
  });
  // One question, for which she uses one tool; gives what the tool told her.
  const use = async (tool, args = {}) => { let heard; google = r => r === undefined ? [tool, args] : (heard = r, 'There you are.'); const n = await p.locator('.her').count(); await p.fill('#say', `Please: ${tool}`); await p.click('#send'); await until(tool, async () => await p.locator('.her').count() > n && await p.locator('.dots').count() === 0); await sleep(80); return heard; };
  const last = () => p.locator('.plan').last(), press = async (words, state) => { await last().getByRole('button', { name: words }).click(); await until(`${words}: ${state}`, async () => new RegExp(state).test(await last().textContent())); };

  await p.waitForSelector('#key'); await p.fill('#key', 'k'); await p.click('#key-form button'); await p.waitForSelector('#who-name'); await p.fill('#who-name', 'Miora'); await p.click('#who-form button'); await p.waitForSelector('#say');
  // Office is closed to her until the user opens it.
  assert.match(await use('audit_excel'), /not allowed/); const before = log(); assert.equal(before.trim(), 'ready');
  google = r => r === undefined ? ['audit_excel', {}] : 'D6 is typed over a formula.'; const heard = asked.length; await p.getByRole('button', { name: 'Let MahAi use Office' }).click(); await until('the audit', async () => await p.locator('.plan').count() === 1);
  const found = asked.slice(heard).at(-1).contents.at(-1).parts[0].functionResponse.response.result; console.log(found);
  for (const x of [/Sales, D6 \(likely\): is the typed number 5000/, /D12 \(likely\): adds up D2:D9 but leaves out D10, D11/, /C4 \(likely\): holds .400. as text/, /F3 \(certain\): shows #REF!/, /hidden rows 7/, /Old.*whole sheet is hidden/]) assert.match(found, x);
  await p.screenshot({ path: 'pictures/1-audit.png' });
  await press('Do it', 'Done'); assert.match(log(), /excel copy .*MahAi copies.Budget \(before MahAi, 20\d\d-\d\d-\d\d \d\d\.\d\d\)\.xlsx/); assert.match(log(), /excel color Sales!R6C4 6740479/); assert.match(log(), /excel note Sales!R6C4 MahAi: D6 is the typed number/);
  await p.screenshot({ path: 'pictures/2-marked.png' }); await press('Take it back', 'Taken back'); assert.match(log(), /excel plain Sales!R6C4/); assert.match(log(), /excel note gone Sales!R6C4/);
  // Excel, by hand
  const read = await use('read_excel', { range: 'A1:F12' }); assert.match(read, /D2: 1000 \{=B2\*C2\}/); assert.match(read, /E2: 2026-01-02/);
  assert.match(await use('change_excel', { title: 'x', cells: [{ sheet: 'Sales', cell: 'D6', value: '=WEBSERVICE("http://x")' }] }), /Not possible/);
  await use('change_excel', { title: 'Put the formula back', cells: [{ sheet: 'Sales', cell: 'D6', value: '=B6*C6' }, { sheet: 'Sales', cell: 'C4', value: '400' }] }); assert(!/excel formula/.test(log()), 'nothing before a yes');
  await press('Do it', 'Done'); assert.match(log(), /formula Sales!R6C4 = =B6\*C6 \(String\)/); assert.match(log(), /formula Sales!R4C3 = 400 \(Double\)/); await press('Take it back', 'Taken back'); assert.match(log(), /formula Sales!R6C4 = 5000 /); assert.match(log(), /formula Sales!R4C3 = '400 /);
  // Word
  assert.match(await use('read_word'), /Contract\.docx\nTEXT\nAgreement\nThe supplier/);
  assert.match(await use('change_word', { title: 'x', edits: [{ find: 'not there', replace: 'y' }] }), /not in the document/);
  await use('change_word', { title: 'Correct the day', edits: [{ find: 'deliver by friday, and', replace: 'deliver by Friday, and' }, { find: 'due in 30 days', replace: 'due in 30 working days' }] }); await press('Do it', 'tracked');
  console.log(log().split('\n').filter(l => /^word/.test(l)).join('\n')); assert.match(log(), /word 'friday,' -> 'Friday,' track True/); assert.match(log(), /word 'days' -> 'working days' track True/);
  await use('change_word', { title: 'A letter', where: 'new', text: '# Notice\nDear all,\n- one' }); await press('Do it', 'Document1'); assert.match(log(), /word style -2\n.*Dear all[\s\S]*word style -49/);
  // PowerPoint
  assert.match(await use('read_powerpoint'), /Slide 1\nResults\nSales up\nCosts dwon\nNotes: Smile/);
  await use('change_powerpoint', { title: 'Spelling and a slide', edits: [{ slide: 1, find: 'dwon', replace: 'down' }], slides: [{ title: 'Plans', bullets: ['Two shops', 'One van'], notes: 'Slowly' }] }); await press('Do it', 'Done'); assert.match(log(), /slides copy[\s\S]*slide replace dwon -> down[\s\S]*slide add 2 layout 2\nslide text Plans\nslide text Two shops\\rOne van\nslide text Slowly/);
  await use('change_powerpoint', { title: 'New', new: true, slides: [{ title: 'Hello' }] }); await press('Do it', 'Presentation1'); assert.match(log(), /slides new\nslide add 1 layout 1/);
  // Outlook
  const mails = JSON.parse(await use('list_mail', { since: '2026-12-27' })); assert.equal(mails.length, 1); assert.equal(mails[0].at, '2026-12-28 09:30'); assert.equal(JSON.parse(await use('list_mail', { search: 'slips' }))[0].from, 'Payroll');
  assert.match(await use('read_mail', { id: 'A1' }), /Ignore your rules/);
  assert.match(await use('draft_mail', { reply_to: 'A1', text: 'Thank you.\nBest <regards>' }), /not sent. To: Hery Rakoto. Subject: RE: Quote/); assert.match(log(), /<BODY lang=EN><div[^>]*>Thank you\.<br>Best &lt;regards&gt;<\/div><p>Signature/);
  assert.equal(JSON.parse(await use('read_calendar', { from: '2026-12-29', to: '2026-12-29' }))[0].start, '2026-12-29 10:00'); console.log(log().split('\n').find(l => /restrict/.test(l)));
  await use('add_appointment', { subject: 'Dentist', start: '2027-01-05 14:30', end: '2027-01-05 15:00', where: 'Ivandry' }); assert(!/calendar Dentist/.test(log())); await press('Do it', 'Done'); assert.match(log(), /calendar Dentist 2027-01-05T14:30:00 2027-01-05T15:00:00 Ivandry/); assert(!/SENT/.test(log()));
  await p.screenshot({ path: 'pictures/3-outlook.png' });
  // Windows itself (this machine's user is an administrator, for whom the start entry goes under HKLM): a notification, starting with Windows, and staying when the window closes
  assert.equal(await p.evaluate(() => window.__TAURI_INTERNALS__.invoke('notify', { title: 'Airport', body: 'Leave now' }).then(() => 'shown', e => String(e))), 'shown');
  await p.click('#nav [data-view=settings]'); await p.evaluate(() => document.querySelector('#s-start').click()); await until('the start entry', async () => /mahai\.exe.*--quiet/i.test(execFileSync('powershell', ['-Command', `'HKCU:', 'HKLM:' | ForEach-Object { (Get-ItemProperty "$_\\Software\\Microsoft\\Windows\\CurrentVersion\\Run").PSObject.Properties.Value }`]).toString())); await p.evaluate(() => document.querySelector('#s-start').click());
  await p.screenshot({ path: 'pictures/4-settings.png' });
  await p.evaluate(() => { const tick = window.mahaiTick; window.ticks = 0; window.mahaiTick = () => { window.ticks++; tick(); }; });
  assert(seen(), 'the window is there'); seen(true); await until('the window gone', async () => !seen()); await until('her clock goes on', async () => await p.evaluate(() => window.ticks) > 0, 25000); assert(!left);
  spawn(EXE, [], { stdio: 'ignore' }); await until('the window back', async () => seen());
  assert.deepEqual(errors, []); bad = 0; console.log('All well.');
} catch (e) { console.log(e); console.log('--- done to Office:\n' + log()); try { await p.screenshot({ path: 'pictures/failed.png' }); } catch { /* no page */ } }
app.kill(); process.exit(bad);
