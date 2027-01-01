#!/usr/bin/python3
"""A small window that needs neither Maya nor her page. It comes when she hangs again and again (keeper.py, "often"), and with
Control + Alt + Delete (on a Mac Command or Control, with Option and Delete) at any time. Ends with 0 when Maya is to start again."""
import fcntl, os, signal, subprocess, sys
import gi
gi.require_version('Gtk', '3.0'); gi.require_version('Gdk', '3.0')
from gi.repository import Gdk, GLib, Gtk
OFTEN = 'often' in sys.argv
CSS = b"""
window{background:#1b2427;color:#e8eceb;font-family:'Noto Sans'}label.title{font-family:'Noto Serif';font-size:21px;color:#f1f5f4}label{color:#b9c4c5}
button{background:#212b2e;color:#e8eceb;border:1px solid #3d5257;border-radius:10px;padding:10px 18px;box-shadow:none;text-shadow:none}button:hover,button:focus{background:#2a373b}button.main{background:#8fb9b8;border-color:#8fb9b8}button.main label{color:#10201f;font-weight:bold}
"""
class Rescue(Gtk.Window):
    def __init__(self):
        super().__init__(title='Maya OS'); self.code = 1; self.set_wmclass('maya-rescue', 'Maya-rescue'); self.set_decorated(False); self.set_keep_above(True); self.set_position(Gtk.WindowPosition.CENTER); self.set_type_hint(Gdk.WindowTypeHint.DIALOG)
        p = Gtk.CssProvider(); p.load_from_data(CSS); Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), p, 600)
        b = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12, margin=28); b.set_size_request(430, -1); self.add(b)
        def words(t, title=False): l = Gtk.Label(label=t, wrap=True, max_width_chars=48, xalign=0); title and l.get_style_context().add_class('title'); b.add(l); return l
        words('Maya stops again and again' if OFTEN else 'What shall I do?', True)
        words('I have started her again several times, and each time she stopped answering. What was open beside her, such as the browser, still runs.' if OFTEN else 'If Maya doesn’t answer any more, start her again. The browser and other windows stay open.'); self.note = words('')
        for t, act in (('Start Maya again', self.maya), ('Start the computer again', lambda: self.off('reboot')), ('Switch the computer off', lambda: self.off('poweroff')), *(() if OFTEN else (('Nothing, go back', lambda: self.leave(1)),))):
            x = Gtk.Button(label=t); x.connect('clicked', lambda w, act=act: act()); b.add(x)
            if act == self.maya: x.get_style_context().add_class('main'); first = x
        self.connect('delete-event', lambda *a: True if OFTEN else self.leave(1)); self.connect('key-press-event', lambda w, e: not OFTEN and e.keyval == Gdk.KEY_Escape and self.leave(1))
        self.show_all(); self.note.hide(); first.grab_focus(); self.present(); GLib.timeout_add(400, lambda: self.present() and False)
    def leave(self, code): self.code = code; Gtk.main_quit(); return True
    def maya(self):
        if not OFTEN: subprocess.run(['pkill', '-USR2', '-u', str(os.getuid()), '-f', '^/usr/bin/python3 /usr/lib/maya/keeper.py'])
        self.leave(0)
    def off(self, how):
        self.note.set_text('One moment. Wait until the screen is black before you take the stick out.'); self.note.show(); subprocess.Popen(['systemctl', how])
        GLib.timeout_add_seconds(25, lambda: subprocess.Popen(['systemctl', how, '--force']) and False)
if __name__ == '__main__':
    only = open(os.path.join(os.environ.get('XDG_RUNTIME_DIR') or '/tmp', 'maya-rescue.lock'), 'w')
    try: fcntl.flock(only, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError: sys.exit(1)      # it is on the screen already
    signal.signal(signal.SIGINT, signal.SIG_DFL); r = Rescue(); Gtk.main(); sys.exit(r.code)
