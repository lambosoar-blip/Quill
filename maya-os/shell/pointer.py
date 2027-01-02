"""Trackpads and mice: how fast the pointer goes, how it scrolls, what a tap does, and what three fingers do. It talks to the X server
itself, as edge.py does, because the small programs for it are not on the stick. What the user chose is kept for each device by
its name in pointer.json, and given to it again whenever it is plugged in. Without a choice a device stays as it was made."""
import ctypes, json, struct, sys, threading, time
from ctypes import POINTER, Structure, byref, c_char_p, c_double, c_int, c_long, c_ubyte, c_uint, c_ulong, c_void_p
from gi.repository import GLib
m = None
NAMES = {'tap': 'libinput Tapping Enabled', 'speed': 'libinput Accel Speed', 'turned': 'libinput Natural Scrolling Enabled', 'scroll': 'libinput Scrolling Pixel Distance', 'method': 'libinput Click Method Enabled',
         'pause': 'libinput Disable While Typing Enabled', 'left': 'libinput Left Handed Enabled', 'profile': 'libinput Accel Profile Enabled'}
class Info(Structure): _fields_ = [('id', c_int), ('name', c_char_p), ('use', c_int), ('at', c_int), ('on', c_int), ('n', c_int), ('classes', c_void_p)]
class Mask(Structure): _fields_ = [('device', c_int), ('len', c_int), ('mask', POINTER(c_ubyte))]
class Mods(Structure): _fields_ = [('mods', c_uint), ('status', c_int)]
class Cookie(Structure): _fields_ = [('type', c_int), ('serial', c_ulong), ('sent', c_int), ('display', c_void_p), ('ext', c_int), ('kind', c_int), ('cookie', c_uint), ('data', c_void_p)]
class Swipe(Structure):
    _fields_ = [('type', c_int), ('serial', c_ulong), ('sent', c_int), ('display', c_void_p), ('ext', c_int), ('kind', c_int), ('time', c_ulong), ('device', c_int), ('source', c_int), ('fingers', c_int), ('root', c_ulong), ('event', c_ulong), ('child', c_ulong),
                *[(n, c_double) for n in 'root_x root_y event_x event_y dx dy ux uy'.split()], ('flags', c_int)]
