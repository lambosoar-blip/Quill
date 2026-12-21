// Quill's proofreader in the window.
//  - GECToR runs on the computer itself (no key, no internet) and fixes mistakes:
//    solid violet underlines, a bubble with the fix.
//  - With a free Gemini key, it can also flag clunky sentences and offer smoother
//    versions: dotted violet underlines, a bubble with the alternatives.
// Every suggestion goes through the guards in guards.js first.
import { sentences, worthChecking } from './sentences.js';
import { textMap, rangeFor, positionOf } from './textmap.js';
import { GectorClient } from './gector/client.js';
import { askGemini, BATCH as STYLE_BATCH } from './gemini.js';
import { blockedReason, rewriteAllowed, fixRewrite } from './guards.js';

const SPARK = '\u2726';
const q = (s) => `\u201c${s}\u201d`;
const LOCAL_BATCH = 6;
const GAP = 4500; // between Gemini requests (free plan: about 15 a minute)
const BUSY_WAIT = 60000;
const READYING = 'getting the proofreader ready\u2026';

export class ProofReader {
  constructor(ui) {
    this.ui = ui; // { editor, settings(), message(), modal(), toast(), geminiUrl, fast }
    this.issues = new Map(); // sentence -> [issue]; issue.kind: 'fix' | 'clunky'
    this.checked = new Set(); // sentences GECToR has looked at
    this.styled = new Set(); // sentences Gemini has looked at
    this.baseline = new Set(); // sentences that were there when the file opened
    this.ignored = new Set();
    this.inflight = false;
    this.styleInflight = false;
    this.styleNextOk = 0;
    this.marks = [];
    this.markSig = '';
    this.full = false;
    this.fullTotal = 0;
    this.status = '';
    this.warned = false;
    this.timers = {};
    this.current = null;
    this.map = null;
    this.gector = null;
    this.gectorState = 'idle'; // idle | loading | ready | missing | failed
    this.gap = ui.fast ? 200 : GAP;
    this.busyWait = ui.fast ? 1500 : BUSY_WAIT;
    this.hl = window.Highlight ? new Highlight() : null;
    this.hlStyle = window.Highlight ? new Highlight() : null;
    if (this.hl && CSS.highlights) { CSS.highlights.set('ai', this.hl); CSS.highlights.set('ai-style', this.hlStyle); }
    this.bubble = document.getElementById('bubble');
    this.pill = document.getElementById('aiPill');
    this.button = document.getElementById('aiBtn');
    this.pill.addEventListener('click', () => this.showMenu(this.pill));
    this.button.addEventListener('click', () => this.showMenu(this.button));
    ui.editor.addEventListener('mouseup', (e) => this.mouseUp(e));
    document.addEventListener('mousedown', (e) => {
      if (!this.bubble.hidden && !this.bubble.contains(e.target)) this.closeBubble();
      const menu = document.getElementById('menuPop');
      if (!menu.hidden && !menu.contains(e.target) && e.target !== this.pill && e.target !== this.button) menu.hidden = true;
    }, true);
    document.getElementById('scroller').addEventListener('scroll', () => this.closeBubble());
    window.addEventListener('resize', () => this.closeBubble());
    this.updateButton();
  }

  get settings() { return this.ui.settings(); }
  autoOn() { return this.settings.aiAuto !== false; }
  styleOn() { return !!this.settings.styleOn && !!this.settings.hasKey; }
  on() { return this.autoOn() || this.full; }

  later(name, ms, fn) { clearTimeout(this.timers[name]); this.timers[name] = setTimeout(fn, ms); }
  cancel(name) { clearTimeout(this.timers[name]); }

  // ---- the engine on this computer
  async ensureGector() {
    if (this.gectorState === 'ready') return true;
    if (this.gectorState === 'missing' || this.gectorState === 'failed') return false;
    if (!this.gectorLoading) {
      this.gectorState = 'loading';
      this.setStatus(READYING);
      this.gectorLoading = (async () => {
        const urls = await window.quill.gectorUrls();
        if (!urls) { this.gectorState = 'missing'; return false; }
        this.gector = new GectorClient(urls, new URL('ort/', location.href).href);
        try {
          await this.gector.start();
          this.gectorState = 'ready';
          return true;
        } catch (e) {
          this.gectorState = 'failed';
          this.gectorError = String(e.message || e);
          console.error('proofreader', e);
          return false;
        }
      })();
    }
    const ok = await this.gectorLoading;
    if (this.status === READYING) this.status = '';
    this.updateButton();
    return ok;
  }

