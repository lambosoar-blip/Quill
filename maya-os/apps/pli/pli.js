'use strict';
// The page of Pli: the list, one letter at a time, and the letters that wait for Send. Everything comes from and goes to
// ../../shell/pli.js. A letter from outside is built here from a tree of known tags (mail.py made it), never from its own HTML.
const OS = parent.OS, M = OS.mail, C = OS.contacts, $ = i => document.getElementById(i), all = (s, r = document) => [...r.querySelectorAll(s)];
const rows = $('rows'), desk = $('desk'), q = $('q');
const STAYS = 'It stays here until you press Send', OWN = 'You are writing this one yourself. Maya doesn’t read it.', UNSURE = 'Google gave no answer, so it may have gone already. Look among your sent letters before you send it again.';
const el = (tag, k, t) => { const e = document.createElement(tag); if (k) e.className = k; if (t != null) e.textContent = t; return e };
const button = (t, k, act) => { const b = el('button', k, t); b.type = 'button'; b.addEventListener('click', act); return b };
const icon = (d, k = 'ic') => { const n = 'http://www.w3.org/2000/svg', s = document.createElementNS(n, 'svg'), p = document.createElementNS(n, 'path'); s.setAttribute('viewBox', '0 0 20 20'); s.setAttribute('class', k); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); s.append(p); return s };
const SEEN = 'M3 8.5V17h14V8.5M3 8.5 10 3l7 5.5-7 4.5z', ENV = 'M3 4h14v12H3zM3 4l3 6h8l3-6', ANSWER = 'M8 5 3 10l5 5M3 10h8a6 6 0 0 1 6 6', BIN = 'M4 6h12M8 6V3h4v3M5.500 6l1 11h7l1-11', FILE = 'M5 2h7l4 4v12H5zM12 2v4h4', DOT = 'M11.500 5H3v11h14V9.500M3 5.500l7 5.500 4-3.100M18 4.500a2 2 0 1 1-4 0 2 2 0 0 1 4 0z';
let inbox = [], more = '', words = '', found = null, at = '', letter = null, key = '', busy = '', turn = 0, still = '', picks = null, last = '';   // still: open, and marked unread again; picks: the letters chosen for marking

/* ---------- short messages and questions ---------- */
let late = 0;
const toast = (t, buttons, ms, small) => { clearTimeout(late); $('tt').textContent = t; if (small) $('tt').append(el('small', '', small)); $('tb').replaceChildren(...(buttons || []).map(([w, f]) => { const b = button(w, '', () => { $('toast').hidden = true; if (f) f() }); b.style.marginLeft = '12px'; return b })); $('toast').hidden = false; if (ms !== 0) late = setTimeout(() => { $('toast').hidden = true }, ms || (buttons ? 9000 : 5000)) };
const go = n => { all('[data-screen]').forEach(s => { s.hidden = s.dataset.screen !== n }); $('toast').hidden = true; if (n === 'Settings') settings(); if (n === 'Letters') draw() };
const screen = () => all('[data-screen]').find(s => !s.hidden).dataset.screen;

