"""Bluetooth through bluetoothd (org.bluez on the system bus). Off at every start, see bluetooth-switch.
Keyboards and mice are never paired here: the Mac's chip already passes them on, and pairing one again under Linux
would undo its pairing with macOS."""
import json, pathlib, re, subprocess, threading, time
from gi.repository import Gio, GLib
m = None; tell = None; lock = threading.Lock(); asked = {}; agent = 0; timer = 0; mine = set()
FACE = 'org.bluez.Device1'
AGENT = '''<node><interface name="org.bluez.Agent1"><method name="Release"/><method name="Cancel"/>
<method name="RequestPinCode"><arg type="o" direction="in"/><arg type="s" direction="out"/></method><method name="RequestPasskey"><arg type="o" direction="in"/><arg type="u" direction="out"/></method>
<method name="DisplayPinCode"><arg type="o" direction="in"/><arg type="s" direction="in"/></method><method name="DisplayPasskey"><arg type="o" direction="in"/><arg type="u" direction="in"/><arg type="q" direction="in"/></method>
<method name="RequestConfirmation"><arg type="o" direction="in"/><arg type="u" direction="in"/></method><method name="RequestAuthorization"><arg type="o" direction="in"/></method>
<method name="AuthorizeService"><arg type="o" direction="in"/><arg type="s" direction="in"/></method></interface></node>'''
def bus(): return Gio.bus_get_sync(Gio.BusType.SYSTEM)
def call(path, face, f, args=None, wait=10): return bus().call_sync('org.bluez', path, face, f, args, None, Gio.DBusCallFlags.NO_AUTO_START, wait * 1000, None).unpack()
def put(path, face, name, value): call(path, 'org.freedesktop.DBus.Properties', 'Set', GLib.Variant('(ssv)', (face, name, value)))
def objects():
    try: return call('/', 'org.freedesktop.DBus.ObjectManager', 'GetManagedObjects')[0]
    except GLib.Error: return {}
def adapter(): return next((p for p, f in objects().items() if 'org.bluez.Adapter1' in f), None)
def fits(): return pathlib.Path('/usr/libexec/bluetooth/bluetoothd').exists()
def is_on(): a = adapter(); return bool(a and objects()[a]['org.bluez.Adapter1'].get('Powered'))
def devices():
    out = []
    for p, f in objects().items():
        d = f.get(FACE)
        if not d or not d.get('Name'): continue
        kind = d.get('Icon', ''); out.append({'at': p, 'name': d.get('Alias') or d['Name'], 'kind': kind, 'paired': d.get('Paired', False), 'connected': d.get('Connected', False), 'near': 'RSSI' in d, 'battery': f.get('org.bluez.Battery1', {}).get('Percentage'),
            'typing': kind in ('input-keyboard', 'input-mouse', 'input-tablet') or bool(re.search(r'keyboard|mouse|trackpad', d['Name'], re.I))})
    return sorted(out, key=lambda d: (not d['connected'], not d['paired'], d['name'].lower()))
def safe(yes=None):
    p = m.HERS / 'bluetooth.json'
    if yes is None:
        try: return json.loads(p.read_text()).get('safe', False)
        except (OSError, ValueError): return False
    m.keep(p, json.dumps({'safe': yes}))

# ---- on and off
def on():
    """'on', 'check' (on, but the user must show within 40 seconds that the keyboard still works), or why not."""
    global timer
    if not fits(): return 'The Bluetooth part is not on this stick. Updating Maya OS again, with the internet connected, puts it there.'
    if is_on(): return 'on'
    r = m.run('sudo', '-n', '/usr/lib/maya/bluetooth-switch', 'on', wait=40)
    if r.returncode == 3: return 'Linux finds no Bluetooth in this computer.'
    a = None
    for _ in range(30):
        a = adapter()
        if a: break
        time.sleep(.5)
    if not a: off(True); return 'Bluetooth did not start.'
    try: put(a, 'org.bluez.Adapter1', 'Powered', GLib.Variant('b', True))
    except GLib.Error as e: off(True); return f'Bluetooth did not start: {e.message}'
    GLib.idle_add(register)
    if safe(): return 'on'
    timer = GLib.timeout_add_seconds(40, late); return 'check'
def late():   # nobody pressed a key
    global timer
    timer = 0; threading.Thread(target=off, args=(True,), daemon=True).start(); return False
def kept():
    """The keyboard works: Bluetooth may stay."""
    global timer
    if timer: GLib.source_remove(timer); timer = 0
    safe(True); return is_on()
def off(again=False):
    global timer
    if timer: GLib.source_remove(timer); timer = 0
    m.run('sudo', '-n', '/usr/lib/maya/bluetooth-switch', 'off', *(['again'] if again else []), wait=30); return 'Bluetooth is off.'

