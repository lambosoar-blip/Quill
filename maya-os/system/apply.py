#!/usr/bin/python3
"""Puts an update in place: run as root inside Maya OS, from the update's own folder (made by payload.sh).
tree/ holds single files of the system, maya/ the new /usr/lib/maya without the voices, which stay.
Every step is whole or not there at all, so that a power cut leaves something that starts."""
import ctypes, os, pathlib, pwd, shutil, subprocess, sys
here = pathlib.Path(__file__).resolve().parent; root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/')
lib = root / 'usr/lib'; now, new, state = lib / 'maya', lib / 'maya.other', root / 'var/lib/maya'
os.umask(0o022)
for p in sorted((here / 'tree').rglob('*')):
    to = root / p.relative_to(here / 'tree')
    if p.is_dir(): to.mkdir(parents=True, exist_ok=True); continue
    t = to.with_name('.' + to.name + '.new'); shutil.copy(p, t); os.chown(t, 0, 0); os.chmod(t, p.stat().st_mode & 0o755 if 'sudoers.d' not in to.parts else 0o440)
    with open(t, 'rb') as f: os.fsync(f.fileno())
    os.replace(t, to)
shutil.rmtree(new, ignore_errors=True); shutil.copytree(here / 'maya', new)
for p in [new, *new.rglob('*')]: os.chown(p, 0, 0); os.chmod(p, 0o755 if p.is_dir() or p.stat().st_mode & 0o100 else 0o644)
for name in ('voices', 'voice-python'):   # the same files, not a second copy
    if (now / name).exists() and not (new / name).exists(): subprocess.run(['cp', '-al', now / name, new / name], check=True)
state.mkdir(exist_ok=True); good = state / 'good'
if not good.exists(): good.touch()
os.chown(good, *(lambda u: (u.pw_uid, u.pw_gid))(pwd.getpwnam('maya')))
(state / 'trial').write_text('0'); os.sync()
if now.exists():
    if ctypes.CDLL(None, use_errno=True).syscall(316, -100, os.fsencode(now), -100, os.fsencode(new), 2): sys.exit(os.strerror(ctypes.get_errno()))   # renameat2, exchange
else: new.rename(now)
os.sync(); print('done')
