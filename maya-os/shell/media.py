"""The folder Media: the user's music and films. It took the place of Music in 1.7. What arrives in Downloads and is music or
a film goes there by itself, once it is whole. Nothing is ever replaced: a name that is taken gets a number. Of anything else that
arrives in Downloads from the browser, Maya only tells."""
import os, re, threading
from gi.repository import Gio, GLib
m = None    # maya.py itself
tell = None # tells the page what arrived
# kinds that count as music or films when they arrive, also those that the player may not know
MORE = {'.avi', '.wmv', '.flv', '.mpg', '.mpeg', '.3gp', '.m2ts', '.wma', '.aif', '.aiff', '.mka', '.weba', '.mid', '.midi', '.ape', '.m4b'}
def fits(name): e = os.path.splitext(name)[1].lower(); return e in m.SOUNDS or e in m.FILMS or e in MORE

def begin():
    """Makes the folder; what was in Music moves over the first time."""
    old, new = m.HOME / 'Music', m.HOME / 'Media'
    try:
        if old.is_dir() and not old.is_symlink():
            if new.is_dir() and not any(new.iterdir()): new.rmdir()
            if not new.exists(): os.rename(old, new)
            else:
                for p in sorted(old.iterdir()): os.rename(p, m.free_name(new / p.name))
                old.rmdir()
            back = m.hands.origins(); now = {k: moved(v) for k, v in back.items()}   # what lies in the bin goes back to the new place
            if now != back: m.keep(m.HERS / 'bin.json', m.json.dumps(now))
    except OSError as e: print('media:', e)
    new.mkdir(exist_ok=True)
ours = {}; turn = threading.Lock()
def own(p):
    """Maya, or the user with her, puts this file there; so it is no news."""
    with turn:
        if len(ours) > 2000: ours.clear()
        ours[str(p)] = True
def moved(path):
    """A path from the time of Music, or the word itself."""
    return path if (m.HOME / 'Music').exists() else re.sub(r'^(/?)music(?=/|$)', r'\1Media', str(path), flags=re.I)

def busy(paths):
    """Those that a program has open: still being written, or being played."""
    want = {str(p): p for p in paths}; out = set()
    for d in os.listdir('/proc'):
        if not d.isdigit(): continue
        try: fds = os.listdir(f'/proc/{d}/fd')
        except OSError: continue
        for f in fds:
            try: t = os.readlink(f'/proc/{d}/fd/{f}')
            except OSError: continue
            if t in want: out.add(want[t])
    return out
def arriving(names):
    """The names of what Firefox is still fetching. Its unfinished file is name.part, or name.XYZ.ext.part beside an empty name.ext."""
    out = set()
    for n in names:
        if n.lower().endswith('.part'):
            s, e = os.path.splitext(n[:-5]); out |= {n[:-5], s.rsplit('.', 1)[0] + e}
    return out

class Watch:
    """Looks at Downloads when something changes there, and until nothing is on its way any more."""
    def __init__(self):
        self.seen = {}; self.timer = 0; self.folder = m.HOME / 'Downloads'; 
        try: names = os.listdir(self.folder)
        except OSError: names = []
        self.old = {n for n in names if n not in arriving(names) and not n.lower().endswith('.part')}   # what is there already is no news
        try: self.eye = Gio.File.new_for_path(str(self.folder)).monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, None); self.eye.connect('changed', lambda *a: self.soon())
        except GLib.Error as e: print('media:', e.message); self.eye = None
        self.soon()
        if not self.eye: GLib.timeout_add_seconds(30, lambda: self.soon() or True)
    def soon(self):
        if not self.timer: self.timer = GLib.timeout_add(1500, self.look)
    def look(self):
        self.timer = 0
        if not m.Maya.me.loaded: self.soon(); return False   # nobody to tell yet
        try: again, came, here = self.pass_on()
        except OSError as e: print('media:', e); again, came, here = False, [], []
        if came: tell('OS.got', 'arrived', {'where': 'Media', 'names': came})
        if here: tell('OS.got', 'arrived', {'where': 'Downloads', 'names': here})
        if again: self.timer = GLib.timeout_add(4000 if again == 'open' else 2000, self.look)
        return False
    def pass_on(self):
        """(look again?, [names in Media], [names that stay in Downloads]). A file goes when it had this size a moment ago and no program has it open."""
        names = os.listdir(self.folder); coming = arriving(names); still = []; now = {}; again = False
        self.old &= set(names)
        for n in names:
            p = self.folder / n
            if n.startswith('.') or n in coming or n.lower().endswith('.part') or p.is_symlink() or not p.is_file() or n in self.old and not fits(n): continue
            if not fits(n) and ours.pop(str(p), None): self.old.add(n); continue
            s = p.stat(); now[n] = mark = (s.st_size, s.st_mtime_ns)
            if s.st_size and self.seen.get(n) == mark: still.append(p)
            elif s.st_size: again = True
        self.seen = now; came = []; here = []; held = busy(still) if still else set()
        for p in still:
            if p in held: again = again or 'open'; continue
            if not fits(p.name): here.append(p.name); self.old.add(p.name); continue
            q = m.free_name(m.HOME / 'Media' / p.name)
            try: os.rename(p, q); came.append(q.name)
            except OSError as e: print('media:', p.name, e)
        return again, came, here
