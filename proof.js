/* Quill proofreader: checks each sentence once it's finished, fully on the device.
   Uses Harper (Apache-2.0), an open-source grammar checker that runs offline. */
import { WorkerLinter, createBinaryModuleFromUrl, Dialect } from './vendor/harper/index.js';

const editor = document.getElementById('editor');
const $ = (s) => document.querySelector(s);
const canMark = !!(window.CSS && CSS.highlights && window.Highlight);

/* ---------------------------------------------------------------- settings */
const SETTINGS_KEY = 'quill-proof';
const WORDS_KEY = 'quill-words';
const settings = Object.assign({ on: true, style: true, ai: false, dialect: 'American' },
  readJSON(SETTINGS_KEY, {}));
let words = readJSON(WORDS_KEY, []);

function readJSON(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
function saveSettings() { writeJSON(SETTINGS_KEY, settings); }

/* Real mistakes get a solid line; style notes a dotted one. */
const STYLE_KINDS = new Set(['Style', 'Readability', 'Redundancy', 'Enhancement', 'Regionalism', 'Formatting']);
const isStyle = (kind) => STYLE_KINDS.has(kind);

/* ---------------------------------------------------------------- the engine */
let ready = null;
let linter = null;

function getLinter() {
  if (!ready) {
    setStatus('loading');
    ready = (async () => {
      const res = await fetch('vendor/harper/harper_wasm_bg.wasm');
      if (!res.ok) throw new Error('wasm ' + res.status);
      const blob = new Blob([await res.arrayBuffer()], { type: 'application/wasm' });
      const binary = createBinaryModuleFromUrl(URL.createObjectURL(blob), 'full');
      const l = new WorkerLinter({ binary, dialect: Dialect[settings.dialect] ?? Dialect.American });
      await l.setup();
      if (words.length) await l.importWords(words);
      linter = l;
      return l;
    })();
    ready.catch(() => { ready = null; setStatus('error'); });
  }
  return ready;
}

/* ---------------------------------------------------------------- reading the page */
const BLOCK = /^(P|DIV|H1|H2|H3|H4|H5|H6|LI|BLOCKQUOTE|PRE)$/;

function blockOf(node) {
  let n = node && (node.nodeType === 1 ? node : node.parentNode);
  while (n && n !== editor) {
    if (BLOCK.test(n.tagName)) return n;
    n = n.parentNode;
  }
  return editor;
}

/* All the blocks of writing, in order, with their text and where each piece of text lives. */
function readBlocks(only) {
  const blocks = new Map();
  const walker = document.createTreeWalker(only || editor, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let n;
  while ((n = walker.nextNode())) {
    if (n.nodeType === 1 && n.tagName !== 'BR') continue;
    const b = blockOf(n);
    if (only && b !== only) continue;
    let info = blocks.get(b);
    if (!info) { info = { block: b, text: '', pieces: [] }; blocks.set(b, info); }
    if (n.nodeType === 1) { info.text += '\n'; continue; }
    info.pieces.push({ node: n, start: info.text.length });
    info.text += n.nodeValue;
  }
  return blocks;
}

function pointAt(info, off) {
  const ps = info.pieces;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i], end = p.start + p.node.nodeValue.length;
    if (off >= p.start && off <= end) {
      // at a boundary, prefer the start of the next piece for starts
      return { node: p.node, offset: off - p.start };
    }
  }
  return null;
}

function offsetOf(info, node, offset) {
  for (const p of info.pieces) if (p.node === node) return p.start + offset;
  return -1;
}

/* ---------------------------------------------------------------- state */
let doc = null;             // the open document { id }
let ignored = new Set();    // "ignore" choices for this story
const checked = new Map();  // block -> text last checked
const issues = new Map();   // block -> [issue]
let lastInput = 0;
let timer = null;
let running = false;
let again = false;
let active = null;          // issue shown in the bubble

function ignoreKey(i) { return i.kind + '|' + i.problem + '|' + i.message; }

/* ---------------------------------------------------------------- checking */
function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(run, ms);
}

