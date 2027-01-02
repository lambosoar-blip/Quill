"""What shell/step.js needs from this computer to keep notes and Quill's texts in step with the iPhone: its own records, the way to the
service, and the texts as files. texts.json says which files those are: every one that Quill has saved, and those that the user ticked,
each with a number of its own, so that renaming or moving a file (hands.shifted) is no removal. A file leaves only through the bin.
Before a version from the iPhone takes the place of one here, the old file goes into Maya/Earlier versions, for 30 days."""
import base64, hashlib, json, os, pathlib, re, secrets, shutil, threading, time, urllib.error, urllib.request, zipfile
import hands, papers
m = None   # maya.py itself
KINDS = ('.docx', '.odt', '.rtf', '.txt', '.md'); HOLD = 30 * 86400; MOST = 300e6
OURS = '735c1cea8288b61648ad6f026493ea542c99bc0fdf0becc5d8f3d8f946012af0'   # how Quill writes the looks into a Word file; so a text written in Quill is known by it
turn = threading.RLock()

# ------------------------------------------------------------ its own records: step-….json beside Maya's other files, out of the user's sight
def name(n): return m.HERS / ('step-' + re.sub(r'[^\w.~-]', '.', n) + '.json')
def get(name_):
    try: return json.loads(m.read_text_all(name(name_)))
    except (OSError, ValueError): return None
def put(name_, value):
    """'' when it is on the stick, or why not."""
    try:
        if value is None: name(name_).unlink(missing_ok=True)
        else: m.keep(name(name_), json.dumps(value, ensure_ascii=False, separators=(',', ':')))
        return ''
    except OSError as e: return 'the stick is full.' if e.errno in (28, 122) else f'{e.strerror}.'
def clear():
    for p in m.HERS.glob('step-*.json'):
        if p.name not in ('step-state.json', 'step-wants.json'): p.unlink(missing_ok=True)
    return ''
def send(url, body, auth):
    """A novel on a slow line takes its time, so there is more patience here than for the conversation."""
    q = urllib.request.Request(url, body.encode(), {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + auth, 'User-Agent': 'MayaOS/' + m.updates.mine()}, method='POST')
    try:
        with urllib.request.urlopen(q, timeout=180) as r: return [r.status, r.read(30_000_000).decode()]
    except urllib.error.HTTPError as e:
        try: return [e.code, e.read(100_000).decode('utf-8', 'replace')]
        except OSError: return [0, '']
    except Exception: return [0, '']

# ------------------------------------------------------------ which files are texts of Quill
def book():
    try: b = json.loads((m.HERS / 'texts.json').read_text()); return b if isinstance(b.get('paths'), dict) else {'paths': {}}
    except (OSError, ValueError, AttributeError): return {'paths': {}}
def note(b): m.keep(m.HERS / 'texts.json', json.dumps(b, ensure_ascii=False))
def fits(p): return p.suffix.lower() in KINDS and m.HERS not in p.parents and hands.bin_() not in p.parents and not any(x.startswith('.') for x in p.relative_to(m.HOME).parts)
def saved(path):
    """Quill has saved this file, so from now on it is one of its texts."""
    with turn:
        p = m.inside(path); b = book(); r = hands.rel(p)
        if p == m.HOME or not fits(p) or r in b['paths'].values(): return
        b['paths'] = {i: x for i, x in b['paths'].items() if not (x.startswith('Bin/') and not m.inside(x).exists())}
        b['paths'][secrets.token_hex(6)] = r; note(b)
def shifted(a, c):
    with turn:
        b = book(); new = {i: c + x[len(a):] if x == a or x.startswith(a + '/') else x for i, x in b['paths'].items()}
        if new != b['paths']: b['paths'] = new; note(b)
def mark(p): s = p.stat(); return f'{s.st_mtime_ns}:{s.st_size}'
def texts():
    """{'items': [[number, path, mark]], 'gone': what the user put in the bin, 'lost': what is missing and nobody removed}"""
    out = {'items': [], 'gone': [], 'lost': []}
    with turn:
        for i, x in book()['paths'].items():
            p = m.inside(x)
            try: out['gone'].append(i) if x.startswith('Bin/') else out['items'].append([i, x, mark(p)]) if p.is_file() else out['lost'].append(i)
            except OSError: out['lost'].append(i)
    return out
def where(l): return book()['paths'].get(l)
def read(l):
    x = where(l); p = m.inside(x) if x else None
    if not p or x.startswith('Bin/') or not p.is_file(): return None
    k = mark(p); d = p.read_bytes(); s = p.stat()
    return {'data': base64.b64encode(d).decode(), 'mark': k, 'path': x, 'name': p.stem, 'ext': p.suffix.lower()[1:], 'at': int(s.st_mtime * 1000), 'made': int(papers.born(p) * 1000)} if mark(p) == k else None
