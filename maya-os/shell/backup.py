"""The backup: what can't be made again, and nothing else, goes to the user's own Google Drive. That is the texts in Documents, every
text that Quill has saved, what Maya keeps for them (conversation, notes, contacts, tasks, settings), and single files the user chose.
Each goes into a piece that is locked here before it leaves; the key to them is itself locked with the backup password, so neither
Google nor anybody else can read them. A piece has its name from what is in it: what has not changed is there already and is not sent
again. A list for each day says which pieces belong to which files; the newest seven lists stay.
In the Drive only files that carry Maya's own mark are ever replaced or removed (gone), and Google itself refuses the rest (drive.py)."""
import base64, datetime, hashlib, hmac, json, os, pathlib, re, secrets, shutil, threading, time, urllib.parse, zlib
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
import drive, hands, papers
m = None; tell = None          # maya.py itself, and its way to the page
No = drive.No
TEXTS = {'.docx', '.doc', '.odt', '.rtf', '.txt', '.md', '.markdown', '.tex'}
LARGE, MOST = 40_000_000, 200_000_000        # a text, and a single file that the user chose
DAYS, DAY = 7, 86400
# Left out: what is only of this stick or this moment. The link with the iPhone too: two sticks that say they are the same device would mix up both.
NOT = re.compile(r'(sync|attached|update-told|full-told|bin|slides)\.json|step-.*|problems\.txt|\.first\.json|\.new-.*|.*\.damaged|backup\.json')
HEAD = b'MAYA\1'
READ = ('This folder is the backup of Maya OS. What is in it is locked, and only the backup password opens it.\n\nMaya adds to it and tidies it by herself, and touches nothing else in this Drive. '
        'If you delete this folder, the backup is gone, and Maya makes a new one the next time.\nTo bring things back: on a new stick at the first start, or in Maya under Settings, Backup.\n')

# ------------------------------------------------------------ what is kept about it here (the part with the files is itself locked)
def book(): return drive.book().with_name('backup.json')
def kept():
    try: k = json.loads(book().read_text()); return k if isinstance(k, dict) else {}
    except (OSError, ValueError): return {}
