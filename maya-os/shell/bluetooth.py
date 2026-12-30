"""Bluetooth through bluetoothd (org.bluez on the system bus). Off at every start, see bluetooth-switch.
Keyboards and mice are never paired here: the Mac's chip already passes them on, and pairing one again under Linux
would undo its pairing with macOS."""
import json, pathlib, re, subprocess, threading, time
from gi.repository import Gio, GLib
m = None; tell = None; lock = threading.Lock(); asked = {}; agent = 0; timer = 0; mine = set(); line = None; seen = {}; hunt = threading.Lock(); enough = threading.Event(); trouble = ''
FACE = 'org.bluez.Device1'
AGENT = '''<node><interface name="org.bluez.Agent1"><method name="Release"/><method name="Cancel"/>
<method name="RequestPinCode"><arg type="o" direction="in"/><arg type="s" direction="out"/></method><method name="RequestPasskey"><arg type="o" direction="in"/><arg type="u" direction="out"/></method>
<method name="DisplayPinCode"><arg type="o" direction="in"/><arg type="s" direction="in"/></method><method name="DisplayPasskey"><arg type="o" direction="in"/><arg type="u" direction="in"/><arg type="q" direction="in"/></method>
<method name="RequestConfirmation"><arg type="o" direction="in"/><arg type="u" direction="in"/></method><method name="RequestAuthorization"><arg type="o" direction="in"/></method>
<method name="AuthorizeService"><arg type="o" direction="in"/><arg type="s" direction="in"/></method></interface></node>'''
def bus():
    """One line to bluetoothd, held for good. bluetoothd ends a search, and forgets who answers for a pairing, when the one
    who asked hangs up, and GLib hangs up as soon as nobody holds the line."""
    global line
    if not line or line.is_closed(): line = Gio.bus_get_sync(Gio.BusType.SYSTEM); line.set_exit_on_close(False)
    return line
def call(path, face, f, args=None, wait=10): return bus().call_sync('org.bluez', path, face, f, args, None, Gio.DBusCallFlags.NO_AUTO_START, wait * 1000, None).unpack()
def put(path, face, name, value): call(path, 'org.freedesktop.DBus.Properties', 'Set', GLib.Variant('(ssv)', (face, name, value)))
def objects():
    try: return call('/', 'org.freedesktop.DBus.ObjectManager', 'GetManagedObjects')[0]
    except GLib.Error: return {}
def adapter(all_=None): return min((p for p, f in (all_ or objects()).items() if 'org.bluez.Adapter1' in f), default=None)
def fits(): return pathlib.Path('/usr/libexec/bluetooth/bluetoothd').exists()
def is_on(): a = adapter(); return bool(a and objects()[a]['org.bluez.Adapter1'].get('Powered'))
def devices():
    out = []; all_ = objects(); a = adapter(all_)
    for p, f in all_.items():
        d = f.get(FACE)
        if not d or not a or not p.startswith(a + '/'): continue
        kind = d.get('Icon', ''); classic = 'Class' in d; sound = kind.startswith('audio') or d.get('Class', 0) >> 8 & 31 == 4; name = d.get('Name')
        if not name and not (sound or d.get('Paired')): continue   # the nameless rest: tags, watches and phones of passers-by
        name = d.get('Alias') if name else f'{"Headphones or speaker" if sound else "Device"} without a name ({d.get("Address", "")[-5:]})'
        out.append({'at': p, 'name': name, 'kind': kind, 'sound': sound, 'classic': classic, 'does': d.get('UUIDs', []), 'paired': d.get('Paired', False), 'connected': d.get('Connected', False), 'near': 'RSSI' in d, 'battery': f.get('org.bluez.Battery1', {}).get('Percentage'),
            'typing': kind in ('input-keyboard', 'input-mouse', 'input-tablet') or bool(re.search(r'keyboard|mouse|trackpad', name, re.I))})
    # headphones often show up twice, and only the classic one of the two carries sound
    both = {d['name'] for d in out if d['classic']}; out = [d for d in out if d['classic'] or d['paired'] or d['name'] not in both]
    return sorted(out, key=lambda d: (not d['connected'], not d['paired'], not d['sound'], d['name'].lower()))
def of(name):
    try: return (pathlib.Path('/sys/class/dmi/id') / name).read_text().strip()
    except OSError: return ''
