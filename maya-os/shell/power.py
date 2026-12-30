"""The battery of a laptop, and the room on the stick. Only looked at, never changed."""
import json, os, pathlib, shutil, subprocess
HOME = pathlib.Path(os.environ.get('MAYA_FILES') or pathlib.Path.home())
SUPPLY = pathlib.Path(os.environ.get('MAYA_POWER') or '/sys/class/power_supply'); STARTUP = pathlib.Path('/run/maya-startup.json')

# ------------------------------------------------------------ battery
def word(d, n):
    try: return (d / n).read_text().strip()
    except OSError: return ''
def number(d, n):
    try: return abs(int(word(d, n)))
    except ValueError: return 0
def battery():
    """None on a computer without one."""
    cells, plug = [], False
    for d in sorted(SUPPLY.glob('*')):
        if word(d, 'type') in ('Mains', 'USB'): plug = plug or word(d, 'online') == '1'
        if word(d, 'type') != 'Battery' or word(d, 'scope') == 'Device' or word(d, 'present') == '0': continue   # mice and headphones have batteries too
        k, flow = ('energy', 'power_now') if number(d, 'energy_full') else ('charge', 'current_now')
        cells.append({'now': number(d, k + '_now'), 'full': number(d, k + '_full'), 'new': number(d, k + '_full_design'), 'flow': number(d, flow), 'state': word(d, 'status'), 'percent': number(d, 'capacity'), 'cycles': number(d, 'cycle_count')})
    if not cells: return None
    s = {k: sum(c[k] for c in cells) for k in ('now', 'full', 'new', 'flow')}; states = {c['state'] for c in cells}
    level = min(100, round(100 * s['now'] / s['full'])) if s['full'] and s['now'] else round(sum(c['percent'] for c in cells) / len(cells))
    state = 'charging' if 'Charging' in states else 'battery' if 'Discharging' in states and not plug else 'full' if 'Full' in states or level >= 98 else 'plugged' if plug or 'Not charging' in states else 'battery'
    left = s['full'] - s['now'] if state == 'charging' else s['now'] if state == 'battery' else 0
    minutes = round(60 * left / s['flow']) if s['flow'] and left > 0 else 0
    health = round(100 * s['full'] / s['new']) if s['full'] and s['new'] else 0
    return {'level': level, 'state': state, 'minutes': minutes if 0 < minutes < 1500 else 0, 'health': min(100, health) if 5 <= health <= 130 else 0, 'cycles': max(c['cycles'] for c in cells)}
def hours(n): return f'{n} minutes' if n < 60 else f'{n // 60} h {n % 60:02d} min'
def battery_words(b=None):
    b = b or battery()
    if not b: return 'This computer has no battery.'
    t = f'The battery is at {b["level"]} percent, ' + {'charging': 'charging', 'full': 'full and plugged in', 'plugged': 'plugged in but not charging just now', 'battery': 'and the computer is running on it'}[b['state']] + '.'
    if b['minutes']: t += f' About {hours(b["minutes"])} ' + ('until it is full.' if b['state'] == 'charging' else 'left at the present use.')
    if b['health']: t += f' When full it holds {b["health"]} percent of what it held when new.'
    if b['cycles']: t += f' It has been through {b["cycles"]} full charges.'
    return t
said = 100
def low(b):
    """A warning, once at 15 percent and once at 7."""
    global said
    if not b or b['state'] != 'battery': said = 100; return ''
    step = 7 if b['level'] <= 7 else 15 if b['level'] <= 15 else 100
    if step >= said: return ''
    said = step
    return f'The battery is at {b["level"]} percent. ' + ('Plug the computer in now, or switch it off: losing power while it writes can damage the stick.' if step == 7 else 'Time to plug the computer in.')

# ------------------------------------------------------------ the stick
def room(p):
    d = shutil.disk_usage(p); return {'used': d.used, 'total': d.used + d.free}
def whole():
    """The size of the stick itself."""
    try:
        s = subprocess.run(['findmnt', '-no', 'SOURCE', '/'], capture_output=True, text=True, timeout=5).stdout.strip(); d = pathlib.Path('/sys/class/block', os.path.basename(s)).resolve()
        return int((d.parent / 'size').read_text()) * 512 if (d / 'partition').exists() else 0
    except (OSError, ValueError, subprocess.TimeoutExpired): return 0
def stick():
    out = {'whole': whole(), 'files': room(HOME), 'system': room('/'), 'startup': None}
    try: out['startup'] = json.loads(STARTUP.read_text())
    except (OSError, ValueError): pass
    return out
def size(n): return f'{n / 1e6:.0f} MB' if n < 1e9 else f'{n / 1e9:.1f} GB'
def stick_words():
    s = stick()
    def part(name, r): return f'{name}: {size(r["used"])} of {size(r["total"])} used ({100 * r["used"] / max(1, r["total"]):.0f} percent), {size(r["total"] - r["used"])} free'
    return (f'The stick holds {size(s["whole"])} in all. ' if s['whole'] else '') + '; '.join([part('The user\'s own files', s['files']), part('Maya OS and its programs', s['system'])] + ([part('The start-up part (EFI)', s['startup'])] if s['startup'] else [])) + '.'
