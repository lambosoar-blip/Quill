"""Updates of Maya OS itself. The system's own security updates come from Ubuntu and need nothing from here.
update.json: { version, words: [..], file, sha256, size, seal }. The file is made by update.sh and put in place by apply.py.
The seal is a signature over the rest that only the holder of the private key can make; update.pub, beside this file, is
its other half. So a file that somebody else puts in the update's place is refused, and so is an older version."""
import base64, hashlib, json, os, pathlib, re, tarfile, tempfile, urllib.request
HERE = pathlib.Path(__file__).resolve().parent
GOOD = pathlib.Path('/var/lib/maya/good')   # the version that last came up; maya-guard reads it
class Refused(Exception): pass
def address():
    try: return pathlib.Path('/etc/maya-update-address').read_text().strip()   # for tests; only root can write there
    except OSError: return 'https://raw.githubusercontent.com/lambosoar-blip/Quill/maya-os-image/'
def mine():
    try: return (HERE / 'version').read_text().strip()
    except OSError: return '1.0'
BORN = mine()      # the version this program began as; an update may have put another one in its place since then
def number(v): return [int(n) for n in re.findall(r'\d+', v)]
def sealed(n):
    """The words the seal is made over. Everything that the user is shown or that is put in place depends on it."""
    return json.dumps(['maya-os update', n['version'], n['words'], n['file'], int(n['size']), n['sha256']], ensure_ascii=True, separators=(',', ':')).encode()
def genuine(n):
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives.serialization import load_pem_public_key
    try: load_pem_public_key((HERE / 'update.pub').read_bytes()).verify(base64.b64decode(n.get('seal') or ''), sealed(n)); return True
    except (InvalidSignature, ValueError, TypeError): return False
def look():
    with urllib.request.urlopen(address() + 'update.json', timeout=30) as r: n = json.loads(r.read(100_000))
    if not re.fullmatch(r'\d+(\.\d+)*', n['version']) or not re.fullmatch(r'[\w.-]+', n['file']) or not re.fullmatch(r'[0-9a-f]{64}', n['sha256']) or not 0 < int(n['size']) < 300_000_000: raise ValueError('odd update')
    if not genuine(n): raise Refused('The update that is offered does not carry the seal of Maya OS, so it was refused. Nothing was changed.')
    return n
def news():
    out = {'mine': mine(), 'newer': False}
    try:
        n = look(); out.update(version=n['version'], words=n['words'], newer=number(n['version']) > number(mine()))
    except Refused as e: out['problem'] = str(e)
    except Exception: out['problem'] = 'I could not look for updates. Is the internet connected?'
    return out
def works():
    """Called once her page is up: this version is a good one."""
    try: GOOD.write_text(BORN)
    except OSError: pass
def fetch(folder):
    """Downloads the newest, checks it and unpacks it. Returns its folder."""
    n = look(); h = hashlib.sha256(); left = int(n['size'])
    if number(n['version']) <= number(mine()): raise Refused(f'Version {mine()} is here already, and the one that is offered is not newer. Nothing was changed.')
    with tempfile.TemporaryFile(dir=folder) as f:
        with urllib.request.urlopen(address() + n['file'], timeout=60) as r:
            while d := r.read(1 << 18):
                left -= len(d); h.update(d); f.write(d)
                if left < 0: break
        if left or h.hexdigest() != n['sha256']: raise ValueError('the download is not complete')
        f.seek(0)
        with tarfile.open(fileobj=f, mode='r:gz') as t: t.extractall(folder, filter='tar')
    p = pathlib.Path(folder, 'payload')
    if (p / 'maya/version').read_text().strip() != n['version']: raise Refused('The update is not the version that it says. Nothing was changed.')
    return p
