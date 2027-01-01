"""Opens the files of the user after looking whether they are sound. Called by disk.py, as root, before anything of them is used.

Most starts: what was under way when the stick was last pulled out is finished (the journal), and the files open.
When Linux found damage, now or in an earlier start, nothing on the stick is changed at first. The repair is done on a picture of it
in memory: Linux's own "snapshot" shows the stick with every change laid over it. There it is seen what the repair does: what was
there before and after, which pieces came loose, what would go. What could be read before and would not be there any more is laid
aside first, loose pieces are put where the user sees them, and the whole is checked once more. Only when that is sound does it go
to the stick, in one go: all changes are written down first, locked, in Maya OS's own part (REDO), so that after a power cut in the
middle the next start simply does it again. Nothing is half repaired.
A stick that gives errors when it is read, or that can't be made sound, is left exactly as it is: the files open to be looked at and
copied, and what is written meanwhile lives in memory until the computer is switched off."""
import collections, hashlib, json, os, pathlib, re, shutil, stat, struct, subprocess, tempfile, threading, time
ROOM = pathlib.Path('/run/maya-mend'); REDO = pathlib.Path('/var/lib/maya/mend.redo'); TOLD = pathlib.Path('/run/maya-mend.json'); PLACES = pathlib.Path('/var/lib/maya/mend.places')
# Not errors=remount-ro: this kernel (6.8) then refuses to read anything more, so the files would be gone until the next start.
# maya.py watches the count of errors and tells the user; the next start repairs.
LIKE = 'noatime,commit=30,nosuid,nodev,errors=continue'
FOUND = 'Found on the stick'; EVERY = 12     # a whole check after so many starts, and after every power cut, because damage is not always noticed when it happens
ENV = {**os.environ, 'LC_ALL': 'C', 'PATH': '/usr/sbin:/usr/bin:/sbin:/bin'}
class Bad(Exception): pass
def sh(*c, **k): return subprocess.run([str(x) for x in c], check=True, capture_output=True, text=True, env=ENV, **k).stdout
def try_(*c): return subprocess.run([str(x) for x in c], capture_output=True, text=True, env=ENV)
def note(*w): print('mend:', *w, flush=True)

# ------------------------------------------------------------ the check itself (e2fsck)
Check = collections.namedtuple('Check', 'code words unread')
UNREAD = re.compile(r'(?i)input/output error|error (reading|writing) block|short (read|write)|while (reading|writing) ')
def check(dev, *how, say=None, words='Checking your files'):
    """say gets the progress. unread: the stick itself did not give or take something."""
    r, w = os.pipe(); out = []; size = 0
    p = subprocess.Popen(['e2fsck', '-C', str(w), *map(str, how), str(dev)], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, pass_fds=[w], env=ENV); os.close(w)
    def read():
        nonlocal size
        for l in p.stdout:
            l = l.decode('utf-8', 'replace'); size += len(l)
            if size < 2_000_000 or UNREAD.search(l): out.append(l)
    t = threading.Thread(target=read, daemon=True); t.start(); last = -1; part = {1: (0, 70), 2: (70, 20), 3: (90, 2), 4: (92, 3), 5: (95, 5)}
    with os.fdopen(r, errors='replace') as f:
        for l in f:
            n = l.split()
            if len(n) >= 3 and n[0].isdigit() and int(n[0]) in part and n[1].isdigit() and n[2].isdigit() and say:
                a, b = part[int(n[0])]; at = int(a + b * min(1, int(n[1]) / max(1, int(n[2]))))
                if at != last: last = at; say(f'{words}: {at} percent. Leave the stick in.')
    code = p.wait(); t.join(); text = ''.join(out); return Check(code if code >= 0 else 8, text, bool(UNREAD.search(text)))
