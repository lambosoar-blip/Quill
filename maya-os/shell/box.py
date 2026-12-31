#!/usr/bin/python3
"""Runs a script of the user in a closed box, in a window of its own: box.py <file> <net or nothing> <write or nothing>.
In the box there is the system to read, the folder of the script (to read, or to write when the user said so), and nothing else:
no other files, no keys, no screen, no sound, no other programs, and no internet unless the user switched it on. Bubblewrap makes
the box. Closing the window or pressing Stop ends everything in it."""
import ctypes, os, pathlib, signal, struct, sys
HOME = pathlib.Path(os.environ.get('MAYA_FILES') or pathlib.Path.home()).resolve()

# ---------------------------------------------------------------- the box
def rules():
    """What the kernel refuses in the box (seccomp). With the internet on, the box shares this computer's network, and so would reach
    sockets without a file, such as those of the screen: so it gets no sockets of this computer (AF_UNIX) at all, only pairs of its
    own. io_uring could make sockets past this rule, so it is refused too; and calls of 32-bit programs, which count differently."""
    L, J, G, R = 0x20, 0x15, 0x35, 0x06; NO, GO = 0x00050000 | 1, 0x7fff0000
    p = [(L, 0, 0, 4), (J, 1, 0, 0xc000003e), (R, 0, 0, NO), (L, 0, 0, 0), (G, 0, 1, 0x40000000), (R, 0, 0, NO), (J, 0, 1, 425), (R, 0, 0, NO), (J, 0, 1, 101), (R, 0, 0, NO), (J, 0, 1, 250), (R, 0, 0, NO),
         (J, 0, 3, 41), (L, 0, 0, 16), (J, 0, 1, 1), (R, 0, 0, NO), (R, 0, 0, GO)]   # 101 ptrace, 250 keyctl, 41 socket: family 1 is AF_UNIX
    return b''.join(struct.pack('HBBI', *x) for x in p)
def command(p, net, write, fd):
    """The whole line that starts it. Only the script itself is seen when it lies among folders that are not its own."""
    alone = p.parent == HOME or p.parent == HOME / 'Maya'; what = p if alone else p.parent; ram = int(open('/proc/meminfo').readline().split()[1]) * 1024
    c = ['bwrap', '--unshare-all', '--unshare-user', '--disable-userns', '--die-with-parent', '--clearenv', '--seccomp', str(fd), '--hostname', 'box']
    if net: c += ['--share-net']
    c += ['--ro-bind', '/usr', '/usr', '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/sbin', '/sbin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64', *(['--tmpfs', '/usr/lib/maya'] if os.path.isdir('/usr/lib/maya') else [])]
    for f in ('/etc/ld.so.cache', '/etc/localtime', '/etc/alternatives', '/etc/fonts', '/etc/mime.types', '/etc/python3', '/etc/python3.12') + (('/etc/ssl', '/etc/ca-certificates', '/etc/resolv.conf', '/etc/nsswitch.conf', '/etc/services', '/etc/hosts') if net else ()): c += ['--ro-bind-try', os.path.realpath(f), f]
    c += ['--proc', '/proc', '--dev', '/dev', '--size', str(256 << 20), '--tmpfs', '/tmp', '--size', str(16 << 20), '--tmpfs', '/home', '--dir', str(HOME), '--bind' if write else '--ro-bind', str(what), str(what), '--remount-ro', '/', '--chdir', str(p.parent)]
    for k, v in {'PATH': '/usr/bin:/bin', 'HOME': '/tmp', 'LANG': os.environ.get('LANG') or 'C.UTF-8', 'TERM': 'xterm-256color', 'PYTHONUNBUFFERED': '1', 'PYTHONDONTWRITEBYTECODE': '1', 'OPENBLAS_NUM_THREADS': '2'}.items(): c += ['--setenv', k, v]
    # the limits are set inside, where only what is in the box counts: so many programs, half the memory, files of 1 GB
    return c + ['--', 'prlimit', '--nproc=200', f'--data={max(512 << 20, ram // 2)}', '--fsize=1073741824', '--core=0', '--', *(['python3'] if p.suffix.lower() == '.py' else ['bash']), str(p)]
def filter_file():
    fd = os.memfd_create('rules'); os.write(fd, rules()); os.lseek(fd, 0, 0); os.set_inheritable(fd, True); return fd
def last_wish():   # when memory runs out, this goes first, and not Maya
    ctypes.CDLL(None).prctl(1, 15)
    try: open('/proc/self/oom_score_adj', 'w').write('900')
    except OSError: pass
    os.nice(5)

