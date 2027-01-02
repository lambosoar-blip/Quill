"""A Maya OS on this machine: Lab(home, payload, env). js(words) runs in her page (await allowed, return what you want), click(selector) is a real mouse."""
import atexit, json, os, pathlib, queue, subprocess, threading, time
ROOT = pathlib.Path.home() / 'w'; N = [90 + os.getpid() % 300]
class Lab:
    def __init__(s, home, payload=None, size='1280x800', key=True, **env):
        N[0] += 1; s.d = f':{N[0]}'; s.home = pathlib.Path(home); (s.home / 'Maya').mkdir(parents=True, exist_ok=True); s.log = open(f'{home}.log', 'a')
        if key and not (s.home / 'Maya/settings.json').exists(): (s.home / 'Maya/settings.json').write_text(json.dumps({'key': 'AIzaTEST', 'keyOk': True, 'ready': True, 'name': 'Lam', 'life': False, **(key if isinstance(key, dict) else {})}))
        s.x = subprocess.Popen(['Xvfb', s.d, '-screen', '0', size + 'x24'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); atexit.register(s.close); time.sleep(1)
        e = {**os.environ, 'DISPLAY': s.d, 'MAYA_FILES': str(home), 'XDG_CONFIG_HOME': str(s.home / '.config'), 'XDG_RUNTIME_DIR': f'/tmp/run{s.d[1:]}', 'GDK_BACKEND': 'x11', 'MAYA_TEST': '1', 'LAB_SIZE': size, 'NO_AT_BRIDGE': '1', 'TZ': 'Indian/Antananarivo', 'WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS': '1', **env}
        for k in ('HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY'): e.pop(k, None)
        os.makedirs(e['XDG_RUNTIME_DIR'], exist_ok=True); s.env = e; s.n = 0; s.got = {}; s.webs = []
        s.p = subprocess.Popen(['dbus-run-session', '--', 'sh', '-c', 'echo $DBUS_SESSION_BUS_ADDRESS > $XDG_RUNTIME_DIR/bus; dunst 2>/dev/null & exec /usr/bin/python3.12 "$0" "$1"', str(pathlib.Path(__file__).resolve().parent / 'lab_in.py'), str(payload or ROOT / 'work/payload/maya')], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=s.log, text=True, env=e, start_new_session=True)
        threading.Thread(target=s._read, daemon=True).start(); s.until('her page', lambda: s.js('return window.Maya && document.readyState === "complete" && !!window.OS && !!OS.attach || !!(window.OS && OS.stickies)', 3), 40); time.sleep(1)
    def _read(s):
        for l in s.p.stdout:
            try: m = json.loads(l)
            except ValueError: s.log.write(l); continue
            if 'web' in m: s.webs.append(m['web'])
            elif 'n' in m and m['n'] in s.got: s.got[m['n']].put(m)
    def ask(s, wait=30, **m):
        s.n += 1; q = s.got[s.n] = queue.Queue(); s.p.stdin.write(json.dumps({'n': s.n, **m}) + '\n'); s.p.stdin.flush(); r = q.get(timeout=wait)
        if 'error' in r: raise RuntimeError(r['error'] + ' in ' + str(m)[:300])
        return r.get('value')
    def js(s, words, wait=30): return s.ask(wait, js=words)
    def until(s, what, f, wait=15):
        end = time.time() + wait; why = ''
        while time.time() < end:
            try:
                r = f() if callable(f) else s.js(f)
                if r: return r
            except Exception as e: why = repr(e)
            time.sleep(.15)
        try: s.shot('/tmp/lab-fail.png')
        except Exception: pass
        raise AssertionError(f'waited in vain: {what} {why}')
    def shot(s, p): time.sleep(.5); s.ask(shot=str(p))
    def x_(s, *c): subprocess.run(['xdotool', *map(str, c)], env=s.env, check=True)
    def at(s, sel, text=None): return s.until(f'{sel} {text or ""}', lambda: s.js(f'const e = [...document.querySelectorAll({json.dumps(sel)})].filter(e => e.getClientRects().length && (!{json.dumps(text)} || e.textContent.includes({json.dumps(text)})))[0]; if (!e) return null; e.scrollIntoView({{block: "nearest"}}); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2];'))
    def click(s, sel, text=None, button=1): x, y = s.at(sel, text); s.x_('mousemove', round(x), round(y)); time.sleep(.08); s.x_('click', button); time.sleep(.2)
    def drag(s, a, b):
        x, y = s.at(*a); X, Y = s.at(*b); s.x_('mousemove', round(x), round(y), 'mousedown', 1)
        for i in range(1, 9): s.x_('mousemove', round(x + (X - x) * i / 8), round(y + (Y - y) * i / 8)); time.sleep(.04)
        time.sleep(.2); s.held = True
    def drop(s): s.x_('mouseup', 1); time.sleep(.3)
    def type(s, t): s.x_('type', '--delay', 12, t); time.sleep(.15)
    def say(s, t):
        n = s.js("return JSON.parse(Brain.state()).messages.filter(m => m.from === 'maya').length"); s.js(f"document.getElementById('say').value = {json.dumps(t)}; Maya.grow(); document.getElementById('send').click()")
        s.until('an answer', lambda: s.js("const b = JSON.parse(Brain.state()); return !b.thinking && (b.notice || b.messages.filter(m => m.from === 'maya').length > %d)" % n), 40); return s.js("const b = JSON.parse(Brain.state()); return b.notice ? 'NOTICE ' + b.notice.text : b.messages[b.messages.length - 1].text")
    def close(s):
        for f in (lambda: os.killpg(s.p.pid, 9), s.x.terminate):
            try: f()
            except OSError: pass
