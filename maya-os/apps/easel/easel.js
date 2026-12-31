'use strict';
// Easel on Maya OS: the same studio as the page Easel, without a text box and without a key of its own. What the user wants
// is said to Maya; she calls window.Easel (at the end), and the drawing is asked from whoever answers her (../../shell/easel.js).
const OS = parent.OS;
const $ = i => document.getElementById(i), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const k in props) { const v = props[k]; if (v == null) continue; if (k === 'on') for (const n in v) e.addEventListener(n, v[n]); else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v) } e.append(...kids.filter(x => x != null)); return e };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const inert = html => { const b = document.implementation.createHTMLDocument('').body; b.innerHTML = html; return b };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- the open design ---------- */
let D = null;                 // {id,name,kind,tokens,css,js}
let M = inert('');            // its pieces, as an inert tree. Every element carries data-s
let ovr = {};                 // group style changes: {'.class': {prop: value}}
let screen = '', sel = null, info = null, scope = 'one', mode = 'edit', dev = 'phone', scale = 1;
let hist = [], hi = -1, jobs = [], takes = null, building = null, imgs = {}, imgsSent = false, ready = false;
let dirty = false, saveT = 0, docs = [];
const DEV = { phone: [390, 844], tablet: [820, 1100], desktop: [1280, 800], small: [760, 560], window: [1120, 740], large: [1440, 900] };
const BAR = 38, SIZES = { screens: [['phone', 'Phone'], ['tablet', 'Tablet'], ['desktop', 'Desktop']], windows: [['small', 'Small'], ['window', 'Window'], ['large', 'Large']] };   // a desktop app is seen in windows, everything else on devices
const isWin = () => !!D && D.kind === 'desktop', sizes = () => SIZES[isWin() ? 'windows' : 'screens'];

const at = id => id == null ? null : M.querySelector('[data-s="' + id + '"]');
const screens = () => [...M.children].filter(e => e.dataset.screen);
const curScreen = () => screens().find(s => s.dataset.screen === screen) || screens()[0];
const tokText = (t = D.tokens) => ':root{' + Object.entries(t).map(([k, v]) => k + ':' + v).join(';') + '}';
const ovrText = () => Object.entries(ovr).map(([k, o]) => k + k + k + '{' + Object.entries(o).map(([p, v]) => p + ':' + v).join(';') + '}').join('\n');
const fontsUrl = (t, css, html = '') => {
  const src = css.replace(/"/g, "'") + ';' + html.replace(/&quot;/g, "'");
  const f = new Set(), all = Object.entries(t).filter(([k]) => k.includes('font')).map(x => x[1]).join(';').replace(/"/g, "'") + ';' + (src.match(/font-family:[^;}"]+/g) || []).join(';');
  for (const m of all.matchAll(/'([A-Za-z0-9 ]{2,40})'/g)) f.add(m[1]);
  return f.size ? 'https://fonts.googleapis.com/css?display=swap&family=' + [...f].slice(0, 6).map(x => x.replace(/ /g, '+') + ':400,500,600,700,800').join('%7C') : '';
};
// Designs have no internet. The letters are fetched here, kept on the stick, and handed in as part of the style.
const letters = {}, wanted = {};
function lettersFor(url, then) {
  if (!url) return ''; if (letters[url]) return letters[url];
  if (wanted[url]) { if (then) wanted[url].push(then); return '' } wanted[url] = then ? [then] : [];
  OS.hand('letters', { url }, css => { const w = wanted[url]; if (css) letters[url] = css; setTimeout(() => { delete wanted[url] }, css ? 0 : 60000); if (css) w.forEach(f => f()) }); return '';
}

function clean(root) {
  for (const s of root.querySelectorAll('style')) { D.css += '\n' + s.textContent; s.remove() }
  for (const x of root.querySelectorAll('script,iframe,object,embed,link,meta,base')) x.remove();
  for (const e of root.querySelectorAll('*')) for (const a of [...e.attributes]) if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value) || a.name === 'contenteditable') e.removeAttribute(a.name);
}
function number(root = M) {
  const seen = new Set(); let max = 0;
  for (const e of M.querySelectorAll('[data-s]')) max = Math.max(max, +e.dataset.s || 0);
  for (const e of root.querySelectorAll('*')) { if (e.closest('svg') && e.tagName.toLowerCase() !== 'svg') { e.removeAttribute('data-s'); continue } const k = e.getAttribute('data-s'); if (!k || seen.has(k)) e.setAttribute('data-s', ++max); seen.add(e.getAttribute('data-s')) }
}

/* ---------- frame ---------- */
const F = $('frame'), send = m => ready && F.contentWindow.postMessage(m, '*');
function boot() {
  ready = false; imgsSent = false; clearTimeout(bootT); bootT = setTimeout(() => { if (D && !ready) toast('The canvas did not start. Close Easel and open it again.') }, 9000);
  F.srcdoc = '<!doctype html><html lang="en"><head><meta charset="utf-8">' + SHUT + '<style id="fonts"></style><style>' + (D.kind === 'phone' ? THIN : '') + BASE + '</style><style id="tok"></style><style id="css"></style><style id="ovr"></style><style id="scr"></style></head><body></body><script>(' + frameMain + ')()<\/script></html>';
}
function draw(extra = {}) {
  if (!D) return;
  const m = Object.assign({ t: 'set', html: M.innerHTML, css: D.css, tok: tokText(), ovr: ovrText(), js: D.js || '', screen, mode, scale, phone: D.kind === 'phone' && dev === 'phone', fonts: lettersFor(fontsUrl(D.tokens, D.css + ovrText(), M.innerHTML), () => { if (D && !building) draw() }) }, extra);
  if (!imgsSent) { m.imgs = imgs; imgsSent = ready }
  send(m);
}
let fitT = 0, bootT = 0;
function fit() {
  const v = $('view'), W = v.clientWidth, H = v.clientHeight; if (!W || !H) return;
  const [w, h0] = DEV[dev], phone = dev === 'phone', pad = phone ? 22 : 0;
  scale = Math.min(1, (W - pad) / w, dev === 'desktop' ? 1 : Math.max((H - pad) / h0, phone ? .62 : 0));   // a short stage crops the phone rather than shrinking it
  if (isWin()) scale = Math.min(1, W / w, H / (h0 + BAR));
  else if (dev !== 'phone' && W > 700) scale = Math.min(1, (W - pad) / w);
  const h = isWin() ? h0 + BAR : phone ? Math.min(h0, (H - pad) / scale) : Math.max(400, Math.min(H / scale, dev === 'desktop' && W < 600 ? 1400 : 4000)), b = $('bezel');
  b.className = isWin() ? 'win' : phone ? 'phone' : 'wide'; b.style.width = w + 'px'; b.style.height = h + 'px';
  b.style.transform = `translate(${Math.max(0, (W - w * scale) / 2)}px,${Math.max(0, (H - h * scale) / 2)}px) scale(${scale})`;
  send({ t: 'scale', scale }); clearTimeout(fitT); fitT = setTimeout(() => sel && send({ t: 'pick', id: sel, quiet: true }), 80);
}
const viewRO = new ResizeObserver(fit); viewRO.observe($('view'));
addEventListener('message', e => {
  if (e.source !== F.contentWindow || !e.data) return; const m = e.data;
  if (m.t === 'ready') { ready = true; draw(); if (sel) send({ t: 'pick', id: sel }) }
  if (!D) return;
  if (m.t === 'sel') { const was = sel; sel = at(m.id) ? m.id : null; info = m.info; if (sel && was !== sel) OS.easelTouched(); if (was !== sel) scope = 'one'; panel(); if (was !== sel) { layers(); chips() } }
  if (m.t === 'text') { const n = at(m.id); if (n && n.innerHTML !== m.html) { const t = inert(m.html); clean(t); n.innerHTML = t.innerHTML; number(); commit('Changed the words') } else draw() }
  if (m.t === 'move') { const n = at(m.id), r = at(m.ref); if (n && r) { r[m.after ? 'after' : 'before'](n); commit('Moved ' + label(n)) } }
  if (m.t === 'size') { const n = at(m.id); if (n) { if (m.w) { n.style.width = m.w; n.style.maxWidth = '100%'; n.style.flexShrink = 0 } if (m.h) n.style.setProperty(/^(svg|img)$/i.test(n.tagName) ? 'height' : 'min-height', m.h); commit('Resized ' + label(n)) } }
  if (m.t === 'screen') { screen = m.name; tabs() }
  if (m.t === 'key') key(m);
  if (m.t === 'err') toast('Something in this design stopped working.', 'Let Maya fix it', () => { tryIt(false); change('In Try mode the script failed with: ' + String(m.msg).slice(0, 300) + '. Rewrite the script with @@js so that it works.', null, 'Fix what stopped working') });
});

