#!/usr/bin/python3
"""At every start, before the password: may the browser draw with the graphics chip of this computer?
On Intel's chips of 2013 (Haswell, as in a MacBook Air of that year) Firefox shows only dark pages with it, so there it draws
without. It is a policy, not a setting of the user's: the same stick starts other computers, where the chip is fine."""
import json, os, pathlib, sys
def haswell(drm='/sys/class/drm'):
    for c in sorted(pathlib.Path(drm).glob('card[0-9]*/device')):
        try: maker, chip = (int((c / f).read_text(), 16) for f in ('vendor', 'device'))
        except (OSError, ValueError): continue
        if maker == 0x8086 and chip >> 8 in (0x04, 0x0a, 0x0c, 0x0d) and chip != 0x0a84: return True   # 0a84 is a later one
    return False
def policy(at, plain):
    p = json.loads(at.read_text()); q = p['policies']
    if (q.get('HardwareAcceleration') is False) == plain: return False
    if plain: q['HardwareAcceleration'] = False
    else: q.pop('HardwareAcceleration', None)
    t = at.with_name('.policies.new'); t.write_text(json.dumps(p, indent=1) + '\n'); os.chmod(t, 0o644)
    with open(t, 'rb') as f: os.fsync(f.fileno())
    os.replace(t, at); return True
if __name__ == '__main__':
    try: policy(pathlib.Path('/etc/firefox/policies/policies.json'), haswell())
    except Exception as e: print('drawing:', e, file=sys.stderr)   # never in the way of a start
