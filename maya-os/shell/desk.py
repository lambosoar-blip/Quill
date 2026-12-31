"""Other programs that want to show a file in its folder, or open one, get Maya's own files instead of a file window of Ubuntu's: Firefox's
folder button above all. They ask on the session bus under the name that file managers have; /etc/xdg/mimeapps.list and show do the rest."""
import pathlib, urllib.parse
from gi.repository import Gio, GLib
m = None
TALK = '''<node><interface name="org.freedesktop.FileManager1"><method name="ShowFolders"><arg type="as" direction="in"/><arg type="s" direction="in"/></method>
<method name="ShowItems"><arg type="as" direction="in"/><arg type="s" direction="in"/></method><method name="ShowItemProperties"><arg type="as" direction="in"/><arg type="s" direction="in"/></method></interface>
<interface name="org.mayaos.Files"><method name="Open"><arg type="as" direction="in"/></method></interface></node>'''
def place(uri):
    """A file of the user as Maya's page calls it, or None: nothing outside of their own folder is shown."""
    u = urllib.parse.urlsplit(uri)
    if u.scheme not in ('file', ''): return None
    p = pathlib.Path(urllib.parse.unquote(u.path) if u.scheme else uri); q = m.inside(str(p)[len(str(m.HOME)):]) if str(p).startswith(str(m.HOME) + '/') or p == m.HOME else None
    if q is None or q == m.HOME and p.resolve() != m.HOME or any(x.startswith('.') for x in q.relative_to(m.HOME).parts): return None
    return '' if q == m.HOME else str(q.relative_to(m.HOME)) if q.exists() else None
def asked(bus, who, path, interface, method, args, call):
    call.return_value(None); l = [x for x in map(place, args.unpack()[0][:20]) if x is not None]
    if not l: return m.Maya.me.do_notify('Maya', 'That is not among your files, so I can\u2019t show it.', True)
    m.Maya.me.come({'file': l[0], 'how': 'open' if method == 'Open' or method == 'ShowFolders' else 'show'})
def begin():
    try:
        info = Gio.DBusNodeInfo.new_for_xml(TALK)
        def there(bus, name):
            for i, path in zip(info.interfaces, ('/org/freedesktop/FileManager1', '/org/mayaos/Files')): bus.register_object(path, i, asked, None, None)
        Gio.bus_own_name(Gio.BusType.SESSION, 'org.freedesktop.FileManager1', Gio.BusNameOwnerFlags.REPLACE, there, None, None); Gio.bus_own_name(Gio.BusType.SESSION, 'org.mayaos.Files', Gio.BusNameOwnerFlags.NONE, None, None, None)
    except (GLib.Error, TypeError) as e: print('desk:', e)
