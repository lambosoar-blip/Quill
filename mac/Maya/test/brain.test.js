// Runs Maya's mind with a pretend Mac and a pretend Google. `node test/brain.test.js`
// With REAL=1 every request is also sent to Google with a false key: Google checks the shape of a request
// before the key, so "API key not valid" means that the request itself is well formed.
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
process.env.TZ = 'Indian/Antananarivo';
const source = fs.readFileSync(path.join(__dirname, '../app/brain.js'), 'utf8');
const together = fs.readFileSync(path.join(__dirname, '../../../maya/src/sync.js'), 'utf8');
const { createHmac, createCipheriv, createDecipheriv, randomBytes } = require('crypto'), hex = h => Buffer.from(h, 'hex');
const sent = [];

// The same locks as in main.m and the iPhone's together.js, and a service that behaves like sync-service.
const locks = {
  dice: n => [...randomBytes(n)], hmac: (key, code, text) => createHmac('sha256', key ? hex(key) : code).update(text).digest('hex'),
  lock(enc, mac, id, words) { const iv = randomBytes(16), c = createCipheriv('aes-256-cbc', hex(enc), iv), b = Buffer.concat([Buffer.from([1]), iv, c.update(words), c.final()]); return Buffer.concat([b, createHmac('sha256', hex(mac)).update(b).update(id).digest()]).toString('base64'); },
  unlock(enc, mac, id, blob) { const b = Buffer.from(blob, 'base64').subarray(0, -32), d = createDecipheriv('aes-256-cbc', hex(enc), b.subarray(1, 17)); return Buffer.concat([d.update(b.subarray(17)), d.final()]).toString(); }
};
function service() {
  const kept = new Map(); let seq = 0;
  return q => {
    const b = q.body; if (b.put.length) seq++;
    b.put.forEach(p => kept.set(p.id, { id: p.id, blob: p.blob, seq, device: b.device }));
    return { body: { seq, more: false, items: [...kept.values()].filter(x => x.seq > b.since && x.device !== b.device) } };
  };
}
function mac(start, files = {}) {
  const m = { t: new Date(start).getTime(), files, said: [], notes: [], opened: [], answers: () => ({ status: 200, body: {} }) };
  const queue = [];
  const host = {
    clock: () => m.t, random: () => 0.3, read: n => (n in files ? files[n] : null), write: (n, t) => { files[n] = t; },
    http: (id, method, url, headers, body, follow) => { const q = { id, method, url, headers: JSON.parse(headers), body: body && JSON.parse(body), follow }; sent.push(q); queue.push(q); },
    wait: (id, ms) => queue.push({ id, wait: ms }),
    changed() {}, notify: (a, b) => m.notes.push([a, b]), speak: (id, w) => m.said.push(w), hush() {}, open: u => m.opened.push(u),
    log() {}, onScreen: () => true, files() {}, login() {}, atLogin: () => false, voices: () => '[]',
    sync: 'http://sync', ...locks
  };
  const box = vm.createContext({ host }); vm.runInContext(together, box); vm.runInContext(source, box);
  m.brain = box.Brain; m.brain.start();
  m.run = () => { let n = 0; while (queue.length) { assert(n++ < 200, 'endless requests'); const q = queue.shift(); if (q.wait) { m.brain.httpDone(q.id); continue; } const a = m.answers(q) || {}; m.brain.httpDone(q.id, a.status === undefined ? 200 : a.status, a.raw || JSON.stringify(a.body || {}), a.location || '', a.error || ''); } };
  m.do = (name, args) => { m.brain.command(name, JSON.stringify(args || {})); m.run(); };
  m.tick = ms => { m.t += ms || 0; m.brain.tick(); m.run(); };
  m.state = () => JSON.parse(m.brain.state());
  m.json = n => JSON.parse(files[n]);
  return m;
}
const words = (text, more) => ({ body: { candidates: [{ content: { role: 'model', parts: [{ text }] }, ...more }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 5 } } });
const call = (name, args) => ({ body: { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args }, thoughtSignature: 'YWJj' }] } }] } });
const found = words('Nala Sinephro released Endlessness.', { groundingMetadata: { webSearchQueries: ['new jazz'], groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc', title: 'theguardian.com' } }], groundingSupports: [{ segment: { text: 'Nala Sinephro released Endlessness.' }, groundingChunkIndices: [0] }] } });
const lifeAnswer = (e, tell = '') => words(JSON.stringify({ entries: e, under_way: [{ name: 'Bass line', state: 'four bars' }], curious_about: 'Who built the first double bass?', tell }));
const isSearch = q => q.body && q.body.tools && q.body.tools[0].google_search;
const isLife = q => q.body && /writing the diary/.test(JSON.stringify(q.body.contents));
const isReport = q => q.body && /You did your task/.test(JSON.stringify(q.body.contents));
const HOUR = 3600e3;

function ready(start = '2026-12-28T09:00:00+03:00') {
  const m = mac(start);
  m.answers = () => ({ status: 200 });
  m.do('setKey', { key: 'k' });
  m.do('set', { name: 'life', value: false });
  m.do('pauseTask', { id: m.state().tasks[0].id });
  m.do('begin', { name: 'Lam', personality: 'Dry.' });
  m.tick();
  return m;
}
const tests = {
  'a wrong key is refused and not kept'() {
    const m = mac('2026-12-28T09:00:00+03:00');
    m.answers = () => ({ status: 400, body: { error: { message: 'API key not valid' } } });
    m.do('setKey', { key: 'bad' });
    assert(!m.state().hasKey); assert(/did not accept/.test(m.state().keyProblem));
  },
  'she answers, and the meter counts'() {
    const m = ready(); m.brain.setVisible(true);
    m.answers = () => words('Morning.');
    m.do('send', { text: 'Hi' });
    const s = m.state();
    assert.equal(s.messages.at(-1).text, 'Morning.'); assert(!s.thinking);
    assert.equal(s.meter.requests, 1); assert.equal(s.meter.tokensIn, 100); assert.equal(s.meter.tokensOut, 25);
  },
  'search inside a conversation keeps real addresses and the thought signature'() {
    const m = ready(); let turn = 0;
    m.answers = q => /redirect/.test(q.url) ? { status: 302, location: 'https://www.theguardian.com/x' } : isSearch(q) ? found : turn++ ? words('She did [1].') : call('search_web', { question: 'new?' });
    m.do('send', { text: 'News?' });
    const last = m.state().messages.at(-1);
    assert.equal(last.sources[0].url, 'https://www.theguardian.com/x'); assert.equal(m.state().meter.searches, 1);
    const q = sent.filter(x => x.body && x.body.contents.length > 2).at(-1);
    assert.equal(q.body.contents.at(-2).parts[0].thoughtSignature, 'YWJj');
    assert(/Endlessness\.\[1\]/.test(q.body.contents.at(-1).parts[0].functionResponse.response.result));
  },
  'without Google Search she searches by herself, and remembers that for a day'() {
    const m = ready(); let turn = 0; const from = sent.length;
    const feed = '<rss><channel><item><title>Nala Sinephro &amp; Co: Endlessness</title><link>http://www.bing.com/news/apiclick.aspx?ref=x&amp;url=https%3a%2f%2fwww.example.com%2freview&amp;c=1</link><description>Short.</description><pubDate>Mon, 21 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>';
    m.answers = q => isSearch(q) ? { status: /2\.5/.test(q.url) ? 404 : 429, body: { error: { message: 'no longer available to new users' } } } :
      /format=rss/.test(q.url) ? { raw: feed } : /example\.com/.test(q.url) ? { raw: '<html><script>bad()</script><nav>Menu</nav><article><p>' + 'The album came out on 11 December and the critics agree. '.repeat(6) + '</p></article>' } :
      turn++ ? words('It is out [1].') : call('search_web', { question: 'new?', phrases: ['nala sinephro review'] });
    m.do('send', { text: 'News?' });
    let last = m.state().messages.at(-1);
    assert.equal(last.sources[0].url, 'https://www.example.com/review'); assert.equal(last.sources[0].title, 'example.com');
    const given = sent.at(-1).body.contents.at(-1).parts[0].functionResponse.response.result;
    assert(/\[1\] Nala Sinephro & Co: Endlessness \(example\.com, 2026-12-21\)\nThe album came out/.test(given), given); assert(!/bad\(|Menu/.test(given));
    assert.equal(m.state().meter.googleSearch, false); assert.equal(m.state().meter.web, 1);
    const tries = sent.slice(from).filter(isSearch).length; turn = 0; m.do('send', { text: 'Again?' });
    assert.equal(sent.slice(from).filter(isSearch).length, tries);
  },
  'Tavily goes first when there is a key, and the free places stand in when it fails'() {
    const m = ready(); let turn = 0, status = 200;
    m.answers = q => /tavily/.test(q.url) ? { status, body: status === 200 ? { results: [{ title: 'Review', url: 'https://e.org/r', content: 'A long and careful review.' }] } : {} } :
      /news\.google/.test(q.url) ? { raw: '<item><title>Headline - Paper</title><link>https://news.google.com/rss/a</link><source url="x">Paper</source></item>' } : isSearch(q) ? { status: 404 } : /generate/.test(q.url) ? (turn++ ? words('Yes [1].') : call('search_web', { question: 'new?', phrases: ['nala sinephro'] })) : {};
    m.do('setTavily', { key: 't' }); assert(m.state().tavily.on); assert(!m.state().settings.tavily);
    m.do('send', { text: 'News?' }); assert.equal(m.state().messages.at(-1).sources[0].url, 'https://e.org/r'); assert.equal(m.state().tavily.count, 2);
    status = 432; turn = 0; m.do('send', { text: 'More?' }); assert.equal(m.state().messages.at(-1).sources[0].title, 'Paper');
    status = 401; m.do('setTavily', { key: 'bad' }); assert(/did not accept/.test(m.state().tavily.state));
  },
  'without a key: Parallel, Exa, Tavily in turn, and each left alone for a while after a refusal'() {
    const m = ready(); let turn = 0; const up = { parallel: true, exa: true, tavily: true }, asked = [];
    const mcp = text => ({ raw: 'event: message\ndata: ' + JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text }] } }) + '\n\n' });
    m.answers = q => { const who = /parallel|exa|tavily/.exec(q.url); if (who) { asked.push(who[0]); if (!up[who[0]]) return { status: 429, body: { detail: 'Too many.' } }; }
      return /parallel/.test(q.url) ? mcp(JSON.stringify({ results: [{ title: 'P', url: 'https://p.org/r', publish_date: '2026-12-27', excerpts: ['One.', 'Two.'] }, { title: 'Bad', url: 'javascript:x' }] })) :
        /exa\.ai/.test(q.url) ? mcp('Title: E\nURL: https://e.org/r\nPublished: 2026-12-26T00:00:00.000Z\nAuthor: N/A\nHighlights:\nFirst.\n\n---\n\nmore of it\n\n---\n\nTitle: E2\nURL: https://e.org/2\nPublished: N/A\nAuthor: N/A\nHighlights:\nSecond.') :
        /tavily/.test(q.url) ? { body: { results: [{ title: 'T', url: 'https://t.org/r', content: 'A long and careful review.' }] } } :
        /news\.google/.test(q.url) ? { raw: '<item><title>Headline - Paper</title><link>https://news.google.com/rss/a</link><source url="x">Paper</source></item>' } : isSearch(q) ? { status: 404 } : /generate/.test(q.url) ? (turn++ % 2 ? words('Yes [1].') : call('search_web', { question: 'new?', phrases: ['nala sinephro', 'new jazz'] })) : {}; };
    const go = () => { asked.length = 0; m.do('send', { text: 'News?' }); return [asked.join(), m.state().messages.at(-1).sources.map(s => s.url), m.state().tavily.answered]; };
    let r = go(); assert.equal(r[0], 'parallel'); assert.equal(r[1][0], 'https://p.org/r'); assert(!r[1].some(u => /javascript/.test(u))); assert.equal(r[2], 'Parallel');
    assert.deepEqual(sent.filter(q => /parallel/.test(q.url)).at(-1).body.params.arguments, { objective: 'new?', search_queries: ['nala sinephro', 'new jazz'] });
    up.parallel = false; r = go(); assert.equal(r[0], 'parallel,exa'); assert.deepEqual(r[1].slice(0, 2), ['https://e.org/r', 'https://e.org/2']); assert.equal(r[2], 'Exa');
    up.exa = false; r = go(); assert.equal(r[0], 'exa,tavily'); assert.equal(r[1][0], 'https://t.org/r'); assert.equal(r[2], 'Tavily');
    const h = sent.filter(q => /tavily/.test(q.url)).at(-1).headers; assert.equal(h['X-Tavily-Access-Mode'], 'keyless'); assert(!h.Authorization);
    up.tavily = false; r = go(); assert.equal(r[0], 'tavily'); assert.equal(m.state().messages.at(-1).sources[0].title, 'Paper'); assert.equal(r[2], 'none');
    assert.equal(go()[0], ''); m.t += 3 * HOUR; up.parallel = true; assert.equal(go()[0], 'parallel');
  },
  'an answer that did not really search is not trusted'() {
    const m = ready(); let turn = 0;
    m.answers = q => isSearch(q) ? words('From memory.') : turn++ ? words('ok') : call('search_web', { question: 'x' });
    m.do('send', { text: 'News?' });
    assert(/search failed/.test(JSON.stringify(sent.at(-1).body.contents)));
  },
  'a full model gives way to the next, and its limit is learned'() {
    const m = ready();
    m.answers = q => /3\.6-flash:/.test(q.url) ? { status: 429, body: { error: { message: 'quota', details: [{ violations: [{ quotaMetric: 'generate_content_free_tier_requests', quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', quotaValue: '20' }] }] } } } : words('Here.');
    m.do('send', { text: 'Hi' });
    assert.equal(m.state().messages.at(-1).text, 'Here.');
    const full = m.state().meter.models.find(x => x.name === 'gemini-3.6-flash');
    assert(full.full); assert.equal(full.limit, 20); assert.equal(full.count, 0);
  },
  'offline: the question stays and can be tried again'() {
    const m = ready();
    m.answers = () => ({ status: 0, error: 'offline' });
    m.do('send', { text: 'Hi' });
    assert(m.state().notice.retry); assert(m.state().unanswered);
    m.answers = () => words('Back.'); m.do('retry');
    assert.equal(m.state().messages.at(-1).text, 'Back.');
  },
  'a lost connection is tried again before she complains'() {
    const m = ready(); let n = 0;
    m.answers = () => n++ < 2 ? { status: 0, error: 'The network connection was lost. (-1005)' } : words('Here.');
    m.do('send', { text: 'Hi' });
    assert.equal(n, 3); assert.equal(m.state().messages.at(-1).text, 'Here.'); assert(!m.state().notice);
    n = -9; m.do('send', { text: 'Again' });
    assert.equal(n, -6); assert(/broke off/.test(m.state().notice.text));
    const asked = []; m.answers = q => { asked.push(q.url); return { status: 0, error: 'Timed out. (-1001)' }; };
    m.do('retry');
    assert.equal(asked.length, 2); assert.notEqual(asked[0], asked[1]); assert(/too long/.test(m.state().notice.text));
    m.answers = () => ({ status: 0, error: 'An SSL error. (-1200)' }); m.do('retry');
    assert(/secure connection/.test(m.state().notice.text));
  },
  'tasks from conversation: made, late after sleep, never twice'() {
    const m = ready(); let turn = 0;
    m.answers = () => turn++ ? words('Every morning, then.') : call('save_task', { title: 'Water', what: 'Drink water.', kind: 'remind', every: 'day', time: '8:00' });
    m.do('send', { text: 'Remind me' });
    const t = m.state().tasks.at(-1); assert.equal(t.time, '08:00');
    assert.equal(new Date(t.next).toISOString(), '2026-12-29T05:00:00.000Z');
    m.tick(50 * HOUR); m.tick(60e3);
    assert.equal(m.state().messages.filter(x => x.text === 'Drink water.').length, 1);
    assert.equal(m.notes.at(-1)[0], 'Water');
  },
  'bad schedules are refused with a reason'() {
    const m = ready();
    m.do('saveTask', { what: 'x', kind: 'write', every: 'week', days: [] }); assert(/at least one day/.test(m.state().taskProblem));
    m.do('saveTask', { what: 'x', kind: 'write', every: 'once', date: '2020-01-01', time: '10:00' }); assert(/passed/.test(m.state().taskProblem));
    m.do('saveTask', { what: 'x', kind: 'write', every: 'day', time: '25:00' }); assert(m.state().taskProblem);
    assert.equal(m.state().tasks.length, 1);
  },
  'schedules'() {
    const n = ready().brain.inside.nextTime, at = s => new Date(s + '+03:00').getTime();
    assert.equal(n({ every: 'month', day: 31, time: '09:00' }, at('2027-02-01T00:00:00')), at('2027-02-28T09:00:00'));
    assert.equal(n({ every: 'weekdays', time: '09:00' }, at('2027-01-01T10:00:00')), at('2027-01-04T09:00:00'));
    assert.equal(n({ every: 'week', days: [1], time: '09:00' }, at('2026-12-28T09:00:00')), at('2027-01-04T09:00:00'));
  },
  'deleting asks first'() {
    const m = ready(); let turn = 0; const id = m.state().tasks[0].id;
    m.answers = () => turn++ ? words('Sure?') : call('delete_task', { id });
    m.do('send', { text: 'Delete it' });
    assert.equal(m.state().tasks.length, 1);
    const q = m.state().messages.at(-1); m.do(q.actions[0].name, { ...q.actions[0].args, message: q.id });
    assert.equal(m.state().tasks.length, 0); assert(!m.state().messages.at(-1).actions);
  },
  'jazz: an old album is dropped and the message written again'() {
    const m = ready(), id = m.state().tasks[0].id; let reports = 0;
    const album = (artist, title) => ({ artist, title, why: 'w', source: 1 });
    m.answers = q => isSearch(q) ? found : /itunes/.test(q.url) ? { body: { results: [
      { collectionName: 'Endlessness', artistName: 'Nala Sinephro', releaseDate: '2026-12-01T00:00:00Z', collectionViewUrl: 'https://music.apple.com/a', artworkUrl100: 'https://a.mzstatic.com/100x100bb.jpg' },
      { collectionName: 'Kind of Blue (Legacy)', artistName: 'Miles Davis', releaseDate: '1959-08-17T00:00:00Z' }] } } :
      isReport(q) ? (reports++, words(JSON.stringify({ worth_telling: true, message: reports > 1 ? 'Only one.' : 'Two.', albums: [album('Nala Sinephro', 'Endlessness'), album('Miles Davis', 'Kind of Blue')] }))) : {};
    m.do('runTask', { id });
    const last = m.state().messages.at(-1);
    assert.equal(last.text, 'Only one.'); assert.equal(last.albums.length, 1); assert.equal(last.albums[0].checked, 'found');
    assert(/200x200/.test(last.albums[0].cover));
    assert.deepEqual(m.json('told.json'), ['nala sinephro / endlessness']);
  },
  'her life: a day passes, times stay inside it, reading keeps its source'() {
    const m = ready(); m.do('set', { name: 'life', value: true });
    m.answers = q => isLife(q) ? lifeAnswer([{ date: '2026-12-28', time: '07:40', text: 'Burnt the rice.' }, { date: '2031-01-01', time: '07:40', text: 'The future.' }]) : {};
    m.tick();
    let d = m.state().diary; assert.equal(d.length, 2); assert(d.every(e => e.at <= m.t));
    assert(/must|Do not mention any real album/.test(JSON.stringify(sent.at(-1).body)));
    m.tick(60e3); assert.equal(m.state().diary.length, 2, 'not again so soon');
    m.answers = q => isSearch(q) ? found : isLife(q) ? lifeAnswer([{ date: '2026-12-28', time: '16:00', text: 'I read about Endlessness [1].' }], 'I read something.') : {};
    m.tick(8 * HOUR);
    d = m.state().diary; assert(/\(\[theguardian\.com\]\(https:/.test(d.at(-1).text)); assert.equal(m.state().messages.at(-1).text, 'I read something.');
  },
  'she does not live at night, nor write a third unanswered message'() {
    const m = ready(); m.do('set', { name: 'life', value: true });
    m.answers = q => isSearch(q) ? found : isLife(q) ? lifeAnswer([{ date: '2026-12-28', time: '08:00', text: 'A.' }], 'Hm.') : {};
    m.tick(); const n = m.state().diary.length;
    m.t = new Date('2026-12-29T02:00:00+03:00').getTime(); m.tick(); assert.equal(m.state().diary.length, n);
    for (let i = 0; i < 10; i++) m.tick(24 * HOUR + (i ? 0 : 7 * HOUR));
    assert(m.state().messages.filter(x => x.text === 'Hm.').length <= 2);
  },
  'the limit on what she does alone holds'() {
    const m = ready(); m.do('set', { name: 'mostOwn', value: 3 });
    m.do('saveTask', { what: 'x', title: 'x', kind: 'write', every: 'hours', hours: 1 });
    m.answers = () => words('Hm.');
    for (let i = 0; i < 9; i++) m.tick(HOUR);
    assert.equal(m.state().messages.filter(x => x.label === 'x').length, 3);
  },
  'a failing task waits, then gives up until next time'() {
    const m = ready(); m.do('saveTask', { what: 'x', title: 'x', kind: 'write', every: 'day', time: '10:00' });
    m.answers = () => ({ status: 0 }); m.tick(HOUR + 60e3);
    assert(/try again/.test(m.state().tasks.at(-1).result));
    m.answers = () => words('Late.'); m.tick(16 * 60e3);
    assert.equal(m.state().messages.at(-1).text, 'Late.');
  },
  'speech leaves out addresses, marks and pictures'() {
    assert.equal(ready().brain.inside.forSpeech('**Yes** [1], see [this](https://a.b/c) \u{1F600} https://x.y .'), 'Yes, see this.');
  },
  'Google\u2019s day is the Californian one'() {
    const m = ready(); // 09:00 in Antananarivo is 22:00 the day before in California
    assert.equal(m.brain.inside.googleDay(m.t), '2026-12-27');
    assert.equal(new Date(m.brain.inside.googleReset()).toISOString(), '2026-12-28T08:00:00.000Z');
    m.answers = () => words('a'); m.do('send', { text: 'a' }); m.t += 3 * HOUR;
    assert.equal(m.state().meter.requests, 0); assert.equal(m.state().meter.days.at(-2).count, 1);
  },
  'two Macs with one code: talk, notes, diary, personality, and what is removed'() {
    const serve = service(), a = ready(), b = ready('2026-12-28T09:05:00+03:00');
    for (const m of [a, b]) m.answers = q => /\/sync$/.test(q.url) ? serve(q) : words('Hm.');
    a.files['diary.md'] = '## 2026-12-28 08:10 \u00b7 calm\nCold coffee again.\n\n'; a.do('personality', { text: 'Warm and dry.' }); a.do('addNote', { text: 'Likes Paul Motian' }); a.do('send', { text: 'From A' });
    b.do('personality', { text: 'Old one.' }); b.do('addNote', { text: 'Has a cat' });
    a.do('syncStart'); const code = a.state().sync.code; assert(/^(\w{5}-){4}\w{5}$/.test(code), code);
    b.do('syncJoin', { code }); a.do('syncNow'); b.do('syncNow');
    let x = a.state(), y = b.state();
    assert.deepEqual(y.notes.slice().sort(), ['Has a cat', 'Likes Paul Motian']); assert.deepEqual(x.notes.slice().sort(), y.notes.slice().sort());
    assert.equal(y.personality, 'Warm and dry.'); assert.equal(b.files['her personality before.md'], 'Old one.');
    assert.equal(y.diary[0].text, 'Cold coffee again.'); assert.equal(y.diary[0].at, x.diary[0].at);
    assert.deepEqual(x.messages.map(m => m.text).sort(), y.messages.map(m => m.text).sort()); assert(y.messages.some(m => m.text === 'From A'));
    assert.equal(y.tasks.length, 1);
    b.do('removeNote', { text: 'Likes Paul Motian' }); b.t = a.t = b.t + HOUR; a.tick(); assert.deepEqual(a.state().notes, ['Has a cat']);
    a.do('clearChat'); b.t += HOUR; b.tick(); assert.equal(b.state().messages.length, 0);
    const from = sent.length; b.t += HOUR; b.tick(); assert.equal(sent.slice(from).filter(q => q.body.put && q.body.put.length).length, 0, 'nothing to send when nothing changed');
    assert(!/Motian|From A|"k"/.test(JSON.stringify(sent.filter(q => /sync$/.test(q.url)))));
    // a lost file is fetched again, not removed everywhere
    delete b.files['notebook.md']; const again = mac('2026-12-28T15:00:00+03:00', b.files); again.answers = b.answers; again.tick(); assert.deepEqual(again.state().notes, ['Has a cat']);
    a.t = again.t + HOUR; a.tick(); assert.deepEqual(a.state().notes, ['Has a cat']);
  },
  'tasks are shared: set on one device, given once, changed and deleted on the other'() {
    const serve = service(), a = ready(), b = ready(), pushed = []; let push = false;
    const answers = q => /\/sync$/.test(q.url) ? { body: { ...serve(q).body, push } } : /\/push$/.test(q.url) ? (pushed.push(q.body), { body: { key: 'k' } }) : words('Hm.');
    for (const m of [a, b]) m.answers = answers;
    a.do('syncStart'); b.do('syncJoin', { code: a.state().sync.code });
    a.do('saveTask', { title: 'Call Hery', what: 'Call Hery about the van.', kind: 'remind', every: 'once', date: '2026-12-28', time: '10:00' });
    b.do('syncNow'); const id = b.state().tasks.find(t => t.title === 'Call Hery').id, at = new Date('2026-12-28T10:00:00+03:00').getTime();
    const given = m => m.state().messages.filter(x => x.text === 'Call Hery about the van.');
    // both Macs are awake at that time; whoever is second finds it done
    a.t = b.t = at + 5000; a.tick(); b.tick(); a.do('syncNow');
    assert.deepEqual(given(a).map(m => m.id), [`t${id}-${at.toString(36)}`]); assert.equal(given(b).length, 1); assert(b.state().tasks.find(t => t.id === id).paused);
    // without a connection both give it, and it still appears once
    a.do('saveTask', { title: 'Tea', what: 'Tea.', kind: 'remind', every: 'day', time: '11:00' }); b.do('syncNow');
    for (const m of [a, b]) m.answers = q => /\/sync$/.test(q.url) ? { status: 0 } : words('Hm.');
    a.t = b.t = at + HOUR + 4000; a.tick(); b.tick(); for (const m of [a, b]) m.answers = answers;
    a.do('syncNow'); b.do('syncNow'); a.do('syncNow'); for (const m of [a, b]) assert.equal(m.state().messages.filter(x => x.text === 'Tea.').length, 1);
    // a day later nothing is sent just because the day changed
    a.do('saveTask', { title: 'Later', what: 'Later.', kind: 'remind', every: 'once', date: '2026-12-31', time: '10:00' }); a.t += 16 * HOUR; const from = sent.length; a.do('syncNow'); assert.equal(sent.slice(from).filter(q => q.body.put && q.body.put.length).length, 0);
    // a changed and a deleted task; what an older Maya sends does not spoil a task; an iPhone with reminders on gets the times
    b.t = a.t; b.do('syncNow'); const tea = a.state().tasks.find(t => t.title === 'Tea').id; b.t += 60000; b.do('saveTask', { id: tea, time: '12:30' }); push = true; a.do('syncNow'); assert.equal(a.state().tasks.find(t => t.id === tea).time, '12:30');
    // the words are locked; locked text is random, so it can hold the letters of "Tea" by chance
    a.t = b.t; const last = pushed.at(-1); assert(last.times.length > 5 && last.times.every(t => /^t\w+-\w+$/.test(t.id) && t.at > a.t && /^[\w+/=]+$/.test(t.blob) && !/Tea/.test(JSON.stringify({ ...t, blob: '' }))));
    a.do('deleteTask', { id: tea }); b.do('syncNow'); assert(!b.state().tasks.some(t => t.id === tea)); assert(b.state().tasks.some(t => t.title === 'Later'));
    // a lost file is fetched again
    delete b.files['tasks.json']; const again = mac(new Date(b.t).toISOString(), b.files); again.answers = answers; again.tick(); a.t = again.t += 60000; a.do('syncNow'); again.do('syncNow');
    assert(a.state().tasks.some(t => t.title === 'Later')); assert(again.state().tasks.some(t => t.title === 'Later'));
  },
  'she knows when each message was sent, also one from the other device'() {
    const serve = service(), a = ready('2027-01-01T00:05:00'), b = ready('2027-01-01T06:43:00');
    for (const m of [a, b]) m.answers = q => /\/sync$/.test(q.url) ? serve(q) : words('Barely past midnight.');
    a.do('send', { text: 'Happy New Year' }); a.do('syncStart'); b.do('syncJoin', { code: a.state().sync.code });
    b.do('send', { text: 'Seven, please' }); b.t += 120000; b.do('send', { text: 'You were right' });
    const q = sent.filter(x => /generateContent/.test(x.url)).at(-1).body, mine = q.contents.filter(c => c.role === 'user').map(c => c.parts[0].text);
    assert.deepEqual(mine.filter(x => x[0] === '['), ['[Friday 1 January 2027, 00:05]\nHappy New Year', '[Friday 1 January 2027, 06:43]\nSeven, please', '[Friday 1 January 2027, 06:45]\nYou were right']);
    assert(q.contents.every(c => c.role === 'user' || !c.parts[0].text.includes('['))); assert(/it was not a mistake/.test(q.systemInstruction.parts[0].text));
    assert(!b.state().messages.some(m => /^\[/.test(m.text)) && !/\[Friday/.test(b.files['conversation.json']));
  },
  'moving old talk to the archive removes nothing on the iPhone'() {
    const serve = service(), a = ready(), b = ready();
    for (const m of [a, b]) m.answers = q => /\/sync$/.test(q.url) ? serve(q) : words('Hm.');
    const many = Array.from({ length: 2999 }, (_, i) => ({ id: 'x' + i, from: i % 2 ? 'maya' : 'me', text: 't' + i, at: 1e12 + i }));
    const big = mac('2026-12-28T09:00:00+03:00', { ...a.files, 'conversation.json': JSON.stringify({ messages: many, summary: 's', summed: 2900 }) });
    big.answers = a.answers; big.do('syncStart'); b.do('syncJoin', { code: big.state().sync.code });
    const had = b.json('conversation.json').messages.length;
    big.do('send', { text: 'one more' }); assert.equal(big.json('conversation.json').messages.length, 2001);
    b.do('syncNow'); assert(b.json('conversation.json').messages.length >= Math.min(had, 2000));
    const c = ready(); c.answers = a.answers; c.do('syncJoin', { code: big.state().sync.code }); assert(/one more/.test(c.files['older conversation.md'] + c.files['conversation.json']));
  },
  'a damaged file is kept aside'() {
    const m = mac('2026-12-28T09:00:00+03:00', { 'conversation.json': '{oops' });
    assert.equal(m.files['conversation.json.damaged'], '{oops'); assert.equal(m.state().messages.length, 0);
  },
  'long conversations are summarised, and turns alternate'() {
    const m = ready(); m.answers = q => /short memory/.test(JSON.stringify(q.body)) ? words('SUMMARY') : words('ok');
    for (let i = 0; i < 40; i++) m.do('send', { text: 'n' + i });
    assert.equal(m.json('conversation.json').summary, 'SUMMARY');
    for (const q of sent) if (q.body && q.body.contents) q.body.contents.forEach((c, i, all) => assert(!i || c.role !== all[i - 1].role));
  }
};
(async () => {
  let bad = 0;
  for (const [name, test] of Object.entries(tests)) { try { test(); console.log('ok   ' + name); } catch (e) { bad++; console.log('FAIL ' + name + '\n' + e.stack); } }
  if (process.env.REAL) {
    const seen = new Set();
    for (const q of sent.filter(x => /generateContent/.test(x.url))) {
      const shape = q.url + Object.keys(q.body) + JSON.stringify(q.body.generationConfig) + q.body.contents.map(c => Object.keys(c.parts[0])) .slice(-3);
      if (seen.has(shape)) continue; seen.add(shape);
      const { execFileSync } = require('child_process');
      const out = execFileSync('curl', ['-s', '-m', '30', '-H', 'Content-Type: application/json', '-H', 'x-goog-api-key: AIzaSyFAKEfakeFAKEfakeFAKEfakeFAKEfake123', '--data-binary', '@-', q.url], { input: JSON.stringify(q.body) }).toString();
      if (!/API key not valid/.test(out)) { bad++; console.log('REFUSED ' + shape.slice(0, 300) + '\n' + out.slice(0, 600)); }
    }
    console.log(seen.size + ' kinds of request checked by Google');
  }
  process.exit(bad ? 1 : 0);
})();
