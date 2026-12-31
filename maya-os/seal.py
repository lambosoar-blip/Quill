#!/usr/bin/python3
"""Puts the seal on an update that is ready: seal.py <folder with update.json and the file> <private key>.
Only the holder of the key runs this. It looks first whether the file is the one that update.json names, and afterwards whether
the key fits shell/update.pub. seal.py --test <private key> tries the key on a pretend update with the number 0, which no Maya OS
would take, and changes nothing. Neither the key nor anything of it is ever printed."""
import base64, hashlib, json, os, pathlib, sys
sys.dont_write_bytecode = True; sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent / 'shell')); import updates
from cryptography.hazmat.primitives.serialization import load_pem_private_key
def seal(u, key):
    u['seal'] = base64.b64encode(load_pem_private_key(pathlib.Path(key).read_bytes(), None).sign(updates.sealed(u))).decode()
    if not updates.genuine(u): sys.exit('This key does not fit shell/update.pub, so nothing was sealed.')
    return u
if __name__ == '__main__':
    if len(sys.argv) != 3: sys.exit(__doc__)
    if sys.argv[1] == '--test': seal({'version': '0', 'words': ['a test'], 'file': 'none', 'size': 1, 'sha256': '0' * 64}, sys.argv[2]); print('The key works and fits. Nothing was changed.'); sys.exit()
    d = pathlib.Path(sys.argv[1]); f = d / 'update.json'; u = json.loads(f.read_text()); t = (d / u['file']).read_bytes()
    if len(t) != u['size'] or hashlib.sha256(t).hexdigest() != u['sha256']: sys.exit(f'{u["file"]} is not the file that update.json names, so nothing was sealed.')
    n = f.with_suffix('.new'); n.write_text(json.dumps(seal(u, sys.argv[2]), indent=1) + '\n'); os.replace(n, f); print(f'Sealed: Maya OS {u["version"]}, {u["file"]}.')
