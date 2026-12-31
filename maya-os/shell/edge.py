"""The corner with Wi-Fi, sound and the rest, over other programs. When the mouse rests at the top edge of the screen for a
moment, Maya's own window comes to the front, cut down to the corner and its open panel, and goes back when the mouse leaves.
So they are the same buttons, and nothing is drawn or kept twice."""
import ctypes, time
from gi.repository import Gdk, GLib
REST, GONE, NEAR = .45, .6, 26   # seconds of rest, seconds away, dots around it that still count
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
class Edge:
    def __init__(self, maya):
        self.maya, self.w = maya, maya.window; self.on = False; self.rects = []; self.hold = self.up = False; self.since = self.last = 0; self.x = 0; self.before = None; self.step = 0; self.cutter = Cutter()
        GLib.timeout_add(110, self.look); self.w.connect('notify::is-active', self.focus)
    def screen(self): d = self.w.get_display(); return d.get_monitor_at_window(self.w.get_window()).get_geometry()
    def mouse(self):
        p = self.w.get_display().get_default_seat().get_pointer(); _, x, y, mask = Gdk.get_default_root_window().get_device_position(p); return p, x, y, mask
    def look(self):
        try:
            p, x, y, mask = self.mouse(); s = self.screen(); now = time.monotonic()
            if self.on: self.stay(x, y, now)
            else:
                pressed = mask & (Gdk.ModifierType.BUTTON1_MASK | Gdk.ModifierType.BUTTON2_MASK | Gdk.ModifierType.BUTTON3_MASK)
                if y > s.y + 1 or pressed or not s.x + s.width * .25 <= x <= s.x + s.width * .75: self.since = 0
                elif not self.since or abs(x - self.x) > 40: self.since, self.x = now, x   # passing by does not count
                elif now - self.since >= REST and self.maya.loaded and self.covered(p, x, y, s): self.show()
        except Exception as e: self.since = 0; print('edge:', repr(e))
        return True
    def covered(self, p, x, y, s):
        """Is another program where the corner would be? At home it is there already."""
        if p.get_window_at_position()[0] is not None: return False
        d = self.w.get_display(); d.error_trap_push(); hit = None
        try:
            for w in reversed(self.w.get_screen().get_window_stack() or []):
                if w.get_xid() == self.w.get_window().get_xid(): continue
                r = w.get_frame_extents()
                if r.x <= x < r.x + r.width and r.y <= y < r.y + r.height: hit = r; break
        finally: d.error_trap_pop_ignored()
        return hit is not None and hit.x + hit.width >= s.x + s.width - 40 and hit.y <= s.y + 40
    # ---- coming and going
    def show(self):
        self.on = True; self.up = False; self.rects = []; self.hold = False; self.last = time.monotonic(); self.since = 0
        self.before = self.w.get_screen().get_active_window(); self.maya.call('OS.over', True)
        GLib.timeout_add(1500, lambda: self.on and not self.up and self.hide() and False)   # the page did not answer
    def shape(self, rects, hold):
        """Where the corner and its panel are, from the page, in its own dots."""
        if not self.on: return
        z = self.maya.web.get_zoom_level(); self.rects = [tuple(round(n * z) for n in r) for r in rects]; self.hold = hold
        if not self.rects: return
        if not self.up: self.up = True; self.step = 1; self.cut(.2); self.front(); GLib.timeout_add(28, self.down)
        elif self.step >= 5: self.cut()
    def down(self):
        if not self.on: return False
        self.step += 1; self.cut(self.step / 5); return self.step < 5
    def cut(self, part=1):
        out = []; low = round(part * max(y + h for x, y, w, h, r in self.rects))
        def add(x, y, w, h):
            h = min(h, low - y)
            if w > 0 and h > 0: out.append((x, y, w, h))
        for x, y, w, h, r in self.rects:
            for i in range(r):   # round corners, a line of dots at a time; the top ones only when it hangs free
                c = r - round((r * r - (r - i - .5) ** 2) ** .5); t = c if y > 2 else 0; add(x + t, y + i, w - 2 * t, 1); add(x + c, y + h - 1 - i, w - 2 * c, 1)
            add(x, y + r, w, h - 2 * r)
        self.cutter.cut(self.w.get_window().get_xid(), out)
    def front(self):
        self.w.set_keep_below(False); self.w.set_keep_above(True); self.w.get_window().raise_(); GLib.timeout_add(160, self.reach)
    def reach(self):
        """A film that fills the screen in the browser lies above everything while it has the keyboard; then Maya takes that too."""
        p, x, y, mask = self.mouse()
        if self.on and any(a <= x < a + w and b <= y < b + h for a, b, w, h, r in self.rects) and p.get_window_at_position()[0] is None: self.w.present_with_time(Gdk.CURRENT_TIME)
        return False
    def stay(self, x, y, now):
        if self.hold or not self.up or any(a - NEAR <= x < a + w + NEAR and b - NEAR <= y < b + h + NEAR for a, b, w, h, r in self.rects): self.last = now
        elif now - self.last >= GONE: self.hide()
    def focus(self, *a):
        if self.on and self.up and self.hold and not self.w.is_active(): self.hide()   # the user went on in the other program
    def hide(self):
        if not self.on: return
        self.cutter.cut(self.w.get_window().get_xid(), [])   # gone at once; the rest is put back unseen
        self.on = self.up = False; self.maya.call('OS.over', False); self.tries = 0; self.back()
    def back(self):
        if self.on: return False
        self.w.set_keep_above(False); self.w.set_keep_below(True)
        if self.w.is_active() and self.before and self.tries < 6:
            d = self.w.get_display(); d.error_trap_push(); self.before.focus(Gdk.CURRENT_TIME); d.error_trap_pop_ignored(); self.tries += 1; GLib.timeout_add(120, self.back); return False
        GLib.timeout_add(200, self.whole); return False
    def whole(self):
        if not self.on: self.cutter.cut(self.w.get_window().get_xid(), None); self.maya.focus()
        return False
