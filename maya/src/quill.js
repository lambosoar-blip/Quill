// Quill inside Maya. It is Quill's own page (the root of this site), unchanged, in a frame: her own buttons are added to it here, so
// Quill itself knows nothing of Maya, and whoever uses it without her notices nothing. Its texts are in Quill's database ("quill"). On
// the iPhone each Home Screen icon keeps its own, so what was written in Quill's icon has to be brought in once; in the same browser
// they are the same texts. She never changes a text. When the user switched that on, the texts are kept the same in Maya OS too (step.js, `step` below).
import { count } from './attach.js';
import { bareWords } from './together.js';
import { openStore } from './things.js';

const ADDRESS = new URL('../../', import.meta.url).href;
export const MOST_TEXT = 120000; // characters: about 20,000 words

// Opened for each question and closed again, because Quill's own page has it open too.
async function texts(mode, act) {
  const { open, use } = openStore('quill', database => database.createObjectStore('docs', { keyPath: 'id' })); // as in Quill's app.js
  try { return await use('docs', mode, act); } finally { open().then(database => database.close(), () => {}); }
}
export const allTexts = async () => (await texts('readonly', s => s.getAll())).sort((a, b) => b.updated - a.updated);
export const eraseTexts = () => texts('readwrite', s => s.clear());
const words = text => (text.match(/\S+/g) || []).length;
function plain(html) { // the words of a stored text, a line for each paragraph
  const page = new DOMParser().parseFromString(html || '', 'text/html');
  page.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
  page.querySelectorAll('p,div,h1,h2,h3,li,blockquote').forEach(block => block.append('\n'));
  return page.body.textContent.replace(/\n{3,}/g, '\n\n').trim();
}
// From a backup: what is missing is added, and a text that is different here stays beside it. Nothing is taken away.
export async function takeTexts(list) {
  const here = await allTexts(); let added = 0;
  for (const d of list) {
    if (typeof d?.id !== 'string' || typeof d.html !== 'string' || here.some(h => h.html === d.html)) continue;
    const doc = { id: here.some(h => h.id === d.id) ? `${d.id}-${Date.now().toString(36)}` : d.id, title: String(d.title || 'Untitled'), html: clean(d.html), snippet: String(d.snippet || ''), created: Number(d.created) || Date.now(), updated: Number(d.updated) || Date.now() };
    await texts('readwrite', s => s.put(doc)); here.push(doc); added++;
  }
  return added;
}
// Quill puts a stored text on its page as it is, so a backup from elsewhere may bring nothing that runs.
const KEPT = /^(P|DIV|H1|H2|H3|BLOCKQUOTE|LI|UL|OL|B|I|U|BR|STRONG|EM|SPAN)$/;
// A text from Maya OS may have more looks than Quill here can give: they stay, and go back with it.
const RICH = /^(P|DIV|H[1-6]|BLOCKQUOTE|LI|UL|OL|B|I|U|S|BR|STRONG|EM|SPAN|SUB|SUP|A|IMG|FONT|STRIKE|DEL)$/, LOOKS = ['font-family', 'font-size', 'font-weight', 'font-style', 'color', 'background-color', 'text-align', 'text-decoration', 'text-decoration-line', 'vertical-align', 'break-before'];
function cleanRich(html) {
  const page = new DOMParser().parseFromString(html, 'text/html');
  for (const e of [...page.body.querySelectorAll('*')]) {
    if (!RICH.test(e.tagName)) { if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE|SVG|LINK|META|FORM|INPUT|BUTTON|VIDEO|AUDIO)$/i.test(e.tagName)) e.remove(); else e.replaceWith(...e.childNodes); continue; }
    const style = LOOKS.map(k => [k, e.style.getPropertyValue(k)]).filter(([, v]) => v && !/url|expression/i.test(v)), src = e.getAttribute('src') || '', href = e.getAttribute('href') || '', size = ['width', 'height', 'color', 'size', 'face', 'align'].map(k => [k, e.getAttribute(k)]).filter(([, v]) => v && /^[\w #.,%-]{1,80}$/.test(v));
    for (const a of [...e.attributes]) e.removeAttribute(a.name);
    if (e.tagName === 'IMG') { if (!/^data:image\/(png|jpe?g|gif|bmp|webp);base64,[\w+/=\s]+$/i.test(src)) { e.remove(); continue; } e.setAttribute('src', src); }
    if (e.tagName === 'A' && /^(https?:|mailto:)/i.test(href)) e.setAttribute('href', href);
    for (const [k, v] of size) e.setAttribute(k, v);
    for (const [k, v] of style) e.style.setProperty(k, v);
  }
  return page.body.innerHTML;
}
function clean(html) {
  const page = new DOMParser().parseFromString(html, 'text/html');
  for (const e of [...page.body.querySelectorAll('*')]) {
    if (!KEPT.test(e.tagName)) { e.remove(); continue; }
    const align = /^(left|center|right|justify)$/.test(e.style.textAlign) ? e.style.textAlign : '';
    for (const a of [...e.attributes]) e.removeAttribute(a.name);
    if (align) e.style.textAlign = align;
  }
  return page.body.innerHTML;
}

