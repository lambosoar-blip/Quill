// Haiku beside Gemini, and the end of the models on the phone: the real page with a pretend Anthropic and a pretend Google.
// Run `node maya/test/haiku.test.mjs [folder for pictures]`.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert';
const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = new URL('../../', import.meta.url).pathname, SITE = 'http://127.0.0.1:8085/', PAGE = `${SITE}maya/`, PICTURES = process.argv[2];
if (PICTURES) mkdirSync(PICTURES, { recursive: true });
const site = spawn('python3', ['-m', 'http.server', '8085', '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, test, ms = 15000) => { for (const stop = Date.now() + ms; Date.now() < stop; await sleep(100)) if (await test()) return; throw new Error(`waited in vain: ${what}`); };
const KEY = 'sk-ant-api03-test_Key', headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

// An answer as Anthropic streams it: silent thinking, then words or a tool call.
function stream(words, call, stop = call ? 'tool_use' : 'end_turn') {
  const events = [{ type: 'message_start', message: { usage: { input_tokens: 4000, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } }, { type: 'content_block_stop', index: 0 }];
  let index = 1;
  if (words) { events.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } }); for (const w of words.match(/\S+\s*/g)) events.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: w } }); index++; }
  if (call) { events.push({ type: 'content_block_start', index, content_block: { type: 'tool_use', id: 'toolu_1', name: call.name, input: {} } }); for (const p of JSON.stringify(call.input).match(/.{1,20}/g)) events.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: p } }); }
  events.push({ type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 200 } }, { type: 'message_stop' });
  return { status: 200, headers, contentType: 'text/event-stream', body: events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('') };
}
const refuse = (status, type, message) => ({ status, headers, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type, message } }) });