async function run() {
  if (!settings.on || !doc || !canMark) return;
  if (running) { again = true; return; }
  running = true;
  try {
    const l = await getLinter();
    let busyShown = false;
    const blocks = readBlocks();
    for (const [b, info] of blocks) {
      if (checked.get(b) === info.text) continue;
      if (!info.text.trim()) { checked.set(b, info.text); issues.delete(b); continue; }
      if (!busyShown) { setStatus('busy'); busyShown = true; }
      const startDoc = doc;
      const lints = await l.lint(info.text, { language: 'plaintext' });
      if (doc !== startDoc) return;
      // the text may have changed while Harper was reading it
      const fresh = readBlocks(b).get(b);
      if (!fresh || fresh.text !== info.text) { again = true; continue; }
      checked.set(b, info.text);
      const found = toIssues(fresh, lints);
      issues.set(b, found.concat(aiIssuesFor(fresh, found)));
    }
    for (const b of Array.from(issues.keys())) if (!blocks.has(b)) { issues.delete(b); checked.delete(b); }
    aiAll = false;
    render();
  } catch (e) {
    setStatus('error');
  } finally {
    running = false;
    if (again) { again = false; schedule(400); }
    else if (linter && settings.on && btn.dataset.state !== 'error') setStatus('ready');
  }
}

function toIssues(info, lints) {
  const heading = /^H\d$/.test(info.block.tagName);
  const out = [];
  for (const lint of lints) {
    const span = lint.span();
    const s = span.start, e = span.end;
    const kind = lint.lint_kind();
    const issue = {
      kind,
      label: lint.lint_kind_pretty(),
      style: isStyle(kind),
      message: lint.message(),
      problem: info.text.slice(s, e),
      start: s,
      end: e,
      block: info.block,
      fixes: lint.suggestions().slice(0, 3).map((g) => ({ kind: g.kind(), text: g.get_replacement_text() }))
    };
    if (heading && issue.style) continue;
    if (ignored.has(ignoreKey(issue))) continue;
    issue.range = makeRange(info, s, e);
    if (issue.range) out.push(issue);
  }
  return out;
}

function makeRange(info, s, e) {
  const a = pointAt(info, s), z = pointAt(info, e);
  if (!a || !z || s >= e) return null;
  const r = document.createRange();
  try { r.setStart(a.node, a.offset); r.setEnd(z.node, z.offset); } catch (err) { return null; }
  return r;
}

/* ---------------------------------------------------------------- AI second look */
const AI_SIZE = '250 MB';
let aiWorker = null;
let aiState = 'off';        // off | loading | ready | error
let aiProgress = 0;
let aiBusy = false;
let aiAll = false;          // "check the whole story" was asked for
const openTexts = new Map(); // paragraphs as they were when the story opened: the AI leaves those alone unless asked
const aiCache = new Map();  // sentence -> corrected sentence (or null)
const aiQueue = [];
const aiPending = new Set();
let aiId = 0;

function ensureAI() {
  if (aiWorker) return;
  aiState = 'loading';
  aiProgress = 0;
  aiWorker = new Worker('ai-worker.js', { type: 'module' });
  aiWorker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'progress') {
      aiProgress = m.total ? m.loaded / m.total : 0;
      if (!sheet.hidden) fillPanel();
    } else if (m.type === 'ready') {
      aiState = 'ready';
      if (!sheet.hidden) fillPanel();
      aiNext();
    } else if (m.type === 'error') {
      console.warn('Quill AI:', m.message);
      aiState = 'error';
      stopAI();
      aiState = 'error';
      if (!sheet.hidden) fillPanel();
    } else if (m.type === 'result') {
      aiBusy = false;
      aiPending.delete(m.text);
      aiCache.set(m.text, m.out);
      // re-read the paragraphs holding that sentence so its suggestion shows
      for (const [b, t] of checked) if (t.includes(m.text)) checked.delete(b);
      schedule(30);
      aiNext();
    }
    updateBusy();
  };
  aiWorker.onerror = () => { stopAI(); aiState = 'error'; if (!sheet.hidden) fillPanel(); };
  aiWorker.postMessage({ type: 'load' });
}

