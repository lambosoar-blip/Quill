#!/usr/bin/python3
"""Starts Maya and watches over her, from outside: when she stops answering she is started again, and nothing else is touched.
maya.py writes a letter here every two seconds ("l": her program runs, "p": her page answered). When letters stay away for long it is
written down where she was stuck (Maya/stuck.txt and a line in problems.txt), and then only what hangs is ended: her page, or her whole
program. The browser and other programs are not her children any more and go on. A slow computer is not taken for a stuck one: as long
as she works, or waits for the stick or for memory, she gets much more time; and while the computer sleeps no time passes here.
When she hangs again and again, first her moving picture is left out, then the user is asked (rescue.py)."""
import glob, os, pathlib, select, signal, struct, subprocess, sys, time
HERE = pathlib.Path(__file__).resolve().parent; HERS = pathlib.Path(os.environ.get('MAYA_FILES') or pathlib.Path.home(), 'Maya')
RUN = pathlib.Path(os.environ.get('XDG_RUNTIME_DIR') or '/tmp'); STILL = RUN / 'maya-still'; AGAIN = RUN / 'maya-again'; STACKS = RUN / 'maya-stacks'
FAST = float(os.environ.get('MAYA_PATIENCE') or 1)                     # for tests: a part of every wait
IDLE, BUSY, WAITING, START = (n * FAST for n in (40, 120, 240, 420))   # seconds without an answer: doing nothing, working, waiting for the stick, starting
LATELY, MANY = 1800, 4                                                 # so many times within half an hour: the user is asked
TICK = os.sysconf('SC_CLK_TCK')

# ------------------------------------------------------------ what a program is doing
def stat(pid, tid=None):
    """(name, state, parent, processor time, times it waited for the stick to bring memory back)"""
    try: s = open(f'/proc/{pid}/task/{tid}/stat' if tid else f'/proc/{pid}/stat').read()
    except OSError: return None
    f = s[s.rindex(')') + 2:].split(); return s[s.index('(') + 1:s.rindex(')')], f[0], int(f[1]), (int(f[11]) + int(f[12])) / TICK, int(f[9])
def family(pid):
    """This program and everything it started that still belongs to it."""
    kids = {}
    for d in os.listdir('/proc'):
        if d.isdigit():
            s = stat(d)
            if s: kids.setdefault(s[2], []).append(int(d))
    out = [pid]
    for p in out: out += kids.get(p, [])
    return out
def hers(pid): return [p for p in family(pid) if p == pid or (stat(p) or ('',))[0].startswith('WebKit')]
class Work:
    """Whether somebody works or waits, from one look to the next."""
    def __init__(self): self.was = {}; self.at = 0; self.kind = 'idle'
    def look(self, pids):
        now = time.monotonic(); gap = now - self.at
        if gap < 4 * FAST: return self.kind
        new, used, brought, blocked = {}, 0, 0, False
        for p in pids:
            s = stat(p)
            if not s: continue
            new[p] = s[3], s[4]; a = self.was.get(p, new[p]); used += s[3] - a[0]; brought += s[4] - a[1]
            try: blocked = blocked or any((stat(p, t) or 'xx')[1] == 'D' for t in os.listdir(f'/proc/{p}/task'))
            except OSError: pass
        self.was, self.at = new, now; self.kind = 'waiting' if blocked or brought > 20 * gap else 'busy' if used > .3 * gap or crowded() else 'idle'
        return self.kind
def crowded():
    """Others keep the processor so busy that she hardly gets a turn."""
    try: return float(open('/proc/pressure/cpu').read().split('avg10=')[1].split()[0]) > 60
    except (OSError, IndexError, ValueError): return False

# ------------------------------------------------------------ where it was stuck
def maps(pid):
    out = []
    for l in open(f'/proc/{pid}/maps'):
        f = l.split(None, 5); a, b = (int(x, 16) for x in f[0].split('-'))
        if 'x' in f[1]: out.append((a, b, int(f[2], 16), f[5].strip() if len(f) > 5 else ''))
    return out
