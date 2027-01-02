"""Kinds of file that open in their own way beside Maya: spreadsheets (sheet.py reads them), ZIP files, and scripts, which are shown and
run only by the user's own press of Run (box.py). Also when a file was made, which Linux keeps but Python does not tell."""
import ctypes, json, os, pathlib, shutil, stat, struct, subprocess, sys, zipfile
import hands
m = None   # maya.py itself

# ------------------------------------------------------------ when a file was made
libc = ctypes.CDLL(None, use_errno=True); MADE = 'user.maya.made'
def born(p):
    """The moment a file came to be here. Saving puts a new file in the old one's place, so then the moment is written on it (keep_born)."""
    try: return float(os.getxattr(p, MADE, follow_symlinks=False))
    except (OSError, ValueError): pass
    b = ctypes.create_string_buffer(256)
    try:
        if libc.statx(-100, os.fsencode(p), 0x100, 0x800, b) == 0 and struct.unpack_from('I', b, 0)[0] & 0x800:
            s, n = struct.unpack_from('qI', b, 80)
            if s > 0: return s + n / 1e9
    except AttributeError: pass
    try: return os.lstat(p).st_mtime
    except OSError: return 0
def keep_born(p, new):
    """What is saved anew was not made today."""
    if p.is_file():
        try: os.setxattr(new, MADE, repr(born(p)).encode())
        except OSError: pass

def set_born(p, t):
    """A file that comes back from the backup was made when it was made."""
    try: os.setxattr(p, MADE, repr(float(t)).encode())
    except (OSError, ValueError): pass

# ------------------------------------------------------------ spreadsheets
def sheet(path):
    p = m.inside(path)
    if not p.is_file(): return {'problem': 'The file is not there any more.'}
    if p.stat().st_size > 60_000_000: return {'problem': f'This spreadsheet is too large to show here ({hands.size(p.stat().st_size)}).'}
    try: r = subprocess.run([sys.executable or 'python3', '-I', str(pathlib.Path(__file__).with_name('sheet.py')), str(p)], capture_output=True, timeout=120)
    except subprocess.TimeoutExpired: return {'problem': 'This spreadsheet is too large to show here.'}
    try: return json.loads(r.stdout)
    except ValueError: return {'problem': 'This spreadsheet is too large to show here.' if r.returncode < 0 or b'MemoryError' in r.stderr else 'This spreadsheet could not be read.'}

# ------------------------------------------------------------ ZIP files
def name_of(i):
    """A name in a ZIP file as a place inside a folder, or None when it wants to go anywhere else."""
    n = i.filename.replace('\\', '/')
    if not i.flag_bits & 0x800:   # old programs wrote names in the letters of their own country
        try: n = n.encode('cp437').decode('utf-8')
        except (UnicodeEncodeError, UnicodeDecodeError): pass
    parts = [x for x in n.split('/') if x not in ('', '.')]
    if n.startswith('/') or not parts or '..' in parts or any(ord(c) < 32 for c in n) or len(parts) > 40 or any(len(x.encode()) > 250 for x in parts): return None
    return parts
def junk(parts): return parts[0] == '__MACOSX' or parts[-1] in ('.DS_Store', 'Thumbs.db', 'desktop.ini') or parts[-1].startswith('._')
def look_in(path):
    p = m.inside(path)
    try:
        with zipfile.ZipFile(p) as z: l = [i for i in z.infolist() if not i.is_dir()]
    except (OSError, zipfile.BadZipFile, NotImplementedError, ValueError): return {'problem': 'This ZIP file is damaged, or is not one.'}
    good = [(i, name_of(i)) for i in l]; good = [(i, n) for i, n in good if not n or not junk(n)]
    return {'list': [{'name': '/'.join(n) if n else i.filename[:200], 'size': i.file_size, 'bad': not n} for i, n in good[:1000]], 'count': len(good), 'size': sum(i.file_size for i, _ in good), 'closed': any(i.flag_bits & 1 for i, _ in good)}
