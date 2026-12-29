#!/usr/bin/python3
"""Maya OS: her window fills the screen, and this file does what the page can't: files, network, voice, Wi-Fi, sound.
The page asks in two ways: prompt() for an answer at once (see ask_*), messages for everything else (see do_*)."""
import base64, hashlib, hmac, html, http.client, json, os, pathlib, re, signal, socket, ssl, subprocess, sys, tempfile, threading, urllib.error, urllib.parse, urllib.request, zipfile
import gi
gi.require_version('Gtk', '3.0'); gi.require_version('WebKit2', '4.1')
from gi.repository import Gdk, GLib, Gtk, WebKit2
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import keyboards

HERE = pathlib.Path(__file__).resolve().parent
HOME = pathlib.Path(os.environ.get('MAYA_FILES') or pathlib.Path.home()).resolve()
HERS = HOME / 'Maya'
FIRST = HERS / '.first.json'          # what was pasted in Terminal, until it has been used
PICTURES = {'.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp', '.avif'}
SOUNDS = {'.mp3', '.m4a', '.ogg', '.oga', '.wav', '.flac', '.opus', '.aac'}
FILMS = {'.mp4', '.webm', '.mkv', '.mov', '.m4v', '.ogv'}
TEXTS = {'.txt', '.md', '.csv', '.log', '.json', '.srt', '.ini', '.py', '.js', '.css', '.xml', '.html', '.htm', '.rtf'}
QUIET = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

def run(*command, wait=30, **more):
    try: return subprocess.run(command, capture_output=True, text=True, timeout=wait, env={**os.environ, 'LC_ALL': 'C.UTF-8'}, **more)
    except (OSError, subprocess.TimeoutExpired) as e: return subprocess.CompletedProcess(command, 1, '', str(e))

# ------------------------------------------------------------ files

def inside(path):
    """The user's own folder only, whatever the page asks for."""
    p = (HOME / str(path).lstrip('/')).resolve()
    return p if p == HOME or HOME in p.parents else HOME

def kind_of(p):
    if p.is_dir(): return 'folder'
    e = p.suffix.lower()
    return 'picture' if e in PICTURES else 'sound' if e in SOUNDS else 'film' if e in FILMS else 'pdf' if e == '.pdf' else 'text' if e in TEXTS else 'words' if e in ('.docx', '.odt') else 'other'

def shown(p): return not p.name.startswith('.') and p.name != 'lost+found' and not (p.parent == HERS and p.suffix in ('.json', '.damaged'))

def listing(folder):
    out = []
    try: entries = [p for p in folder.iterdir() if shown(p)]
    except OSError: entries = []
    for p in entries:
        try: s = p.stat()
        except OSError: continue
        out.append({'name': p.name, 'path': str(p.relative_to(HOME)), 'kind': kind_of(p), 'size': s.st_size, 'at': s.st_mtime})
    return sorted(out, key=lambda f: (f['kind'] != 'folder', f['name'].lower()))

def words_of(p):
    """The text of a Word or OpenDocument file, without its looks."""
    name, end = ('word/document.xml', 'w:p') if p.suffix.lower() == '.docx' else ('content.xml', 'text:p|text:h')
    with zipfile.ZipFile(p) as z:
        if z.getinfo(name).file_size > 20_000_000: return 'This document is too long to show here.'
        x = z.read(name).decode('utf-8', 'replace')
    x = re.sub(r'<(w:tab|text:tab)\b[^>]*/>', '\t', re.sub(r'<(w:br|text:line-break)\b[^>]*/>', '\n', x))
    return html.unescape(re.sub(r'<[^>]+>', '', re.sub(rf'</({end})>', '\n\n', x))).strip()

def read_text(p):
    with open(p, 'rb') as f: d = f.read(2_000_000)
    try: return d.decode('utf-8')
    except UnicodeDecodeError: return d.decode('cp1252', 'replace')

# ------------------------------------------------------------ locks for sync.js: the same as main.m and together.js
# 1 | IV | AES-256-CBC | HMAC-SHA256 over all of it and the record's number