/* ---------- the list ---------- */
const lists = () => found ? [inbox, found.list] : [inbox], one = id => lists().flat().find(r => r.id === id);
const fresh_ = id => { const r = one(id); return r ? r.fresh : letter && letter.id === id && !!letter.fresh };
const mark = (ids, no) => { ids = ids.filter(i => fresh_(i) !== no); if (!ids.length) return; M.mark(ids, no, bad => { if (bad) toast(bad) }); if (no && ids.includes(at)) toast('It counts as unread until you open it again.') };
const marked = (ids, no) => { lists().forEach(l => l.forEach(r => { if (ids.includes(r.id)) r.fresh = no })); if (letter && ids.includes(letter.id)) letter.fresh = no; if (ids.includes(at)) still = no ? at : ''; if (screen() === 'Letters') draw() };
const pick = (id, e) => { const l = all('.row.mail', rows).map(r => r.dataset.l), a = l.indexOf(last || at), b = l.indexOf(id); if (!picks) picks = new Set(); if (e && e.shiftKey && a >= 0 && b >= 0) l.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(i => picks.add(i)); else if (picks.has(id)) picks.delete(id); else picks.add(id); last = id; draw() };
const unpick = () => { picks = null; last = ''; draw() };
const press = (id, e) => { if (picks || e.ctrlKey || e.metaKey || e.shiftKey) { e.preventDefault(); pick(id, e) } else open(id) };
/* a small menu, for a right click or a tap with two fingers */
let menu = null;
const shutMenu = () => { if (menu) menu.remove(); menu = null };
const choices = (x, y, l) => {
  shutMenu(); menu = el('div', 'menu'); menu.setAttribute('role', 'menu'); l.forEach(([t, f]) => { const b = button(t, '', () => { shutMenu(); f() }); b.setAttribute('role', 'menuitem'); menu.append(b) }); document.body.append(menu);
  menu.style.left = Math.max(6, Math.min(x, innerWidth - menu.offsetWidth - 6)) + 'px'; menu.style.top = Math.max(6, Math.min(y, innerHeight - menu.offsetHeight - 6)) + 'px'; menu.firstChild.focus();
};
const about = (e, id) => {
  e.preventDefault(); const many = picks && picks.has(id) && picks.size > 1 ? [...picks] : null, x = e.clientX || e.target.getBoundingClientRect().left + 30, y = e.clientY || e.target.getBoundingClientRect().bottom;
  choices(x, y, many ? [['Mark ' + many.length + ' letters as read', () => { mark(many, false); unpick() }], ['Mark ' + many.length + ' letters as unread', () => { mark(many, true); unpick() }]] : [['Open', () => open(id)], fresh_(id) ? ['Mark as read', () => mark([id], false)] : ['Mark as unread', () => mark([id], true)], ...(picks ? [] : [['Choose several', () => pick(id)]])]);
};
document.addEventListener('mousedown', e => { if (menu && !menu.contains(e.target)) shutMenu() }, true); addEventListener('blur', shutMenu); addEventListener('resize', shutMenu); rows.addEventListener('scroll', shutMenu);
document.addEventListener('keydown', e => { if (!menu) { if (e.key === 'Escape' && picks && $('toast').hidden) { e.stopPropagation(); unpick() } return } const l = all('button', menu), i = l.indexOf(document.activeElement); if (e.key === 'Escape') shutMenu(); else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') l[(i + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length].focus(); else return; e.preventDefault(); e.stopPropagation() }, true);
$('p-read').addEventListener('click', () => { mark([...picks], false); unpick() }); $('p-unread').addEventListener('click', () => { mark([...picks], true); unpick() }); $('p-all').addEventListener('click', () => { all('.row.mail', rows).forEach(r => picks.add(r.dataset.l)); draw() }); $('p-end').addEventListener('click', unpick);

const day = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return Math.round((new Date().setHours(0, 0, 0, 0) - d) / 864e5) };
const clock = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const when = t => { const n = day(t), d = new Date(t); return n < 1 ? clock(t) : n < 7 ? d.toLocaleDateString('en-GB', { weekday: 'short' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : '2-digit' }) };
const whenLong = t => { const n = day(t), d = new Date(t); return (n < 1 ? 'today' : n < 2 ? 'yesterday' : n < 7 ? d.toLocaleDateString('en-GB', { weekday: 'long' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })) + ' at ' + clock(t) };
const calls = p => { const c = M.knows(p.addr); return c ? c.name : p.name || p.addr };
const title = r => r.sent ? 'To ' + (r.to || []).map(calls).slice(0, 2).join(', ') : r.name || r.addr || 'Nobody';
const row = (id, name, time, sub, k, act) => { const b = button('', 'row ' + k, act); b.dataset.l = id; b.append(el('b', '', name), el('time', '', time), el('span', '', sub || 'No subject')); b.append(icon(SEEN, 'seen')); if (/\bread\b/.test(k)) b.title = 'Maya has read this'; return b };
const group = (t, l) => { if (!l.length) return null; const s = el('section', 'group'); s.append(el('h2', '', t), ...l); return s };
const drafts = () => Object.entries(M.kept().drafts).sort((a, b) => b[1].at - a[1].at);
const draw = () => {
  const k = M.kept(), l = found ? found.list : inbox, waits = found ? [] : drafts(), away = new Set(waits.map(([w]) => w.slice(2)));
  const mail = r => { const b = row(r.id, title(r), when(r.at), r.subject, 'mail ' + (r.id === at ? 'on ' : '') + (r.fresh ? 'new ' : '') + (picks && picks.has(r.id) ? 'picked ' : '') + (k.read[r.id] ? 'read' : ''), e => press(r.id, e)); if (picks) b.setAttribute('aria-pressed', picks.has(r.id)); if (!r.sent) b.addEventListener('contextmenu', e => about(e, r.id)); return b }, rest = l.filter(r => !away.has(r.id)), of = (a, b) => rest.filter(r => day(r.at) >= a && day(r.at) < b).map(mail);
  rows.replaceChildren(...[group('Waiting for your Send', waits.map(([w, d]) => d.row ? row(d.row.id, title(d.row), when(d.row.at), d.row.subject, (d.row.id === at ? 'on ' : '') + (fresh_(d.row.id) ? 'new ' : '') + (k.read[d.row.id] ? 'read' : ''), () => open(d.row.id)) : row(w, 'To ' + (d.to.map(a => calls({ addr: a })).join(', ') || 'nobody yet'), when(d.at), d.subject, '', () => write(w)))), ...(found ? [group('', rest.map(mail))] : [group('Today', of(-9, 1)), group('Yesterday', of(1, 2)), group('Earlier this week', of(2, 7)), group('Earlier', of(7, 1e9))])].filter(Boolean));
  if (found) all('h2', rows).forEach(h => h.remove());
  rows.classList.toggle('picking', !!picks); $('picks').hidden = !picks; if (picks) { $('picked').textContent = picks.size + ' chosen'; $('p-read').disabled = $('p-unread').disabled = !picks.size } const b = desk.querySelector('.act.mark'); if (b && letter) label(b, fresh_(letter.id));
  if (more && (!found || found.page)) rows.append(button(busy === 'more' ? 'One moment…' : 'Show more', 'btn more', older));
  if (!rows.children.length) rows.append(el('p', 'found', busy ? 'One moment…' : found ? '' : 'No letters here.'));
};
const label = (b, no) => { const t = no ? 'Mark read' : 'Mark unread'; b.title = no ? 'Mark as read' : 'Mark as unread'; b.setAttribute('aria-label', b.title); b.replaceChildren(icon(no ? SEEN : DOT), el('span', '', t)) };   // the button on the open letter
const trouble = t => { $('trouble').textContent = t || ''; $('trouble').hidden = !t };
const load = () => { if (busy === 'inbox') return; busy = 'inbox'; $('again').classList.add('turn'); if (!inbox.length) draw(); M.look('', '', r => { busy = ''; $('again').classList.remove('turn'); trouble(r.problem); if (r.list) { inbox = r.list; if (!found) more = r.page } draw() }) };
const older = () => { if (busy) return; busy = 'more'; draw(); const mine = turn; M.look(words, more, r => { busy = ''; if (mine !== turn) return; if (r.list) { const l = found ? found.list : inbox, had = new Set(l.map(x => x.id)); l.push(...r.list.filter(x => !had.has(x.id))); more = r.page; if (found) found.page = r.page } else trouble(r.problem); draw() }) };
let soon = 0;
const search = now => {
  clearTimeout(soon); const v = q.value.trim(); if (v === words) return; picks = null; const mine = ++turn; words = v;
  if (!v) { found = null; more = ''; $('found').hidden = true; load(); draw(); return }
  soon = setTimeout(() => { $('found').hidden = false; $('found').textContent = 'Looking…'; M.look(v, '', r => { if (mine !== turn) return; trouble(r.list ? '' : r.problem); found = r.list ? r : { list: [], page: '' }; more = found.page; const n = found.list.length; $('found').textContent = r.list ? n ? n + (r.page ? ' or more' : '') + (n === 1 ? ' letter' : ' letters') + ' with “' + v + '”' : 'No letter has “' + v + '” in it' : ''; draw() }) }, now ? 0 : 500);
};

/* ---------- one letter ---------- */
const KNOWN = new Set('p div span br b strong i em u s small big sub sup a ul ol li dl dt dd table thead tbody tfoot tr td th caption blockquote pre code h1 h2 h3 h4 h5 h6 hr img center font'.split(' '));
const build = (e, l, far) => {   // [tag, what is known of it, what is in it]
  if (typeof e === 'string') return document.createTextNode(e); const [tag, o, inside] = e; if (!KNOWN.has(tag)) return document.createTextNode('');
  if (tag === 'img') {
    const u = o.d || (o.g != null ? l.near[o.g] : o.f != null && far ? far[o.f] : ''); if (!/^data:image\/(png|jpeg|gif|webp);base64,/.test(u || '')) return o.alt ? el('span', 'nopic', o.alt) : document.createTextNode('');
    const i = el('img'); i.alt = o.alt || ''; i.src = u; dress(i, o.s); return i;
  }
  const n = document.createElement(tag === 'center' ? 'div' : tag === 'font' ? 'span' : tag); if (tag === 'center') n.style.textAlign = 'center'; dress(n, o.s); if (o.colspan) n.colSpan = o.colspan; if (o.rowspan) n.rowSpan = o.rowspan; if (o.pad != null) n.dataset.pad = o.pad;
  if (o.a) { n.tabIndex = 0; n.dataset.a = o.a; n.setAttribute('role', 'link') } for (const x of inside) n.append(build(x, l, far)); if (o.pad) all('td,th', n).forEach(c => { if (!c.style.padding) c.style.padding = Math.min(o.pad, 40) + 'px' }); return n;
};
const dress = (n, s) => { for (const k in s || {}) n.style.setProperty(k, s[k]) };
const host = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch (e) { return '' } };
const follow = u => {   // a click in a letter shows where it leads, and only then may open it
  if (/^mailto:/i.test(u)) { let a = ''; try { a = decodeURIComponent(u.slice(7).split('?')[0]) } catch (e) {} if (M.isMail(a)) toast('Write to ' + a + '?', [['Write', () => compose({ to: [a] })], ['No']], 12000); return }
  const h = host(u); if (h) toast('This leads to ' + h + '. Open it in Web?', [['Open', () => M.web(u)], ['Copy the address', () => M.copy(u)], ['No']], 20000, u.length > 260 ? u.slice(0, 260) + '…' : u);
};
const size = n => n < 1000 ? n + ' B' : n < 1e6 ? Math.round(n / 1000) + ' KB' : (n / 1e6).toFixed(1) + ' MB';
const show = (l, far) => {
  const k = M.kept(), read = k.read[l.id], a = el('article', 'letter on' + (read ? ' read' : '')), sheet = el('div', 'sheet'), inn = el('div', 'in'), dkey = 'r:' + l.id;
  const shut = el('div', 'shut'); shut.append(icon(ENV), el('span', '', 'Maya hasn’t read this letter'), button('Let Maya read it', 'let', () => maya(l, 'Maya read this because you pressed “Let Maya read it”')));
  const note = el('div', 'note'); note.append(el('p', 'said', read ? read.said : ''), el('p', 'why', read ? read.why : '')); if (!l.sent) sheet.append(shut, note); else inn.style.borderRadius = '3px';
  const acts = el('div', 'acts'), act = (d, t, f) => { const b = button('', 'act', f); b.title = t; b.setAttribute('aria-label', t); b.append(icon(d), el('span', '', t)); return b };
  if (!l.sent) acts.append(act(ANSWER, 'Answer', () => { if (!M.kept().drafts[dkey]) M.answer(l, { text: M.sign() ? '\n\n' + M.sign() : '', by: OWN, note: elsewhere(l) }); show(l, far); draw(); const w = desk.querySelector('.ans textarea'); w.focus(); w.setSelectionRange(0, 0); w.closest('.ans').scrollIntoView({ block: 'end' }) }));
  if (!l.sent) { const b = act(DOT, 'Mark unread', () => mark([l.id], !fresh_(l.id))); b.classList.add('mark'); label(b, still === l.id); acts.append(b) }
  acts.append(act(BIN, 'Bin', () => bin(l))); inn.append(acts, el('h2', '', l.subject || 'No subject'));
  const from = el('p', 'from'); from.append(el('b', '', l.sent ? 'You' : l.name || l.addr), ' ' + (l.name || l.sent ? l.addr : '') + ', ' + whenLong(l.at)); if (!l.known && !l.sent && M.isMail(l.addr)) from.append(button('Keep in Carnet', 'keepit', e => { const r = C.put({ name: l.name || l.addr, emails: [l.addr] }); toast(r.bad ? 'Not saved: ' + r.bad : calls(l) + ' is in Carnet now.'); if (!r.bad) e.target.remove() })); inn.append(from);
  const others = l.to.concat(l.cc).filter(p => p.addr.toLowerCase() !== M.state().who.toLowerCase()); if (others.length) inn.append(el('p', 'tos', (l.sent ? 'To ' : 'Also to ') + others.slice(0, 12).map(calls).join(', ') + (others.length > 12 ? ' and ' + (others.length - 12) + ' more' : '')));
  if (l.odd) inn.append(el('p', 'odd', 'This says it is from ' + l.odd + ', but it is not the address that you have in Carnet.'));
  if (l.far.length && !far) { const f = el('p', 'far'); f.append(el('span', '', l.far.length + (l.far.length === 1 ? ' picture is' : ' pictures are') + ' kept on other sites. Loading them can tell the sender that you opened this.'), button('Show them', '', () => pictures(l))); inn.append(f) }
  const body = el('div', 'body' + (l.tree[2].every(x => x[0] === 'p' || x[0] === 'blockquote') ? ' plain' : '')); body.append(build(l.tree, l, far)); if (!l.words && !body.querySelector('img,.nopic')) body.textContent = 'There are no words in this letter.'; inn.append(body);
  body.addEventListener('click', e => { const t = e.target.closest('[data-a]'); if (t) follow(t.dataset.a) }); body.addEventListener('keydown', e => { const t = e.key === 'Enter' && e.target.closest('[data-a]'); if (t) follow(t.dataset.a) });
  if (l.files.length) { const c = el('div', 'clips'); l.files.forEach(f => { const b = button('', 'clip', () => { if (b.disabled) return; b.disabled = true; const s = b.lastChild, t = s.textContent; s.textContent = 'Fetching…'; M.file(l.id, f.n, r => { b.disabled = false; s.textContent = t; if (r.problem) toast(r.problem) }) }); b.title = 'Fetch it to Downloads and open it'; b.append(icon(FILE), el('span', '', f.name + ', ' + size(f.size))); c.append(b) }); inn.append(c) }
  sheet.append(inn); a.append(sheet); const d = M.kept().drafts[dkey]; key = d ? dkey : ''; if (d) { a.classList.add('has'); a.append(answer(l, d, dkey)) }
  if (!l.sent) { const t = el('div', 'talk'); if (M.mayTell()) { t.append(el('span', '', 'Say to Maya')); for (const w of ['What does this letter want from me?', 'Is this letter genuine?', 'Answer this letter with a yes']) t.append(button('“' + w + '”', 'say', () => { if (!M.say(w)) toast('Maya is still answering. Try again in a moment.') })) } t.append(button('More from ' + (l.known || l.name ? l.name.split(/\s+/)[0] : l.addr), 'btn', () => { q.value = 'from:' + l.addr; search(true) })); a.append(t) }
  desk.replaceChildren(a); all('textarea', desk).forEach(grow);
};
const elsewhere = l => l.reply.length && l.reply[0].addr.toLowerCase() !== l.addr.toLowerCase() ? 'This answer goes to ' + l.reply[0].addr + ', another address than the letter came from.' : '';
const open = (id, end, keep) => {   // keep: it was marked unread while it was open, and only moves to another window
  if (key && key !== 'r:' + id) empty(key);
  if (screen() !== 'Letters') go('Letters'); $('toast').hidden = true; at = id; letter = null; key = ''; still = keep ? id : ''; const r = (found ? found.list : inbox).find(x => x.id === id); draw(); const on = rows.querySelector('.row.on'); if (on) on.scrollIntoView({ block: 'nearest' }); desk.replaceChildren(el('p', 'wait', 'One moment…')); desk.scrollTop = 0;
  M.letter(id, l => {
    if (at !== id) return; if (l.problem) { desk.replaceChildren(el('p', 'wait', l.problem)); return } letter = l; if (r) l.fresh = r.fresh; show(l); if (l.far.length && M.kept().pictures) pictures(l); if (end) { const w = desk.querySelector('.ans'); if (w) w.scrollIntoView({ block: 'end' }) }
    if (still === id) l.fresh = true; else if (l.fresh || !r) M.opened(id)
  });
};
const pictures = l => { const b = desk.querySelector('.far button'); if (b) { b.disabled = true; b.textContent = 'One moment…' } M.far(l.id, r => { if (letter !== l) return; if (r.pictures) { const s = desk.scrollTop; flush(); show(l, r.pictures); desk.scrollTop = s } else toast(r.problem) }) };
const maya = (l, why) => { const a = desk.querySelector('.letter'), s = a.querySelector('.said'); s.textContent = 'Maya is reading…'; a.querySelector('.why').textContent = why; a.classList.add('read', 'unfold'); desk.scrollTop = 0; M.read(l.id, why, r => { if (letter !== l) return; if (r.problem) { s.textContent = r.problem; a.querySelector('.why').textContent = 'She has not read it.' } else s.textContent = r.said; draw() }) };
const leaveList = id => { const f = l => l.filter(x => x.id !== id), l = found ? found.list : inbox, i = l.findIndex(x => x.id === id), n = l[i + 1] || l[i - 1]; inbox = f(inbox); if (found) found.list = f(found.list); at = ''; letter = null; key = ''; if (n) open(n.id); else { desk.replaceChildren(el('p', 'wait', 'Choose a letter on the left.')); draw() } };
const bin = l => { flush(); const b = desk.querySelector('.acts'); if (b) b.style.visibility = 'hidden'; const r = (found ? found.list : inbox).find(x => x.id === l.id), oops = x => typeof x === 'string' ? x : x && x.problem; M.bin(l.id, false, x => { if (oops(x)) { if (b) b.style.visibility = ''; return toast(oops(x)) } leaveList(l.id); toast('The letter from ' + calls(l) + ' is in Gmail’s bin.', [['Undo', () => M.bin(l.id, true, y => { if (oops(y)) return toast(oops(y)); if (r) { inbox.push(r); inbox.sort((c, d) => d.at - c.at) } open(l.id) })]]) }) };

