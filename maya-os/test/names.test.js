// node test/names.test.js: every name on OS belongs to one place. Maya's scripts share one page, and a name that is given twice quietly takes
// the first one away from whoever uses it. In 1.7.4 that stopped the radio (OS.quiet). Allowed: a wrapper that keeps the old one, and the few below.
const fs = require('fs'), path = require('path'), dir = path.join(__dirname, '..', 'shell');
const STATE = { lastHeard: 1, sending: 1 };   // not functions of a file, but something that changes as Maya runs
const given = {}; let bad = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((l, i) => {
  for (const m of l.matchAll(/(?<![\w.$])(?:window\.)?OS\.(\w+)\s*=(?!=)/g)) { const wraps = new RegExp('(var|let|const)\\s+\\w+\\s*=\\s*OS\\.' + m[1] + '\\s*;').test(l.slice(0, m.index)); if (!STATE[m[1]]) (given[m[1]] = given[m[1]] || []).push({ at: f + ':' + (i + 1), wraps }); }
});
for (const n in given) { const own = given[n].filter(x => !x.wraps); if (own.length > 1) { bad++; console.log('not ok  OS.' + n + ' is given in ' + own.map(x => x.at).join(' and ')); } }
console.log(bad ? bad + ' names are given twice' : 'ok  ' + Object.keys(given).length + ' names, each given once'); process.exit(bad ? 1 : 0);