def seal(key, *parts): return hmac.new(key, b''.join(parts), hashlib.sha256).digest()
def lock(enc, mac, ident, words):
    head = b'\1' + os.urandom(16); p = padding.PKCS7(128).padder(); c = Cipher(algorithms.AES(enc), modes.CBC(head[1:])).encryptor()
    body = head + c.update(p.update(words.encode()) + p.finalize()) + c.finalize()
    return base64.b64encode(body + seal(mac, body, ident.encode())).decode()
def unlock(enc, mac, ident, blob):
    try:
        d = base64.b64decode(blob); body, mark = d[:-32], d[-32:]
        if len(d) < 65 or d[0] != 1 or not hmac.compare_digest(mark, seal(mac, body, ident.encode())): return None
        c = Cipher(algorithms.AES(enc), modes.CBC(body[1:17])).decryptor(); p = padding.PKCS7(128).unpadder()
        return (p.update(c.update(body[17:]) + c.finalize()) + p.finalize()).decode()
    except ValueError: return None

# ------------------------------------------------------------ network

class Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a): return None
def fetch(method, url, headers, body, follow):
    """(status, text, location, problem). The number at the end of a problem is the Mac's, because brain.js knows those."""
    if not re.match(r'https?://', url): return 0, '', '', 'bad address'
    def read(r):
        d = r.read(30_000_000)
        try: t = d.decode('utf-8')
        except UnicodeDecodeError: t = d.decode('latin-1')
        return r.status, t, r.headers.get('Location') or '', ''
    try:
        q = urllib.request.Request(url, body.encode() if body else None, headers, method=method)
        opener = urllib.request.build_opener() if follow else urllib.request.build_opener(Stay)
        with opener.open(q, timeout=90 if follow else 12) as r: return read(r)
    except urllib.error.HTTPError as e:
        try: return read(e)
        except Exception as x: return 0, '', '', f'{x} (-1005)'
    except Exception as e:
        why = getattr(e, 'reason', e)
        n = -1001 if isinstance(why, TimeoutError) else -1200 if isinstance(why, ssl.SSLError) else -1009 if isinstance(why, socket.gaierror) or getattr(why, 'errno', 0) in (101, 113) else -1005
        return 0, '', '', f'{why} ({n})'

# ------------------------------------------------------------ Wi-Fi, through NetworkManager

def fields(line): return [f.replace('\\:', ':').replace('\\\\', '\\') for f in re.split(r'(?<!\\):', line)]
def net_state():
    on = {'kind': 'none', 'online': False, 'words': 'Not connected.'}
    for l in run('nmcli', '-t', '-f', 'TYPE,STATE,CONNECTION', 'device').stdout.splitlines():
        t, s, c = (fields(l) + ['', ''])[:3]
        if s != 'connected' or t not in ('ethernet', 'wifi'): continue
        on = {'kind': 'cable' if t == 'ethernet' else 'wifi', 'online': True, 'words': 'Connected by cable.' if t == 'ethernet' else f'Connected to {c}.'}
        if t == 'ethernet': break
    if on['online'] and run('nmcli', '-t', '-f', 'CONNECTIVITY', 'general').stdout.strip() in ('limited', 'portal', 'none'):
        on['words'] += ' The internet does not answer yet; some networks ask you to sign in, in the browser.'
    return on
def nets(problem='', again=True):
    wifi = 'wifi' in run('nmcli', '-t', '-f', 'TYPE', 'device').stdout.split()
    known = {fields(l)[0] for l in run('nmcli', '-t', '-f', 'NAME,TYPE', 'connection').stdout.splitlines() if 'wireless' in l}
    best = {}
    if wifi:
        for l in run('nmcli', '-t', '-f', 'IN-USE,SSID,SIGNAL,SECURITY', 'device', 'wifi', 'list', '--rescan', 'yes' if again else 'no').stdout.splitlines():
            f = fields(l)
            if len(f) < 4 or not f[1]: continue
            n = {'name': f[1], 'now': f[0] == '*', 'signal': int(f[2] or 0), 'locked': f[3] not in ('', '--'), 'known': f[1] in known}
            old = best.get(f[1])
            if not old or n['now'] or (n['signal'] > old['signal'] and not old['now']): best[f[1]] = n
    return {'wifi': wifi, 'problem': problem, 'list': sorted(best.values(), key=lambda n: (not n['now'], -n['signal']))}
