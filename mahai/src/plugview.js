// The part of the settings where plugins are added, connected and removed.
export function createPlugView({ box, plugins, el, button, sure }) {
  let last = '', open = '', said = {};
  const waitFor = async (b, act) => { const words = b.textContent; b.disabled = true; b.textContent = 'One moment\u2026'; try { return await act(); } finally { b.disabled = false; b.textContent = words; } };
  const tell = (id, words) => { said[id] = words; last = ''; paint(); };
  function form(p) {
    const inputs = p.fields.map(f => { const n = el('input'); n.id = `plug-${p.id}-${f.id}`; n.type = f.secret ? 'password' : 'text'; n.autocomplete = 'off'; n.spellcheck = false; n.placeholder = f.secret && p.filled[f.id] ? 'Saved. Paste a new one to change it' : f.example || ''; if (!f.secret) n.value = p.filled[f.id] || ''; return n; });
    const go = el('button', 'button main', p.who ? 'Check and save' : 'Connect'), state = el('p', 'problem', ''); state.setAttribute('role', 'status');
    const box = el('form', 'plugform', ...p.fields.flatMap((f, i) => { const l = el('label', '', f.label); l.htmlFor = inputs[i].id; return [l, inputs[i], f.help ? el('p', 'small', f.help) : null]; }), state, el('p', 'row', go, p.who ? button('Cancel', 'button', () => { open = ''; tell(p.id, ''); }) : null));
    box.onsubmit = async e => { e.preventDefault(); state.textContent = ''; const problem = await waitFor(go, () => plugins.connect(p.id, Object.fromEntries(p.fields.map((f, i) => [f.id, inputs[i].value])))); if (problem) state.textContent = problem; else { open = ''; tell(p.id, ''); } };
    return box;
  }
  function one(p) {
    const on = el('input'); on.type = 'checkbox'; on.checked = p.on; on.onchange = () => plugins.turn(p.id, on.checked);
    const asking = p.on && (!p.who || open === p.id), l = el('label', 'switch', on, el('span', '', p.name));
    return el('section', 'plug', l, el('p', 'small', p.on ? p.who ? `Connected to ${p.who}.` : p.first : 'Switched off. MahAi doesn\u2019t use it.'),
      asking ? form(p) : null, said[p.id] ? el('p', 'problem', said[p.id]) : null,
      el('p', 'row', p.newer ? button('Update', 'button tiny main', async e => tell(p.id, await waitFor(e.target, () => plugins.update(p.id)))) : null,
        p.on && p.who && !asking ? button('Change the connection', 'button tiny plain', () => { open = p.id; tell(p.id, ''); }) : null, sure('Remove', 'button tiny plain', 'Tap again to remove it', () => { open = ''; delete said[p.id]; plugins.remove(p.id); })));
  }
  function paint() {
    if (Date.now() - plugins.state().looked > 36e5) plugins.look();
    const s = plugins.state(), now = JSON.stringify([s, open, said]);
    if (now === last) return;
    last = now;
    box.replaceChildren(...s.mine.map(one), ...s.others.map(p => el('section', 'plug', el('h3', '', p.name), el('p', 'small', p.about), said[p.id] ? el('p', 'problem', said[p.id]) : null, el('p', 'row', button('Add', 'button', async e => tell(p.id, await waitFor(e.target, () => plugins.add(p.id))))))),
      ...(s.problem ? [el('p', 'problem', s.problem), el('p', 'row', button('Look again', 'button tiny', e => waitFor(e.target, plugins.look)))] : !s.mine.length && !s.others.length ? [el('p', 'empty', s.looked ? 'There are no plugins yet.' : 'Looking for plugins\u2026')] : []));
  }
  return paint;
}
