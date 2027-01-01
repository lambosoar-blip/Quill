// node test/haiku.test.js: what Haiku has cost, over two years of months, and what is left of the credit. Nothing is asked from anyone.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const box = () => new Proxy(function () {}, { get: (t, k) => k in t ? t[k] : (t[k] = box()), set: (t, k, v) => { t[k] = v; return true; }, apply: () => box() });
let now = new Date(2026, 11, 20).getTime(), usage = {}, saves = 0, answer = null; const settings = { claude: 'k', claudeOk: true, brain: 'haiku' };
const world = { console, Date, Math, JSON, document: { getElementById: () => box() }, OS: { also() {}, env: {} } }; world.window = world; vm.createContext(world);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../shell/haiku.js'), 'utf8'), world); const H = world.OS.haiku;
H.begin({ usage: () => usage, now: () => now, saveUsage: () => { saves++; usage = JSON.parse(JSON.stringify(usage)); }, settings: () => settings, changed() {}, trim: s => String(s).trim(), clip: s => s, log() {}, later: (ms, f) => f(), broken: () => 'cut', webAddress: () => true,
  http: (m, u, h, b, x, done) => done(200, JSON.stringify(answer)) });
const near = (a, b, w) => assert(Math.abs(a - b) < 1e-9, `${w}: ${a} instead of ${b}`);
// one question: 1000 read and 100 written is 0.00015 dollars, a search one cent
answer = { content: [{ type: 'text', text: 'Yes.' }], stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 100, server_tool_use: { web_search_requests: 1 } } }; let paid = 0;
const ask = () => H.ask({ contents: [{ role: 'user', parts: [{ text: 'x' }] }] }, true, (e, a) => { assert(!e); near(a.dollars, .01015, 'one answer'); paid += a.dollars; });
ask(); let l = H.ledger(); near(l.month.dollars, paid, 'this month'); near(l.all.dollars, paid, 'in all'); assert.equal(l.since, '2026-12');
// the new year: this month starts at nothing, the total and last month stay
now = new Date(2027, 0, 1, 0, 5).getTime(); l = H.ledger(); assert.equal(l.month.requests, 0); near(l.lastMonth.dollars, paid, 'last month'); near(l.all.dollars, paid, 'in all'); assert(/^\$0\.01, for 1 request and 1 web search in all since December 2026\. This month \(January 2027\): nothing\. Last month \(December 2026\): \$0\.01/.test(H.spent()), H.spent());
// 25 months more: old ones leave the list, never the total
for (let i = 0; i < 25; i++) { now = new Date(2027, i, 28).getTime(); ask(); } l = H.ledger(); near(l.all.dollars, paid, 'after two years'); assert.equal(l.all.requests, 26); assert.equal(Object.keys(usage.claude).length, 12); assert.equal(l.since, '2026-12');
// credit
assert.equal(H.credit('bought', '5 $'), ''); near(H.ledger().credit.left, 5 - paid, 'left of what was bought'); const before = paid; assert.equal(H.credit('left', '3,20'), ''); ask(); near(H.ledger().credit.left, 3.2 - (paid - before), 'left of what the page showed');
assert(H.credit('bought', 'a lot')); H.credit('bought', .01); assert.equal(H.ledger().credit.left, 0); H.credit('bought', ''); assert.equal(H.ledger().credit, null);
console.log('what Haiku has cost: all good');