def keep(**more): write(book(), {**kept(), **more})
def write(p, d):
    p.parent.mkdir(parents=True, exist_ok=True, mode=0o700); t = p.with_suffix('.new')
    with open(os.open(t, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f: json.dump(d, f); f.flush(); os.fsync(f.fileno())
    os.replace(t, p)
def known():
    """path: [mark, piece, size], so that only what changed is read again."""
    try: return json.loads(book().with_name('backup-known.json').read_text())
    except (OSError, ValueError): return {}
def chosen():
    """Other files that the user wants in it."""
    try: l = json.loads((m.HERS / 'backup-kept.json').read_text()); return [str(x) for x in l] if isinstance(l, list) else []
    except (OSError, ValueError): return []
def shifted(a, b):
    """A file has another place or name now (hands.py)."""
    l = chosen(); new = [b + x[len(a):] if x == a or x.startswith(a + '/') else x for x in l]
    if new != l: m.keep(m.HERS / 'backup-kept.json', json.dumps(new))

# ------------------------------------------------------------ locks
def strong(w): return '' if len(w) >= 10 and not re.fullmatch(r'[\d\s]*', w) else 'Use at least 10 characters, and not only numbers. Three or four words that have nothing to do with each other are good.'
def stretch(word, salt, n=65536): return hashlib.scrypt(word.encode(), salt=salt, n=n, r=8, p=1, maxmem=192 * 1024 * 1024, dklen=32)
def b64(b): return base64.b64encode(b).decode()
def part(master, what): return hmac.new(master, what, hashlib.sha256).digest()
def lock_for(master, word):
    salt = os.urandom(16); nonce = os.urandom(12); return {'v': 1, 'n': 65536, 'salt': b64(salt), 'key': b64(nonce + ChaCha20Poly1305(stretch(word, salt)).encrypt(nonce, master, b'maya backup'))}
def open_lock(l, word):
    """The key, or None when the password is another one."""
    try:
        n = int(l['n'])
        if l.get('v') != 1 or n not in (16384, 32768, 65536, 131072): raise No('This backup was made by a newer Maya OS. Update this one first.')
        k = base64.b64decode(l['key']); return ChaCha20Poly1305(stretch(word, base64.b64decode(l['salt']), n)).decrypt(k[:12], k[12:], b'maya backup')
    except (KeyError, ValueError, TypeError): raise No('The lock of this backup is damaged.')
    except InvalidTag: return None
def name_of(master, data): return part(part(master, b'names'), hashlib.sha256(data).digest()).hex()[:48]
def shutting(master, name, data):
    z = zlib.compress(data, 6); small = len(z) < len(data) * .97; nonce = os.urandom(12)
    return HEAD + (b'z' if small else b'-') + nonce + ChaCha20Poly1305(part(master, b'pieces')).encrypt(nonce, z if small else data, name.encode())
def opening(master, name, blob):
    try:
        if blob[:5] != HEAD: raise ValueError
        d = ChaCha20Poly1305(part(master, b'pieces')).decrypt(blob[6:18], blob[18:], name.encode()); return zlib.decompress(d) if blob[5:6] == b'z' else d
    except (InvalidTag, ValueError, zlib.error): raise No('A piece of the backup is damaged.')

# ------------------------------------------------------------ what belongs in it
def texts():
    """[(path, file)] of the user's texts, and what was too large."""
    out, big = {}, []
    def add(p, most):
        try: s = p.stat()
        except OSError: return
        if s.st_size > most: big.append(hands.rel(p))
        else: out[hands.rel(p)] = p
    for p in hands.walk(m.HOME / 'Documents') if (m.HOME / 'Documents').is_dir() else []:
        if p.suffix.lower() in TEXTS and p.is_file() and not p.is_symlink(): add(p, LARGE)
    for x in m.step.book()['paths'].values():       # written in Quill, wherever it lies
        p = m.inside(x)
        if not x.startswith('Bin/') and p.is_file(): add(p, LARGE)
    for x in chosen():
        p = m.inside(x)
        if p.is_file(): add(p, MOST)
    return out, big
def hers():
    out = {}
    for p in sorted(m.HERS.iterdir()):
        try:
            if p.is_file() and not p.is_symlink() and not NOT.fullmatch(p.name) and p.stat().st_size < LARGE: out['Maya/' + p.name] = p
        except OSError: pass
    return out

# ------------------------------------------------------------ in the Drive
def q(t): return urllib.parse.quote(str(t), safe='')
def marks(kind, set_): d = {'maya': 'backup', 'kind': kind, 'set': set_}; return {'properties': d, 'appProperties': d}      # the first can be read with any key of the user, the second only with the one that wrote it
def listed(query):
    out, page = [], ''
    while True:
        r = drive.api('/files?' + urllib.parse.urlencode({'q': query, 'pageSize': 1000, 'fields': 'nextPageToken,files(id,name,size,createdTime,properties,appProperties)', **({'pageToken': page} if page else {})}))
        out += r.get('files', []); page = r.get('nextPageToken')
        if not page: return out
def inside(folder): return listed(f'{drive.quote(folder)} in parents and trashed = false')
def up(name, data, folder, kind, set_):
    """In goes in one request when it is small, so that a hundred little texts don't take a hundred rounds more; the larger ones in parts that can be gone on with."""
    meta = {'name': name, 'parents': [folder], **marks(kind, set_)}
    if len(data) < 1_500_000:
        b = 'maya' + secrets.token_hex(12); body = (f'--{b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{json.dumps(meta)}\r\n--{b}\r\nContent-Type: application/octet-stream\r\n\r\n').encode() + data + f'\r\n--{b}--'.encode()
        with drive.ask(f'{drive.UPLOAD}/files?uploadType=multipart&fields=id', body, {'Content-Type': f'multipart/related; boundary={b}'}, 'POST', 300) as a: return drive.number(a)
    with drive.ask(f'{drive.UPLOAD}/files?uploadType=resumable&fields=id', json.dumps(meta).encode(), {'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/octet-stream', 'X-Upload-Content-Length': str(len(data))}) as a: to = a.headers['Location']
    at, bad = 0, 0
    while True:
        if halt.is_set(): raise Stopped
        part_ = data[at:at + 1048576]
        try:
            with drive.ask(to, part_, {'Content-Range': f'bytes {at}-{at + len(part_) - 1}/{len(data)}'}, 'PUT', 300) as a:
                if a.status in (200, 201): return drive.number(a)
                r = re.search(r'-(\d+)$', a.headers.get('Range') or ''); at = int(r[1]) + 1 if r else 0
        except No:
            bad += 1
            if bad > 3: raise
            time.sleep(3 * bad)
            with drive.ask(to, b'', {'Content-Range': f'bytes */{len(data)}'}, 'PUT') as a:
                if a.status in (200, 201): return drive.number(a)
                r = re.search(r'-(\d+)$', a.headers.get('Range') or ''); at = int(r[1]) + 1 if r else 0
def gone(f, set_):
    """Removes one file from the Drive, and only one that carries the mark of this very backup."""
    a = f.get('appProperties') or {}
    if a.get('maya') != 'backup' or a.get('set') != set_ or not re.fullmatch(r'[\w-]+', f.get('id', '')): return False
    try: drive.ask(f'{drive.API}/files/{q(f["id"])}', method='DELETE').close(); return True
    except No: return False
def down(id):
    with drive.ask(f'{drive.API}/files/{q(id)}?alt=media', wait=120) as a: return a.read(400_000_000)
def home_folder(k):
    """The folder of this backup in the Drive, made when it is not there (any more), with the lock and a word about what it is."""
    f = listed("properties has { key='set' and value='%s' } and properties has { key='kind' and value='folder' } and trashed = false" % k['set'])
    f = [x for x in f if x.get('appProperties')]       # one that was made with another key of the user can be read, but not added to
    if f: return f[0]['id']
    d = drive.api('/files?fields=id', {'name': 'Maya backup', 'mimeType': drive.FOLDER, **marks('folder', k['set'])})['id']
    up('Read me.txt', READ.encode(), d, 'read', k['set']); up('lock', json.dumps({**k['lock'], 'made': k['made']}).encode(), d, 'lock', k['set']); return d

# ------------------------------------------------------------ one round
class Stopped(Exception): pass
halt, turn = threading.Event(), threading.Lock()
now = {'state': '', 'at': 0, 'of': 0, 'bytes': 0, 'words': ''}; rest = [0.0, 0]       # the earliest moment of the next try, and how many went wrong in a row
born = time.monotonic()
def say(**more): now.update(more); tell('OS.got', 'backup', state())
def today(): return datetime.date.today().isoformat()
def round_():
    k = kept(); master = base64.b64decode(k['key']); folder = home_folder(k); there = inside(folder); have = {f['name'] for f in there if (f.get('properties') or {}).get('kind') == 'piece'}
    if not any(f['name'] == 'lock' for f in there): up('lock', json.dumps({**k['lock'], 'made': k['made']}).encode(), folder, 'lock', k['set'])
    mine, big = texts(); mine.update(hers()); old = known(); new = {}; files = []; say(state='going', at=0, of=len(mine), words=''); sent = 0; told = time.monotonic(); saved = told
    for n, (path, p) in enumerate(mine.items()):
        if halt.is_set(): raise Stopped
        for _ in range(4):        # what is being saved this very moment is read again
            try: s = p.stat(); mark = [s.st_mtime_ns, s.st_size]
            except OSError: s = None; break
            o = old.get(path)
            if o and o[0] == mark and o[1] in have: name = o[1]; break
            try: data = p.read_bytes()
            except OSError: s = None; break
            try: s2 = p.stat()
            except OSError: s = None; break
            if [s2.st_mtime_ns, s2.st_size] != mark: time.sleep(.3); continue
            name = name_of(master, data)
            if name not in have: up(name, shutting(master, name, data), folder, 'piece', k['set']); have.add(name); sent += len(data)
            break
        else: s = None
        if s is None: continue
        new[path] = [mark, name, s.st_size]; files.append([path, name, s.st_size, s.st_mtime_ns, papers.born(p)])
        if time.monotonic() - told > .6: told = time.monotonic(); say(at=n + 1, bytes=sent)
        if time.monotonic() - saved > 20: saved = time.monotonic(); write(book().with_name('backup-known.json'), {**old, **new})
    write(book().with_name('backup-known.json'), new); day = today()
    words = json.dumps({'at': time.time(), 'day': day, 'who': k['who'], 'version': m.updates.mine(), 'files': files, 'big': big}).encode(); name = f'list {day} {k["who"]} {secrets.token_hex(3)}'
    up(name, shutting(master, name, words), folder, 'list', k['set'])
    # Tidying: the older lists of today, those before the newest seven days, and then pieces that no list names any more. A piece is never
    # removed within two days, because another stick with the same backup may just be making its list.
    there = inside(folder); lists = sorted((f for f in there if (f.get('properties') or {}).get('kind') == 'list' and re.match(r'list \d{4}-\d\d-\d\d \w+ \w+$', f['name'])), key=lambda f: (f['name'][:15], f['createdTime'], f['name'] == name), reverse=True)
    stay, seen = [], {}
    for f in lists:
        _, d, who, _ = f['name'].split(); days = seen.setdefault(who, set())
        if d in days or len(days) >= DAYS:
            if gone(f, k['set']): continue
        days.add(d); stay.append(f)
    used = {x[1] for x in files}; sure = True
    for f in stay:
        if f['name'] == name: continue
        try: used |= {x[1] for x in json.loads(opening(master, f['name'], down(f['id'])))['files']}
        except (No, ValueError, KeyError): sure = False
    for f in there if sure else []:
        try: age = time.time() - datetime.datetime.fromisoformat(f['createdTime'].replace('Z', '+00:00')).timestamp()
        except (ValueError, KeyError): continue
        if (f.get('properties') or {}).get('kind') == 'piece' and f['name'] not in used and age > float(os.environ.get('MAYA_BACKUP_AGE') or 2 * DAY): gone(f, k['set'])
    size = sum(x[2] for x in files); keep(day=day, done=time.time(), files=len(files), size=size, big=big[:20], want=False, problem='', days=len({f['name'].split()[1] for f in stay}), told=''); return len(files), sent
def start(by_hand=False):
    """Begins a round unless one is going on. What goes wrong is tried again by itself, from where it stopped: what is there already stays."""
    if not kept().get('on'): return 'The backup is not switched on.'
    if not turn.acquire(blocking=False): return 'It is going on already.'
    halt.clear()
    if by_hand: keep(want=True); rest[:] = [0, 0]
    def go():
        try: round_(); rest[:] = [0, 0]; now.update(state='', words='')
        except Stopped: now.update(state='', words='')
        except No as e:
            w = str(e); net = 'could not be reached' in w; rest[1] += 1; rest[0] = time.monotonic() + (min(1800, 30 * 2 ** rest[1]) if net else 3600 if rest[1] < 3 else 4 * 3600)
            now.update(state='waiting' if net else 'trouble', words='The line broke off. It goes on by itself from where it stopped.' if net else w)
            if not net: keep(problem=w)
        except OSError as e: rest[1] += 1; rest[0] = time.monotonic() + 3600; now.update(state='trouble', words=f'It could not go on: {e.strerror or e}.')
        except Exception as e: rest[1] += 1; rest[0] = time.monotonic() + 3600; now.update(state='trouble', words='Something went wrong here. It will be tried again.'); m.GLib.idle_add(lambda e=e: m.Maya.me.do_log(f'backup: {e!r}') and False)
        finally: turn.release(); tell('OS.got', 'backup', state())
    threading.Thread(target=go, daemon=True).start(); return ''
def daily(online=True):
    """Asked every half minute. Once a day, some minutes after the start, and at once when a round was broken off."""
    k = kept()
    if not k.get('on') or not online or time.monotonic() < rest[0] or turn.locked(): return
    if k.get('relock') and time.monotonic() - born > 60: rest[0] = time.monotonic() + 1800; threading.Thread(target=relock, daemon=True).start(); return
    late = time.time() - k.get('done', k.get('since', time.time())) > 4 * DAY
    if late and k.get('told') != today(): keep(told=today()); m.GLib.idle_add(lambda: m.Maya.me.do_notify('Maya', 'The last backup is more than four days old. ' + (k.get('problem') or 'It needs the internet for a while.') + ' It is in Settings, under Backup.', True, {'backup': True}) and False)
    if k.get('want') or k.get('day') != today() and time.monotonic() - born > float(os.environ.get('MAYA_BACKUP_WAIT') or 420): start()

# ------------------------------------------------------------ switching it on and off, and its password
def state():
    k = kept(); return {'on': bool(k.get('on')), 'had': bool(k.get('key')), 'done': k.get('done', 0), 'since': k.get('since', 0), 'files': k.get('files', 0), 'size': k.get('size', 0), 'days': k.get('days', 0), 'big': k.get('big', []), 'problem': k.get('problem', ''), 'chosen': chosen(), 'now': dict(now), 'drive': drive.state()['on']}
def switch_on(word):
    if strong(str(word)): return strong(str(word))
    if not drive.state()['on']: return 'Google Drive is not connected yet.'
    k = kept(); master = base64.b64decode(k['key']) if k.get('key') else os.urandom(32); new = not k.get('set')
    keep(on=True, key=b64(master), lock=lock_for(master, str(word)), set=k.get('set') or secrets.token_hex(8), who=k.get('who') or secrets.token_hex(3), made=k.get('made') or today(), since=time.time(), want=True, problem='')
    if not new: threading.Thread(target=relock, daemon=True).start()
    else: start(True)
    return ''
def relock():
    """Another password for the same backup: the new lock first, then the old one goes. The pieces stay as they are."""
    try:
        with turn:
            k = kept(); folder = home_folder(k); old = [f for f in inside(folder) if f['name'] == 'lock']; up('lock', json.dumps({**k['lock'], 'made': k['made']}).encode(), folder, 'lock', k['set'])
            for f in old: gone(f, k['set'])
    except No as e: keep(problem='The new password is not in the Drive yet, so the old one still opens the backup. ' + str(e), relock=True)
    else: keep(relock=False)
    start(True)
def password(word):
    if not kept().get('key'): return 'The backup is not switched on.'
    return switch_on(word)
def switch_off(): halt.set(); keep(on=False, want=False, problem=''); return ''
def away():
    """The user wants this backup out of the Drive: its folder goes, with all that is in it. It is asked for with a button, and switched off with it."""
    switch_off(); k = kept()
    try:
        with turn: l = [f for f in listed("properties has { key='set' and value='%s' } and properties has { key='kind' and value='folder' } and trashed = false" % k.get('set', '-')) if gone(f, k['set'])]
        for n in ('backup.json', 'backup-known.json'): book().with_name(n).unlink(missing_ok=True)
        return '' if l else 'It was not in the Drive any more.'
    except No as e: return str(e)
def choose(paths, yes=True):
    """A file that is no text of Documents, but belongs in the backup all the same."""
    l, bad, done = chosen(), [], []
    for x in paths:
        p = hands.there(x, True)
        if isinstance(p, str): bad.append(p); continue
        r = hands.rel(p)
        if not yes: l = [y for y in l if y != r]; done.append(r)
        elif p.is_dir(): bad.append(f'{p.name} is a folder. Choose the files in it.')
        elif p.stat().st_size > MOST: bad.append(f'{p.name} is too large for the backup ({hands.size(p.stat().st_size)}; the most is {hands.size(MOST)}).')
        else: l = [y for y in l if y != r] + [r]; done.append(r)
    m.keep(m.HERS / 'backup-kept.json', json.dumps(l))
    if done and kept().get('on'): keep(want=True)
    return {'done': done, 'bad': ' '.join(bad), 'on': bool(kept().get('on'))}
def about(path):
    """For the menu of a file: 'always' (a text, it goes along by itself), 'kept' (the user chose it), or ''."""
    p = m.inside(path); r = hands.rel(p)
    return 'kept' if r in chosen() else 'always' if p.is_file() and r in texts()[0] else ''

# ------------------------------------------------------------ bringing things back
opened = {}        # the keys of other backups, once their password was given; only in memory
def sets():
    """The backups that are in the Drive: {'list': [{folder, made, mine, open, days: [[day, id, when]]}]} or {'problem'}."""
    try:
        out = []; k = kept()
        for d in listed("properties has { key='maya' and value='backup' } and properties has { key='kind' and value='folder' } and trashed = false"):
            l = sorted((f for f in inside(d['id']) if re.match(r'list \d{4}-\d\d-\d\d \w+ \w+$', f['name'])), key=lambda f: f['createdTime'], reverse=True)
            if l: mine = d['properties'].get('set') == k.get('set'); out.append({'folder': d['id'], 'made': d['createdTime'][:10], 'mine': mine, 'open': mine or d['id'] in opened, 'days': [[f['name'].split()[1], f['id'], f['createdTime'][:16], f['name']] for f in l]})
        return {'list': sorted(out, key=lambda o: o['days'][0][2], reverse=True)}
    except No as e: return {'problem': str(e)}
def key_to(folder):
    k = kept()
    if folder in opened: return opened[folder]
    if k.get('key') and any((f.get('properties') or {}).get('set') == k['set'] for f in listed(f"properties has {{ key='kind' and value='folder' }} and properties has {{ key='set' and value='{k['set']}' }} and trashed = false") if f['id'] == folder): return base64.b64decode(k['key'])
    raise No('The password of this backup comes first.')
def unlock(folder, word):
    try:
        l = sorted((f for f in inside(folder) if f['name'] == 'lock'), key=lambda f: f['createdTime'], reverse=True)
        if not l: return 'The lock of this backup is missing in the Drive.'
        for f in l:
            key = open_lock(json.loads(down(f['id'])), str(word))
            if key: opened[folder] = key; return ''
        return 'That password does not open it.'
    except No as e: return str(e)
    except ValueError: return 'The lock of this backup is damaged.'
def contents(folder, id, name):
    master = key_to(folder); return master, json.loads(opening(master, name, down(id)))
def look(folder, id, name):
    """What is in the backup of one day."""
    try:
        _, l = contents(folder, id, name); f = l['files']
        return {'at': l['at'], 'texts': [{'path': p, 'size': s, 'at': t / 1e9} for p, _, s, t, _ in f if not p.startswith('Maya/')], 'hers': sum(p.startswith('Maya/') for p, *_ in f), 'notes': any(p == 'Maya/stickies.json' for p, *_ in f), 'contacts': any(p == 'Maya/contacts.json' for p, *_ in f)}
    except No as e: return {'problem': str(e)}
def fetch(ids, master, name):
    """A piece. On a slow line it is asked for again and again, with longer and longer pauses."""
    if name not in ids: raise Missing(name)
    for n in range(40):
        if halt.is_set(): raise Stopped
        try: return opening(master, name, down(ids[name]))
        except (No, OSError) as e:
            if isinstance(e, No) and 'could not be reached' not in str(e): raise
            say(state='waiting', words='The line broke off. It goes on by itself.'); halt.wait(min(60, 3 * 2 ** min(n, 5))); now.update(state='back', words='')
    raise No('Google could not be reached. Is this computer connected to the internet?')
class Missing(No): pass
def put(p, data, mtime, made):
    """Whole or not at all, and with its own dates."""
    p.parent.mkdir(parents=True, exist_ok=True); m.keep(p, data); os.chmod(p, 0o600 if m.HERS in p.parents else 0o644); papers.set_born(p, made); os.utime(p, ns=(mtime, mtime))
def bring(folder, id, name, paths=None, everything=False):
    """Brings files back to where they were. What lies there now and is another one stays, and the one from the backup gets a name of its own.
    everything: on a new stick, with all that Maya kept, which takes the place of what is there."""
    if not turn.acquire(timeout=90): return {'problem': 'A backup is being made right now. Try again in a moment.'}
    halt.clear(); done, same, bad = [], [], []
    try:
        master, l = contents(folder, id, name); ids = {f['name']: f['id'] for f in inside(folder)}; want = None if everything else set(paths or [])
        files = [f for f in l['files'] if everything or f[0] in want and not f[0].startswith('Maya/')]; files.sort(key=lambda f: f[0].startswith('Maya/')); hers_ = []
        if sum(f[2] for f in files) + 150e6 > shutil.disk_usage(m.HOME).free: return {'problem': f'There is not enough room here for it ({hands.size(sum(f[2] for f in files))}).'}
        say(state='back', at=0, of=len(files), words=''); told = time.monotonic()
        for n, (path, piece, size, mtime, made) in enumerate(files):
            p = m.inside(path)
            if p == m.HOME or any(x.startswith('.') for x in p.relative_to(m.HOME).parts) and not path.startswith('Maya/.quill-kept'): bad.append(path); continue
            try:
                data = fetch(ids, master, piece)
                if path.startswith('Maya/'):
                    if p.parent == m.HERS and not NOT.fullmatch(p.name): hers_.append((p, data, mtime, made))
                elif p.exists():
                    if p.is_file() and p.stat().st_size == len(data) and p.read_bytes() == data: same.append(path)
                    else: t = time.localtime(mtime / 1e9); r = m.free_name(p.with_name(f'{p.stem} (from the backup, {t.tm_mday} {time.strftime("%b %H.%M", t)}){p.suffix}')); put(r, data, mtime, made); done.append(hands.rel(r))
                else: put(p, data, mtime, made); done.append(path)
            except Missing: bad.append(path)
            except No as e:
                if 'could not be reached' in str(e): raise
                bad.append(path)
            if time.monotonic() - told > .5: told = time.monotonic(); say(at=n + 1)
        if everything:     # all of hers at once, at the very end: until then the stick is as it was
            m.Maya.me.closed = True
            for p, data, mtime, made in hers_: put(p, data, mtime, made)
        hands.known[0] = 0; return {'done': done, 'same': same, 'bad': bad, 'hers': len(hers_) if everything else 0}
    except No as e: return {'problem': str(e), 'done': done}
    except Stopped: return {'problem': 'Stopped.', 'done': done}
    except OSError as e: return {'problem': f'It could not be kept: {e.strerror}.', 'done': done}
    finally: now.update(state='', words=''); turn.release(); tell('OS.got', 'backup', state())
def old(folder, id, name, what):
    """The notes or contacts of that day, for the page, which adds those that are missing now (backup.js)."""
    f = {'notes': 'stickies.json', 'contacts': 'contacts.json'}.get(what)
    try: master, l = contents(folder, id, name); x = next((x for x in l['files'] if x[0] == 'Maya/' + str(f)), None); ids = {i['name']: i['id'] for i in inside(folder)} if x else {}; return {'text': fetch(ids, master, x[1]).decode() if x else ''}
    except No as e: return {'problem': str(e)}
    except Stopped: return {'problem': 'Stopped.'}
def words():
    """For Maya."""
    s = state(); n = s['now']
    if not s['on']: return 'The backup is not switched on. It is in Settings, under Backup' + ('' if s['drive'] else ', and needs Google Drive to be connected first') + '.'
    def when(t): return time.strftime('%-d %B, %H:%M', time.localtime(t))
    t = f'The last backup is from {when(s["done"])}: {s["files"]} files, {hands.size(s["size"])}. {s["days"]} day{"s" if s["days"] != 1 else ""} can be gone back to.' if s['done'] else 'The first backup is not finished yet.'
    if n['state'] == 'going': t += f' One is being made now: {n["at"]} of {n["of"]}.'
    elif n['words']: t += ' ' + n['words']
    return t + (f' Too large for it: {"; ".join(s["big"][:5])}.' if s['big'] else '')
