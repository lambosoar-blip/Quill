#!/usr/bin/python3
"""The first thing on the screen: her picture, the time and the password. At the very first start it asks for a new
password instead, and makes the locked part of the stick. Runs as root, and ends when the user's files are open.
With --lock (maya-lock.service) it stands in front of everything after sleep, and ends with the right password."""
import datetime, os, pathlib, re, socket, subprocess, sys, threading
sys.path.insert(0, '/usr/lib/maya')
import size; size.others(); S = size.now()['size'] / 100   # before GTK looks how large things are
def px(n): return round(n * S)
import gi
gi.require_version('Gtk', '3.0')
from gi.repository import Gdk, GdkPixbuf, GLib, Gtk
import disk, keyboards, mend

CSS = b"""
window{background:#14191b;color:#e8eceb;font-family:'Noto Sans';font-size:15px}
.clock{font-family:'Noto Serif';font-size:58px;color:#f1f5f4}.hello{font-family:'Noto Serif';font-size:27px;color:#f1f5f4}
.soft{color:#9fabad}.wrong{color:#e5a59b}
entry{background:#1b2326;color:#e8eceb;border:1px solid #38474c;border-radius:10px;padding:10px 14px;box-shadow:none;caret-color:#e8eceb}entry:focus{border-color:#8fb9b8}
button{background:#212b2e;color:#e8eceb;border:1px solid #3d5257;border-radius:10px;padding:8px 20px;box-shadow:none;text-shadow:none}button:hover{background:#2a373b}
button.main{background:#8fb9b8;color:#10201f;border-color:#8fb9b8;font-weight:bold}button.flat{background:none;border:none;color:#9fabad}
menu,window.popup{background:#1b2427;color:#e8eceb}menuitem:hover{background:#26343a}
"""
CSS = re.sub(rb'(\d+)px', lambda m: b'%dpx' % max(1, px(int(m[1]))), CSS)
class Gate(Gtk.Window):
    def __init__(self):
        super().__init__(title='Maya OS'); self.lock = self.woken = '--lock' in sys.argv; self.new = not self.lock and not disk.READY.exists()
        self.first = disk.setup() if self.new else {}
        if self.new:
            keyboards.use(keyboards.MACOS.get(self.first.get('keyboard', ''), keyboards.now()))
            zone = self.first.get('zone', '')
            if zone and '..' not in zone and pathlib.Path('/usr/share/zoneinfo', zone).is_file(): subprocess.run(['timedatectl', 'set-timezone', zone])
        else: keyboards.use(keyboards.now(), False)
        p = Gtk.CssProvider(); p.load_from_data(CSS); Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), p, 600)
        self.set_decorated(False)
        over = Gtk.Overlay(); self.add(over)
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12, halign=Gtk.Align.CENTER, valign=Gtk.Align.CENTER); over.add(box); box.set_size_request(px(400), -1)
        face = Gtk.Image.new_from_pixbuf(GdkPixbuf.Pixbuf.new_from_file_at_size('/usr/lib/maya/face.png', px(200), px(200))); box.add(face)
        try:   # the logo, at the middle of the top; the password matters more, so whatever is wrong with the picture is passed over
            if self.new and size.screen()[2] < px(860): raise GLib.Error('no room for it')   # the first start has more to say
            logo = Gtk.Image.new_from_pixbuf(GdkPixbuf.Pixbuf.new_from_file_at_size('/usr/lib/maya/logo.png', px(76), px(76))); logo.set_halign(Gtk.Align.CENTER); logo.set_valign(Gtk.Align.START); logo.set_margin_top(px(30)); over.add_overlay(logo)
        except GLib.Error as e: print('gate: logo:', e.message, file=sys.stderr)
        def label(text, cls): l = Gtk.Label(label=text, justify=Gtk.Justification.CENTER, wrap=True, max_width_chars=46); l.get_style_context().add_class(cls); box.add(l); return l
        if not self.new: self.clock = label('', 'clock'); self.date = label('', 'soft'); self.date.set_no_show_all(True); self.hour = Gtk.EventBox(visible_window=False); box.remove(self.clock); self.hour.add(self.clock); box.add(self.hour); box.reorder_child(self.date, -1); self.hour.connect('button-press-event', lambda *a: self.date.set_visible(not self.date.get_visible())); self.tick(); GLib.timeout_add_seconds(5, self.tick)
        else:
            label('Welcome to Maya OS', 'hello')
            label('Choose the password you will type each time you start. It locks everything you keep on this stick. Nobody can open it without the password, not even to help you, so write it down somewhere safe.', 'soft')
        def entry(hint):
            e = Gtk.Entry(visibility=False, placeholder_text=hint, input_purpose=Gtk.InputPurpose.PASSWORD); e.set_alignment(.5); e.connect('activate', self.go); box.add(e); return e
        row = Gtk.Box(spacing=8, halign=Gtk.Align.CENTER)
        if self.new: row.add(Gtk.Label(label='Your keyboard')); box.add(row)
        self.keys = Gtk.ComboBoxText()
        for k, n in keyboards.LIST: self.keys.append(k, n)
        self.keys.set_active_id(keyboards.now()); self.keys.connect('changed', self.keyboard)
        self.word = entry('A new password' if self.new else 'Your password')
        self.again = entry('The same once more') if self.new else None
        self.see = Gtk.CheckButton(label='Show what I type', halign=Gtk.Align.CENTER); self.see.connect('toggled', self.show_words); box.add(self.see)
        self.button = Gtk.Button(label='Begin' if self.new else 'Open', halign=Gtk.Align.CENTER); self.button.get_style_context().add_class('main'); self.button.connect('clicked', self.go); box.add(self.button)
        self.note = label('', 'soft')
        if self.new: row.add(self.keys)
        else: self.keys.set_halign(Gtk.Align.START); self.keys.set_valign(Gtk.Align.END); self.keys.set_margin_start(px(24)); self.keys.set_margin_bottom(px(24)); over.add_overlay(self.keys)
        self.told = None; self.off = off = Gtk.Button(label='Switch off', halign=Gtk.Align.END, valign=Gtk.Align.END, margin_end=px(24), margin_bottom=px(24)); off.get_style_context().add_class('flat')
        off.connect('clicked', lambda *a: subprocess.Popen(['systemctl', 'poweroff'])); over.add_overlay(off)
        
        self.connect('delete-event', lambda *a: True)   # Command-Q must not leave an empty screen
        if self.lock: self.set_keep_above(True); self.stick()
        self.show_all(); self.fullscreen(); self.word.grab_focus()
        if self.lock: GLib.timeout_add(100, self.front, True); GLib.timeout_add(700, self.front)
    def front(self, first=False):
        """Nothing may come before the lock, and every key goes to it. (The list of keyboards needs a moment of its own.)
        It is drawn anew each time, because some graphics chips forget the picture while they sleep."""
        w = self.get_window(); seat = Gdk.Display.get_default().get_default_seat()
        if self.keys.get_property('popup-shown'): return True
        w.raise_(); self.queue_draw(); held = seat.grab(w, Gdk.SeatCapabilities.ALL, True, None, None, None) == Gdk.GrabStatus.SUCCESS
        if not self.is_active(): self.present_with_time(Gdk.CURRENT_TIME)
        if first and held and os.environ.get('NOTIFY_SOCKET'):   # only now may the computer go to sleep
            a = os.environ['NOTIFY_SOCKET']; socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM).sendto(b'READY=1', '\0' + a[1:] if a[0] == '@' else a)
        return not (first and held)
    def tick(self): n = datetime.datetime.now(); self.clock.set_text(n.strftime('%H:%M')); self.date.set_text(n.strftime('%A, %-d %B %Y')); return True
    def keyboard(self, c): keyboards.use(c.get_active_id()); self.word.grab_focus()
    def show_words(self, b):
        for e in (self.word, self.again):
            if e: e.set_visibility(b.get_active())
    def say(self, text, wrong=False):
        c = self.note.get_style_context(); c.remove_class('wrong'); c.remove_class('soft'); c.add_class('wrong' if wrong else 'soft'); self.note.set_text(text)
    def busy(self, yes):
        for w in (self.word, self.again, self.button, self.keys):
            if w: w.set_sensitive(not yes)
    def go(self, *a):
        if not self.button.get_sensitive(): return
        if self.told: Gtk.main_quit(); return
        w = self.word.get_text()
        if self.new:
            if not disk.strong(w): return self.say(disk.WEAK, True)
            if w != self.again.get_text(): self.again.grab_focus(); return self.say('The two are not the same.', True)
        elif not w: return
        self.busy(True); self.say('Preparing your stick. This happens only once and can take a few minutes.' if self.new else 'Opening…')
        threading.Thread(target=self.work, args=(w,), daemon=True).start()
    def work(self, w):
        try:
            if self.new: disk.make(w, self.first); ok = True
            elif self.lock:   # the key that woke the computer may have landed before the password
                ok = disk.right(w) or self.woken and any(disk.right(w[n:]) for n in (1, 2) if len(w) > n + 5); self.woken = False
            else: ok = disk.unlock(w, lambda text: GLib.idle_add(self.mending, text))
            GLib.idle_add(self.done, ok, '')
        except Exception as e:
            print('gate:', repr(e), getattr(e, 'stderr', ''), file=sys.stderr, flush=True)
            GLib.idle_add(self.done, False, str(getattr(e, 'stderr', '') or e)[:300])
    def mending(self, text): self.off.set_sensitive(False); self.say(text)
    def done(self, ok, problem):
        self.off.set_sensitive(True)
        if ok:
            if not self.lock: disk.startup()
            self.told = None if self.new or self.lock else mend.told()
            if not self.told: Gtk.main_quit(); return
            for w in (self.word, self.see, self.keys): w.hide()      # something happened to the files: read first, then go on
            self.say(self.told); self.button.set_label('Go on'); self.button.set_sensitive(True); self.button.grab_focus(); return
        self.busy(False)
        if problem: self.say(('The stick could not be prepared: ' if self.new else 'Your files could not be opened: ') + problem, True)
        else: self.word.set_text(''); self.word.grab_focus(); self.say('That is not the password. Is the keyboard right?', True)
Gate(); Gtk.main()
