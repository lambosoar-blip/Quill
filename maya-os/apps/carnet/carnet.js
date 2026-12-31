'use strict';
// The page of Carnet. What it shows and changes is the one list in ../../shell/carnet.js; nothing is kept here but what is on the screen.
const OS = parent.OS, C = OS.contacts, $ = i => document.getElementById(i), all = (s, r = document) => [...r.querySelectorAll(s)];
const list = $('list'), search = $('search'), editor = $('editor'), ask = $('ask');
let sel = null, editId = null, shown = [], photo = '', before = '', warned = '', fixing = null, trouble = '', mine = false;

const tell = (t, fix, word, wrong) => { $('msg').textContent = t; fixing = fix || null; $('fix').hidden = !fix; $('fix').textContent = word || 'Undo'; $('say').classList.toggle('wrong', !!wrong) };
const done = (bad, t, fix) => { if (!bad) return tell(t, fix); tell('Not saved: ' + bad, () => done(C.again(), t, fix), 'Try again', true) };
const change = f => { mine = true; try { return f() } finally { mine = false } };
const find = id => C.get(id), call = c => C.called(c), editing = () => !editor.hidden;
const first = n => n.trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0)).join('').toUpperCase();
const face = (box, c) => { if (c.photo) { const i = document.createElement('img'); i.alt = ''; i.src = c.photo; box.replaceChildren(i) } else box.textContent = first(c.name) };
const span = (k, t) => { const s = document.createElement('span'); s.className = k; if (t) s.textContent = t; return s };
const button = (t, k, act) => { const b = document.createElement('button'); b.type = 'button'; b.className = k; b.textContent = t; b.addEventListener('click', act); return b };

// ---------------------------------------------------------------- the list and the card
const mails = c => {   // with mail on, a click offers a letter in Pli; else it copies the address
  const box = $('d-email'); if (!c.emails.length) { box.textContent = 'None'; return }
  box.replaceChildren(...c.emails.map(e => { const d = document.createElement('div'), on = OS.mail && OS.mail.on(), b = button(e, 'mail', () => {
    if (!on) return tell(C.copy(e)); const had = d.querySelector('.offer'); all('.offer', box).forEach(x => x.remove()); if (had) return;
    const o = document.createElement('div'); o.className = 'offer'; o.append(button('Write to ' + call(c) + ' in Pli', 'pli', () => OS.mail.write([e])), button('Copy the address', '', () => { o.remove(); tell(C.copy(e)) })); d.append(o); o.firstChild.focus() });
    b.title = on ? 'Write to this address, or copy it' : 'Copy this address'; d.append(b); return d }));
};
const row = c => { const li = document.createElement('li'), on = c.id === sel, a = span('av'), x = span('tx'); li.className = 'row' + (on ? ' on' : ''); li.setAttribute('role', 'option'); li.setAttribute('aria-selected', on); li.dataset.id = c.id; face(a, c); x.append(span('nm', c.name), span('rs', c.phones[0] || c.emails[0] || 'No phone or email')); li.append(a, x); return li };
const render = () => {
  const q = search.value.trim(), n = C.list().length, w = k => k + (k === 1 ? ' contact' : ' contacts'); shown = C.list(q);
  if (!editing() && !shown.some(c => c.id === sel)) sel = shown[0] ? shown[0].id : null;
  list.replaceChildren(...shown.map(row)); if (!shown.length) { const li = document.createElement('li'); li.className = 'none'; li.textContent = q ? 'Nobody here matches “' + q + '”.' : 'Your list is empty.'; list.append(li) }
  const c = find(sel); $('detail').hidden = !c || editing(); $('empty').hidden = !!c || editing(); $('empty').textContent = trouble || (q ? 'No contact is open.' : 'Press New to add your first contact, or tell Maya, such as “add Rasoa, 034 12 455 78”.');
  if (c) { const set = (i, v) => { $(i).textContent = v || 'None' }; face($('d-av'), c); set('d-name', c.name); $('d-sub').textContent = c.short && c.short !== c.name ? 'Called ' + c.short : ''; set('d-phone', c.phones.join('\n')); mails(c); set('d-addr', c.addr); set('d-notes', c.notes) }
  $('count').textContent = q ? shown.length + ' of ' + w(n) : w(n); $('s-count').textContent = n;
  all('.tool [data-cmd=edit],.tool [data-cmd=delete]').forEach(b => { b.disabled = editing() || !c });
};
const show = () => { const r = list.querySelector('.row.on'); if (r) r.scrollIntoView({ block: 'nearest' }) };
const select = id => { sel = id; render(); show() };
const pick = id => { const c = find(id); if (!c) return render(); if (!C.match(c, search.value)) search.value = ''; select(c.id) };
const move = d => { if (!shown.length) return; const i = shown.findIndex(c => c.id === sel); select(shown[i < 0 ? 0 : Math.max(0, Math.min(shown.length - 1, i + d))].id) };

