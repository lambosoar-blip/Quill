// Quill for Windows: the document window.
import { blocksFromElement, blocksToHtml, blocksFromText, hasFormatting, escapeHtml } from './model.js';
import { readFile, writeFile, blocksFromHtml } from './formats.js';
import { textMap, rangeFor, positionOf } from './textmap.js';
import { ProofReader } from './proof.js';

const $ = (id) => document.getElementById(id);
const editor = $('editor');
const scroller = $('scroller');
const desk = $('desk');
const sheets = $('sheets');
const api = window.quill;

const PAGE_SIZES = { A4: [595.3, 841.9], A5: [419.5, 595.3], 'US Letter': [612, 792], 'US Legal': [612, 1008] };
const SAVE_EXTS = ['docx', 'rtf', 'odt', 'txt', 'md'];
const MARGIN = 96; // one inch, in CSS pixels
const GAP = 24; // grey space between pages
const HOVER_ZONE = 14;
const SIZES = [8, 9, 10, 10.5, 11, 12, 13, 14, 16, 18, 20, 22, 24, 28, 32, 36, 48, 60, 72];

let settings = {};
const doc = { path: null, name: 'Untitled', dir: null, dirty: false, warnedPlain: false };
const view = { pageFormat: 'A4', zoom: 1 };
let proof = null;

// ---------------------------------------------------------------- little helpers

// a message box inside the window; resolves with the number of the button clicked
function message({ message: title, detail, buttons = ['OK'], defaultId = 0, cancelId }) {
  const html = detail ? '<p>' + escapeHtml(detail).replace(/\n/g, '<br>') + '</p>' : '';
  return modal({ title, html, buttons: buttons.map((label, i) => ({ label, value: i, primary: i === defaultId })) })
    .then((v) => (v === null || v === undefined ? (cancelId !== undefined ? cancelId : buttons.length - 1) : v));
}

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 2200);
}

// A small dialog inside the window. Resolves with the clicked button's value
// ('field' means the text in the box).
function modal({ title, html, field, note, buttons }) {
  return new Promise((resolve) => {
    const back = $('modalBack');
    const box = $('modal');
    box.innerHTML = '';
    const h = document.createElement('h2');
    h.textContent = title;
    box.appendChild(h);
    if (html) { const d = document.createElement('div'); d.innerHTML = html; box.appendChild(d); }
    let input = null;
    if (field) {
      input = document.createElement('input');
      input.type = 'text';
      input.placeholder = field.placeholder || '';
      input.value = field.value || '';
      input.spellcheck = false;
      box.appendChild(input);
    }
    if (note) { const p = document.createElement('p'); p.className = 'small'; p.textContent = note; box.appendChild(p); }
    const row = document.createElement('div');
    row.className = 'buttons';
    const saved = document.activeElement;
    const sel = window.getSelection();
    const savedRange = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    function done(v) {
      back.hidden = true;
      document.removeEventListener('keydown', onKey, true);
      editor.focus();
      if (savedRange) { sel.removeAllRanges(); sel.addRange(savedRange); } else if (saved && saved.focus) saved.focus();
      resolve(v);
    }
    let primary = null;
    for (const b of buttons) {
      const el = document.createElement('button');
      el.textContent = b.label;
      if (b.primary) { el.className = 'primary'; primary = b; }
      if (b.left) el.classList.add('left');
      el.addEventListener('click', () => {
        if (b.click) b.click();
        if (b.keepOpen) return;
        done(b.value === 'field' ? (input ? input.value : '') : b.value);
      });
      row.appendChild(el);
    }
    box.appendChild(row);
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); }
      if (e.key === 'Enter' && primary) { e.preventDefault(); e.stopPropagation(); done(primary.value === 'field' ? (input ? input.value : '') : primary.value); }
    }
    document.addEventListener('keydown', onKey, true);
    back.hidden = false;
    (input || row.querySelector('.primary') || row.lastChild).focus();
    if (input) input.select();
  });
}

// ---------------------------------------------------------------- document state

function isEmpty() {
  return !editor.textContent.trim() && !editor.querySelector('img');
}
function reportState() {
  document.title = `${doc.dirty ? '*' : ''}${doc.name} - Quill`;
  api.docState({ dirty: doc.dirty, blank: !doc.path && !doc.dirty && isEmpty(), name: doc.name, path: doc.path });
}
function setDirty(d) {
  if (doc.dirty === d) return;
  doc.dirty = d;
  reportState();
}

function currentBlocks() {
  return blocksFromElement(editor, { collapse: false });
}

