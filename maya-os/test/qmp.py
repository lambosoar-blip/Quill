"""Presses keys, moves the mouse and takes pictures in the pretend Mac. qmp.py <folder> shot a.png | type "text" | key ret | click x y | quit"""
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
elif do == 'click':
    x, y = int(a[0]) * 32767 // int(os.environ.get('W', 1680)), int(a[1]) * 32767 // int(os.environ.get('H', 1050))
    cmd('input-send-event', events=[{'type': 'abs', 'data': {'axis': 'x', 'value': x}}, {'type': 'abs', 'data': {'axis': 'y', 'value': y}}]); time.sleep(.2)
    for d in (True, False): cmd('input-send-event', events=[{'type': 'btn', 'data': {'button': 'left', 'down': d}}]); time.sleep(.15)
else: print(cmd(do))
