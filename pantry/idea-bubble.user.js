// ==UserScript==
// @name         Idea bubble
// @description  Select text on any page and tap the bubble to save it to Idea pantry.
// @version      1.0.0
// @match        *://*/*
// @inject-into  content
// @run-at       document-end
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.listValues
// @grant        GM.setClipboard
// @grant        GM.openInTab
// @updateURL    https://lambosoar-blip.github.io/Quill/pantry/idea-bubble.user.js
// @downloadURL  https://lambosoar-blip.github.io/Quill/pantry/idea-bubble.user.js
// ==/UserScript==
/* Clippings wait in this script's own storage until the pantry page is open in Safari.
   Only the pantry knows the key behind KEY_HASH, so no other page can ask for them. */
(function () {
  'use strict';
  var KEY_HASH = '750e2579596c6b9a1a94d1735552df49e4d2dd3d149e4c1c9cf92e9905281df6';
  var PANTRY = 'https://claude.ai/artifact/3CqAmerhxQs4XhtA6RzWA3';
  var PREFIX = 'clip-';
  var inPantry = false;

  function sha(text) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (b) {
      return Array.from(new Uint8Array(b), function (x) { return x.toString(16).padStart(2, '0'); }).join('');
    });
  }
  function waiting() {
    return GM.listValues().then(function (keys) { return keys.filter(function (k) { return k.indexOf(PREFIX) === 0; }); });
  }

  // Handing over: the pantry asks, gets the waiting clippings, then confirms each one it has saved.
  addEventListener('message', async function (e) {
    var m = e.data;
    if (e.source !== window || !m || typeof m.ideaPantry !== 'string' || !(m.ask || Array.isArray(m.saved))) return;
    try {
      if (await sha(m.ideaPantry) !== KEY_HASH) return;
      inPantry = true;
      hide();
      if (m.ask) {
        var clips = (await Promise.all((await waiting()).map(function (k) { return GM.getValue(k); }))).filter(Boolean);
        window.postMessage({ ideaPantry: m.ideaPantry, clips: clips }, '*');
      } else {
        for (var id of m.saved) if (typeof id === 'string') await GM.deleteValue(PREFIX + id);
      }
    } catch (err) { console.warn('Idea bubble:', err); }
  });

  if (window !== window.top) return;

  // Styles are set directly on the elements, because many sites block style sheets added by others.
  var host, bar, picked = null, held = false, open = false, timer, spot;
  function make(tag, css, text) { var e = document.createElement(tag); e.style.cssText = css; if (text) e.textContent = text; return e; }
  var FONT = 'font:600 16px/1.2 -apple-system,system-ui,sans-serif;';
  function button(text, main, act) {
    var b = make('button', FONT + 'all:unset;' + FONT + 'box-sizing:border-box;cursor:pointer;min-height:44px;padding:0 15px;display:flex;align-items:center;border-radius:22px;white-space:nowrap;-webkit-tap-highlight-color:transparent;' +
      (main ? 'background:#f5b921;color:#2b0a18' : 'color:#fff3ee'), text);
    b.type = 'button';
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); act(b); });
    return b;
  }
  function note(text) { return make('span', FONT + 'color:#fff3ee;padding:0 6px 0 14px;white-space:nowrap'  , text); }
  function show(parts) {
    if (!host) {
      host = make('div', 'all:initial;position:fixed;z-index:2147483647;left:0;top:0');
      var root = host.attachShadow({ mode: 'closed' });
      bar = make('div', 'box-sizing:border-box;display:flex;align-items:center;gap:2px;padding:5px;border-radius:27px;background:#6b1238;box-shadow:0 4px 18px rgba(43,10,24,.4);max-width:calc(100vw - 16px);-webkit-user-select:none;user-select:none');
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', 'Idea pantry');
      root.append(bar);
      // keep the selection, and the bubble, alive while a finger is on it
      bar.addEventListener('pointerdown', function (e) { held = true; if (e.target.tagName !== 'INPUT') e.preventDefault(); });
      addEventListener('pointerup', function () { setTimeout(function () { held = false; }, 500); }, true);
      addEventListener('pointercancel', function () { held = false; }, true);
    }
    bar.replaceChildren.apply(bar, parts);
    if (!host.isConnected) document.documentElement.append(host);
    open = true;
  }
  function hide() { clearTimeout(timer); if (host) host.remove(); open = false; picked = null; }
  function later(ms) { clearTimeout(timer); timer = setTimeout(hide, ms); }

  function place(r) {
    spot = r;
    // Below the selection, clear of the iPhone's own handles and menu; above it when there is no room.
    var v = window.visualViewport, w = v ? v.width : innerWidth, h = v ? v.height : innerHeight, b = bar.getBoundingClientRect();
    var top = r.bottom + 26;
    if (top + b.height > h - 12) top = r.top - b.height - 70;
    if (top < 8) top = h - b.height - 24;
    var left = Math.max(8, Math.min(r.right - b.width / 2, w - b.width - 8));
    host.style.transform = 'translate(' + ((v ? v.offsetLeft : 0) + left) + 'px,' + ((v ? v.offsetTop : 0) + top) + 'px)';
  }

  function text(c) { return c.quote + '\n\nFrom: ' + c.title + '\n' + c.url; }
  async function copy(t) {
    try { if (await GM.setClipboard(t, 'text/plain') !== false) return true; } catch (e) { /* try the page's own way */ }
    try { await navigator.clipboard.writeText(t); return true; } catch (e) { return false; }
  }
  async function save() {
    var c = picked;
    if (!c) return;
    if (!c.stored) {
      c.stored = true;
      try { await GM.setValue(PREFIX + c.id, { id: c.id, quote: c.quote, title: c.title, url: c.url, why: '', at: c.at }); }
      catch (e) { c.stored = false; show([note(await copy(text(c)) ? 'Not saved, but copied' : 'That didn\'t save')]); return later(4000); }
    }
    var s = getSelection(); if (s) s.removeAllRanges();
    if (picked !== c) return;
    show([note('Saved'), button('Say why', true, function () { why(c); }), button('Open', false, openPantry)]);
    if (spot) place(spot);
    later(5000);
  }
  function why(c) {
    clearTimeout(timer);
    var i = make('input', 'all:unset;box-sizing:border-box;font:400 16px/1.2 -apple-system,system-ui,sans-serif;background:#fff;color:#2b0a18;border-radius:22px;height:44px;padding:0 15px;min-width:0;width:min(250px,60vw)');
    i.placeholder = 'Why it caught you'; i.maxLength = 2000; i.setAttribute('aria-label', 'Why it caught you');
    var done = async function () {
      var w = i.value.trim();
      try { if (w) await GM.setValue(PREFIX + c.id, { id: c.id, quote: c.quote, title: c.title, url: c.url, why: w, at: c.at }); show([note('Saved')]); later(1500); }
      catch (e) { show([note('The note didn\'t save')]); later(4000); }
    };
    // typing here must not set off the site's own keyboard shortcuts
    ['keydown', 'keyup', 'keypress'].forEach(function (t) { i.addEventListener(t, function (e) { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter' && !e.isComposing) done(); }); });
    show([i, button('Done', true, done)]);
    var v = window.visualViewport;
    host.style.transform = 'translate(8px,' + ((v ? v.offsetTop : 0) + 12) + 'px)';
    i.focus({ preventScroll: true });
  }
  async function openPantry() {
    hide();
    try { await GM.openInTab(PANTRY, false); } catch (e) { location.href = PANTRY; }
  }

  function look() {
    if (inPantry || held || (picked && picked.stored)) {
      var fresh = getSelection();
      if (inPantry || held || !fresh || !fresh.toString().trim()) return;
    }
    var s = getSelection(), t = s && s.rangeCount ? s.toString().trim() : '';
    if (t.length < 3 || t.length > 20000) { if (open) hide(); return; }
    clearTimeout(timer);
    var r = s.getRangeAt(0).getBoundingClientRect();
    if (!r.width && !r.height) return;
    var url = location.href.split('#:~:')[0].replace(/:~:text=.*$/, '');
    picked = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 10), quote: t, title: document.title.trim().slice(0, 400), url: url, at: Date.now() };
    show([button('Save idea', true, save), button('Copy', false, async function () {
      var ok = await copy(text(picked)); show([note(ok ? 'Copied with its address' : 'Copying was refused')]); later(2000);
    })]);
    place(r);
  }
  var wait;
  document.addEventListener('selectionchange', function () { clearTimeout(wait); wait = setTimeout(look, 350); });
  addEventListener('scroll', function () {
    if (!open || !picked || picked.stored) return;
    var s = getSelection(); if (s && s.rangeCount && s.toString().trim()) place(s.getRangeAt(0).getBoundingClientRect());
  }, { passive: true });
})();
