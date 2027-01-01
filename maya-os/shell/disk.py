"""The locked part of the stick: everything the user has. Made at the first start in the space after Maya OS itself.
The stick holds: 1 setup (what was pasted in Terminal), 2 start-up files, 3 Maya OS, 4 the locked part."""
import json, os, pathlib, shutil, subprocess, tempfile, time
import mend
STATE = pathlib.Path('/var/lib/maya'); READY = STATE / 'ready'; NAME = 'maya-home'; HOME = pathlib.Path('/home/maya')
CIPHER = ['--type', 'luks2', '--cipher', 'aes-xts-plain64', '--key-size', '256', '--pbkdf', 'argon2id', '--pbkdf-memory', '262144', '--iter-time', '1500']

WEAK = 'Use at least 10 characters, and not only numbers. Three or four words that have nothing to do with each other are good.'
def strong(word): return len(word) >= 10 and not word.replace(' ', '').isdigit()
def sh(*c, **k): return subprocess.run(c, check=True, capture_output=True, **k)
def part(n):
    root = sh('findmnt', '-no', 'SOURCE', '/', text=True).stdout.strip()
    disk = '/dev/' + sh('lsblk', '-no', 'PKNAME', root, text=True).stdout.split()[0]
    return disk, disk + ('p' if disk[-1].isdigit() else '') + str(n)

def setup():
    """What the Terminal script left: MAYA1, then JSON, then zeros."""
    try:
        with open(part(1)[1], 'rb') as f: d = f.read(65536)
        return json.loads(d[6:].split(b'\0')[0]) if d.startswith(b'MAYA1\n') else {}
    except (OSError, ValueError, subprocess.CalledProcessError): return {}
def forget_setup():
    with open(part(1)[1], 'r+b') as f: f.write(b'\0' * 1048576); f.flush(); os.fsync(f.fileno())

def unlock(word, say=lambda w: None):
    """False for a wrong password. say gets what is under way, when the files have to be repaired first."""
    if not pathlib.Path('/dev/mapper', NAME).exists():
        r = subprocess.run(['cryptsetup', 'open', '--allow-discards', '--key-file', '-', part(4)[1], NAME], input=word.encode(), capture_output=True)
        if r.returncode == 2: return False
        if r.returncode: raise RuntimeError(r.stderr.decode())
    mount(say, lambda: volume_key(word)); return True
def volume_key(word):
    """What locks the files themselves. A repair is written down with it before it is made, so that nobody else can read it there."""
    with tempfile.TemporaryDirectory(dir='/run') as d:
        sh('cryptsetup', 'luksDump', '-q', '--dump-volume-key', '--volume-key-file', d + '/k', '--key-file', '-', part(4)[1], input=word.encode()); return pathlib.Path(d, 'k').read_bytes()
def right(word):
    """Is this the password? Nothing is opened by it."""
    return subprocess.run(['cryptsetup', 'open', '--test-passphrase', '--key-file', '-', part(4)[1]], input=word.encode(), capture_output=True).returncode == 0
def mount(say=lambda w: None, key=None):
    mend.mount(f'/dev/mapper/{NAME}', HOME, say, key)
    try: beside()
    except (OSError, subprocess.CalledProcessError) as e: print('networks:', repr(e), flush=True)      # the files matter more
def beside():
    for d in (HOME / '.networks', HOME / '.bluetooth'):
        if os.path.lexists(d) and not d.is_dir(): d.rename(mend.free(d.with_name(d.name + '.old')))
    nets = HOME / '.networks'; nets.mkdir(mode=0o700, exist_ok=True); os.chown(nets, 0, 0)
    place = '/etc/NetworkManager/system-connections'      # Wi-Fi passwords are kept in the locked part too
    if not os.path.ismount(place): sh('mount', '--bind', str(nets), place)
    subprocess.run(['nmcli', 'connection', 'reload'], capture_output=True)
    known = HOME / '.bluetooth'; place = pathlib.Path('/var/lib/bluetooth')      # and the keys of paired devices
    if not os.path.ismount(place):
        place.mkdir(mode=0o700, exist_ok=True); known.mkdir(mode=0o700, exist_ok=True); os.chown(known, 0, 0)
        for d in list(place.iterdir()):      # paired before 1.4.1
            if not (known / d.name).exists(): subprocess.run(['cp', '-a', str(d), str(known)], check=True)
            subprocess.run(['rm', '-rf', str(d)])
        sh('mount', '--bind', str(known), str(place))

def startup():
    """How full the start-up part is, for the user to see. It is only looked at, and only here, where the rights are."""
    try:
        there = subprocess.run(['findmnt', '-no', 'TARGET', part(2)[1]], capture_output=True, text=True).stdout.split()
        if there: u = shutil.disk_usage(there[0])
        else:
            with tempfile.TemporaryDirectory(dir='/run') as d:
                sh('mount', '-o', 'ro,nosuid,nodev,noexec', part(2)[1], d)
                try: u = shutil.disk_usage(d)
                finally: sh('umount', d)
        p = pathlib.Path('/run/maya-startup.json'); p.write_text(json.dumps({'used': u.used, 'total': u.total})); p.chmod(0o644)
    except (OSError, subprocess.CalledProcessError) as e: print('start-up part:', e, flush=True)

def grow(disk):
    """The file for the stick is kept small. Here Maya OS gets the room it needs for updates."""
    start = pathlib.Path('/sys/class/block', os.path.basename(part(3)[1]), 'start').read_text().strip()
    sh('sgdisk', '-d', '3', '-n', f'3:{start}:+3450M', '-t', '3:8300', '-c', '3:maya-os', disk)
    subprocess.run(['partx', '-u', disk], capture_output=True); subprocess.run(['udevadm', 'settle', '-t', '10'])
    sh('resize2fs', part(3)[1])

def make(word, first):
    disk, mine = part(4)
    subprocess.run(['cryptsetup', 'close', NAME], capture_output=True)
    sh('sgdisk', '-e', disk)
    subprocess.run(['sgdisk', '-d', '4', disk], capture_output=True)
    grow(disk)
    sh('sgdisk', '-n', '4:0:0', '-t', '4:8309', '-c', '4:maya-home', disk)
    for _ in range(3):
        subprocess.run(['partx', '-u', disk], capture_output=True); subprocess.run(['partx', '-a', '--nr', '4', disk], capture_output=True)
        subprocess.run(['udevadm', 'settle', '-t', '10'])
        if os.path.exists(mine): break
        time.sleep(1)
    subprocess.run(['wipefs', '-a', mine], capture_output=True)
    sh('cryptsetup', 'luksFormat', '-q', *CIPHER, '--key-file', '-', mine, input=word.encode())
    sh('cryptsetup', 'open', '--allow-discards', '--key-file', '-', mine, NAME, input=word.encode())
    sh('mkfs.ext4', '-q', '-m', '1', '-L', 'maya-home', f'/dev/mapper/{NAME}')
    mount()
    sh('cp', '-rT', '/etc/skel', str(HOME))
    hers = HOME / 'Maya'; hers.mkdir(mode=0o700, exist_ok=True)
    first = {k: first[k] for k in ('key', 'sync') if first.get(k)}
    if first: (hers / '.first.json').write_text(json.dumps(first)); (hers / '.first.json').chmod(0o600)
    sh('chown', '-R', 'maya:maya', str(HOME)); os.chown(HOME / '.networks', 0, 0); HOME.chmod(0o700)
    os.sync(); READY.write_text('1'); os.sync()
    forget_setup()
