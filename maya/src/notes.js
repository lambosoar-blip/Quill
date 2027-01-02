// The notes: coloured cards, as in Maya OS (maya-os/shell/apps.js, stickies.json: text, colour, at). Each has an id here, so that they
// can be kept in step with Maya OS (step.js, through `step` at the end). They are not the things she remembers: she gets them only when the user asks.
export const COLOURS = ['#f3e3a1', '#cfe3b4', '#bfe0e2', '#f0c9bd', '#dccdeb'];
export const MOST = 5000;

// What the user has to have said, now or in answer to her, before she may even have the tool for notes.
export const ABOUT_NOTES = /\bnot(e|es|ed|er|ez)\b|\bm[ée]mos?\b|post-?its?\b|\bstick(y|ies)\b|pense-b[êe]te|\bnaoty\b|\b(jot|write|put) (it|this|that|them|these) down\b/i;
// "Note: call the plumber" is kept by the app itself, without asking anybody.
export const asNote = text => /^\s*note\s*[:：]\s*(\S[\s\S]*)$/i.exec(text)?.[1].trim() || '';

export const noteTools = [{
  name: 'notes', description: 'The user\u2019s own notes, on coloured cards. Only when the user asks for it. They are not the things you remember about the user.',
  parameters: { type: 'OBJECT', properties: {
    do: { type: 'STRING', enum: ['list', 'add', 'change', 'remove'] },
    note: { type: 'STRING', description: 'For change and remove: words from the note that is meant.' },
    text: { type: 'STRING', description: 'For add and change: the whole new text.' }
  }, required: ['do'] }
}];

const uuid = () => crypto.randomUUID();

