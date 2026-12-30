#!/usr/bin/python3
"""Puts an update in place: run as root inside Maya OS, from the update's own folder (made by payload.sh).
tree/ holds single files of the system, maya/ the new /usr/lib/maya without the voices, which stay.
Every step is whole or not there at all, so that a power cut leaves something that starts."""
import ctypes, fcntl, os, pathlib, pwd, re, shutil, subprocess, sys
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
os.sync()
# The start-up menu, on sticks made before 1.4: no driver for NVIDIA, on which some laptops stop, and a line more.
menu = root / 'boot/grub/grub.cfg'
def settle():
    """The first program on the stick reads the files without the notes that Linux keeps of recent changes. Holding the
    whole disk still for a moment writes all of it to its place. A second process lets go again, whatever happens here."""
    os.sync(); d = os.open(root, os.O_RDONLY); child = os.fork()
    if not child:
        import time; time.sleep(5)
        try: fcntl.ioctl(d, 0xC0045878, 0)   # FITHAW
        except OSError: pass
        os._exit(0)
    try: fcntl.ioctl(d, 0xC0045877, 0); fcntl.ioctl(d, 0xC0045878, 0)   # FIFREEZE, FITHAW
    except OSError as e: print('settle:', e, file=sys.stderr)
    os.kill(child, 9); os.waitpid(child, 0); os.close(d)
def better(text):
    """None when it is not the menu we know, or up to date."""
    e = re.findall(r"^menuentry '([^']*)' \{\n(.*?)^\}\n?", text, re.M | re.S)
    if 'modprobe.blacklist=nouveau' in text or [n for n, _ in e] != ['Maya OS', 'Maya OS, simple picture']: return
    a, b = e[0][1], e[1][1]
    if a.count(' ro rootwait ') != 1 or b.count(' nomodeset efi=noruntime ') != 1: return
    return text.replace(a, a.replace(' ro rootwait ', ' ro rootwait modprobe.blacklist=nouveau ')).rstrip('\n') + "\nmenuentry 'Maya OS, simple picture for a PC' {\n  set gfxpayload=1920x1080,1920x1200,2560x1440,1680x1050,1600x900,1366x768,1440x900,1280x800,keep\n" + b.replace(' efi=noruntime ', ' ') + '}\n'
try:
    text = better(menu.read_text()) if menu.exists() else None
    if text:
        t = menu.with_name('.grub.new'); t.write_text(text)
        with open(t, 'rb') as f: os.fsync(f.fileno())
        os.replace(t, menu); settle()
except OSError as e: print('menu:', e, file=sys.stderr)
# Parts of Ubuntu that the first image lacks, as proper packages, so that they get their security updates too. From this
# folder when they fit what is on the stick; else fresh from Ubuntu. Without them only Bluetooth, reading PDFs, the firewall, the Terminal and an iPhone's own kind of photo are missing.
WANTED = ('bluez', 'libspa-0.2-bluetooth', 'poppler-utils', 'nftables', 'gir1.2-vte-2.91', 'heif-gdk-pixbuf', 'libheif-plugin-libde265'); parts = sorted((here / 'parts').glob('*.deb')); info = root / 'var/lib/dpkg/info'
def has(w): return (info / f'{w}.list').exists() or (info / f'{w}:amd64.list').exists()
def lacks(): return [w for w in WANTED if not has(w)]
parts = [p for p in parts if not has(p.name.split('_')[0])]   # what is there may be newer already
if parts and str(root) == '/' and lacks():
    env = {**os.environ, 'DEBIAN_FRONTEND': 'noninteractive', 'LC_ALL': 'C.UTF-8', 'PATH': '/usr/sbin:/usr/bin:/sbin:/bin'}; get = ['apt-get', '-y', '-q', '--no-install-recommends', '-o', 'DPkg::Lock::Timeout=120', '-o', 'APT::Sandbox::User=root']
    def do(*c):
        try: return subprocess.run(c, env=env, stdin=subprocess.DEVNULL, stdout=sys.stderr, timeout=600).returncode == 0
        except (OSError, subprocess.TimeoutExpired) as e: print(e, file=sys.stderr); return False
    do('dpkg', '--configure', '-a')
    # also where apt keeps downloads: when its lists know the same version, it looks for the file there, not in this folder
    cache = pathlib.Path('/var/cache/apt/archives'); cache.mkdir(parents=True, exist_ok=True); copies = [cache / p.name for p in parts]
    for p, c in zip(parts, copies): shutil.copy(p, c)
    if not do(*get, 'install', *map(str, parts)) and lacks(): do('apt-get', '-q', 'update') and do(*get, 'install', *WANTED)
    for c in copies: c.unlink(missing_ok=True)
    print('parts still missing:', lacks(), file=sys.stderr); os.sync()
if str(root) == '/':
    subprocess.run(['usermod', '-aG', 'render', 'maya'], stdout=sys.stderr)      # the browser opens the graphics chip itself; without this, dark pages on a MacBook Air
    subprocess.run(['systemctl', 'daemon-reload'], stdout=sys.stderr)
print('done')
