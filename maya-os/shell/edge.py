"""The corner with Wi-Fi, sound and the rest, and the dock, over other programs. When the mouse rests at the top edge of the
screen for a moment, Maya's own window comes to the front, cut down to the corner and its open panel; at the bottom edge, cut
down to the dock. It goes back when the mouse leaves. So they are the same buttons, and nothing is drawn or kept twice.
With only Maya in view nothing has to be cut: then the dock just comes up in her page, and this file sees when it may go."""
import ctypes, time
from gi.repository import Gdk, GLib
import hands
REST, GONE, NEAR = .45, .6, 26   # seconds of rest, seconds away, dots around it that still count
SIDE = 276                       # Maya's own panel at the left, in dots of the page: her drawer of apps comes up there
class Cutter:
    """Cuts a window to a few rectangles, with the X server's own means (python3-cairo is not on the stick)."""
    class Rect(ctypes.Structure): _fields_ = [('x', ctypes.c_short), ('y', ctypes.c_short), ('w', ctypes.c_ushort), ('h', ctypes.c_ushort)]
    def __init__(self):
        self.x, self.e = ctypes.CDLL('libX11.so.6'), ctypes.CDLL('libXext.so.6'); self.x.XOpenDisplay.restype = ctypes.c_void_p; self.d = ctypes.c_void_p(self.x.XOpenDisplay(None))
    def cut(self, xid, rects):   # None: the whole window again
        for kind in (0, 2):   # what is seen, and what takes the mouse
            if rects is None: self.e.XShapeCombineMask(self.d, ctypes.c_ulong(xid), kind, 0, 0, ctypes.c_ulong(0), 0)
            else: a = (self.Rect * max(1, len(rects)))(*rects); self.e.XShapeCombineRectangles(self.d, ctypes.c_ulong(xid), kind, 0, 0, a, len(rects), 0, 0)
        self.x.XSync(self.d, 0)
    class Facts(ctypes.Structure): _fields_ = [(n, ctypes.c_int) for n in 'x y w h border depth'.split()] + [('visual', ctypes.c_void_p), ('root', ctypes.c_ulong)] + [(n, ctypes.c_int) for n in 'kind bit win store'.split()] + [('planes', ctypes.c_ulong), ('pixel', ctypes.c_ulong), ('under', ctypes.c_int), ('map', ctypes.c_ulong), ('installed', ctypes.c_int), ('state', ctypes.c_int)] + [('rest', ctypes.c_long * 8)]
    def seen(self, xid):
        """Is it on the screen, or put aside?"""
        f = self.Facts(); return bool(self.x.XGetWindowAttributes(self.d, ctypes.c_ulong(xid), ctypes.byref(f))) and f.state == 2