const LOOK = `.maya-sync{display:flex;align-items:center;gap:8px;margin:0 14px 8px;padding:7px 12px;border-radius:10px;background:#e9e3d4;color:#5b574c;font-size:14px;text-align:left}.maya-sync::before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:#b5ae9d}.maya-sync.going{background:#dfeaea;color:#23474d}.maya-sync.going::before{background:#3f7f74}.maya-sync::after{content:"›";margin-left:auto}.maya-back{margin-left:-8px}#library .brand{font-size:26px}#library .bar{gap:6px;padding-left:14px;padding-right:14px}#library .bar-actions{gap:3px}
#library .text-btn,#library .pill{font-size:16px}#library .pill{padding:8px 15px}
.maya-ask{flex:none;display:inline-flex;align-items:center;gap:7px;padding:5px 12px 5px 5px;border-radius:999px;background:#dfeaea;color:#23474d;font-size:15px;font-weight:600;white-space:nowrap}
.maya-ask i{display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:linear-gradient(145deg,#a5cbc8,#3f6469);color:#14191b;font:italic 17px Georgia,serif}.maya-ask:active{opacity:.6}
#editorView .bar{gap:8px}#editorView .save-state{min-width:0}#editor img{max-width:100%;height:auto}@media(max-width:429px){#editorView .bar>.back{font-size:0;padding-right:10px}}@media(max-width:359px){.maya-ask{padding-right:5px}.maya-ask span{display:none}#library .brand{display:none}}`;