class Names:
    """The names of functions that a library shows to others; the nearest one before an address says much of where it was."""
    kept = {}
    def __init__(self, path):
        import mmap; self.syms, self.seg = [], []
        try:
            with open(path, 'rb') as f: d = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
            if d[:5] != b'\x7fELF\2': return
            ph, sh = struct.unpack_from('<QQ', d, 32); n, = struct.unpack_from('<H', d, 56); sn, = struct.unpack_from('<H', d, 60)
            for i in range(n):
                t, fl, off, va, _, size = struct.unpack_from('<IIQQQQ', d, ph + 56 * i)
                if t == 1: self.seg.append((off, off + size, va))
            heads = [struct.unpack_from('<IIQQQQIIQQ', d, sh + 64 * i) for i in range(sn)]
            for h in heads:
                if h[1] == 11:
                    names = heads[h[6]][4]
                    for o in range(h[4], h[4] + h[5], 24):
                        nm, info, _, sec, val, size = struct.unpack_from('<IBBHQQ', d, o)
                        if info & 15 == 2 and sec: self.syms.append((val, size, names + nm))
            self.syms.sort(); self.d = d
        except (OSError, struct.error, ValueError, IndexError): self.syms = []
    def at(self, off):
        import bisect; va = next((off - a + v for a, b, v in self.seg if a <= off < b), off); i = bisect.bisect(self.syms, (va, 1 << 62, 0)) - 1
        if i < 0: return ''
        val, size, n = self.syms[i]; end = self.d.find(b'\0', n); far = va - val
        return f'{self.d[n:end].decode("ascii", "replace")[:90]}+{far:#x}' if far < max(size, 1) else ''
def where(pid, a, m):
    for lo, hi, off, path in m:
        if lo <= a < hi:
            o = a - lo + off
            if not path.startswith('/'): return path or 'made while running'
            if path not in Names.kept: Names.kept[path] = Names(path)
            n = Names.kept[path].at(o); return f'{os.path.basename(path)}+{o:#x}' + (f' ({n})' if n else '')