/* ---------- letters that wait for Send ---------- */
let writing = 0, dirty = '';
const flush = () => { clearTimeout(writing); if (!dirty) return ''; dirty = ''; return M.save() };
const touch = (k, rest) => { dirty = k; clearTimeout(writing); writing = setTimeout(() => { const bad = flush(); if (bad) rest.textContent = bad }, 400) };
const grow = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px' };
const call = d => { const n = d.to.map(a => calls({ addr: a }))[0]; return n ? 'Send to ' + (M.isMail(n) ? n : n.split(/\s+/)[0]) + (d.to.length + d.cc.length > 1 ? ' and ' + (d.to.length + d.cc.length - 1) + ' more' : '') : 'Send' };
const sent = new Set();
const send = (e, k, b, rest, fields, then) => {   // only a real press of the user's comes this far
  if (!e.isTrusted || sent.has(k)) return; const bad = flush(); if (bad) { rest.textContent = bad; return } sent.add(k); b.disabled = true; fields.forEach(f => { f.readOnly = true }); rest.textContent = 'Sending…';
  M.send(k, r => { sent.delete(k); fields.forEach(f => { f.readOnly = false }); if (r.sent) return then(); b.disabled = false; rest.textContent = r.unsure ? UNSURE : 'Not sent: ' + r.problem; if (r.unsure) b.textContent = 'Send again'; draw() });
};
const discard = (k, then) => { const d = M.kept().drafts[k]; clearTimeout(writing); dirty = ''; delete M.kept().drafts[k]; M.save(); then(); draw(); if (d && d.text.trim()) toast('It is discarded.', [['Undo', () => { M.kept().drafts[k] = d; M.save(); if (k[0] === 'r') open(k.slice(2)); else write(k) }]]) };
const answer = (l, d, k) => {
  const a = el('div', 'ans'), to = el('p', 'to', 'To '), w = el('textarea', 'words'), b = button(call(d), 'send', e => send(e, k, b, rest, [w], () => { a.classList.add('gone'); w.readOnly = true; key = ''; rest.textContent = 'Sent at ' + clock(Date.now()); all('.careful,.cc button', a).forEach(x => x.remove()); draw() })), rest = el('span', 'rest', d.unsure ? UNSURE : STAYS), act = el('div', 'do');
  if (d.by) a.append(el('p', 'by', d.by)); d.to.forEach((x, i) => { if (i) to.append(', '); const n = calls({ addr: x, name: l.addr === x ? l.name : '' }); if (n !== x) to.append(el('b', '', n), ' '); to.append(x) }); a.append(to);
  const everyone = l.to.concat(l.cc).map(p => p.addr).filter((x, i, y) => M.isMail(x) && y.findIndex(z => z.toLowerCase() === x.toLowerCase()) === i && x.toLowerCase() !== M.state().who.toLowerCase() && !d.to.some(z => z.toLowerCase() === x.toLowerCase()));
  if (everyone.length) { const c = el('p', 'cc'), put = () => { c.replaceChildren(d.cc.length ? 'Copy to ' + d.cc.join(', ') : 'Only to ' + calls({ addr: d.to[0] }), button(d.cc.length ? 'Only the sender' : 'Answer everyone', '', () => { d.cc = d.cc.length ? [] : everyone.slice(0, 40); put(); b.textContent = call(d); touch(k, rest) })) }; put(); a.append(c) }
  if (d.note) a.append(el('p', 'careful', d.note)); w.value = d.text; w.placeholder = 'Write here'; w.spellcheck = false; w.setAttribute('aria-label', 'Your answer'); const can = () => { b.disabled = !w.value.trim() || w.value.trim() === M.sign() }; can();
  w.addEventListener('input', () => { d.text = w.value; grow(w); can(); touch(k, rest) }); if (d.unsure) b.textContent = 'Send again'; act.append(b, button('Discard', 'drop', () => discard(k, () => { key = ''; show(l) })), rest); a.append(w, act); return a;
};
const fresh = { to: $('fto'), sub: $('fsub'), text: $('ftext'), send: $('fsend'), rest: $('frest') };
let nkey = '';
const now = () => M.kept().drafts[nkey];
const whom = () => fresh.to.value.split(/[,;]/).map(x => x.trim()).filter(Boolean).map(x => { const m = /<([^<>]+)>$/.exec(x); if (m) return m[1].trim(); if (M.isMail(x)) return x; const f = C.flat(x), l = C.list().filter(c => c.emails.length && (C.flat(c.name) === f || C.flat(c.short) === f)); return l.length === 1 ? l[0].emails[0] : x });
const people = () => { const l = C.list($('pq').value).filter(c => c.emails.length), d = now(), has = d ? d.to.map(x => x.toLowerCase()) : []; $('people').replaceChildren(...l.flatMap(c => c.emails.map(a => { const b = button('', 'row person' + (has.includes(a.toLowerCase()) ? ' on' : ''), () => { const t = whom(), i = t.findIndex(x => x.toLowerCase() === a.toLowerCase()); if (i < 0) t.push(a); else t.splice(i, 1); fresh.to.value = t.join(', '); change() }); b.append(el('b', '', c.name), el('span', '', a)); return b }))); if (!l.length) $('people').append(el('p', 'found', $('pq').value ? 'Nobody in Carnet fits that.' : 'Nobody in Carnet has an email yet.')) };
const can = () => { const d = now(); fresh.send.disabled = !d || !d.to.length || d.to.some(a => !M.isMail(a)) || !fresh.text.value.trim() || fresh.text.value.trim() === M.sign(); fresh.send.textContent = d && d.unsure ? 'Send again' : d && d.to.every(M.isMail) ? call(d) : 'Send' };
const change = () => { const d = now(); if (!d) return; d.to = whom(); d.subject = fresh.sub.value; d.text = fresh.text.value; grow(fresh.text); can(); people(); const odd = d.to.find(a => !M.isMail(a)); fresh.rest.textContent = odd && document.activeElement !== fresh.to ? '“' + odd + '” is no email address, and nobody in Carnet is called that' : STAYS; touch(nkey, fresh.rest) };
const write = k => { flush(); nkey = k; const d = now(); if (!d) return; go('New letter'); $('fresh').classList.remove('gone'); $('fby').textContent = d.by || OWN; $('fnote').hidden = !d.note; $('fnote').textContent = d.note; fresh.to.value = d.to.join(', '); fresh.sub.value = d.subject; fresh.text.value = d.text; fresh.rest.textContent = d.unsure ? UNSURE : STAYS; $('pq').value = ''; grow(fresh.text); can(); people(); (d.to.length ? d.subject ? fresh.text : fresh.sub : fresh.to).focus(); fresh.text.setSelectionRange(0, 0) };
const compose = d => { const k = 'n:' + Date.now().toString(36); M.put(k, { to: [], subject: '', text: M.sign() ? '\n\n' + M.sign() : '', by: '', ...d }); write(k) };
const empty = k => { const d = M.kept().drafts[k]; if (d && !d.unsure && (k[0] === 'r' || !d.subject.trim() && !d.to.length) && (!d.text.trim() || d.text.trim() === M.sign())) { delete M.kept().drafts[k]; M.save() } };
for (const f of [fresh.to, fresh.sub, fresh.text]) f.addEventListener('input', change); fresh.to.addEventListener('blur', change); $('pq').addEventListener('input', people);
fresh.send.addEventListener('click', e => { const d = now(), n = d && d.to.map(a => calls({ addr: a })).join(', '); send(e, nkey, fresh.send, fresh.rest, [fresh.to, fresh.sub, fresh.text], () => { nkey = ''; go('Letters'); toast('Sent to ' + n + '.') }) });
$('fdrop').addEventListener('click', () => discard(nkey, () => { nkey = ''; go('Letters') }));