def unpack(path):
    """Everything in it, in a new folder beside it. Nothing is ever written outside of that folder, and nothing is replaced."""
    p = m.inside(path); hands.known[0] = 0
    if not p.is_file(): return {'problem': 'The file is not there any more.'}
    if hands.shut(p.parent): return {'problem': hands.shut(p.parent)}
    t = p.with_name('.unpack-' + os.urandom(6).hex()); told = 0; hands.halt.clear()
    try:
        with zipfile.ZipFile(p) as z:
            l = [(i, name_of(i)) for i in z.infolist() if not i.is_dir()]; l = [(i, n) for i, n in l if not n or not junk(n)]; whole = sum(i.file_size for i, _ in l)
            if not l: return {'problem': 'There is nothing in this ZIP file.'}
            if any(i.flag_bits & 1 for i, _ in l): return {'problem': 'This ZIP file is closed with a password, so it can\u2019t be unpacked here.'}
            if len(l) > 50000: return {'problem': 'There are too many files in it.'}
            if whole + 200e6 > shutil.disk_usage(p.parent).free: return {'problem': f'There is not enough room on the stick for it ({hands.size(whole)}).'}
            t.mkdir(); skipped = 0; done = 0
            for i, n in l:
                if not n or stat.S_ISLNK(i.external_attr >> 16): skipped += 1; continue
                q = t.joinpath(*n); q.parent.mkdir(parents=True, exist_ok=True); size = 0
                with z.open(i) as a, open(q, 'xb') if not q.exists() else open(m.free_name(q), 'xb') as b:
                    while d := a.read(1 << 18):
                        if hands.halt.is_set(): raise hands.Stopped
                        size += len(d); done += len(d)
                        if size > i.file_size: raise zipfile.BadZipFile   # it said that it was smaller
                        b.write(d)
                        if done - told > 20_000_000: told = done; m.Maya.me.later('OS.got', 'copying', [done, whole])
        inner = list(t.iterdir()); name = p.stem
        if len(inner) == 1 and inner[0].is_dir() and not inner[0].name.startswith('.'): name = inner[0].name; q = m.free_name(p.with_name(name), True); os.rename(inner[0], q); t.rmdir()   # it holds one folder: no folder in a folder
        else: q = m.free_name(p.with_name(name), True); os.rename(t, q)
        return {'path': hands.rel(q), 'skipped': skipped}
    except hands.Stopped: return {'problem': 'The unpacking was stopped.'}
    except (zipfile.BadZipFile, EOFError, NotImplementedError, ValueError, RuntimeError, zipfile.zlib.error): return {'problem': 'This ZIP file is damaged, so nothing was unpacked.'}
    except OSError as e: return {'problem': 'The stick is full.' if e.errno == 28 else f'It could not be unpacked: {e.strerror}.'}
    finally: shutil.rmtree(t, ignore_errors=True); hands.known[0] = 0

# ------------------------------------------------------------ scripts
RUNS = {'.py': 'Python', '.sh': 'shell'}
def write_script(name, text, folder=''):
    """A script that Maya wrote, as a new file. It never takes the place of another one, and nothing starts it but the user."""
    n = hands.tidy(name) or 'script'; n = n if pathlib.Path(n).suffix.lower() in RUNS else pathlib.Path(n).stem + '.py'
    d = hands.target(folder or 'Documents/Scripts')
    if isinstance(d, str): return {'problem': d}
    if not str(text).strip(): return {'problem': 'There is nothing in it.'}
    p = m.free_name(d / n); m.keep(p, str(text).rstrip() + '\n'); hands.known[0] = 0; return {'path': hands.rel(p)}
def run(path, net=False, write=False):
    p = m.inside(path)
    if not p.is_file() or p.suffix.lower() not in RUNS: return 'This is not a script that can run here.'
    subprocess.Popen([str(pathlib.Path(__file__).with_name('box.py')), str(p), 'net' if net else '', 'write' if write else ''], start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); return ''