function stopAI() {
  if (aiWorker) aiWorker.terminate();
  aiWorker = null;
  aiState = 'off';
  aiBusy = false;
  aiQueue.length = 0;
  aiPending.clear();
  updateBusy();
}

function aiNext() {
  if (!aiWorker || aiBusy || aiState !== 'ready' || !aiQueue.length) { updateBusy(); return; }
  const text = aiQueue.pop(); // newest sentence first
  aiBusy = true;
  aiWorker.postMessage({ type: 'fix', id: ++aiId, text });
  updateBusy();
}

function aiAsk(text) {
  if (aiCache.has(text) || aiPending.has(text)) return;
  aiPending.add(text);
  aiQueue.push(text);
  ensureAI();
  aiNext();
}

function updateBusy() {
  if (btn) btn.classList.toggle('ai-busy', settings.ai && (aiBusy || aiState === 'loading'));
  if (sheet && !sheet.hidden) fillAI();
}

/* The finished sentences of a paragraph, with where each one starts. */
function sentencesOf(info) {
  const text = info.text;
  let openFrom = -1;
  const caret = caretInfo();
  if (caret && caret.block === info.block) {
    const off = offsetOf(info, caret.node, caret.offset);
    if (off >= 0) openFrom = openSentenceStart(text, off);
  }
  const out = [];
  let start = 0, m;
  END.lastIndex = 0;
  const push = (s, e) => {
    const raw = text.slice(s, e);
    const lead = raw.length - raw.trimStart().length;
    const t = raw.trim();
    if (t) out.push({ start: s + lead, text: t });
  };
  while ((m = END.exec(text))) {
    const stop = m.index + m[0].length;
    push(start, stop);
    start = stop;
  }
  if (start < text.length && openFrom < 0) push(start, text.length); // last sentence, no full stop, not being typed
  return out;
}

