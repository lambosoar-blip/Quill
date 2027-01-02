#!/usr/bin/python3
"""Moves everything to a bigger stick, from this one while it runs, without the internet. As a program it runs as root (sudo knows it by
name, without arguments); as a module it only looks which stick was plugged in. The page is web/move.html.

Which disk is never guessed. Linux counts every disk that it meets (diskseq), and the page notes the count when it opens: only what
was plugged in after that is ever offered, only on USB, never the disk that this system runs from or any disk of which a part is in
use. Here, as root, all of that is looked at once more, and that it is still the same one. This stick is only read.

The new stick gets the same four parts as this one (disk.py). Its start-up file is written last, when everything has been read back
from it and compared, so a stick on which this was broken off does not start, and can't be mistaken for a good one."""
import contextlib, json, os, pathlib, re, secrets, shutil, signal, stat, subprocess, sys, threading, time
BLOCK = pathlib.Path('/sys/class/block')
SLACK = 600_000_000                      # what has to be free on the new one beside all that is copied
SKIP = {'.cache', '.thumbnails'}         # programs make these again

# ------------------------------------------------------------ looking, without any rights
def word(p):
    try: return p.read_text(errors='replace').strip()
    except OSError: return ''
def num(p):
    try: return int(word(p))
    except ValueError: return 0
def own():
    """The disks that this system stands on: its root, and whatever lies under anything that is mounted or opened."""
    out = set()
    def under(d):
        d = os.path.basename(os.path.realpath(d))
        for s in (BLOCK / d / 'slaves').glob('*'): under(s.name)
        r = (BLOCK / d).resolve(); out.add(r.parent.name if (r / 'partition').exists() else d)
    for l in pathlib.Path('/proc/self/mounts').read_text().splitlines() + pathlib.Path('/proc/swaps').read_text().splitlines():
        if l.startswith('/dev/'): under(l.split()[0].encode().decode('unicode_escape'))
    for d in BLOCK.glob('dm-*'): under(d.name)
    return out
def last(): return max([num(d / 'diskseq') for d in BLOCK.iterdir()] or [0])
def disks(since):
    """USB disks that came after the count `since`, and are not in use."""
    mine, out = own(), []
    for d in sorted(BLOCK.iterdir()):
        r = d.resolve(); n = d.name
        if not re.fullmatch(r'sd[a-z]+|mmcblk\d+|nvme\d+n\d+', n) or (d / 'partition').exists() or '/usb' not in str(r) or n in mine: continue
        seq, size = num(d / 'diskseq'), num(d / 'size') * 512
        if seq <= since or not size or word(d / 'ro') == '1': continue
        what = []
        try:
            for p in json.loads(subprocess.run(['lsblk', '-J', '-b', '-o', 'NAME,LABEL,PARTLABEL,FSTYPE,SIZE', f'/dev/{n}'], capture_output=True, text=True, timeout=8).stdout)['blockdevices'][0].get('children') or []: what.append({'name': p.get('label') or p.get('partlabel') or '', 'kind': p.get('fstype') or '', 'size': int(p.get('size') or 0)})
        except (OSError, ValueError, KeyError, IndexError, subprocess.TimeoutExpired): pass
        name = re.sub(r'\s+', ' ', f'{word(d / "device/vendor")} {word(d / "device/model")}').strip()
        out.append({'dev': n, 'seq': seq, 'size': size, 'name': name or 'USB stick', 'stick': word(d / 'removable') == '1', 'parts': what[:6]})
    return out
def need(home):
    """What has to fit: [all of it, the part with Maya OS, the files]."""
    a, b = os.statvfs('/'), os.statvfs(home); sys_, files = (a.f_blocks - a.f_bfree) * a.f_frsize, (b.f_blocks - b.f_bfree) * b.f_frsize
    return {'all': int(system_room(0) + files * 1.03 + SLACK), 'system': sys_, 'files': files}
