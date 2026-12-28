// Reminders while MahAi is closed. The service keeps only the times, and each reminder's words locked with the user's own keys.
// At that time it wakes the service worker through Apple (or the browser's maker), which fetches the words and unlocks them.
import { lock } from './locks.js';
import { coming } from './schedule.js';
import { print } from './sync.js';
import { hm } from './words.js';

const post = async (pass, path, more) => {
  const r = await fetch(pass.address + path, { method: 'POST', body: JSON.stringify({ room: pass.room, device: pass.device, ...more }), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pass.auth}` }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  return r.json();
};
const bytes = key => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const homeScreen = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;

export function createPush({ store, mind }) {
  const kept = () => store.get('push') || {};
  const possible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  let posting = null;

  return {
    // on, off, denied, or what is missing: install (the Home Screen), none
    state() {
      if (window.__TAURI_INTERNALS__) return 'pc'; // the Windows app reminds by itself
      if (!possible()) return /iPhone|iPad/.test(navigator.userAgent) && !homeScreen() ? 'install' : 'none';
      if (Notification.permission === 'denied') return 'denied';
      return kept().on && Notification.permission === 'granted' && mind.state().sync.on ? 'on' : 'off';
    },
    async start() { // called from a tap: only then may the device ask for permission
      if (await Notification.requestPermission() !== 'granted') return Notification.permission === 'denied' ? '' : 'Without permission nothing can be shown.';
      try {
        if (!mind.state().sync.on) { mind.do.syncStart(); }
        await mind.inStep(20000);
        const pass = await mind.pass();
        if (!pass || !mind.state().sync.last) return 'The service could not be reached. Try again in a moment.';
        const { key } = await post(pass, '/push', {}), worker = await navigator.serviceWorker.ready;
        await (await worker.pushManager.getSubscription())?.unsubscribe(); // it may belong to an older code
        const found = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
        await store.set('pass', pass);
        await post(pass, '/push', { endpoint: found.endpoint });
        await store.set('push', { on: true });
        await this.post(true);
        return '';
      } catch (error) { console.warn(error); return 'That did not work. Try again in a moment.'; }
    },
    async stop() {
      await store.set('push', {});
      try {
        await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe();
        const pass = await mind.pass();
        if (pass) await post(pass, '/push', { endpoint: null });
      } catch (error) { console.warn(error); } // the service also stops by itself when the address no longer exists
      await store.set('pass', null);
    },
    // Tells the service the coming times, when they have changed. Any device in step does this, not only the one with reminders on.
    async post(force) {
      const { sync, tasks } = mind.state();
      if (!sync.on || !(sync.push || kept().on)) return;
      const list = coming(tasks, Date.now()), mark = print(JSON.stringify(list.map(x => [x.at, x.task.id, x.task.title, x.task.what])));
      if (posting || (!force && kept().posted === mark)) return;
      posting = (async () => {
        const pass = await mind.pass();
        const times = await Promise.all(list.map(async ({ at, task: t }) => {
          const id = `t${t.id}-${at.toString(36)}`;
          const said = t.kind === 'remind' ? { title: t.title, text: t.what.slice(0, 300) } : { title: t.title, text: 'Due now. Open MahAi and she\u2019ll get on with it.' };
          return { id, at, blob: await lock(pass.enc, pass.mac, id, JSON.stringify({ ...said, time: hm(at) })) };
        }));
        await post(pass, '/push', { times });
        await store.set('push', { ...kept(), posted: mark });
      })().catch(error => console.warn(error)).finally(() => { posting = null; });
      await posting;
    }
  };
}