/* Which words the AI changed, as small edits on the original sentence. */
function wordEdits(a, b) {
  const A = [], re = /\S+/g;
  let m;
  while ((m = re.exec(a))) A.push({ w: m[0], s: m.index, e: m.index + m[0].length });
  const B = b.match(/\S+/g) || [];
  const n = A.length, k = B.length;
  if (!n || !k || n > 120 || k > 140) return null;
  const L = Array.from({ length: n + 1 }, () => new Int16Array(k + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--)
    L[i][j] = A[i].w === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  if (L[0][0] < n * 0.6) return null; // too much rewritten: not a grammar fix, skip it
  const edits = [];
  let i = 0, j = 0;
  while (i < n || j < k) {
    if (i < n && j < k && A[i].w === B[j]) { i++; j++; continue; }
    let i0 = i, j0 = j;
    while ((i < n || j < k) && !(i < n && j < k && A[i].w === B[j])) {
      if (j < k && (i >= n || L[i][j + 1] >= L[i + 1][j])) j++; else i++;
    }
    let i1 = i, j1 = j;
    if (i0 === i1 || j0 === j1) {
      // an added or dropped word: show it on a neighbouring word
      if (i0 > 0) { i0--; j0--; } else if (i1 < n) { i1++; j1++; i++; j++; } else continue;
    }
    edits.push({ s: A[i0].s, e: A[i1 - 1].e, from: a.slice(A[i0].s, A[i1 - 1].e), to: B.slice(j0, j1).join(' ') });
  }
  return edits.length > 3 ? null : edits;
}

function quoteless(t) { return t.replace(/["“”„'‘’`«»]/g, '').replace(/\s+/g, ''); }

function aiIssuesFor(info, others) {
  if (!settings.ai || /^H\d$/.test(info.block.tagName)) return [];
  const out = [];
  for (const s of sentencesOf(info)) {
    const words = s.text.split(/\s+/).length;
    if (words < 3 || words > 70) continue;
    if (!aiCache.has(s.text)) {
      if (aiAll || openTexts.get(info.block) !== info.text) aiAsk(s.text);
      continue;
    }
    const fixed = aiCache.get(s.text);
    if (!fixed || fixed.trim() === s.text) continue;
    const edits = wordEdits(s.text, fixed.trim());
    if (!edits) continue;
    for (const ed of edits) {
      // the AI often fumbles quotation marks around dialogue; only real word changes count
      if (quoteless(ed.from) === quoteless(ed.to)) continue;
      const start = s.start + ed.s, end = s.start + ed.e;
      if (others.some((o) => o.start < end && o.end > start)) continue; // the proofreader already has it
      const issue = {
        kind: 'AI', label: 'AI', ai: true, style: false,
        message: ed.to ? 'Try “' + ed.to + '” instead of “' + ed.from + '”.' : 'Try removing “' + ed.from + '”.',
        problem: ed.from, start, end, block: info.block, sentence: fixed.trim(),
        fixes: [{ kind: ed.to ? 0 : 1, text: ed.to }]
      };
      if (ignored.has(ignoreKey(issue))) continue;
      issue.range = makeRange(info, start, end);
      if (issue.range) out.push(issue);
    }
  }
  return out;
}

/* Is this issue in the sentence that's still being written? */
function caretInfo() {
  const sel = window.getSelection();
  if (!sel.rangeCount || document.activeElement !== editor) return null;
  const r = sel.getRangeAt(0);
  if (!editor.contains(r.startContainer)) return null;
  return { node: r.startContainer, offset: r.startOffset, block: blockOf(r.startContainer) };
}

const END = /[.!?…]["'”’)\]]*(?=\s|$)/g;

function openSentenceStart(text, caret) {
  // where the sentence holding the caret starts, if it has no full stop yet
  let start = 0, m;
  END.lastIndex = 0;
  while ((m = END.exec(text))) {
    const stop = m.index + m[0].length;
    if (stop <= caret) start = stop; else return -1; // the caret's sentence is finished
  }
  return start;
}

function visibleIssues() {
  const caret = caretInfo();
  let hideFrom = -1, hideBlock = null, caretOff = -1;
  if (caret && caret.block) {
    const info = readBlocks(caret.block).get(caret.block);
    if (info) {
      caretOff = offsetOf(info, caret.node, caret.offset);
      if (caretOff >= 0) { hideBlock = caret.block; hideFrom = openSentenceStart(info.text, caretOff); }
    }
  }
  const typing = Date.now() - lastInput < 1500;
  const list = [];
  for (const [b, arr] of issues) {
    for (const i of arr) {
      if (i.range.toString() !== i.problem) continue;    // text moved; a fresh check is coming
      if (i.style && !settings.style) continue;
      if (i.ai && !settings.ai) continue;
      if (b === hideBlock) {
        if (hideFrom >= 0 && i.end > hideFrom) continue;  // sentence not finished yet
        if (typing && caretOff >= i.start && caretOff <= i.end) continue; // still typing this word
      }
      list.push(i);
    }
  }
  return list;
}

/* ---------------------------------------------------------------- drawing */
let shown = [];

function render() {
  if (!canMark) return;
  shown = settings.on ? visibleIssues() : [];
  const mistakes = new Highlight(), notes = new Highlight(), ai = new Highlight(), on = new Highlight();
  for (const i of shown) (i.ai ? ai : i.style ? notes : mistakes).add(i.range);
  CSS.highlights.set('quill-ai', ai);
  if (active && shown.includes(active)) on.add(active.range);
  else if (active) closeBubble();
  CSS.highlights.set('quill-mistake', mistakes);
  CSS.highlights.set('quill-style', notes);
  CSS.highlights.set('quill-active', on);
  if (settings.on && linter && !running) setStatus('ready');
  updateCount();
}

function clearMarks() {
  if (!canMark) return;
  ['quill-mistake', 'quill-style', 'quill-ai', 'quill-active'].forEach((k) => CSS.highlights.delete(k));
}

/* ---------------------------------------------------------------- status button */
const btn = $('#proofBtn');

function setStatus(s) {
  if (!btn) return;
  btn.dataset.state = settings.on ? s : 'off';
  const label = { loading: 'Proofreader is getting ready', busy: 'Proofreader is checking', ready: 'Proofreader',
    error: 'Proofreader couldn’t start', off: 'Proofreader is off' }[btn.dataset.state] || 'Proofreader';
  btn.setAttribute('aria-label', label);
  updateCount();
}

function counts() {
  let m = 0, s = 0, a = 0;
  for (const i of shown) (i.ai ? a++ : i.style ? s++ : m++);
  return { m, s, a };
}

function updateCount() {
  if (!btn) return;
  const c = counts();
  const badge = btn.querySelector('.proof-count');
  const n = settings.on ? c.m + c.s + c.a : 0;
  badge.textContent = n > 99 ? '99+' : String(n);
  badge.hidden = !n;
  badge.classList.toggle('only-style', !c.m && !c.a);
  if (!$('#proofSheet').hidden) fillPanel();
}

/* ---------------------------------------------------------------- the bubble */
const bubble = $('#proofBubble');

function niceMessage(msg) {
  const esc = msg.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc.replace(/`([^`]+)`/g, '<b>$1</b>');
}

function openBubble(issue) {
  active = issue;
  bubble.innerHTML = '';
  bubble.className = 'proof-bubble ' + (issue.ai ? 'is-ai' : issue.style ? 'is-style' : 'is-mistake');

  const head = document.createElement('p');
  head.className = 'pb-kind';
  head.textContent = issue.ai ? 'AI suggestion' : issue.style ? issue.label + ' suggestion' : issue.label;
  bubble.appendChild(head);

  const msg = document.createElement('p');
  msg.className = 'pb-msg';
  msg.innerHTML = niceMessage(issue.message);
  bubble.appendChild(msg);

  if (issue.ai) {
    const whole = document.createElement('p');
    whole.className = 'pb-whole';
    whole.textContent = issue.sentence;
    bubble.appendChild(whole);
  }

  if (issue.fixes.length) {
    const row = document.createElement('div');
    row.className = 'pb-fixes';
    issue.fixes.forEach((f) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pb-fix';
      if (f.kind === 1) b.innerHTML = 'Remove <s></s>';
      if (f.kind === 1) b.querySelector('s').textContent = issue.problem.trim();
      else b.textContent = f.kind === 2 ? 'Add “' + f.text + '”' : (f.text.trim() ? f.text : '(remove)');
      b.addEventListener('click', () => applyFix(issue, f));
      row.appendChild(b);
    });
    bubble.appendChild(row);
  }

  const foot = document.createElement('div');
  foot.className = 'pb-foot';
  const ign = document.createElement('button');
  ign.type = 'button';
  ign.textContent = 'Ignore';
  ign.addEventListener('click', () => ignore(issue));
  foot.appendChild(ign);
  if (issue.kind === 'Spelling' && /^[\p{L}'’-]+$/u.test(issue.problem)) {
    const add = document.createElement('button');
    add.type = 'button';
    add.textContent = 'Add to dictionary';
    add.addEventListener('click', () => learn(issue));
    foot.appendChild(add);
  }
  bubble.appendChild(foot);

  bubble.hidden = false;
  placeBubble();
  render();
}

function placeBubble() {
  if (!active || bubble.hidden) return;
  const rects = active.range.getClientRects();
  const r = rects.length ? rects[0] : active.range.getBoundingClientRect();
  const vv = window.visualViewport;
  const viewTop = vv ? vv.offsetTop : 0;
  const viewBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
  const w = Math.min(320, document.documentElement.clientWidth - 20);
  bubble.style.width = w + 'px';
  const h = bubble.offsetHeight;
  let top = r.bottom + 10;
  let below = true;
  if (top + h > viewBottom - 8 && r.top - h - 10 > viewTop + 8) { top = r.top - h - 10; below = false; }
  let left = r.left + r.width / 2 - w / 2;
  left = Math.max(10, Math.min(left, document.documentElement.clientWidth - w - 10));
  bubble.style.top = (top + window.scrollY) + 'px';
  bubble.style.left = (left + window.scrollX) + 'px';
  bubble.classList.toggle('above', !below);
  const arrow = Math.max(16, Math.min(w - 16, r.left + r.width / 2 - left));
  bubble.style.setProperty('--arrow', arrow + 'px');
}

function closeBubble() {
  if (!active && bubble.hidden) return;
  active = null;
  bubble.hidden = true;
  if (canMark) CSS.highlights.set('quill-active', new Highlight());
}

function dropIssue(issue) {
  const arr = issues.get(issue.block);
  if (arr) issues.set(issue.block, arr.filter((i) => i !== issue));
}

function applyFix(issue, fix) {
  const r = issue.range;
  if (r.toString() !== issue.problem) { closeBubble(); return; }
  closeBubble();
  dropIssue(issue);
  const sel = window.getSelection();
  if (document.activeElement === editor) {
    // typed through the editor, so Undo works as usual
    const target = r.cloneRange();
    if (fix.kind === 2) target.collapse(false);
    sel.removeAllRanges(); sel.addRange(target);
    if (fix.kind === 1) document.execCommand('delete', false, null);
    else document.execCommand('insertText', false, fix.text);
  } else {
    // keyboard is down: change the words without bringing it up
    const text = document.createTextNode(fix.kind === 1 ? '' : fix.text);
    if (fix.kind === 2) { const end = r.cloneRange(); end.collapse(false); end.insertNode(text); }
    else { r.deleteContents(); r.insertNode(text); }
    editor.normalize();
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  }
  render();
  schedule(300);
}

function ignore(issue) {
  ignored.add(ignoreKey(issue));
  if (doc) writeJSON('quill-ignore-' + doc.id, Array.from(ignored));
  for (const [b, arr] of issues) issues.set(b, arr.filter((i) => ignoreKey(i) !== ignoreKey(issue)));
  closeBubble();
  render();
}

async function learn(issue) {
  const w = issue.problem;
  if (!words.includes(w)) { words.push(w); writeJSON(WORDS_KEY, words); }
  for (const [b, arr] of issues) issues.set(b, arr.filter((i) => !(i.kind === 'Spelling' && i.problem === w)));
  closeBubble();
  render();
  try { const l = await getLinter(); await l.importWords([w]); } catch (e) {}
}

function issueAt(node, offset) {
  for (const i of shown) {
    try { if (i.range.isPointInRange(node, offset)) return i; } catch (e) {}
  }
  return null;
}

/* ---------------------------------------------------------------- panel */
const sheet = $('#proofSheet');

function fillPanel() {
  $('#proofOn').checked = settings.on;
  $('#proofStyle').checked = settings.style;
  $('#proofDialect').value = settings.dialect;
  $('#proofStyleRow').classList.toggle('dim', !settings.on);
  $('#proofDialectRow').classList.toggle('dim', !settings.on);
  const c = counts();
  const sum = $('#proofSummary');
  const next = $('#proofNext');
  if (!canMark) {
    sum.textContent = 'This browser can’t show the proofreader’s marks. Update to the latest iOS to use it.';
    next.hidden = true;
  } else if (!settings.on) {
    sum.textContent = 'The proofreader is off.';
    next.hidden = true;
  } else if (btn.dataset.state === 'loading') {
    sum.textContent = 'Getting ready… the first time takes a few seconds.';
    next.hidden = true;
  } else if (btn.dataset.state === 'error') {
    sum.textContent = 'The proofreader couldn’t start. Close Quill and open it again.';
    next.hidden = true;
  } else if (!c.m && !c.s && !c.a) {
    sum.textContent = 'Nothing to flag so far.';
    next.hidden = true;
  } else {
    const parts = [];
    if (c.m) parts.push(c.m + (c.m === 1 ? ' possible mistake' : ' possible mistakes'));
    if (c.s) parts.push(c.s + (c.s === 1 ? ' suggestion' : ' suggestions'));
    if (c.a) parts.push(c.a + (c.a === 1 ? ' AI suggestion' : ' AI suggestions'));
    sum.textContent = parts.join(' · ');
    next.hidden = false;
  }
  $('#proofForget').hidden = !ignored.size;
  fillAI();
}

function fillAI() {
  $('#proofAI').checked = settings.ai;
  $('#proofAIRow').classList.toggle('dim', !settings.on);
  const note = $('#proofAINote'), bar = $('#proofAIBar'), all = $('#proofAIAll');
  bar.hidden = true;
  all.hidden = true;
  if (!settings.ai) {
    note.textContent = 'A small AI model double-checks each sentence you finish. One-time download of about ' + AI_SIZE + ', then it works offline.';
  } else if (aiState === 'loading') {
    note.textContent = aiProgress > 0 && aiProgress < 1
      ? 'Downloading… ' + Math.round(aiProgress * 100) + '%. Keep Quill open.'
      : 'Waking up the AI…';
    bar.hidden = !(aiProgress > 0 && aiProgress < 1);
    bar.firstElementChild.style.width = Math.round(aiProgress * 100) + '%';
  } else if (aiState === 'error') {
    note.textContent = 'The AI couldn’t be downloaded. Check your connection, then switch it off and on again.';
  } else if (aiState === 'ready') {
    note.textContent = aiBusy || aiQueue.length ? 'Reading… ' + (aiQueue.length + (aiBusy ? 1 : 0)) + ' to go.' : 'Ready, and works offline.';
    all.hidden = false;
  } else {
    note.textContent = 'Starts when you open a story.';
  }
}

function openPanel() {
  closeBubble();
  fillPanel();
  sheet.hidden = false;
}
function closePanel() { sheet.hidden = true; }

function showNext() {
  closePanel();
  if (!shown.length) return;
  const sorted = shown.slice().sort((a, b) => a.range.compareBoundaryPoints(Range.START_TO_START, b.range));
  // the first one after the middle of the screen, else the first one
  const mid = window.innerHeight * 0.35;
  const pick = sorted.find((i) => i.range.getBoundingClientRect().top > mid) || sorted[0];
  const r = pick.range.getBoundingClientRect();
  window.scrollTo({ top: window.scrollY + r.top - window.innerHeight * 0.4, behavior: 'smooth' });
  setTimeout(() => openBubble(pick), 350);
}

/* ---------------------------------------------------------------- turning on and off */
function applyOnOff() {
  editor.spellcheck = !(settings.on && canMark);
  if (settings.on && canMark) {
    setStatus(linter ? 'ready' : 'loading');
    if (doc) schedule(50);
  } else {
    closeBubble();
    clearMarks();
    shown = [];
    setStatus('off');
    stopAI();
  }
}

function startDoc(d) {
  doc = d;
  ignored = new Set(readJSON('quill-ignore-' + d.id, []));
  checked.clear();
  issues.clear();
  openTexts.clear();
  for (const [b, info] of readBlocks()) openTexts.set(b, info.text);
  closeBubble();
  render();
  applyOnOff();
  if (settings.on && settings.ai && canMark) ensureAI();
}

function endDoc() {
  doc = null;
  clearTimeout(timer);
  checked.clear();
  issues.clear();
  closeBubble();
  closePanel();
  clearMarks();
  shown = [];
}

/* ---------------------------------------------------------------- wiring */
document.addEventListener('quill:open', (e) => startDoc(e.detail));
document.addEventListener('quill:close', endDoc);

editor.addEventListener('input', (e) => {
  if (!doc) return;
  lastInput = Date.now();
  closeBubble();
  if (!settings.on || !canMark) return;
  render();
  // a finished sentence or a new paragraph gets checked straight away; otherwise wait for a pause
  const t = e.inputType || '';
  const data = e.data || '';
  const quick = t === 'insertParagraph' || t === 'insertLineBreak' || /[.!?…]\s*$/.test(data) ||
    (data === ' ' && /[.!?…]["'”’)\]]*\s$/.test(textBeforeCaret())) || /^(insertFromPaste|historyUndo|historyRedo|deleteByCut)$/.test(t);
  schedule(quick ? 250 : 1500);
});

function textBeforeCaret() {
  const c = caretInfo();
  if (!c || c.node.nodeType !== 3) return '';
  return c.node.nodeValue.slice(Math.max(0, c.offset - 4), c.offset);
}

let selFrame = 0;
document.addEventListener('selectionchange', () => {
  if (!doc || !settings.on) return;
  cancelAnimationFrame(selFrame);
  selFrame = requestAnimationFrame(render);
});

// tap a marked word to see what's wrong
editor.addEventListener('click', (e) => {
  if (!doc || !settings.on) return;
  lastInput = 0; // a tap means the writer has stopped typing for now
  render();
  if (!shown.length) return;
  let node = null, offset = 0;
  if (document.caretRangeFromPoint) {
    const p = document.caretRangeFromPoint(e.clientX, e.clientY);
    if (p) { node = p.startContainer; offset = p.startOffset; }
  }
  let hit = node ? issueAt(node, offset) : null;
  if (!hit) {
    const sel = window.getSelection();
    if (sel.rangeCount) hit = issueAt(sel.anchorNode, sel.anchorOffset);
  }
  if (hit) openBubble(hit); else closeBubble();
});

// keep the keyboard and the caret where they are while using the bubble and the button
bubble.addEventListener('mousedown', (e) => e.preventDefault());
bubble.addEventListener('pointerdown', (e) => { if (document.activeElement === editor) e.preventDefault(); });
document.addEventListener('pointerdown', (e) => {
  if (!bubble.hidden && !bubble.contains(e.target) && !editor.contains(e.target)) closeBubble();
});
window.addEventListener('resize', placeBubble);
if (window.visualViewport) window.visualViewport.addEventListener('resize', placeBubble);

btn.addEventListener('mousedown', (e) => e.preventDefault());
btn.addEventListener('click', () => {
  editor.blur();
  openPanel();
});
sheet.querySelectorAll('[data-proof-close]').forEach((el) => el.addEventListener('click', closePanel));
$('#proofNext').addEventListener('click', showNext);

$('#proofOn').addEventListener('change', (e) => {
  settings.on = e.target.checked; saveSettings();
  applyOnOff();
  fillPanel();
});
$('#proofStyle').addEventListener('change', (e) => {
  settings.style = e.target.checked; saveSettings();
  render();
});
$('#proofDialect').addEventListener('change', async (e) => {
  settings.dialect = e.target.value; saveSettings();
  if (linter) {
    try { await linter.setDialect(Dialect[settings.dialect]); } catch (err) {}
  }
  checked.clear(); issues.clear(); render(); schedule(50);
});
$('#proofAI').addEventListener('change', (e) => {
  settings.ai = e.target.checked; saveSettings();
  if (settings.ai && settings.on && canMark) { ensureAI(); checked.clear(); schedule(50); }
  else { stopAI(); render(); }
  fillPanel();
});
$('#proofAIAll').addEventListener('click', () => {
  aiAll = true;
  checked.clear();
  schedule(30);
  closePanel();
  toast('The AI is reading your story. Suggestions appear as it goes.');
});
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2600);
}
$('#proofForget').addEventListener('click', () => {
  ignored.clear();
  if (doc) localStorage.removeItem('quill-ignore-' + doc.id);
  checked.clear(); schedule(50);
  fillPanel();
});

btn.hidden = false;
setStatus(settings.on && canMark ? 'loading' : 'off');
if (!canMark) btn.dataset.state = 'off';
// a document may already be open by the time this file loads
if (window.quillCurrentDoc) startDoc(window.quillCurrentDoc);
// warm up quietly so the first check is quick
if (settings.on && canMark) setTimeout(() => getLinter().then(() => setStatus('ready')).catch(() => {}), 1200);

window.quillProof = { run, issues: () => shown.map((i) => ({ kind: i.kind, problem: i.problem, message: i.message })), ai: () => ({ aiState, aiBusy, queue: aiQueue.length, cache: Array.from(aiCache) }) };
