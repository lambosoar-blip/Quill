// lab.py for Node: Maya OS's own window, for tests that also need a phone. const os = await lab(home, { env }); await os.js('return 1')
import { spawn } from 'node:child_process';
import { mkdirSync, existsSync, writeFileSync, openSync } from 'node:fs';
import { createInterface } from 'node:readline';
const HERE = new URL('.', import.meta.url).pathname; let n = 400 + process.pid % 200;
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function lab(home, { env = {}, payload = process.env.PAYLOAD || `${process.env.HOME}/w/work/payload/maya`, size = '1280x800' } = {}) {
  const d = `:${++n}`, run = `/tmp/run${n}`; mkdirSync(`${home}/Maya`, { recursive: true }); mkdirSync(run, { recursive: true });
  if (!existsSync(`${home}/Maya/settings.json`)) writeFileSync(`${home}/Maya/settings.json`, JSON.stringify({ key: 'AIzaTEST', keyOk: true, ready: true, name: 'Lam', life: false }));
  const x = spawn('Xvfb', [d, '-screen', '0', `${size}x24`], { stdio: 'ignore' }); await sleep(900);
  const e = { ...process.env, DISPLAY: d, MAYA_FILES: home, XDG_CONFIG_HOME: `${home}/.config`, XDG_RUNTIME_DIR: run, GDK_BACKEND: 'x11', MAYA_TEST: '1', LAB_SIZE: size, NO_AT_BRIDGE: '1', TZ: 'Indian/Antananarivo', ...env }; for (const k of Object.keys(e)) if (/proxy/i.test(k)) delete e[k];
  const p = spawn('dbus-run-session', ['--', '/usr/bin/python3.12', `${HERE}lab_in.py`, payload], { env: e, detached: true, stdio: ['pipe', 'pipe', openSync(`${home}.log`, 'a')] }), waits = new Map(); let k = 0;
  createInterface({ input: p.stdout }).on('line', l => { let m; try { m = JSON.parse(l); } catch { return; } const w = waits.get(m.n); if (w) { waits.delete(m.n); m.error ? w.no(new Error(m.error)) : w.yes(m.value); } });
  const ask = m => new Promise((yes, no) => { const i = ++k; waits.set(i, { yes, no }); setTimeout(() => waits.has(i) && (waits.delete(i), no(new Error(`no answer: ${JSON.stringify(m).slice(0, 200)}`))), 60000); p.stdin.write(JSON.stringify({ n: i, ...m }) + '\n'); });
  const t = { home, ask, js: js => ask({ js }), shot: async f => { await sleep(500); return ask({ shot: f }); }, close() { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* gone */ } x.kill(); },
    async until(what, js, ms = 20000) { let why = ''; for (const stop = Date.now() + ms; Date.now() < stop; await sleep(120)) { try { const r = await (typeof js === 'function' ? js() : t.js(js)); if (r) return r; } catch (error) { why = error.message; } } throw new Error(`waited in vain: ${what} ${why}`); } };
  await t.until('her page', 'return document.readyState === "complete" && !!(window.OS && OS.stickies && window.Brain && document.getElementById("say"))', 40000); await sleep(700); return t;
}