function setContent(blocks) {
  editor.innerHTML = blocksToHtml(blocks);
  ensureParagraph();
  const sel = window.getSelection();
  const r = document.createRange();
  r.setStart(editor.firstChild || editor, 0);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
  scroller.scrollTop = 0;
  schedulePaginate();
  for (const img of editor.querySelectorAll('img')) if (!img.complete) img.addEventListener('load', schedulePaginate, { once: true });
  if (proof) proof.documentLoaded();
}

function ensureParagraph() {
  if (!editor.firstElementChild) editor.innerHTML = '<p><br></p>';
  // text typed straight into the page goes into a paragraph
  for (const n of [...editor.childNodes]) {
    if (n.nodeType === 3 && n.nodeValue.trim()) {
      const p = document.createElement('p');
      editor.insertBefore(p, n);
      p.appendChild(n);
    }
  }
}

async function loadDoc(payload) {
  try {
    const bytes = payload.bytes || (payload.google ? await api.takeBytes() : await api.readFile(payload.path));
    const blocks = await readFile(payload.ext, bytes);
    setContent(blocks);
  } catch (e) {
    await message({ type: 'error', message: "Couldn't open this file", detail: `${payload.name} isn't a document Quill can read.\n\n${e.message || e}` });
    return;
  }
  doc.path = payload.path || null;
  doc.name = payload.name || 'Untitled';
  doc.dir = payload.path ? payload.path.replace(/[\\/][^\\/]*$/, '') : null;
  doc.dirty = !!payload.dirty;
  doc.warnedPlain = false;
  reportState();
  if (payload.ext === 'doc') toast('Opened the text of this old Word file. Saving keeps it as .docx.');
  editor.focus();
}

// ---------------------------------------------------------------- saving

function extOf(p) { const m = /\.([^.\\/]+)$/.exec(p || ''); return m ? m[1].toLowerCase() : ''; }
function pagePt() {
  const s = PAGE_SIZES[view.pageFormat] || PAGE_SIZES.A4;
  return { w: s[0], h: s[1] };
}

async function save(as) {
  let target = doc.path;
  let ext = extOf(target);
  if (as || !target || !SAVE_EXTS.includes(ext)) {
    const suggested = SAVE_EXTS.includes(ext) ? ext : 'docx';
    target = await api.chooseSavePath({ name: doc.name, ext: suggested, dir: doc.dir });
    if (!target) return false;
    ext = extOf(target);
  }
  const blocks = currentBlocks();
  if (ext === 'txt' && hasFormatting(blocks) && !doc.warnedPlain) {
    const r = await message({
      type: 'question', message: 'Save as plain text?',
      detail: 'Plain text keeps only the words. Bold, italics, headings, colors, alignment and pictures will be left out of this file.\n\nTo keep them, choose Save As and pick Word Document.',
      buttons: ['Save as Plain Text', 'Cancel'], defaultId: 0, cancelId: 1,
    });
    if (r !== 0) return false;
    doc.warnedPlain = true;
  }
  let bytes;
  try { bytes = await writeFile(ext, blocks, pagePt()); } catch (e) {
    await message({ type: 'error', message: "Couldn't save", detail: String(e.message || e) });
    return false;
  }
  const res = await api.writeFile(target, bytes);
  if (!res.ok) {
    await message({ type: 'error', message: "Couldn't save", detail: `Quill wasn't able to save to\n${target}\n\n${res.error}` });
    return false;
  }
  doc.path = res.path;
  doc.name = res.name;
  doc.dir = res.dir;
  doc.dirty = false;
  reportState();
  return true;
}

// ---------------------------------------------------------------- pages and zoom

let pushes = new Map(); // CSS selector -> extra space above that block (px)
const pushStyle = document.createElement('style');
pushStyle.media = 'screen';
document.head.appendChild(pushStyle);
const pageStyle = document.createElement('style');
document.head.appendChild(pageStyle);
let pageCount = 0;
let paginateQueued = false;

function pagePx() {
  const s = PAGE_SIZES[view.pageFormat] || PAGE_SIZES.A4;
  return { w: Math.round(s[0] * 4 / 3), h: Math.round(s[1] * 4 / 3) };
}

function applyView() {
  const none = view.pageFormat === 'none';
  document.body.classList.toggle('pages', !none);
  document.body.classList.toggle('nopages', none);
  const { w, h } = pagePx();
  const root = document.documentElement.style;
  root.setProperty('--pw', w + 'px');
  root.setProperty('--ph', h + 'px');
  root.setProperty('--m', MARGIN + 'px');
  root.setProperty('--zoom', String(view.zoom));
  const size = { A4: 'A4', A5: 'A5', 'US Letter': 'letter', 'US Legal': 'legal' }[view.pageFormat] || 'A4';
  pageStyle.textContent = `@media print { @page { size: ${size}; margin: 1in; } }`;
  pushes = new Map();
  pushStyle.textContent = '';
  pageCount = 0;
  sheets.textContent = '';
  schedulePaginate();
  api.viewState({ pageFormat: view.pageFormat, zoom: view.zoom });
}