  // ---- what's on screen
  updateButton() {
    let title;
    if (this.status) title = `${SPARK} ${this.status}`;
    else if (this.marks.length) title = `${SPARK} ${this.marks.length} suggestion${this.marks.length === 1 ? '' : 's'}`;
    else if (this.gectorState === 'failed' || this.gectorState === 'missing') title = `${SPARK} Proofreader unavailable`;
    else title = SPARK + (this.on() ? ' Proofreader on' : ' Proofreader off');
    this.button.textContent = title;
    this.button.classList.toggle('active', this.on() || this.marks.length > 0);
    this.pill.textContent = title;
    this.pill.hidden = !(this.marks.length || this.status);
  }
  setStatus(text) { this.status = text || ''; this.updateButton(); }

  ignoreKey(s, issue) { return s + '\u0000' + (issue.kind === 'clunky' ? '*clunky*' : issue.problem + '\u0000' + issue.fix); }

  refreshMarks() {
    const map = textMap(this.ui.editor);
    this.map = map;
    const marks = [];
    const present = new Set();
    for (const { start, s } of sentences(map.text)) {
      present.add(s);
      for (const issue of this.issues.get(s) || []) {
        if (this.ignored.has(this.ignoreKey(s, issue))) continue;
        if (issue.kind === 'clunky') {
          if (this.styleOn()) marks.push({ start, len: s.length, s, issue });
          continue;
        }
        const i = issue.at !== undefined && s.slice(issue.at, issue.at + issue.problem.length) === issue.problem ? issue.at : s.indexOf(issue.problem);
        if (i < 0) continue;
        marks.push({ start: start + i, len: issue.problem.length, s, issue });
      }
    }
    for (const s of [...this.issues.keys()]) if (!present.has(s)) this.issues.delete(s);
    marks.sort((a, b) => a.start - b.start || (a.issue.kind === 'clunky') - (b.issue.kind === 'clunky'));
    this.marks = marks;
    // repaint only when the underlines moved, or the page under them changed
    const sig = marks.map((m) => `${m.issue.kind}${m.start}:${m.len}`).join(',');
    let stale = sig !== this.markSig;
    if (!stale && this.hl) {
      for (const h of [this.hl, this.hlStyle]) for (const r of h) if (!r.startContainer.isConnected || !r.endContainer.isConnected) { stale = true; break; }
    }
    if (stale && this.hl) {
      this.hl.clear();
      this.hlStyle.clear();
      for (const m of marks) {
        const r = rangeFor(map, m.start, m.start + m.len);
        if (r) (m.issue.kind === 'clunky' ? this.hlStyle : this.hl).add(r);
      }
    }
    this.markSig = sig;
    this.updateButton();
  }

  // ---- typing
  textChanged() {
    this.closeBubble();
    this.later('refresh', 250, () => this.refreshMarks());
    this.cancel('wake');
    if (this.autoOn() || this.full) this.later('wake', 1500, () => this.wake());
  }

  documentLoaded() {
    this.issues = new Map(); this.checked = new Set(); this.styled = new Set(); this.ignored = new Set(); this.marks = [];
    this.baseline = new Set(sentences(textMap(this.ui.editor).text).map((x) => x.s));
    this.full = false;
    this.closeBubble();
    this.refreshMarks();
  }

  waiting(done) {
    const out = [];
    const seen = new Set();
    for (const { s, finished } of sentences(textMap(this.ui.editor).text)) {
      if (!finished || seen.has(s) || done.has(s)) continue;
      if (!this.full && this.baseline.has(s)) continue;
      if (!worthChecking(s)) continue;
      seen.add(s);
      out.push(s);
    }
    return out;
  }

  // ---- checking
  wake() {
    if (this.on()) this.wakeLocal();
    if (this.styleOn() && this.on()) this.wakeStyle();
  }