/* ---------- history and saving ---------- */
const snap = () => JSON.stringify({ html: M.innerHTML, css: D.css, js: D.js, tokens: D.tokens, ovr, screen });
let lastC = {};
function commit(what, tag) {
  number(); if (!curScreen()) screen = ''; else screen = curScreen().dataset.screen;
  const s = snap(); if (hist[hi] && hist[hi].s === s) return;
  const now = Date.now(), join = tag && lastC.tag === tag && now - lastC.t < 1500 && hi > 0 && hi === hist.length - 1;
  if (join) hist[hi] = { l: what, s }; else { hist = hist.slice(0, hi + 1); hist.push({ l: what, s }); if (hist.length > 80) hist.shift(); hi = hist.length - 1 }
  lastC = { tag, t: now }; draw(); chrome(); save();
}
function restore(i) {
  if (!hist[i]) return; hi = i; lastC = {}; takes = null; const o = JSON.parse(hist[i].s);
  M = inert(o.html); D.css = o.css; D.js = o.js; D.tokens = o.tokens; ovr = o.ovr;
  if (!screens().some(s => s.dataset.screen === screen)) screen = o.screen;
  if (!at(sel)) { sel = null; info = null }
  draw(); chrome(); panel(); takeBar(); send({ t: 'info' }); save();
}
const undo = () => { if (takes) { dropTakes(); return } restore(hi - 1) }, redo = () => restore(hi + 1);
const payload = () => ({ name: D.name, kind: D.kind, tokens: D.tokens, css: D.css + (Object.keys(ovr).length ? '\n' + ovrText() : ''), js: D.js || '', html: M.innerHTML });
// the photos that this design uses
const mine = () => { const o = {}; for (const m of (M.innerHTML + D.css).matchAll(/img:([\w-]{4,})/g)) if (imgs[m[1]]) o[m[1]] = imgs[m[1]]; return o };
function save() { dirty = true; clearTimeout(saveT); saveT = setTimeout(flush, 900) }
function flush() {
  clearTimeout(saveT); if (!dirty || !D || building) return; dirty = false;
  const id = D.id, d = Object.assign(payload(), { at: Date.now(), stamp: uid(), imgs: mine() });
  const i = docs.findIndex(x => x.id === id); if (i >= 0) docs[i] = Object.assign({ id }, d); else docs.unshift(Object.assign({ id }, d));
  OS.ask('write', ['easel-' + id + '.json', JSON.stringify(d)]);
}
addEventListener('visibilitychange', () => { if (document.hidden) flush() });

/* ---------- open, close ---------- */
function open(d, fresh) {
  D = { id: d.id || uid(), name: d.name || 'Untitled', kind: d.kind || 'website', tokens: Object.assign({}, d.tokens), css: d.css || '', js: d.js || '' };
  M = inert(d.html || ''); clean(M); number(); ovr = {}; sel = null; info = null; takes = null; mode = 'edit'; hist = []; hi = -1; Object.assign(imgs, d.imgs);
  screen = screens()[0] ? screens()[0].dataset.screen : '';
  dev = isWin() ? (innerWidth <= 700 ? 'small' : 'window') : D.kind === 'phone' || innerWidth <= 700 ? 'phone' : 'desktop';
  $('name').value = D.name; document.body.classList.remove('at-home', 'trying'); $('try').textContent = 'Try it';
  if (!fresh) { hist = [{ l: 'Opened', s: snap() }]; hi = 0 }
  remember(D.id); boot(); fit(); chrome(); panel(); takeBar();
  OS.easelTouched();
}
function home() {
  if (building) building.abort(); jobs.forEach(j => j.ctl.abort()); jobs = []; drawJobs(); flush(); D = null; sel = null; F.srcdoc = ''; ready = false; remember('');
  document.body.className = 'at-home'; $('toast').hidden = true; $('menu').hidden = true; OS.easelRuns(''); cards(); OS.easelTouched();
}
const remember = () => { };

