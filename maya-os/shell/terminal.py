#!/usr/bin/python3
"""The Terminal: a window of its own with a normal Linux shell. Maya can open it, but nothing she or her page does can
type in it: no other program is given a way in, and there is none in here."""
import os, pathlib, signal, sys
import gi
gi.require_version('Gtk', '3.0'); gi.require_version('Gdk', '3.0')
try: gi.require_version('Vte', '2.91')
except ValueError:
    from gi.repository import Gtk
    d = Gtk.MessageDialog(text='The Terminal is not on this stick yet', secondary_text='Its part did not arrive with the update. Connect to the internet and leave the computer on for a while, or ask Maya to look for an update.', buttons=Gtk.ButtonsType.CLOSE); d.set_wmclass('maya-terminal', 'Maya-terminal'); d.run(); sys.exit(1)
from gi.repository import Gdk, Gio, GLib, Gtk, Pango, Vte
HERE = pathlib.Path(__file__).resolve().parent
COLOURS = ['#1b2427', '#e58e84', '#9ccc9c', '#e2b36b', '#86b4dc', '#c9a2d8', '#8fc9c4', '#d5dcdb', '#5d6d71', '#f0a9a0', '#b5dcb2', '#efcb91', '#a6cbea', '#dbbde6', '#aee0db', '#f4f7f6']
def colour(t): c = Gdk.RGBA(); c.parse(t); return c

class Terminal(Gtk.Window):
    def __init__(self):
        super().__init__(title='Terminal'); self.set_wmclass('maya-terminal', 'Maya-terminal'); self.pid = 0
        self.t = t = Vte.Terminal(); t.set_size(96, 28); t.set_scrollback_lines(20000); t.set_scroll_on_keystroke(True); t.set_scroll_on_output(False); t.set_audible_bell(False); t.set_mouse_autohide(True); t.set_allow_hyperlink(False)
        t.set_font(Pango.FontDescription('Liberation Mono 11.5')); t.set_colors(colour('#e8eceb'), colour('#14191b'), [colour(c) for c in COLOURS]); t.set_color_cursor(colour('#a9d6d2'))
        for side in ('start', 'end', 'top', 'bottom'): getattr(t, f'set_margin_{side}')(8)
        box = Gtk.Box(); box.pack_start(t, True, True, 0); box.pack_start(Gtk.Scrollbar(orientation=Gtk.Orientation.VERTICAL, adjustment=t.get_vadjustment()), False, False, 0); self.add(box)
        p = Gtk.CssProvider(); p.load_from_data(b'window{background:#14191b}'); self.get_style_context().add_provider(p, 600)
        t.connect('child-exited', lambda *a: Gtk.main_quit()); t.connect('key-press-event', self.key); t.connect('button-press-event', self.press); t.connect('window-title-changed', lambda t: self.set_title('Terminal' + (f': {t.get_window_title()}' if t.get_window_title() else '')))
        self.connect('delete-event', self.leave)
        env = {k: v for k, v in os.environ.items() if not k.startswith(('MAYA_', 'JSC_', 'WEBKIT_'))}; env.update(TERM='xterm-256color', COLORTERM='truecolor')
        t.spawn_async(Vte.PtyFlags.DEFAULT, str(pathlib.Path.home()), ['/bin/bash', '--rcfile', str(HERE / 'terminal.bashrc'), '-i'], [f'{k}={v}' for k, v in env.items()], GLib.SpawnFlags.DEFAULT, None, None, -1, None, self.started)
        self.show_all(); t.grab_focus()
    def started(self, t, pid, error, *a):
        if error: t.feed(('The shell did not start: ' + error.message).encode())
        self.pid = pid
    def key(self, t, e):
        """Ctrl C copies what is marked and otherwise stops a program, as always; Ctrl V pastes. Command is Ctrl here."""
        if not e.state & Gdk.ModifierType.CONTROL_MASK or e.state & Gdk.ModifierType.MOD1_MASK: return False
        k = Gdk.keyval_name(Gdk.keyval_to_lower(e.keyval)); shift = e.state & Gdk.ModifierType.SHIFT_MASK
        if k == 'c' and (shift or t.get_has_selection()): self.copy() if t.get_has_selection() else None; return True
        if k == 'v': t.paste_clipboard(); return True
        if k in ('plus', 'equal', 'kp_add', 'KP_Add'): t.set_font_scale(min(3, t.get_font_scale() * 1.1)); return True
        if k in ('minus', 'KP_Subtract'): t.set_font_scale(max(.5, t.get_font_scale() / 1.1)); return True
        if k in ('0', 'KP_0'): t.set_font_scale(1); return True
        return False
    def copy(self): self.t.copy_clipboard_format(Vte.Format.TEXT); self.t.unselect_all()
    def press(self, t, e):
        if e.button != 3: return False
        menu = Gtk.Menu(); menu.attach_to_widget(t)
        for name, act, on in (('Copy', self.copy, t.get_has_selection()), ('Paste', t.paste_clipboard, True), ('Mark everything', t.select_all, True)):
            i = Gtk.MenuItem(label=name); i.set_sensitive(on); i.connect('activate', lambda i, act=act: act()); menu.append(i)
        menu.show_all(); menu.popup_at_pointer(e); return True
    def leave(self, *a):
        """Asks first while something is still running in it."""
        try: busy = self.pid and os.tcgetpgrp(self.t.get_pty().get_fd()) != self.pid
        except OSError: busy = False
        if not busy: return Gtk.main_quit()
        d = Gtk.MessageDialog(transient_for=self, modal=True, text='Something is still running here', secondary_text='Closing the window stops it.')
        d.add_buttons('Keep it open', 0, 'Close anyway', 1); d.set_default_response(0); r = d.run(); d.destroy()
        if r == 1: Gtk.main_quit()
        return True

if __name__ == '__main__': signal.signal(signal.SIGINT, signal.SIG_DFL); Terminal(); Gtk.main()