// keep(act): writes, and tells the user when there is no room. changed(): the number of notes may be different.
// wrote(): something here has changed. removed(id): the user took a note away.
export async function createNotes({ store, wall, gone, keep, changed, wrote = () => {}, removed = () => {} }) {
  let all = (await store.all('notes')).sort((a, b) => b.made - a.made || (a.id < b.id ? -1 : 1));
  let late = 0, waiting = null, stale = false;
  const save = note => { wrote(); return keep(() => store.put('notes', { ...note })); };
  const typing = () => (wall.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA' ? document.activeElement.closest('.note-card')?.dataset.id : '');
  const flush = () => { clearTimeout(late); late = 0; if (waiting) { const note = waiting; waiting = null; save(note); } };
  const soon = note => { if (waiting && waiting !== note) flush(); waiting = note; clearTimeout(late); late = setTimeout(flush, 600); };
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

  const find = words => {
    const w = String(words || '').toLowerCase().split(/\s+/).filter(Boolean);
    return w.length ? all.filter(n => w.every(x => n.text.toLowerCase().includes(x))) : [];
  };
  function add(text = '') {
    const note = { id: uuid(), text: String(text).slice(0, MOST), colour: all.length ? (all[0].colour + 1) % COLOURS.length : 0, made: Math.max(Date.now(), (all[0]?.made || 0) + 1), at: Date.now() };
    all.unshift(note); if (note.text) save(note);
    draw(); changed();
    return note;
  }
  function change(id, text) { const note = all.find(n => n.id === id); if (!note) return false; flush(); note.text = String(text).slice(0, MOST); note.at = Date.now(); save(note); draw(); return true; }
  function remove(id) {
    const i = all.findIndex(n => n.id === id);
    if (i < 0) return null;
    if (waiting === all[i]) { clearTimeout(late); late = 0; waiting = null; }
    const [note] = all.splice(i, 1);
    keep(() => store.delete('notes', id)); removed(id); draw(); changed();
    return note;
  }
  function bringBack(note) { if (all.some(n => n.id === note.id)) return; all.push(note); all.sort((a, b) => b.made - a.made); save(note); draw(); changed(); }

  function node(tag, name, text) { const e = document.createElement(tag); e.className = name; if (text) e.textContent = text; return e; }
  function press(text, name, act) { const b = node('button', name, text); b.type = 'button'; b.addEventListener('click', act); return b; }
  const fit = area => { area.style.height = 'auto'; area.style.height = `${Math.max(74, area.scrollHeight)}px`; };
  function draw(focus) {
    stale = false; wall.replaceChildren();
    if (!all.length) wall.append(node('p', 'empty', 'No notes yet. Write one here, or say “Note: call the plumber” in the conversation.'));
    for (const note of all) {
      const card = node('div', 'note-card'), area = node('textarea', ''), foot = node('div', 'note-foot');
      card.style.background = COLOURS[note.colour] || COLOURS[0]; card.dataset.id = note.id;
      area.value = note.text; area.placeholder = 'Write here'; area.maxLength = MOST; area.setAttribute('aria-label', 'Note');
      area.addEventListener('input', () => { note.text = area.value; note.at = Date.now(); fit(area); soon(note); });
      area.addEventListener('blur', () => { if (waiting === note) flush(); if (stale) setTimeout(() => { if (stale && !typing()) draw(); }, 50); });
      COLOURS.forEach((colour, i) => {
        const dot = press('', 'note-dot', () => { note.colour = i; note.at = Date.now(); card.style.background = colour; if (note.text) save(note); mark(); });
        dot.style.setProperty('--dot', colour); dot.setAttribute('aria-label', `Colour ${i + 1}`); foot.append(dot);
      });
      const mark = () => foot.querySelectorAll('.note-dot').forEach((dot, i) => dot.setAttribute('aria-pressed', String(i === note.colour)));
      mark();
      foot.append(press('Remove', 'note-remove', () => {
        const was = remove(note.id);
        gone.replaceChildren();
        if (was?.text.trim()) gone.append('Removed. ', press('Bring it back', 'text-button', () => { gone.replaceChildren(); bringBack(was); }));
      }));
      card.append(area, foot); wall.append(card);
      if (wall.offsetParent) fit(area);
      if (focus === note) area.focus();
    }
  }
  draw();
  return {
    all: () => all.filter(n => n.text.trim()), find, add, change, remove, bringBack, flush,
    write() { gone.replaceChildren(); const empty = all.find(n => !n.text.trim()), note = empty || add(); draw(note); },
    show() { gone.replaceChildren(); draw(); },
    // Cards that were opened and never written on are not kept.
    hide() { flush(); const before = all.length; all = all.filter(n => n.text.trim() || (keep(() => store.delete('notes', n.id)), removed(n.id), false)); if (all.length !== before) changed(); },
    // From a backup: what is missing is added, and a note that is different here stays beside it. Nothing is taken away.
    take(list) {
      let added = 0;
      for (const n of list) {
        if (typeof n?.text !== 'string' || !n.text.trim()) continue;
        const note = { id: typeof n.id === 'string' ? n.id : uuid(), text: n.text.slice(0, MOST), colour: COLOURS[n.colour] ? n.colour : 0, made: Number(n.made) || Date.now(), at: Number(n.at) || Date.now() };
        if (all.some(m => m.text === note.text)) continue;
        if (all.some(m => m.id === note.id)) note.id = uuid();
        all.push(note); save(note); added++;
      }
      all.sort((a, b) => b.made - a.made); draw(); changed();
      return added;
    },
    // For step.js: what another device says goes in here. A note that is being written on is left alone, and the wall too meanwhile.
    step: {
      list: async () => ({ items: all.map(n => ({ l: n.id, m: `${n.at}`, empty: !n.text.trim(), busy: waiting === n })) }), id: l => l,
      async read(l) { const n = all.find(x => x.id === l); return n && { body: JSON.stringify([n.text, n.colour]), words: n.text.trim(), title: n.text.trim().slice(0, 40), at: n.at, made: n.made }; },
      held: l => typing() === l,
      async write(l, x, info) {
        if (l && typing() === l) return 'hold';
        l ||= info.id && !all.some(n => n.id === info.id) ? info.id : null;
        const [text, colour] = JSON.parse(x.body), old = all.find(n => n.id === l), note = { id: l || uuid(), text: String(text), colour: COLOURS[colour] ? colour : 0, made: Number(x.made) || old?.made || Date.now(), at: Number(x.at) || Date.now() };
        await store.put('notes', note);
        all = [...all.filter(n => n.id !== note.id), note].sort((a, b) => b.made - a.made || (a.id < b.id ? -1 : 1));
        if (typing()) stale = true; else draw();
        changed();
        return { l: note.id, m: `${note.at}`, body: JSON.stringify([note.text, note.colour]), words: note.text.trim() };
      },
      async remove(l) {
        if (typing() === l) return 'hold';
        await store.delete('notes', l); all = all.filter(n => n.id !== l);
        if (typing()) stale = true; else draw();
        changed(); return true;
      },
      async same(a, b) { const [x, c] = JSON.parse(a.body), [y, d] = JSON.parse(b.body); return x.trim() === y.trim() ? (c === d ? true : 'newest') : false; }
    },
    forget() { clearTimeout(late); waiting = null; all = []; draw(); changed(); }
  };
}
