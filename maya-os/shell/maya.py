#!/usr/bin/python3
"""Maya OS: her window fills the screen, and this file does what the page can't: files, network, voice, Wi-Fi, sound.
The page asks in two ways: prompt() for an answer at once (see ask_*), messages for everything else (see do_*)."""
import base64, faulthandler, hashlib, hmac, html, http.client, json, os, pathlib, re, secrets, signal, socket, ssl, subprocess, sys, tempfile, threading, time, urllib.error, urllib.parse, urllib.request, zipfile
import gi
gi.require_version('Gtk', '3.0'); gi.require_version('WebKit2', '4.1')
gi.require_version('Gdk', '3.0'); gi.require_version('GdkX11', '3.0')
from gi.repository import Gdk, GdkX11, Gio, GLib, Gtk, WebKit2
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import backup, bluetooth, desk, drive, ear, edge, github, hands, mail, keyboards, media, move, papers, pictures, pointer, power, screen, size, step, studio, updates

HERE = pathlib.Path(__file__).resolve().parent
HOME = pathlib.Path(os.environ.get('MAYA_FILES') or pathlib.Path.home()).resolve()
HERS = HOME / 'Maya'
FIRST = HERS / '.first.json'          # what was pasted in Terminal, until it has been used
RUN = pathlib.Path(os.environ.get('XDG_RUNTIME_DIR') or '/tmp')
AGAIN = RUN / 'maya-again'; STILL = RUN / 'maya-still'      # from keeper.py: she was started again, and her films are left out for now
MEND = pathlib.Path(os.environ.get('MAYA_MEND') or '/run/maya-mend.json')      # from mend.py: what was found on the stick before the files opened
PICTURES = {'.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp', '.avif', '.heic', '.heif', '.tif', '.tiff'}
SOUNDS = {'.mp3', '.m4a', '.ogg', '.oga', '.wav', '.flac', '.opus', '.aac', '.wma', '.aif', '.aiff'}
FILMS = {'.mp4', '.webm', '.mkv', '.mov', '.m4v', '.ogv', '.avi', '.wmv', '.flv', '.mpg', '.mpeg', '.3gp'}
TEXTS = {'.txt', '.md', '.markdown', '.csv', '.tsv', '.log', '.json', '.srt', '.vtt', '.ini', '.conf', '.js', '.ts', '.css', '.xml', '.yml', '.yaml', '.toml', '.rtf', '.tex', '.sql', '.c', '.h', '.cpp', '.java', '.go', '.rs', '.rb', '.php', '.r', '.bat', '.ps1', '.ics', '.vcf'}
OTHER = {'.html': 'web', '.htm': 'web', '.xhtml': 'web', '.py': 'code', '.sh': 'code', '.xlsx': 'sheet', '.xlsm': 'sheet', '.xls': 'sheet', '.ods': 'sheet', '.zip': 'zip', **dict.fromkeys(drive.SLIDES, 'slides')}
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
    return 'picture' if e in PICTURES else 'sound' if e in SOUNDS else 'film' if e in FILMS else 'pdf' if e == '.pdf' else 'text' if e in TEXTS else 'words' if e in ('.docx', '.odt') else OTHER.get(e, 'other')

def shown(p): return not p.name.startswith('.') and p.name != 'lost+found' and not (p.parent == HERS and p.suffix in ('.json', '.damaged'))

def listing(folder):
    try: entries = [e for e in (entry(p) for p in folder.iterdir() if shown(p)) if e]
    except OSError: entries = []
    return sorted(entries, key=lambda f: (f['kind'] != 'folder', f['name'].lower()))
def entry(p):
    """A file for the page. stays: it belongs to Maya OS; closed: a folder in which nothing can be put."""
    try: s = p.stat()
    except OSError: return None
    k = kind_of(p); return {'name': p.name, 'path': str(p.relative_to(HOME)), 'kind': k, 'size': s.st_size, 'at': s.st_mtime, 'made': papers.born(p), 'stays': bool(hands.fixed(p)), 'closed': k == 'folder' and p == HERS}

def recordings():
    """Every sound and film of the user, folder by folder."""
    out = []
    for base, dirs, files in os.walk(HOME):
        dirs[:] = sorted((d for d in dirs if not d.startswith('.')), key=str.lower)
        for f in sorted(files, key=str.lower):
            p = pathlib.Path(base, f); k = kind_of(p)
            if not f.startswith('.') and k in ('sound', 'film'): out.append({'name': f, 'path': str(p.relative_to(HOME)), 'kind': k})
        if len(out) > 3000: break
    return out

def free_name(p, folder=False):
    """The same name, or "name 2" when there is one already. The name of a folder has no ending, also when it has a dot."""
    n, q = 2, p; stem, end = (p.name, '') if folder else (p.stem, p.suffix)
    while q.exists() or q.is_symlink(): q = p.with_name(f'{stem} {n}{end}'); n += 1
    return q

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
def fetch(method, url, headers, body, follow, head='', heard=None):
    """(status, text, location, problem). The number at the end of a problem is the Mac's, because brain.js knows those."""
    if not re.match(r'https?://', url): return 0, '', '', 'bad address'
    def read(r):
        if heard and r.status == 200:   # word by word, see studio.py
            a = studio.Answer(url)
            for line in r:
                new = a.take(line.decode('utf-8', 'replace').strip())
                if new and not heard(new): break
            return (*a.whole(), '', '')
        d = r.read(30_000_000)
        try: t = d.decode('utf-8')
        except UnicodeDecodeError: t = d.decode('latin-1')
        return r.status, t, r.headers.get('Location') or '', ''
    if heard: url, body = studio.spoken(url, body)
    try:
        # says who it is: Cloudflare, where the sync service lives, turns Python's own name away
        q = urllib.request.Request(url, body.encode() if body else None, {'User-Agent': 'MayaOS/' + updates.mine(), **headers}, method=method)
        opener = urllib.request.build_opener() if follow else urllib.request.build_opener(Stay)
        # Haiku may search the web several times before it says anything
        # Gemini sends its answer in one go: a model that is silent for this long is stuck, and brain.js asks another
        with opener.open(q, timeout=150 if heard else (150 if '@@picture' in head else 40) if ':generateContent' in url else 180 if url.endswith('/v1/messages') else 90 if follow else 12) as r: return read(r)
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

