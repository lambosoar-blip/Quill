# Maya OS's own window, driven from outside over stdin and stdout. lab_in.py <folder of maya.py>
import json, os, sys, threading
sys.dont_write_bytecode = True; sys.path.insert(0, sys.argv[1]); out = os.fdopen(os.dup(1), 'w'); os.dup2(2, 1)
import faulthandler, signal; faulthandler.register(signal.SIGRTMIN + 7, all_threads=True)   # where it stands, when it hangs
import maya
from gi.repository import Gdk, GLib, Gtk
def tell(**m): out.write(json.dumps(m) + '\n'); out.flush()
M = maya.Maya()
if os.environ.get('LAB_SIZE'):
    w, h = map(int, os.environ['LAB_SIZE'].split('x')); M.window.unfullscreen(); M.window.resize(w, h)
M.do_web = lambda url: tell(web=url)
def act(m):
    n = m['n']
    try:
        if 'js' in m:
            def done(v, r):
                try: x = v.call_async_javascript_function_finish(r); tell(n=n, value=None if x.is_undefined() or x.is_null() else json.loads(x.to_string()))
                except Exception as e: tell(n=n, error=str(e))
            M.web.call_async_javascript_function('return JSON.stringify((await (async () => {' + m['js'] + '})()) ?? null)', -1, None, None, None, None, done)
        elif 'shot' in m: threading.Thread(target=lambda: (__import__('subprocess').run(['import', '-window', 'root', m['shot']]), tell(n=n))).start()   # what is on the screen; asking the window itself shows half-drawn pictures
        elif 'active' in m: M.active = m['active']; M.call('OS.seen', m['active']); tell(n=n)
    except Exception as e: tell(n=n, error=repr(e))
    return False
def listen():
    for l in sys.stdin: GLib.idle_add(act, json.loads(l))
    os._exit(0)
threading.Thread(target=listen, daemon=True).start(); tell(ready=True); Gtk.main()