def join(name, word):
    known = any(fields(l)[0] == name for l in run('nmcli', '-t', '-f', 'NAME', 'connection').stdout.splitlines())
    if word:
        if known: run('nmcli', 'connection', 'delete', 'id', name)
        r = run('nmcli', '--wait', '45', 'device', 'wifi', 'connect', name, 'password', word, wait=60)
    else: r = run('nmcli', '--wait', '45', *(('connection', 'up', 'id', name) if known else ('device', 'wifi', 'connect', name)), wait=60)
    if r.returncode == 0: return ''
    print('wifi:', r.stderr.strip(), file=sys.stderr)
    if word or known: run('nmcli', 'connection', 'delete', 'id', name)   # a wrong password must not be remembered
    return 'That password was not accepted.' if re.search('secret|password|802-11-wireless-security', r.stderr, re.I) else f'Could not join {name}. Please try again.'

# ------------------------------------------------------------ her window

class Maya:
    def __init__(self):
        self.http = threading.BoundedSemaphore(8)
        self.voice = None; self.speaking = ''; self.loaded = False; self.active = True; self.net = None; self.crashes = 0
        HERS.mkdir(parents=True, exist_ok=True, mode=0o700)
        for n in ('Documents', 'Downloads', 'Pictures', 'Music'): (HOME / n).mkdir(exist_ok=True)
        self.window = w = Gtk.Window(title='Maya')
        w.set_wmclass('maya', 'Maya'); w.set_decorated(False); w.set_default_size(1280, 800)
        w.override_background_color(Gtk.StateFlags.NORMAL, Gdk.RGBA(20/255, 25/255, 27/255, 1))
        c = WebKit2.UserContentManager(); c.register_script_message_handler('maya'); c.connect('script-message-received::maya', self.message)
        s = WebKit2.Settings(allow_file_access_from_file_urls=True, media_playback_requires_user_gesture=False, enable_developer_extras=False,
                             enable_back_forward_navigation_gestures=False, enable_write_console_messages_to_stdout=bool(os.environ.get('MAYA_TEST')))
        self.web = v = WebKit2.WebView(user_content_manager=c, settings=s)
        v.set_background_color(Gdk.RGBA(20/255, 25/255, 27/255, 1))
        v.connect('script-dialog', self.dialog); v.connect('decide-policy', self.policy); v.connect('context-menu', self.menu)
        v.connect('web-process-terminated', self.stopped)
        w.add(v); w.connect('notify::is-active', self.focus); w.connect('delete-event', lambda *a: True)
        w.show_all(); w.fullscreen(); self.open_page()
        GLib.timeout_add_seconds(30, self.tick); GLib.timeout_add_seconds(5, self.watch)

    def open_page(self): self.web.load_uri((HERE / 'web/index.html').as_uri())
    def stopped(self, *a):
        self.crashes += 1; self.loaded = False; self.do_log('window: the page stopped and was opened again')
        GLib.timeout_add_seconds(min(30, self.crashes), lambda: self.open_page() and False)
    def policy(self, v, d, kind):
        if kind == WebKit2.PolicyDecisionType.RESPONSE: return False
        u = d.get_navigation_action().get_request().get_uri()
        if kind == WebKit2.PolicyDecisionType.NAVIGATION_ACTION and (u.startswith(('file:///', 'blob:', 'webkit-pdfjs-viewer:')) or u == 'about:blank'): return False
        if re.match('https?://', u): self.do_web(u)
        d.ignore(); return True
    def menu(self, v, m, *a):   # copy and paste, but not "reload" and "back"
        good = {WebKit2.ContextMenuAction[n] for n in ('COPY', 'CUT', 'PASTE', 'DELETE', 'SELECT_ALL', 'SPELLING_GUESS')}
        for i in m.get_items():
            if i.get_stock_action() not in good: m.remove(i)
        return m.get_n_items() == 0

    def js(self, code): self.web.evaluate_javascript(code, -1, None, None, None, None)
    def call(self, f, *args): self.js(f'{f}({",".join(json.dumps(a) for a in args)});0')
    def later(self, f, *args): GLib.idle_add(lambda: self.call(f, *args) and False)
    def background(self, f, *args): threading.Thread(target=f, args=args, daemon=True).start()
    def tick(self):
        if self.loaded: self.js('Brain.tick();0')
        return True
    def focus(self, *a):
        self.active = self.window.is_active()
        if self.loaded: self.call('OS.seen', self.active)
    def watch(self, now=False):
        def look():
            n = net_state()
            if n != self.net or n['online'] and FIRST.exists() or now: self.net = n; self.later('OS.got', 'net', n)
        if self.loaded: self.background(look)
        return True

    # ---- questions that need their answer at once
    def dialog(self, v, d):
        if d.get_dialog_type() != WebKit2.ScriptDialogType.PROMPT: return True
        try:
            m = json.loads(d.get_message()); out = getattr(self, 'ask_' + m['name'])(*m['args'])
        except Exception as e: self.do_log(f'question: {e!r}'); out = None
        d.prompt_set_text(json.dumps(out)); return True
    def path(self, name): return HERS / pathlib.PurePath(name).name
    def ask_env(self): e = os.environ; return {'api': e.get('MAYA_API'), 'music': e.get('MAYA_MUSIC'), 'sync': e.get('MAYA_SYNC')}
    def ask_first(self):
        try: return json.loads(FIRST.read_text())
        except (OSError, ValueError): return None
    def ask_read(self, name):
        p = self.path(name)
        return read_text_all(p) if p.is_file() else None
    def ask_write(self, name, text): keep(self.path(name), text)
    def ask_hmac(self, key, code, text): return seal(bytes.fromhex(key) if key else code.encode(), text.encode()).hex()
    def ask_lock(self, enc, mac, ident, words): return lock(bytes.fromhex(enc), bytes.fromhex(mac), ident, words)
    def ask_unlock(self, enc, mac, ident, blob): return unlock(bytes.fromhex(enc), bytes.fromhex(mac), ident, blob)
    def ask_onScreen(self): return self.active
    def ask_voices(self):
        try: return json.dumps(json.loads((HERE / 'voices/voices.json').read_text()))
        except (OSError, ValueError): return '[]'
    def ask_list(self, path):
        p = inside(path)
        if not p.is_dir(): p = HOME
        return {'path': '' if p == HOME else str(p.relative_to(HOME)), 'files': listing(p)}
    def ask_view(self, path):
        p = inside(path); k = kind_of(p)
        try:
            if k == 'text': return {'kind': 'text', 'text': read_text(p)}
            if k == 'words': return {'kind': 'text', 'text': words_of(p)}
        except (OSError, KeyError, zipfile.BadZipFile): return {'kind': 'text', 'text': 'This file could not be opened.'}
        return {'kind': k, 'url': p.as_uri()}
    def ask_find(self, folder, words):
        root = HOME / folder.capitalize() if folder and (HOME / folder.capitalize()).is_dir() else HOME
        want = [w for w in re.split(r'\W+', words.lower()) if w]
        best = None
        for base, dirs, files in os.walk(root):
            dirs[:] = [d for d in dirs if not d.startswith('.')]
            for f in files:
                p = pathlib.Path(base, f); score = sum(w in f.lower() for w in want)
                if shown(p) and score and (not best or score > best[0]): best = (score, p)
        return str(best[1].relative_to(HOME)) if best and best[0] >= (len(want) + 1) // 2 else None
    def ask_look(self, folder, words):
        if words:
            hit = self.ask_find(folder, words)
            return f'It is open at the right: {pathlib.PurePath(hit).name}' if hit else 'No file has a name like that. The list of files is open at the right.'
        names = [f['name'] for f in listing(inside(folder.capitalize() if folder else ''))]
        return 'They are at the right of the screen now. ' + (f'{len(names)} there, such as: ' + '; '.join(names[:20]) if names else 'The folder is empty.')
    def ask_volume(self):
        m = re.search(r'([\d.]+)', run('wpctl', 'get-volume', '@DEFAULT_AUDIO_SINK@', wait=3).stdout)
        return min(100, round(float(m[1]) * 100)) if m else 60
    def ask_keyboards(self): return {'now': keyboards.now(), 'list': keyboards.LIST}

    # ---- messages
    def message(self, c, r):
        try:
            m = json.loads(r.get_js_value().to_string()); getattr(self, 'do_' + m['name'])(*m['args'])
        except Exception as e: self.do_log(f'message: {e!r}')
    def do_loaded(self):
        self.loaded = True; self.focus(); self.watch(True); GLib.timeout_add_seconds(5, lambda: self.tick() and False)
    def do_firstDone(self, left):
        if any(json.loads(left).values()): keep(FIRST, left)
        else: FIRST.unlink(missing_ok=True)
    def do_log(self, line):
        print(line, file=sys.stderr)
        p = self.path('problems.txt'); old = read_text_all(p)[-30000:] if p.exists() else ''
        keep(p, old + GLib.DateTime.new_now_local().format('%F %T') + '  ' + str(line) + '\n')
    def do_http(self, ident, method, url, headers, body, follow):
        def go():
            with self.http: out = fetch(method, url, json.loads(headers), body, follow)
            self.later('OS.done', ident, *out)
        self.background(go)
    def do_notify(self, title, text): subprocess.Popen(['notify-send', '-a', 'Maya', '--', title, html.escape(text)], **QUIET)
    def do_web(self, url):
        if url and re.match(r'https?://', url): subprocess.Popen(['/usr/lib/maya/web-browser', url], start_new_session=True, **QUIET)
        else: subprocess.Popen(['/usr/lib/maya/web-browser'], start_new_session=True, **QUIET)
    def do_net(self): self.watch(True)
    def do_scan(self): self.background(lambda: self.later('OS.got', 'nets', nets()))
    def do_join(self, name, word):
        def go():
            problem = join(name, word); self.later('OS.got', 'nets', nets(problem, bool(problem))); self.watch(True)
        self.background(go)
    def do_setVolume(self, n): subprocess.Popen(['wpctl', 'set-volume', '@DEFAULT_AUDIO_SINK@', f'{int(n)}%'], **QUIET)
    def do_setKeyboard(self, name): keyboards.use(name)
    def do_password(self, old, new):
        def go():
            r = run('sudo', '-n', '/usr/lib/maya/new-password', input=old + '\n' + new, wait=90)
            self.later('OS.got', 'password', '' if r.returncode == 0 else 'That is not the password you use now.' if r.returncode == 2 else 'It could not be changed. The old one still works.')
        self.background(go)
    def do_off(self, how):
        self.do_hush(); run('sync'); subprocess.Popen(['systemctl', 'reboot' if how == 'reboot' else 'poweroff'], **QUIET)

    # ---- her voice: voice.py speaks and ends; stopping it is stopping the program
    def do_speak(self, ident, text, chosen, rate):
        self.do_hush(); self.speaking = ident
        p = subprocess.Popen([str(HERE / 'speak'), chosen or '', str(rate), '1' if ident == 'sample' else ''], stdin=subprocess.PIPE, start_new_session=True)
        self.voice = p
        def go():
            try: p.communicate(text.encode())
            except OSError: pass
            GLib.idle_add(lambda: self.spoke(p) and False)
        self.background(go)
    def spoke(self, p):
        if p is self.voice: was, self.voice, self.speaking = self.speaking, None, ''; self.call('Brain.spoke', was)
    def do_hush(self):
        p, was, self.voice, self.speaking = self.voice, self.speaking, None, ''
        if p and p.poll() is None:
            try: os.killpg(p.pid, signal.SIGTERM)
            except ProcessLookupError: pass
        if was: self.call('Brain.spoke', was)

def read_text_all(p):
    d = p.read_bytes()
    try: return d.decode('utf-8')
    except UnicodeDecodeError: return d.decode('cp1252', 'replace')
def keep(p, text):
    """All or nothing, so that pulling the stick out never leaves half a file."""
    fd, t = tempfile.mkstemp(dir=p.parent, prefix='.new-')
    with os.fdopen(fd, 'w', encoding='utf-8') as f: f.write(text); f.flush(); os.fsync(f.fileno())
    os.replace(t, p)

if __name__ == '__main__':
    signal.signal(signal.SIGINT, signal.SIG_DFL)
    Maya(); Gtk.main()