# ------------------------------------------------------------ Firefox, which a stick for testers fetches at its first start (arrivals.py)

BROWSER, ARRIVING = pathlib.Path('/usr/lib/firefox-esr/firefox'), pathlib.Path('/run/maya-arriving.json')
def arriving():
    if BROWSER.exists():      # it lies there before the package is whole; "settling" goes on until then
        try: s = json.loads(ARRIVING.read_text())
        except (OSError, ValueError): s = {}
        return s if s.get('state') == 'settling' else {'state': 'here'}
    try: return json.loads(ARRIVING.read_text())
    except (OSError, ValueError): return {'state': 'waiting'}

# ------------------------------------------------------------ her window

ASKED = signal.SIGRTMIN + 6      # from keeper.py: write down where you are. Never SIGUSR1 in here: WebKit holds its threads with it while it tidies its memory
class Pulse:
    """Tells keeper.py every two seconds that this program runs ("l") and that her page answers ("p")."""
    def __init__(self, maya):
        self.maya, self.fd, self.asked = maya, int(os.environ.get('MAYA_BEAT') or -1), False
        if self.fd < 0: return
        os.set_inheritable(self.fd, False); f = os.environ.get('MAYA_STACKS')
        if f: self.out = open(f, 'w'); faulthandler.register(ASKED, self.out, all_threads=True)      # where each thread is, also when the first one hangs
        self.tell('l'); GLib.timeout_add(2000, self.look)
    def tell(self, c):
        if self.fd < 0: return
        try: os.write(self.fd, c.encode())
        except OSError: pass
    def look(self):
        self.tell('l')
        if self.maya.loaded and not self.asked:
            def heard(v, r):
                self.asked = False
                try: v.evaluate_javascript_finish(r); self.tell('p')
                except GLib.Error: pass
            self.asked = True; self.maya.web.evaluate_javascript('1', -1, None, None, None, heard)
        return True
    def opens(self): self.asked = False; self.tell('u')

