/* Makes each app's page and the list that Maya reads. Run it after any change:  node apps/build.js
   node apps/build.js --check  changes nothing and fails when a page or the list is out of date.
   The format is in README.md. */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const HERE = __dirname, CHECK = process.argv.includes('--check'), read = (...p) => fs.readFileSync(path.join(HERE, ...p), 'utf8');
const DOOR = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'">`;
const BASE = `*,*::before,*::after{box-sizing:border-box}html{font-size:var(--text,16px);-webkit-text-size-adjust:100%}body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--font-body);line-height:1.5;-webkit-font-smoothing:antialiased}h1,h2,h3,h4{font-family:var(--font-head);line-height:1.1;margin:0}p,ul,ol,figure{margin:0}ul,ol{padding:0;list-style:none}img,svg{max-width:100%;display:block}button,input,select,textarea{font:inherit;color:inherit}button{cursor:pointer;border:0;background:none}a{color:inherit}`;
const FONTS = [['Noto Sans', '400 700', 'noto-sans-latin.woff2'], ['Noto Serif', '400 600', 'noto-serif-latin.woff2']];
const font = ([name, weight, file]) => `@font-face{font-family:'${name}';font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${fs.readFileSync(path.join(HERE, 'fonts', file)).toString('base64')}) format('woff2')}`;
const NEEDS = ['weather'];   // what an app may ask Maya OS for (README.md)
const text = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const stop = why => { console.error('apps: ' + why); process.exit(1); };
let stale = 0;
const put = (file, words) => { const p = path.join(HERE, file); if (fs.existsSync(p) && fs.readFileSync(p, 'utf8') === words) return; if (CHECK) { console.error('apps: ' + file + ' is out of date, run node apps/build.js'); stale = 1; } else { fs.writeFileSync(p, words); console.log('made ' + file); } };

const apps = [];
for (const id of fs.readdirSync(HERE).sort()) {
  if (!fs.existsSync(path.join(HERE, id, 'app.json'))) continue;
  const a = JSON.parse(read(id, 'app.json')), page = id + '/index.html';
  if (a.id !== id || !/^[a-z][a-z0-9-]{1,30}$/.test(id)) stop(id + ': the id must be the name of the folder, in small letters');
  if (typeof a.name !== 'string' || !a.name || a.name.length > 40) stop(id + ': name');
  if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(a.version)) stop(id + ': version must look like 1.2.3');
  if (!['phone', 'website', 'webapp', 'desktop'].includes(a.kind)) stop(id + ': kind');
  if (typeof a.about !== 'string' || !a.about || a.about.length > 200) stop(id + ': about');
  if (a.needs !== undefined && (!Array.isArray(a.needs) || !a.needs.length || a.needs.some(n => !NEEDS.includes(n)) || new Set(a.needs).size !== a.needs.length)) stop(id + ': needs may only list ' + NEEDS.join(', '));
  if (fs.existsSync(path.join(HERE, id, 'src'))) {   // a page put together here; one without src/ is taken as it is
    const js = read(id, 'src', id + '.js'); if (/<\/script/i.test(js)) stop(id + ': the script would end itself');
    put(page, `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
${DOOR}
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${text(a.name)}</title>
<!-- Made by apps/build.js from apps/${id}/src, so change it there.
     Fonts: Noto Sans and Noto Serif, Copyright 2022 The Noto Project Authors (https://github.com/notofonts/latin-greek-cyrillic),
     SIL Open Font License 1.1 (https://openfontlicense.org), in full in apps/fonts/OFL.txt. -->
<style>
${FONTS.map(font).join('\n')}
${BASE}
${read(id, 'src', id + '.css').trim()}
</style>
</head>
<body>
${read(id, 'src', id + '.html').trim().replace(/\{\{version\}\}/g, a.version)}
<script>
(function () {
'use strict';
${js.trim()}
})();
</script>
</body>
</html>
`);
  }
  const bytes = fs.existsSync(path.join(HERE, page)) ? fs.readFileSync(path.join(HERE, page)) : stop(id + ': no index.html'), html = bytes.toString('utf8');
  if (bytes.length > 5e6) stop(id + ': the page is over 5 MB');
  if (!html.includes(DOOR)) stop(id + ': the page lacks the closed-door line (README.md)');
  if (html.indexOf('<style>') < 0 || html.indexOf('<script') >= 0 && html.indexOf('<script') < html.indexOf('<style>')) stop(id + ': a plain <style> must come before the first script');
  apps.push({ id, name: a.name, version: a.version, kind: a.kind, about: a.about, ...(a.needs && { needs: a.needs }), page, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') });
}
put('apps.json', JSON.stringify({ format: 1, apps }, null, 2) + '\n');
if (stale) process.exit(1);
console.log(apps.map(a => `${a.name} ${a.version}, ${a.size} bytes`).join('\n'));
