// Quill inside Maya. It is Quill's own page (the root of this site), unchanged, in a frame: her own buttons are added to it here, so
// Quill itself knows nothing of Maya, and whoever uses it without her notices nothing. Its texts are in Quill's database ("quill"). On
// the iPhone each Home Screen icon keeps its own, so what was written in Quill's icon has to be brought in once; in the same browser
// they are the same texts. She never changes a text.
import { count } from './attach.js';

const ADDRESS = new URL('../../', import.meta.url).href;
export const MOST_TEXT = 120000; // characters: about 20,000 words

function openTexts() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('quill', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('docs', { keyPath: 'id' }); // as in Quill's app.js
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
}
async function texts(mode, act) {
  const database = await openTexts();
  try {
    return await new Promise((done, fail) => {
      const tx = database.transaction('docs', mode), asked = act(tx.objectStore('docs'));
      tx.oncomplete = () => done(asked?.result); tx.onerror = tx.onabort = () => fail(tx.error || new Error('The storage refused.'));
    });
  } finally { database.close(); }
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

const LOOK = `.maya-back{margin-left:-8px}#library .brand{font-size:26px}#library .bar{gap:6px;padding-left:14px;padding-right:14px}#library .bar-actions{gap:3px}
#library .text-btn,#library .pill{font-size:16px}#library .pill{padding:8px 15px}
.maya-ask{flex:none;display:inline-flex;align-items:center;gap:7px;padding:5px 12px 5px 5px;border-radius:999px;background:#dfeaea;color:#23474d;font-size:15px;font-weight:600;white-space:nowrap}
.maya-ask i{display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:linear-gradient(145deg,#a5cbc8,#3f6469);color:#14191b;font:italic 17px Georgia,serif}.maya-ask:active{opacity:.6}
#editorView .bar{gap:8px}#editorView .save-state{min-width:0}@media(max-width:429px){#editorView .bar>.back{font-size:0;padding-right:10px}}@media(max-width:359px){.maya-ask{padding-right:5px}.maya-ask span{display:none}#library .brand{display:none}}`;

// page: the element it lives in. ask(item): the user wants to show her a text. away(): the page was closed.
export function createQuill({ page, tell, ask, away }) {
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
    const show = add('<i aria-hidden="true">m</i><span>Ask Maya</span>', 'maya-ask', askNow); show.setAttribute('aria-label', 'Ask Maya about this text');
    d.getElementById('proofBtn').before(show);
    const promise = d.querySelector('.pp-sub');
    if (promise) promise.textContent = 'Checks each sentence as soon as you finish it. It works offline and sends nothing. Maya sees a text only when you ask her about it.';
    d.getElementById('importBtn').textContent = 'Open';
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

  return {
    show, hide,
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