  async wakeLocal() {
    if (this.inflight) return;
    const todo = this.waiting(this.checked);
    if (!todo.length) { this.maybeFinish(); return; }
    this.inflight = true;
    if (!(await this.ensureGector())) {
      this.inflight = false;
      if (this.full) {
        this.full = false;
        this.ui.message({ type: 'warning', message: "The proofreader couldn't start",
          detail: this.gectorState === 'missing' ? 'Its files are missing from this copy of Quill. Installing Quill again puts them back.' : `It said: ${this.gectorError || 'unknown problem'}` });
      }
      this.updateButton();
      return;
    }
    const batch = todo.slice(0, LOCAL_BATCH);
    if (this.full) {
      const done = this.fullTotal - todo.length;
      this.setStatus(`Checking\u2026 ${Math.floor(100 * Math.max(0, done) / Math.max(1, this.fullTotal))}%`);
    } else this.setStatus('Checking\u2026');
    let result = null;
    try { result = await this.gector.check(batch); } catch (e) { console.error('proofreader', e); }
    this.inflight = false;
    this.status = '';
    if (!result) { this.setStatus('proofreader hiccup'); this.full = false; return; }
    for (const s of batch) {
      this.checked.add(s);
      const keep = (result[s] || []).filter((issue) => !blockedReason(s, issue)).map((x) => Object.assign({ kind: 'fix' }, x));
      const other = (this.issues.get(s) || []).filter((x) => x.kind !== 'fix');
      if (keep.length || other.length) this.issues.set(s, other.concat(keep)); else this.issues.delete(s);
    }
    this.refreshMarks();
    this.later('local', 30, () => this.wakeLocal());
  }

  async wakeStyle() {
    if (this.styleInflight || !this.styleOn()) return;
    const wait = this.styleNextOk - Date.now();
    if (wait > 0) { this.later('style', wait + 50, () => this.wakeStyle()); return; }
    const todo = this.waiting(this.styled);
    if (!todo.length) { this.maybeFinish(); return; }
    const batch = todo.slice(0, STYLE_BATCH);
    this.styleInflight = true;
    const key = await window.quill.getKey();
    let res;
    try { res = await askGemini(window.quill.httpPost, key, batch, this.settings.geminiModel, this.ui.geminiUrl); } catch (e) { res = { status: 'error', result: String(e) }; }
    this.styleInflight = false;
    const { status, result, model } = res || {};
    this.styleNextOk = Date.now() + (status === 'busy' ? this.busyWait : this.gap);
    if (status === 'ok') {
      if (model && model !== this.settings.geminiModel) window.quill.setSetting('geminiModel', model);
      for (const s of batch) {
        this.styled.add(s);
        const ideas = [];
        for (const it of (result && result[s]) || []) {
          const alts = [...new Set(it.alternatives.map((a) => fixRewrite(s, a)))].filter((a) => rewriteAllowed(s, a));
          if (alts.length) ideas.push({ kind: 'clunky', problem: s, fix: alts[0], alternatives: alts, why: it.why });
        }
        const other = (this.issues.get(s) || []).filter((x) => x.kind !== 'clunky');
        if (ideas.length || other.length) this.issues.set(s, other.concat(ideas.slice(0, 1))); else this.issues.delete(s);
      }
      this.refreshMarks();
      this.later('style', this.gap + 100, () => this.wakeStyle());
      return;
    }
    if (status === 'busy') { this.later('style', this.busyWait + 1000, () => this.wakeStyle()); return; }
    if (status === 'offline') { this.later('style', 30000, () => this.wakeStyle()); this.maybeFinish(true); return; }
    this.maybeFinish(true);
    if (!this.warned) {
      this.warned = true;
      const msg = String(result || '').slice(0, 300);
      this.ui.message({ type: 'warning', message: status === 'badkey' ? "Google didn't accept the AI key" : 'The smoother-sentence ideas had a problem',
        detail: status === 'badkey' ? 'Open Edit \u25B8 AI Proofreader \u25B8 Set Up Free AI Key\u2026 and paste a fresh key.\n\nGoogle said: ' + msg : msg });
    }
  }

  // the whole-document check ends when both parts have nothing left
  maybeFinish(styleGaveUp) {
    if (!this.full || this.inflight || this.styleInflight) return;
    if (this.waiting(this.checked).length) return;
    if (this.styleOn() && !styleGaveUp && this.waiting(this.styled).length) return;
    this.finishFull();
  }

  // ---- whole document
  proofreadAll() {
    this.full = true;
    this.warned = false;
    this.fullTotal = this.waiting(this.checked).length;
    this.cancel('wake');
    if (!this.fullTotal && !(this.styleOn() && this.waiting(this.styled).length)) { this.finishFull(); return; }
    this.wake();
  }