// page: the element it lives in. ask(item): the user wants to show her a text. away(): the page was closed. kept(text, why): a version that
// another device replaces or removes, to be kept aside. wrote(): a text may have changed.
export function createQuill({ page, tell, ask, away, kept = async () => {}, wrote = () => {}, computer = () => {} }) {
  const $ = name => page.querySelector(name), hint = $('.quill-hint'), picker = $('.quill-files');
  let frame = null, ready = null, open = false;

  function fit() { // above the keyboard, which covers a frame without its knowing
    const view = window.visualViewport;
    if (!open || !view) return;
    page.style.height = `${view.height}px`; page.style.transform = view.offsetTop ? `translateY(${view.offsetTop}px)` : '';
  }
  window.visualViewport?.addEventListener('resize', fit); window.visualViewport?.addEventListener('scroll', fit);

  const inner = () => { try { return frame?.contentDocument?.getElementById('editor') ? frame.contentWindow : null; } catch { return null; } };
  function load() {
    if (ready) return ready;
    say('Opening Quill…');
    frame = document.createElement('iframe');
    frame.title = 'Quill'; frame.className = 'quill-frame';
    ready = new Promise((done, fail) => {
      frame.addEventListener('load', () => { // also when Quill loads itself again after an update
        const w = inner();
        if (!w) { frame.remove(); frame = null; ready = null; fail(new Error('Quill did not load')); return; }
        dress(w); hint.classList.add('hidden'); done(w);
        // Quill's own worker, which keeps it and its proofreader for when there is no connection. Quill asks for it too; this makes sure.
        navigator.serviceWorker?.register(`${ADDRESS}sw.js`, { scope: ADDRESS }).catch(error => console.warn('Quill offline:', error));
      });
      frame.src = ADDRESS;
    });
    page.append(frame);
    return ready;
  }
  function say(words, ...more) { hint.replaceChildren(Object.assign(document.createElement('p'), { textContent: words }), ...more); hint.classList.remove('hidden'); }
  function button(text, name, act) { const b = document.createElement('button'); b.type = 'button'; b.className = name; b.textContent = text; b.addEventListener('click', act); return b; }

  function dress(w) {
    const d = w.document, add = (html, name, act) => { const b = d.createElement('button'); b.type = 'button'; b.className = name; b.innerHTML = html; b.addEventListener('mousedown', e => e.preventDefault()); b.addEventListener('click', act); return b; };
    // The frame begins under the clock (look.css), so Quill must not leave that room a second time.
    const style = d.createElement('style'); style.textContent = `:root{--top:0px;--bottom:${getComputedStyle(page).paddingBottom}}${LOOK}`; d.head.append(style);
    const back = add('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>Maya', 'text-btn back maya-back', hide); back.setAttribute('aria-label', 'Back to Maya');
    d.querySelector('#library .bar').prepend(back);
    const line = add('<span></span>', 'maya-sync', computer); d.querySelector('#library .bar').after(line); drawSays(d);
    const show = add('<i aria-hidden="true">m</i><span>Ask Maya</span>', 'maya-ask', askNow); show.setAttribute('aria-label', 'Ask Maya about this text');
    d.getElementById('proofBtn').before(show);
    const promise = d.querySelector('.pp-sub');
    if (promise) promise.textContent = 'Checks each sentence as soon as you finish it. It works offline and sends nothing. Maya sees a text only when you ask her about it.';
    d.getElementById('importBtn').textContent = 'Open';
    d.addEventListener('click', event => { if (event.target.closest?.('.doc-del,#deleteBtn')) deleted = Date.now(); }, true);
    d.addEventListener('quill:open', event => { touched.add(event.detail.id); showHeld(); });
    d.addEventListener('quill:close', () => { showHeld(); setTimeout(wrote, 400); });
    // Several files at once: Quill's own button takes one.
    d.addEventListener('click', event => { if (event.target.closest?.('#importBtn')) { event.preventDefault(); event.stopImmediatePropagation(); picker.click(); } }, true);
  }

  function current() {
    const w = inner(), doc = w?.quillCurrentDoc;
    return doc && w.document.body.classList.contains('show-editor') ? { w, doc, text: w.document.getElementById('editor').innerText.replace(/\n{3,}/g, '\n\n').trim() } : null;
  }
  const title = text => { const line = text.split('\n').map(l => l.trim()).find(Boolean) || 'Untitled'; return line.length > 60 ? `${line.slice(0, 58)}…` : line; };
  function askNow() {
    const now = current();
    if (!now?.text) { tell('There is nothing written here yet.'); return; }
    const chosen = now.w.getSelection(), inside = chosen && !chosen.isCollapsed && now.w.document.getElementById('editor').contains(chosen.anchorNode) ? chosen.toString().trim() : '';
    now.w.document.activeElement?.blur?.();
    ask({ kind: 'text', doc: now.doc.id, title: title(now.text), words: words(inside || now.text), ...(inside && { part: inside.slice(0, MOST_TEXT) }), long: (inside || now.text).length > MOST_TEXT });
    hide();
  }

  const later = ms => new Promise(done => setTimeout(done, ms));
  async function bring(files) {
    const w = await load(), d = w.document, input = d.getElementById('fileInput'), failed = []; let good = 0;
    for (const file of files) {
      if (files.length > 1) tell(`Bringing in ${good + failed.length + 1} of ${files.length}…`);
      const before = w.quillCurrentDoc, toast = d.getElementById('toast');
      toast.textContent = '';
      // A file of Quill's own window: its Word reader does not know the bytes of ours.
      const hand = new w.DataTransfer(); hand.items.add(new w.File([file], file.name, { type: file.type })); input.files = hand.files; input.dispatchEvent(new w.Event('change'));
      let fine = false;
      for (const stop = Date.now() + 60000; Date.now() < stop; await later(60)) {
        if (/couldn’t be opened|can open Word/.test(toast.textContent)) break;
        const doc = w.quillCurrentDoc;
        if (doc && doc !== before && await texts('readonly', s => s.get(doc.id))) { fine = true; break; }
      }
      if (fine) good++; else failed.push(file.name);
    }
    if (files.length > 1 && good) d.getElementById('backBtn').click();
    d.getElementById('toast').classList.remove('show'); // what Quill itself said is part of this
    tell(failed.length ? `${failed.length === 1 ? `“${failed[0]}”` : count(failed.length, 'file')} couldn’t be opened.${good ? ` ${count(good, 'text')} came in.` : ''}` : `${count(good, 'text')} came in.`);
  }
  picker.addEventListener('change', async () => {
    const files = [...picker.files]; picker.value = '';
    if (!files.length) return;
    meet(false);
    await bring(files).catch(error => { console.warn('Quill:', error); tell('That didn’t work. Try again.'); });
  });

  // The first time, when there is nothing here yet: where the texts are, and how to bring them.
  const MET = 'maya.quill-met';
  function meet(show) { $('.quill-first').classList.toggle('hidden', !show); if (!show) localStorage.setItem(MET, '1'); }
  $('.quill-choose').addEventListener('click', () => picker.click());
  $('.quill-start').addEventListener('click', () => meet(false));
  $('.quill-away').addEventListener('click', () => hide());

  function hide() {
    open = false; page.classList.remove('open');
    inner()?.document.activeElement?.blur?.();
    setTimeout(wrote, 900);
    away();
  }
  async function show(id) {
    open = true; page.classList.add('open'); fit();
    try {
      const w = await load();
      if (!localStorage.getItem(MET)) { const any = (await allTexts()).length; if (any) meet(false); else meet(true); }
      if (id) await go(w, id);
    } catch (error) {
      console.warn('Quill:', error);
      say(navigator.onLine === false ? 'Quill needs the internet the first time. After that it opens without it.' : 'Quill could not be opened. The first time it needs the internet.', button('Try again', 'secondary', () => show(id)), button('Back to Maya', 'quiet', hide));
    }
  }
  async function go(w, id) { // opens a text from the list, as a finger would
    if (current()?.doc.id === id) return;
    const d = w.document;
    if (d.body.classList.contains('show-editor')) { d.getElementById('backBtn').click(); await later(250); }
    for (let i = 0; i < 20; i++, await later(100)) {
      const at = (await allTexts()).findIndex(t => t.id === id), cards = d.querySelectorAll('.doc-card');
      if (at < 0) { tell('That text isn’t here any more.'); return; }
      if (cards[at]) { cards[at].click(); return; }
    }
  }

  // ---- in step with Maya OS
  const marks = new Map(), touched = new Set(), sent = new Map(), allowed = new Set(), waits = new Map(); let all = true, deleted = 0;
  const openId = () => { const w = inner(); return w?.document.body.classList.contains('show-editor') ? w.quillCurrentDoc?.id || '' : ''; };
  const readOne = id => texts('readonly', s => s.get(id)), plainOf = d => plain(d.html);
  let says = ['', false]; function drawSays(d) { const b = d?.querySelector('.maya-sync'); if (b) { b.firstChild.textContent = says[0]; b.classList.toggle('going', says[1]); b.classList.toggle('hidden', !says[0]); } }
  const shelfAgain = () => { const w = inner(), d = w?.document; if (d?.body.classList.contains('show-library') && !d.body.classList.contains('editing') && !d.querySelector('.doc-item.open')) d.getElementById('backBtn').click(); }; // draws its list afresh
  async function leave() { const w = inner(); if (!w || !openId()) return; w.document.getElementById('backBtn').click(); for (let i = 0; i < 40 && openId(); i++) await later(50); }
  const strip = $('.quill-held');
  function showHeld() {
    const id = openId(), h = id && waits.get(id); strip.classList.toggle('hidden', !h); if (!h) return;
    strip.replaceChildren(h.gone ? 'This text was removed on your computer. ' : 'This text was changed on your computer. ', button(h.gone ? 'Close it here too' : 'Show the new one', 'text-button', async () => { allowed.add(id); strip.classList.add('hidden'); await wrote(true); if (!h.gone) { const w = inner(); if (w) await go(w, id); } }));
  }
  const step = {
    id: l => String(l).replace(/[^\w-]/g, '-'), held: l => openId() === l && open && !allowed.has(l),
    async list(known) {
      const keys = new Set(await texts('readonly', s => s.getAllKeys())), here = openId(); if (here) touched.add(here);
      for (const d of all ? await allTexts() : await Promise.all([...keys].filter(k => touched.has(k) || !marks.has(k)).map(readOne))) if (d) marks.set(d.id, { m: String(d.updated), empty: !plainOf(d) && !/<img/i.test(d.html) });
      all = false; for (const id of [...marks.keys()]) if (!keys.has(id)) marks.delete(id);
      touched.clear(); if (here) touched.add(here);
      // While it is being written, a text goes out every two minutes; the rest when it is closed.
      const items = [...marks].map(([l, x]) => { const busy = l === here && open && !document.hidden && Date.now() - (sent.get(l) || 0) < 120000; if (!busy && l === here) sent.set(l, Date.now()); return { l, ...x, busy }; });
      const missing = known.filter(l => !keys.has(l)), meant = keys.size > 0 || Date.now() - deleted < 600000; // all at once and nobody pressed Delete: lost, not removed
      return { items, gone: meant ? missing : [], lost: meant ? [] : missing };
    },
    async read(l) { const d = await readOne(l); return d && { body: d.html, words: bareWords(d.html), title: title(plainOf(d)), at: d.updated, made: d.created }; },
    async write(l, x, info) {
      if (l && openId() === l) { if (open && !allowed.has(l)) { waits.set(l, {}); showHeld(); return 'hold'; } await leave(); }
      const old = l && await readOne(l), html = cleanRich(x.body), text = plain(html), lines = text.split('\n').map(t => t.trim()).filter(Boolean);
      if (old && plainOf(old) && bareWords(old.html) !== bareWords(html)) await kept(old, 'replaced');
      const id = l || (info.id && !await readOne(info.id) ? info.id : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
      const doc = { id, title: info.copy ? `${title(text).slice(0, 40)} (${info.tag})` : title(text), html, snippet: lines.slice(1).join(' ').replace(/\s+/g, ' ').slice(0, 180), created: Number(x.made) || old?.created || Date.now(), updated: Number(x.at) || Date.now() };
      await texts('readwrite', s => s.put(doc));
      // Somebody opened it in this very moment: the old one is on the page, and would be written over the new one. So it goes back, and waits.
      for (const ms of old ? [30, 400] : []) { await later(ms); const w = inner(); if (openId() === id && w.quillCurrentDoc.html !== html) { await texts('readwrite', s => s.put({ ...old, ...w.quillCurrentDoc })); waits.set(id, {}); showHeld(); return 'hold'; } }
      marks.set(id, { m: String(doc.updated), empty: !text }); waits.delete(id); allowed.delete(id); showHeld(); shelfAgain();
      return { l: id, m: String(doc.updated), body: html, words: bareWords(html) };
    },
    async remove(l) {
      if (openId() === l) { if (open && !allowed.has(l)) { waits.set(l, { gone: true }); showHeld(); return 'hold'; } await leave(); }
      const old = await readOne(l); if (old) { if (plainOf(old)) await kept(old, 'removed'); await texts('readwrite', s => s.delete(l)); }
      marks.delete(l); waits.delete(l); allowed.delete(l); shelfAgain(); return true;
    },
    async same(a, b) { return bareWords(a.body) === bareWords(b.body) ? (cleanRich(a.body) === cleanRich(b.body) ? true : 'newest') : false; }
  };

  return {
    show, hide, step,
    says(words, going) { if (says[0] === words && says[1] === going) return; says = [words, going]; drawSays(inner()?.document); }, // the line above the list: whether the texts are on the computer too
    lookAgain() { all = true; }, // also what Quill wrote outside Maya, in the same browser
    async putBack(doc) { await texts('readwrite', s => s.put({ ...doc, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, updated: Date.now() })); shelfAgain(); wrote(); },
    again() { if (inner()) frame.contentWindow.location.reload(); }, // after the texts were changed behind its back
    async list() { return (await allTexts()).map(t => { const text = plain(t.html); return { kind: 'text', doc: t.id, title: title(text), words: words(text), long: text.length > MOST_TEXT }; }).filter(t => t.words); },
    // What goes to her: the text as it stands at this moment.
    async read(item) {
      let text = item.part;
      if (!text) { const now = current(); text = now?.doc.id === item.doc ? now.text : plain((await texts('readonly', s => s.get(item.doc)))?.html); }
      if (!text) return null;
      return { text: text.slice(0, MOST_TEXT), words: words(text), cut: text.length > MOST_TEXT };
    }
  };
}
