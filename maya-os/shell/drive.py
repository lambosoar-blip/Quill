"""Google Drive, beside the user's own files. The key is the user's own, made at Google: an app of the kind "Personal"
(only for the account that made it, so without a check by Google, a warning or an end), client type "Desktop app". The leave is
narrow on purpose: drive.readonly sees and fetches everything, drive.file touches only what Maya put there herself. So nothing
that is in the Drive already can be changed or deleted from here, whoever asks. What is opened is fetched to Downloads."""
import base64, hashlib, http.server, json, mimetypes, os, pathlib, re, secrets, shutil, threading, time, urllib.error, urllib.parse, urllib.request
import hands, media
m = None        # maya.py itself
tell = None     # tells the page how far something is
TEST = os.environ.get('MAYA_GOOGLE', '')   # a pretend Google, for the tests
SIGN = TEST + '/auth' if TEST else 'https://accounts.google.com/o/oauth2/v2/auth'
TOKEN = TEST + '/token' if TEST else 'https://oauth2.googleapis.com/token'
REVOKE = TEST + '/revoke' if TEST else 'https://oauth2.googleapis.com/revoke'
API = TEST + '/drive/v3' if TEST else 'https://www.googleapis.com/drive/v3'
UPLOAD = TEST + '/upload/drive/v3' if TEST else 'https://www.googleapis.com/upload/drive/v3'
SCOPES = ('https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/drive.file')
FOLDER, GOOGLE = 'application/vnd.google-apps.folder', 'application/vnd.google-apps.'
# what Google's own kinds of files become when they are fetched
AS = {'document': ('.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), 'spreadsheet': ('.pdf', 'application/pdf'), 'presentation': ('.pdf', 'application/pdf'), 'drawing': ('.pdf', 'application/pdf')}
FIELDS = 'id,name,mimeType,size,modifiedTime,webViewLink,shortcutDetails(targetId,targetMimeType)'
HERE = 'From Maya'     # her folder in the Drive
class No(Exception): pass
class Ended(No): pass     # Google has taken the leave back

# ------------------------------------------------------------ the key and the leave
def book(): return pathlib.Path(os.environ.get('XDG_CONFIG_HOME') or m.HOME / '.config') / 'maya' / 'drive.json'
def kept():
    try: return json.loads(book().read_text())
    except (OSError, ValueError): return {}
def keep(**more):
    p = book(); p.parent.mkdir(parents=True, exist_ok=True, mode=0o700); d = {**kept(), **more}; t = p.with_suffix('.new')
    with open(os.open(t, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f: json.dump({k: v for k, v in d.items() if v}, f)
    os.replace(t, p)
def keyfile(text):
    """(id, secret) from the file that Google gives, or from both pasted one after the other."""
    if '"web"' in text and '"installed"' not in text: raise No('This key is for a website. Google has to make one of the type “Desktop app”.')
    i = re.search(r'\d+-[\w-]+\.apps\.googleusercontent\.com', text); s = re.search(r'"client_secret"\s*:\s*"([^"]+)"', text) or re.search(r'\b(GOCSPX-[\w-]+)', text)
    if not i: raise No('There is no key in this. It is in the file that Google gave you, whose name begins with client_secret.')
    if not s: raise No('The first half is there, but not the secret, which begins with GOCSPX-.')
    return i[0], s[1]
def files():
    """Files that look like the key, in the places where one would be."""
    out = []
    for d in (m.HOME / 'Downloads', m.HOME / 'Documents', m.HOME):
        try: here = sorted(d.glob('*.json'), key=lambda p: -p.stat().st_mtime)
        except OSError: continue
        for p in here[:40]:
            try:
                if p.stat().st_size < 5000 and '.apps.googleusercontent.com' in p.read_text(errors='replace'): out.append(hands.rel(p))
            except OSError: pass
    return out[:3]
def state():
    k = kept(); return {'key': bool(k.get('id')), 'on': bool(k.get('refresh')), 'who': k.get('who', ''), 'files': [] if k.get('id') else files(), 'waiting': bool(wait), 'problem': k.get('ended', '')}
def key(path='', text=''):
    try:
        if path:
            p = m.inside(path)
            if not p.is_file() or p.stat().st_size > 20000: raise No('That file could not be read.')
            text = p.read_text(errors='replace')
        i, s = keyfile(str(text)); k = kept()
        if i != k.get('id'): keep(id=i, secret=s, refresh='', who='', ended='')
        else: keep(secret=s, ended='')
        return ''
    except No as e: return str(e)
    except OSError as e: return f'That file could not be read: {e.strerror}.'
def forget():
    """Tells Google that the leave is over, and forgets it here. The key stays, to connect again. While mail is on, it is only
    forgotten here: Google ends all that one key was allowed at once, and mail would stop with it."""
    import mail   # which itself stands on this file
    k = kept(); lease.clear()
    try:
        if k.get('refresh') and not mail.kept().get('refresh'): urllib.request.urlopen(REVOKE, urllib.parse.urlencode({'token': k['refresh']}).encode(), timeout=12).close()
    except OSError: pass
    keep(refresh='', who='', ended=''); return ''
def forget_key(): forget(); book().unlink(missing_ok=True); return ''

wait = None   # the small server that listens for Google's answer, while the user is on Google's page
PAGE = '<!doctype html><meta charset="utf-8"><title>Maya</title><body style="font:18px/1.6 sans-serif;background:#101719;color:#dfe7e7;display:grid;place-items:center;height:90vh;text-align:center"><div><h1 style="font-weight:400">%s</h1><p>%s</p></div>'
def leave(k, scopes):
    """Opens Google's page in the browser, and waits here for its answer: (what went wrong or '', what Google gave)."""
    global wait
    stop(); state_, proof, got = secrets.token_urlsafe(24), secrets.token_urlsafe(64), {}
    class Ear(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):
            q = {a: b[0] for a, b in urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).items()}
            fits = secrets.compare_digest(q.get('state', '').encode(), state_.encode()) and ('code' in q or 'error' in q)
            if fits and not got: got.update(q)
            t = PAGE % (('Google has answered', 'You can close this page. Maya goes on from here.') if fits else ('Nothing to see here', '')); self.send_response(200 if fits else 404)
            self.send_header('Content-Type', 'text/html; charset=utf-8'); self.send_header('Connection', 'close'); self.end_headers(); self.wfile.write(t.encode())
    s = http.server.HTTPServer(('127.0.0.1', 0), Ear); s.timeout = 1; wait = s; back = f'http://127.0.0.1:{s.server_address[1]}'
    page = SIGN + '?' + urllib.parse.urlencode({'client_id': k['id'], 'redirect_uri': back, 'response_type': 'code', 'scope': ' '.join(scopes), 'state': state_, 'access_type': 'offline', 'prompt': 'consent',
        'code_challenge': base64.urlsafe_b64encode(hashlib.sha256(proof.encode()).digest()).rstrip(b'=').decode(), 'code_challenge_method': 'S256'})
    m.GLib.idle_add(lambda: m.Maya.me.do_web(page) and False); end = time.monotonic() + 600
    try:
        while not got and wait is s and time.monotonic() < end: s.handle_request()
    finally:
        s.server_close(); mine = wait is s
        if mine: wait = None
    if not got: return 'No answer came from Google’s page. Press Connect to try again.' if mine else 'stopped', {}
    if 'error' in got: return ('You said no on Google’s page, so nothing is connected.' if got['error'] == 'access_denied' else 'That was another Google account than the one that made the key. Press Connect and choose that one.' if got['error'] == 'client_user_mismatch' else f'Google refused: {got["error"][:80]}.'), {}
    try: return '', trade({'grant_type': 'authorization_code', 'code': got['code'], 'redirect_uri': back, 'code_verifier': proof}, k)
    except No as e: return str(e), {}
def connect():
    k = kept()
    if not k.get('id'): return 'The key from Google comes first.'
    bad, r = leave(k, SCOPES)
    if bad: return bad
    try:
        lend(r)
        if not all(x in r.get('scope', '').split() for x in SCOPES): return 'Google’s page has two boxes, one to see your files and one to add new ones. Both are needed. Press Connect and tick both.'
        if not r.get('refresh_token'): return 'Google gave no lasting leave. Press Connect to try again.'
        keep(refresh=r['refresh_token'], ended=''); who = api('/about?fields=user(emailAddress)')['user'].get('emailAddress', ''); keep(who=who); return ''
    except No as e: return str(e)
def stop():
    global wait
    wait = None; return ''

# ------------------------------------------------------------ asking Google
lease, gate = {}, threading.Lock()   # the hour's pass, only in memory
def trade(ask, k):
    try:
        with urllib.request.urlopen(TOKEN, urllib.parse.urlencode({'client_id': k.get('id', ''), 'client_secret': k.get('secret', ''), **ask}).encode(), timeout=25) as a: r = json.loads(a.read(200_000))
    except urllib.error.HTTPError as e:
        try: why = json.loads(e.read(20_000)).get('error', '')
        except ValueError: why = ''
        if why == 'invalid_grant' and ask['grant_type'] == 'refresh_token': raise Ended('Google has ended the connection. That happens when it was taken back at Google, or after seven days when the app there is not of the type “Personal” and still “in testing”.')
        raise No('Google does not accept the key. Look whether both halves belong together.' if why in ('invalid_client', 'unauthorized_client') else f'Google said no ({why or e.code}).')
    except OSError: raise No('Google could not be reached. Is this computer connected to the internet?')
    return r
def lend(r): lease.update(word=r['access_token'], until=time.monotonic() + int(r.get('expires_in', 3600)) - 90)
def word(fresh=False):
    with gate:
        k = kept()
        if not k.get('refresh'): raise No('Google Drive is not connected yet. It is under Documents, Google Drive.')
        if fresh or lease.get('until', 0) < time.monotonic():
            try: lend(trade({'grant_type': 'refresh_token', 'refresh_token': k['refresh']}, k))
            except Ended as e: keep(refresh='', ended=str(e)); raise No(str(e) + ' It can be connected again in Google Drive, under Documents.')
        return lease['word']
def ask(url, data=None, head=None, method=None, wait=40):
    """An open answer. Tries again when the pass has run out, or when Google is busy."""
    for n in range(4):
        q = urllib.request.Request(url, data, {'Authorization': 'Bearer ' + word(n and fresh), **(head or {})}, method=method)
        try: return urllib.request.urlopen(q, timeout=wait)
        except urllib.error.HTTPError as e:
            if e.code == 308: return e   # an upload that goes on
            try: d = json.loads(e.read(50_000))['error']; why = (d.get('errors') or [{}])[0].get('reason', '')
            except (ValueError, KeyError, TypeError, AttributeError): why = ''
            fresh = e.code == 401
            if n < 3 and (fresh and not n or e.code >= 500 or e.code == 429 or 'ateLimit' in why): time.sleep(0 if fresh else 1.5 * 2 ** n); continue
            raise No({'accessNotConfigured': 'The Google Drive API is not switched on yet for your key. It has to be switched on once at Google, in the same project as the key. Then wait a minute.', 'exportSizeLimitExceeded': 'This one is too large for Google to hand over. It opens in the browser.', 'cannotDownloadFile': 'Its owner does not let anyone download it. It opens in the browser.', 'cannotExportFile': 'Its owner does not let anyone download it. It opens in the browser.', 'storageQuotaExceeded': 'Your Google Drive is full.', 'notFound': 'It is not in the Drive any more.'}.get(why) or ('It is not in the Drive any more.' if e.code == 404 else f'Google Drive said no ({why or e.code}).'))
        except OSError as e: raise No('Google could not be reached. Is this computer connected to the internet?')
def api(path, data=None, **more):
    with ask(API + path, json.dumps(data).encode() if data is not None else None, {'Content-Type': 'application/json'} if data is not None else None, **more) as a: return json.loads(a.read(20_000_000))

# ------------------------------------------------------------ looking
def plain(f):
    s = f.get('shortcutDetails') or {}; kind = s.get('targetMimeType') or f['mimeType']; name = f['name']; k = 'folder' if kind == FOLDER else ''
    if not k and kind.startswith(GOOGLE): k = kind[len(GOOGLE):]; k = {'document': 'Google Docs', 'spreadsheet': 'Google Sheets', 'presentation': 'Google Slides', 'form': 'Google Forms'}.get(k, 'Google ' + k)
    return {'id': s.get('targetId') or f['id'], 'name': name, 'kind': k or m.kind_of(pathlib.Path('/proc/none') / re.sub(r'[/\0]', '-', name)), 'mime': kind, 'size': int(f.get('size') or 0), 'at': f.get('modifiedTime', '')[:16], 'link': f.get('webViewLink', '')}
def quote(t): return "'" + str(t).replace('\\', '\\\\').replace("'", "\\'") + "'"
def rows(q, order, most=300):
    out, page = [], ''
    while len(out) < most:
        r = api('/files?' + urllib.parse.urlencode({'q': q, 'orderBy': order, 'pageSize': min(100, most), 'fields': f'nextPageToken,files({FIELDS})', 'supportsAllDrives': 'true', 'includeItemsFromAllDrives': 'true', **({'pageToken': page} if page else {})}))
        out += [plain(f) for f in r.get('files', [])]; page = r.get('nextPageToken')
        if not page: break
    return out[:most], bool(page)
def look(where='', words=''):
    """{'list', 'more'} or {'problem'}. where: '' the top, 'shared', 'recent', or the number of a folder."""
    try:
        w = str(words).strip()
        if w:
            each = [x for x in re.split(r'\s+', w) if x][:8]; names, more = rows(' and '.join(f'name contains {quote(x)}' for x in each) + ' and trashed = false', 'modifiedTime desc', 100)
            if len(names) < 30:   # then those that have the words inside; Google sorts these by how well they fit
                seen = {f['id'] for f in names}; r = api('/files?' + urllib.parse.urlencode({'q': f'fullText contains {quote(w)} and trashed = false', 'pageSize': 40, 'fields': f'files({FIELDS})', 'supportsAllDrives': 'true', 'includeItemsFromAllDrives': 'true'})); names += [f for f in map(plain, r.get('files', [])) if f['id'] not in seen]
            return {'list': names, 'more': more}
        if where == 'recent': a, more = rows(f'trashed = false and mimeType != {quote(FOLDER)}', 'viewedByMeTime desc,modifiedTime desc', 40); return {'list': a, 'more': False}
        a, more = rows('sharedWithMe = true and trashed = false', 'sharedWithMeTime desc', 200) if where == 'shared' else rows(f'{quote(where or "root")} in parents and trashed = false', 'folder,name_natural')
        return {'list': a, 'more': more}
    except No as e: return {'problem': str(e)}

# ------------------------------------------------------------ fetching
def copies():
    try: return json.loads((book().parent / 'drive-copies.json').read_text())
    except (OSError, ValueError): return {}
def safe(name): return hands.tidy(re.sub(r'\s+', ' ', name)) or 'From Drive'
def note_copies(all_):
    all_ = dict(sorted(all_.items(), key=lambda x: x[1].get('when', 0))[-500:]); c = book().parent / 'drive-copies.json'; c.parent.mkdir(parents=True, exist_ok=True); c.with_suffix('.new').write_text(json.dumps(all_)); os.replace(c.with_suffix('.new'), c)
def mark(p): s = p.stat(); return [s.st_size, s.st_mtime_ns]
def copy_of(old):
    """The file of a copy that was fetched before, and whether the user has changed it since. Copies from before 1.7.3 carry no mark; a text among them may have been changed."""
    for p in (m.HOME / old.get('path', '-'), m.HOME / 'Media' / pathlib.PurePath(old.get('path', '-')).name):
        if p.is_file() and not hands.shut(p.parent): return p, old['mark'] != mark(p) if old.get('mark') else p.suffix.lower() == '.docx'
    return None, False
def moved(p, q):
    """A file or folder of the user has another place now: what is known of its copies goes with it. For hands.py."""
    a, b = hands.rel(p), hands.rel(q); all_ = copies(); hit = False
    for c in all_.values():
        w = c.get('path', '')
        if w == a or w.startswith(a + '/'): c['path'] = b + w[len(a):]; hit = True
    if hit: note_copies(all_)
def origin(path):
    """Where a file came from, for Quill: a Google document has only a copy here, and one that nobody has saved yet is still 'fresh'."""
    for i, c in copies().items():
        if c.get('path') == str(path).strip('/') and c.get('doc'):
            p, changed = copy_of(c); return {'id': i.split(' ')[0], 'name': c.get('name') or '', 'link': c.get('link') or '', 'fresh': not changed and not c.get('kept')} if p else None
def kept_as(old, new):
    """The first time a copy of a Google document is saved, under a name and in a folder that the user chose, it is that file, and the untouched copy in Downloads goes."""
    old, new = str(old).strip('/'), str(new).strip('/'); all_ = copies()
    for c in all_.values():
        if c.get('path') == old and c.get('doc'):
            p, changed = copy_of(c)
            if p and not changed and old != new and hands.rel(p) == old: p.unlink()
            c.update(path=new, kept=True); note_copies(all_); return
def fetch(id, which=''):
    """{'path', 'name', 'had'} or {'problem', 'link'}, or {'ask', 'path', 'name', 'newer'}: there is a copy that the user has changed, so
    they say which one they want: 'mine', or 'fresh' from the Drive, which then lies beside theirs."""
    link = ''
    try:
        f = plain(api(f'/files/{urllib.parse.quote(str(id), safe="")}?fields={FIELDS}&supportsAllDrives=true')); link = f['link']
        if f['kind'] == 'folder': return {'problem': f'“{f["name"]}” is a folder.'}
        all_ = copies(); mine = clean = None   # the user's own copy that was changed last, and one that nobody has touched
        for k, c in all_.items():
            if k.split(' ')[0] != f['id']: continue
            had, changed = copy_of(c)
            if had and (changed or c.get('kept')): mine = max([x for x in (mine, (had.stat().st_mtime, had, c)) if x], key=lambda x: x[0])
            elif had: clean = (k, had, c)
        if mine and which == 'mine': return {'path': hands.rel(mine[1]), 'name': mine[1].name, 'had': True}
        if mine and which != 'fresh': return {'ask': True, 'path': hands.rel(mine[1]), 'name': mine[1].name, 'title': f['name'], 'newer': mine[2].get('at') != f['at'], 'id': f['id']}
        if clean and clean[2].get('at') == f['at']: return {'path': hands.rel(clean[1]), 'name': clean[1].name, 'had': True}
        instead = clean and clean[2].get('mark') and clean[1]   # Google has a newer one: that takes the place of the untouched one
        name = safe(f['name']); own = f['mime'].startswith(GOOGLE)
        if own:
            how = AS.get(f['mime'][len(GOOGLE):])
            if not how: raise No('This kind of file only opens in the browser.')
            url = f'{API}/files/{f["id"]}/export?' + urllib.parse.urlencode({'mimeType': how[1]}); name = (name[:-len(how[0])] if name.lower().endswith(how[0]) else name) + how[0]
        else:
            url = f'{API}/files/{f["id"]}?alt=media&supportsAllDrives=true'
            if f['size'] + 300e6 > shutil.disk_usage(m.HOME).free: raise No(f'There is not enough room on the stick for it ({hands.size(f["size"])}).')
        d = m.HOME / 'Downloads'; d.mkdir(exist_ok=True); p = instead or m.free_name((m.HOME / 'Media' if media.fits(name) else d) / name); p.parent.mkdir(exist_ok=True)
        down(url, p, f['size'], f['id'], own)
        all_ = copies()
        if f['id'] in all_ and not instead: all_[f'{f["id"]} {secrets.token_hex(4)}'] = all_[f['id']]   # what is known of the user's own copy stays
        all_[clean[0] if instead else f['id']] = {'at': f['at'], 'path': hands.rel(p), 'name': f['name'], 'link': link, 'doc': f['mime'] == GOOGLE + 'document', 'mark': mark(p), 'when': time.time()}; note_copies(all_)
        return {'path': hands.rel(p), 'name': p.name, 'had': False}
    except No as e: return {'problem': str(e), 'link': link if re.match(r'https://(docs|drive)\.google\.com/', link) else ''}
def down(url, p, size, id='', own=False):
    """Fetches to a hidden file first, so that p is there whole or not at all."""
    t = p.with_name(f'.drive-{secrets.token_hex(6)}'); n = 0; told = time.monotonic()
    try:
        with ask(url, wait=120 if own else 40) as a, open(t, 'wb') as o:
            while b := a.read(262144):
                o.write(b); n += len(b)
                if time.monotonic() - told > .4: told = time.monotonic(); tell('OS.got', 'driveAt', [id, n, size])
        if not own and size and n != size: raise No('The connection broke off before all of it was here.')
        media.own(p); os.replace(t, p)
    except OSError as e: raise No(f'It could not be kept: {e.strerror}.' if getattr(e, 'errno', 0) in (28, 30, 122) else 'The connection broke off before all of it was here.')
    finally: t.unlink(missing_ok=True)

# ------------------------------------------------------------ PowerPoint as PDF
SLIDES = {'.pptx', '.ppt', '.ppsx', '.pps', '.odp'}
def slides_known(path):
    """The PDF that was made of a presentation before, when neither has changed since."""
    p = m.inside(path)
    try: k = json.loads((m.HERS / 'slides.json').read_text()).get(hands.rel(p)); q = m.HOME / k['pdf']; return {'pdf': k['pdf']} if k['mark'] == mark(p) and q.is_file() else {'on': state()['on']}
    except (OSError, ValueError, TypeError, KeyError): return {'on': state()['on'] if p.is_file() else False}
def slides(path):
    """Google turns a presentation into a PDF: a copy goes to the Drive as Google slides, comes back as PDF, and is deleted there. The one
    delete that is ever asked of the Drive is right here, and it names the file that Google made a moment ago for this very request."""
    p = m.inside(path); made = None; left = ''
    if not p.is_file() or p.suffix.lower() not in SLIDES: return {'problem': 'This is not a presentation.'}
    if p.stat().st_size > 100_000_000: return {'problem': f'It is too large for Google to turn into a PDF ({hands.size(p.stat().st_size)}).'}
    name = f'{p.stem[:80]} (Maya\u2019s copy, for the PDF)'; q = m.free_name(p.with_suffix('.pdf'))
    if hands.shut(p.parent): return {'problem': hands.shut(p.parent)}
    try:
        was = mark(p); made = put(p, name, nest(), GOOGLE + 'presentation')
        if not re.fullmatch(r'[\w-]+', made): made = None; left = f'A copy may be left in your Drive, in the folder “{HERE}”, called “{name}”.'; raise No('Google did not say where the copy is, so there is no PDF.')
        down(f'{API}/files/{urllib.parse.quote(made, safe="")}/export?' + urllib.parse.urlencode({'mimeType': 'application/pdf'}), q, 0, own=True)
        with open(q, 'rb') as f: good = f.read(5) == b'%PDF-'
        if not good: q.unlink(); raise No('What Google sent back is not a PDF.')
        try: k = json.loads((m.HERS / 'slides.json').read_text())
        except (OSError, ValueError): k = {}
        k[hands.rel(p)] = {'pdf': hands.rel(q), 'mark': was}; m.keep(m.HERS / 'slides.json', json.dumps(dict(list(k.items())[-300:]))); out = {'pdf': hands.rel(q)}
    except No as e: w = str(e); out = {'problem': 'Google makes PDFs of up to 10 MB, and this one would be larger.' if 'too large' in w else w}
    finally:
        if made:
            try: ask(f'{API}/files/{urllib.parse.quote(made, safe="")}', method='DELETE').close()
            except No: left = f'The copy could not be removed. It is in your Drive, in the folder “{HERE}”, called “{name}”.'
    return {**out, 'left': left}

# ------------------------------------------------------------ adding
def nest():
    """Her folder. It carries a mark, because the leave to add files only holds in a folder that she made."""
    r = api('/files?' + urllib.parse.urlencode({'q': "appProperties has {key='maya' and value='folder'} and trashed = false", 'fields': 'files(id)'})).get('files')
    return r[0]['id'] if r else api('/files?fields=id', {'name': HERE, 'mimeType': FOLDER, 'appProperties': {'maya': 'folder'}})['id']
def send(paths, doc=False):
    """Adds copies to the folder "From Maya" in the Drive. A name that is taken there gets a number; nothing is replaced. doc: a text becomes a new Google document."""
    done, bad = [], []; last = ''; doc = doc and all(pathlib.PurePath(str(x)).suffix.lower() in ('.docx', '.odt', '.rtf', '.txt') for x in paths)
    try:
        todo = []
        for x in list(paths)[:50]:
            p = hands.there(x)
            if isinstance(p, str): bad.append(p)
            elif p.is_dir(): bad.append(f'{p.name} is a folder; only files can be added, so name the files in it.')
            else: todo.append(p)
        if not todo: return ' '.join(bad) or 'Which file?'
        home = nest(); have = {f['name'].lower() for f in rows(f'{quote(home)} in parents and trashed = false', 'name', 1000)[0]}
        for i, p in enumerate(todo):
            end = '' if doc else p.suffix; name, n = p.stem + end, 2
            while name.lower() in have: name = f'{p.stem} {n}{end}'; n += 1
            try: last = put(p, name, home, GOOGLE + 'document' if doc else ''); have.add(name.lower()); done.append(name)
            except No as e: bad.append(f'{p.name}: {e}')
            except OSError as e: bad.append(f'{p.name}: {e.strerror or "the connection broke off"}.')
    except No as e: bad.append(str(e))
    words = (f'In the Drive now, in the folder “{HERE}”: ' + '; '.join(done) + '. ' if done else '') + ('Not added: ' + ' '.join(bad) if bad else '')
    return {'words': words, 'link': f'https://docs.google.com/document/d/{last}/edit' if done and re.fullmatch(r'[\w-]+', last) else ''} if doc else words
def number(a):
    try: return str(json.loads(a.read(100000)).get('id') or '')
    except ValueError: return ''
def put(p, name, home, become=''):
    """Uploads a file, and tells the number that it has in the Drive. become: the kind of Google file that it should turn into."""
    total = p.stat().st_size; kind = mimetypes.guess_type(p.name)[0] or 'application/octet-stream'
    with ask(f'{UPLOAD}/files?uploadType=resumable&fields=id', json.dumps({'name': name, 'parents': [home], **({'mimeType': become} if become else {})}).encode(), {'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': kind, 'X-Upload-Content-Length': str(total)}) as a: to = a.headers['Location']
    at, bad, step, told = 0, 0, 4 * 1024 * 1024, 0
    with open(p, 'rb') as f:
        while True:
            f.seek(at); b = f.read(step)
            try:
                with ask(to, b, {'Content-Range': f'bytes {at}-{at + len(b) - 1}/{total}' if total else 'bytes */0'}, 'PUT', 180) as a:
                    if a.status in (200, 201): return number(a)
                    r = re.search(r'-(\d+)$', a.headers.get('Range') or ''); at = int(r[1]) + 1 if r else 0
            except No:
                bad += 1
                if bad > 3: raise
                time.sleep(2 * bad)
                with ask(to, b'', {'Content-Range': f'bytes */{total}'}, 'PUT') as a:   # how much has arrived?
                    if a.status in (200, 201): return number(a)
                    r = re.search(r'-(\d+)$', a.headers.get('Range') or ''); at = int(r[1]) + 1 if r else 0
            tell('OS.got', 'driveAt', ['up', at, total])