class Maya:
    def __init__(self):
        hands.m = bluetooth.m = ear.m = pictures.m = media.m = drive.m = mail.m = papers.m = desk.m = step.m = backup.m = move.m = pointer.m = sys.modules[__name__]; bluetooth.tell = ear.tell = media.tell = drive.tell = backup.tell = self.later
        self.http = threading.BoundedSemaphore(8)
        self.voice = self.warm = None; self.speaking = ''; self.loaded = False; self.active = True; self.net = self.cell = None; self.crashes = 0
        HERS.mkdir(parents=True, exist_ok=True, mode=0o700)
        for n in ('Documents', 'Downloads', 'Pictures'): (HOME / n).mkdir(exist_ok=True)
        media.begin()
        self.background(ear.unmute)   # in case the computer was switched off while she listened
        self.window = w = Gtk.Window(title='Maya')
        w.set_wmclass('maya', 'Maya'); w.set_decorated(False); w.set_default_size(1280, 800)
        w.override_background_color(Gtk.StateFlags.NORMAL, Gdk.RGBA(20/255, 25/255, 27/255, 1))
        c = WebKit2.UserContentManager(); c.register_script_message_handler('maya'); c.connect('script-message-received::maya', self.message)
        # A word that only Maya's own page knows. The designs of Easel run in frames of the same window, and WebKit lets every
        # frame call us; without this word nobody is heard (see mine).
        self.word = secrets.token_hex(16); self.odd = 0
        c.add_script(WebKit2.UserScript.new(f'window.MAYA_WORD = "{self.word}";', WebKit2.UserContentInjectedFrames.TOP_FRAME, WebKit2.UserScriptInjectionTime.START, None, None))
        s = WebKit2.Settings(allow_file_access_from_file_urls=True, media_playback_requires_user_gesture=False, enable_developer_extras=False,
                             enable_back_forward_navigation_gestures=False, javascript_can_open_windows_automatically=True, enable_write_console_messages_to_stdout=bool(os.environ.get('MAYA_TEST')))
        x = WebKit2.WebContext.get_default(); x.set_spell_checking_languages(['en_GB', 'fr_FR']); x.set_spell_checking_enabled(True); self.printing = None
        self.web = v = WebKit2.WebView(user_content_manager=c, settings=s)
        v.set_background_color(Gdk.RGBA(20/255, 25/255, 27/255, 1))
        self.steady(v); v.connect('create', self.create); self.beside = {}
        v.connect('script-dialog', self.dialog); v.connect('decide-policy', self.policy); v.connect('context-menu', self.menu)
        v.connect('load-changed', lambda w, e: setattr(self, 'closed', False) if e == WebKit2.LoadEvent.COMMITTED else None); v.connect('web-process-terminated', self.stopped); self.running = ''; self.unheard = 0; self.beating = False; self.dropped = set()
        if AGAIN.exists() and len(run('wmctrl', '-l', wait=5).stdout.splitlines()) > 0: w.set_focus_on_map(False)      # started again behind the browser: the keys stay there
        self.pulse = Pulse(self)
        w.add(v); w.connect('notify::is-active', self.focus); w.connect('delete-event', lambda *a: True)
        w.show_all(); w.fullscreen(); Maya.me = self; self.fit(); w.get_screen().connect('size-changed', lambda *a: self.fit()); self.open_page()
        self.edge = edge.Edge(self); self.arrivals = media.Watch(); desk.begin(); pointer.begin(self.gesture)
        GLib.timeout_add_seconds(30, self.tick); GLib.timeout_add_seconds(5, self.watch)

    def fit(self, n=None):
        """Draws the page at the size for this screen. The dots of WebKit's own letters follow the page, not Xft.dpi."""
        for v in [self.web, *(w.get_child() for w in self.beside.values())]: v.set_zoom_level((n or size.now())['size'] / 100)
    def resize(self, want):
        n = size.keep(want); GLib.idle_add(lambda: self.fit(n) and False); return n
    # ---- Quill, Easel and Pli in a window of their own (windows.js). It is a page of the same program, opened by hers, and nothing else can open one.
    def steady(self, v):
        """Two fingers apart on a trackpad would make all of her page larger, her face out of view, and hard to bring back. So these pages don't hear it."""
        def deaf(w, *a):
            for x in (w.get_window(), w.get_toplevel().get_window()):
                if x: x.set_events(Gdk.EventMask(int(x.get_events()) & ~int(Gdk.EventMask.TOUCHPAD_GESTURE_MASK)))
        v.connect_after('realize', deaf); v.connect_after('map', deaf)
    def create(self, v, action):
        u = action.get_request().get_uri() or ''; n = u.rpartition('#')[2]
        if u.partition('#')[0] != (HERE / 'web/window.html').as_uri() or n not in ('quill', 'easel', 'pli') or n in self.beside: return None
        t = {'quill': 'Quill', 'easel': 'Easel', 'pli': 'Pli'}[n]; w = self.beside[n] = Gtk.Window(title=t); w.set_wmclass('maya-' + n, 'Maya-' + n); s = self.edge.screen(); w.set_default_size(max(640, round(s.width * .62)), max(480, round(s.height * .86)))
        w.override_background_color(Gtk.StateFlags.NORMAL, Gdk.RGBA(16/255, 21/255, 23/255, 1)); p = WebKit2.WebView(related_view=v, settings=v.get_settings(), user_content_manager=WebKit2.UserContentManager()); p.set_background_color(Gdk.RGBA(16/255, 21/255, 23/255, 1)); p.set_zoom_level(v.get_zoom_level())
        self.steady(p); p.connect('decide-policy', self.policy); p.connect('context-menu', self.menu); p.connect('ready-to-show', lambda *a: w.show_all()); p.connect('close', lambda *a: self.do_windowGone(n)); w.add(p); w.asked = 0
        def shut(*a):   # first what is in it is put aside; if the page does not answer, the second time it goes all the same
            if w.asked and time.monotonic() - w.asked > 6: self.do_windowGone(n)
            w.asked = w.asked or time.monotonic(); self.call('OS.got', 'windowClose', n); return True
        w.connect('delete-event', shut); w.connect('configure-event', lambda *a: self.room()); w.connect('window-state-event', lambda *a: self.room()); return p
    def do_windowOpen(self, n): self.call('OS.windows.opens', n)
    def do_windowGone(self, n):
        w = self.beside.pop(n, None)
        if w: GLib.idle_add(lambda: w.destroy() and False)
        self.room()
    side = ''
    def room(self):   # a window of ours that lies on one half of the screen: her own page then keeps to the other half
        GLib.timeout_add(250, self.looks_room)
    def looks_room(self):
        s = self.edge.screen(); got = set()
        for w in self.beside.values():
            g = w.get_window()
            if not g or not w.get_visible() or g.get_state() & Gdk.WindowState.ICONIFIED: continue
            r = g.get_frame_extents(); x = r.x - s.x
            if abs(r.width - s.width / 2) < 40 and r.height > s.height * .8: got.add('left' if abs(x) < 40 else 'right' if abs(x - s.width / 2) < 40 else '')
        side = got.pop() if len(got) == 1 else ''
        if side != self.side and self.loaded: self.side = side; self.call('OS.got', 'room', side)
        return False
    def do_windowFront(self, n):
        if n in self.beside: self.edge.hide(); self.beside[n].present_with_time(Gdk.CURRENT_TIME)
    def gesture(self, what):   # three fingers on a trackpad (pointer.py)
        if self.moving or not self.loaded: return
        if what == 'up': self.edge.call()
        elif what == 'down' and self.edge.on and self.edge.kind == 'dock': self.edge.hide()
        elif what == 'down': self.edge.home()
        else: self.edge.hide(); self.background(hands.other_window, 1 if what == 'left' else -1)
    def do_snap(self, which, how): self.background(hands.snap, which, how)
    def open_page(self):
        for n in list(self.beside): self.do_windowGone(n)
        self.side = ''; self.pulse.opens(); self.web.load_uri((HERE / 'web/index.html').as_uri())
    moving = False
    def do_movePage(self):
        """Moving to another stick has a page of its own, in which nothing of Maya runs that could write while it is copied."""
        others = [w['title'] for w in hands.open_windows()]
        if others: return self.call('OS.got', 'moveNo', others)
        self.do_hush(); ear.stop(); backup.halt.set(); self.loaded = False; self.moving = True; self.web.load_uri((HERE / 'web/move.html').as_uri())
    def do_moveOpen(self): self.loaded = True      # the page is there: keeper.py hears that it answers
    def do_moveBack(self): move.halt(); self.moving = False; self.loaded = False; self.open_page()
    def do_reopen(self):   # her page anew, with what the backup brought
        self.loaded = False; self.open_page()
    def stopped(self, *a):
        if self.moving: move.halt(); self.moving = False
        self.crashes += 1; self.loaded = False; self.running = ''; self.pulse.opens(); self.do_log('window: the page stopped and was opened again')
        GLib.timeout_add_seconds(min(30, self.crashes), lambda: self.open_page() and False)
    def beat(self):
        """A design or an app of the user whose program never ends holds up the whole page. While one runs, the page is asked every
        five seconds whether it is there; after four questions without an answer it is opened anew, without that app."""
        if not self.running: self.unheard = 0; self.beating = False; return False
        if self.unheard >= 4:
            name = self.running; self.running = ''; self.unheard = 0; self.beating = False
            self.do_log(f'window: "{name}" held everything up and was stopped'); self.do_notify('Maya', f'“{name}” did not stop working, so it was closed.')
            self.web.terminate_web_process(); return False
        def heard(v, r):
            try: v.evaluate_javascript_finish(r)
            except GLib.Error: pass
            self.unheard = 0
        self.unheard += 1; self.web.evaluate_javascript('1', -1, None, None, None, heard)
        return True
    def mine(self, m):
        if hmac.compare_digest(str(m.get('word') or ''), self.word): return True
        self.odd += 1
        if self.odd <= 20: print('refused: a question that is not from her page', file=sys.stderr)
        return False
    def policy(self, v, d, kind):
        if kind == WebKit2.PolicyDecisionType.RESPONSE: return False
        u = d.get_navigation_action().get_request().get_uri()
        if kind == WebKit2.PolicyDecisionType.NAVIGATION_ACTION and (u.startswith(('file:///', 'blob:', 'webkit-pdfjs-viewer:')) or u in ('about:blank', 'about:srcdoc')): return False
        if kind == WebKit2.PolicyDecisionType.NEW_WINDOW_ACTION and u.startswith((HERE / 'web/window.html').as_uri() + '#'): return False   # see create
        if re.match('https?://', u): self.do_web(u)
        d.ignore(); return True
    def menu(self, v, m, *a):   # copy and paste, but not "reload" and "back"
        good = {WebKit2.ContextMenuAction[n] for n in ('COPY', 'CUT', 'PASTE', 'DELETE', 'SELECT_ALL', 'SPELLING_GUESS')}
        for i in m.get_items():
            if i.get_stock_action() not in good: m.remove(i)
        return m.get_n_items() == 0

    def paper(self, out, size, text):
        """Makes a PDF of a text from Quill, in a page of its own that nobody sees.
        WebKit prints a CSS pixel as 0.8 point instead of 0.75; the zoom puts that right, so that pages break as on the screen."""
        v = WebKit2.WebView(settings=WebKit2.Settings(enable_javascript=False)); page = Gtk.PageSetup(); s = Gtk.PrintSettings(); bad = []
        page.set_paper_size(Gtk.PaperSize.new({'A5': 'iso_a5', 'US Letter': 'na_letter', 'US Legal': 'na_legal'}.get(size, 'iso_a4')))
        for side in ('top', 'bottom', 'left', 'right'): getattr(page, f'set_{side}_margin')(1, Gtk.Unit.INCH)
        s.set_printer('Print to File'); s.set(Gtk.PRINT_SETTINGS_OUTPUT_FILE_FORMAT, 'pdf'); s.set(Gtk.PRINT_SETTINGS_OUTPUT_URI, out.as_uri())
        op = WebKit2.PrintOperation.new(v); op.set_page_setup(page); op.set_print_settings(s)
        def done(o):
            self.printing = None; self.call('OS.got', 'pdf', '' if bad or not out.exists() else str(out.relative_to(HOME)))
        op.connect('failed', lambda o, e: bad.append(e) or self.do_log(f'pdf: {e.message}')); op.connect('finished', done)
        v.connect('load-changed', lambda w, e: op.print_() if e == WebKit2.LoadEvent.FINISHED else None)
        self.printing = (v, op)
        v.load_html('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="style.css"><style>body{zoom:.9375}#editor>*,#editor li{break-inside:avoid}</style>'
                    '<div id="scroller"><div id="desk"><div id="editor">' + text + '</div></div></div>', (HERE / 'web/quill/').as_uri() + '/')

    def js(self, code): self.web.evaluate_javascript(code, -1, None, None, None, None)
    def call(self, f, *args): self.js(f'{f}({",".join(json.dumps(a) for a in args)});0')
    def later(self, f, *args): GLib.idle_add(lambda: self.call(f, *args) and False)
    def background(self, f, *args): threading.Thread(target=f, args=args, daemon=True).start()
    def tick(self):
        if self.loaded and not self.moving: self.js('Brain.tick();0'); self.background(lambda: backup.daily(bool(self.net and self.net.get('online'))))
        return True
    def focus(self, *a):
        self.active = self.window.is_active() and not (getattr(self, 'edge', None) and self.edge.on and self.edge.over)   # with only the corner in view she is not being read
        if self.loaded and not self.moving: self.call('OS.seen', self.active)
    def watch(self, now=False):
        def look():
            n = net_state(); self.hurt()
            if n != self.net or n['online'] and FIRST.exists() or now: self.net = n; self.later('OS.got', 'net', n)
            b = power.battery()
            if b != self.cell or now: self.cell = b; self.later('OS.got', 'battery', b)
            w = power.low(b)
            if w: self.do_notify('Battery', w)
        if self.loaded and not self.moving: self.background(look)
        return True

    # ---- questions that need their answer at once
    def dialog(self, v, d):
        if d.get_dialog_type() != WebKit2.ScriptDialogType.PROMPT: return True
        try:
            m = json.loads(d.get_message()); out = getattr(self, 'ask_' + m['name'])(*m['args']) if self.mine(m) else None
        except Exception as e: self.do_log(f'question: {e!r}'); out = None
        d.prompt_set_text(json.dumps(out)); return True
    def path(self, name): return HERS / pathlib.PurePath(name).name
    def ask_env(self): e = os.environ; return {'api': e.get('MAYA_API'), 'music': e.get('MAYA_MUSIC'), 'sync': e.get('MAYA_SYNC'), 'claude': e.get('MAYA_CLAUDE'), 'tester': os.path.exists('/usr/share/maya-os/tester'), 'still': STILL.exists(), 'noWeb': not BROWSER.exists(), 'fetches': os.path.exists('/usr/share/maya-os/tester') and not os.path.exists('/var/lib/maya/first-update')}
    def ask_first(self):
        try: return json.loads(FIRST.read_text())
        except (OSError, ValueError): return None
    def ask_read(self, name):
        p = self.path(name)
        return read_text_all(p) if p.is_file() else None
    closed = False   # while a backup takes the place of what is here, the page that is about to go writes nothing any more
    def ask_write(self, name, text): self.closed or keep(self.path(name), text)
    def ask_save(self, name, text):
        """The same, for what must not be lost: '' when it is on the stick, or why not."""
        if self.closed: return ''
        try: keep(self.path(name), text); return ''
        except OSError as e: return 'the stick is full.' if e.errno in (28, 122) else f'{e.strerror}.'
    def ask_copy(self, text): c = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD); c.set_text(str(text)[:30000], -1); return True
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
        return {'path': '' if p == HOME else str(p.relative_to(HOME)), 'files': listing(p), 'closed': bool(hands.shut(p))}
    def ask_about(self, path): p = inside(path); return entry(p) if p.exists() and shown(p) else None
    def ask_view(self, path):
        p = inside(path); k = kind_of(p)
        try:
            if k in ('text', 'code', 'web'): return {'kind': 'text', 'text': read_text(p)}
            if k == 'words': return {'kind': 'text', 'text': words_of(p)}
        except (OSError, KeyError, zipfile.BadZipFile): return {'kind': 'text', 'text': 'This file could not be opened.'}
        try: return {'kind': k, 'url': pictures.shown(p) if p.suffix.lower() in pictures.OLD else p.as_uri()}
        except Exception: return {'kind': 'text', 'text': 'This picture could not be opened.'}
    def ask_viewText(self, path):
        """Any file as text; one that is not text says so."""
        p = inside(path)
        try:
            with open(p, 'rb') as f: raw = b'\0' in f.read(4000)
            return {'kind': 'text', 'text': 'This is not text, so there is nothing to read in it.' if raw else read_text(p)}
        except OSError: return {'kind': 'text', 'text': 'This file could not be opened.'}
    def ask_find(self, folder, words):
        if inside(words).is_file() and shown(inside(words)): return str(inside(words).relative_to(HOME))
        folder = media.moved(folder); root = HOME / folder.capitalize() if folder and (HOME / folder.capitalize()).is_dir() else HOME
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
        names = [f['name'] for f in listing(inside(media.moved(folder).capitalize() if folder else ''))]
        return 'They are at the right of the screen now. ' + (f'{len(names)} there, such as: ' + '; '.join(names[:20]) if names else 'The folder is empty.')
    def ask_volume(self):
        m = re.search(r'([\d.]+)', run('wpctl', 'get-volume', '@DEFAULT_AUDIO_SINK@', wait=3).stdout)
        return min(100, round(float(m[1]) * 100)) if m else 60
    def ask_keyboards(self): return {'now': keyboards.now(), 'list': keyboards.LIST}

    # ---- for the apps beside her (apps.js and apps/quill/bridge.js)
    def ask_exists(self, path): return inside(path).exists()
    def ask_bytes(self, path):
        p = inside(path)
        return base64.b64encode(p.read_bytes()).decode() if p.is_file() else None
    def ask_saveBytes(self, path, data):
        p = inside(path)
        try: media.own(p); keep(p, base64.b64decode(data), True)
        except OSError as e: return {'ok': False, 'error': 'The stick is full.' if e.errno == 28 else e.strerror}
        return {'ok': True, 'name': p.name, 'path': str(p.relative_to(HOME)), 'dir': str(p.parent.relative_to(HOME)) if p.parent != HOME else ''}
    def ask_written(self, path): step.saved(path)      # by Quill
    def ask_origin(self, path): return drive.origin(path)
    def ask_keptAs(self, old, new): drive.kept_as(old, new)
    def ask_fonts(self): return sorted({f.get_name() for f in self.window.get_pango_context().list_families() if not f.get_name().startswith('.')})
    def ask_clipboard(self): return Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).wait_for_text()
    def do_pdf(self, path, size, text): p = inside(path); self.paper(free_name(p.with_name(re.sub(r'\.(docx|odt|rtf|txt|md|doc)$', '', p.name) + '.pdf')), size, text)
    # Easel keeps a file for each design (easel-…), each app made of one (app-…) and what that app remembers (kept-…)
    def ask_drawer(self, kind):
        out = []
        for p in HERS.glob(f'{kind}-*.json') if kind in ('easel', 'app') else []:
            try: d = json.loads(read_text_all(p)); d['id'] = p.stem[len(kind) + 1:]; out.append(d)
            except (OSError, ValueError, TypeError) as e: self.do_log(f'{p.name}: {e}')
        return sorted(out, key=lambda d: -(d.get('at') or 0))
    def ask_discard(self, name):
        if re.fullmatch(r'(easel|app|kept)-[\w-]+\.json|pli\.json|\.quill-kept[\w-]*(\.json)?', name): self.path(name).unlink(missing_ok=True)
    def ask_media(self): return recordings()

    # ---- messages
    def message(self, c, r):
        try:
            m = json.loads(r.get_js_value().to_string())
            if self.mine(m): getattr(self, 'do_' + m['name'])(*m['args'])
        except Exception as e: self.do_log(f'message: {e!r}')
    def do_loaded(self):
        self.loaded = True; self.repaired(); self.news(); self.background(bluetooth.start); updates.works(); self.focus(); self.watch(True); GLib.timeout_add_seconds(5, lambda: self.tick() and False)
    def repaired(self):
        """What the check before the start found (system/repair/fsck). Said once."""
        p, told = pathlib.Path("/run/maya-repair"), pathlib.Path(os.environ.get("XDG_RUNTIME_DIR") or "/tmp", "maya-repair-told")
        try:
            n = int(p.read_text())
            if not n or told.exists(): return
            told.touch(); self.do_log(f'repair: {n}')
            self.do_notify('Maya OS', 'Part of the stick was damaged. It was repaired at the start; your files were not touched.' if n in (1, 2, 3) else 'Part of the stick is damaged and could not be repaired at the start. Copy what matters to you to another place, and ask Maya what to do.')
        except (OSError, ValueError): pass
    def news(self):
        """What happened before her page was there: a repair of the files (mend.py), or that she had to be started again (keeper.py)."""
        try:
            told = RUN / 'maya-mend-told'
            if not told.exists(): d = json.loads(MEND.read_text()); told.touch(); self.do_log('files: ' + d.get('state', '')); self.later('OS.got', 'mend', d)
            elif json.loads(MEND.read_text()).get('state') == 'closed': self.later('OS.got', 'mend', {'state': 'closed'})
        except (OSError, ValueError): pass
        try: why = AGAIN.read_text(); AGAIN.unlink(); self.later('OS.got', 'again', why)
        except OSError: pass
    DISKS = (('files', 'The stick has just reported damage in the part with your files. Save what you are writing, and start the computer again soon: at the password I repair it before your files open.'),
             ('system', 'The stick has just reported damage in Maya OS’s own part. Save what you are writing, and start the computer again soon: it is repaired at the start.'))
    def hurt(self):
        """Linux counts what it finds damaged. mend.py and the check at the start set the count back."""
        for (k, words), p in zip(self.DISKS, (HOME, pathlib.Path('/'))):
            told = RUN / f'maya-hurt-{k}'
            try:
                d = p.stat().st_dev; n = os.path.basename(os.path.realpath(f'/sys/dev/block/{os.major(d)}:{os.minor(d)}'))
                if not told.exists() and int(pathlib.Path(os.environ.get('MAYA_EXT4') or '/sys/fs/ext4', n, 'errors_count').read_text()): told.touch(); self.do_log(f'stick: damage reported in {k}'); self.do_notify('Maya OS', words)
            except (OSError, ValueError): pass
    def do_firstDone(self, left):
        if any(json.loads(left).values()): keep(FIRST, left)
        else: FIRST.unlink(missing_ok=True)
    def do_log(self, line):
        print(line, file=sys.stderr)
        try:      # never in the way: a full or damaged stick must not stop what was going on
            p = self.path('problems.txt'); old = read_text_all(p)[-30000:] if p.exists() else ''
            keep(p, old + GLib.DateTime.new_now_local().format('%F %T') + '  ' + str(line) + '\n')
        except OSError as e: print('log:', e, file=sys.stderr)
    def do_http(self, ident, method, url, headers, body, follow):
        def go():
            head = json.loads(headers); draw = head.pop('X-Maya-Draw', ''); heard = None
            if draw:   # Easel sees the answer while it is written; what comes is handed on a few times a second
                part = []; last = [0.0]; start = [True]
                def heard(new):
                    part.append(new); now = time.monotonic()
                    if now - last[0] > .15: last[0] = now; self.later('OS.got', 'drawn', [draw, ''.join(part), start[0]]); part.clear(); start[0] = False
                    return draw not in self.dropped
            seen = '@@picture' if '"data":"@@picture-' in body else ''   # a page full of words takes longer to write down
            whole = pictures.put_in(body) if seen else ear.put_in(body) if ':generateContent' in url else body
            with self.http: out = fetch(method, url, head, whole, follow, seen, heard)
            self.later('OS.done', ident, *out)
        self.background(go)
    def do_drop(self, draw): self.dropped.add(draw)   # the user pressed Stop
    def do_running(self, name):
        self.running = str(name)[:60]
        if self.running and not self.beating: self.beating = True; self.unheard = 0; GLib.timeout_add_seconds(5, self.beat)
    def do_shape(self, rects, hold): self.edge.shape(rects, hold)
    def do_edgeOff(self): self.edge.hide()
    def do_home(self): self.edge.home()
    def do_goTo(self, window): self.edge.go_to(str(window))
    def do_notify(self, title, text, soft=False, click=None):
        """click: what Maya shows when the message is clicked, such as {'file': …} or {'app': …}."""
        c = ['notify-send', '-a', 'Maya', *(['-u', 'low'] if soft else []), *(['-A', 'default=Open'] if click else []), *(['-t', '20000'] if click and soft else []), '--', title, html.escape(text)]
        if not click: return subprocess.Popen(c, **QUIET)
        c.insert(1, '-p')      # its number comes first, so that it can be taken away again
        def wait():
            try:
                with subprocess.Popen(c, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True) as r:
                    self.told[click.get('app')] = r.stdout.readline().strip(); said = r.stdout.read()
            except OSError: return
            if 'default' in said.split(): GLib.idle_add(lambda: self.come(click) and False)
        self.background(wait)
    told = {}
    def do_unnotify(self, app):
        """The message about this app is not needed any more: the user has it open, and the message would lie over it."""
        n = self.told.pop(app, '')
        if not n.isdigit(): return
        try: Gio.bus_get_sync(Gio.BusType.SESSION).call('org.freedesktop.Notifications', '/org/freedesktop/Notifications', 'org.freedesktop.Notifications', 'CloseNotification', GLib.Variant('(u)', (int(n),)), None, Gio.DBusCallFlags.NONE, 3000, None, None)
        except GLib.Error: pass
    def come(self, what):
        """Maya in front, showing this: another program asked for it, or the user clicked a message."""
        self.do_front(); self.call('OS.got', 'show', what)
    def do_web(self, url):
        if not BROWSER.exists(): return self.call('OS.got', 'noWeb', url)      # begin.js opens it when it is here
        if url and re.match(r'https?://', url): subprocess.Popen(['/usr/lib/maya/web-browser', url], start_new_session=True, **QUIET)
        else: subprocess.Popen(['/usr/lib/maya/web-browser'], start_new_session=True, **QUIET)
    def do_webFile(self, path):
        p = inside(path)
        if p.is_file(): subprocess.Popen(['/usr/lib/maya/web-browser', p.as_uri()], start_new_session=True, **QUIET)
    def do_run(self, path, net, write):
        no = papers.run(path, bool(net), bool(write))
        if no: self.do_notify('Maya', no)
    def do_spotify(self): subprocess.Popen(['/usr/lib/maya/spotify'], start_new_session=True, **QUIET)
    def do_terminal(self): subprocess.Popen(['/usr/lib/maya/terminal.py'], start_new_session=True, **QUIET)
    def do_pulse(self): subprocess.Popen(['pulse-monitor'], start_new_session=True, **QUIET)
    def do_gemini(self, ident, url, headers, body):
        def go():
            status, text, _, problem = fetch('POST', url, json.loads(headers), body, True)
            self.later('OS.got', 'quill', [ident, {'status': status, 'text': text or problem}])
        self.background(go)
    def do_googleDoc(self, ident, doc):
        def go():
            try:
                q = urllib.request.urlopen(f'https://docs.google.com/document/d/{doc}/export?format=docx', timeout=40); d = q.read(60_000_000)
                r = {'data': base64.b64encode(d).decode()} if d[:2] == b'PK' else {'error': 'private'}
            except urllib.error.HTTPError: r = {'error': 'private'}
            except Exception: r = {'error': 'offline'}
            self.later('OS.got', 'quill', [ident, r])
        self.background(go)
    HANDS = {'stepGet': lambda name: step.get(name), 'stepPut': lambda name, value: step.put(name, value), 'stepClear': step.clear, 'stepSend': step.send, 'texts': step.texts, 'textRead': step.read, 'textWrite': step.write, 'textRemove': step.remove, 'textChoices': step.choices, 'textMember': step.member,
             'arriving': arriving, 'files': hands.find, 'seek': hands.seek, 'latest': hands.latest, 'stopCopy': hands.stop_copy, 'read': hands.read, 'change': hands.change, 'sound': hands.sound, 'busy': hands.busy, 'battery': power.battery_words, 'stick': power.stick, 'stickWords': power.stick_words, 'heavy': power.heavy, 'nearlyFull': power.full, 'moveLast': move.last, 'moveLook': move.disks, 'moveNeed': lambda: move.need(HOME), 'moveBegin': move.begin, 'moveStop': move.halt, 'windows': hands.windows, 'openNow': hands.now_open, 'pointers': pointer.state, 'pointerSet': pointer.change, 'closeWindows': lambda ids: [hands.close_windows(ids), GLib.idle_add(Maya.me.edge.closed)][0], 'elsewhere': hands.elsewhere, 'stations': hands.stations, 'stream': hands.stream,
             'screen': screen.change, 'screenNow': screen.now, 'sizeNow': size.now, 'size': lambda size=None: Maya.me.resize(size), 'nets': nets, 'join': join, 'btState': bluetooth.state, 'btOn': bluetooth.on, 'btKept': bluetooth.kept, 'btOff': bluetooth.leave, 'btForget': bluetooth.forget, 'btLook': lambda: bluetooth.look() and None or bluetooth.state(), 'btConnect': bluetooth.connect, 'btDisconnect': bluetooth.disconnect, 'mics': ear.mics, 'mic': ear.choose, 'letters': studio.letters,
             'driveState': drive.state, 'driveKey': drive.key, 'driveDropKey': drive.forget_key, 'driveConnect': drive.connect, 'driveStop': drive.stop, 'driveForget': drive.forget, 'driveLook': drive.look, 'driveFetch': drive.fetch, 'driveSend': drive.send,
             'sheet': papers.sheet, 'zipLook': papers.look_in, 'unpack': papers.unpack, 'script': papers.write_script, 'slides': drive.slides, 'slidesKnown': drive.slides_known,
             'backupState': backup.state, 'backupOn': backup.switch_on, 'backupOff': backup.switch_off, 'backupAway': backup.away, 'backupPassword': backup.password, 'backupNow': lambda: backup.start(True), 'backupSets': backup.sets, 'backupUnlock': backup.unlock, 'backupLook': backup.look, 'backupBring': backup.bring, 'backupOld': backup.old, 'backupChoose': backup.choose, 'backupWords': backup.words,
             'appsLook': github.look, 'appsFetch': github.fetch, 'appWeather': github.weather,
             'mailState': mail.state, 'mailConnect': mail.connect, 'mailForget': mail.forget, 'mailLook': lambda words='', page='': mail.look(words, page), 'mailUnread': mail.unread, 'mailLetter': mail.letter, 'mailOpened': mail.opened, 'mailBin': mail.put_away, 'mailFile': mail.file, 'mailFar': mail.far, 'mailSend': mail.send}
    def do_hand(self, ident, name, args):   # slow things for hands.js; the answer comes back as OS.got('hand', …)
        def go():
            try: r = self.HANDS[name](**args)
            except Exception as e: r = None; GLib.idle_add(lambda e=e: self.do_log(f'hand {name}: {e!r}') and False)
            self.later('OS.got', 'hand', [ident, r])
        self.background(go)
    def do_btAnswer(self, yes): bluetooth.answer(yes)
    def do_listen(self): self.background(ear.start)
    def do_deaf(self): ear.stop()
    def do_front(self): self.edge.hide(); self.background(hands.windows, 'show_maya')
    def do_news(self): self.background(lambda: self.later('OS.got', 'news', updates.news()))
    def do_update(self):
        def go():
            r = run('sudo', '-n', '/usr/lib/maya/update', wait=1800)
            if r.returncode: print('update:', r.stderr.strip(), file=sys.stderr)
            self.later('OS.got', 'updated', '' if r.returncode == 0 else r.stdout.strip() or 'The update could not be put in place. Everything is as it was.')
        self.background(go)
    def do_renew(self):   # the session starts again by itself, see maya-session.service
        others = [l for l in run('wmctrl', '-lx', wait=5).stdout.splitlines() if ' maya.Maya ' not in l]
        if others: return self.call('OS.got', 'renew', 'Close the browser and other windows first, then press it again.')
        self.do_hush(); ear.stop(); ear.unmute(); run('sync'); Gtk.main_quit()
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
        if how == 'sleep': return self.background(self.sleep)
        self.do_hush(); ear.stop(); ear.unmute(); run('sync'); subprocess.Popen(['systemctl', 'reboot' if how == 'reboot' else 'poweroff'], **QUIET)

    def sleep(self):
        """maya-lock.service puts the password in front first, also when the lid of a laptop is closed."""
        GLib.idle_add(lambda: self.do_hush() and False); ear.stop(); ear.unmute()
        if bluetooth.apple() and os.path.exists('/run/maya/bluetooth-on'): bluetooth.off(True)   # so that a Bluetooth keyboard can wake an old Mac by itself
        run('sync'); r = run('systemctl', 'suspend')
        if r.returncode: self.do_log('sleep: ' + r.stderr.strip()); self.do_notify('Maya', 'This computer did not go to sleep.')

    # ---- her voice: voice.py speaks and ends; stopping it is stopping the program
    def do_speak(self, ident, text, chosen, rate):
        self.do_hush(); self.speaking = ident
        w, self.warm = self.warm, None
        if w and w[1] == (chosen, rate) and ident != 'sample' and w[0].poll() is None: p = w[0]
        else: p = self.voice_for(chosen, rate, '1' if ident == 'sample' else ''); self.cool(w)
        self.voice = p
        def go():
            try: p.communicate(text.encode())
            except OSError: pass
            GLib.idle_add(lambda: self.spoke(p) and False)
        self.background(go)
    def voice_for(self, chosen, rate, only='', early=''):
        return subprocess.Popen([str(HERE / 'speak'), chosen or '', str(rate), only, early], stdin=subprocess.PIPE, start_new_session=True)
    def do_warm(self, chosen, rate):   # in a voice chat her voice is made ready while the user talks; it takes seconds on an old computer
        if self.warm and self.warm[1] == (chosen, rate) and self.warm[0].poll() is None: return
        self.cool(self.warm); self.warm = (self.voice_for(chosen, rate, early='1'), (chosen, rate))
    def do_cool(self): self.cool(self.warm); self.warm = None
    def cool(self, w):
        if w and w[0].poll() is None:
            try: os.killpg(w[0].pid, signal.SIGTERM)
            except ProcessLookupError: pass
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
def keep(p, text, born=False):
    """All or nothing, so that pulling the stick out never leaves half a file. born: a file of the user keeps the day it was made."""
    fd, t = tempfile.mkstemp(dir=p.parent, prefix='.new-')
    try:
        with os.fdopen(fd, 'wb') as f: f.write(text if isinstance(text, bytes) else text.encode()); f.flush(); os.fsync(f.fileno())
        if born: papers.keep_born(p, t); os.chmod(t, p.stat().st_mode & 0o777 if p.exists() else 0o644)
        os.replace(t, p)
    except BaseException: pathlib.Path(t).unlink(missing_ok=True); raise   # a full stick isn't filled further by halves

if __name__ == '__main__':
    signal.signal(signal.SIGINT, signal.SIG_DFL)
    Maya(); Gtk.main()