let failed = 0;
const browser = await chromium.launch({ channel: 'chromium' });
try {
  await until('the site', () => fetch(PAGE).then(r => r.ok, () => false));
  // elena: whether another app that keeps models on the phone has been used in the same browser
  async function phone(elena) {
    const context = await browser.newContext({ locale: 'en-GB', viewport: { width: 390, height: 760 }, deviceScaleFactor: 2 });
    const t = { asked: [], google: [], problems: 0, answer: () => stream('Hello there.') };
    await context.route('https://api.anthropic.com/**', route => { const q = route.request(); if (q.method() === 'POST') t.asked.push({ headers: q.headers(), b: q.postDataJSON() }); return route.fulfill(t.answer(q.postDataJSON())); });
    await context.route('https://generativelanguage.googleapis.com/**', route => { t.google.push(route.request().postDataJSON()); return route.fulfill({ headers, contentType: 'text/event-stream', body: route.request().method() === 'GET' ? '{}' : `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Google here.' }] }, finishReason: 'STOP' }] })}\n\n` }); });
    await context.route('https://quill.lambosoar.workers.dev/**', route => route.abort());
    const p = t.p = await context.newPage(); p.on('pageerror', e => { t.problems++; console.log('PAGE', e); }); t.dialogs = []; p.on('dialog', d => { t.dialogs.push(d.message()); d.accept(); });
    // what version 15 left: a talk with a model on the phone, a note, and the model's files
    await p.goto(`${SITE}maya/manifest.webmanifest`);
    await p.evaluate(async elena => {
      const { openDB } = await import('/maya/src/storage.js'), db = await openDB();
      await db.put('settings', { key: 'model', value: 'cedar_abliterated' }); await db.put('settings', { key: 'traits', value: 'Dry and kind.' }); await db.put('settings', { key: 'geminiKey', value: 'g' });
      await db.put('memories', { id: 'n', content: 'Likes vanilla.', createdAt: 1 });
      await db.put('messages', { id: 'a', role: 'user', content: 'A private thing.', createdAt: 1, online: false }); await db.put('messages', { id: 'b', role: 'assistant', content: 'It stays here.', createdAt: 2, online: false });
      let dir = await navigator.storage.getDirectory(); await dir.getDirectoryHandle('maya-pieces', { create: true });
      for (const n of ['tvmjs-opfs-store', 'webllm', 'model']) dir = await dir.getDirectoryHandle(n, { create: true });
      const put = async (name, text) => { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close(); };
      for (const [name, url] of [['own', 'https://huggingface.co/RaiseRuntimeError/Huihui-Qwen3.5-2B-abliterated-q4f16_1-MLC/resolve/main/x.bin'], ['shared', 'https://huggingface.co/mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC/resolve/main/x.bin']]) { await put(`${name}.bin`, 'x'); await put(`${name}.record.json`, JSON.stringify({ url, nbytes: 1 })); }
      if (elena) await new Promise(done => { const o = indexedDB.open('elena-local-db'); o.onsuccess = () => { o.result.close(); done(); }; });
    }, elena);
    t.files = () => p.evaluate(async () => { const out = []; const walk = async dir => { for await (const [n, h] of dir.entries()) { if (h.kind === 'directory') { out.push(n); await walk(h); } else out.push(n); } }; await walk(await navigator.storage.getDirectory()); return out.sort(); });
    t.said = () => p.$$eval('.message', all => all.map(x => x.textContent));
    t.say = async text => { const n = (await t.said()).length; await p.fill('#message-input', text); await p.click('#send'); await until(text, async () => (await t.said()).length >= n + 2 && await p.isEnabled('#send'), 25000); return (await t.said()).at(-1); };
    t.shot = async name => { if (PICTURES) { await sleep(500); await p.screenshot({ path: `${PICTURES}/${name}.png` }); } };
    await p.goto(PAGE); await p.waitForSelector('#setup:not(.hidden)');
    return t;
  }
  const t = await phone(true), { p } = t;
  // she does not go online by herself, although a Gemini key is there
  await sleep(300); assert(await p.isVisible('#setup-notice')); assert.equal(t.google.length + t.asked.length, 0); assert.equal(await p.locator('input[name=setup-model]').count(), 2); await t.shot('1-choose');
  await until('the tidying', () => p.evaluate(() => localStorage.getItem('maya.tidied'))); assert.deepEqual(await t.files(), ['model', 'shared.bin', 'shared.record.json', 'tvmjs-opfs-store', 'webllm']);

  // keys: one that is not Anthropic's is never sent; no credit is said plainly; then it works
  await p.check('input[value=haiku]'); assert.match(await p.textContent('#key-privacy'), /nothing goes to Google/); await t.shot('2-haiku');
  const status = async (key, words) => { await p.fill('#key-input', key); await p.click('#load-model'); await until(String(words), async () => words.test(await p.textContent('#model-status'))); };
  await status('AIzaSomething', /did not accept that key/); assert.equal(t.asked.length, 0);
  t.answer = () => refuse(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.'); await status(KEY, /there is no credit/);
  t.answer = () => refuse(401, 'authentication_error', 'invalid x-api-key'); await status(KEY, /did not accept that key/);
  t.answer = () => stream('Hello there.'); await p.click('#load-model'); await p.waitForSelector('#app:not(.hidden)');
  assert.deepEqual(await t.said(), ['A private thing.', 'It stays here.']);

  // a talk: what was private stays, the notes go along, and nothing that Haiku refuses to take
  t.asked.length = 0; assert.equal(await t.say('Good evening'), 'Hello there.');
  const { b, headers: h } = t.asked[0]; assert.deepEqual(b.messages, [{ role: 'user', content: 'Good evening' }]); assert.match(b.system, /Dry and kind[\s\S]*Likes vanilla/); assert.equal(h['x-api-key'], KEY); assert.equal(b.model, 'claude-haiku-5-5');
  for (const no of ['temperature', 'top_p', 'thinking']) assert(!(no in b)); assert.equal(b.tools[0].input_schema.type, 'object');
  // a reminder: the call goes back with her thinking untouched
  t.asked.length = 0; const day = new Date(Date.now() + 864e5).toLocaleDateString('sv');
  t.answer = q => typeof q.messages.at(-1).content === 'string' ? stream('One moment.', { name: 'save_task', input: { title: 'Call Hery', what: 'Call Hery.', kind: 'remind', every: 'once', date: day, time: '09:00' } }) : stream('Tomorrow at nine, then.');
  assert.match(await t.say('Remind me tomorrow at nine to call Hery'), /^One moment\.\s+Tomorrow at nine, then\.Call Hery · tomorrow at 09:00/); await t.shot('3-reminder');
  const back = t.asked[1].b.messages.slice(-2); assert.deepEqual(back[0].content.map(c => c.type), ['thinking', 'text', 'tool_use']); assert.equal(back[0].content[0].signature, 'sig'); assert.match(back[1].content[0].content, /^Saved: /); assert.equal(back[1].content[0].tool_use_id, 'toolu_1');
  // a call that was cut off is not carried out
  t.answer = () => stream('Let me', { name: 'save_task', input: { title: 'No', what: 'No', kind: 'remind', every: 'once', date: day, time: '10:00' } }, 'max_tokens'); assert.equal(await t.say('And at ten'), 'Let me');
  // troubles: a busy moment is waited out, the others are said, and Google is never asked instead
  let n = 0; t.answer = () => n++ ? stream('Here I am.') : refuse(529, 'overloaded_error', 'Overloaded'); assert.equal(await t.say('Busy?'), 'Here I am.');
  t.answer = () => stream('I would', null, 'refusal'); assert.match(await t.say('Refused?'), /Anthropic would not let me answer that/);
  t.answer = () => refuse(400, 'invalid_request_error', 'Your credit balance is too low'); assert.match(await t.say('No money?'), /credit at Anthropic is used up/);
  assert.equal(t.google.length, 0);

  // she wakes by herself next time; Settings tells the cost; and Gemini takes over only when chosen
  t.answer = () => stream('Hello there.'); await p.reload(); await p.waitForSelector('#app:not(.hidden)'); await p.click('#menu-button'); await sleep(400);
  assert.match(await p.textContent('#haiku-cost'), /less than a cent/); assert.equal(await p.textContent('#haiku-key-state'), 'Saved'); await t.shot('4-settings');
  await p.selectOption('#model-select', 'gemini'); await p.click('#switch-model'); await until('Gemini', async () => /GEMINI · SENT TO GOOGLE/.test(await p.textContent('#footnote'))); assert.match(t.dialogs.at(-1), /go to Google/);
  t.asked.length = 0; assert.equal(await t.say('And you?'), 'Google here.'); assert.equal(t.asked.length, 0); assert(!JSON.stringify(t.google).includes('private thing'));
  await p.click('#menu-button'); await p.click('#forget-haiku'); await until('no key', async () => await p.textContent('#haiku-key-state') === 'None'); await p.selectOption('#model-select', 'haiku'); await p.click('#switch-model'); assert.match(await p.textContent('#model-status'), /needs a key first/);
  assert.equal(t.problems, 0);

  // where only Maya was used, everything the models left behind goes
  const only = await phone(false); await until('the tidying', () => only.p.evaluate(() => localStorage.getItem('maya.tidied'))); assert.deepEqual(await only.files(), []); assert.equal(only.problems, 0);
  console.log('All well.');
} catch (error) { console.log(error); failed = 1; }
await browser.close(); site.kill(); process.exit(failed);