def facts(dev):
    """What the file system says of itself. None when even that can't be read."""
    r = try_('dumpe2fs', '-h', dev)
    if r.returncode: return None
    f = dict(re.findall(r'^([^:\n]+):[ \t]*(.*)$', r.stdout, re.M)); n = lambda k: int(re.match(r'\d+', f.get(k) or '0')[0]) if re.match(r'\d+', f.get(k) or '0') else 0
    return {'hurt': 'error' in f.get('Filesystem state', '') or n('FS Error count') > 0 or n('Journal errno') != 0, 'cut': 'needs_recovery' in f.get('Filesystem features', ''), 'due': n('Maximum mount count') != EVERY or n('Mount count') >= EVERY}
SMALL = re.compile(r'(?i)^\s*$|recovering journal|: clean,|^\S+: \d+/\d+ files|journal_only|clearing orphaned inode|^e2fsck |^pass \d|has been mounted \d+ times|check forced|^setting (free|filetype)|free (blocks|inodes) count wrong|^fix\? |file system was modified|warning!  filesystem still has errors|^running additional passes|^[*=\s]*$|without being checked|optimiz|extent tree .*could be')

def serious(r): return [l for l in r.words.splitlines() if not SMALL.search(l)] if r.code else []

# ------------------------------------------------------------ the picture in memory
class Trial:
    """dev as it is, with every change laid over it in memory. The stick is only read."""
    NAME, OLD, LAY = 'maya-trial', 'maya-old', 'maya-lay'
    def __init__(self, dev):
        self.dev = str(dev); self.sectors = int(sh('blockdev', '--getsz', dev)); self.loop = ''; self.up = set()
        for n in (self.NAME, self.OLD, self.LAY): try_('dmsetup', 'remove', '--retry', n)
        ROOM.mkdir(mode=0o700, exist_ok=True)
        if os.path.ismount(ROOM): try_('umount', '-R', ROOM)
        mem = next((int(l.split()[1]) * 1024 for l in open('/proc/meminfo') if l.startswith('MemAvailable')), 1 << 30); room = max(64 << 20, mem * 6 // 10)
        sh('mount', '-t', 'tmpfs', '-o', f'mode=700,nosuid,nodev,size={room}', 'maya-mend', ROOM); self.cow = ROOM / 'changes'
        self.size = min(room * 9 // 10, self.sectors * 512 * 11 // 10 + (16 << 20)) >> 20 << 20
    def begin(self, cow=None):
        with open(self.cow, 'wb') as f:
            if cow: cow(f)
            f.truncate(max(self.size, f.tell() + (1 << 20) >> 20 << 20))
        self.loop = sh('losetup', '-f', '--show', self.cow).strip(); try_('modprobe', 'dm_snapshot')
    def line(self, kind): return f'0 {self.sectors} {kind} {self.dev} {self.loop} P 8'
    def start(self): self.begin(); self.make(self.NAME, self.line('snapshot')); self.at = pathlib.Path('/dev/mapper', self.NAME); return self
    def make(self, name, table, *how): sh('dmsetup', 'create', name, *how, '--table', table); self.up.add(name); try_('udevadm', 'settle', '-t', '5'); self.node(name)
    def node(self, name):
        for _ in range(50):
            if os.path.exists('/dev/mapper/' + name): return
            try_('dmsetup', 'mknodes'); time.sleep(.1)
    def drop(self, name):
        sh('dmsetup', 'remove', '--retry', name); self.up.discard(name)
    def old(self):
        """The stick as it is now, beside the picture, only for reading."""
        if self.OLD not in self.up: self.make(self.OLD, f'0 {self.sectors} linear {self.dev} 0', '-r')
        return pathlib.Path('/dev/mapper', self.OLD)
    def used(self):
        """Bytes of changes; they lie one after the other from the start. Raises when memory was not enough for them."""
        s = sh('dmsetup', 'status', self.NAME).split()
        if not re.fullmatch(r'\d+/\d+', s[3]): raise Bad('the damage is so large that the repair does not fit in memory')
        return int(s[3].split('/')[0]) * 512
    def lay(self, say):
        """All changes go to the stick. Doing it again does no harm."""
        if self.OLD in self.up: self.drop(self.OLD)
        if self.NAME in self.up: self.drop(self.NAME)
        self.make(self.LAY, self.line('snapshot-merge')); first = 0
        while True:
            s = sh('dmsetup', 'status', self.LAY).split()
            if not re.fullmatch(r'\d+/\d+', s[3]): raise Bad('the stick did not take the changes')
            left = int(s[3].split('/')[0]) - int(s[4]); first = max(first, left)
            if left <= 0: break
            say(f'Writing the repair to the stick: {100 * (first - left) // first} percent. Leave the stick in.'); time.sleep(.3)
        self.drop(self.LAY); sh('blockdev', '--flushbufs', self.dev); os.sync()
    def end(self):
        for p in ('old', 'new'):
            if os.path.ismount(ROOM / p): try_('umount', ROOM / p)
        for n in list(self.up): try_('dmsetup', 'remove', '--retry', n)
        if self.loop: try_('losetup', '-d', self.loop)
        try_('umount', ROOM)
def mounted(dev, name, how):
    p = ROOM / name; p.mkdir(exist_ok=True); sh('mount', '-t', 'ext4', '-o', how + ',nosuid,nodev,noexec', dev, p); return p

# ------------------------------------------------------------ what is there, before and after
def census(top):
    """{place: (number, size, folder?)} and what has a name but can't be opened. What programs keep only to be quicker is left out."""
    there, dead = {}, []
    def go(d, at):
        try:
            with os.scandir(d) as l: names = [e.name for e in l]
        except OSError: dead.append(at + '/'); return
        for n in names:
            p, q = os.path.join(d, n), f'{at}/{n}' if at else n
            try: s = os.lstat(p)
            except OSError: dead.append(q); continue
            f = stat.S_ISDIR(s.st_mode); there[q] = (s.st_ino, 0 if f else s.st_size, f)
            if f and q != '.cache': go(p, q)
    go(str(top), ''); return there, dead
def whole(p):
    """Can all of it be read?"""
    try:
        with open(p, 'rb') as f:
            while f.read(1 << 20): pass
        return True
    except OSError: return False
KINDS = [(b'%PDF', '.pdf'), (b'\x89PNG', '.png'), (b'\xff\xd8\xff', '.jpg'), (b'GIF8', '.gif'), (b'RIFF', '.webp'), (b'ID3', '.mp3'), (b'OggS', '.ogg'), (b'fLaC', '.flac'), (b'SQLite', '.sqlite'), (b'{\\rtf', '.rtf'), (b'\xd0\xcf\x11\xe0', '.doc')]
def ending(p):
    try:
        with open(p, 'rb') as f: d = f.read(4096)
        if d[:4] == b'PK\3\4':
            import zipfile
            try: n = set(zipfile.ZipFile(p).namelist())
            except (OSError, zipfile.BadZipFile, ValueError): return '.zip'
            return '.docx' if 'word/document.xml' in n else '.xlsx' if 'xl/workbook.xml' in n else '.pptx' if 'ppt/presentation.xml' in n else '.odt' if 'content.xml' in n else '.zip'
        for k, e in KINDS:
            if d.startswith(k): return e
        if d[4:8] == b'ftyp': return '.mp4'
        if b'\0' not in d: d.decode('utf-8') if len(d) < 4096 else d[:4000].decode('utf-8', 'ignore'); return '.html' if b'<html' in d[:600].lower() else '.txt'
    except (OSError, UnicodeDecodeError): pass
    return ''
def free(p):
    n, q = 2, p
    while os.path.lexists(q): q = p.with_name(f'{p.stem} {n}{p.suffix}'); n += 1
    return q
STANDARD = ('Documents', 'Downloads', 'Media', 'Pictures', 'Bin', 'Maya', '.config', '.local', '.mozilla', '.networks', '.bluetooth')
def remember(home):
    """The numbers of the folders that every stick has, so that they get their names back when the list of them is lost."""
    try:
        d = {str(os.lstat(os.path.join(home, n)).st_ino): n for n in STANDARD if os.path.isdir(os.path.join(home, n))}
        if not PLACES.exists() or json.loads(PLACES.read_text()) != d: PLACES.write_text(json.dumps(d))
    except (OSError, ValueError) as e: note('places:', e)
def belongs(p):
    """A folder that lost its name, known by what is in it."""
    try: n = set(os.listdir(p))
    except OSError: return ''
    return 'Maya' if {'settings.json', 'conversation.json'} <= n else '.mozilla' if 'firefox' in n and len(n) < 6 else '.config' if 'maya' in n and {'drive.json', 'mail.json'} & set(os.listdir(p / 'maya') if (p / 'maya').is_dir() else []) else '.networks' if n and all(x.endswith('.nmconnection') for x in n) else ''
def gather(top, before=(), put=None):
    """What lies in lost+found goes where the user sees it: to its old place when that is known, else in a folder of its own.
    Returns (back in place, loose pieces, left: not the user's own)."""
    lost = top / 'lost+found'; back, loose, left = [], [], 0
    if os.stat(top).st_uid != OWNER[0]: os.chown(top, *OWNER); os.chmod(top, 0o700)      # the top folder itself had to be made anew
    if not lost.is_dir(): return back, loose, left
    try: was = {int(k): v for k, v in json.loads(PLACES.read_text()).items() if v in STANDARD}
    except (OSError, ValueError, AttributeError): was = {}
    was.update({v[0]: k for k, v in dict(before).items() if not k.startswith('lost+found/')}); n = {True: 0, False: 0}
    for p in sorted(lost.iterdir(), key=lambda p: (len(p.name), p.name)):
        try: s = os.lstat(p)
        except OSError: left += 1; continue
        f = stat.S_ISDIR(s.st_mode); home = belongs(p) if f and p.name.startswith('#') else ''; old = was.get(s.st_ino) or home
        if old and not os.path.lexists(top / old) and (top / old).parent.is_dir(): os.rename(p, top / old); back.append(old); continue
        if old and f and home:   # a new, nearly empty one has taken its place already
            os.rename(top / old, free(top / (old + '.new'))); os.rename(p, top / old); back.append(old); continue
        if s.st_uid != OWNER[0] or not (f or stat.S_ISREG(s.st_mode)) or not f and not s.st_size: left += 1; continue
        put = put or folder(top); n[f] += 1; to = free(put / (pathlib.PurePath(old).name if old else p.name if not p.name.startswith('#') else f'Folder {n[f]}' if f else f'Piece {n[f]}{ending(p)}')); os.rename(p, to); loose.append(str(to.relative_to(top)))
    return back, loose, left
OWNER = [1000, 1000]
def folder(top):
    a = top / FOUND; a.mkdir(exist_ok=True); b = free(a / time.strftime('%-d %B %Y')); b.mkdir()
    for p in (a, b): os.chown(p, *OWNER)
    return b

# ------------------------------------------------------------ the changes, written down before they are made
def box(key, name):
    from cryptography.hazmat.primitives import hashes; from cryptography.hazmat.primitives.ciphers.aead import AESGCM; from cryptography.hazmat.primitives.kdf.hkdf import HKDF
    return AESGCM(HKDF(hashes.SHA256(), 32, name, b'maya-os mend').derive(key))
def face(dev):
    """The first block says when the files were last opened for writing. So the changes are never laid over anything newer."""
    with open(dev, 'rb') as f: f.seek(1024); return hashlib.sha256(f.read(1024)).hexdigest()
def write_down(t, key, old, new, out):
    n = t.used()
    if n + (200 << 20) > shutil.disk_usage(REDO.parent).free: note('no room to write the changes down first'); return False
    salt = os.urandom(16); b = box(key, salt); tmp = REDO.with_name('mend.new')
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'wb') as f, open(t.cow, 'rb') as c:
        f.write(b'MEND1\n' + salt + struct.pack('>Q', n)); at = 0
        def put(d):
            nonlocal at; e = b.encrypt(at.to_bytes(12, 'big'), d, None); f.write(struct.pack('>I', len(e)) + e); at += 1
        put(json.dumps([old, new, out]).encode())
        while n > 0: d = c.read(min(n, 1 << 20)); put(d); n -= len(d)
        f.flush(); os.fsync(f.fileno())
    os.replace(tmp, REDO); d = os.open(REDO.parent, os.O_RDONLY); os.fsync(d); os.close(d); return True
def forget_it(): REDO.unlink(missing_ok=True); REDO.with_name('mend.new').unlink(missing_ok=True)
def again(dev, key, say):
    """A repair that a power cut broke off. What came of it, when it was finished now."""
    if not REDO.exists(): REDO.with_name('mend.new').unlink(missing_ok=True); return None
    t = None
    try:
        with open(REDO, 'rb') as f:
            if f.read(6) != b'MEND1\n': raise Bad('odd')
            b = box(key, f.read(16)); f.read(8); at = 0
            def take():
                nonlocal at; h = f.read(4)
                if not h: return b''
                d = b.decrypt(at.to_bytes(12, 'big'), f.read(struct.unpack('>I', h)[0]), None); at += 1; return d
            *faces, out = json.loads(take())
            if face(dev) not in faces: raise Bad('the files were used since then')
            def fill(c):
                while d := take(): c.write(d)
            say('The power went off during the repair. Going on with it. Leave the stick in.'); t = Trial(dev); t.size = 0; t.begin(fill); t.lay(say)
        note('a repair that was broken off is finished'); return out
    except Exception as e: note('the repair that was written down was not used:', repr(e)); return None
    finally:
        if t: t.end()
        forget_it()

# ------------------------------------------------------------ the whole of it
def names(l, most=12): return '\n'.join('- ' + x for x in l[:most]) + (f'\n- and {len(l) - most} more' if len(l) > most else '')
def many(n, one, more): return f'{n} {one if n == 1 else more}'
def deep(dev, key, say):
    """Repairs in memory first. Returns what came of it: {'state': 'repaired', …} or {'state': 'closed', 'trial': …}."""
    say('The stick reports damage. Looking at what a repair would do; nothing is changed yet.'); t = Trial(dev); why = ''
    try:
        t.start(); before, dead = None, []
        try: p = mounted(t.at, 'new', 'ro,noload'); before, dead = census(p); sh('umount', p); t.before = before
        except (subprocess.CalledProcessError, OSError) as e: note('before:', e); try_('umount', ROOM / 'new')
        undo = ROOM / 'undo'; log = ''; sound = False; note_old = t.size > 256 << 20   # the blocks as they were, as long as there is room for them
        for n in range(5):
            r = check(t.at, '-fy', *(['-z', undo] if note_old else []), say=say, words='Trying the repair in memory'); log += r.words; t.used(); bad = note_old and r.code & ~3; note_old = False
            if bad: undo.unlink(missing_ok=True)
            if r.unread and not (bad and re.search('(?i)undo|no space left', r.words)): raise Bad('the stick gives errors when it is read')
            if r.code == 0: sound = True; break
        if not sound: raise Bad('the repair does not come to an end')
        say('Comparing your files before and after the repair.'); p = mounted(t.at, 'new', 'rw,errors=continue'); after, gone = census(p); put = None
        here = {v[0] for v in after.values()}; missing, kept, saved = [], [], 0
        for k, (ino, size, f) in (before or {}).items():
            a = after.get(k)
            if k.startswith(('.cache', 'lost+found')) or f or a and a[1] >= size or not a and ino in here: continue
            missing.append(k)
        if missing:   # it could be opened before, and after the repair it is shorter or gone
            old = mounted(t.old(), 'old', 'ro,noload'); room = shutil.disk_usage(p).free - (50 << 20); ask = []
            for k in missing:
                o = old / k
                if not os.path.isfile(o) or os.path.islink(o) or not whole(o): continue
                n = os.path.getsize(o); room -= n
                if room < 0 or n > t.size // 3: raise Bad('a repair would lose files that can still be read now')
                put = put or folder(p); to = put / 'As they were before the repair' / k; to.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(o, to); kept.append(k); saved += k in after
                if k not in after and not os.path.lexists(p / k) and (p / k).parent.is_dir(): os.replace(to, p / k); os.chown(p / k, *OWNER); os.chmod(p / k, 0o600)
            sh('umount', old)
            if put:
                for x in [put, *put.rglob('*')]: os.chown(x, *OWNER)
        back, loose, left = gather(p, before or {}, put)
        now = census(p)[0]; nowin = {v[0] for v in now.values()}; lost = [k for k in missing if k not in kept and now.get(k, (0, -1))[1] < before[k][1]]
        lost += [x for x in dead if not x.endswith('/') and x not in now] + [k + '/' for k, v in (before or {}).items() if v[2] and k not in now and v[0] not in nowin]; lost = [x for x in lost if not x.startswith(('.cache', 'lost+found'))]; again_ = [x for x in now if before is not None and x not in before and x.split('/')[0] not in (FOUND, 'lost+found', '.cache') and x not in back and x not in kept]
        dirs = {**{v[0]: k + '/' for k, v in now.items() if v[2]}, 2: ''}      # a name whose file is gone altogether, in a folder that could not be opened before
        for name, d in re.findall(r"(?m)Entry '([^'\n]{1,200})' in .*? \((\d+)\) has (?:deleted/unused inode|an? invalid inode|invalid inode)", log):
            q = dirs.get(int(d), '') + name
            if name.isprintable() and '^' not in name and q not in now and q not in lost and not q.startswith(('.cache', 'lost+found')) and not any(k == name or k.endswith('/' + name) for k in now): lost.append(q)
        yours = lambda l: [x for x in l if not x.split('/')[0].startswith('.')]
        out = {'state': 'repaired', 'loose': len(loose), 'back': len(back) + len(yours(again_)), 'lost': yours(lost)[:200], 'hidden': len(lost) - len(yours(lost)), 'kept': saved, 'unknown': before is None, 'files': len([1 for k, v in now.items() if not v[2] and not k.startswith('.')]), 'folder': FOUND if (p / FOUND).is_dir() and (loose or saved) else ''}
        touched = {int(x) for x in re.findall(r'(?m)^(?:\S+: )?Inode (\d+)[ ,]', log)}; out['doubt'] = [k for k, v in now.items() if v[0] in touched and not v[2] and k not in lost and not k.split('/')[0].startswith('.') and not k.startswith((FOUND, 'lost+found'))][:200]
        out['words'] = tell(out)
        old = put / 'As they were before the repair' if put else None
        if old and old.is_dir():   # what went back to its own place left empty folders here
            for d in sorted([old, *(d for d in old.rglob('*') if d.is_dir())], key=lambda d: -len(d.parts)):
                if not any(d.iterdir()): d.rmdir()
        if put and not any(put.iterdir()): put.rmdir(); put = None
        if loose or saved or out['lost'] or len(out['doubt']) > 4:
            put = put or (p / pathlib.PurePath(loose[0]).parent if loose else folder(p)); w = put / 'What happened.txt'
            w.write_text(f'{time.strftime("%-d %B %Y, %H:%M")}\n\n{out["words"]}\n' + (f'\nCould not be saved, or only in part:\n{names(out["lost"], 200)}\n' if out['lost'] else '') + (f'\nTouched by the damage, so look whether they are as they should be:\n{names(out["doubt"], 200)}\n' if out['doubt'] else '') + (f'\nLoose pieces, in this folder:\n{names([pathlib.PurePath(x).name for x in loose], 200)}\n' if loose else '')); os.chown(w, *OWNER); out['folder'] = FOUND
        keep = p / '.repair'; keep.mkdir(mode=0o700, exist_ok=True); stamp = time.strftime('%Y-%m-%d %H.%M')   # for whoever has to look closer one day: what was said, and the blocks as they were
        (keep / f'{stamp}.txt').write_text(log[:400_000])
        if undo.exists() and undo.stat().st_size < min(64 << 20, shutil.disk_usage(p).free // 4): shutil.copyfile(undo, keep / f'{stamp}.e2undo')
        for x in sorted(keep.glob('*'), key=lambda x: x.stat().st_mtime)[:-6]: x.unlink()
        sh('umount', p); sh('tune2fs', '-c', EVERY, '-C', '0', '-i', '0', '-e', 'continue', t.at)
        r = check(t.at, '-fn', say=say, words='Checking the repaired picture')
        if r.code or r.unread: raise Bad('the repaired files are not sound')
        t.used(); sh('blockdev', '--flushbufs', t.at); os.sync()
        safe = write_down(t, key, face(dev), face(t.at), out) if key else False; note('changes:', t.used(), 'bytes, written down first:', safe)
        try: t.lay(say)
        except Exception: raise Bad('the stick did not take the changes')
        r = check(dev, '-fn', say=say, words='Making sure')
        if r.code or r.unread: raise Bad('the stick did not keep the changes')
        forget_it(); t.end(); return out
    except Exception as e:
        why = str(e) if isinstance(e, Bad) else 'the repair could not be tried out'; note('not repaired:', repr(e), getattr(e, 'stderr', ''))
        return {'state': 'closed', 'why': why, 'trial': t}
def tell(o):
    w = ['The stick had damage in the part that holds your files. It is repaired.']
    if o['unknown']: w.append('It was so bad that I can’t say what was there before. Look whether something is missing.')
    elif not o['lost']: w.append('Everything that could be opened before is still there.')
    if o['back']: w.append(f'{many(o["back"], "file or folder that could not be opened is", "files and folders that could not be opened are")} back in place.')
    if o['loose']: w.append(f'{many(o["loose"], "piece", "pieces")} had lost their name and place. They are in the folder “{FOUND}”.' if o['loose'] > 1 else f'1 piece had lost its name and place. It is in the folder “{FOUND}”.')
    if o['kept']: w.append(f'{many(o["kept"], "file", "files")} would have been cut short by the repair, so I kept a copy as it was before.' if o['kept'] == 1 else f'{o["kept"]} files would have been cut short by the repair, so I kept copies as they were before.')
    if o['lost']: w.append(f'Not saved, or only in part: {", ".join(pathlib.PurePath(x).name for x in o["lost"][:4])}{" and " + str(len(o["lost"]) - 4) + " more" if len(o["lost"]) > 4 else ""}.')
    if o['doubt']: w.append(f'The damage touched {", ".join(pathlib.PurePath(x).name for x in o["doubt"][:4])}{" and " + str(len(o["doubt"]) - 4) + " more" if len(o["doubt"]) > 4 else ""}, so look whether {"it is" if len(o["doubt"]) == 1 else "they are"} as {"it" if len(o["doubt"]) == 1 else "they"} should be.')
    w.append('A stick that gets damaged can be wearing out, so keep a copy of what matters somewhere else.'); return ' '.join(w)
def closed(dev, home, o):
    """Only for reading: what is written goes to memory. The repaired picture is shown when there is a sound one."""
    t = o.pop('trial'); src = None
    for n in ('old', 'new'):
        if os.path.ismount(ROOM / n): try_('umount', ROOM / n)
    def picture():
        if t.LAY in t.up: t.drop(t.LAY)
        if t.NAME not in t.up and t.loop: t.make(t.NAME, t.line('snapshot')); t.at = pathlib.Path('/dev/mapper', t.NAME)   # the changes that did not reach the stick still lie over it
        if check(t.at, '-fn').code: return None
        try: p = mounted(t.at, 'new', 'rw,errors=continue'); gather(p, getattr(t, 'before', None) or {}); sh('umount', p)      # in memory too
        except (OSError, subprocess.CalledProcessError) as e: note('gather:', e); try_('umount', ROOM / 'new')
        return t.at
    for make in (picture, lambda: t.old(), lambda: dev):
        try:
            d = make()
            if d: src = mounted(d, 'view', 'ro,noload'); break
        except Exception as e: note('view:', e)
    if not src: t.end(); raise RuntimeError('The stick is so damaged that Linux can’t open your files. Nothing on it was changed. Keep the stick, don’t set it up anew, and ask Claude for help.')
    try_('modprobe', 'overlay')
    for n in ('up', 'work'): (ROOM / n).mkdir(exist_ok=True)
    s = os.stat(src); os.chown(ROOM / 'up', s.st_uid, s.st_gid); os.chmod(ROOM / 'up', stat.S_IMODE(s.st_mode)); sh('mount', '-t', 'overlay', '-o', f'lowerdir={src},upperdir={ROOM}/up,workdir={ROOM}/work,nosuid,nodev', 'maya-locked', home)
    o['words'] = f'The stick has damage that I did not repair, because {o["why"]}. Nothing on it was changed. You can open your files and copy them, to Google Drive or another computer. What you write or change now is gone when the computer is switched off.'
def sound(dev, home):
    """Right after opening: goes through the folders, for a few seconds at most. Linux notices a damaged one when it is read."""
    end = time.monotonic() + 6; todo = [str(home)]; n = os.path.basename(os.path.realpath(dev))
    while todo and time.monotonic() < end:
        d = todo.pop(0)
        try:
            with os.scandir(d) as l: todo += [e.path for e in l if e.is_dir(follow_symlinks=False) and e.name != '.cache']
        except PermissionError: pass
        except OSError as e: note('damaged:', d.replace(str(home), ''), e.strerror); return False
    try: return not int(pathlib.Path('/sys/fs/ext4', n, 'errors_count').read_text())
    except (OSError, ValueError): return True
def mount(dev, home, say=lambda w: None, key=None):
    """Opens the files. key: a function that gives the key of the locked part, asked only when it is needed. Returns what the user
    should know, or None when there is nothing to say."""
    out = None
    if os.path.ismount(home): return None
    TOLD.unlink(missing_ok=True)
    k = lambda: (key() if key else None)
    if REDO.exists():
        try: secret = k()
        except Exception as e: secret = None; note('key:', repr(e))
        out = again(dev, secret, say) if secret else None
        if out: out['words'] += ' (The repair was broken off when the power went, and is finished now.)'
        else: forget_it()
    f = facts(dev); cut = f and f['cut']; r = check(dev, '-p', '-E', 'journal_only') if f else None; f = facts(dev) if f else None
    if f and not f['hurt'] and not r.unread and r.code < 4:
        begun = time.monotonic(); due = cut or f['due']
        def slow(w):
            if time.monotonic() - begun > 3: say(w)
        if due: r = check(dev, '-fn', say=slow)   # looks at everything and changes nothing
        if not r.unread and (not due or not serious(r)): r = check(dev, *(['-f'] if due and r.code else []), '-p', say=slow); ok = r.code < 4 and not r.unread
        else: ok = False
        if ok:
            if serious(r): note('small repairs:', *serious(r)[:30])
            if due: try_('tune2fs', '-c', EVERY, '-C', '0', '-i', '0', '-e', 'continue', dev)
            sh('mount', '-t', 'ext4', '-o', LIKE, dev, home)
            if not sound(dev, home): sh('umount', home); ok = False
        if ok:
            remember(home)
            try:
                back, loose, left = gather(pathlib.Path(home))
                if loose or back: out = {'state': 'repaired', 'lost': [], 'folder': FOUND if loose else '', 'words': f'I found {many(len(loose) + len(back), "piece", "pieces")} on the stick that had lost their place in an earlier repair. ' + (f'They are in the folder “{FOUND}” now.' if loose else 'They are back in place.')}
            except OSError as e: note('gather:', e)
            return say_later(out)
    if r: note('quick check:', r.code, r.words[-1500:])
    try: secret = k()
    except Exception as e: secret = None; note('key:', repr(e))
    o = deep(dev, secret, say)
    if o['state'] == 'closed': closed(dev, home, o)
    else: sh('mount', '-t', 'ext4', '-o', LIKE, dev, home); remember(home)
    return say_later(o)
def told():
    try: return json.loads(TOLD.read_text())['words']
    except (OSError, ValueError, KeyError): return None
def say_later(o):
    """For the gate, which waits until it was read, and for Maya, who can talk about it."""
    if o: TOLD.write_text(json.dumps(o)); TOLD.chmod(0o644)
    return o