// ---------------------------------------------------------------- questions
const hush = () => { ask.hidden = true; $('ask-b').replaceChildren() };
const question = (t, answers) => { $('ask-t').textContent = t; $('ask-b').replaceChildren(...answers.map(([word, does, hard]) => { const b = button(word, hard ? 'hard' : '', () => { hush(); does() }); b.style.marginLeft = '8px'; return b })); ask.hidden = false; $('pane').scrollTop = 0; $('ask-b').lastChild.focus() };

// ---------------------------------------------------------------- writing a card
const line = (box, v, kind) => { const w = document.createElement('div'), i = document.createElement('input'), b = button('−', 'rm', () => { w.remove(); if (!box.children.length) line(box, '', kind) }); w.className = 'line'; i.className = 'in'; i.type = kind === 'email' ? 'email' : 'tel'; i.autocomplete = 'off'; i.spellcheck = false; i.value = v || ''; i.setAttribute('aria-label', kind === 'email' ? 'Email' : 'Phone number'); b.title = 'Remove this line'; b.setAttribute('aria-label', 'Remove this line'); w.append(i, b); box.append(w); return i };
const lines = i => all('input', $(i)).map(x => x.value.trim()).filter(Boolean);
const typed = () => { const f = editor.elements; return JSON.stringify([f.name.value.trim(), f.short.value.trim(), lines('emails'), lines('phones'), f.addr.value.trim(), f.notes.value.trim(), photo]) };
const preview = () => { const a = $('ph-av'); if (photo) face(a, { photo, name: '' }); else a.textContent = '+'; $('photo-pick').textContent = photo ? 'Change the photo' : 'Choose a photo'; $('photo-off').hidden = !photo };
const edit = c => {
  hush(); const f = editor.elements; editId = c ? c.id : null; f.name.value = c ? c.name : ''; f.short.value = c ? c.short : ''; f.addr.value = c ? c.addr : ''; f.notes.value = c ? c.notes : ''; photo = c ? c.photo : '';
  for (const [i, v, k] of [['emails', c ? c.emails : [], 'email'], ['phones', c ? c.phones : [], 'phone']]) { $(i).replaceChildren(); (v.length ? v : ['']).forEach(x => line($(i), x, k)) }
  $('ed-title').textContent = c ? 'Edit ' + call(c) : 'New contact'; $('err').textContent = ''; all('.bad', editor).forEach(x => x.classList.remove('bad')); warned = ''; $('keep').textContent = 'Save'; $('picks').hidden = true; preview(); editor.hidden = false; before = typed(); render(); $('pane').scrollTop = 0; f.name.focus();
};
const close = () => { editor.hidden = true; editId = null; render() };
const leave = then => {
  if (!editing()) { hush(); then(); return } if (typed() === before) { hush(); close(); then(); return }
  question('You have changes that aren’t saved.', [['Discard them', () => { close(); then() }], ['Keep editing', () => editor.elements.name.focus()], ['Save', () => { if (keep()) then() }]]);
};
const wrong = (t, box) => { $('err').textContent = t; if (box) { box.classList.add('bad'); box.focus() } return false };
const keep = () => {
  const f = editor.elements, name = f.name.value.trim(); all('.bad', editor).forEach(x => x.classList.remove('bad')); $('err').textContent = '';
  if (!name) return wrong('Write a name first.', f.name);
  const odd = all('input', $('emails')).find(x => x.value.trim() && !C.isMail(x.value.trim())); if (odd) return wrong('This doesn’t look like an email address.', odd);
  const v = { id: editId && find(editId) ? editId : '', name, short: f.short.value.trim(), emails: [...new Set(lines('emails'))], phones: lines('phones'), addr: f.addr.value.trim(), notes: f.notes.value.trim(), photo }, twin = C.twin(v, editId);
  if (twin && warned !== typed()) { warned = typed(); $('keep').textContent = 'Save anyway'; return wrong(C.flat(twin.name) === C.flat(name) ? 'There is already a ' + twin.name + '.' : twin.name + ' already has this email.') }
  const r = change(() => C.put(v)); if (!r.person) return wrong('Not saved: ' + r.bad);
  editor.hidden = true; editId = null; done(r.bad, call(r.person) + ' is saved.'); pick(r.person.id); return true;
};
const back = () => { const r = change(() => C.back()); if (!r) { tell('There’s nothing to bring back.'); return } done(r.bad, call(r.person) + ' is back.'); pick(r.person.id) };
const remove = c => { const i = shown.findIndex(x => x.id === c.id), n = shown[i + 1] || shown[i - 1], r = change(() => C.remove(c.id)); sel = n ? n.id : null; done(r.bad, r.person ? call(c) + ' is deleted.' : 'It was gone already.', r.person ? back : null); render() };

