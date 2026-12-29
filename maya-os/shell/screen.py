#!/usr/bin/python3
"""How bright the screen is. The lamp behind it ("light") when Linux can reach it; otherwise, or when the user prefers
that, the picture itself is made darker ("picture"). As a program: screen.py +8, for the keys on the keyboard."""
import json, os, pathlib, re, subprocess, sys
LAMPS = pathlib.Path(os.environ.get('MAYA_LAMPS') or '/sys/class/backlight'); KEPT = pathlib.Path(os.environ.get('MAYA_FILES') or pathlib.Path.home(), 'Maya/screen.json'); LEAST = 15
def lamp():
    order = {'firmware': 0, 'platform': 1, 'raw': 2}; found = []
    for d in LAMPS.glob('*') if LAMPS.is_dir() else []:
        try: found.append((order.get((d / 'type').read_text().strip(), 3), str(d), int((d / 'max_brightness').read_text()), d))
        except (OSError, ValueError): pass
    return min(found)[2:] if found else None
def kept():
    try: return json.loads(KEPT.read_text())
    except (OSError, ValueError): return {}
def keep(**k):
    k = {**kept(), **k}; t = KEPT.with_name('.screen.new'); t.write_text(json.dumps(k)); os.replace(t, KEPT)
def light(): h = lamp(); return max(1, round(100 * int((h[1] / 'brightness').read_text()) / h[0])) if h and h[0] else None
def set_light(n):
    h = lamp(); v = max(1, round(h[0] * n / 100))
    try: (h[1] / 'brightness').write_text(str(v))
    except OSError: subprocess.run(['brightnessctl', '-q', '-c', 'backlight', '-d', h[1].name, 'set', str(v)], capture_output=True)
    return abs(light() - n) <= 100 / h[0] + 1
def set_picture(n):
    out = subprocess.run(['xrandr'], capture_output=True, text=True).stdout; ok = False
    for o in re.findall(r'^(\S+) connected', out, re.M): ok = subprocess.run(['xrandr', '--output', o, '--brightness', f'{n / 100:.2f}'], capture_output=True).returncode == 0 or ok
    return ok
def now(): k = kept(); way = k.get('way') or ('light' if lamp() else 'picture'); return {'level': light() if way == 'light' and lamp() else k.get('level', 100), 'way': way, 'lamp': bool(lamp())}
def change(level=None, by=None, way=None):
    k = now(); want = max(LEAST, min(100, int(level if level is not None else k['level'] + (by or 0)))); note = ''
    if way in ('light', 'picture') and way != k['way']:
        if way == 'light' and not lamp(): return 'Linux can\'t reach the lamp of this screen; only the picture can be made darker.'
        if way == 'light': set_picture(100)
        else: set_light(100) if lamp() else None
        keep(way=way); k['way'] = way
    if k['way'] == 'light' and not set_light(want): k['way'] = 'picture'; note = ' The lamp behind the screen did not answer, so the picture itself is changed.'
    if k['way'] == 'picture':
        if not set_picture(want): return 'The screen did not take the change.'
        keep(level=want)
    return f'The screen is at {want} of 100.' + (' (The picture is made darker, not the lamp.)' if k['way'] == 'picture' and want < 100 and not note else note)
def again():
    k = kept()
    if k.get('level', 100) < 100 and now()['way'] == 'picture': set_picture(k['level'])
if __name__ == '__main__': change(by=int(sys.argv[1]))
