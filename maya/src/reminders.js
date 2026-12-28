// Reminders while Maya is closed, the same way as MahAi's (mahai/src/push.js): the service gets the times, and the words locked.
import { lock } from '../../mahai/src/locks.js';
import { coming, givenId } from './tasks.js';

const post = async (pass, path, more) => {
  const r = await fetch(pass.address + path, { method: 'POST', body: JSON.stringify({ room: pass.room, device: pass.device, ...more }), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pass.auth}` }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  return r.json();
};
const bytes = key => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const homeScreen = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const possible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// get/set: the settings store. sync(): makes sure it is on and in step. together(): the sync. tasks(): all tasks.
export async function createReminders({ get, set, inStep, together, tasks }) {
  let kept = await get('push') || {}, posting = false;
  const keep = value => { kept = value; return set('push', value); };
  const me = {
    state() { // on, off, denied, or what is missing: install (the Home Screen), none
      if (!possible()) return /iPhone|iPad/.test(navigator.userAgent) && !homeScreen() ? 'install' : 'none';
      if (Notification.permission === 'denied') return 'denied';
      return kept.on && Notification.permission === 'granted' && together().state().on ? 'on' : 'off';
    },
    async start() { // called from a tap: only then may the phone ask for permission. Gives '' or what went wrong
      if (await Notification.requestPermission() !== 'granted') return 'Without your permission nothing can be shown.';
      try {
        if (!together().state().on) together().begin();
        await inStep(20000);
        const pass = await new Promise(done => together().pass(done));
        if (!pass || !together().state().last) return 'The service could not be reached. Try again in a moment.';
        const { key } = await post(pass, '/push', {}), worker = await navigator.serviceWorker.ready;
        await (await worker.pushManager.getSubscription())?.unsubscribe(); // it may belong to an older code
        const found = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
        await set('pass', pass);
        await post(pass, '/push', { endpoint: found.endpoint });
        await keep({ on: true });
        await me.post(true);
        return '';
      } catch (error) { console.warn('Reminders:', error); return 'That did not work. Try again in a moment.'; }
    },
    async stop() {
      await keep({});
      try {
        await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe();
        const pass = await new Promise(done => together().pass(done));
        if (pass) await post(pass, '/push', { endpoint: null });
      } catch (error) { console.warn('Reminders:', error); } // the service also stops by itself when the address no longer exists
      await set('pass', null);
    },
    async post(force) { // tells the service the coming times, when they have changed
      const { on, push } = together().state();
      if (!on || !(push || kept.on) || posting) return;
      const list = coming(tasks(), Date.now()), mark = globalThis.MayaSync.print(JSON.stringify(list.map(x => [x.at, x.task.id, x.task.title, x.task.what])));
      if (!force && kept.posted === mark) return;
      posting = true;
      try {
        const pass = await new Promise(done => together().pass(done));
        const times = await Promise.all(list.map(async ({ at, task: t }) => {
          const id = givenId(t.id, at);
          return { id, at, blob: await lock(pass.enc, pass.mac, id, JSON.stringify({ title: t.title, text: String(t.what).slice(0, 300) })) };
        }));
        await post(pass, '/push', { times });
        await keep({ ...kept, posted: mark });
      } catch (error) { console.warn('Reminders:', error); } finally { posting = false; }
    }
  };
  return me;
}