function schedulePaginate() {
  if (paginateQueued) return;
  paginateQueued = true;
  requestAnimationFrame(() => { paginateQueued = false; paginate(); });
}

// The blocks that move to the next page as a whole: paragraphs, and each item of a list.
function units() {
  const out = [];
  const kids = editor.children;
  for (let i = 0; i < kids.length; i++) {
    const el = kids[i];
    const sel = `#editor > :nth-child(${i + 1})`;
    if ((el.tagName === 'UL' || el.tagName === 'OL') && el.children.length) {
      for (let j = 0; j < el.children.length; j++) out.push({ el: el.children[j], sel: `${sel} > :nth-child(${j + 1})` });
    } else out.push({ el, sel });
  }
  return out;
}

// Real pages: any paragraph that would run past the bottom margin starts on the next page.
// One pass that only reads the layout, then one write, so it stays quick on long documents.
function paginate() {
  if (view.pageFormat === 'none') {
    if (pushStyle.textContent) pushStyle.textContent = '';
    pushes = new Map();
    return;
  }
  const { h: ph } = pagePx();
  const step = ph + GAP;
  const content = ph - 2 * MARGIN;
  const list = units();
  const reads = list.map((u) => [u.el.offsetTop, u.el.offsetHeight, u.el.style.breakBefore === 'page' || u.el.style.pageBreakBefore === 'always']);
  const next = new Map();
  let oldAcc = 0, acc = 0, bottomMost = 0;
  for (let i = 0; i < list.length; i++) {
    const old = pushes.get(list[i].sel) || 0;
    const [top, height, breakBefore] = reads[i];
    const natural = top - MARGIN - oldAcc;
    const h = height - old;
    oldAcc += old;
    const y = natural + acc;
    const page = Math.max(0, Math.floor(y / step));
    const pageTop = page * step;
    const bottom = pageTop + content;
    let push = 0;
    if (y >= bottom - 0.5) push = (page + 1) * step - y;
    else if (breakBefore && y > pageTop + 0.5 && i > 0) push = (page + 1) * step - y;
    else if (y + h > bottom + 0.5 && h <= content && y > pageTop + 0.5) push = (page + 1) * step - y;
    push = Math.round(push);
    if (push > 0) next.set(list[i].sel, push);
    acc += push;
    bottomMost = Math.max(bottomMost, y + push + h);
  }
  let css = '';
  for (const [sel, px] of next) css += `${sel}{padding-top:${px}px!important}\n`;
  if (css !== pushStyle.textContent) pushStyle.textContent = css;
  pushes = next;
  const count = Math.max(1, Math.floor(Math.max(0, bottomMost - 1) / step) + 1);
  if (count !== pageCount) {
    pageCount = count;
    sheets.textContent = '';
    for (let k = 0; k < count; k++) {
      const s = document.createElement('div');
      s.style.top = k * step + 'px';
      sheets.appendChild(s);
    }
    editor.style.minHeight = (count * step - GAP) + 'px';
  }
}

function setZoom(z) {
  z = Math.max(0.5, Math.min(3, Math.round(z * 100) / 100));
  view.zoom = z;
  document.documentElement.style.setProperty('--zoom', String(z));
  api.viewState({ zoom: z });
  api.setSetting('zoom', z);
}

function setPageFormat(f) {
  if (f !== 'none' && !PAGE_SIZES[f]) return;
  view.pageFormat = f;
  api.setSetting('pageFormat', f);
  applyView();
}

new ResizeObserver(schedulePaginate).observe(editor);
if (document.fonts) document.fonts.addEventListener('loadingdone', schedulePaginate);

// ---------------------------------------------------------------- the hover toolbar

let toolbarShown = false;
function showToolbar(on) {
  on = on || !!settings.toolbarAlways;
  if (on === toolbarShown) return;
  toolbarShown = on;
  document.body.classList.toggle('toolbar-shown', on);
}
document.addEventListener('mousemove', (e) => {
  if (settings.toolbarAlways) return;
  if (!toolbarShown) {
    if (e.clientY <= HOVER_ZONE) showToolbar(true);
  } else if (scroller.contains(e.target)) {
    const a = document.activeElement;
    if (a && $('toolbar').contains(a) && a.tagName === 'SELECT') return; // choosing a font
    showToolbar(false);
  }
});

// ---------------------------------------------------------------- formatting

document.execCommand('defaultParagraphSeparator', false, 'p');
document.execCommand('styleWithCSS', false, true);

function exec(cmd, value) {
  editor.focus();
  document.execCommand(cmd, false, value);
  updateToolbarState();
}