def stacks(pid, most=24, depth=14):
    """Each thread: what it waits for, and the places in the programs that lie on its stack. Not exact (old places may lie there
    too), but it needs no other program."""
    out = []
    try: m = maps(pid); mem = open(f'/proc/{pid}/mem', 'rb', buffering=0)
    except OSError as e: return [f'  {e.strerror}']
    with mem:
        for n, tid in enumerate(sorted(os.listdir(f'/proc/{pid}/task'), key=int)):
            s = stat(pid, tid)
            if not s: continue
            if n >= most: out.append('  … and more threads'); break
            try: w = open(f'/proc/{pid}/task/{tid}/wchan').read()
            except OSError: w = ''
            out.append(f'  thread {tid} {s[0]}, {s[1]}, {s[3]:.1f} s of work, waits in {w or "?"}')
            try: f = open(f'/proc/{pid}/task/{tid}/syscall').read().split()
            except OSError: continue
            if len(f) < 3: continue
            sp, pc = int(f[-2], 16), int(f[-1], 16); got = [where(pid, pc, m)]
            try: mem.seek(sp); d = mem.read(12000)
            except (OSError, ValueError, OverflowError): d = b''
            for (a,) in struct.iter_unpack('<Q', d[:len(d) // 8 * 8]):
                if len(got) >= depth: break
                if a > 4096:
                    x = where(pid, a, m)
                    if x and x != got[-1]: got.append(x)
            out += ['    ' + x for x in got if x]
    return out
def write(words, more):
    """In a process of its own: when the stick is what hangs, the guard must not hang with it."""
    if os.fork(): 
        end = time.monotonic() + 8
        while time.monotonic() < end:
            if os.waitpid(-1, os.WNOHANG)[0]: return
            time.sleep(.1)
        return
    try:
        t = time.strftime('%F %T')
        with open(HERS / 'problems.txt', 'a') as f: f.write(f'{t}  {words}\n'); f.flush(); os.fsync(f.fileno())
        p = HERS / 'stuck.txt'; old = p.read_text('utf-8', 'replace') if p.exists() else ''
        new = (f'==== {t}  {words}\n' + '\n'.join(more) + '\n\n' + old)[:150_000]; q = HERS / '.stuck.new'
        with open(q, 'w') as f: f.write(new); f.flush(); os.fsync(f.fileno())
        os.replace(q, p)
    except OSError as e: print('keeper:', e, file=sys.stderr)
    os._exit(0)

# ------------------------------------------------------------ the watch
class Keeper:
    def __init__(self): self.times = []; self.child = None; self.ended = False
    def start(self):
        r, w = os.pipe(); os.set_blocking(r, False); os.set_blocking(w, False); STACKS.unlink(missing_ok=True)
        self.child = subprocess.Popen([sys.executable or 'python3', str(HERE / 'maya.py')], pass_fds=[w], env={**os.environ, 'MAYA_BEAT': str(w), 'MAYA_STACKS': str(STACKS)}); os.close(w)
        self.pipe = r; now = time.monotonic(); self.loop = self.page = now; self.up = False; self.work = Work(); self.ended_page = 0; self.looked = now; self.alive = False
    def hear(self):
        now = time.monotonic()
        try: d = os.read(self.pipe, 4096)
        except BlockingIOError: return
        if b'l' in d or b'p' in d: self.loop = now; self.alive = True
        for c in d:
            if c == ord('p'): self.page = now; self.up = True; self.ended_page = 0
            elif c == ord('u'): self.page = now; self.up = False      # a page is being opened
    def wait(self):
        """Until she ends (returns her code), or hangs (returns what hangs)."""
        while True:
            select.select([self.pipe], [], [], max(.05, FAST)); now = time.monotonic(); late = now - self.looked - FAST * 3; self.looked = now
            if late > 0: self.loop += late; self.page += late      # everything stood still, this watch too: that time doesn't count
            self.hear(); code = self.child.poll()
            if code is not None: os.close(self.pipe); return code
            if self.asked: self.asked = False; return 'asked'
            a, b = now - self.loop, now - self.page
            if max(a, b) < 15 * FAST: self.work.kind = 'idle'; self.work.at = 0; continue
            kind = self.work.look(hers(self.child.pid)); most = {'idle': IDLE, 'busy': BUSY, 'waiting': WAITING}[kind]
            if a > (most if self.alive else START): return 'program'
            if b > (most if self.up else START) and a < 15 * FAST: return 'page'
    def note(self, what, words=''):
        now = time.monotonic(); gone = round(now - (self.loop if what == 'program' else self.page)); pids = hers(self.child.pid); more = [f'  load {open("/proc/loadavg").read().split()[0]}, she was {self.work.kind}']
        try: os.kill(self.child.pid, signal.SIGRTMIN + 6); time.sleep(.7); more += ['her program, in Python:'] + STACKS.read_text('utf-8', 'replace').splitlines()[-120:]
        except OSError: pass
        for p in pids:
            s = stat(p)
            if s and not s[0].startswith('WebKitNetwork'): more += [f'{s[0]} ({p})'] + stacks(p)
        write(f'guard: {words}' if words else f'guard: her {what} gave no answer for {gone} seconds and was started again', more)
    def end_her(self):
        pids = hers(self.child.pid); voice = [p for p in family(self.child.pid) if b'/speak' in cmd(p) or b'voice.py' in cmd(p)]
        for p in [self.child.pid, *pids, *voice]:
            try: os.kill(p, signal.SIGKILL)
            except OSError: pass
        try: self.child.wait(20)
        except subprocess.TimeoutExpired: pass
        os.close(self.pipe)
    def again(self, why):
        """Counts, and says whether she may start by herself once more."""
        now = time.monotonic(); self.times = [t for t in self.times if now - t < LATELY] + [now]
        if len(self.times) >= 2: STILL.touch()
        AGAIN.write_text(why)
        if len(self.times) < MANY: return True
        self.times = []; r = subprocess.run([sys.executable or 'python3', str(HERE / 'rescue.py'), 'often'], env={**os.environ, 'MAYA_RESCUE': 'keeper'}).returncode; return True if r in (0, 1) else time.sleep(60) or True
    def run(self):
        def stop(*a): self.ended = True; self.child and self.child.poll() is None and self.child.terminate(); sys.exit(0)
        signal.signal(signal.SIGTERM, stop); signal.signal(signal.SIGHUP, stop); signal.signal(signal.SIGUSR2, lambda *a: setattr(self, 'asked', True)); self.asked = False
        self.start()
        while True:
            r = self.wait()
            if r == 0: return      # she wants to start anew herself (a new version): the whole session does
            if r == 'page':
                self.note('page')
                if not self.ended_page:
                    self.again('page'); self.ended_page = time.monotonic(); self.page = time.monotonic(); self.up = False
                    for p in hers(self.child.pid):
                        if (stat(p) or ('',))[0].startswith('WebKitWeb'): os.kill(p, signal.SIGKILL)
                    continue
                self.end_her()
            elif r == 'program': self.note('program'); self.end_her()
            elif r == 'asked': self.note('program', 'started again as the user asked'); self.end_her(); AGAIN.write_text('asked'); self.start(); continue
            else: write(f'guard: her program ended by itself ({r}) and was started again', []); time.sleep(1)
            self.again('program'); self.start()
def cmd(p):
    try: return open(f'/proc/{p}/cmdline', 'rb').read()
    except OSError: return b''
if __name__ == '__main__': Keeper().run()