  async finishFull() {
    if (!this.full) return;
    this.full = false;
    this.status = '';
    this.refreshMarks();
    const n = this.marks.length;
    if (n) {
      await this.ui.message({ type: 'info', message: `${n} suggestion${n === 1 ? '' : 's'}`,
        detail: "They're underlined in violet: a solid line for a likely mistake, a dotted line for a sentence that could read more smoothly. Click one to see the suggestion, or press F8 for the next one." });
      this.showNext();
    } else {
      this.ui.message({ type: 'info', message: 'No problems found', detail: 'The proofreader read every sentence and had nothing to flag.' });
    }
  }

  // ---- the suggestion bubble
  markAt(idx) {
    // a word-level fix first, then the whole-sentence idea around it
    return this.marks.find((m) => m.issue.kind !== 'clunky' && m.start <= idx && idx <= m.start + m.len) ||
      this.marks.find((m) => m.start <= idx && idx <= m.start + m.len);
  }

  mouseUp(e) {
    if (e.button !== 0 || e.detail !== 1 || !this.marks.length) return;
    setTimeout(() => {
      const sel = window.getSelection();
      if (!sel.rangeCount || !sel.isCollapsed) return;
      const map = textMap(this.ui.editor);
      this.map = map;
      const mark = this.markAt(positionOf(map, sel.anchorNode, sel.anchorOffset));
      if (mark) this.showBubble(mark);
    }, 120);
  }

  showNext() {
    if (!this.marks.length) { this.ui.toast('No suggestions right now'); return; }
    const map = textMap(this.ui.editor);
    this.map = map;
    const sel = window.getSelection();
    const here = sel.rangeCount ? positionOf(map, sel.anchorNode, sel.anchorOffset) : -1;
    const mark = this.marks.find((m) => m.start > here) || this.marks[0];
    const r = rangeFor(map, mark.start, mark.start);
    if (r) {
      this.ui.editor.focus();
      sel.removeAllRanges();
      sel.addRange(r);
      const el = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
      if (el) el.scrollIntoView({ block: 'center' });
    }
    this.showBubble(mark);
  }

