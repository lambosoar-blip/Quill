// Tries her own search on the real web, without Gemini. `node test/live.js`
const fs = require('fs'), vm = require('vm'), path = require('path');
const files = {}; let pending = 0;
const host = { read: n => files[n] ?? null, write: (n, t) => { files[n] = t; }, wait: (id, ms) => setTimeout(() => box.Brain.httpDone(id), ms), changed() {}, notify() {}, speak() {}, hush() {}, open() {}, log: console.log, onScreen: () => false, atLogin: () => false, voices: () => '[]',
  http(id, method, url, headers, body) {
    fetch(url, { method, body: body || undefined, headers: JSON.parse(headers), signal: AbortSignal.timeout(15000) }).then(async r => { const t = await r.text(); console.log(r.status, t.length, url.slice(0, 110)); B.httpDone(id, r.status, t, '', ''); })
      .catch(e => { console.log('---', String(e).slice(0, 60), url.slice(0, 110)); B.httpDone(id, 0, '', '', String(e)); });
  } };
const box = vm.createContext({ host }); vm.runInContext(fs.readFileSync(path.join(__dirname, '../../../maya/src/sync.js'), 'utf8'), box); vm.runInContext(fs.readFileSync(path.join(__dirname, '../app/brain.js'), 'utf8'), box);
const B = box.Brain; B.start();
const look = (words, music, place) => new Promise(done => B.inside.ownSearch('', { words, music, place }, (error, f) => { console.log('\n==', words.join(' | '), error || f.sources.length + ' sources, ' + f.text.length + ' letters'); if (f) console.log(f.text.split('\n\n').map(p => p.slice(0, 330)).join('\n\n')); done(!error); }));
(async () => { const a = await look(['best new jazz albums December 2026', 'contemporary jazz album review'], true), b = await look(['weather'], false, 'Antananarivo, Madagascar'), c = await look(['first double bass maker history', 'origin of the double bass']); await new Promise(done => B.inside.tavily('tvly-not-a-key', 'jazz', false, (status, list) => { console.log('\n== Tavily with a false key:', status, list.length); done(); }));
  await new Promise(done => B.inside.tavily('', 'new contemporary jazz albums review', true, (status, list) => { console.log('\n== Tavily without a key:', status, list.length, list.slice(0, 3).map(x => x.title + ' ' + x.url + ' ' + x.about.length + ' letters')); done(); }));
  process.exit(a && b && c ? 0 : 1); })();