class Edge:
    def __init__(self, maya):
        self.maya, self.w = maya, maya.window; self.on = self.over = False; self.kind = self.want = ''; self.rects = []; self.hold = self.up = False; self.since = self.last = 0; self.x = 0; self.before = None; self.step = self.tries = 0; self.cutter = Cutter()
        GLib.timeout_add(110, self.look); self.w.connect('notify::is-active', self.focus)
    def screen(self): d = self.w.get_display(); return d.get_monitor_at_window(self.w.get_window()).get_geometry()
    def mouse(self):
        p = self.w.get_display().get_default_seat().get_pointer(); _, x, y, mask = Gdk.get_default_root_window().get_device_position(p); return p, x, y, mask
    def look(self):
        try:
            p, x, y, mask = self.mouse(); s = self.screen(); now = time.monotonic(); part = (x - s.x) / s.width
            if self.on: self.stay(x, y, now)
            else:
                pressed = mask & (Gdk.ModifierType.BUTTON1_MASK | Gdk.ModifierType.BUTTON2_MASK | Gdk.ModifierType.BUTTON3_MASK)
                want = 'top' if y <= s.y + 1 and .25 <= part <= .75 else 'dock' if y >= s.y + s.height - 2 and .3 <= part <= .7 else ''
                if not want or pressed: self.since = 0
                elif not self.since or abs(x - self.x) > 40 or want != self.want: self.since, self.x, self.want = now, x, want   # passing by does not count
                elif now - self.since >= REST and self.maya.loaded:
                    if want == 'dock':
                        home = self.top(x, y) is True
                        if not home or x > s.x + SIDE * self.maya.web.get_zoom_level(): self.show('dock', home)
                    elif self.covered(x, y, s): self.show('top')
        except Exception as e: self.since = 0; print('edge:', repr(e))
        return True
    def top(self, x, y):
        """The place of the program that lies on top at this dot: True for Maya herself, None for nothing."""
        d = self.w.get_display(); d.error_trap_push(); mine = self.w.get_window().get_xid()
        try:
            for w in reversed(self.w.get_screen().get_window_stack() or []):
                r = w.get_frame_extents()
                if r.x <= x < r.x + r.width and r.y <= y < r.y + r.height and self.cutter.seen(w.get_xid()): return True if w.get_xid() == mine else r
        finally: d.error_trap_pop_ignored()
    def covered(self, x, y, s):
        """Is another program where the corner would be? At home it is there already."""
        r = self.top(x, y); return r not in (True, None) and r.x + r.width >= s.x + s.width - 40 and r.y <= s.y + 40
    # ---- coming and going
    def call(self):
        """The dock, asked for with three fingers: wherever the mouse is, so it waits for it a while."""
        if self.on and self.kind == 'dock': self.called = time.monotonic(); return
        if self.on: self.hide()
        if self.maya.loaded: s = self.screen(); self.show('dock', self.top(s.x + s.width // 2, s.y + s.height - 2) is True); self.called = time.monotonic()
    called = 0
    def show(self, kind, home=False):
        self.called = 0; self.on = True; self.over = not home; self.kind = kind; self.up = False; self.rects = []; self.hold = False; self.last = time.monotonic(); self.since = 0
        self.before = self.w.get_screen().get_active_window()
        if kind == 'top': self.maya.call('OS.over', 'top')
        else: self.maya.background(lambda: self.maya.later('OS.over', 'dock', home, hands.now_open()))
        GLib.timeout_add(1500 if kind == 'top' else 3000, lambda: self.on and not self.up and self.hide() and False)   # the page did not answer
    def shape(self, rects, hold):
        """Where the corner or the dock is, and what is open of it, from the page, in its own dots."""
        if not self.on: return
        z = self.maya.web.get_zoom_level(); self.rects = [tuple(round(n * z) for n in r) for r in rects]; self.hold = hold
        if not self.rects: return
        if not self.over: self.up = True; return
        if not self.up: self.up = True; self.step = 1; self.cut(.2); self.front(); GLib.timeout_add(28, self.down)
        elif self.step >= 5: self.cut()
    def down(self):
        if not self.on: return False
        self.step += 1; self.cut(self.step / 5); return self.step < 5
    def cut(self, part=1):
        """`part` of it: the corner comes down from the top, the dock up from the bottom."""
        out = []; end = self.w.get_window().get_height()
        if self.kind == 'dock': high, low = end - round(part * (end - min(y for x, y, w, h, r in self.rects))), end
        else: high, low = 0, round(part * max(y + h for x, y, w, h, r in self.rects))
        def add(x, y, w, h):
            a, b = max(y, high), min(y + h, low)
            if w > 0 and b > a: out.append((x, a, w, b - a))
        for x, y, w, h, r in self.rects:
            for i in range(r):   # round corners, a line of dots at a time; not where it touches the edge of the screen
                c = r - round((r * r - (r - i - .5) ** 2) ** .5); t = c if y > 2 else 0; b = c if y + h < end - 2 else 0; add(x + t, y + i, w - 2 * t, 1); add(x + b, y + h - 1 - i, w - 2 * b, 1)
            add(x, y + r, w, h - 2 * r)
        self.cutter.cut(self.w.get_window().get_xid(), out)
    def front(self):
        self.w.set_keep_below(False); self.w.set_keep_above(True); self.w.get_window().raise_(); GLib.timeout_add(160, self.reach)
    def reach(self):
        """A film that fills the screen in the browser lies above everything while it has the keyboard; then Maya takes that too."""
        if self.on and self.rects and self.top(self.rects[0][0] + 20, self.rects[0][1] + 8) is not True: self.w.present_with_time(Gdk.CURRENT_TIME)
        return False
    def stay(self, x, y, now):
        if self.hold or not self.up or any(a - NEAR <= x < a + w + NEAR and b - NEAR <= y < b + h + NEAR for a, b, w, h, r in self.rects): self.last = now; self.called = 0 if self.up else self.called
        elif self.called and now - self.called < 6: self.last = now
        elif now - self.last >= GONE: self.hide()
    def focus(self, *a):
        if self.on and self.over and self.up and self.hold and not self.w.is_active(): self.hide()   # the user went on in the other program
    def hide(self):
        if not self.on: return
        self.on = self.up = False
        if self.over: self.cutter.cut(self.w.get_window().get_xid(), [])   # gone at once; the rest is put back unseen
        self.maya.call('OS.over', '')
        if self.over: self.tries = 0; self.back()
    def back(self):
        if self.on: return False
        self.w.set_keep_above(False); self.w.set_keep_below(True)
        if self.w.is_active() and self.before and self.tries < 6:
            d = self.w.get_display(); d.error_trap_push(); self.before.focus(Gdk.CURRENT_TIME); d.error_trap_pop_ignored(); self.tries += 1; GLib.timeout_add(120, self.back); return False
        GLib.timeout_add(200, self.whole); return False
    def whole(self):
        if not self.on: self.cutter.cut(self.w.get_window().get_xid(), None); self.over = False; self.maya.focus()
        return False
    # ---- where a button of the corner or the dock leads
    def go_to(self, window):
        """To a window of another program, instead of back to the one before."""
        self.before = None; self.hide(); self.maya.background(hands.bring, window)
    def closed(self):
        """After windows were closed from the dock: with none left on the screen there is nothing behind it but Maya."""
        d = self.w.get_display(); d.error_trap_push(); mine = self.w.get_window().get_xid()
        try: left = [w for w in self.w.get_screen().get_window_stack() or [] if w.get_xid() != mine and self.cutter.seen(w.get_xid())]
        finally: d.error_trap_pop_ignored()
        if self.on and self.over and not left: self.home()
        return False
    def home(self):
        """Maya is there at once, whole, above the others; they go aside behind her."""
        was = self.on and self.over; self.on = self.up = False; self.before = None; self.maya.call('OS.over', '')
        if was: self.cutter.cut(self.w.get_window().get_xid(), None); self.over = False
        def rest():
            if not self.on: self.w.set_keep_above(False); self.w.set_keep_below(True); self.w.present_with_time(Gdk.CURRENT_TIME); self.maya.focus()
            return False
        self.maya.background(lambda: (hands.windows('show_maya'), GLib.timeout_add(150, rest)))