/* ---------- settings ---------- */
const settings = () => { const k = M.kept(), h = OS.haiku.on(); $('s-who').textContent = h ? 'Haiku' : k.google ? 'Gemini, paid' : 'Nobody for now'; $('s-with').textContent = h ? 'Haiku answers Maya, so a letter she reads goes to Anthropic.' : k.google ? 'Gemini answers Maya, so a letter she reads goes to Google.' : 'Gemini answers Maya. A free Gemini key can’t be used here, because Google may use what it receives. Choose Haiku in Maya’s Settings to let her read.'; $('s-google').checked = k.google; $('s-tell').checked = k.tell; $('s-every').value = k.every; $('s-pictures').checked = k.pictures; $('s-sign').value = M.sign(); $('s-me').textContent = M.state().who; $('s-less').checked = k.less; $('s-reads').checked = k.reads && M.mayTell(); $('s-reads').disabled = !M.mayTell(); $('s-cost').textContent = !M.mayTell() ? 'It needs Haiku, or a paid Gemini key: see the next two lines.' : k.every ? (h ? 'With Haiku, a hundred letters cost about a cent or two. ' : '') + (k.cost.n ? 'So far ' + k.cost.n + (k.cost.n === 1 ? ' letter' : ' letters') + (h ? ', ' + (OS.haiku.money(k.cost.dollars) || 'nothing') : '') + '.' : '') : 'You have chosen to look for letters yourself, so she reads them when you open Pli.' };
const set = (i, k, f) => $(i).addEventListener(i === 's-sign' ? 'input' : 'change', () => { M.kept()[k] = f($(i)); const bad = M.save(); if (bad) toast(bad); if (i !== 's-sign') settings(); if (letter) show(letter) });
set('s-less', 'less', x => x.checked); $('s-less').addEventListener('change', () => M.count()); $('s-reads').addEventListener('change', e => { const bad = M.reads(e.target.checked); if (bad) toast(bad); settings() }); set('s-google', 'google', x => x.checked); set('s-tell', 'tell', x => x.checked); set('s-pictures', 'pictures', x => x.checked); set('s-every', 'every', x => +x.value); set('s-sign', 'sign', x => x.value.trim().slice(0, 100)); $('s-off').addEventListener('click', () => OS.mailSetup());