def system_room(size, files=0):
    """How large Maya OS's own part gets: as it is now, and with more air for updates on a stick that has room for it."""
    a = os.statvfs('/'); here = max(a.f_blocks * a.f_frsize * 104 // 100 >> 20 << 20, 3450 << 20)
    return max(here, 5000 << 20) if size > 14_000_000_000 and size - files * 1.5 > 9_000_000_000 else here

# ------------------------------------------------------------ doing it, as root
class No(Exception): pass
class Stopped(Exception): pass
stop = threading.Event()
def tell(**m): print(json.dumps(m), flush=True)
def sh(*c, **k):
    r = subprocess.run([str(x) for x in c], capture_output=True, text='input' not in k or isinstance(k['input'], str), env={**os.environ, 'LC_ALL': 'C', 'PATH': '/usr/sbin:/usr/bin:/sbin:/bin'}, **k)
    if r.returncode: e = r.stderr if isinstance(r.stderr, str) else r.stderr.decode('utf-8', 'replace'); raise No(f'{c[0]}: {e.strip()[-300:] or r.returncode}')
    return r.stdout
def try_(*c): return subprocess.run([str(x) for x in c], capture_output=True)
def halted():
    if stop.is_set(): raise Stopped
def sure(d):
    """Is this still the very stick that the user chose, and one that may be erased?"""
    l = [x for x in disks(int(d['since'])) if x['dev'] == d['dev'] and x['seq'] == d['seq'] and x['size'] == d['size']]
    if not l: raise No('The stick that you chose is not there any more, or something uses it. Nothing was erased.')
    return f'/dev/{l[0]["dev"]}'
def used(p): s = os.statvfs(p); return (s.f_blocks - s.f_bfree) * s.f_frsize
def running(c, words, at, of, place, start):
    """A long command, with how far it is from how full the new part gets."""
    p = subprocess.Popen([str(x) for x in c], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, env={**os.environ, 'LC_ALL': 'C'}); out = []
    t = threading.Thread(target=lambda: out.extend(p.stderr), daemon=True); t.start()
    while p.poll() is None:
        if stop.wait(.7): p.terminate(); p.wait(); raise Stopped
        tell(words=words, part=at + (of - at) * min(1, used(place) / max(1, start)))
    t.join(); return [l.strip() for l in out]
def lost(said):
    """What `cp` could not read, by its name."""
    out = []
    for l in said:
        m = re.search(r"(?:error reading|cannot open|cannot stat|failed to access) '(.*)'", l)
        if m: out.append(m[1])
        elif re.search('No space left', l): raise No('The new stick is full. It is smaller than it says, or faulty.')
        elif re.search('writing|Input/output|cannot create|failed to', l): raise No('The new stick does not take what is written to it: ' + l[-160:])
    return out
def things(top, skip=()):
    for base, dirs, files in os.walk(top):
        r = os.path.relpath(base, top); dirs[:] = [d for d in dirs if os.path.normpath(os.path.join(r, d)) not in skip]
        for n in dirs + files: yield os.path.normpath(os.path.join(r, n))
def differs(a, b):
    """'' when they are the same, with their rights, owner and content; else what is different."""
    try: x = os.lstat(a)
    except OSError: return 'gone'           # the original went away meanwhile
    try: y = os.lstat(b)
    except OSError: return 'missing'
    if stat.S_IFMT(x.st_mode) != stat.S_IFMT(y.st_mode): return 'kind'
    if (x.st_uid, x.st_gid) != (y.st_uid, y.st_gid) or not stat.S_ISLNK(x.st_mode) and stat.S_IMODE(x.st_mode) != stat.S_IMODE(y.st_mode): return 'rights'
    if stat.S_ISLNK(x.st_mode): return '' if os.readlink(a) == os.readlink(b) else 'link'
    if not stat.S_ISREG(x.st_mode): return ''
    if x.st_size != y.st_size or x.st_mtime_ns != y.st_mtime_ns: return 'size'
    with open(a, 'rb') as f, open(b, 'rb') as g:
        while True:
            try: p = f.read(1 << 20)
            except OSError: return 'unread'
            if p != g.read(1 << 20): return 'content'
            if not p: return ''
def compare(src, dst, skip, words, at, of, total, bad):
    """Reads everything back from the new stick. What has changed here since is copied again; what still differs then is no good."""
    for turn in range(4):
        wrong, n, told = [], 0, 0
        for r in (things(src, skip) if not turn else again):
            halted(); a, b = f'{src}/{r}', f'{dst}/{r}'
            if r in bad: continue
            d = differs(a, b)
            if d == 'gone':
                if os.path.lexists(b): try_('rm', '-rf', '--', b)
            elif d == 'unread': bad.append(r)
            elif d: wrong.append(r)
            with contextlib.suppress(OSError): n += os.lstat(a).st_size if os.path.isfile(a) else 0
            if time.monotonic() - told > .6: told = time.monotonic(); tell(words=words, part=at + (of - at) * min(1, n / max(1, total)))
        if not wrong: return
        if turn == 3: raise No(f'After copying, {len(wrong)} files on the new stick are not the same as here, such as “{wrong[0]}”. The stick is probably faulty. Try another one.')
        again = sorted(wrong)
        for r in again:       # parents come first, and a folder only needs its own rights and date
            a, b = f'{src}/{r}', f'{dst}/{r}'; halted()
            if os.path.isdir(a) and not os.path.islink(a): os.makedirs(b, exist_ok=True); s = os.lstat(a); os.chown(b, s.st_uid, s.st_gid); os.chmod(b, stat.S_IMODE(s.st_mode)); continue
            if os.path.isdir(b) and not os.path.islink(b): try_('rm', '-rf', '--', b)
            os.makedirs(os.path.dirname(b), exist_ok=True); try_('cp', '-a', '--remove-destination', '--', a, b)
        os.sync(); forget(dst)
def forget(place):
    """What was just written is read from the stick itself, not from memory."""
    os.sync(); pathlib.Path('/proc/sys/vm/drop_caches').write_text('1')
def part(d, n): return d + ('p' if d[-1].isdigit() else '') + str(n)
def move(q):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import disk
    word_ = str(q['word'])
    if not disk.right(word_): raise No('That is not your start-up password.')
    d = sure(q); size = q['size']; old = disk.part(2)[0]
    if os.path.realpath(old) == os.path.realpath(d): raise No('That is the stick that Maya OS runs from.')
    want = need(str(disk.HOME))
    if size < want['all']: raise No(f'That stick is too small. {want["all"] / 1e9:.1f} GB are needed.')
    at = pathlib.Path('/run/maya-move'); at.mkdir(mode=0o700, exist_ok=True); s, n, h, e = (at / x for x in ('here', 'system', 'files', 'start')); [p.mkdir(exist_ok=True) for p in (s, n, h, e)]; name = 'maya-new'
    def clear():
        for p in (e, h, n, s): try_('umount', p)
        try_('cryptsetup', 'close', name)
    clear(); bad = []
    try:
        # From here on the new stick is erased. Until this line nothing was written to it.
        tell(words='Preparing the new stick', part=.01); try_('wipefs', '-a', d)
        sh('sgdisk', '-Z', d); ours = system_room(size, want['files']) >> 20
        sh('sgdisk', '-n', '1:2048:+1M', '-t', '1:8300', '-c', '1:maya-setup', '-n', '2:0:+64M', '-t', '2:ef00', '-c', '2:maya-start', '-n', f'3:0:+{ours}M', '-t', '3:8300', '-c', '3:maya-os', '-n', '4:0:0', '-t', '4:8309', '-c', '4:maya-home', d)
        for _ in range(12):
            try_('partx', '-u', d); try_('udevadm', 'settle', '-t', '10')
            if all(os.path.exists(part(d, i)) for i in range(1, 5)): break
            time.sleep(1)
        else: raise No('The parts of the new stick did not appear. Take it out, plug it in again and start over.')
        for i in range(1, 5): try_('wipefs', '-a', part(d, i))
        with open(part(d, 1), 'r+b') as f: f.write(b'\0' * 1048576)
        id3 = sh('blkid', '-p', '-s', 'UUID', '-o', 'value', disk.part(3)[1]).strip(); id2 = sh('blkid', '-p', '-s', 'UUID', '-o', 'value', disk.part(2)[1]).strip()
        if not re.fullmatch(r'[0-9a-f-]{36}', id3) or not re.fullmatch(r'[0-9A-F]{4}-[0-9A-F]{4}', id2): raise No('The start-up part of this stick could not be read.')
        sh('mkfs.ext4', '-q', '-F', '-m', '1', '-O', '^metadata_csum_seed,^orphan_file', '-L', 'maya-os', part(d, 3)); halted(); tell(words='Making its locked part, with the same password', part=.03)
        sh('cryptsetup', 'luksFormat', '-q', *disk.CIPHER, '--key-file', '-', part(d, 4), input=word_.encode()); sh('cryptsetup', 'open', '--allow-discards', '--key-file', '-', part(d, 4), name, input=word_.encode()); sh('mkfs.ext4', '-q', '-m', '1', '-L', 'maya-home', f'/dev/mapper/{name}')
        sh('mount', '--bind', '/', s); sh('mount', '-o', 'remount,ro,bind', s); sh('mount', '-o', 'noatime,commit=60', part(d, 3), n); sh('mount', '-o', 'noatime,commit=60', f'/dev/mapper/{name}', h); home = str(disk.HOME)
        all_ = want['system'] + want['files']; cut = lambda a, b: a + (b - a) * want['system'] / max(1, all_); mid, end = cut(.04, .5), .5
        out = lost(running(['cp', '-a', '--', f'{s}/.', n], 'Copying Maya OS', .04, mid, n, want['system']))
        if out: raise No(f'Maya OS itself could not be read whole from this stick, such as “{out[0]}”. Start the computer again and choose “Maya OS, check and repair the stick” in the first menu, then try once more.')
        for x in ('var/lib/maya/mend.redo', 'var/lib/maya/mend.places'): (n / x).unlink(missing_ok=True)
        rest = sorted(x for x in os.listdir(home) if x not in SKIP and x != 'lost+found'); base = used(h)
        said = running(['cp', '-a', '--', *[f'{home}/{x}' for x in rest], h], 'Copying your files', mid, end, h, want['files']) if rest else []
        bad += [os.path.relpath(x, home) for x in lost(said)]
        for x in SKIP & set(os.listdir(home)): o = os.lstat(f'{home}/{x}'); (h / x).mkdir(exist_ok=True); os.chown(h / x, o.st_uid, o.st_gid)
        o = os.stat(home); os.chown(h, o.st_uid, o.st_gid); os.chmod(h, stat.S_IMODE(o.st_mode)); tell(words='Writing the last of it', part=.5); forget(n); mid2 = cut(.52, .97)
        compare(str(s), str(n), {'var/lib/maya/mend.redo', 'var/lib/maya/mend.places', 'lost+found'}, 'Checking the copy of Maya OS', .52, mid2, want['system'], [])
        compare(home, str(h), SKIP | {'lost+found'}, 'Checking the copy of your files', mid2, .97, want['files'], bad)
        # Both sticks may be used for a while, so they must not take each other's backups for their own (backup.py).
        p = h / '.config/maya/backup.json'
        try: k = json.loads(p.read_text()); o = p.stat(); k['who'] = secrets.token_hex(3); t = p.with_suffix('.new'); t.write_text(json.dumps(k)); os.chmod(t, 0o600); os.chown(t, o.st_uid, o.st_gid); os.replace(t, p)
        except (OSError, ValueError): pass
        halted(); tell(words='Finishing. Leave both sticks in', part=.97); os.sync()
        for p in (h, n, s): sh('umount', p)
        for p in (part(d, 3), f'/dev/mapper/{name}'):
            r = subprocess.run(['e2fsck', '-f', '-p', p], capture_output=True, text=True)
            if r.returncode > 1: raise No('The new stick did not keep what was written to it. It is probably faulty.')
        sh('cryptsetup', 'close', name); sh('tune2fs', '-c', '40', '-U', id3, part(d, 3)); sh('e2fsck', '-f', '-n', part(d, 3))
        # The last thing: what makes it start.
        sh('mkfs.vfat', '-F', '32', '-n', 'MAYASTART', '-i', id2.replace('-', ''), part(d, 2)); sh('mount', part(d, 2), e); there = [x for x in subprocess.run(['findmnt', '-no', 'TARGET', disk.part(2)[1]], capture_output=True, text=True).stdout.split('\n') if x]
        src = there[0] if there else None
        if not src: src = str(at / 'old'); os.makedirs(src, exist_ok=True); sh('mount', '-o', 'ro', disk.part(2)[1], src)
        try:
            sh('cp', '-r', '--', f'{src}/.', e); forget(e); sh('umount', e); sh('mount', '-o', 'ro', part(d, 2), e)
            if try_('diff', '-r', src, e).returncode or not (e / 'EFI/BOOT/BOOTX64.EFI').exists(): raise No('The start-up part was not written well. The stick is probably faulty.')
        finally:
            if not there: try_('umount', src)
        sh('umount', e); try_('blockdev', '--flushbufs', d); os.sync(); tell(words='', part=1, done=True, lost=bad[:200], room=size)
    finally: clear()
def main():
    os.umask(0o022); q = json.loads(sys.stdin.readline())
    def hear():
        for l in sys.stdin:
            if l.strip() == 'stop': stop.set()
        stop.set()           # Maya is not there any more: nobody waits for it
    threading.Thread(target=hear, daemon=True).start(); signal.signal(signal.SIGTERM, lambda *a: stop.set())
    awake = None
    with contextlib.suppress(OSError): awake = subprocess.Popen(['systemd-inhibit', '--what=sleep:idle:handle-lid-switch', '--who=Maya OS', '--why=Moving to another stick', 'sleep', 'infinity'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try: move(q)
    except Stopped: tell(stopped=True, words='It was stopped. This stick is as it was; the new one is not finished and does not start.')
    except No as e: tell(problem=str(e))
    except Exception as e: tell(problem=f'Something went wrong: {e!r}. This stick is as it was.')
    finally:
        if awake: awake.terminate()

# ------------------------------------------------------------ for maya.py
m = None; going = None
def begin(d, word_):
    """Starts the program above, and passes on what it says."""
    global going
    if going and going.poll() is None: return 'It is going on already.'
    going = p = subprocess.Popen(['sudo', '-n', '/usr/lib/maya/move.py'] if not os.environ.get('MAYA_MOVE') else os.environ['MAYA_MOVE'].split(), stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    p.stdin.write(json.dumps({**d, 'word': word_}) + '\n'); p.stdin.flush()
    def read():
        end = False
        for l in p.stdout:
            try: x = json.loads(l)
            except ValueError: continue
            end = end or any(k in x for k in ('done', 'problem', 'stopped')); m.Maya.me.later('OS.got', 'move', x)
        if not end: m.Maya.me.later('OS.got', 'move', {'problem': 'It could not begin.' if p.wait() else 'It ended too early. This stick is as it was.'})
    threading.Thread(target=read, daemon=True).start(); return ''
def halt():
    if going and going.poll() is None: going.stdin.write('stop\n'); going.stdin.flush()
    return ''
if __name__ == '__main__': main()