function selectedBlocks() {
  const sel = window.getSelection();
  if (!sel.rangeCount) return [];
  const r = sel.getRangeAt(0);
  const out = [];
  for (const el of editor.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, div, blockquote, pre')) {
    if (r.intersectsNode(el) && !el.querySelector('p, h1, h2, h3, h4, h5, h6, li, div')) out.push(el);
  }
  return out;
}

// Normal, Title, Heading: like the Mac and iPhone versions
function applyStyle(kind) {
  editor.focus();
  document.execCommand('formatBlock', false, kind === 'title' ? 'h1' : kind === 'heading' ? 'h2' : 'p');
  // the style sets the font and size: take away sizes and fonts set by hand inside it
  for (const b of selectedBlocks()) {
    for (const el of [b, ...b.querySelectorAll('[style]')]) {
      if (!el.style) continue;
      el.style.removeProperty('font-size');
      el.style.removeProperty('font-family');
      el.style.removeProperty('font-weight');
      if (el !== b && !el.getAttribute('style')) el.removeAttribute('style');
    }
    for (const bold of b.querySelectorAll('b, strong')) bold.replaceWith(...bold.childNodes);
  }
  editor.dispatchEvent(new Event('input', { bubbles: true }));
  updateToolbarState();
}

function setFontSize(pt) {
  editor.focus();
  document.execCommand('fontSize', false, '7');
  for (const el of editor.querySelectorAll('[style*="xxx-large"], font[size="7"]')) {
    if (el.tagName === 'FONT') { el.removeAttribute('size'); el.style.fontSize = pt + 'pt'; }
    else el.style.fontSize = pt + 'pt';
  }
  editor.dispatchEvent(new Event('input', { bubbles: true }));
  updateToolbarState();
}

function currentSizePt() {
  const sel = window.getSelection();
  let n = sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
  if (n && n.nodeType === 3) n = n.parentElement;
  if (!n || !editor.contains(n)) return 12;
  return Math.round(parseFloat(getComputedStyle(n).fontSize) * 0.75 * 2) / 2;
}

function stepSize(dir) {
  const now = currentSizePt();
  const next = dir > 0 ? SIZES.find((s) => s > now + 0.01) : [...SIZES].reverse().find((s) => s < now - 0.01);
  if (next) setFontSize(next);
}

function setFont(name) {
  editor.focus();
  document.execCommand('fontName', false, name);
  updateToolbarState();
}

function insertPlain(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  if (lines.length === 1) { document.execCommand('insertText', false, lines[0]); return; }
  document.execCommand('insertHTML', false, lines.map((l) => `<p>${escapeHtml(l) || '<br>'}</p>`).join(''));
}

function insertBlocks(blocks) {
  if (blocks.length === 1 && blocks[0].kind === 'p' && !blocks[0].list && !blocks[0].align) {
    const html = blocksToHtml(blocks).replace(/^<p>|<\/p>$/g, '');
    document.execCommand('insertHTML', false, html === '<br>' ? '' : html);
  } else {
    document.execCommand('insertHTML', false, blocksToHtml(blocks));
  }
}

function insertImageFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxW = view.pageFormat === 'none' ? 640 : pagePx().w - 2 * MARGIN;
      let w = img.naturalWidth, h = img.naturalHeight;
      if (w > maxW) { h = Math.round(h * maxW / w); w = maxW; }
      editor.focus();
      document.execCommand('insertHTML', false, `<img src="${reader.result}" width="${w}" height="${h}">`);
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

editor.addEventListener('paste', (e) => {
  const cd = e.clipboardData;
  if (!cd) return;
  e.preventDefault();
  const files = [...cd.files].filter((f) => /^image\/(png|jpeg|gif|bmp|webp)$/.test(f.type));
  const html = cd.getData('text/html');
  if (html && html.trim()) { insertBlocks(blocksFromHtml(html)); return; }
  if (files.length) { files.forEach(insertImageFile); return; }
  insertPlain(cd.getData('text/plain'));
});

const IMAGE_EXT = /\.(png|jpe?g|gif|bmp|webp)$/i;
const DOC_EXT = /\.(docx|doc|rtf|odt|txt|md|markdown|html?)$/i;
document.addEventListener('dragover', (e) => e.preventDefault());
api.onDrop(async (paths, pos) => {
  for (const p of paths) {
    if (IMAGE_EXT.test(p)) {
      if (pos && document.caretRangeFromPoint) {
        const r = document.caretRangeFromPoint(pos.x, pos.y);
        if (r && editor.contains(r.startContainer)) { const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); }
      }
      const bytes = await api.readFile(p);
      const type = /png$/i.test(p) ? 'image/png' : /gif$/i.test(p) ? 'image/gif' : /bmp$/i.test(p) ? 'image/bmp' : /webp$/i.test(p) ? 'image/webp' : 'image/jpeg';
      insertImageFile(new Blob([bytes], { type }));
    } else if (DOC_EXT.test(p)) api.openPath(p);
  }
});