def apple(): return 'apple' in of('sys_vendor').lower()
def note(**new):
    """What is known about Bluetooth on this computer, as the stick moves between computers: safe (the keyboard works beside it), on."""
    p = m.HERS / 'bluetooth.json'; me = ' '.join(filter(None, (of('sys_vendor'), of('product_name')))) or 'this'
    try: all_ = json.loads(p.read_text()).get('computers', {})
    except (OSError, ValueError, AttributeError): all_ = {}
    if new: all_[me] = {**all_.get(me, {}), **new}; m.keep(p, json.dumps({'computers': all_}))
    return all_.get(me, {})
def safe(): return note().get('safe', False)

# ---- on and off
def on():
    """'on', 'check' (on, but the user must show within 40 seconds that the keyboard still works), or why not."""
    global timer
    if not fits(): return 'The Bluetooth part is not on this stick. Updating Maya OS again, with the internet connected, puts it there.'
    if is_on():
        if safe(): note(on=True)
        return 'on'
    r = m.run('sudo', '-n', '/usr/lib/maya/bluetooth-switch', 'on', wait=40)
    if r.returncode == 3: return 'Linux finds no Bluetooth in this computer.'
    if r.returncode == 4: return 'Bluetooth is blocked by a switch or a key on this computer, often the one with an aeroplane or an antenna on it. Press it, then try again.'
    a = None
    for _ in range(30):
        a = adapter()
        if a: break
        time.sleep(.5)
    if not a: off(True); return 'Bluetooth did not start.'
    for n in range(20):   # bluetoothd is often busy doing the same by itself
        if is_on(): break
        try: put(a, 'org.bluez.Adapter1', 'Powered', GLib.Variant('b', True))
        except GLib.Error as e:
            if n == 19: off(True); return f'Bluetooth did not start: {plain(e)}'
        time.sleep(.5)
    GLib.idle_add(register)
    if safe(): note(on=True); reunite(); return 'on'
    timer = GLib.timeout_add_seconds(40, late); return 'check'
def late():   # nobody pressed a key
    global timer
    timer = 0; threading.Thread(target=off, args=(True,), daemon=True).start(); return False
def kept():
    """The keyboard works: Bluetooth may stay."""
    global timer
    if timer: GLib.source_remove(timer); timer = 0
    note(safe=True, on=True); r = is_on()
    if r: reunite()
    return r
def off(again=False):
    global timer
    if timer: GLib.source_remove(timer); timer = 0
    enough.set(); seen.clear(); m.run('sudo', '-n', '/usr/lib/maya/bluetooth-switch', 'off', *(['again'] if again else []), wait=30); return 'Bluetooth is off.'
def leave(again=False):
    """Switched off by the user, so it stays off at the next start."""
    note(on=False); return off(again)
def start():
    """At the start: on again where it was left on. Never on a Mac, whose chip passes a Bluetooth keyboard on only while this is off."""
    if not apple() and fits() and note().get('safe') and note().get('on') and not is_on(): on()
def link(d, wait):
    """Sound by name first: for a device that speaks both kinds of Bluetooth, a plain Connect may choose the kind without sound, and wait in vain."""
    done = False
    for u in ('110b', '111e'):   # music, then calls
        u = f'0000{u}-0000-1000-8000-00805f9b34fb'
        if u in d['does'] and (done or u.startswith('0000110b') or not any(x.startswith('0000110b') for x in d['does'])):
            try: call(d['at'], FACE, 'ConnectProfile', GLib.Variant('(s)', (u,)), wait=wait); done = True
            except GLib.Error: pass
    if not done: call(d['at'], FACE, 'Connect', wait=wait)
def reunite():
    """The devices it knows come back by themselves, those with sound first. A device that is switched off costs nothing but the wait."""
    def go():
        for d in [d for d in devices() if d['paired'] and not d['connected'] and not d['typing']]:
            if not lock.acquire(timeout=60): return
            try: link(d, 20)
            except GLib.Error: pass
            finally: lock.release()
    threading.Thread(target=go, daemon=True).start()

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
def plain(e): return re.sub(r'^GDBus\.Error:\S+:? *', '', e.message).strip() or 'it is busy. Please try again.'
def search(a, kind):
    global trouble
    try: call(a, 'org.bluez.Adapter1', 'SetDiscoveryFilter', GLib.Variant('(a{sv})', ({'Transport': GLib.Variant('s', kind)},)))
    except GLib.Error: pass
    try: call(a, 'org.bluez.Adapter1', 'StartDiscovery'); return True
    except GLib.Error as e: trouble = 'The search did not start: ' + plain(e); return False