  showBubble(mark) {
    this.closeBubble();
    const map = this.map || textMap(this.ui.editor);
    const range = rangeFor(map, mark.start, mark.start + mark.len);
    if (!range) return;
    this.current = mark;
    const { s, issue } = mark;
    const b = this.bubble;
    b.textContent = '';
    const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; b.appendChild(x); return x; };
    if (issue.kind === 'clunky') {
      el('div', 'head', `${SPARK}  SMOOTHER SENTENCE`);
      el('div', 'why', issue.why || 'This sentence could read more smoothly.');
      issue.alternatives.forEach((alt, k) => {
        const btn = el('button', 'alt', alt);
        btn.title = 'Use this version';
        btn.addEventListener('click', () => this.acceptRewrite(k));
      });
    } else {
      el('div', 'head', `${SPARK}  SUGGESTION`);
      el('div', 'why', issue.why || (issue.fix ? `Try ${q(issue.fix)} instead of ${q(issue.problem)}.` : `Remove ${q(issue.problem)}.`));
      const at = issue.at !== undefined && s.slice(issue.at, issue.at + issue.problem.length) === issue.problem ? issue.at : s.indexOf(issue.problem);
      const fixed = (at >= 0 ? s.slice(0, at) + issue.fix + s.slice(at + issue.problem.length) : s).split(/\s+/).filter(Boolean).join(' ');
      el('div', 'whole', fixed);
      const accept = el('button', 'pill', issue.fix ? issue.fix : `Remove ${q(issue.problem)}`);
      accept.addEventListener('click', () => this.acceptFix());
    }
    el('hr');
    const ignore = el('button', 'plain', 'Ignore');
    ignore.addEventListener('click', () => this.ignoreIssue());
    b.hidden = false;
    const rect = range.getClientRects()[0] || range.getBoundingClientRect();
    const bw = b.offsetWidth, bh = b.offsetHeight;
    const x = Math.min(Math.max(8, rect.left + Math.min(rect.width, 200) / 2 - bw / 2), window.innerWidth - bw - 8);
    let y = rect.bottom + 8;
    if (y + bh > window.innerHeight - 8) y = Math.max(8, rect.top - bh - 8);
    b.style.left = x + 'px';
    b.style.top = y + 'px';
  }

  closeBubble() { if (this.bubble && !this.bubble.hidden) this.bubble.hidden = true; }

  replaceRange(start, len, text) {
    const range = rangeFor(textMap(this.ui.editor), start, start + len);
    if (!range) return false;
    const sel = window.getSelection();
    this.ui.editor.focus();
    sel.removeAllRanges();
    sel.addRange(range);
    if (text) document.execCommand('insertText', false, text);
    else document.execCommand('delete', false);
    return true;
  }

  acceptFix() {
    const mark = this.current;
    this.closeBubble();
    if (!mark) return;
    const text = textMap(this.ui.editor).text;
    let { start, len } = mark;
    const { s, issue } = mark;
    if (text.slice(start, start + len) !== issue.problem) { this.refreshMarks(); return; }
    const fix = issue.fix;
    if (!fix) { // deleting words: don't leave a double space behind
      if (start + len < text.length && text[start + len] === ' ' && (start === 0 || ' \n'.includes(text[start - 1]))) len += 1;
      else if (start > 0 && text[start - 1] === ' ') { start -= 1; len += 1; }
    }
    const sentenceStart = mark.start - (issue.at !== undefined ? issue.at : s.indexOf(issue.problem));
    let rest = (this.issues.get(s) || []).filter((x) => x !== issue && x.kind === 'fix');
    if (!this.replaceRange(start, len, fix)) return;
    // the corrected sentence counts as checked; keep its other fixes where they still apply
    const delta = fix.length - len;
    const edited = start - sentenceStart;
    for (const x of sentences(textMap(this.ui.editor).text)) {
      if (x.start <= start && start <= x.end) {
        this.checked.add(x.s);
        rest = rest.map((r) => Object.assign({}, r, r.at !== undefined && r.at > edited ? { at: r.at + delta } : {}))
          .filter((r) => x.s.includes(r.problem));
        if (rest.length) this.issues.set(x.s, rest);
        break;
      }
    }
    this.current = null;
    this.refreshMarks();
  }

  acceptRewrite(k) {
    const mark = this.current;
    this.closeBubble();
    if (!mark) return;
    const alt = mark.issue.alternatives[k];
    const text = textMap(this.ui.editor).text;
    if (text.slice(mark.start, mark.start + mark.len) !== mark.s) { this.refreshMarks(); return; }
    if (!this.replaceRange(mark.start, mark.len, alt)) return;
    this.styled.add(alt);
    this.current = null;
    this.refreshMarks();
  }

  ignoreIssue() {
    const mark = this.current;
    if (!mark) return;
    this.ignored.add(this.ignoreKey(mark.s, mark.issue));
    this.closeBubble();
    this.current = null;
    this.refreshMarks();
  }

  // ---- the little menu on the proofreader button
  showMenu(anchor) {
    const menu = document.getElementById('menuPop');
    if (!menu.hidden) { menu.hidden = true; return; }
    menu.textContent = '';
    const item = (label, fn, { checked, off, key } = {}) => {
      const d = document.createElement('div');
      d.className = 'mi' + (checked ? ' checked' : '') + (off ? ' off' : '');
      d.textContent = label;
      if (key) { const k = document.createElement('span'); k.className = 'key'; k.textContent = key; d.appendChild(k); }
      d.addEventListener('click', () => { menu.hidden = true; fn(); });
      menu.appendChild(d);
    };
    item('Check Sentences as I Type', () => this.toggleAuto(), { checked: this.autoOn() });
    item('Suggest Smoother Sentences', () => this.toggleStyle(), { checked: this.styleOn() });
    item('Proofread Whole Document', () => this.proofreadAll(), { key: 'F7' });
    item('Next Suggestion', () => this.showNext(), { off: !this.marks.length, key: 'F8' });
    menu.appendChild(document.createElement('hr'));
    item('Set Up Free AI Key\u2026', () => this.setUpKey());
    menu.hidden = false;
    const r = anchor.getBoundingClientRect();
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
    menu.style.top = (r.bottom + h + 4 < window.innerHeight ? r.bottom + 4 : r.top - h - 4) + 'px';
  }

  async toggleAuto() {
    const now = !this.autoOn();
    await window.quill.setSetting('aiAuto', now);
    this.status = '';
    this.updateButton();
    if (now) this.wake();
  }

  async toggleStyle() {
    const now = !this.settings.styleOn;
    if (now && !this.settings.hasKey) {
      const go = await this.ui.message({ type: 'info', message: 'Smoother sentences need a free key',
        detail: 'Quill checks mistakes on your computer. To also get ideas for clunky sentences, it sends finished sentences to Google\u2019s free Gemini AI, which needs a free key from Google.',
        buttons: ['Set Up the Key', 'Cancel'], defaultId: 0, cancelId: 1 });
      if (go !== 0) { window.quill.setSetting('styleOn', false); return; }
      if (!(await this.setUpKey())) window.quill.setSetting('styleOn', false);
      return;
    }
    await window.quill.setSetting('styleOn', now);
    this.warned = false;
    this.refreshMarks();
    if (now) this.later('wake', 300, () => this.wake());
  }

  settingsChanged() {
    this.refreshMarks();
    if (this.on() && !this.inflight) this.later('wake', 300, () => this.wake());
  }

  // The key dialog. Resolves true if a key was saved.
  async setUpKey() {
    const current = await window.quill.getKey();
    const key = await this.ui.modal({
      title: 'Set up smoother-sentence ideas',
      html: '<p>Quill finds mistakes on your computer by itself. For ideas on clunky sentences it sends the sentences you finish to Google\u2019s free Gemini AI. ' +
        'That needs a free key from Google (about a minute):</p>' +
        '<ol><li>Click \u201cGet a Free Key\u201d and sign in with your Google account.</li>' +
        '<li>Click \u201cCreate API key\u201d, then copy it.</li><li>Paste it below and click Save.</li></ol>',
      field: { placeholder: 'Paste your key here (it starts with AIza\u2026)', value: current || '' },
      note: 'The page is aistudio.google.com/apikey if you\u2019d rather open it on another device. On the free plan Google may use the text it checks to improve its products.',
      buttons: [
        { label: 'Get a Free Key\u2026', left: true, keepOpen: true, click: () => window.quill.openKeyPage() },
        { label: 'Cancel', value: null },
        { label: 'Save', primary: true, value: 'field' },
      ],
    });
    const clean = String(key || '').replace(/\s+/g, '');
    if (!clean) return false;
    await window.quill.setKey(clean);
    await window.quill.setSetting('styleOn', true);
    this.warned = false;
    this.testKey(clean);
    return true;
  }

  async testKey(key) {
    this.setStatus('testing the key\u2026');
    const sample = 'The letter, which had been written by her by hand at night, was read by him slowly in the morning.';
    let res;
    try { res = await askGemini(window.quill.httpPost, key, [sample], this.settings.geminiModel, this.ui.geminiUrl); } catch (e) { res = { status: 'error', result: String(e) }; }
    this.status = '';
    this.updateButton();
    const { status, result, model } = res || {};
    if (status === 'ok') {
      if (model) window.quill.setSetting('geminiModel', model);
      const found = ((result && result[sample]) || [])[0];
      const eg = found ? `\n\nAs a test, it read \u201c${sample}\u201d and suggested: \u201c${found.alternatives[0]}\u201d` : '';
      this.ui.message({ type: 'info', message: 'Smoother-sentence ideas are ready', detail: 'Your key works.' + eg });
    } else if (status === 'badkey') {
      this.ui.message({ type: 'warning', message: "Google didn't accept that key", detail: 'Copy the key again from aistudio.google.com/apikey and paste it into Edit \u25B8 AI Proofreader \u25B8 Set Up Free AI Key\u2026\n\nGoogle said: ' + String(result).slice(0, 300) });
    } else if (status === 'offline') {
      this.ui.message({ type: 'warning', message: "Couldn't reach Google", detail: 'Check the internet connection, then try Set Up Free AI Key\u2026 again.\n\n' + String(result).slice(0, 300) });
    } else if (status === 'busy') {
      this.ui.message({ type: 'info', message: 'Smoother-sentence ideas are ready', detail: 'Your key was accepted (Google asked Quill to slow down for a minute).' });
    } else {
      this.ui.message({ type: 'warning', message: "The AI test didn't work", detail: String(result).slice(0, 400) });
    }
  }
}
