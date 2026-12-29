"""Updates of Maya OS itself. The system's own security updates come from Ubuntu and need nothing from here.
update.json: { version, words: [..], file, sha256, size }. The file is made by update.sh and put in place by apply.py."""
import hashlib, json, os, pathlib, re, tarfile, tempfile, urllib.request
HERE = pathlib.Path(__file__).resolve().parent
GOOD = pathlib.Path('/var/lib/maya/good')   # the version that last came up; maya-guard reads it
def address():
    try: return pathlib.Path('/etc/maya-update-address').read_text().strip()   # for tests; only root can write there
    except OSError: return 'https://raw.githubusercontent.com/lambosoar-blip/Quill/maya-os-image/'
def mine():
    try: return (HERE / 'version').read_text().strip()
    except OSError: return '1.0'
def number(v): return [int(n) for n in re.findall(r'\d+', v)]
def look():
    with urllib.request.urlopen(address() + 'update.json', timeout=30) as r: n = json.loads(r.read(100_000))
    if not re.fullmatch(r'[\w.-]+', n['file']) or not re.fullmatch(r'[0-9a-f]{64}', n['sha256']) or not 0 < int(n['size']) < 300_000_000: raise ValueError('odd update')
    return n
def news():
    out = {'mine': mine(), 'newer': False}
    try:
        n = look(); out.update(version=n['version'], words=n['words'], newer=number(n['version']) > number(mine()))
    except Exception: out['problem'] = 'I could not look for updates. Is the internet connected?'
    return out
def works():
    """Called once her page is up: this version is a good one."""
    try: GOOD.write_text(mine())
    except OSError: pass
def fetch(folder):
    """Downloads the newest, checks it and unpacks it. Returns its folder."""
    n = look(); h = hashlib.sha256(); left = int(n['size'])
    with tempfile.TemporaryFile(dir=folder) as f:
        with urllib.request.urlopen(address() + n['file'], timeout=60) as r:
            while d := r.read(1 << 18):
                left -= len(d); h.update(d); f.write(d)
                if left < 0: break
        if left or h.hexdigest() != n['sha256']: raise ValueError('the download is not complete')
        f.seek(0)
        with tarfile.open(fileobj=f, mode='r:gz') as t: t.extractall(folder, filter='tar')
    return pathlib.Path(folder, 'payload')
