"""How large everything is drawn. The number of dots is always the screen's own; on a screen with small dots, such as a
laptop's, everything is drawn larger, and on a screen with very few dots a little smaller, so that all of it fits.
What the user prefers is kept for each screen, because the stick may move between computers."""
import json, os, pathlib, re, subprocess
KEPT = pathlib.Path(os.environ.get('MAYA_FILES') or pathlib.Path.home(), 'Maya/sizes.json'); LEAST, MOST = 60, 300
def screen():
    """(name, dots across, dots down, millimetres across)"""
    try: out = subprocess.run(['xrandr', '--current'], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.TimeoutExpired): out = ''
    found = [(bool(p), n, int(w), int(h), int(mm or 0)) for n, p, w, h, mm in re.findall(r'^(\S+) connected (primary )?(\d+)x(\d+)\+\d+\+\d+[^\n]*?(?:(\d+)mm x \d+mm)?$', out, re.M)]
    return (sorted(found, key=lambda f: not f[0]) or [(0, 'screen', 1280, 800, 0)])[0][1:]
def fitting(w, h, mm):
    """The size in percent for a screen of this kind."""
    dpi = w / (mm / 25.4) if mm >= 150 else 96 * max(1, w / 1920)   # some screens don't say how wide they are, or say nonsense
    if not 60 < dpi < 600: dpi = 96
    f = int(dpi / 125 * 4 + .3) / 4
    if f > 1: f = max(1, min(f, int(w / 1280 * 4) / 4, int(h / 720 * 4) / 4))
    else: f = min(1, max(.75, min(w / 1024, h / 700)))
    return round(f * 100)
def name(s): return f'{s[0]} {s[1]}x{s[2]}'
def kept():
    try: k = json.loads(KEPT.read_text()); return k if isinstance(k, dict) else {}
    except (OSError, ValueError): return {}
def now():
    s = screen(); own = fitting(*s[1:]); n = kept().get(name(s))
    return {'size': n if isinstance(n, int) and LEAST <= n <= MOST else own, 'fitting': own, 'dots': f'{s[1]} by {s[2]}'}
def keep(size=None):
    """None: what fits again."""
    s = screen(); k = kept(); k.pop(name(s), None)
    if size is not None: k[name(s)] = max(LEAST, min(MOST, int(size)))
    KEPT.parent.mkdir(exist_ok=True); t = KEPT.with_name('.sizes.new'); t.write_text(json.dumps(k)); os.replace(t, KEPT); others(); return now()
def others():
    """Tells the other programs (browser, Pulse, small windows); they follow when they are opened again."""
    try: subprocess.run(['xrdb', '-merge', '-nocpp'], input=f'Xft.dpi: {round(96 * now()["size"] / 100)}\n', text=True, capture_output=True, timeout=5)
    except (OSError, subprocess.TimeoutExpired): pass