// links open in the web browser with Ctrl+click
editor.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[href]');
  if (a && e.ctrlKey) { e.preventDefault(); api.openLink(a.href); }
});

editor.addEventListener('input', () => {
  ensureParagraph();
  setDirty(true);
  if (!doc.path) reportState();
  schedulePaginate();
  if (proof) proof.textChanged();
  if (!$('findbar').hidden) findRefreshSoon();
});

editor.addEventListener('keydown', (e) => {
  // keep Enter in a heading from carrying the heading on
  if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    const li = (() => { const s = window.getSelection(); let n = s.rangeCount && s.getRangeAt(0).startContainer; while (n && n !== editor) { if (n.tagName === 'LI') return n; n = n.parentNode; } return null; })();
    if (li) exec(e.shiftKey ? 'outdent' : 'indent');
    else document.execCommand('insertText', false, '\t');
  }
});

// ---------------------------------------------------------------- toolbar controls

const fontSel = $('fontSel');
const sizeSel = $('sizeSel');
const COMMON_FONTS = ['Arial', 'Book Antiqua', 'Calibri', 'Cambria', 'Candara', 'Century Gothic', 'Comic Sans MS', 'Consolas',
  'Constantia', 'Corbel', 'Courier New', 'Garamond', 'Georgia', 'Palatino Linotype', 'Segoe UI', 'Tahoma', 'Times New Roman',
  'Trebuchet MS', 'Verdana'];

function fillFonts(list) {
  const names = [...new Set((list && list.length ? list : COMMON_FONTS).concat(['Georgia']))].sort((a, b) => a.localeCompare(b));
  fontSel.textContent = '';
  for (const n of names) {
    const o = document.createElement('option');
    o.value = n;
    o.textContent = n;
    o.style.fontFamily = `"${n}"`;
    fontSel.appendChild(o);
  }
  fontSel.value = 'Georgia';
}
fillFonts(COMMON_FONTS);
for (const s of SIZES) {
  const o = document.createElement('option');
  o.value = String(s);
  o.textContent = String(s);
  sizeSel.appendChild(o);
}
sizeSel.value = '12';
fontSel.addEventListener('change', () => setFont(fontSel.value));
sizeSel.addEventListener('change', () => setFontSize(parseFloat(sizeSel.value)));
$('colorIn').addEventListener('change', (e) => { $('colorBar').style.background = e.target.value; exec('foreColor', e.target.value); });
$('hlIn').addEventListener('change', (e) => { $('hlBar').style.background = e.target.value; exec('hiliteColor', e.target.value); });
for (const b of document.querySelectorAll('#toolbar [data-cmd]')) {
  b.addEventListener('mousedown', (e) => e.preventDefault()); // keep the selection in the page
  b.addEventListener('click', () => command(b.dataset.cmd));
}

function updateToolbarState() {
  if (!toolbarShown) return;
  const states = { bold: 'bold', italic: 'italic', underline: 'underline', 'align-left': 'justifyLeft', 'align-center': 'justifyCenter', 'align-right': 'justifyRight', 'align-justify': 'justifyFull', 'list-ul': 'insertUnorderedList', 'list-ol': 'insertOrderedList' };
  for (const [cmd, q] of Object.entries(states)) {
    const b = document.querySelector(`#toolbar [data-cmd="${cmd}"]`);
    let on = false;
    try { on = document.queryCommandState(q); } catch (e) { /* not available */ }
    if (b) b.classList.toggle('on', on);
  }
  const sel = window.getSelection();
  let n = sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
  if (n && n.nodeType === 3) n = n.parentElement;
  if (n && editor.contains(n)) {
    const cs = getComputedStyle(n);
    const fam = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    if ([...fontSel.options].some((o) => o.value === fam)) fontSel.value = fam;
    const pt = Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2;
    if (![...sizeSel.options].some((o) => o.value === String(pt))) {
      const o = document.createElement('option');
      o.value = o.textContent = String(pt);
      sizeSel.appendChild(o);
    }
    sizeSel.value = String(pt);
  }
}
document.addEventListener('selectionchange', () => { clearTimeout(updateToolbarState.t); updateToolbarState.t = setTimeout(updateToolbarState, 80); });

// ---------------------------------------------------------------- find and replace

let findMatches = [];
let findIndex = -1;
const findAll = window.Highlight ? new Highlight() : null;
const findCur = window.Highlight ? new Highlight() : null;
if (findAll && CSS.highlights) { CSS.highlights.set('find-all', findAll); CSS.highlights.set('find-current', findCur); }

