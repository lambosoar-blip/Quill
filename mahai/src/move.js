// MahAi used to share her web address with Quill, Maya and others, whose pages could in principle have read her data. At the
// old address she still works, and shows the way to her own one. Nothing moves by itself: the sync code brings everything over.
import { wipe } from './store.js';

export const NEW = 'https://quill.lambosoar.workers.dev/';

export function move({ $, el, button, sure, mind, push, copy, draw }) {
  const old = /\.github\.io$/.test(location.hostname) || (location.hostname === '127.0.0.1' && new URLSearchParams(location.search).has('old'));
  const iPhone = /iPhone|iPad/.test(navigator.userAgent), home = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const said = el('p', 'small'); said.setAttribute('role', 'status');
  const state = { old, shown: false, gone: false, async start() {
    if (iPhone && !home) $('first-home').hidden = false;
    if (!old) return;
    // Only once she really is there.
    if (!await fetch(`${NEW}manifest.webmanifest`, { cache: 'no-store', signal: AbortSignal.timeout(15000) }).then(r => r.ok, () => false)) return;
    if (!mind.state().ready && !mind.state().hasKey) return gone('She has an address of her own now.');
    state.shown = true; show(); draw();
  } };
  const step = (n, words, ...more) => el('li', '', el('p', '', words), ...more);
  function show() {
    const link = el('a', 'button', 'Open the new address'); link.href = NEW; link.target = '_blank'; link.rel = 'noopener';
    const key = button('Copy my Gemini key', 'button', () => copy(mind.state().settings.key, key, 'Copy my Gemini key'));
    const code = button('Copy the sync code', 'button', async () => {
      if (!mind.state().sync.on) { mind.do.syncStart(); code.textContent = 'One moment\u2026'; await mind.inStep(20000); }
      const s = mind.state().sync;
      if (!s.last || s.problem) { code.textContent = 'Copy the sync code'; said.textContent = s.problem || 'The service could not be reached. Try again in a moment.'; return; }
      said.textContent = ''; copy(s.code, code, 'Copy the sync code');
    });
    $('move').replaceChildren(el('h2', '', 'Moving to her own address'),
      el('p', 'lead', 'Here MahAi shares an address with other apps. At her own address nothing else can reach her data. The conversation, notes, tasks and her manner come along; attached files don\u2019t.'),
      el('ol', 'steps',
        step(1, iPhone ? 'Open the new address in Safari. Tap Share, then Add to Home Screen, and open her from the new icon.' : 'Open the new address.', link),
        step(2, 'She asks for your Gemini key. Copy it here and paste it there.', key),
        step(3, 'Then choose \u201cI already use MahAi on another device\u201d there, and paste the sync code.', code),
        step(4, `When everything is there, switch reminders on there${iPhone ? ', remove her here and delete the old icon' : ' and remove her here'}.`, sure('Remove her from the old address', 'button', 'Is everything there? Tap again', leave))),
      said);
    $('move').hidden = false;
  }
  function gone(words) {
    state.gone = true;
    const a = el('a', 'button main', 'Open the new address'); a.href = NEW;
    document.body.replaceChildren(el('main', 'setup', el('h1', '', 'MahAi has moved'), el('p', 'lead', words), el('p', '', iPhone ? 'You can delete this icon. Open the new address in Safari and put her on the Home Screen from there.' : 'Use the new address from now on.'), a));
  }
  async function leave() {
    said.textContent = 'One moment\u2026';
    await mind.inStep(20000);
    const s = mind.state().sync;
    if (!s.on || s.problem || s.busy || Date.now() - s.last > 60000) { said.textContent = `Nothing was removed. ${s.problem || 'The last changes could not be passed on yet. Copy the sync code first, or try again in a moment.'}`; return; }
    if (push.state() === 'on') await push.stop();
    gone('Her data is gone from this address.');
    await wipe();
    for (const name of await caches.keys()) if (name.startsWith('mahai-')) await caches.delete(name);
    await (await navigator.serviceWorker?.getRegistration())?.unregister();
  }
  return state;
}