// ---------------------------------------------------------------- a photo, from the user's own files
const shrink = src => new Promise((yes, no) => { const i = new Image(); i.onload = () => { try { const r = Math.min(1, 200 / Math.max(i.width, i.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(i.width * r)); c.height = Math.max(1, Math.round(i.height * r)); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); yes(c.toDataURL('image/jpeg', .85)) } catch (e) { no(e) } }; i.onerror = no; i.src = src });
const take = async path => {
  const at = editor.elements.name, m = /\.(jpe?g|png|webp|gif|bmp)$/i.exec(path), b = m && OS.ask('bytes', [path]); if (!b) { wrong('That picture can’t be read. JPEG, PNG, WebP and GIF work.'); return }
  try { const u = await shrink('data:image/' + m[1].toLowerCase().replace('jpg', 'jpeg') + ';base64,' + b); if (!editing()) return; photo = u; $('err').textContent = ''; $('picks').hidden = true; preview(); at.focus() } catch (e) { wrong('That picture can’t be read.') }
};
const picks = path => {
  const r = OS.ask('list', [path]), box = $('picks'), p = document.createElement('p'); box.hidden = false; p.textContent = r.path ? 'My files / ' + r.path.split('/').join(' / ') : 'My files';
  const files = r.files.filter(f => f.kind === 'folder' && f.path !== 'Maya' && f.path !== 'Bin' || f.kind === 'picture').slice(0, 300);
  box.replaceChildren(p, ...(r.path ? [button('← Back', '', () => picks(r.path.split('/').slice(0, -1).join('/')))] : []), ...files.map(f => button((f.kind === 'folder' ? '▸ ' : '') + f.name, '', () => f.kind === 'folder' ? picks(f.path) : take(f.path))));
  if (!files.length) { const n = document.createElement('p'); n.textContent = 'No pictures in this folder.'; box.append(n) } box.scrollTop = 0; box.querySelector('button').focus();
};
const choose = () => { if ($('picks').hidden) picks('Pictures'); else $('picks').hidden = true };
$('photo-btn').addEventListener('click', choose); $('photo-pick').addEventListener('click', choose); $('photo-off').addEventListener('click', () => { photo = ''; preview() });

