"""Her ear, for the voice chat (talk.js). It is open only while it is the user's turn to talk: all sound of the computer is
muted meanwhile, so that she never hears herself or music. A piece of speech ends with a pause; it stays in memory here
until the page has had Google write it down (`put_in`), and is never saved."""
import base64, collections, json, os, pathlib, select, shlex, struct, subprocess, threading, time
import numpy as np
m = None; tell = None     # maya.py puts itself here, and how to call the page
RATE, N = 16000, 512      # 32 ms at a time
PLACE = '"data":"@@what-the-user-said@@"'
KEPT = pathlib.Path(os.environ.get('MAYA_FILES') or pathlib.Path.home(), 'Maya'); MUTED = KEPT / 'muted.json'; CHOICE = KEPT / 'microphone.json'
speech = ''; turn = 0; door = threading.Lock()

def pactl(what):
    try: return json.loads(m.run('pactl', '-f', 'json', 'list', what, wait=5).stdout or '[]')
    except ValueError: return []
# ------------------------------------------------------------ silence around her
# What was muted here is written down first: the sound system remembers "muted" over a restart, and must not stay so.
def mute():
    names = [s['name'] for s in pactl('sinks') if not s.get('mute')]
    try: old = json.loads(MUTED.read_text())
    except (OSError, ValueError): old = []
    if names or old: m.keep(MUTED, json.dumps(sorted({*names, *old})))
    for n in names: m.run('pactl', 'set-sink-mute', n, '1', wait=4)
def unmute():
    try: names = json.loads(MUTED.read_text())
    except (OSError, ValueError): return
    for n in names: m.run('pactl', 'set-sink-mute', n, '0', wait=4)
    MUTED.unlink(missing_ok=True)
# ------------------------------------------------------------ microphones
def mics():
    out = []
    for s in pactl('sources'):
        if s.get('monitor_source') or '.monitor' in s['name'] or (s.get('properties') or {}).get('device.class') == 'monitor': continue
        ports = [p for p in s.get('ports') or [] if p.get('availability') != 'not available']
        for p in ports or [None]:
            out.append({'id': s['name'] + '|' + (p['name'] if p else ''), 'name': (p.get('description') if p else '') or s.get('description') or s['name'], 'of': s.get('description') or '', 'now': not p or p['name'] == s.get('active_port')})
    names = [x['name'] for x in out]
    for x in out:
        if names.count(x['name']) > 1 and x['of'] != x['name']: x['name'] += ', ' + x['of']
    want = chosen()
    if any(x['id'] == want for x in out):
        for x in out: x['now'] = x['id'] == want
    else:   # without a choice: the first real microphone, not the socket for a cable
        best = next((x for x in out if 'mic' in x['id'].split('|')[1].lower()), None) or next((x for x in out if x['now']), None)
        for x in out: x['now'] = x is best
    return out
def chosen():
    try: return json.loads(CHOICE.read_text())['id']
    except (OSError, ValueError, KeyError): return ''
def choose(ident): m.keep(CHOICE, json.dumps({'id': ident})); return mics()
def ready():
    """Makes the microphone audible, and gives the command that listens."""
    if os.environ.get('MAYA_EAR'): return shlex.split(os.environ['MAYA_EAR'])
    now = next((x for x in mics() if x['now']), None)
    if not now: return None
    source, port = now['id'].split('|')
    if port: m.run('pactl', 'set-source-port', source, port, wait=4)
    m.run('pactl', 'set-source-mute', source, '0', wait=4); m.run('pactl', 'set-source-volume', source, '100%', wait=4)
    return ['parec', '-d', source, '--raw', '--format=s16le', f'--rate={RATE}', '--channels=1', '--latency-msec=60']

# ------------------------------------------------------------ listening
WINDOW = np.hanning(N); LOW, HIGH = round(250 * N / RATE), round(3500 * N / RATE)
def loud(x): return 10 * np.log10(np.sum(np.abs(np.fft.rfft(x * WINDOW)[LOW:HIGH]) ** 2) / N ** 2 + 1e-12)   # only where voices are
class Pieces:
    """Tells speech from the noise of the room. feed() gives '', 'hearing', 'done' or 'nothing' (a cough, a door)."""
    def __init__(self): self.past = collections.deque(maxlen=round(5 * RATE / N)); self.before = collections.deque(maxlen=round(.5 * RATE / N)); self.recent = collections.deque(maxlen=7); self.got = []; self.on = False; self.still = self.voiced = 0; self.level = 0
    def feed(self, x):
        d = loud(x); self.past.append(d); floor = np.percentile(self.past, 10) if len(self.past) > 8 else d
        voice = d > max(floor + 6, -72); self.level = float(np.clip((d - floor) / 35, 0, 1)); self.recent.append(voice)
        if not self.on:
            self.before.append(x)
            if sum(self.recent) < 5: return ''
            self.on = True; self.got = list(self.before); self.still = 0; self.voiced = 5; return 'hearing'
        self.got.append(x); self.voiced += voice; self.still = 0 if voice else self.still + 1
        if self.still * N < 1.2 * RATE and len(self.got) * N < 90 * RATE: return ''
        self.on = False; self.recent.clear(); self.before.clear()
        return 'done' if self.voiced * N > .3 * RATE else 'nothing'
def wav(pieces):
    x = np.concatenate(pieces); x = x - x.mean(); x = x * min(40, .7 / max(1e-6, float(np.percentile(np.abs(x), 99.8))))
    d = (np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()
    return struct.pack('<4sI4s4sIHHIIHH4sI', b'RIFF', 36 + len(d), b'WAVE', b'fmt ', 16, 1, 1, RATE, RATE * 2, 2, 16, b'data', len(d)) + d

def start():
    """Listens until something was said; the page hears of it as OS.got('ear', ...)."""
    global turn, speech
    turn += 1; mine = turn; speech = ''
    def say(what, **more):
        if mine == turn: tell('OS.got', 'ear', {'what': what, **more})
    with door:   # one ear at a time
        if mine != turn: return
        p = None; end = 'broken'
        try:
            mute(); command = ready()
            if not command: end = 'none'; return
            p = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            def piece():
                b = b''
                while len(b) < N * 2:
                    if not select.select([p.stdout], [], [], 6)[0]: return b''   # a microphone that gives nothing any more
                    c = os.read(p.stdout.fileno(), N * 2 - len(b))
                    if not c: return b''
                    b += c
                return b
            s = Pieces(); begun = time.monotonic(); shown = most = 0
            for skip in range(6): piece()   # the click of switching on
            while mine == turn:
                b = piece()
                if not b: return
                x = np.frombuffer(b, '<i2') / 32768; most = max(most, float(np.abs(x - x.mean()).max())); r = s.feed(x); t = time.monotonic()
                if r == 'done': speech = base64.b64encode(wav(s.got)).decode(); end = 'done'; return
                if r: say('hearing' if r == 'hearing' else 'open')
                if t - shown > .1: shown = t; say('level', level=round(s.level, 2))
                if t - begun > 5 and most < .0003: end = 'silent'; return
                if t - begun > 150 and not s.on: end = 'idle'; return
        finally:
            if p: p.kill(); p.wait()
            unmute(); say(end)
def stop():
    global turn
    turn += 1
def put_in(body): return body.replace(PLACE, '"data":"' + speech + '"') if speech else body