/* ---------- @@ format ---------- */
function parse(text) {
  const out = []; let cur = null;
  for (const line of text.split('\n')) {
    const m = /^@@(\w+)[ \t]*(.*)$/.exec(line);
    if (m) {
      if (cur) cur.done = true; cur = { cmd: m[1].toLowerCase(), arg: m[2].trim(), body: '', done: false }; out.push(cur);
      if (/^(css|js)$/.test(cur.cmd)) cur.body = cur.arg && cur.arg + '\n'; else { const x = /^([^<]*?\d+)\s*(<.*)$/.exec(cur.arg); if (x) { cur.arg = x[1]; cur.body = x[2] + '\n' } }   // content on the same line
    }
    else if (cur && !/^```/.test(line)) cur.body += line + '\n';
  }
  return out;
}
const whole = h => { const i = h.lastIndexOf('<'); return i > h.lastIndexOf('>') ? h.slice(0, i) : h };
const screenHtml = (name, body) => { const m = document.createElement('main'); m.setAttribute('data-screen', name.slice(0, 40) || 'Screen'); m.innerHTML = ''; return m.outerHTML.replace('</main>', body + '</main>') };
function token(arg) { const m = /^(--[\w-]+)\s*:\s*([^;{}<>]+);?$/.exec(arg); if (m) D.tokens[m[1]] = m[2].trim() }
function fromBlocks(bs) {     // a whole design
  D.tokens = {}; D.css = ''; D.js = ''; let h = '';
  for (const b of bs) {
    if (b.cmd === 'name' && b.arg && (b.done || b.body)) D.name = b.arg.slice(0, 60);
    if (b.cmd === 'token' && b.done) token(b.arg);
    if (b.cmd === 'css') D.css += b.body;
    if (b.cmd === 'js') D.js = b.body;
    if (b.cmd === 'screen' && (b.done || b.body)) h += screenHtml(b.arg, whole(b.body));
  }
  M = inert(h); clean(M); number();
}
function flatten() { if (Object.keys(ovr).length) { D.css += '\n' + ovrText(); ovr = {} } }
function put(id, html, how) {
  const n = at(id); if (!n) return null;
  const t = inert(html); clean(t); let first = t.firstElementChild; if (!first) return null;
  if (how === 'replace') {
    if (n.dataset.screen) { if (first.tagName === 'MAIN' && t.children.length === 1) { n.className = first.className; if (first.getAttribute('style')) n.setAttribute('style', first.getAttribute('style')); n.innerHTML = first.innerHTML } else n.innerHTML = t.innerHTML; number(); return n }
    first.setAttribute('data-s', id); const inside = new Set([...n.querySelectorAll('[data-s]')].map(e => e.dataset.s));
    for (const e of t.querySelectorAll('[data-s]')) if (e !== first && !inside.has(e.dataset.s)) e.removeAttribute('data-s');
    n.replaceWith(...t.children);
  } else {
    for (const e of t.querySelectorAll('[data-s]')) if (at(e.dataset.s)) e.removeAttribute('data-s');
    n[n.dataset.screen && how !== 'append' ? 'append' : how](...t.children);
  }
  number(); return first;
}
function applyBlock(b, job) {
  const id = (b.arg.match(/\d+/) || [])[0];
  switch (b.cmd) {
    case 'say': job.say = (b.arg + ' ' + b.body).trim().slice(0, 200); return false;
    case 'token': token(b.arg); return true;
    case 'css': flatten(); D.css += '\n' + b.body; return true;
    case 'js': D.js = b.body; return true;
    case 'replace': case 'before': case 'after': case 'append': return !!put(id, b.body, b.cmd);
    case 'remove': { const n = at(id); if (n) n.remove(); return !!n }
    case 'screen': { const s = screens().find(x => x.dataset.screen.toLowerCase() === b.arg.toLowerCase()); if (s) put(s.dataset.s, b.body, 'replace'); else { const t = inert(screenHtml(b.arg, b.body)); clean(t); for (const e of t.querySelectorAll('[data-s]')) if (at(e.dataset.s)) e.removeAttribute('data-s'); M.append(...t.children); number(); screen = b.arg.slice(0, 40) } return true }
    case 'take': { if (!at(job.id)) return false; if (!takes || takes.job !== job) { if (takes) dropTakes(); takes = { job, id: job.id, orig: at(job.id).outerHTML, list: [], on: -1 } } takes.list.push(b.body); if (takes.on < 0) showTake(0); takeBar(); return false }
  }
  return false;
}

/* ---------- asking whoever answers Maya ---------- */
// The rules go first in every question, so that they can be kept ready between two of them.
function sample(prompt, o) {
  return new Promise((ok, no) => {
    const id = uid(); if (o.signal) o.signal.addEventListener('abort', () => { OS.sketchStop(id); no({ code: 'cancelled' }) });
    OS.sketch({ id, rules: RULES, prompt, light: o.effort === 'low', picture: o.picture, on: o.onText }, (bad, text) => bad ? no({ code: 'maya', words: bad, text }) : ok({ text }));
  });
}
const RULES = `You are the designer inside Easel, a live design studio. Your answer is drawn on the canvas while you write it. Begin at once with the first @@ line; write no introduction, no commentary outside the format below, no Markdown and no code fences.

FORMAT. Each instruction starts at the beginning of a line with @@. Its content follows on the next lines until the next @@ line.
HTML rules: plain semantic HTML, everything visible is present in the HTML (scripts only add behaviour, never content that is there at the start). No <script>, <style>, <link>, no inline event handlers, no remote images. Draw pictures as inline SVG with a few confident, recognisable shapes. Icons are inline SVG, never emoji. An image written src="img:..." is the person's own: keep its address exactly.
A button or link that opens another screen has data-go="Screen name". It works without script. A link to a part of the same screen is href="#id".
CSS rules: flat selectors with short class names, no nesting, no :has(), no light-dark(), no @import. Colours, fonts, corners and spacing always come from the design tokens, so the person's sliders can restyle everything: var(--bg) var(--surface) var(--ink) var(--muted) var(--accent) var(--on-accent) var(--line) var(--radius) var(--font-head) var(--font-body); spacing as calc(var(--space)*n); text sizes in rem. Extra colour tokens are welcome. Token colours are plain hex. --text is the base text size, which html already uses.
Each screen is wrapped by the studio in <main data-screen="Name">, at least as tall as the window. Never write that wrapper, <html> or <body>.
SCRIPT rules: vanilla JS, one block for the whole design, tolerant of missing elements. No network, no alert(), confirm() or prompt(). What the person enters is kept with localStorage, as text under one key, read at the start inside try/catch; it must also work when nothing is kept yet. Every loop ends.

DESIGN. Work like a good studio: one clear idea taken from the subject, its own colours and type, a strong first screen. Real, specific, believable words. Any Google Font by name, quoted, with a fallback. Text contrast is always comfortable, touch targets are at least 44px. Avoid the stock look: cream with a serif and rust, purple gradients, dark with neon, everything in bordered cards, tiny capitals above headings, coloured edge bars, slogans, invented testimonials or statistics.`;
const KIND = {
  phone: 'A phone app, 390 by 844. Leave 54px at the top of every screen for the status bar and 24px at the bottom. Two to four connected screens that feel like a shipped app, with a fixed tab bar only if it helps.',
  website: 'A website, responsive from 390px phones to wide desktops with media queries at 760px. One rich main page from navigation to footer, and at most one or two short further screens that its buttons lead to.',
  desktop: 'A desktop application for Mac, Windows or Linux, shown in its own resizable window: 1120 by 740 normally, and it must also hold at 760 by 560 and 1440 by 900. The studio draws the title bar with the window buttons, so never draw those. It should feel like installed software, not a web page: the window fills exactly 100vh and never scrolls as a whole, each pane scrolls inside itself; compact controls sized for a mouse (28 to 36px, not 44px); base text 13 to 15px; a menu bar or toolbar, a sidebar or list, a main work area and an inspector or status bar where they fit the job. Menus open, selection, keyboard shortcuts and the main actions really work through the script. One main window screen filled with believable work in progress, and one or two more such as Settings.',
  webapp: 'A web app for a desktop browser that also works at 390px (media query at 760px). One main working screen filled with believable data, mid-use, and one or two further screens. The main actions really work through the script.'
};
const say = e => e && e.words || { nothing: 'Nothing was changed. Try saying it another way.' }[e && e.code] || 'The connection broke off. Ask again.';

async function build(brief, kind, pic, tell) {
  if (building) building.abort(); flush();
  open({ name: 'New design', kind, tokens: { '--bg': '#ffffff', '--ink': '#161616', '--font-body': 'system-ui' }, css: '', html: '' }, true);
  const ctl = building = new AbortController(), my = D; document.body.classList.add('busy'); $('building').hidden = false; $('buildMsg').textContent = 'Thinking it through. The first strokes can take a minute…'; $('buildSw').textContent = '';
  let last = 0, text = '', failed = null, cut = false, slow = 180;
  const paint = fin => {
    if (D !== my) return; const began = Date.now(), bs = parse(text); fromBlocks(bs);
    const sc = bs.filter(b => b.cmd === 'screen'), l = bs[bs.length - 1];
    if (sc.length) screen = sc[sc.length - 1].arg.slice(0, 40);
    if (fin && screens()[0]) screen = screens()[0].dataset.screen;
    $('name').value = $('winName').textContent = D.name;
    if (l) $('buildMsg').textContent = { token: 'Choosing colours and type…', name: 'Choosing colours and type…', css: 'Working out the style…', js: 'Making it work…' }[l.cmd] || (l.cmd === 'screen' ? 'Drawing ' + l.arg + '…' : 'Finishing…');
    $('buildSw').replaceChildren(...Object.values(D.tokens).filter(v => /^#[0-9a-f]{3,8}$/i.test(v)).slice(0, 7).map(v => { const i = el('i'); i.style.background = v; return i }));
    draw({ mode: 'watch', follow: !fin && kind !== 'phone' && kind !== 'desktop' }); tabs(); slow = Math.max(180, 5 * (Date.now() - began));   // an old computer draws less often
  };
  try {
    const r = await sample('TASK. Design this from scratch.\nKind: ' + KIND[kind] + (pic ? '\nThe attached picture is the person\'s sketch or reference. Follow its layout and intent closely.' : '') + '\nThe person asks: ' + brief +
      '\n\nAnswer in exactly this order:\n@@name A short name\n@@token --bg: #hex (then one @@token line for each: surface, ink, muted, accent, on-accent, line, any extra colours, --radius, --space, --text, --font-head, --font-body)\n@@css\n(all styles, compact, about 60 to 110 rules)\n@@screen First screen name\n(its HTML)\n@@screen Next name\n(its HTML)\n@@js\n(short script, or leave this block out)\n@@end',
      { signal: ctl.signal, effort: 'medium', picture: pic, onText: t => { text = t; const n = Date.now(); if (n - last > slow) { last = n; paint() } } });
    text = r.text; cut = !/^@@end/m.test(text);
  } catch (e) { failed = e; if (e && e.text) text = e.text }
  if (D !== my) { building = null; document.body.classList.remove('busy'); $('building').hidden = true; return }
  paint(true); building = null; document.body.classList.remove('busy'); $('building').hidden = true;
  if (!screens().length) { home(); const w = failed && failed.code === 'cancelled' ? 'Stopped.' : failed ? say(failed) : 'Nothing that could be drawn came back. Ask Maya once more.'; $('homeNote').textContent = w; if (tell && !(failed && failed.code === 'cancelled')) tell(w, true); return }
  hist = [{ l: 'First version', s: snap() }]; hi = 0; my.log = ['Built from: ' + brief.slice(0, 400)]; draw({ top: true }); chrome(); panel(); save();
  if (tell && !(failed && failed.code === 'cancelled')) tell(failed ? say(failed) + ' What was drawn is kept.' : cut ? 'It stopped before the end; what was drawn is kept.' : '', cut);
  toast(failed && failed.code !== 'cancelled' ? say(failed) + ' What was drawn is kept.' : cut ? 'It stopped before the end.' : 'Click a piece, or tell Maya what to change.', cut || failed ? 'Finish it' : null, () => change('The design was cut off before it was complete. Finish what is missing: complete the last screen, add the script if needed.', null, 'Finish the design'));
}

async function change(ask, id, shown, opt = {}) {
  if (jobs.filter(j => !j.bad).length >= 3) { toast('Three changes are on their way already. One moment.'); return false }
  const n = at(id); if (id && !n) id = null;
  const job = { id: id || (opt.takes ? curScreen().dataset.s : null), shown, ctl: new AbortController(), who: D }; jobs.push(job); drawJobs();
  let all = M.innerHTML, note = ''; flatten();
  if (all.length > 70000) { const c = curScreen(); all = c.outerHTML; note = 'Only the current screen is shown. Other screens: ' + screens().filter(s => s !== c).map(s => s.dataset.screen).join(', ') + '.\n' }
  const T = at(job.id);
  const prompt = 'This is a change to an existing design. Kind: ' + KIND[D.kind] +
    '\nEvery element has a number in data-s. Use only what you need of:\n@@say (one short sentence for the person, first, plain words about the look)\n@@token --name: value\n@@css (rules added after the existing style sheet; override by using the same selector)\n@@replace NUMBER (the complete new element, keeping data-s on parts you keep)\n@@before NUMBER, @@after NUMBER, @@append NUMBER (new elements)\n@@remove NUMBER\n@@screen Name (a new screen, or the full new content of an existing one)\n@@js (the complete new script)\n@@end (always last)\nBe quick: the smallest change that fully does what is asked. For a matter of style, use @@css or @@token instead of rewriting HTML. Inline style attributes win over @@css, so @@replace those pieces. Leave everything that was not asked about alone.' +
    '\n\nTOKENS\n' + tokText() + '\n\nSTYLE SHEET\n' + D.css + '\n\nSCRIPT\n' + (D.js || '(none)') + '\n\nHTML\n' + note + all + '\n\nThe person is looking at the screen "' + screen + '".' +
    (D.log && D.log.length ? '\nEarlier requests, oldest first:\n' + D.log.slice(-6).join('\n') : '') +
    (T ? '\n\nTHE PERSON SELECTED element ' + job.id + ' (' + label(T) + '): ' + T.outerHTML.slice(0, 600) + '\n"This" and "it" mean that piece. Change that piece only; for a new class name of your own do not restyle others that share its old class.' : '\n\nNothing is selected, so the request is about the whole design.') +
    (opt.pic ? '\nA picture from the person is attached as a reference.' : '') +
    (opt.takes ? '\n\nGive three clearly different takes on that piece: different in layout, scale and feeling, with the same purpose and words. Answer with @@say, then one @@css block with new class names for all three, then @@take 1, @@take 2, @@take 3, each holding the one complete element, then @@end.' + (T.dataset.screen ? ' The piece is a whole screen: each take holds the screen content without its <main> wrapper.' : '') : '') +
    '\n\nREQUEST: ' + ask;
  let done = 0, did = false, text = '';
  const step = fin => {
    if (D !== job.who) return; const bs = parse(text); let hit = false;
    while (done < bs.length && (bs[done].done || fin)) { const b = bs[done++]; if (applyBlock(b, job)) hit = true; if (b.cmd === 'say') drawJobs() }
    if (hit) { did = true; if (at(sel) === null) sel = null; draw(); tabs() }
  };
  try {
    const r = await sample(prompt, { signal: job.ctl.signal, effort: opt.takes ? 'medium' : 'low', picture: opt.pic, onText: t => { if (text && !t.startsWith(text.slice(0, 40))) { if (did) restore(hi); done = 0; did = false } text = t; step(false) } });
    text = r.text; step(true);
    if (D !== job.who) return;
    if (!did && !(takes && takes.job === job)) throw { code: 'nothing' };
    jobs = jobs.filter(j => j !== job); (D.log = D.log || []).push(shown.slice(0, 200) + (job.say ? ' (done: ' + job.say + ')' : '')); if (opt.tell) opt.tell(job.say || '', false);
    if (did) commit(cap(shown)); if (job.say) toast(job.say);
  } catch (e) {
    if (D !== job.who) return;
    if (did) commit(cap(shown));
    if (e && e.code === 'cancelled') jobs = jobs.filter(j => j !== job);
    else { job.bad = e && e.code === 'nothing' ? (job.say || 'Nothing was changed. Try saying it another way.') : say(e); job.again = () => change(ask, id, shown, opt); if (opt.tell) opt.tell(job.bad, true) }
  }
  drawJobs(); layers(); send({ t: 'info' });
}
function drawJobs() {
  $('jobs').replaceChildren(...jobs.map(j => el('div', { className: 'job' + (j.bad ? ' bad' : '') }, el('i'), el('span', { textContent: j.bad || j.say || j.shown }),
    j.bad ? el('button', { className: 'quiet', textContent: 'Try again', on: { click: () => { jobs = jobs.filter(x => x !== j); drawJobs(); j.again() } } }) : null,
    el('button', { className: 'quiet', textContent: j.bad ? 'Close' : 'Stop', on: { click: () => { if (j.bad) { jobs = jobs.filter(x => x !== j); drawJobs() } else j.ctl.abort() } } }))));
  send({ t: 'busy', ids: jobs.filter(j => !j.bad).map(j => j.id || (curScreen() ? curScreen().dataset.s : null)).filter(Boolean) });
}

/* three takes */
function showTake(i) { const t = takes; t.on = i; const h = i < 0 ? t.orig : t.list[i]; put(t.id, h, 'replace'); draw(); takeBar(); layers() }
function takeBar() {
  const b = $('takes'); b.hidden = !takes; if (!takes) return;
  b.replaceChildren(el('button', { textContent: 'Original', 'aria-pressed': takes.on < 0, on: { click: () => showTake(-1) } }), ...takes.list.map((x, i) => el('button', { textContent: 'Version ' + (i + 1), 'aria-pressed': takes.on === i, on: { click: () => showTake(i) } })),
    el('button', { className: 'go', textContent: 'Keep this one', on: { click: keepTake } }));
}
function keepTake() { const n = takes.on; takes = null; takeBar(); if (n >= 0) commit('Kept version ' + (n + 1)) }
function dropTakes() { const t = takes; takes = null; takeBar(); put(t.id, t.orig, 'replace'); draw(); layers() }

/* ---------- names for pieces ---------- */
const NAMES = { H1: 'Heading', H2: 'Heading', H3: 'Heading', H4: 'Heading', P: 'Text', SPAN: 'Text', B: 'Text', STRONG: 'Text', A: 'Link', BUTTON: 'Button', IMG: 'Picture', SVG: 'Drawing', UL: 'List', OL: 'List', LI: 'List item', NAV: 'Navigation', HEADER: 'Header', FOOTER: 'Footer', SECTION: 'Section', ARTICLE: 'Card', ASIDE: 'Side panel', INPUT: 'Field', TEXTAREA: 'Field', SELECT: 'Chooser', LABEL: 'Field label', FORM: 'Form', HR: 'Divider', TABLE: 'Table' };
const label = e => !e ? 'Everything' : e.dataset.screen ? 'Screen' : NAMES[e.tagName.toUpperCase()] || (e.children.length ? 'Group' : e.textContent.trim() ? 'Text' : 'Shape');
const hint = e => { if (e.dataset.screen) return e.dataset.screen; const t = e.children.length && ![...e.children].every(c => /^(b|i|em|strong|span|br|a|small)$/i.test(c.tagName)) ? '' : e.textContent.trim().replace(/\s+/g, ' ').slice(0, 26); return t || (e.classList[0] || '').replace(/[-_]/g, ' ') };
const select = id => { sel = at(id) ? id : null; info = null; scope = 'one'; send({ t: 'pick', id: sel }); layers(); chips(); if (!ready || !sel) panel() };

/* ---------- style changes ---------- */
const group = () => { const n = at(sel), c = n && n.classList[0]; return c && !/[^\w-]/.test(c) ? $$('.' + c, M) : [] };
function setStyle(props, what, live) {
  const n = at(sel); if (!n) return;
  if (scope === 'all' && group().length > 1) {
    const k = '.' + n.classList[0]; ovr[k] = Object.assign(ovr[k] || {}, props);
    let inl = false; for (const g of group()) for (const p in props) if (g.style.getPropertyValue(p)) { g.style.removeProperty(p); inl = true }
    if (inl) draw(); else send({ t: 'ovr', ovr: ovrText() });
  } else for (const p in props) { n.style.setProperty(p, props[p]); send({ t: 'style', id: sel, p, v: props[p] }) }
  if (!live) { commit(what + ', ' + label(n).toLowerCase(), 'style' + sel + scope + Object.keys(props)[0]); send({ t: 'info' }) }
}
function setTok(props, what, live) { Object.assign(D.tokens, props); send({ t: 'tok', tok: tokText() }); if (!live) commit(what, 'tok' + Object.keys(props).join()) }
const hex = (() => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.canvas.width = c.canvas.height = 1; return v => { c.clearRect(0, 0, 1, 1); c.fillStyle = '#000'; c.fillStyle = v; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return d[3] < 10 ? null : '#' + [d[0], d[1], d[2]].map(x => x.toString(16).padStart(2, '0')).join('') } })();
const colours = () => Object.entries(D.tokens).filter(([k, v]) => /^#[0-9a-f]{3,8}$/i.test(v));
const nice = k => ({ '--bg': 'Page', '--surface': 'Panels', '--ink': 'Text', '--muted': 'Soft text', '--accent': 'Accent', '--on-accent': 'On accent', '--line': 'Lines' }[k] || cap(k.slice(2).replace(/-/g, ' ')));

function slide(name, v, min, max, step, fmt, set) {
  const out = el('output', { textContent: fmt(v) }), r = el('input', { type: 'range', 'aria-label': name, min, max, step }); r.value = v;
  r.addEventListener('input', () => { out.textContent = fmt(+r.value); set(+r.value, true) }); r.addEventListener('change', () => set(+r.value, false));
  return el('label', { className: 'ct' }, el('span', { textContent: name }), r, out);
}
const seg = (name, opts, cur, set) => el('div', { className: 'ct w' }, el('span', { textContent: name }), el('div', { className: 'seg', role: 'group', 'aria-label': name }, ...opts.map(([v, t]) => el('button', { textContent: t, 'aria-pressed': v === cur, on: { click: e => { $$('button', e.target.parentNode).forEach(b => b.setAttribute('aria-pressed', b === e.target)); set(v) } } }))));
const pickC = (name, v, set, none) => el('div', { className: 'ct w' }, el('span', { textContent: name }), el('div', { className: 'sw' },
  (() => { const i = el('input', { type: 'color', 'aria-label': name + ', any colour', value: v || '#ffffff' }); i.addEventListener('input', () => set(i.value, true)); i.addEventListener('change', () => set(i.value, false)); return i })(),
  ...colours().slice(0, 9).map(([k, c]) => { const b = el('button', { title: nice(k), 'aria-label': name + ': ' + nice(k), on: { click: () => set('var(' + k + ')', false) } }); b.style.background = c; return b }),
  none ? el('button', { textContent: '×', title: 'None', 'aria-label': 'No ' + name.toLowerCase(), on: { click: () => set('transparent', false) } }) : null));
const fontSel = (name, cur, set) => { const s = el('select', { 'aria-label': name }), list = [...new Set([cur, ...FONTS])].filter(Boolean); s.append(...list.map(f => el('option', { value: f, textContent: f, selected: f === cur }))); s.addEventListener('change', () => set(s.value)); return el('label', { className: 'ct w' }, el('span', { textContent: name }), s) };
const famOf = v => { const f = String(v || '').split(',')[0].replace(/['"]/g, '').trim(); return f === 'system-ui' ? '' : f };
const px = v => Math.round(v) + '', H3 = t => el('h3', { textContent: t });

function panel() {
  if (!D) return; const P = $('inspector'), act = document.activeElement; if (act && P.contains(act) && act.type === 'range' && info && P.dataset.for === (sel || 'all') + scope) return;
  P.dataset.for = (sel || 'all') + scope; const n = at(sel); targetChip();
  if (!n) { theme(P); return }
  if (!info || !info.cs) { P.replaceChildren(); return }
  const c = info.cs, f = parseFloat, kids = [], add = (...k) => kids.push(...k), tag = n.tagName.toLowerCase(), pic = tag === 'svg' || tag === 'img', hasText = !!n.textContent.trim() && !pic || /input|textarea/.test(tag);
  const path = []; for (let p = n.parentElement; p && p !== M; p = p.parentElement) path.unshift(p);
  add(el('div', { className: 'crumbs scroll' }, el('button', { textContent: 'Everything', on: { click: () => select(null) } }), ...path.slice(-3).map(p => el('button', { textContent: '› ' + label(p), on: { click: () => select(p.dataset.s) } }))));
  add(el('div', { className: 'ih' }, el('b', { textContent: label(n) }), el('button', { className: 'quiet', textContent: 'Done', on: { click: () => select(null) } })));
  const g = group().length; if (g > 1) add(el('div', { className: 'seg scope', role: 'group', 'aria-label': 'What the sliders change' }, el('button', { textContent: 'Just this', 'aria-pressed': scope === 'one', on: { click: () => { scope = 'one'; panel() } } }), el('button', { textContent: 'All ' + g + ' like it', 'aria-pressed': scope === 'all', on: { click: () => { scope = 'all'; panel() } } })));
  if (!n.dataset.screen) add(el('div', { className: 'acts' }, ...[['Earlier', () => move(-1)], ['Later', () => move(1)], ['Copy', dupe], ['Delete', del]].map(([t, h]) => el('button', { textContent: t, on: { click: h } }))));
  else add(el('div', { className: 'acts' }, el('button', { textContent: 'Copy', on: { click: dupe } }), el('button', { textContent: 'Delete', disabled: screens().length < 2, on: { click: del } })));
  const canWrite = hasText && !/input|textarea/.test(tag) && [...n.querySelectorAll('*')].every(x => /^(b|i|em|strong|a|span|br|small|code|mark|sup|sub|u|s)$/i.test(x.tagName));
  if (canWrite) add(el('button', { textContent: 'Edit the words', style: 'width:100%', on: { click: () => send({ t: 'edit', id: sel }) } }));
  if (pic || !n.children.length && !hasText) add(el('button', { textContent: 'Use a photo of yours', style: 'width:100%', on: { click: () => choosePhoto() } }));
  if (hasText) {
    const fs = f(c.fontSize); add(H3('Words'),
      slide('Size', fs, 10, Math.max(120, Math.ceil(fs)), 1, px, (v, l) => setStyle({ 'font-size': v + 'px' }, 'Text size', l)),
      slide('Weight', f(c.fontWeight), 300, 900, 100, px, (v, l) => setStyle({ 'font-weight': v }, 'Weight', l)),
      slide('Line space', f(c.lineHeight) / fs || 1.2, .8, 2.2, .05, v => v.toFixed(2), (v, l) => setStyle({ 'line-height': v }, 'Line space', l)),
      slide('Letter space', (f(c.letterSpacing) || 0) / fs, -.08, .3, .01, v => v.toFixed(2), (v, l) => setStyle({ 'letter-spacing': v + 'em' }, 'Letter space', l)),
      seg('Align', [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], { start: 'left', end: 'right' }[c.textAlign] || c.textAlign, v => setStyle({ 'text-align': v }, 'Alignment')),
      pickC('Colour', hex(c.color), (v, l) => setStyle({ color: v }, 'Text colour', l)),
      fontSel('Font', famOf(c.fontFamily), v => { setStyle({ 'font-family': "'" + v + "', sans-serif" }, 'Font'); draw() }));
  }
  add(H3('Box'));
  if (tag !== 'svg') add(pickC('Fill', hex(c.backgroundColor), (v, l) => setStyle({ background: v }, 'Fill', l), true));
  add(slide('Space above', f(c.marginTop) || 0, -40, 200, 1, px, (v, l) => setStyle({ 'margin-top': v + 'px' }, 'Space above', l)));
  if (!pic) add(slide('Inside, tall', f(c.paddingTop), 0, 160, 1, px, (v, l) => setStyle({ 'padding-top': v + 'px', 'padding-bottom': v + 'px' }, 'Inside space', l)), slide('Inside, wide', f(c.paddingLeft), 0, 160, 1, px, (v, l) => setStyle({ 'padding-left': v + 'px', 'padding-right': v + 'px' }, 'Inside space', l)));
  add(slide('Corners', Math.min(80, f(c.borderTopLeftRadius) || 0), 0, 80, 1, px, (v, l) => setStyle(Object.assign({ 'border-radius': v + 'px' }, pic ? { overflow: 'hidden' } : {}), 'Corners', l)),
    slide('Outline', f(c.borderTopWidth) || 0, 0, 12, .5, v => v + '', (v, l) => setStyle({ border: v ? v + 'px solid ' + (f(c.borderTopWidth) ? 'currentColor' : 'var(--line, currentColor)') : '0' }, 'Outline', l)),
    slide('Shadow', c.boxShadow === 'none' ? 0 : 2, 0, 5, 1, px, (v, l) => setStyle({ 'box-shadow': v ? `0 ${v * 3}px ${v * 9}px rgba(0,0,0,${(.05 + v * .035).toFixed(2)})` : 'none' }, 'Shadow', l)),
    slide('Fade', f(c.opacity), .05, 1, .05, v => Math.round(v * 100) + '%', (v, l) => setStyle({ opacity: v }, 'Fade', l)));
  const flex = c.display.includes('flex'), grid = c.display.includes('grid');
  if (n.children.length > 1 && !pic) {
    add(H3('Pieces inside'), seg('Lay out', [['row', 'Side by side'], ['column', 'Stacked']], grid ? (c.gridTemplateColumns.split(' ').length > 1 ? 'row' : 'column') : flex ? c.flexDirection.replace('-reverse', '') : 'column',
      v => { grid ? setStyle({ 'grid-template-columns': v === 'row' ? 'repeat(' + Math.min(4, n.children.length) + ',minmax(0,1fr))' : 'minmax(0,1fr)' }, 'Layout') : setStyle(Object.assign({ display: 'flex', 'flex-direction': v }, flex ? {} : { gap: '12px' }), 'Layout'); setTimeout(() => send({ t: 'info' }), 60) }));
    if (grid) add(slide('Columns', c.gridTemplateColumns.split(' ').length, 1, 6, 1, px, (v, l) => setStyle({ 'grid-template-columns': 'repeat(' + v + ',minmax(0,1fr))' }, 'Columns', l)));
    if (flex || grid) add(slide('Gap', f(c.gap) || 0, 0, 100, 1, px, (v, l) => setStyle({ gap: v + 'px' }, 'Gap', l)), seg('Line up', [['start', 'Start'], ['center', 'Middle'], ['end', 'End'], ['stretch', 'Fill']], { 'flex-start': 'start', 'flex-end': 'end', normal: 'stretch' }[c.alignItems] || c.alignItems, v => setStyle({ 'align-items': v }, 'Line up')));
  }
  if (!n.dataset.screen && screens().length > 1) {
    const s = el('select', { 'aria-label': 'Tapping this opens' }); s.append(el('option', { value: '', textContent: 'Nothing' }), ...screens().map(x => el('option', { value: x.dataset.screen, textContent: x.dataset.screen, selected: x.dataset.screen === n.getAttribute('data-go') })));
    s.addEventListener('change', () => { s.value ? n.setAttribute('data-go', s.value) : n.removeAttribute('data-go'); commit('Linked a screen') }); add(H3('When tapped'), el('label', { className: 'ct w' }, el('span', { textContent: 'Opens' }), s));
  }
  P.replaceChildren(...kids);
}
function theme(P) {
  if (!$('pairFonts')) { const names = [...new Set(PAIRS.map(p => p[0]))], p = el('style', { id: 'pairFonts' }), u = 'https://fonts.googleapis.com/css?display=swap&family=' + names.map(n => n.replace(/ /g, '+')).join('%7C') + '&text=' + encodeURIComponent([...new Set(names.join(''))].filter(c => /\w/.test(c)).join('')); document.head.append(p); p.textContent = lettersFor(u, () => { p.textContent = letters[u] }) }
  const t = D.tokens, num = (k, d) => parseFloat(t[k]) || d;
  const pals = el('div', { className: 'pals' }, ...PALETTES.map(p => el('button', { title: p[0], 'aria-label': 'Colours: ' + p[0], on: { click: () => { const k = ['--bg', '--surface', '--ink', '--muted', '--accent', '--on-accent', '--line'], o = {}; k.forEach((x, i) => { o[x] = p[i + 1] }); setTok(o, 'Colours: ' + p[0]); panel() } } }, ...[1, 3, 5].map(i => { const x = el('i'); x.style.background = p[i]; return x }))));
  const pairs = el('div', { className: 'pairs' }, ...PAIRS.map(([a, b]) => { const x = el('button', { textContent: a, title: a + ' with ' + b, on: { click: () => { setTok({ '--font-head': "'" + a + "', sans-serif", '--font-body': "'" + b + "', sans-serif" }, 'Fonts: ' + a); panel() } } }); x.style.fontFamily = "'" + a + "'"; return x }));
  P.replaceChildren(el('div', { className: 'ih' }, el('b', { textContent: 'Whole design' })), el('p', { className: 'note', style: 'margin:0', textContent: 'Click a piece to change just that. Click it again to edit its words.' }),
    H3('Colours'), el('div', { className: 'toks' }, ...colours().slice(0, 12).map(([k, v]) => { const i = el('input', { type: 'color', value: hex(v) || '#000000', 'aria-label': nice(k) }); i.addEventListener('input', () => setTok({ [k]: i.value }, nice(k), true)); i.addEventListener('change', () => setTok({ [k]: i.value }, nice(k) + ' colour')); return el('label', {}, i, el('span', { textContent: nice(k) })) })),
    H3('Ready-made colours'), pals,
    H3('Feel'), slide('Text size', num('--text', 16), 12, 24, .5, v => v + '', (v, l) => setTok({ '--text': v + 'px' }, 'Text size', l)), slide('Spacing', num('--space', 8), 3, 16, .5, v => v + '', (v, l) => setTok({ '--space': v + 'px' }, 'Spacing', l)), slide('Corners', num('--radius', 0), 0, 40, 1, px, (v, l) => setTok({ '--radius': v + 'px' }, 'Corners', l)),
    H3('Fonts'), pairs, fontSel('Headings', famOf(t['--font-head']), v => { setTok({ '--font-head': "'" + v + "', sans-serif" }, 'Heading font') }), fontSel('Text', famOf(t['--font-body']), v => { setTok({ '--font-body': "'" + v + "', sans-serif" }, 'Text font') }));
}

/* ---------- moving, adding, removing ---------- */
function move(d) { const n = at(sel); if (!n || n.dataset.screen) return; const s = d < 0 ? n.previousElementSibling : n.nextElementSibling; if (!s) return; s[d < 0 ? 'before' : 'after'](n); commit('Moved ' + label(n).toLowerCase(), 'mv' + sel) }
function dupe() {
  const n = at(sel); if (!n) return; const c = n.cloneNode(true); c.removeAttribute('data-s'); $$('[data-s]', c).forEach(x => x.removeAttribute('data-s'));
  if (n.dataset.screen) { let i = 2, b = n.dataset.screen; while (screens().some(s => s.dataset.screen === b + ' ' + i)) i++; c.dataset.screen = screen = b + ' ' + i }
  n.after(c); number(); commit('Copied ' + label(n).toLowerCase()); select(c.dataset.s);
}
function del() { const n = at(sel); if (!n || n.dataset.screen && screens().length < 2) return; const l = label(n).toLowerCase(), p = n.parentElement; n.remove(); if (l === 'screen') screen = screens()[0].dataset.screen; sel = null; commit('Deleted ' + l); select(p !== M && !p.dataset.screen ? p.dataset.s : null); toast('Deleted.', 'Undo', undo) }
function insert(name) {
  const n = at(sel), c = curScreen(); if (!c) return; let made;
  if (n && !n.dataset.screen) made = put(sel, PIECES[name], /^(section|div|main|article|header|footer|aside|nav|form)$/i.test(n.tagName) && name !== 'Section' ? 'append' : 'after');
  else made = put(c.dataset.s, PIECES[name], 'append');
  if (made) { commit('Added ' + name.toLowerCase()); select(made.dataset.s) }
}

/* ---------- lists around the canvas ---------- */
function layers() {
  if (!D) return; const box = $('layers'), out = [], c = curScreen(), up = new Set(); for (let p = at(sel); p && p !== M; p = p.parentElement) up.add(p);
  const walk = (n, d) => { const b = el('button', { className: 'ly', 'aria-pressed': n.dataset.s === sel, on: { click: () => select(n.dataset.s) } }, label(n), el('em', { textContent: hint(n) })); b.style.paddingLeft = 8 + d * 12 + 'px'; out.push(b); if (n.tagName.toLowerCase() !== 'svg' && (d < 2 || up.has(n))) for (const k of n.children) walk(k, d + 1) };
  if (c) walk(c, 0); const y = box.parentElement.scrollTop; box.replaceChildren(...out); box.parentElement.scrollTop = y;
  const on = box.querySelector('[aria-pressed=true]'); if (on && sel && box.offsetParent) { const P = box.parentElement, r = on.offsetTop; if (r < P.scrollTop + 50 || r > P.scrollTop + P.clientHeight - 40) P.scrollTop = r - 120 }
}
function tabs() {
  if (!D) return; $('screens').replaceChildren(...screens().map(s => el('button', { textContent: s.dataset.screen, 'aria-pressed': s.dataset.screen === screen, on: { click: () => { screen = s.dataset.screen; if (sel) select(null); draw(); tabs(); layers() } } })),
    mode === 'edit' && !building ? el('button', { textContent: 'New screen', on: { click: () => { let i = screens().length + 1; while (screens().some(s => s.dataset.screen === 'Screen ' + i)) i++; screen = 'Screen ' + i; M.append(...inert(screenHtml(screen, '<section style="padding:80px 24px"><h1>' + screen + '</h1><p>Empty for now. Add pieces, or ask Maya to design it.</p></section>')).children); commit('Added a screen'); select(null) } } }) : '');
}
function chrome() {
  $('undo').disabled = hi < 1; $('redo').disabled = hi >= hist.length - 1; $('before').disabled = hi < 1; tabs(); layers(); chips();
  $('devices').replaceChildren(...sizes().map(([d, t]) => el('button', { textContent: t, 'aria-pressed': d === dev, on: { click: () => setDev(d) } }))); $('winName').textContent = D.name;
  $('history').replaceChildren(...hist.map((h, i) => el('button', { className: i > hi ? 'fut' : '', textContent: h.l, 'aria-pressed': i === hi, on: { click: () => restore(i) } })).reverse());
}
const targetChip = () => { const n = at(sel); $('target').textContent = n ? 'Maya changes: ' + label(n) + (hint(n) ? ' “' + hint(n) + '”' : '') : 'Maya changes the whole design'; $('target').className = n ? '' : 'all'; $('target').title = n ? 'Click to let go of it' : 'Click a piece to change only that' };
const QUICK = [['Calmer', 'Make it feel calmer.'], ['Bolder', 'Make it bolder and more striking.'], ['Simpler', 'Simplify it: fewer elements, clearer order.'], ['More playful', 'Make it more playful.'], ['More polished', 'Refine the details so it looks like shipped work from a great studio: spacing, alignment, hierarchy.'], ['Add a drawing', 'Add a fitting illustration as inline SVG.']];
function chips() { targetChip(); $('chips').replaceChildren(el('button', { textContent: 'Three versions', on: { click: () => change('Three takes on this.', sel, 'Three versions of ' + (sel ? label(at(sel)).toLowerCase() : 'this screen'), { takes: true }) } }), ...QUICK.map(([t, p]) => el('button', { textContent: t, on: { click: () => change(p, sel, t + (sel ? ' ' + label(at(sel)).toLowerCase() : '')) } }))) }
$('add').replaceChildren(el('p', { textContent: 'Goes in or after the selected piece, or at the end of the screen.' }), ...Object.keys(PIECES).map(k => el('button', { textContent: k, on: { click: () => insert(k) } })));

let toastT = 0;
function toast(t, act, fn) { const b = $('toast'); b.replaceChildren(el('span', { textContent: t })); if (act) b.append(el('button', { textContent: act, on: { click: () => { b.hidden = true; fn() } } })); b.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { b.hidden = true }, act ? 9000 : 4500) }

/* ---------- try, share ---------- */
function tryIt(on) {
  if (takes) keepTake(); mode = on ? 'try' : 'edit'; OS.easelRuns(on ? D.name : ''); document.body.classList.toggle('trying', on); $('try').textContent = on ? 'Back to editing' : 'Try it'; $('menu').hidden = true; tabs(); boot(); fit();
}
function page(head) {
  const p = payload(), first = screens()[0].dataset.screen, pics = s => s.replace(/img:([\w-]{4,})/g, (a, k) => imgs[k] || ''), esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>' + esc(D.name) + '</title>\n' + (head || '') + '<style>\n' + (letters[fontsUrl(p.tokens, p.css, p.html)] || '') + '\n' + (D.kind === 'phone' ? THIN : '') + BASE + '\n' + tokText() + '\n' + pics(p.css) + '\n[data-screen][hidden]{display:none!important}\n</style>\n</head>\n<body>\n' + pics(p.html.replace(/ data-s="\d+"/g, '')) +
    '\n<script>\n{const S=[...document.querySelectorAll("[data-screen]")],go=n=>{if(!S.some(s=>s.dataset.screen.toLowerCase()===n.toLowerCase()))return;S.forEach(s=>s.hidden=s.dataset.screen.toLowerCase()!==n.toLowerCase());scrollTo(0,0)};go(' + JSON.stringify(first).replace(/</g, '\\u003c') + ');document.addEventListener("click",e=>{const g=e.target.closest("[data-go]");if(g){e.preventDefault();go(g.dataset.go)}})}\n{' + p.js.replace(/<\/script/gi, '<\\/script') + '\n}\n<\/script>\n</body>\n</html>\n';
}
const fileName = () => D.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Design';
function savePage() {
  let n = 1, p; do p = 'Documents/' + fileName() + (n > 1 ? ' ' + n : '') + '.html'; while (OS.ask('exists', [p]) && ++n < 200);
  const b = new TextEncoder().encode(page()); let t = ''; for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
  const r = OS.ask('saveBytes', [p, btoa(t)]); return r && r.ok ? 'Saved as ' + r.path + '.' : 'It could not be saved. ' + (r && r.error || '');
}
// The design becomes a program of its own, with a button among the apps. The same one again when it was kept before.
function keepApp() { if (takes) keepTake(); flush(); return OS.easelKeep({ id: D.id, name: D.name, kind: D.kind, html: page(SHUT) }) }
$('keep').onclick = () => toast(keepApp());
$('more').onclick = () => {
  const m = $('menu'); if (!m.hidden) { m.hidden = true; return }
  const it = (t, f) => el('button', { textContent: t, on: { click: () => { m.hidden = true; f() } } });
  m.replaceChildren(it('Save as a web page in Documents', () => toast(savePage())), ...sizes().filter(() => innerWidth <= 700).map(([d, t]) => it('View at ' + t.toLowerCase() + ' size', () => setDev(d)))); m.hidden = false;
};
document.addEventListener('pointerdown', e => { if (!$('menu').contains(e.target) && e.target !== $('more')) $('menu').hidden = true });
function setDev(d) { dev = d; fit(); draw(); chrome() }

/* ---------- pictures ---------- */
const toData = b => new Promise((r, j) => { const f = new FileReader(); f.onload = () => r(f.result); f.onerror = j; f.readAsDataURL(b) });
async function shrink(file) {
  const u = URL.createObjectURL(file); try { const i = new Image(); i.src = u; await i.decode(); const k = Math.min(1, 1600 / Math.max(i.naturalWidth, i.naturalHeight)), c = el('canvas', { width: Math.round(i.naturalWidth * k), height: Math.round(i.naturalHeight * k) }); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); const type = file.type === 'image/png' && file.size < 4e5 ? 'image/png' : 'image/jpeg'; return await new Promise(r => c.toBlob(r, type, .86)) } finally { URL.revokeObjectURL(u) }
}
// A photo from the user's own files, made small enough and kept inside the design.
async function usePhoto(path, id = sel) {
  const my = D, k = info || {}; if (!D || !at(id)) return 'Click the place for the photo first.';
  try {
    const v = /\.(jpe?g|png|webp|gif|bmp|avif|svg)$/i.test(path) && OS.ask('bytes', [path]); if (!v) return 'Easel takes photos as JPEG, PNG, WebP or GIF.';
    const b = Uint8Array.from(atob(v), c => c.charCodeAt(0)), t = /png$/i.test(path) ? 'image/png' : /svg$/i.test(path) ? 'image/svg+xml' : 'image/jpeg', key = 'p' + uid(), data = await toData(await shrink(new Blob([b], { type: t })));
    if (D !== my || !at(id)) return 'The design was changed meanwhile.'; imgs[key] = data; imgsSent = false; const n = at(id);
    if (/^(svg|img)$/i.test(n.tagName)) { const i = M.ownerDocument.createElement('img'); if (n.getAttribute('class')) i.className = n.getAttribute('class'); if (n.getAttribute('style')) i.setAttribute('style', n.getAttribute('style')); i.setAttribute('src', 'img:' + key); i.alt = 'Your photo'; i.dataset.s = id; i.style.objectFit = 'cover'; if (k.h) { i.style.height = Math.round(k.h) + 'px'; i.style.width = '100%' } n.replaceWith(i) }
    else n.style.background = 'url(img:' + key + ') center/cover';
    commit('Added a photo'); return '';
  } catch (x) { return 'That photo could not be used.' }
}
// The pictures of the user, a folder at a time
function choosePhoto(path = 'Pictures') {
  const P = $('inspector'), r = OS.ask('list', [path]), back = el('div', { className: 'ih' }, el('b', { textContent: r.path || 'My files' }), el('button', { className: 'quiet', textContent: 'Cancel', on: { click: panel } }));
  P.replaceChildren(back, ...(r.path ? [el('button', { className: 'ly', textContent: '← Back', on: { click: () => choosePhoto(r.path.split('/').slice(0, -1).join('/')) } })] : []),
    ...r.files.filter(f => f.kind === 'folder' || f.kind === 'picture').slice(0, 200).map(f => el('button', { className: 'ly', textContent: (f.kind === 'folder' ? '▸ ' : '') + f.name, on: { click: async () => { if (f.kind === 'folder') return choosePhoto(f.path); const bad = await usePhoto(f.path); if (bad) toast(bad); panel() } } })));
}

/* ---------- wiring ---------- */
$('undo').onclick = undo; $('redo').onclick = redo; $('try').onclick = () => tryIt(mode !== 'try'); $('back').onclick = home;
$('name').onchange = () => { D.name = $('name').value.trim() || 'Untitled'; $('name').value = $('winName').textContent = D.name; save() };
$('buildStop').onclick = () => building && building.abort();
const peek = on => { if (!D || on && hi < 1) return; if (on) { const o = JSON.parse(hist[hi - 1].s), k = [M, D.css, D.tokens, ovr]; M = inert(o.html); D.css = o.css; D.tokens = o.tokens; ovr = o.ovr; draw({ mode: 'watch' }); [M, D.css, D.tokens, ovr] = k } else draw() };
$('before').addEventListener('pointerdown', () => peek(true)); for (const n of ['pointerup', 'pointerleave', 'pointercancel']) $('before').addEventListener(n, e => { if (n !== 'pointerleave' || e.buttons) peek(false) }); $('before').addEventListener('contextmenu', e => e.preventDefault());
$('before').addEventListener('keydown', e => { if (e.key === ' ' && !e.repeat) peek(true) }); $('before').addEventListener('keyup', e => { if (e.key === ' ') peek(false) });
const leftTab = l => { $$('#left .tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.l === l)); for (const x of ['layers', 'add', 'history']) $(x).hidden = x !== l; if (l === 'layers') layers() };
$$('#left .tabs button').forEach(b => { b.onclick = () => leftTab(b.dataset.l) });
$$('#dock button').forEach(b => { b.onclick = () => { const s = b.dataset.sheet, was = b.getAttribute('aria-pressed') === 'true', c = document.body.classList; c.remove('sheet-left', 'sheet-right'); $$('#dock button').forEach(x => x.setAttribute('aria-pressed', 'false')); if (was) return; b.setAttribute('aria-pressed', 'true'); c.add(s === 'style' ? 'sheet-right' : 'sheet-left'); if (s !== 'style') leftTab(s) } });
$('target').onclick = () => { if (sel) select(null) };
function key(m) {
  const k = m.key.toLowerCase(); if (building) return;
  if (mode === 'try') { if (k === 'escape') tryIt(false); return }
  if (m.mod) { if (k === 'z') m.shift ? redo() : undo(); else if (k === 'y') redo(); else if (k === 'd') dupe(); return }
  if (k === 'escape') { const n = at(sel); select(n && n.parentElement !== M ? n.parentElement.dataset.s : null) } else if (k === 'delete' || k === 'backspace') del(); else if (k === 'arrowup') move(-1); else if (k === 'arrowdown') move(1); else if (k === '/') OS.easelSay();
}
addEventListener('keydown', e => { if (!D || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== 'range') return; if (e.target.type === 'range' && !(e.metaKey || e.ctrlKey)) return; if ((e.metaKey || e.ctrlKey) ? /^[zyd]$/i.test(e.key) : /^(Escape|Delete|Backspace|ArrowUp|ArrowDown|\/)$/.test(e.key)) { e.preventDefault(); key({ key: e.key, mod: e.metaKey || e.ctrlKey, shift: e.shiftKey }) } });

/* ---------- home ---------- */
const starters = STARTERS.map(s => { D = { tokens: {}, css: '', js: '' }; fromBlocks(parse(s.text)); const d = { name: D.name, kind: s.kind, tokens: D.tokens, css: D.css, js: D.js, html: M.innerHTML }; D = null; M = inert(''); return d });
function thumb(d) {
  const w = d.kind === 'phone' ? 390 : d.kind === 'desktop' ? 1120 : 1280, b = el('span', { className: 'thumb' }), f = el('iframe', { sandbox: '', loading: 'lazy', tabIndex: -1, title: '' }), first = (inert(d.html || '').querySelector('[data-screen]') || { outerHTML: '' }).outerHTML;
  f.setAttribute('aria-hidden', 'true'); const css = d.css || '', url = fontsUrl(d.tokens || {}, css, d.html || ''), put = () => { f.srcdoc = '<!doctype html><meta charset="utf-8">' + SHUT + '<style>html{overflow:hidden}' + (letters[url] || '') + BASE + tokText(d.tokens || {}) + css.replace(/<\/style/gi, '') + '</style>' + first.replace(/<\/?script/gi, '').replace(/img:([\w-]{4,})/g, (a, k) => (d.imgs || {})[k] || '') };
  f.style.width = w + 'px'; lettersFor(url, put); put();
  const size = () => { const W = b.clientWidth; if (!W) return; const k = W / w; f.style.transform = 'scale(' + k + ')'; f.style.height = b.clientHeight / k + 'px' }; const thumbRO = new ResizeObserver(size); thumbRO.observe(b); b.append(f); return b;
}
const KN = { phone: 'Phone app', website: 'Website', webapp: 'Web app', desktop: 'Desktop app' };
const card = (d, act, rm) => el('div', { className: 'card' }, el('button', { on: { click: act } }, thumb(d), el('b', { textContent: d.name }), el('small', { textContent: KN[d.kind] || 'Design' })), rm ? el('button', { className: 'del', textContent: 'Delete', 'aria-label': 'Delete ' + d.name, on: { click: rm } }) : null);
let shownKey = '';
function cards() {
  const live = docs.filter(d => !d.gone), k = live.map(d => d.id + d.stamp).join(); $('mineBox').hidden = !live.length; if (k === shownKey) return; shownKey = k;
  $('mine').replaceChildren(...live.map(d => card(d, () => open(d), () => { d.gone = true; cards(); const t = setTimeout(() => { docs = docs.filter(x => x !== d); OS.ask('discard', ['easel-' + d.id + '.json']) }, 8000); toast('Deleted “' + d.name + '”.', 'Undo', () => { clearTimeout(t); d.gone = false; cards() }) })));
}
$('starters').replaceChildren(...starters.map(d => card(d, () => { open(Object.assign({}, d, { id: uid() })); save() })));


/* ---------- for Maya ---------- */
const byName = (list, words) => { const w = String(words || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean); let best = null, most = 0; for (const d of list) { const n = d.name.toLowerCase(), s = w.filter(x => n.includes(x)).length; if (s > most) { most = s; best = d } } return most >= (w.length + 1) / 2 ? best : null };
window.Easel = {
  state() {
    if (!D) return { open: false, designs: docs.filter(d => !d.gone).map(d => d.name), samples: starters.map(d => d.name) };
    const n = at(sel); return { open: true, name: D.name, kind: KN[D.kind], screen, screens: screens().map(s => s.dataset.screen), selected: n ? label(n) + (hint(n) ? ' “' + hint(n) + '”' : '') : '', drawing: !!building, changing: jobs.filter(j => !j.bad).length, versions: takes ? takes.list.length : 0, shown: takes ? takes.on + 1 : 0, trying: mode === 'try', undo: hi > 0 ? hist[hi].l : '', kept: OS.easelKept(D.id) };
  },
  build, home, savePage, keepApp, usePhoto,
  change(ask, o) { if (mode === 'try') tryIt(false); return change(ask, sel, ask, o) !== false },
  undo() { if (!takes && hi < 1) return 'There is nothing to undo.'; const l = takes ? 'the three versions' : hist[hi].l; undo(); return 'Undone: ' + l + '.' },
  redo() { if (hi >= hist.length - 1) return 'There is nothing to do again.'; redo(); return 'Done again: ' + hist[hi].l + '.' },
  show(i) { if (!takes) return 'There are no versions to choose from.'; if (i > takes.list.length) return 'There are ' + takes.list.length + ' so far.'; showTake(i - 1); return i ? 'Version ' + i + ' is shown.' : 'The one from before is shown.' },
  keep(i) { if (!takes) return 'There are no versions to choose from.'; if (i != null) showTake(Math.min(i, takes.list.length) - 1); keepTake(); return 'Kept.' },
  call(name) { D.name = name.slice(0, 60); $('name').value = $('winName').textContent = D.name; save(); flush(); OS.easelTouched(); return 'It is called ' + D.name + ' now.' },
  open(words) { const d = byName(docs.filter(d => !d.gone), words) || byName(starters, words); if (!d) return ''; if (building) building.abort(); flush(); open(d.id ? d : Object.assign({}, d, { id: uid() })); if (!d.id) save(); return D.name },
  screen(words) { const s = screens().find(x => x.dataset.screen.toLowerCase() === String(words).toLowerCase()) || screens().find(x => x.dataset.screen.toLowerCase().includes(String(words).toLowerCase())); if (!s) return ''; screen = s.dataset.screen; if (sel) select(null); draw(); tabs(); layers(); return screen },
  tryIt(on) { tryIt(on) },
  stop() { const n = jobs.length + (building ? 1 : 0); if (building) building.abort(); jobs.forEach(j => j.ctl.abort()); return n },
  letGo() { select(null) }, leave: flush, fit
};
docs = OS.ask('drawer', ['easel']) || []; cards(); OS.easelReady();