// ---------------------------------------------------------------- menus, keys, settings
const settings = on => { $('settings').hidden = !on; $('contacts').hidden = on; if (!on) render() };
const act = {
  new: () => leave(() => { if (trouble && !C.ready()) return tell(trouble, null, '', true); edit(null) }), edit: () => { const c = find(sel); if (c && !editing()) edit(c) },
  delete: () => { const c = find(sel); if (c && !editing()) question('Delete ' + c.name + '?', [['Delete', () => remove(c), true], ['Keep', () => {}]]) },
  undo: () => { if (!editing()) { hush(); back() } }, find: () => { search.focus(); search.select() }, next: () => leave(() => move(1)), prev: () => leave(() => move(-1)), settings: () => leave(() => settings(true))
};
const menus = () => { all('.dd').forEach(d => { d.hidden = true }); all('.mi').forEach(b => b.setAttribute('aria-expanded', 'false')) };
search.addEventListener('input', render);
list.addEventListener('click', e => { const r = e.target.closest('.row'); if (r && !(editing() && r.dataset.id === editId)) leave(() => select(r.dataset.id)) });
list.addEventListener('dblclick', e => { const r = e.target.closest('.row'); if (r && !editing() && ask.hidden) { select(r.dataset.id); act.edit() } });
$('add-email').addEventListener('click', () => line($('emails'), '', 'email').focus()); $('add-phone').addEventListener('click', () => line($('phones'), '', 'phone').focus());
all('.mi').forEach(b => b.addEventListener('click', () => { const d = $(b.dataset.menu), open = d.hidden; menus(); d.hidden = !open; b.setAttribute('aria-expanded', open) }));
document.addEventListener('click', e => { const t = e.target.closest('[data-cmd]'); if (t) { menus(); act[t.dataset.cmd](); return } if (!e.target.closest('.mi')) menus() });
$('fix').addEventListener('click', () => { const f = fixing; if (f && !editing()) f() });
editor.addEventListener('submit', e => { e.preventDefault(); hush(); keep() }); $('cancel').addEventListener('click', () => leave(() => {}));
$('to-list').addEventListener('click', () => settings(false));
const looks = () => { $('pref-init').checked = C.setting('faces'); $('pref-google').checked = C.setting('google'); list.classList.toggle('noinit', !C.setting('faces')) };
$('pref-init').addEventListener('change', () => { C.set('faces', $('pref-init').checked); looks() }); $('pref-google').addEventListener('change', () => { C.set('google', $('pref-google').checked); looks() });
document.addEventListener('keydown', e => {
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), on = e.target.tagName || '', typing = /INPUT|TEXTAREA|SELECT/.test(on);
  if (!$('settings').hidden) { if (k === 'escape') settings(false); return }
  if (k === 'escape') { if (all('.dd').some(d => !d.hidden)) menus(); else if (!ask.hidden) hush(); else if (!$('picks').hidden && editing()) $('picks').hidden = true; else if (editing()) leave(() => {}); else if (search.value) { search.value = ''; render() } return }
  if (mod) { if (e.shiftKey || e.altKey) return; if (k === 'n') { e.preventDefault(); act.new() } else if (k === 'e') { e.preventDefault(); act.edit() } else if (k === 'f') { e.preventDefault(); act.find() } else if (k === 'z' && !typing) { e.preventDefault(); act.undo() } return }
  if (typing || editing() || !ask.hidden || on === 'BUTTON' && k === 'enter') return;
  if (k === 'delete') { e.preventDefault(); act.delete() } else if (k === 'arrowdown') { e.preventDefault(); move(1) } else if (k === 'arrowup') { e.preventDefault(); move(-1) } else if (k === 'enter') act.edit();
});

// ---------------------------------------------------------------- for Maya, and for the list when somebody else changed it
C.heard(() => { if (mine) return; if (editing() && editId && !find(editId)) { editId = null; warned = ''; $('ed-title').textContent = 'New contact' } render() });
window.Carnet = {
  // Being shown: people of the Carnet that was made in Easel come over, when there is one.
  shown() { const r = C.open(); trouble = r.trouble; looks(); if (r.came) tell(r.came + (r.came === 1 ? ' contact' : ' contacts') + ' came over from the Carnet you made in Easel. It is still among your apps, as it was.'); if (r.trouble) tell(r.trouble, null, '', true); render(); show() },
  pick(id) { settings(false); leave(() => pick(id)) }, find(q) { settings(false); leave(() => { search.value = q; render(); show() }) },
  now() { return editing() || !$('settings').hidden ? '' : sel || '' },
  leave() { if (editing() && typed() !== before && editor.elements.name.value.trim()) { warned = typed(); keep() } }   // the computer is being switched off: what was typed is saved rather than lost
};
Carnet.shown();