HIERARCHY, BEGIN, UPDATE, END = 11, 30, 31, 32
FAR = 70   # how far three fingers have to go, in the pad's own steps
class Pointer:
    def __init__(self, act):
        """act(what): a gesture was made: 'up', 'down', 'left' or 'right'."""
        self.act = act; x = self.x = ctypes.CDLL('libX11.so.6'); i = self.i = ctypes.CDLL('libXi.so.6'); self.ok = False; self.gestures = False; self.going = None; self.late = 0
        x.XOpenDisplay.restype = c_void_p; x.XDefaultRootWindow.restype = c_ulong; x.XDefaultRootWindow.argtypes = [c_void_p]; x.XInternAtom.restype = c_ulong; x.XInternAtom.argtypes = [c_void_p, c_char_p, c_int]; x.XFree.argtypes = [c_void_p]
        for f in (x.XSync, x.XPending, x.XConnectionNumber, x.XNextEvent, x.XGetEventData, x.XFreeEventData, x.XFlush): f.argtypes = {'XSync': [c_void_p, c_int], 'XNextEvent': [c_void_p, c_void_p], 'XGetEventData': [c_void_p, c_void_p], 'XFreeEventData': [c_void_p, c_void_p]}.get(f.__name__, [c_void_p])
        x.XQueryExtension.argtypes = [c_void_p, c_char_p, POINTER(c_int), POINTER(c_int), POINTER(c_int)]
        i.XIQueryVersion.argtypes = [c_void_p, POINTER(c_int), POINTER(c_int)]; i.XIQueryDevice.restype = POINTER(Info); i.XIQueryDevice.argtypes = [c_void_p, c_int, POINTER(c_int)]; i.XIFreeDeviceInfo.argtypes = [POINTER(Info)]
        i.XIGetProperty.argtypes = [c_void_p, c_int, c_ulong, c_long, c_long, c_int, c_ulong, POINTER(c_ulong), POINTER(c_int), POINTER(c_ulong), POINTER(c_ulong), POINTER(c_void_p)]
        i.XIChangeProperty.argtypes = [c_void_p, c_int, c_ulong, c_ulong, c_int, c_int, c_char_p, c_int]; i.XISelectEvents.argtypes = [c_void_p, c_ulong, POINTER(Mask), c_int]
        self.d = c_void_p(x.XOpenDisplay(None))
        if not self.d: return
        a, b, c = c_int(), c_int(), c_int()
        if not x.XQueryExtension(self.d, b'XInputExtension', byref(a), byref(b), byref(c)): return
        self.ext = a.value; big, small = c_int(2), c_int(4); i.XIQueryVersion(self.d, byref(big), byref(small)); self.root = x.XDefaultRootWindow(self.d); self.version = (big.value, small.value); self.ok = True
        self.select(0, [HIERARCHY]); self.fingers(kept().get('gestures', True)); self.apply()
        GLib.io_add_watch(x.XConnectionNumber(self.d), GLib.PRIORITY_DEFAULT, GLib.IO_IN, self.heard); x.XFlush(self.d); GLib.timeout_add_seconds(2, self.heard)   # what came while it was set up
    def mask(self, device, kinds): b = (c_ubyte * 5)(); [b.__setitem__(k >> 3, b[k >> 3] | 1 << (k & 7)) for k in kinds]; k = Mask(device, 5, b); k.b = b; return k
    def select(self, device, kinds): k = self.mask(device, kinds); self.i.XISelectEvents(self.d, self.root, byref(k), 1); self.x.XFlush(self.d)
    def atom(self, name): return self.x.XInternAtom(self.d, name.encode(), 0)
    def get(self, device, name):
        """(format, type, the values), or None when the device doesn't have it."""
        t, f, n, left, p = c_ulong(), c_int(), c_ulong(), c_ulong(), c_void_p()
        if self.i.XIGetProperty(self.d, device, self.atom(name), 0, 64, 0, 0, byref(t), byref(f), byref(n), byref(left), byref(p)) or not t.value: return None
        raw = ctypes.string_at(p, n.value * f.value // 8) if p else b''; p and self.x.XFree(p)
        return f.value, t.value, list(struct.unpack('=%d%s' % (n.value, 'B' if f.value == 8 else 'f' if t.value == self.atom('FLOAT') else 'I'), raw))
    def put(self, device, name, values):
        was = self.get(device, name)
        if not was: return False
        f, t, old = was; raw = struct.pack('=%d%s' % (len(values), 'B' if f == 8 else 'f' if t == self.atom('FLOAT') else 'I'), *values)
        self.i.XIChangeProperty(self.d, device, self.atom(name), t, f, 0, raw, len(values)); self.x.XSync(self.d, 0); return True
    def devices(self):
        """Every trackpad and mouse that is there, with what it can do and how it stands."""
        n = c_int(); l = self.i.XIQueryDevice(self.d, 0, byref(n)); out = []
        for q in range(n.value):
            v = l[q]
            if v.use != 3 or b'XTEST' in v.name or not v.on: continue
            have = {k: g for k, p in NAMES.items() if (g := self.get(v.id, p))}
            if 'speed' not in have: continue
            out.append({'id': v.id, 'name': v.name.decode('utf-8', 'replace'), 'pad': 'tap' in have, 'have': have})
        self.i.XIFreeDeviceInfo(l); return out
    def stands(self, v):
        h = v['have']; first = lambda k: bool(h[k][2][0]) if k in h and h[k][2] else None; o = {'speed': round(h['speed'][2][0], 2), 'turned': first('turned')}
        if v['pad']:
            o.update(tap=first('tap'), pause=first('pause'), scroll=round(DISTANCE / h['scroll'][2][0], 2) if h.get('scroll') and h['scroll'][2] and h['scroll'][2][0] else None)
            can = self.get(v['id'], 'libinput Click Methods Available'); o['right'] = ('fingers' if h['method'][2][1] else 'corner') if can and 'method' in h and sum(can[2][:2]) > 1 else None
        else: o.update(left=first('left'), quick=bool(h['profile'][2][0]) if 'profile' in h else None)
        return o
    def set(self, v, key, value):
        i, h = v['id'], v['have']; yes = [1 if value else 0]
        if key == 'speed': return self.put(i, NAMES['speed'], [max(-1., min(1., float(value)))])
        if key == 'scroll' and 'scroll' in h: return self.put(i, NAMES['scroll'], [max(10, min(50, round(DISTANCE / max(.1, float(value)))))])
        if key == 'right' and 'method' in h: n = len(h['method'][2]); return self.put(i, NAMES['method'], ([0, 1] if value == 'fingers' else [1, 0]) + [0] * (n - 2))
        if key == 'quick' and 'profile' in h: n = len(h['profile'][2]); return self.put(i, NAMES['profile'], ([1, 0] if value else [0, 1]) + [0] * (n - 2))
        if key in ('tap', 'turned', 'pause', 'left') and key in h: return self.put(i, NAMES[key], yes)
        return False
    def apply(self):
        k = kept().get('devices', {})
        for v in self.devices():
            for key, value in k.get(v['name'], {}).get('pad' if v['pad'] else 'mouse', {}).items():
                try: self.set(v, key, value)
                except (ValueError, TypeError, struct.error) as e: print('pointer:', repr(e), file=sys.stderr)
        return False
    def original(self, v):
        """As the maker and Maya OS meant it. libinput knows the first; a tap is a click here from the beginning."""
        for key, p in NAMES.items():
            if key not in v['have']: continue
            d = self.get(v['id'], p + ' Default'); self.put(v['id'], p, [1] if key == 'tap' else d[2] if d and len(d[2]) == len(v['have'][key][2]) else v['have'][key][2])
    # ---- three fingers. The grab means that no program gets them, so they do the same everywhere.
    def fingers(self, yes):
        if not hasattr(self.i, 'XIGrabSwipeGestureBegin') or self.version < (2, 4): return False
        mods = Mods(1 << 31, 0)
        if yes: k = self.mask(1, [BEGIN, UPDATE, END]); self.i.XIGrabSwipeGestureBegin(self.d, 1, c_ulong(self.root), 1, 1, 0, byref(k), 1, byref(mods))
        elif self.gestures: self.i.XIUngrabSwipeGestureBegin(self.d, 1, c_ulong(self.root), 1, byref(mods))
        self.x.XFlush(self.d); self.gestures = bool(yes); return True
    def heard(self, *a):
        room = ctypes.create_string_buffer(192)
        while self.x.XPending(self.d):
            self.x.XNextEvent(self.d, room); c = Cookie.from_buffer(room)
            if c.type != 35 or c.ext != self.ext or not self.x.XGetEventData(self.d, room): continue
            try:
                if c.kind == HIERARCHY:
                    if not self.late: self.late = GLib.timeout_add(700, self.came)
                elif c.kind in (BEGIN, UPDATE, END): self.swipe(Swipe.from_address(c.data), c.kind)
            finally: self.x.XFreeEventData(self.d, room)
        return bool(a)
    def came(self): self.late = 0; self.apply(); m and m.Maya.me and m.Maya.me.later('OS.got', 'pointers', None); return False
    def swipe(self, e, kind):
        if kind == BEGIN: self.going = [0., 0.] if e.fingers == 3 else None; return
        if not self.going or self.going is True: return
        if kind == END: self.going = None; return
        g = self.going; g[0] += e.ux; g[1] += e.uy; x, y = abs(g[0]), abs(g[1])
        if max(x, y) < FAR or max(x, y) < 1.4 * min(x, y): return
        self.going = None; self.act(('right' if g[0] > 0 else 'left') if x > y else 'down' if g[1] > 0 else 'up')   # once for each time the fingers are put down
DISTANCE = 15   # libinput's own: this many dots of movement are one step of a wheel
def file(): return m.HERS / 'pointer.json'
def kept():
    try: d = json.loads(file().read_text()); return d if isinstance(d, dict) else {}
    except (OSError, ValueError): return {}
it = None
def begin(act):
    global it
    try: it = Pointer(act)
    except Exception as e: print('pointer:', repr(e), file=sys.stderr)
def here(f):
    """Runs in the window's own thread, where the connection belongs."""
    out = []; done = threading.Event()
    def go():
        try: out.append(f())
        except Exception as e: print('pointer:', repr(e), file=sys.stderr); out.append(None)
        done.set(); return False
    GLib.idle_add(go); done.wait(8); return out[0] if out else None
def look():
    if not it or not it.ok: return {'devices': [], 'gestures': None}
    l = [{'name': v['name'], 'pad': v['pad'], **it.stands(v)} for v in it.devices()]; seen = []; l = [v for v in l if not ((v['name'], v['pad']) in seen or seen.append((v['name'], v['pad'])))]
    return {'devices': l, 'gestures': kept().get('gestures', True) if any(v['pad'] for v in l) and hasattr(it.i, 'XIGrabSwipeGestureBegin') and it.version >= (2, 4) else None}
def state(): return here(look)
def change(key, value, name='', pad=None):
    """For one device, by its name, or for every trackpad (pad=True) or mouse (False)."""
    def go():
        d = kept()
        if key == 'gestures': d['gestures'] = bool(value); m.keep(file(), json.dumps(d)); it.fingers(bool(value)); return look()
        for v in it.devices():
            if name and v['name'] != name or pad is not None and v['pad'] != pad: continue
            k = d.setdefault('devices', {}).setdefault(v['name'], {}); w = 'pad' if v['pad'] else 'mouse'
            if key == 'original': k.pop(w, None); it.original(v)
            elif it.set(v, key, value): k.setdefault(w, {})[key] = value
        m.keep(file(), json.dumps(d)); return look()
    return here(go) if it and it.ok else {'devices': [], 'gestures': None}