function openFind(replace) {
  $('findbar').hidden = false;
  $('replacePart').hidden = !replace;
  const sel = window.getSelection();
  const text = sel.rangeCount ? sel.toString() : '';
  if (text && text.length < 100 && !/\n/.test(text)) $('findIn').value = text;
  $('findIn').focus();
  $('findIn').select();
  findRefresh(true);
}
function closeFind() {
  $('findbar').hidden = true;
  findMatches = [];
  if (findAll) { findAll.clear(); findCur.clear(); }
  editor.focus();
}
function findRefresh(keepPlace) {
  const needle = $('findIn').value;
  const map = textMap(editor);
  findMatches = [];
  if (findAll) { findAll.clear(); findCur.clear(); }
  if (needle) {
    const matchCase = $('findCase').checked;
    const hay = matchCase ? map.text : map.text.toLowerCase();
    const n = matchCase ? needle : needle.toLowerCase();
    let i = hay.indexOf(n);
    while (i >= 0 && findMatches.length < 5000) {
      const r = rangeFor(map, i, i + n.length);
      if (r) { findMatches.push({ start: i, range: r }); if (findAll) findAll.add(r); }
      i = hay.indexOf(n, i + Math.max(1, n.length));
    }
  }
  if (!findMatches.length) findIndex = -1;
  else if (keepPlace || findIndex < 0 || findIndex >= findMatches.length) {
    const sel = window.getSelection();
    const here = sel.rangeCount && editor.contains(sel.anchorNode) ? positionOf(map, sel.anchorNode, sel.anchorOffset) : 0;
    const k = findMatches.findIndex((m) => m.start >= here);
    findIndex = k < 0 ? 0 : k;
  }
  showFindCurrent(false);
}
function findRefreshSoon() { clearTimeout(findRefreshSoon.t); findRefreshSoon.t = setTimeout(() => findRefresh(false), 200); }
function showFindCurrent(select) {
  $('findCount').textContent = $('findIn').value ? (findMatches.length ? `${findIndex + 1} of ${findMatches.length}` : 'No results') : '';
  if (findCur) findCur.clear();
  const m = findMatches[findIndex];
  if (!m) return;
  if (findCur) findCur.add(m.range);
  const el = m.range.startContainer.parentElement;
  if (el) {
    const rect = m.range.getBoundingClientRect();
    const box = scroller.getBoundingClientRect();
    if (rect.top < box.top + 40 || rect.bottom > box.bottom - 40) el.scrollIntoView({ block: 'center' });
  }
  if (select) {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(m.range.cloneRange());
  }
}
function findStep(dir) {
  if ($('findbar').hidden) { openFind(false); return; }
  if (!findMatches.length) { findRefresh(true); if (!findMatches.length) return; }
  findIndex = (findIndex + dir + findMatches.length) % findMatches.length;
  showFindCurrent(true);
}
function replaceOne() {
  const m = findMatches[findIndex];
  if (!m) return;
  const sel = window.getSelection();
  editor.focus();
  sel.removeAllRanges();
  sel.addRange(m.range.cloneRange());
  document.execCommand('insertText', false, $('replIn').value);
  findRefresh(true);
}
function replaceAll() {
  findRefresh(false);
  const n = findMatches.length;
  if (!n) return;
  const sel = window.getSelection();
  editor.focus();
  for (let k = findMatches.length - 1; k >= 0; k--) {
    sel.removeAllRanges();
    sel.addRange(findMatches[k].range.cloneRange());
    document.execCommand('insertText', false, $('replIn').value);
  }
  findRefresh(false);
  toast(`Replaced ${n} time${n === 1 ? '' : 's'}`);
}
$('findIn').addEventListener('input', () => findRefresh(true));
$('findCase').addEventListener('change', () => findRefresh(true));
$('findIn').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); }
});
$('replIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); replaceOne(); } });
$('findNext').addEventListener('click', () => findStep(1));
$('findPrev').addEventListener('click', () => findStep(-1));
$('replOne').addEventListener('click', replaceOne);
$('replAll').addEventListener('click', replaceAll);
$('findClose').addEventListener('click', closeFind);

// ---------------------------------------------------------------- Google Docs

async function openGoogleDoc() {
  const clip = await api.clipboardText();
  const looks = /docs\.google\.com\/document\//.test(clip || '');
  const link = await modal({
    title: 'Open a Google Doc',
    html: '<p>Paste the link to your Google Doc. It needs to be shared as \u201cAnyone with the link can view\u201d.</p>',
    field: { placeholder: 'https://docs.google.com/document/d/\u2026', value: looks ? clip.trim() : '' },
    buttons: [{ label: 'Cancel', value: null }, { label: 'Open', primary: true, value: 'field' }],
  });
  if (!link) return;
  toast('Opening the Google Doc\u2026');
  const res = await api.googleDoc(link);
  if (res && res.error === 'link') {
    message({ type: 'warning', message: "That doesn't look like a Google Doc link", detail: 'Copy the address from the top of your Google Doc (it contains docs.google.com/document/d/\u2026) and try again.' });
  } else if (res && res.error === 'offline') {
    message({ type: 'warning', message: "Couldn't reach Google Docs", detail: 'Check your internet connection and try again.' });
  } else if (res && res.error === 'private') {
    message({ type: 'warning', message: 'This Google Doc is private',
      detail: 'Quill can only open Google Docs shared by link.\n\nIn Google Docs, click Share and choose \u201cAnyone with the link\u201d. Or use File \u25B8 Download \u25B8 Microsoft Word (.docx) and open that file in Quill.' });
  }
}

// ---------------------------------------------------------------- commands (menus, keys, buttons)

async function closeRequest() {
  const r = await message({ message: `Do you want to save the changes to \u201c${doc.name}\u201d?`, detail: "Your changes will be lost if you don't save them.",
    buttons: ['Save', "Don't Save", 'Cancel'], defaultId: 0, cancelId: 2 });
  if (r === 0) { if (await save(false)) api.closeNow(); }
  else if (r === 1) api.closeNow();
}

async function command(cmd, arg) {
  switch (cmd) {
    case 'save': return save(false);
    case 'save-as': return save(true);
    case 'print': return window.print();
    case 'new': return api.newWindow();
    case 'open': return api.openDialog();
    case 'close': return api.requestClose();
    case 'close-request': return closeRequest();
    case 'about': return message({ message: 'About Quill', detail: 'Quill 1.0 for Windows: a simple word processor.\n\nIts proofreader is GECToR by Grammarly (Apache License 2.0), running on this computer. Ideas for clunky sentences come from Google\u2019s Gemini, only if you add your own free key.' });
    case 'undo': editor.focus(); return document.execCommand('undo');
    case 'redo': editor.focus(); return document.execCommand('redo');
    case 'cut': editor.focus(); return document.execCommand('cut');
    case 'copy': editor.focus(); return document.execCommand('copy');
    case 'paste': editor.focus(); return insertPlain(await api.clipboardText());
    case 'select-all': editor.focus(); return document.execCommand('selectAll');
    case 'ai-style': return proof && proof.toggleStyle();
    case 'google-doc': return openGoogleDoc();
    case 'paste-plain': editor.focus(); return insertPlain(await api.clipboardText());
    case 'find': return openFind(false);
    case 'replace': return openFind(true);
    case 'find-next': return findStep(1);
    case 'find-prev': return findStep(-1);
    case 'style-normal': return applyStyle('p');
    case 'style-title': return applyStyle('title');
    case 'style-heading': return applyStyle('heading');
    case 'font': showToolbar(true); return fontSel.focus();
    case 'color': showToolbar(true); return $('colorIn').click();
    case 'highlight': showToolbar(true); return $('hlIn').click();
    case 'bold': return exec('bold');
    case 'italic': return exec('italic');
    case 'underline': return exec('underline');
    case 'strike': return exec('strikeThrough');
    case 'bigger': return stepSize(1);
    case 'smaller': return stepSize(-1);
    case 'align-left': return exec('justifyLeft');
    case 'align-center': return exec('justifyCenter');
    case 'align-right': return exec('justifyRight');
    case 'align-justify': return exec('justifyFull');
    case 'list-ul': return exec('insertUnorderedList');
    case 'list-ol': return exec('insertOrderedList');
    case 'clear-format': exec('removeFormat'); return exec('unlink');
    case 'page': return setPageFormat(arg);
    case 'zoom': return setZoom(arg);
    case 'zoom-in': return setZoom(Math.min(3, (Math.round(view.zoom / 0.25) + 1) * 0.25));
    case 'zoom-out': return setZoom(Math.max(0.5, (Math.round(view.zoom / 0.25) - 1) * 0.25));
    case 'zoom-reset': return setZoom(1);
    case 'ai-toggle': return proof && proof.toggleAuto();
    case 'ai-all': return proof && proof.proofreadAll();
    case 'ai-next': return proof && proof.showNext();
    case 'ai-key': return proof && proof.setUpKey();
  }
}

// Shortcuts the page handles itself (the menus show them but leave them to us,
// so each key press acts exactly once).
const KEYS = {
  'ctrl+b': 'bold', 'ctrl+i': 'italic', 'ctrl+u': 'underline',
  'ctrl+l': 'align-left', 'ctrl+e': 'align-center', 'ctrl+r': 'align-right', 'ctrl+j': 'align-justify',
  'ctrl+]': 'bigger', 'ctrl+[': 'smaller', 'ctrl+ ': 'clear-format',
  'ctrl+shift+n': 'style-normal', 'ctrl+shift+t': 'style-title', 'ctrl+shift+h': 'style-heading',
  'ctrl+shift+v': 'paste-plain', 'ctrl+f': 'find', 'ctrl+h': 'replace',
  f3: 'find-next', 'shift+f3': 'find-prev', f7: 'ai-all', f8: 'ai-next',
  'ctrl+n': 'new', 'ctrl+o': 'open', 'ctrl+shift+o': 'google-doc', 'ctrl+s': 'save', 'ctrl+shift+s': 'save-as',
  'ctrl+p': 'print', 'ctrl+w': 'close', 'ctrl+=': 'zoom-in', 'ctrl++': 'zoom-in', 'ctrl+shift+=': 'zoom-in', 'ctrl+-': 'zoom-out', 'ctrl+0': 'zoom-reset',
  // keys a browser would use to reload or leave the page: never in a word processor
  f5: 'noop', 'ctrl+f5': 'noop', 'ctrl+shift+r': 'noop', 'alt+arrowleft': 'noop', 'alt+arrowright': 'noop', 'browserback': 'noop',
};
const ANYWHERE = /^(new|open|google-doc|save|save-as|print|close|zoom-|noop|find|replace|ai-)/;
document.addEventListener('keydown', (e) => {
  if (!$('modalBack').hidden) return;
  if (e.key === 'Escape') {
    if (!$('bubble').hidden) { proof.closeBubble(); e.preventDefault(); return; }
    if (!$('menuPop').hidden) { $('menuPop').hidden = true; e.preventDefault(); return; }
    if (!$('findbar').hidden) { closeFind(); e.preventDefault(); return; }
  }
  let k = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
  if (e.code === 'BracketRight') k = ']';
  if (e.code === 'BracketLeft') k = '[';
  if (e.code === 'Space') k = ' ';
  if (e.code === 'Equal') k = '=';
  if (e.code === 'Minus' || e.code === 'NumpadSubtract') k = '-';
  if (e.code === 'NumpadAdd') k = '+';
  if (/^Digit\d$/.test(e.code)) k = e.code.slice(5);
  if (/^Key[A-Z]$/.test(e.code)) k = e.code.slice(3).toLowerCase(); // works on any keyboard layout
  const combo = (e.ctrlKey ? 'ctrl+' : '') + (e.altKey ? 'alt+' : '') + (e.shiftKey ? 'shift+' : '') + k;
  const cmd = KEYS[combo];
  if (!cmd) return;
  const inEditor = editor.contains(document.activeElement) || document.activeElement === editor || document.activeElement === document.body;
  const inFind = $('findbar').contains(document.activeElement);
  if (!inEditor && !(inFind && /^find|^replace/.test(cmd)) && !ANYWHERE.test(cmd)) return;
  e.preventDefault();
  if (cmd !== 'noop') command(cmd);
}, true);

// ---------------------------------------------------------------- start

api.on('command', (cmd, arg) => command(cmd, arg));
api.on('load-doc', (payload) => loadDoc(payload));
api.on('settings', (s) => {
  settings = s;
  editor.spellcheck = !!s.spell;
  showToolbar(toolbarShown && !s.toolbarAlways ? toolbarShown : false);
  if (proof) proof.settingsChanged();
});

(async () => {
  const init = await api.ready();
  settings = init.settings;
  view.pageFormat = init.pageFormat || 'A4';
  view.zoom = init.zoom || 1;
  doc.name = init.name;
  editor.spellcheck = !!settings.spell;
  showToolbar(false);
  applyView();
  proof = new ProofReader({
    editor, settings: () => settings, message, modal, toast, geminiUrl: init.geminiUrl || null, fast: !!init.testing,
  });
  if (init.doc) await loadDoc(init.doc);
  else { setContent([{ kind: 'p', runs: [] }]); reportState(); }
  editor.focus();
  api.fonts().then((list) => { if (list && list.length) { const cur = fontSel.value; fillFonts(list); fontSel.value = cur; } });
  window.quillReady = true;
})();

// for the automatic tests
import { readFile as _rf, writeFile as _wf } from './formats.js';
window.quillTestWrite = (ext, blocks) => _wf(ext, blocks, pagePt());
window.quillTestRead = (ext, bytes) => _rf(ext, bytes);
import * as guards from './guards.js';
window.quillTest = { guards, currentBlocks, setContent, blocksFromText, pushes: () => pushes, pageCount: () => pageCount, view, doc, proof: () => proof, command };
