#!/usr/bin/python3
"""Only on a stick made for testers, from its first start on: what still has to come from the internet. First Firefox, straight
from Mozilla: Mozilla does not let others pass on a Firefox whose settings are changed, so such a stick is made without it, and
without it nobody can get the key that Maya asks for. Then whatever Maya OS is newer than the stick, with its own update and its
seal; from then on the Update button does that. Where things stand is in NOW, for her page (shell/begin.js).
It waits for a connection and begins the moment there is one. A download that breaks off goes on from where it stopped."""
import glob, json, os, pathlib, re, signal, subprocess, sys, time
sys.path.insert(0, '/usr/lib/maya'); import updates
DONE, READY = pathlib.Path('/var/lib/maya/first-update'), pathlib.Path('/var/lib/maya/ready')
FIREFOX, NOW = pathlib.Path('/usr/lib/firefox-esr/firefox'), pathlib.Path('/run/maya-arriving.json')
CACHE = pathlib.Path('/var/cache/apt/archives')
ENV = {**os.environ, 'DEBIAN_FRONTEND': 'noninteractive', 'LC_ALL': 'C.UTF-8', 'PATH': '/usr/sbin:/usr/bin:/sbin:/bin'}
SLOW = ['-q', '-o', 'DPkg::Lock::Timeout=600', '-o', 'Acquire::Retries=0', *(x for k in ('http', 'https') for x in ('-o', f'Acquire::{k}::Timeout=20'))]
last = None
def now(state, **more):
    global last
    d = {'state': state, **more}
    if d == last: return
    t = NOW.with_suffix('.new'); t.write_text(json.dumps(d)); t.chmod(0o644); t.replace(NOW); last = d
def tell(words):
    subprocess.run(['runuser', '-u', 'maya', '--', 'env', 'DISPLAY=:0', 'DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/%d/bus' % os.stat('/home/maya').st_uid, 'notify-send', '-u', 'low', 'Maya OS', words], capture_output=True)
def way():
    """The way out of this computer, or '' without a connection. Another one is worth another try at once."""
    out = ''
    try:
        for l in pathlib.Path('/proc/net/route').read_text().splitlines()[1:]:
            f = l.split()
            if f[1] == '00000000' and int(f[3], 16) & 2: out += f[0] + f[2]
        for l in pathlib.Path('/proc/net/ipv6_route').read_text().splitlines():
            f = l.split()
            if f[1] == '00' and int(f[0], 16) == 0 and int(f[4], 16) and f[9] != 'lo': out += f[9] + f[4]
    except (OSError, IndexError, ValueError): pass
    return out
def mozilla():
    """Only Mozilla's list: Ubuntu's own are ten times as long, and Firefox needs nothing that is not there already."""
    l = [p for p in glob.glob('/etc/apt/sources.list.d/*.list') if 'packages.mozilla.org' in pathlib.Path(p).read_text()]
    return ['-o', f'Dir::Etc::SourceList={l[0]}', '-o', 'Dir::Etc::SourceParts=/dev/null', '-o', 'APT::Get::List-Cleanup=0'] if l else []
def apt(*a, files=None, of=0, state=''):
    """apt-get, and what it said. With files it is a download: how far it is can be seen, and without a connection it is given up."""
    with open('/run/maya-arriving.log', 'w+') as log:
        p = subprocess.Popen(['apt-get', *SLOW, *a], env=ENV, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT, start_new_session=True); was, since, gone = -1, time.time(), 0
        while p.poll() is None:
            time.sleep(.4)
            if not state: continue
            got = sum(f.stat().st_size for n in files or [] for f in (CACHE / n, CACHE / 'partial' / n) if f.exists()); gone = 0 if way() else gone or time.time()
            if got != was: was, since = got, time.time()
            now('waiting' if gone else state, **({'got': got, 'of': of} if of else {}))
            if gone and time.time() - gone > 5 or time.time() - since > 60:
                try: os.killpg(p.pid, signal.SIGTERM)
                except ProcessLookupError: pass
                p.wait()
        log.seek(0); said = log.read()
    if p.returncode: print(a, said[-800:], flush=True)
    return p.returncode == 0, said
def why(said):
    return 'clock' if re.search(r'not valid yet|certificate|not yet valid', said, re.I) else 'room' if re.search(r'enough free space|No space left', said) else ''
def firefox():
    if FIREFOX.exists(): return ''
    now('looking'); subprocess.run(['dpkg', '--configure', '-a'], env=ENV, stdin=subprocess.DEVNULL, capture_output=True); only = mozilla()
    ok, said = apt(*only, 'update', state='looking')
    if not ok: return why(said) or 'away'
    ok, said = apt(*only, '-q', '--print-uris', '--no-install-recommends', 'install', 'firefox-esr')
    if not ok and only:      # it wants something that this stick lacks
        only = []; ok, said = apt('update', state='looking')
        if ok: ok, said = apt('-q', '--print-uris', '--no-install-recommends', 'install', 'firefox-esr')
    if not ok: return why(said) or 'away'
    files = re.findall(r"^'[^']+' (\S+) (\d+) ", said, re.M)
    ok, said = apt(*only, '-y', '--download-only', '--no-install-recommends', 'install', 'firefox-esr', files=[n for n, _ in files], of=sum(int(s) for _, s in files), state='coming')
    if not ok: return why(said) or 'away'
    now('settling'); ok, said = apt(*only, '-y', '--no-download', '--no-install-recommends', 'install', 'firefox-esr'); os.sync()
    subprocess.run(['apt-get', 'clean'])
    if not FIREFOX.exists(): return why(said) or 'away'
    now('here'); tell('Firefox is here. The web, Spotify and signing in to Google Drive work now.'); return ''
def newest():
    if not updates.GOOD.exists() or updates.GOOD.read_text().strip() != updates.mine(): return 'early'      # her page has to have come up, so that there is something to go back to
    n = updates.news()
    if 'problem' in n: return 'away'
    if not n['newer']: print('the newest is here:', n['mine'], flush=True); return ''
    tell(f'Version {n["version"]} is newer than this stick. It is being put in place; you can go on.')
    r = subprocess.run(['/usr/lib/maya/update'], capture_output=True, text=True); print(r.stdout, r.stderr, flush=True)
    if r.returncode == 0: tell(f'Version {n["version"]} is in place. It opens the next time you start.')
    return '' if r.returncode == 0 or 'room' in r.stdout else 'away'
def main():
    if not os.path.exists('/usr/share/maya-os/tester'): return
    now('here' if FIREFOX.exists() else 'waiting')
    while not READY.exists(): time.sleep(1)      # until then the stick has no room for anything (grow in disk.py)
    todo, tries, at, out = [firefox, newest], 0, 0, ''
    while todo:
        here = way()
        if here != out: out, tries, at = here, 0, 0      # a new connection: at once
        if not here:
            if firefox in todo: now('waiting')
        elif time.time() >= at:
            bad = todo[0]()
            if not bad: todo.pop(0); tries = 0; continue
            if bad != 'early': tries += 1
            if todo[0] is firefox:
                now('waiting' if not way() else 'again', why=bad, tries=tries)
                if tries == 3 and newest in todo: todo.remove(newest) if not newest() else None      # Mozilla may be out of reach; Maya OS need not wait for it
            at = time.time() + (3 if bad == 'early' else min(30, 4 * tries))
        time.sleep(1)
    DONE.write_text(updates.mine()); os.sync()
if __name__ == '__main__': main()