def look(name=None):
    """About 25 seconds: first the way headphones and speakers are found, then every way. It ends early when `name` turns up."""
    global trouble
    a = adapter()
    if not a: return []
    enough.set()
    with hunt:
        enough.clear(); seen.clear(); trouble = ''; found = False
        for kind, seconds in ('bredr', 14), ('auto', 11):
            if not search(a, kind): continue
            end = time.time() + seconds
            while time.time() < end and not found and not enough.wait(.7):
                for d in devices():
                    if d['near'] or d['connected']: seen[d['at']] = d
                found = bool(name and pick(name, list(seen.values())))
            try: call(a, 'org.bluez.Adapter1', 'StopDiscovery')
            except GLib.Error: pass
            if found or enough.is_set(): break
        if not seen and not trouble: trouble = m.run('sudo', '-n', '/usr/lib/maya/bluetooth-switch', 'words').stdout.strip()[:400]
    return near()
def near():
    now = {d['at']: d for d in devices()}; return [d for p, d in now.items() if p in seen or d['near'] or d['paired'] or d['connected']]
def words(ds): return '; '.join(d['name'] + (' (connected' + (f', battery {d["battery"]}%' if d['battery'] is not None else '') + ')' if d['connected'] else ' (known)' if d['paired'] else ' (new)') for d in ds)
def pick(name, ds):
    n = re.sub(r'[^\w]+', ' ', name.lower()).split(); best = [(sum(w in d['name'].lower() for w in n), d['name'].lower() == name.lower(), d['paired']) for d in ds]
    if not n or not ds: return None
    top = max(best); return ds[best.index(top)] if top[0] >= (len(n) + 1) // 2 else None
def connect(name):
    with lock:
        enough.set()   # a search that still runs would be in the way
        with hunt: pass
        d = pick(name, [x for x in devices() if x['paired']]) or pick(name, near())
        if not d:
            d = pick(name, look(name)); rest = near()
            if not d: return f'No device like "{name}" was found. ' + (f'In reach: {words(rest)}. ' if rest else 'Nothing else was found either. ') + 'A new device must first be put in pairing mode.' + (f' {trouble}' if trouble else '')
        if d['typing']: return f'{d["name"]} is a keyboard or mouse. The iMac passes these on by itself, and pairing one here would undo its pairing with macOS, so it was left alone.'
        if d['connected']: return f'{d["name"]} is connected already.'
        if not agent: register()
        mine.add(d['at'])
        try:
            if not d['paired']: call(d['at'], FACE, 'Pair', wait=60)
            put(d['at'], FACE, 'Trusted', GLib.Variant('b', True)); link(next((x for x in devices() if x['at'] == d['at']), d), 40)
        except GLib.Error as e:
            why = Gio.DBusError.get_remote_error(e) or ''
            return f'{d["name"]} could not be connected: ' + ('it did not accept the pairing. ' + ('It may have forgotten this computer: let this computer forget it too, put it in pairing mode and connect it again.' if d['paired'] else 'Put it in pairing mode and try again.') if 'Authentication' in why or 'Rejected' in why else 'it did not answer. Is it switched on and close by?' if re.search('Timeout|NoReply|ConnectionAttempt|Failed', why) else e.message)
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
def forget(name):
    d = pick(name, [x for x in devices() if x['paired']])
    if not d: return f'No device like "{name}" is remembered.'
    if d['typing']: return f'{d["name"]} is a keyboard or mouse and stays as it is.'
    try: call(d['at'].rsplit('/', 1)[0], 'org.bluez.Adapter1', 'RemoveDevice', GLib.Variant('(o)', (d['at'],)))
    except GLib.Error as e: return f'{d["name"]} could not be forgotten: {e.message}'
    seen.pop(d['at'], None); return f'{d["name"]} is forgotten. To use it again, put it in pairing mode.'
def state(): return {'fits': fits(), 'on': is_on(), 'looking': hunt.locked(), 'trouble': trouble, 'list': [{k: d[k] for k in ('name', 'paired', 'connected', 'typing', 'battery')} for d in near()]}