# ---------------------------------------------------------------- the window
def window(p, net, write):
    import gi
    gi.require_version('Gtk', '3.0'); gi.require_version('Gdk', '3.0'); gi.require_version('Vte', '2.91')
    from gi.repository import Gdk, GLib, Gtk, Pango, Vte
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); from terminal import COLOURS, colour
    w = Gtk.Window(title='Run: ' + p.name); w.set_wmclass('maya-run', 'Maya-run'); t = Vte.Terminal(); t.set_size(92, 24); t.set_scrollback_lines(20000); t.set_scroll_on_keystroke(True); t.set_audible_bell(False); t.set_allow_hyperlink(False)
    t.set_font(Pango.FontDescription('Liberation Mono 11.5')); t.set_colors(colour('#e8eceb'), colour('#14191b'), [colour(c) for c in COLOURS])
    for side in ('start', 'end', 'top', 'bottom'): getattr(t, f'set_margin_{side}')(8)
    said = Gtk.Label(xalign=0); said.set_ellipsize(Pango.EllipsizeMode.END); stop = Gtk.Button(label='Stop'); top = Gtk.Box(spacing=12, margin=10); top.pack_start(said, True, True, 0); top.pack_start(stop, False, False, 0)
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL); box.pack_start(top, False, False, 0); row = Gtk.Box(); row.pack_start(t, True, True, 0); row.pack_start(Gtk.Scrollbar(orientation=Gtk.Orientation.VERTICAL, adjustment=t.get_vadjustment()), False, False, 0); box.pack_start(row, True, True, 0); w.add(box)
    css = Gtk.CssProvider(); css.load_from_data(b'window{background:#14191b}label{color:#a9b7b8}'); [x.get_style_context().add_provider(css, 600) for x in (w, said)]
    may = ' It can use the internet' + (' and change files in its folder.' if write else '.') if net else ' It can change files in its folder.' if write else ''
    state = {'pid': 0, 'on': False, 'stopped': False}
    def start():
        state.update(on=True, stopped=False); stop.set_label('Stop'); said.set_text(f'{p.name} is running.{may}')
        t.spawn_async(Vte.PtyFlags.DEFAULT, '/', [sys.executable, '-I', os.path.abspath(__file__), str(p), 'net' if net else '', 'write' if write else '', '--here'], ['PATH=/usr/bin:/bin', f'HOME={HOME}', f'LANG={os.environ.get("LANG") or "C.UTF-8"}'], GLib.SpawnFlags.DEFAULT, None, None, -1, None, started)
    def started(t, pid, error, *a):
        if error: ended(None, -1); t.feed(('It did not start: ' + error.message).encode())
        else: state['pid'] = pid
    def ended(_, code):
        state.update(on=False, pid=0); stop.set_label('Run again'); n = os.waitstatus_to_exitcode(code) if code >= 0 else code
        said.set_text(f'{p.name} was stopped.' if state['stopped'] else f'{p.name} is finished.' if n == 0 else f'{p.name} ended with a problem ({n}).'); t.feed(b'\x1b[?25l')
    def halt():
        state['stopped'] = True
        if state['pid']:
            try: os.kill(state['pid'], signal.SIGKILL)   # with it goes everything in the box
            except ProcessLookupError: pass
    def pressed(*a):
        if state['on']: return halt()
        t.reset(True, True); start()
    def key(_, e):
        both = e.state & Gdk.ModifierType.CONTROL_MASK and e.state & Gdk.ModifierType.SHIFT_MASK; k = Gdk.keyval_name(Gdk.keyval_to_lower(e.keyval))
        if both and k == 'c': t.copy_clipboard_format(Vte.Format.TEXT); return True
        if both and k == 'v': t.paste_clipboard(); return True
        return False
    t.connect('child-exited', ended); t.connect('key-press-event', key); stop.connect('clicked', pressed); w.connect('destroy', lambda *a: (halt(), Gtk.main_quit())); w.show_all(); start(); t.grab_focus(); Gtk.main()

if __name__ == '__main__':
    f = pathlib.Path(sys.argv[1]).resolve(); on = sys.argv[2:]
    if not f.is_file() or HOME not in f.parents or any(x.startswith('.') for x in f.relative_to(HOME).parts) or f.suffix.lower() not in ('.py', '.sh'): sys.exit('not a script of the user')
    if '--here' in on: last_wish(); os.execv('/usr/bin/bwrap', command(f, 'net' in on, 'write' in on, filter_file()))   # what the window starts
    window(f, 'net' in on, 'write' in on)