def aside(p):
    """Keeps the version that is about to be replaced."""
    d = m.HERS / 'Earlier versions'; d.mkdir(exist_ok=True); now = time.time()
    for o in sorted(d.iterdir(), key=lambda o: o.stat().st_mtime):
        if now - o.stat().st_mtime > HOLD: o.unlink(missing_ok=True)
    left = sorted(d.iterdir(), key=lambda o: o.stat().st_mtime); size = sum(o.stat().st_size for o in left)
    while len(left) > 1 and size > MOST: o = left.pop(0); size -= o.stat().st_size; o.unlink(missing_ok=True)
    t = time.localtime(p.stat().st_mtime); q = m.free_name(d / f'{p.stem} ({t.tm_mday} {time.strftime("%b %H.%M", t)}){p.suffix}'); shutil.copyfile(p, q)
def write(l, data, ext, title='', was='', keep_old=True, beside='', ident=''):
    """A version from the other side. l: the number of the text here, or none for a new one, which goes beside the text `beside` or into
    Documents/From the iPhone. was: the mark that the file had when it was last looked at; when it has another one now, nothing is written."""
    with turn:
        b = book(); x = b['paths'].get(ident) or ''
        if not l and x and not x.startswith('Bin/') and not m.inside(x).exists(): l = ident      # lost here: back to its place
        x = b['paths'].get(l) if l else None; p = m.inside(x) if x else None; d = base64.b64decode(data); old = None
        if p and not x.startswith('Bin/') and p.is_file():
            if mark(p) != was: return {'changed': True}
            if keep_old: aside(p)
            if p.suffix.lower() != '.' + ext: old = p; p = m.free_name(p.with_suffix('.' + ext))      # a plain text that has got looks: a Word file now
        elif p and not x.startswith('Bin/'): p.parent.mkdir(parents=True, exist_ok=True)      # it was lost, and comes back to its place
        else:
            by = m.inside(b['paths'].get(beside) or '') if beside else None; folder = by.parent if by and by.is_file() and fits(by) else m.HOME / 'Documents/From the iPhone'
            folder.mkdir(parents=True, exist_ok=True); p = m.free_name(folder / ((hands.tidy(title)[:80].strip(' .') or 'Untitled') + '.' + ext)); l = l or (ident if ident and ident not in b['paths'] else secrets.token_hex(6))
        m.keep(p, d, True); b['paths'][l] = hands.rel(p); note(b)
        if old: hands.change('put_in_bin', [hands.rel(old)], exact=True)
        hands.known[0] = 0; return {'l': l, 'mark': mark(p), 'path': hands.rel(p)}
def remove(l, was):
    """Removed on the iPhone: here it goes into the bin, where it can be put back."""
    with turn:
        x = where(l); p = m.inside(x) if x else None
        if not p or x.startswith('Bin/') or not p.is_file(): return True
        if mark(p) != was: return False
        r = hands.change('put_in_bin', [x], exact=True); return bool(r['made'])

# ------------------------------------------------------------ choosing, when it is switched on, and which to leave out
def quills(p):
    """Was this written by Quill? Word, OpenDocument and rich text tell; plain text doesn't."""
    try:
        e = p.suffix.lower()
        if e == '.docx':
            with zipfile.ZipFile(p) as z: return hashlib.sha256(z.read('word/styles.xml')).hexdigest() == OURS
        if e == '.odt':
            with zipfile.ZipFile(p) as z: return b'<meta:generator>Quill<' in z.read('meta.xml')
        if e == '.rtf': return b'\\generator Quill;' in p.open('rb').read(4000)
    except (OSError, KeyError, zipfile.BadZipFile, ValueError, RuntimeError): pass
    return False
def choices():
    """Every text that could be kept in step, the newest first. quill: it was written there, so it is ticked from the start."""
    with turn: mine = {x: i for i, x in book()['paths'].items()}
    try: recent = set(json.loads((m.HERS / 'quill-recent.json').read_text()))
    except (OSError, ValueError, TypeError): recent = set()
    out = []
    for p in hands.walk(m.HOME):
        if p.is_dir() or not fits(p): continue
        r = hands.rel(p); s = p.stat(); out.append({'path': r, 'name': p.name, 'folder': hands.rel(p.parent), 'id': mine.get(r, ''), 'at': s.st_mtime, 'size': s.st_size, 'quill': r in mine or r in recent or quills(p)})
    return sorted(out, key=lambda o: -o['at'])[:2000]
def member(paths):
    """The user ticked these. Gives their numbers."""
    for x in paths: saved(x)
    with turn: have = {x: i for i, x in book()['paths'].items()}
    return [have.get(x, '') for x in paths]