# ---- questions a device may ask while it is paired
def register():
    global agent
    try:
        if not agent: agent = bus().register_object('/maya/agent', Gio.DBusNodeInfo.new_for_xml(AGENT).interfaces[0], question, None, None)
        bus().call_sync('org.bluez', '/org/bluez', 'org.bluez.AgentManager1', 'RegisterAgent', GLib.Variant('(os)', ('/maya/agent', 'DisplayYesNo')), None, Gio.DBusCallFlags.NONE, 5000, None)
        bus().call_sync('org.bluez', '/org/bluez', 'org.bluez.AgentManager1', 'RequestDefaultAgent', GLib.Variant('(o)', ('/maya/agent',)), None, Gio.DBusCallFlags.NONE, 5000, None)
    except GLib.Error as e: print('bluetooth agent:', e.message)
    return False
def question(c, sender, path, face, name, args, call_):
    a = args.unpack(); ours = bool(a) and a[0] in mine
    def no(): call_.return_dbus_error('org.bluez.Error.Rejected', 'not asked for by the user')
    if name in ('Release', 'DisplayPinCode', 'DisplayPasskey'): return call_.return_value(None)
    if name == 'Cancel': asked.clear(); tell('OS.got', 'btNumber', None); return call_.return_value(None)
    if not ours: return no()
    if name == 'RequestPinCode': return call_.return_value(GLib.Variant('(s)', ('0000',)))   # what old headsets expect
    if name == 'RequestConfirmation': asked['call'] = call_; return tell('OS.got', 'btNumber', f'{a[1]:06d}')
    if name == 'RequestPasskey': return no()
    call_.return_value(None)
def answer(yes):
    c = asked.pop('call', None)
    if c: c.return_value(None) if yes else c.return_dbus_error('org.bluez.Error.Rejected', 'the user said no')

# ---- devices
def look(seconds=9):
    a = adapter()
    if not a: return []
    try: call(a, 'org.bluez.Adapter1', 'StartDiscovery')
    except GLib.Error: pass
    time.sleep(seconds)
    found = devices()
    try: call(a, 'org.bluez.Adapter1', 'StopDiscovery')
    except GLib.Error: pass
    return [d for d in found if d['near'] or d['paired'] or d['connected']]
def words(ds): return '; '.join(d['name'] + (' (connected' + (f', battery {d["battery"]}%' if d['battery'] is not None else '') + ')' if d['connected'] else ' (known)' if d['paired'] else ' (new)') for d in ds)
def pick(name, ds):
    n = re.sub(r'[^\w]+', ' ', name.lower()).split(); best = [(sum(w in d['name'].lower() for w in n), d['name'].lower() == name.lower(), d['paired']) for d in ds]
    if not n or not ds: return None
    top = max(best); return ds[best.index(top)] if top[0] >= (len(n) + 1) // 2 else None
def connect(name):
    with lock:
        d = pick(name, [x for x in devices() if x['paired']]) or pick(name, look())
        if not d:
            d = pick(name, look(12)); near = devices()
            if not d: return f'No device like "{name}" was found. ' + (f'In reach: {words(near)}. ' if near else 'Nothing else was found either. ') + 'A new device must first be put in pairing mode.'
        if d['typing']: return f'{d["name"]} is a keyboard or mouse. The iMac passes these on by itself, and pairing one here would undo its pairing with macOS, so it was left alone.'
        if d['connected']: return f'{d["name"]} is connected already.'
        mine.add(d['at'])
        try:
            if not d['paired']: call(d['at'], FACE, 'Pair', wait=60)
            put(d['at'], FACE, 'Trusted', GLib.Variant('b', True)); call(d['at'], FACE, 'Connect', wait=40)
        except GLib.Error as e:
            why = Gio.DBusError.get_remote_error(e) or ''
            return f'{d["name"]} could not be connected: ' + ('it did not accept the pairing. Put it in pairing mode and try again.' if 'Authentication' in why or 'Rejected' in why else 'it did not answer. Is it switched on and close by?' if re.search('Timeout|NoReply|ConnectionAttempt|Failed', why) else e.message)
        for _ in range(10):
            if any(x['at'] == d['at'] and x['connected'] for x in devices()): return f'{d["name"]} is connected.' + (' Its sound comes on by itself in a few seconds.' if d['kind'].startswith('audio') else '')
            time.sleep(.5)
        return f'{d["name"]} did not stay connected.'
def disconnect(name):
    d = pick(name, [x for x in devices() if x['connected']]) if name else next((x for x in devices() if x['connected']), None)
    if not d: return 'Nothing like that is connected.'
    try: call(d['at'], FACE, 'Disconnect', wait=20)
    except GLib.Error as e: return f'{d["name"]} could not be disconnected: {e.message}'
    return f'{d["name"]} is disconnected.'
def state(): return {'fits': fits(), 'on': is_on(), 'list': [{k: d[k] for k in ('name', 'paired', 'connected', 'typing', 'battery')} for d in devices()]}