/* ---------- presses and keys ---------- */
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (!g) return; if (g.dataset.go === 'New letter') compose({}); else { flush(); empty(nkey); nkey = ''; go(g.dataset.go) } });
q.addEventListener('input', () => search()); $('again').addEventListener('click', load);
q.addEventListener('keydown', e => { if (e.key === 'Escape') { q.value = ''; search(); q.blur() } if (e.key === 'Enter') { search(true); const r = rows.querySelector('.row'); if (r && found && q.value.trim() === words) r.click() } });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('toast').hidden) { $('toast').hidden = true; return } if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || screen() !== 'Letters') return;
  if (e.key === '/') { e.preventDefault(); q.focus() }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const on = all('.row', rows), i = on.findIndex(r => r.classList.contains('on')), n = on[i + (e.key === 'ArrowDown' ? 1 : -1)]; if (n) { e.preventDefault(); n.click(); const f = rows.querySelector('.row.on'); if (f) f.focus({ preventScroll: true }) } }
});
addEventListener('resize', () => all('textarea').forEach(grow));

/* ---------- for ../../shell/pli.js ---------- */
window.Pli = {
  shown() { if (screen() === 'Letters') { draw(); load() } else if (screen() === 'Settings') settings(); else people() },
  came(r) { inbox = r.list; if (!found) more = r.page; trouble(r.problem); if (screen() === 'Letters') draw() },
  open(id, end, keep) { flush(); open(id, end, keep) }, marked: marked, again: load, still() { return !!at && still === at }, write(k) { write(k) }, find(w) { flush(); go('Letters'); q.value = w; words = null; search(true) },
  notes() { if (screen() !== 'Letters') return; draw(); const n = letter && M.kept().read[letter.id], a = desk.querySelector('.letter'); if (n && a && !a.classList.contains('read')) { a.querySelector('.said').textContent = n.said; a.querySelector('.why').textContent = n.why; a.classList.add('read') } },
  now() { return screen() === 'Letters' ? at : '' }, draft() { return screen() === 'New letter' ? nkey : screen() === 'Letters' ? key : '' },
  renew(k) { dirty = ''; if (k === nkey) write(k); else if (letter && k === 'r:' + letter.id) { show(letter); const w = desk.querySelector('.ans'); if (w) w.scrollIntoView({ block: 'end' }) } draw() },
  gone(id) { if (at === id) leaveList(id); else { inbox = inbox.filter(x => x.id !== id); draw() } }, leave() { flush() }
};
desk.replaceChildren(el('p', 'wait', 'Choose a letter on the left.')); draw(); load();
