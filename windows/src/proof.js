// Quill's AI proofreader in the window: violet underlines, the suggestion bubble and
// the set-up dialog. The talking to Gemini happens in the main process (gemini.js),
// so the window never waits on the network.
import { sentences, worthChecking } from './sentences.js';
import { textMap, rangeFor, positionOf } from './textmap.js';

const SPARK = '\u2726';
const q = (s) => `\u201c${s}\u201d`;

export class ProofReader {
  constructor(ui) {
    this.ui = ui; // { editor, settings(), message(), modal(), toast(), setAuto(), markDirty() }
    this.issues = new Map(); // sentence -> [{ problem, fix, why }]
    this.checked = new Set(); // sentences the AI has already looked at
    this.baseline = new Set(); // sentences that were there when the file opened
    this.ignored = new Set(); // sentence + '\u0000' + problem
    this.inflight = new Set();
    this.marks = []; // [{ start, len, s, issue }]
    this.markSig = '';
    this.full = false;
    this.fullTotal = 0;
    this.status = '';
    this.warned = false;
    this.timers = {};
    this.current = null;
    this.map = null;
    this.highlight = window.Highlight ? new Highlight() : null;
    if (this.highlight && CSS.highlights) CSS.highlights.set('ai', this.highlight);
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
  autoOn() { return !!this.settings.aiAuto; }
  on() { return this.autoOn() || this.full; }

  later(name, ms, fn) {
    clearTimeout(this.timers[name]);
    this.timers[name] = setTimeout(fn, ms);
  }
  cancel(name) { clearTimeout(this.timers[name]); }

  // ---- what's on screen
  updateButton() {
    let title;
    if (this.status) title = `${SPARK} ${this.status}`;
    else if (this.marks.length) title = `${SPARK} ${this.marks.length} suggestion${this.marks.length === 1 ? '' : 's'}`;
    else title = SPARK + (this.on() ? ' AI Proofread' : ' AI Proofread: Off');
    this.button.textContent = title;
    this.button.classList.toggle('active', this.on() || this.marks.length > 0);
    this.pill.textContent = title;
    this.pill.hidden = !(this.on() || this.marks.length || this.status);
  }
  setStatus(text) { this.status = text || ''; this.updateButton(); }

  refreshMarks() {
    const map = textMap(this.ui.editor);
    this.map = map;
    const marks = [];
    const present = new Set();
    for (const { start, s } of sentences(map.text)) {
      present.add(s);
      for (const issue of this.issues.get(s) || []) {
        if (this.ignored.has(s + '\u0000' + issue.problem)) continue;
        const i = s.indexOf(issue.problem);
        if (i < 0) continue;
        marks.push({ start: start + i, len: issue.problem.length, s, issue });
      }
    }
    for (const s of [...this.issues.keys()]) if (!present.has(s)) this.issues.delete(s);
    this.marks = marks;
    // repaint only when the underlines moved, or the page under them changed
    const sig = marks.map((m) => m.start + ':' + m.len).join(',');
    let stale = sig !== this.markSig;
    if (!stale && this.highlight) {
      for (const r of this.highlight) { if (!r.startContainer.isConnected || !r.endContainer.isConnected) { stale = true; break; } }
    }
    if (stale && this.highlight) {
      this.highlight.clear();
      for (const m of marks) { const r = rangeFor(map, m.start, m.start + m.len); if (r) this.highlight.add(r); }
    }
    this.markSig = sig;
    this.updateButton();
  }

  // ---- typing
  textChanged() {
    this.closeBubble();
    this.later('refresh', 250, () => this.refreshMarks());
    this.cancel('wake');
    if (this.on()) this.later('wake', 1500, () => this.wake());
  }

  documentLoaded() {
    this.issues = new Map(); this.checked = new Set(); this.ignored = new Set(); this.marks = [];
    this.baseline = new Set(sentences(textMap(this.ui.editor).text).map((x) => x.s));
    this.full = false;
    this.closeBubble();
    this.refreshMarks();
  }

  waiting() {
    const out = [];
    const seen = new Set();
    for (const { s, finished } of sentences(textMap(this.ui.editor).text)) {
      if (!finished || seen.has(s) || this.checked.has(s) || this.inflight.has(s)) continue;
      if (!this.full && this.baseline.has(s)) continue;
      if (!worthChecking(s)) continue;
      seen.add(s);
      out.push(s);
    }
    return out;
  }

  // ---- asking the AI
  async wake() {
    if (!this.on() || this.inflight.size) return;
    if (!this.settings.hasKey) {
      this.full = false;
      this.setStatus('needs a free key');
      return;
    }
    const todo = this.waiting();
    if (!todo.length) {
      if (this.full) this.finishFull();
      return;
    }
    const batch = todo.slice(0, this.full ? this.settings.fullBatch : this.settings.autoBatch);
    batch.forEach((s) => this.inflight.add(s));
    if (this.full) {
      const done = this.fullTotal - todo.length;
      this.setStatus(`Checking\u2026 ${Math.floor(100 * Math.max(0, done) / Math.max(1, this.fullTotal))}%`);
    } else this.setStatus('Checking\u2026');
    let res;
    try { res = await window.quill.aiAsk(batch, this.settings.geminiModel); } catch (e) { res = { status: 'error', result: String(e) }; }
    batch.forEach((s) => this.inflight.delete(s));
    this.gotAnswer(res);
  }

  gotAnswer(res) {
    const { status, result, model } = res || {};
    this.status = '';
    if (status === 'ok') {
      if (model && model !== this.settings.geminiModel) window.quill.setSetting('geminiModel', model);
      for (const [s, found] of Object.entries(result || {})) {
        this.checked.add(s);
        if (found && found.length) this.issues.set(s, found);
      }
      this.refreshMarks();
      this.later('wake', this.settings.gap + 100, () => this.wake());
      return;
    }
    if (status === 'busy') {
      this.setStatus('resting a minute (free limit)');
      this.later('wake', this.settings.busyWait + 1000, () => this.wake());
      return;
    }
    this.full = false;
    if (status === 'offline') {
      this.setStatus('offline');
      this.later('wake', 30000, () => this.wake());
      return;
    }
    this.setStatus(status === 'badkey' ? "key isn't working" : 'AI hiccup');
    if (!this.warned) {
      this.warned = true;
      const msg = String(result || '').slice(0, 400);
      if (status === 'badkey') {
        this.ui.message({ type: 'warning', message: "Google didn't accept the AI key",
          detail: 'Open Edit \u25B8 AI Proofreader \u25B8 Set Up Free AI Key\u2026 and paste a fresh key.\n\nGoogle said: ' + msg.slice(0, 300) });
      } else {
        this.ui.message({ type: 'warning', message: 'The AI proofreader had a problem', detail: msg });
      }
    }
  }

  // ---- whole document
  async proofreadAll() {
    if (!this.settings.hasKey && !(await this.setUpKey())) return;
    this.full = true;
    this.warned = false;
    this.fullTotal = this.waiting().length;
    if (!this.fullTotal) {
      this.finishFull();
      return;
    }
    this.cancel('wake');
    this.wake();
  }

  async finishFull() {
    this.full = false;
    this.status = '';
    this.refreshMarks();
    const n = this.marks.length;
    if (n) {
      await this.ui.message({ type: 'info', message: `${n} AI suggestion${n === 1 ? '' : 's'}`,
        detail: "They're underlined in violet. Click one to see what the AI suggests, or press F8 for the next suggestion." });
      this.showNext();
    } else {
      this.ui.message({ type: 'info', message: 'No problems found', detail: 'The AI read every sentence and had nothing to flag.' });
    }
  }

  // ---- the suggestion bubble
  mouseUp(e) {
    if (e.button !== 0 || e.detail !== 1 || !this.marks.length) return;
    // open it once the click is over, and only for a click, not a drag
    setTimeout(() => {
      const sel = window.getSelection();
      if (!sel.rangeCount || !sel.isCollapsed) return;
      const map = textMap(this.ui.editor);
      this.map = map;
      const idx = positionOf(map, sel.anchorNode, sel.anchorOffset);
      const mark = this.marks.find((m) => m.start <= idx && idx <= m.start + m.len);
      if (mark) this.showBubble(mark);
    }, 120);
  }

  showNext() {
    if (!this.marks.length) {
      this.ui.toast('No AI suggestions right now');
      return;
    }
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
    el('div', 'head', `${SPARK}  AI SUGGESTION`);
    el('div', 'why', issue.why || (issue.fix ? `Try ${q(issue.fix)} instead of ${q(issue.problem)}.` : `Remove ${q(issue.problem)}.`));
    const i = s.indexOf(issue.problem);
    const fixed = (i >= 0 ? s.slice(0, i) + issue.fix + s.slice(i + issue.problem.length) : s).split(/\s+/).filter(Boolean).join(' ');
    el('div', 'whole', fixed);
    const accept = el('button', 'pill', issue.fix ? issue.fix : `Remove ${q(issue.problem)}`);
    accept.addEventListener('click', () => this.acceptFix());
    el('hr');
    const ignore = el('button', 'plain', 'Ignore');
    ignore.addEventListener('click', () => this.ignoreIssue());
    b.hidden = false;
    const rect = range.getClientRects()[0] || range.getBoundingClientRect();
    const bw = b.offsetWidth, bh = b.offsetHeight;
    let x = Math.min(Math.max(8, rect.left + rect.width / 2 - bw / 2), window.innerWidth - bw - 8);
    let y = rect.bottom + 8;
    if (y + bh > window.innerHeight - 8) y = Math.max(8, rect.top - bh - 8);
    b.style.left = x + 'px';
    b.style.top = y + 'px';
  }

  closeBubble() {
    if (this.bubble && !this.bubble.hidden) this.bubble.hidden = true;
  }

  acceptFix() {
    const mark = this.current;
    this.closeBubble();
    if (!mark) return;
    const map = textMap(this.ui.editor);
    const text = map.text;
    let { start, len } = mark;
    const { s, issue } = mark;
    if (text.slice(start, start + len) !== issue.problem) { this.refreshMarks(); return; }
    const fix = issue.fix;
    if (!fix) { // deleting words: don't leave a double space behind
      if (start + len < text.length && text[start + len] === ' ' && (start === 0 || ' \n'.includes(text[start - 1]))) len += 1;
      else if (start > 0 && text[start - 1] === ' ') { start -= 1; len += 1; }
    }
    const range = rangeFor(map, start, start + len);
    if (!range) return;
    let rest = (this.issues.get(s) || []).filter((x) => x !== issue);
    const sel = window.getSelection();
    this.ui.editor.focus();
    sel.removeAllRanges();
    sel.addRange(range);
    if (fix) document.execCommand('insertText', false, fix);
    else document.execCommand('delete', false);
    // the corrected sentence counts as checked; keep its other suggestions
    for (const x of sentences(textMap(this.ui.editor).text)) {
      if (x.start <= start && start <= x.end) {
        this.checked.add(x.s);
        rest = rest.filter((r) => x.s.includes(r.problem));
        if (rest.length) this.issues.set(x.s, rest);
        break;
      }
    }
    this.current = null;
    this.refreshMarks();
  }

  ignoreIssue() {
    const mark = this.current;
    if (!mark) return;
    this.ignored.add(mark.s + '\u0000' + mark.issue.problem);
    this.closeBubble();
    this.current = null;
    this.refreshMarks();
  }

  // ---- the little menu on the AI button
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

  // ---- turning it on, and the key
  async toggleAuto() {
    if (!this.autoOn() && !this.settings.hasKey) {
      if (!(await this.setUpKey())) return;
    }
    const now = !this.autoOn();
    await window.quill.setSetting('aiAuto', now);
    this.status = '';
    this.warned = false;
    this.updateButton();
    if (now) this.wake();
  }

  settingsChanged() {
    this.updateButton();
    if (this.on() && !this.inflight.size) this.later('wake', 300, () => this.wake());
  }

  // The set-up dialog. Resolves true if a key was saved.
  async setUpKey() {
    const current = await window.quill.aiGetKey();
    const key = await this.ui.modal({
      title: 'Set up the AI proofreader',
      html: '<p>Quill sends each sentence you finish to Google\u2019s free Gemini AI, which checks it and sends back suggestions. ' +
        'This needs a free key from Google (about a minute):</p>' +
        '<ol><li>Click \u201cGet a Free Key\u201d and sign in with your Google account.</li>' +
        '<li>Click \u201cCreate API key\u201d, then copy it.</li><li>Paste it below and click Save.</li></ol>',
      field: { placeholder: 'Paste your key here (it starts with AIza\u2026)', value: current || '' },
      note: 'The page is aistudio.google.com/apikey if you\u2019d rather open it on another device. ' +
        'On the free plan Google may use the text it checks to improve its products.',
      buttons: [
        { label: 'Get a Free Key\u2026', left: true, keepOpen: true, click: () => window.quill.openKeyPage() },
        { label: 'Cancel', value: null },
        { label: 'Save', primary: true, value: 'field' },
      ],
    });
    const clean = String(key || '').replace(/\s+/g, '');
    if (!clean) return false;
    await window.quill.aiSetKey(clean);
    this.status = '';
    this.warned = false;
    this.updateButton();
    this.testKey();
    return true;
  }

  async testKey() {
    this.setStatus('testing the key\u2026');
    const sample = 'Their was a cat sleeping on the the windowsill.';
    let res;
    try { res = await window.quill.aiAsk([sample], this.settings.geminiModel); } catch (e) { res = { status: 'error', result: String(e) }; }
    this.status = '';
    this.updateButton();
    const { status, result, model } = res || {};
    if (status === 'ok') {
      if (model) window.quill.setSetting('geminiModel', model);
      const found = (result && result[sample]) || [];
      const eg = found.length ? `\n\nAs a test, it read \u201c${sample}\u201d and suggested: ` +
        found.map((x) => `${q(x.problem)} \u2192 ${x.fix ? q(x.fix) : 'remove'}`).join('; ') : '';
      this.ui.message({ type: 'info', message: 'The AI proofreader is ready', detail: 'Your key works.' + eg });
    } else if (status === 'badkey') {
      this.ui.message({ type: 'warning', message: "Google didn't accept that key",
        detail: 'Copy the key again from aistudio.google.com/apikey and paste it into Edit \u25B8 AI Proofreader \u25B8 Set Up Free AI Key\u2026\n\nGoogle said: ' + String(result).slice(0, 300) });
    } else if (status === 'offline') {
      this.ui.message({ type: 'warning', message: "Couldn't reach Google", detail: 'Check the internet connection, then try Set Up Free AI Key\u2026 again.\n\n' + String(result).slice(0, 300) });
    } else if (status === 'busy') {
      this.ui.message({ type: 'info', message: 'The AI proofreader is ready', detail: 'Your key was accepted (Google asked Quill to slow down for a minute).' });
    } else {
      this.ui.message({ type: 'warning', message: "The AI test didn't work", detail: String(result).slice(0, 400) });
    }
  }
}
