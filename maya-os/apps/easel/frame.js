/* Runs inside the sandboxed design frame. It draws what the studio sends and reports taps back. */
function frameMain() {
  const post = m => parent.postMessage(m, '*'), $ = i => document.getElementById(i), B = document.body;
  const at = id => id && B.querySelector('[data-s="' + id + '"]');
  let mode = 'edit', sel = null, busy = [], imgs = {}, screen = '', phone = false, scale = 1, editing = null, ran = false;
  try { localStorage } catch (e) {
    const mk = () => { const m = {}; return { getItem: k => k in m ? m[k] : null, setItem: (k, v) => { m[k] = String(v) }, removeItem: k => { delete m[k] }, clear() { for (const k in m) delete m[k] } } };
    for (const n of ['localStorage', 'sessionStorage']) Object.defineProperty(window, n, { value: mk() });
  }
  const pics = s => s.replace(/img:([\w-]{4,})/g, (a, k) => imgs[k] || 'data:,');

  function sync(a, b) {
    if (a === editing) return;
    if (a.nodeType !== 1) { if (a.data !== b.data) a.data = b.data; return }
    for (const x of [...a.attributes]) if (!b.hasAttribute(x.name)) a.removeAttribute(x.name);
    for (const x of b.attributes) if (a.getAttribute(x.name) !== x.value) a.setAttribute(x.name, x.value);
    morph(a, b);
  }
  function morph(a, b) {
    const keys = {}, keep = new Set();
    for (const c of a.children) if (c.dataset && c.dataset.s) keys[c.dataset.s] = c;
    let x = a.firstChild;
    for (const y of [...b.childNodes]) {
      while (x && keep.has(x)) x = x.nextSibling;
      let m = null;
      if (y.nodeType === 1) { const k = keys[y.getAttribute('data-s')]; if (k && k.tagName === y.tagName && !keep.has(k)) m = k }
      else if (x && x.nodeType === y.nodeType) m = x;
      if (m) { keep.add(m); if (m !== x) a.insertBefore(m, x); else x = x.nextSibling; sync(m, y) }
      else { const n = document.importNode(y, true); keep.add(n); a.insertBefore(n, x) }
    }
    for (const c of [...a.childNodes]) if (!keep.has(c)) c.remove();
  }

  /* overlay */
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
  document.documentElement.append(host);
  const R = host.attachShadow({ mode: 'open' });
  R.innerHTML = `<style>.b{position:fixed;display:none;border:calc(2px*var(--k)) solid #f0047f;border-radius:2px;box-sizing:border-box}
  .h{position:absolute;right:calc(-9px*var(--k));bottom:calc(-9px*var(--k));width:calc(16px*var(--k));height:calc(16px*var(--k));background:#fff;border:calc(2px*var(--k)) solid #f0047f;border-radius:50%;box-sizing:border-box;pointer-events:auto;touch-action:none;cursor:nwse-resize}
  .h:after{content:"";position:absolute;inset:calc(-12px*var(--k))}
  .w{position:fixed;border:calc(2px*var(--k)) dashed #f0047f;border-radius:4px;box-sizing:border-box;animation:p .7s infinite alternate}@keyframes p{to{opacity:.25}}
  .v{border-style:solid;border-width:1px;opacity:.5}.l{position:fixed;display:none;background:#f0047f}
</style><div class="b v" id="hov"></div><div class="b" id="box"><div class="h"></div></div><div id="ws"></div><div class="l" id="ln"></div>`;
  const bar = document.createElement('div'); bar.style.cssText = 'position:fixed;left:0;right:0;top:0;height:50px;display:none;justify-content:space-between;align-items:center;padding:6px 32px 0;font:600 16px system-ui;color:#fff;mix-blend-mode:difference;box-sizing:border-box;pointer-events:none;z-index:2147483646';
  bar.innerHTML = '<span>9:41</span><i style="width:26px;height:12px;border-radius:4px;background:#fff"></i>'; document.documentElement.append(bar);
  const q = s => R.querySelector(s), box = q('#box'), hov = q('#hov'), line = q('#ln'), grip = q('.h');
  const put = (o, el) => { if (!el) { o.style.display = 'none'; return } const r = el.getBoundingClientRect(); o.style.cssText = `display:block;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px` };
  function place() {
    host.style.setProperty('--k', 1 / scale);
    put(box, mode === 'edit' && !editing ? at(sel) : null);
    const ws = q('#ws'); while (ws.children.length < busy.length) { const d = document.createElement('div'); d.className = 'w'; ws.append(d) }
    while (ws.children.length > busy.length) ws.lastChild.remove();
    busy.forEach((id, i) => put(ws.children[i], at(id)));
    bar.style.display = phone ? 'flex' : 'none';
  }
  addEventListener('scroll', place, true); addEventListener('resize', place); setInterval(place, 250);

  const PROPS = ['fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'textAlign', 'color', 'backgroundColor', 'backgroundImage', 'fontFamily', 'paddingTop', 'paddingLeft', 'marginTop', 'gap', 'borderTopLeftRadius', 'borderTopWidth', 'opacity', 'boxShadow', 'display', 'flexDirection', 'alignItems', 'justifyContent', 'gridTemplateColumns'];
  function info(id) {
    const e = at(id); if (!e) return null;
    const c = getComputedStyle(e), o = {}; for (const p of PROPS) o[p] = c[p];
    const r = e.getBoundingClientRect(); return { cs: o, w: r.width, h: r.height };
  }
  function pick(id, scroll) {
    sel = id; const e = at(id);
    if (e && scroll) { const r = e.getBoundingClientRect(); if (r.bottom < 40 || r.top > innerHeight - 40) e.scrollIntoView({ block: 'center' }) }
    place();
  }
  const tell = () => post({ t: 'sel', id: sel, info: info(sel) });
  /* words that sit under a backdrop drawing win the tap */
  const target = (n, e) => { const s = n.closest && n.closest('svg'); if (s) { n = s; const under = e && document.elementsFromPoint(e.clientX, e.clientY).find(x => x.dataset && x.dataset.s && !x.contains(s) && x.children.length < 4 && x.textContent.trim()); if (under) n = under } return n.closest ? n.closest('[data-s]') : null };
  const INL = /^(B|I|EM|STRONG|A|SPAN|BR|SMALL|CODE|MARK|SUP|SUB|U|S)$/;
  const wordy = e => e.textContent.trim() && [...e.querySelectorAll('*')].every(c => INL.test(c.tagName));

  function startEdit(e) {
    if (!e || !wordy(e)) return;
    editing = e; e.contentEditable = 'true'; e.focus(); place();
    const r = document.createRange(); r.selectNodeContents(e); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    e.onblur = endEdit;
  }
  function endEdit() {
    const e = editing; if (!e) return; editing = null; e.onblur = null; e.removeAttribute('contenteditable');
    post({ t: 'text', id: e.dataset.s, html: e.innerHTML }); place();
  }
  function go(n) {
    const m = [...B.children].find(s => (s.dataset.screen || '').toLowerCase() === n.toLowerCase()); if (!m) return;
    show(m.dataset.screen); scrollTo(0, 0); post({ t: 'screen', name: screen });
    if (m.animate && !matchMedia('(prefers-reduced-motion:reduce)').matches) m.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'ease-out' });
  }
  function show(n) { screen = n; $('scr').textContent = '[data-screen]:not([data-screen="' + CSS.escape(n) + '"]){display:none!important}' }

  let moved = false;
  document.addEventListener('click', e => {
    const n = e.target;
    if (mode === 'try') {
      const g = n.closest && n.closest('[data-go]'), a = n.closest && n.closest('a');
      if (a) { const h = a.getAttribute('href') || ''; e.preventDefault(); if (h.length > 1 && h[0] === '#') { const d = document.getElementById(h.slice(1)); if (d) d.scrollIntoView({ behavior: 'smooth' }) } }
      if (g) { e.preventDefault(); go(g.dataset.go) }
      return;
    }
    if (mode !== 'edit') { e.preventDefault(); return }
    if (editing && editing.contains(n)) return;
    e.preventDefault(); e.stopPropagation(); if (moved) { moved = false; return }
    if (editing) editing.blur();
    const t = target(n, e), id = t ? t.dataset.s : null;
    if (id && id === sel) startEdit(t); else { sel = id; place(); tell() }
  }, true);
  document.addEventListener('submit', e => e.preventDefault(), true);
  document.addEventListener('mousedown', e => { if (mode !== 'try' && !(editing && editing.contains(e.target))) e.preventDefault() }, true);
  document.addEventListener('pointerover', e => { if (e.pointerType === 'mouse' && mode === 'edit') { const t = target(e.target, e); put(hov, t && t.dataset.s !== sel ? t : null) } });
  document.addEventListener('mouseleave', () => put(hov, null));

  /* drag a selected piece among its neighbours (mouse) */
  let drag = null;
  document.addEventListener('pointerdown', e => {
    moved = false; if (mode !== 'edit' || editing || e.pointerType !== 'mouse' || !sel) return;
    const el = at(sel); if (el && !el.dataset.screen && el.contains(e.target)) drag = { el, x: e.clientX, y: e.clientY, on: false };
  }, true);
  document.addEventListener('pointermove', e => {
    if (!drag) return;
    if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 7 / scale) return;
    drag.on = moved = true; drag.el.style.opacity = .35; drag.to = null; let best = 1e9;
    const p = drag.el.parentElement, row = (() => { const c = getComputedStyle(p); return c.display.includes('grid') ? c.gridTemplateColumns.split(' ').length > 1 : c.display.includes('flex') && c.flexDirection.startsWith('row') })();
    for (const s of p.children) {
      if (s === drag.el || !s.dataset.s) continue;
      const r = s.getBoundingClientRect(), d = Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2); if (d >= best) continue; best = d;
      const after = row ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2; drag.to = { id: s.dataset.s, after };
      const k = 3 / scale; line.style.cssText = 'display:block;' + (row ? `left:${after ? r.right : r.left - k}px;top:${r.top}px;width:${k}px;height:${r.height}px` : `left:${r.left}px;top:${after ? r.bottom : r.top - k}px;width:${r.width}px;height:${k}px`);
    }
  }, true);
  addEventListener('pointerup', () => { if (!drag) return; const d = drag; drag = null; line.style.display = 'none'; if (d.on) { d.el.style.opacity = ''; if (!d.el.getAttribute('style')) d.el.removeAttribute('style'); if (d.to) post({ t: 'move', id: d.el.dataset.s, ref: d.to.id, after: d.to.after }); setTimeout(() => { moved = false }, 50) } }, true);

  /* corner grip */
  let gr = null;
  grip.addEventListener('pointerdown', e => { const el = at(sel); if (!el) return; const r = el.getBoundingClientRect(); gr = { el, x: e.clientX, y: e.clientY, w: r.width, h: r.height }; grip.setPointerCapture(e.pointerId); e.preventDefault(); e.stopPropagation() });
  grip.addEventListener('pointermove', e => {
    if (!gr) return; const dx = e.clientX - gr.x, dy = e.clientY - gr.y;
    if (Math.abs(dx) > 5) { gr.W = Math.max(16, Math.round(gr.w + dx)) + 'px'; gr.el.style.width = gr.W; gr.el.style.maxWidth = '100%'; gr.el.style.flexShrink = 0 }
    if (Math.abs(dy) > 5) { gr.H = Math.max(8, Math.round(gr.h + dy)) + 'px'; const k = /^(svg|IMG)$/.test(gr.el.tagName) ? 'height' : 'minHeight'; gr.el.style[k] = gr.H }
    place();
  });
  grip.addEventListener('pointerup', () => { if (gr && (gr.W || gr.H)) post({ t: 'size', id: sel, w: gr.W, h: gr.H }); gr = null });

  addEventListener('keydown', e => {
    if (editing) { if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); editing.blur() } return }
    const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName); if (mode === 'try' && (typing || e.key !== 'Escape')) return;
    if (e.metaKey || e.ctrlKey || /^(Escape|Delete|Backspace|ArrowUp|ArrowDown|\/)$/.test(e.key)) { if (!typing) e.preventDefault(); post({ t: 'key', key: e.key, mod: e.metaKey || e.ctrlKey, shift: e.shiftKey }) }
  });
  addEventListener('error', e => { if (mode === 'try') post({ t: 'err', msg: String(e.message) }) });

  addEventListener('message', e => {
    if (e.source !== parent) return; const m = e.data;
    if (m.t === 'set') {
      if (m.imgs) imgs = m.imgs;
      mode = m.mode; phone = m.phone; scale = m.scale || scale;
      if (m.fonts && $('fonts').textContent !== m.fonts) $('fonts').textContent = m.fonts;
      const css = pics(m.css); if ($('css').textContent !== css) $('css').textContent = css;
      if ($('tok').textContent !== m.tok) $('tok').textContent = m.tok;
      if ($('ovr').textContent !== m.ovr) $('ovr').textContent = m.ovr;
      const T = document.implementation.createHTMLDocument('').body; T.innerHTML = pics(m.html); morph(B, T);
      if (screen !== m.screen) { show(m.screen); scrollTo(0, 0) }
      if (m.follow) scrollTo(0, 1e7); if (m.top) scrollTo(0, 0);
      if (mode === 'try' && !ran) { ran = true; put(hov, null); const s = document.createElement('script'); s.textContent = '{' + m.js + '\n}'; document.head.append(s) }
      if (sel && !at(sel)) sel = null;
    }
    else if (m.t === 'tok') $('tok').textContent = m.tok;
    else if (m.t === 'ovr') $('ovr').textContent = m.ovr;
    else if (m.t === 'style') { const el = at(m.id); if (el) el.style.setProperty(m.p, m.v) }
    else if (m.t === 'pick') { if (editing) editing.blur(); pick(m.id, true); if (!m.quiet) tell() }
    else if (m.t === 'info') tell();
    else if (m.t === 'busy') busy = m.ids;
    else if (m.t === 'edit') startEdit(at(m.id));
    else if (m.t === 'scale') scale = m.scale;
    place();
  });
  post({ t: 'ready' });
}
const BASE = `*,*::before,*::after{box-sizing:border-box}html{font-size:var(--text,16px);-webkit-text-size-adjust:100%}body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--font-body);line-height:1.5;-webkit-font-smoothing:antialiased}h1,h2,h3,h4{font-family:var(--font-head);line-height:1.1;margin:0}p,ul,ol,figure{margin:0}ul,ol{padding:0;list-style:none}img,svg{max-width:100%;display:block}button,input,select,textarea{font:inherit;color:inherit}button{cursor:pointer;border:0;background:none}a{color:inherit}[data-screen]{min-height:100vh;display:flow-root;position:relative}`;
const THIN = '::-webkit-scrollbar{width:0;height:0}';   // a phone shows none
// A design can't reach anything: no internet, no files, no other page. Every page made of one begins with this.
const SHUT = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src data: blob:; form-action \'none\'; base-uri \'none\'">';
