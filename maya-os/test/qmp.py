"""Presses keys, moves the mouse and takes pictures in the pretend Mac. qmp.py <folder> shot a.png | type "text" | key ret | click x y | right x y | move x y | drag x y x y | plug drive | unplug drive | quit"""
import json, os, socket, sys, time
from PIL import Image
D, do, *a = sys.argv[1:]
s = socket.socket(socket.AF_UNIX); s.connect(D + '/qmp'); f = s.makefile('rw')
def cmd(name, **args):
    f.write(json.dumps({'execute': name, 'arguments': args}) + '\n'); f.flush()
    while True:
        r = json.loads(f.readline())
        if 'return' in r or 'error' in r: return r
f.readline(); cmd('qmp_capabilities')
def key(*ks): cmd('send-key', keys=[{'type': 'qcode', 'data': k} for k in ks], **{'hold-time': 60}); time.sleep(.13)
NAMES = {' ': 'spc', '\n': 'ret', '-': 'minus', '.': 'dot', ',': 'comma', '/': 'slash', "'": 'apostrophe', '=': 'equal', ';': 'semicolon'}
if do == 'shot':
    p = os.path.abspath(a[0]); print(cmd('screendump', filename=p + '.ppm')); Image.open(p + '.ppm').save(p); os.remove(p + '.ppm')
elif do == 'type':
    for c in a[0]:
        if c.isupper(): key('shift', c.lower())
        elif c == ':': key('shift', 'semicolon')
        else: key(NAMES.get(c, c))
elif do == 'key': key(*a[0].split('+'))
elif do in ('click', 'right', 'move', 'drag'):   # drag x y x y
    def go(x, y): cmd('input-send-event', events=[{'type': 'abs', 'data': {'axis': n, 'value': int(v) * 32767 // int(os.environ.get(*e))}} for n, v, e in (('x', x, ('W', 1680)), ('y', y, ('H', 1050)))]); time.sleep(.2)
    def press(down): cmd('input-send-event', events=[{'type': 'btn', 'data': {'button': 'right' if do == 'right' else 'left', 'down': down}}]); time.sleep(.15)
    go(*a[:2])
    if do != 'move': press(True)
    if do == 'drag':
        for n in range(1, 9): go(*(int(a[k]) + (int(a[k + 2]) - int(a[k])) * n // 8 for k in (0, 1)))
    if do != 'move': press(False)
elif do == 'plug': print(cmd('device_add', driver='usb-storage', drive=a[0], id='p' + a[0], removable=True))
elif do == 'unplug': print(cmd('device_del', id='p' + a[0]))
else: print(cmd(do))
