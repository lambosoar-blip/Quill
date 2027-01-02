"""The user's own Gmail, for Pli. Google is asked from here and from nowhere else: Pli and Maya never see the key or the pass.
The key is the one of Google Drive (drive.py), but the leave is a second one, kept beside it: so Drive goes on without mail, and mail
without Drive. The leave is gmail.modify, the least that lets a letter be read, sent, marked as opened and put in the bin; it can't
delete anything for good. Whether something is sent is decided by a press in Pli (../apps/pli), never here and never by Maya.
A letter is code and words from strangers. HTML is taken apart here, and only a plain tree of known tags, with known values, goes to
the page, which builds it piece by piece: no script, no style sheet, no address that anything could be fetched from."""
import base64, concurrent.futures, email.errors, email.header, email.message, email.utils, hashlib, html.parser, ipaddress, json, os, pathlib, re, secrets, shutil, socket, threading, time, urllib.error, urllib.parse, urllib.request
import drive, hands
m = None        # maya.py itself
SCOPES = ('https://www.googleapis.com/auth/gmail.modify',)
API = drive.TEST + '/gmail/v1/users/me' if drive.TEST else 'https://gmail.googleapis.com/gmail/v1/users/me'
SWITCH = 'https://console.cloud.google.com/flows/enableapi?apiid=gmail.googleapis.com'
No = drive.No
class Unsure(Exception): pass

# ------------------------------------------------------------ the leave, and what is kept here
def book(): return drive.book().with_name('mail.json')
def shelf(): return drive.book().with_name('mail')     # letters that were opened, in the locked part of the stick
def kept():
    try: return json.loads(book().read_text())
    except (OSError, ValueError): return {}
def lay(p, d):
    p.parent.mkdir(parents=True, exist_ok=True, mode=0o700); t = p.with_name(f'.{p.name}.{secrets.token_hex(4)}')
    try:
        with open(os.open(t, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as f: json.dump(d, f)
        os.replace(t, p)
    except BaseException: t.unlink(missing_ok=True); raise
def keep(**more): lay(book(), {k: v for k, v in {**kept(), **more}.items() if v})
def state():
    k = kept(); return {'key': bool(k.get('id') or drive.kept().get('id')), 'on': bool(k.get('refresh') and k.get('who')), 'half': bool(k.get('refresh') and not k.get('who')), 'who': k.get('who', ''), 'name': k.get('name', ''), 'problem': k.get('ended', '')}
def connect():
    """Asks for the leave, unless it is there already and only the Gmail API was missing. '' or what went wrong."""
    k = kept()
    if not k.get('refresh'):
        d = drive.kept()
        if not d.get('id'): return 'The key from Google comes first. It is the same one as for Google Drive.'
        bad, r = drive.leave(d, SCOPES)
        if bad: return bad
        if SCOPES[0] not in r.get('scope', '').split(): return 'Google’s page has a box for Gmail, and it was not ticked. Press Switch on mail and tick it.'
        if not r.get('refresh_token'): return 'Google gave no lasting leave. Press Switch on mail to try again.'
        with gate: lease.clear(); lend(r)
        keep(id=d['id'], secret=d['secret'], refresh=r['refresh_token'], ended='', who='')
    try:
        who = api('/profile').get('emailAddress', '')
        try: name = next((x.get('displayName', '') for x in api('/settings/sendAs').get('sendAs', []) if x.get('isPrimary')), '')
        except No: name = ''
        if kept().get('was') and kept()['was'] != who: clear()
        keep(who=who, was=who, name=name, ended=''); return ''
    except No as e: return str(e)
def clear():
    rows.clear(); shutil.rmtree(shelf(), ignore_errors=True)
def forget():
    """Mail is switched off: the leave and every letter are forgotten here. Google is told only when Drive isn't on, see drive.forget."""
    k = kept(); lease.clear()
    try:
        if k.get('refresh') and not drive.kept().get('refresh'): urllib.request.urlopen(drive.REVOKE, urllib.parse.urlencode({'token': k['refresh']}).encode(), timeout=12).close()
    except OSError: pass
    book().unlink(missing_ok=True); clear(); return ''

# ------------------------------------------------------------ asking Google
lease, gate = {}, threading.Lock()
def lend(r): lease.update(word=r['access_token'], until=time.monotonic() + int(r.get('expires_in', 3600)) - 90)
def word(fresh=False):
    with gate:
        k = kept()
        if not k.get('refresh'): raise No(k['ended'] + ' It can be switched on again in Maya’s Settings, under Mail.' if k.get('ended') else 'Mail is not switched on. It is in Maya’s Settings, under Mail.')
        if fresh or lease.get('until', 0) < time.monotonic():
            try: lend(drive.trade({'grant_type': 'refresh_token', 'refresh_token': k['refresh']}, k))
            except drive.Ended as e: keep(refresh='', who='', ended=str(e)); raise No(str(e) + ' It can be switched on again in Maya’s Settings, under Mail.')
        return lease['word']
OFF = 'The Gmail API is not switched on yet for your key. It has to be switched on once at Google, in the same project as the key. Then wait a minute and try again.'
def api(path, data=None, once=False, wait=40):
    """once: a letter that is being sent. It is never asked twice when Google may have taken it already."""
    fresh = False
    for n in range(4):
        q = urllib.request.Request(API + path, json.dumps(data).encode() if data is not None else None, {'Authorization': 'Bearer ' + word(fresh), **({'Content-Type': 'application/json'} if data is not None else {})})
        try:
            with urllib.request.urlopen(q, timeout=wait) as a: return json.loads(a.read(60_000_000) or b'{}')
        except urllib.error.HTTPError as e:
            try: d = json.loads(e.read(50_000))['error']; why = (d.get('errors') or [{}])[0].get('reason', '') or d.get('status', '')
            except (ValueError, KeyError, TypeError, AttributeError): d, why = {}, ''
            fresh = e.code == 401
            if once and e.code >= 500: raise Unsure
            if n < 3 and (fresh and not n or e.code >= 500 or e.code == 429 or 'ateLimit' in why): time.sleep(0 if fresh else 1.5 * 2 ** n); continue
            if why in ('accessNotConfigured', 'SERVICE_DISABLED'): raise No(OFF)
            if why == 'insufficientPermissions': raise No('Google did not allow Gmail for this key. Switch mail off and on again in Maya’s Settings, and tick the box for Gmail on Google’s page.')
            if why == 'failedPrecondition': raise No('This Google account has no Gmail, or Google can’t open it just now.')
            if e.code == 404: raise No('This letter is not in your Gmail any more.')
            raise No(f'Gmail said no ({why or e.code}).')
        except (OSError, ValueError) as e:
            if once and not (isinstance(e, urllib.error.URLError) and isinstance(e.reason, (socket.gaierror, ConnectionRefusedError))): raise Unsure
            raise No('Google could not be reached. Is this computer connected to the internet?')

# ------------------------------------------------------------ the list
rows = {}   # what is known of each letter: { id, thread, name, addr, to, subject, at }
def heads(p): return {h['name'].lower(): h['value'] for h in reversed(p.get('headers') or []) if isinstance(h.get('value'), str)}
def written(s):
    """A name or a subject with letters beyond ASCII, as mail writes it."""
    s = str(s or '')
    if '=?' not in s: return s
    try: return str(email.header.make_header(email.header.decode_header(re.sub(r'\?=\s+=\?', '?==?', s))))
    except (ValueError, LookupError, email.errors.HeaderParseError): return s
def clean(s, most=300): return re.sub(r'[\x00-\x1f\x7f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]+', ' ', str(s or '')).strip()[:most]
def people(s): return [{'name': clean(written(n), 120), 'addr': clean(a, 200)} for n, a in email.utils.getaddresses([str(s or '')[:20000]]) if '@' in a][:100]
def row(g):
    h = heads(g.get('payload') or {}); f = (people(h.get('from')) or [{'name': clean(written(h.get('from')), 120), 'addr': ''}])[0]; l = g.get('labelIds') or []
    return {'id': g['id'], 'thread': g.get('threadId', ''), 'name': f['name'], 'addr': f['addr'], 'to': people(h.get('to'))[:20], 'subject': clean(written(h.get('subject'))), 'at': int(g.get('internalDate') or 0), 'sent': 'SENT' in l, 'fresh': 'UNREAD' in l, 'bin': 'TRASH' in l, 'news': any('CATEGORY_' + c in l for c in ('PROMOTIONS', 'SOCIAL', 'FORUMS'))}      # news: Gmail itself sorts it among offers, social networks and groups
def one(i):
    if i not in rows or 'news' not in rows[i]: rows[i] = row(api(f'/messages/{i}?' + urllib.parse.urlencode({'format': 'metadata', 'metadataHeaders': ['From', 'To', 'Subject']}, doseq=True)))
    return rows[i]
def unread(less=False):
    """How many letters in the inbox were not opened yet; less: without what Gmail sorts among offers, social networks and groups.
    More than 99 is not counted further. None when Google can't be asked just now."""
    try: return len(api('/messages?' + urllib.parse.urlencode({'labelIds': ['INBOX', 'UNREAD'], 'maxResults': 100, **({'q': '-category:promotions -category:social -category:forums'} if less else {})}, doseq=True)).get('messages') or [])
    except No: return None
def ok(i): return bool(re.fullmatch(r'[\w-]{1,80}', str(i), re.A))
def look(words='', page='', most=40):
    """{'list', 'page'} or {'problem'}: the inbox, or what fits these words anywhere but in the bin and among the spam."""
    try:
        q = {'maxResults': most, **({'pageToken': page} if page else {}), **({'q': words + ' -in:drafts -in:chats'} if words else {'labelIds': 'INBOX'})}
        if not rows and not words and not page:
            try: rows.update({r['id']: r for r in json.loads((shelf() / 'list.json').read_text())})
            except (OSError, ValueError, TypeError, KeyError): pass
        with concurrent.futures.ThreadPoolExecutor(6) as pool:
            new = pool.submit(api, '/messages?' + urllib.parse.urlencode({'labelIds': ['INBOX', 'UNREAD'], 'maxResults': 200}, doseq=True)); r = api('/messages?' + urllib.parse.urlencode(q))
            ids = [x['id'] for x in r.get('messages') or [] if ok(x.get('id'))]; out = []
            for f in [pool.submit(one, i) for i in ids]:
                try: out.append(f.result())
                except No as e:
                    if 'any more' not in str(e): raise
            fresh = {x['id'] for x in new.result().get('messages') or []}
        for x in out: x['fresh'] = x['id'] in fresh
        if not words and not page:
            try: lay(shelf() / 'list.json', out)
            except OSError: pass
        return {'list': out, 'page': r.get('nextPageToken', '')}
    except No as e:
        if not words and not page and rows and 'could not be reached' in str(e): return {'list': sorted(rows.values(), key=lambda x: -x['at'])[:most], 'page': '', 'problem': str(e)}
        return {'problem': str(e)}

# ------------------------------------------------------------ one letter
TAGS = set('p div span br b strong i em u s small big sub sup a ul ol li dl dt dd table thead tbody tfoot tr td th caption blockquote pre code h1 h2 h3 h4 h5 h6 hr img center font'.split())
GONE = set('script style head title noscript template iframe object embed svg math form select option textarea audio video canvas applet frameset map'.split())   # with everything in them
ALONE = {'br', 'hr', 'img'}
LOOKS = {'color', 'background-color', 'background', 'font-size', 'font-weight', 'font-style', 'font-family', 'text-align', 'text-decoration', 'text-transform', 'line-height', 'letter-spacing', 'white-space', 'vertical-align', 'width', 'max-width', 'min-width', 'height', 'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-color', 'border-width', 'border-style', 'border-radius', 'border-collapse', 'border-spacing', 'display', 'list-style-type'}
VALUE = re.compile(r'''[\w\s#.,%()+'"!-]{1,200}''', re.A)
def looks(s):
    out = {}
    for x in str(s)[:6000].split(';'):
        k, _, v = x.partition(':'); k, v = k.strip().lower(), v.strip()
        if k not in LOOKS or not VALUE.fullmatch(v) or re.search(r'(?i)(url|expression|image|element|var|env|attr|calc|counter)\s*\(', v) or k.startswith('margin') and '-' in v or k == 'display' and v.lower().split('!')[0].strip() not in ('block', 'inline', 'inline-block', 'none', 'table', 'table-row', 'table-cell'): continue
        if any(float(x) > 1200 for x in re.findall(r'(\d+(?:\.\d+)?)\s*(?:px|pt)', v)) or re.search(r'\d{3,}\s*(em|rem|vh|vw|cm|in)', v): continue   # nothing larger than a page
        out[k] = v.replace('!important', '').strip()
    return out
def link(u):
    """An address that a click may offer to open; anything else is no link."""
    u = re.sub(r'[\x00-\x20\x7f]+', '', str(u or ''))[:4000]
    if u.lower().startswith('mailto:'): return u
    try: p = urllib.parse.urlsplit(u)
    except ValueError: return ''
    return u if p.scheme.lower() in ('http', 'https') and p.hostname and '\\' not in u else ''
class Tree(html.parser.HTMLParser):
    """[tag, { … }, [ … ]] and words. s: looks, a: a link, g: a picture that came along (its cid), f: number of one elsewhere."""
    def __init__(self): super().__init__(convert_charrefs=True); self.top = ['div', {}, []]; self.open = [self.top]; self.shut = []; self.n = 0; self.far = []
    def handle_starttag(self, tag, attrs):
        if self.shut:
            if tag == self.shut[-1]: self.shut.append(tag)
            return
        if tag in GONE: self.shut.append(tag); return
        if tag not in TAGS or self.n > 12000: return
        a = {k: v or '' for k, v in attrs}; o = {}; s = looks(a.get('style', '')); self.n += 1
        for k, to in (('bgcolor', 'background-color'), ('color', 'color')):
            if re.fullmatch(r'#?[A-Za-z0-9]{3,20}', a.get(k, '')): s.setdefault(to, a[k] if a[k][0] == '#' or not re.fullmatch('[0-9a-fA-F]{6}', a[k]) else '#' + a[k])
        for k in ('width', 'height'):
            if re.fullmatch(r'\d{1,4}%?', a.get(k, '')) and tag in ('table', 'td', 'th', 'img', 'hr'): s.setdefault(k, a[k] if a[k][-1] == '%' else a[k] + 'px')
        if a.get('align', '').lower() in ('left', 'center', 'right'): s.setdefault('text-align', a['align'].lower())
        if tag == 'table' and a.get('align', '').lower() == 'center': s.update({'margin-left': 'auto', 'margin-right': 'auto'})
        if tag == 'table' and re.fullmatch(r'\d{1,2}', a.get('cellpadding', '')): o['pad'] = int(a['cellpadding'])
        if a.get('valign', '').lower() in ('top', 'middle', 'bottom'): s.setdefault('vertical-align', a['valign'].lower())
        if tag in ('td', 'th'):
            for k in ('colspan', 'rowspan'):
                if re.fullmatch(r'\d{1,2}', a.get(k, '')): o[k] = int(a[k])
        if tag == 'a' and link(a.get('href')): o['a'] = link(a['href'])
        if tag == 'img':
            u = a.get('src', '').strip(); o['alt'] = clean(a.get('alt'), 200)
            if u.lower().startswith('cid:'): o['g'] = urllib.parse.unquote(u[4:]).strip('<> ')
            elif re.match('(?i)https?://', u):
                if a.get('width') in ('0', '1') or a.get('height') in ('0', '1'): self.spies = getattr(self, 'spies', 0) + 1; return   # a picture of one dot only tells the sender that it was opened
                o['f'] = len(self.far); self.far.append(re.sub(r'\s+', '', u)[:4000])
            elif re.match(r'(?i)data:image/(png|jpeg|gif|webp);base64,[\w+/=\s]+$', u) and len(u) < 2_000_000: o['d'] = re.sub(r'\s+', '', u)
            else: return
        if s: o['s'] = s
        e = [tag, o, []]; 
        if tag in ('p', 'li', 'tr', 'td', 'th'):   # what a browser closes by itself
            for i in range(len(self.open) - 1, 0, -1):
                if self.open[i][0] == tag or tag == 'tr' and self.open[i][0] in ('td', 'th') or tag in ('td', 'th') and self.open[i][0] in ('td', 'th'): del self.open[i:]; break
                if self.open[i][0] in ('table', 'ul', 'ol', 'div', 'blockquote'): break
        self.open[-1][2].append(e)
        if tag not in ALONE and len(self.open) < 200: self.open.append(e)
    def handle_endtag(self, tag):
        if self.shut:
            if tag == self.shut[-1]: self.shut.pop()
            return
        for i in range(len(self.open) - 1, 0, -1):
            if self.open[i][0] == tag: del self.open[i:]; return
            if tag not in ('table', 'div') and self.open[i][0] == 'table': return
    def handle_data(self, d):
        if not self.shut and self.n <= 12000: self.open[-1][2].append(d)
def tree(text): t = Tree(); t.feed(text[:3_000_000]); t.close(); return t
BLOCK = {'p', 'div', 'li', 'tr', 'table', 'blockquote', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'dt', 'dd', 'ul', 'ol'}
def words(node):
    """What is written in it, without what a sender hid from the user's eyes."""
    out = []
    def go(e):
        if isinstance(e, str): out.append(re.sub(r'\s+', ' ', e)); return
        s = e[1].get('s', {})
        if s.get('display') == 'none' or re.fullmatch(r'0(\.0*)?(px|pt|em|%)?', s.get('font-size', '')) or s.get('color') and s.get('color') == s.get('background-color'): return
        if e[0] == 'br': out.append('\n'); return
        if e[0] in BLOCK: out.append('\n')
        for x in e[2]: go(x)
        if e[0] in ('td', 'th'): out.append('  ')
        if e[0] in BLOCK: out.append('\n')
    go(node); return re.sub(r' *\n[ \n]*\n *', '\n\n', re.sub(r'[ \t\xa0]+', ' ', ''.join(out))).strip()
def plain(text):
    """Words without HTML, as the same tree. Addresses in it can be clicked; what is quoted stands apart."""
    top = ['div', {}, []]; text = text.replace('\r\n', '\n').replace('\r', '\n')[:400_000]
    for bit in re.split(r'\n[ \t]*\n+', text):
        if not bit.strip(): continue
        lines = bit.strip('\n').split('\n'); quote = all(l.startswith('>') for l in lines); p = ['p', {}, []]
        for n, l in enumerate(lines):
            if n: p[2].append(['br', {}, []])
            l = re.sub(r'^(> ?)+', '', l) if quote else l; at = 0
            for x in re.finditer(r'https?://[^\s<>"]+[^\s<>".,;:!?)\]\']', l):
                if link(x[0]): p[2] += [l[at:x.start()], ['a', {'a': link(x[0])}, [x[0]]]]; at = x.end()
            p[2].append(l[at:])
        top[2].append(['blockquote', {}, [p]] if quote else p)
    return top
def b64(s): return base64.urlsafe_b64decode(s + '=' * (-len(s) % 4))
def said(p):
    """The words of a part. Gmail mostly hands them over in UTF-8 already, whatever the letter says."""
    d = b64((p.get('body') or {}).get('data', '')); c = re.search(r'charset="?([\w.:-]+)', heads(p).get('content-type', ''), re.I)
    for how in ('utf-8', c[1] if c else 'cp1252'):
        try: return d.decode(how)
        except (UnicodeDecodeError, LookupError): pass
    return d.decode('cp1252', 'replace')
def parts(p, n=0):
    yield p
    if n < 30:
        for x in p.get('parts') or []: yield from parts(x, n + 1)
def size(p): return int((p.get('body') or {}).get('size') or 0)
def files(top): return [{'n': i, 'name': drive.safe(p['filename']), 'size': size(p), 'kind': p.get('mimeType', '')} for i, p in enumerate(parts(top)) if p.get('filename') and (p.get('body') or {}).get('attachmentId')]
PICTURE = {'image/png': b'\x89PNG', 'image/jpeg': b'\xff\xd8', 'image/gif': b'GIF8', 'image/webp': b'RIFF'}
def picture(kind, d): return next((f'data:{k};base64,' + base64.b64encode(d).decode() for k, v in PICTURE.items() if d.startswith(v)), '')
def letter(id):
    """Everything about one letter. Opened before: from the shelf, without asking Google."""
    if not ok(id): return {'problem': 'There is no such letter.'}
    p = shelf() / f'{id}.json'
    try: r = json.loads(p.read_text()); os.utime(p); return r
    except (OSError, ValueError): pass
    try:
        g = api(f'/messages/{id}?format=full'); top = g.get('payload') or {}; h = heads(top); r = {**row(g)}; rows[id] = dict(r)
        all_ = list(parts(top)); body = [x for x in all_ if not x.get('filename')]
        rich = next((x for x in body if x.get('mimeType') == 'text/html' and size(x)), None); bare = [x for x in body if x.get('mimeType') == 'text/plain' and size(x)]
        def whole(x):   # a very long text comes as a file
            i = x['body'].get('attachmentId')
            if i and not x['body'].get('data'): x['body']['data'] = api(f'/messages/{id}/attachments/{i}')['data']
            return said(x)
        t = tree(whole(rich)) if rich else None
        r.update(cc=people(h.get('cc')), reply=people(h.get('reply-to'))[:5], ref=clean(h.get('message-id'), 500), refs=clean(h.get('references'), 3000), files=files(top), far=t.far if t else [], spies=getattr(t, 'spies', 0) if t else 0)
        r['tree'] = t.top if t else plain('\n\n'.join(whole(x) for x in bare)); r['words'] = words(r['tree'])[:60000]
        cids = {heads(x).get('content-id', '').strip('<> '): x for x in all_ if x.get('mimeType', '').startswith('image/') and heads(x).get('content-id')}; left = 12_000_000; r['near'] = {}; used = set(re.findall(r'"g": "((?:[^"\\]|\\.)*)"', json.dumps(r['tree'], ensure_ascii=False)))
        for c, x in cids.items():
            if c not in used or size(x) > 4_000_000 or (left := left - size(x)) < 0: continue
            d = x['body'].get('data') or api(f'/messages/{id}/attachments/{x["body"]["attachmentId"]}')['data']; u = picture(x['mimeType'], b64(d))
            if u: r['near'][c] = u; r['files'] = [f for f in r['files'] if all_[f['n']] is not x]
        try:
            lay(p, r); old = sorted(shelf().glob('[!.l]*.json'), key=lambda x: -x.stat().st_mtime)[200:]
            for x in old: x.unlink(missing_ok=True)
        except OSError: pass
        return r
    except No as e: return {'problem': str(e)}
def opened(ids, no=False):
    """These letters count as opened, here and in Gmail; no: as not opened yet. '' or what went wrong."""
    ids = list(dict.fromkeys(i for i in ids if ok(i)))
    if not ids: return 'There is no such letter.'
    try:
        if len(ids) == 1: api(f'/messages/{ids[0]}/modify', {'addLabelIds' if no else 'removeLabelIds': ['UNREAD']})
        else:
            for n in range(0, len(ids), 500): api('/messages/batchModify', {'ids': ids[n:n + 500], 'addLabelIds' if no else 'removeLabelIds': ['UNREAD']})
        for i in ids:
            if i in rows: rows[i]['fresh'] = bool(no)
        return ''
    except No as e: return str(e)
def put_away(id, back=False):
    """In Gmail's bin, where it stays for thirty days, or out of it again."""
    if not ok(id): return 'There is no such letter.'
    try: api(f'/messages/{id}/{"untrash" if back else "trash"}', {}); return ''
    except No as e: return str(e)
def file(id, n):
    """One file of a letter, fetched to Downloads. It is not opened here, and nothing in it is ever run."""
    if not ok(id): return {'problem': 'There is no such letter.'}
    try:
        p = list(parts(api(f'/messages/{id}?format=full').get('payload') or {}))[int(n)]; d = b64(api(f'/messages/{id}/attachments/{p["body"]["attachmentId"]}', wait=300)['data'])
        to = m.free_name(m.HOME / 'Downloads' / drive.safe(p['filename'])); m.keep(to, d, True); getattr(getattr(getattr(m, 'Maya', None), 'me', None), 'arrivals', None) and m.Maya.me.arrivals.old.add(to.name); return {'path': hands.rel(to), 'name': to.name}
    except No as e: return {'problem': str(e)}
    except (IndexError, KeyError, ValueError): return {'problem': 'This file is not in the letter any more.'}
    except OSError as e: return {'problem': 'The stick is full.' if e.errno == 28 else f'It could not be kept: {e.strerror}.'}

# ------------------------------------------------------------ pictures that are kept elsewhere, only when the user asks for them
def away(url):
    """Whether this address is out on the internet, and not in the user's own house."""
    p = urllib.parse.urlsplit(url)
    if p.scheme not in ('http', 'https') or not p.hostname: return False
    if drive.TEST and p.hostname in ('127.0.0.1', '10.0.2.2') and url.startswith(drive.TEST): return True
    try: return all(ipaddress.ip_address(x[4][0]).is_global for x in socket.getaddrinfo(p.hostname, p.port or 443, type=socket.SOCK_STREAM))
    except (OSError, ValueError): return False
class Near(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, to): return super().redirect_request(req, fp, code, msg, headers, to) if away(to) else None
def far(id):
    r = letter(id)
    if r.get('problem'): return r
    end = time.monotonic() + 25
    def get(u):
        try:
            if time.monotonic() > end or not away(u): return ''
            with urllib.request.build_opener(Near).open(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=8) as a: d = a.read(3_000_001)
            return picture('', d) if len(d) <= 3_000_000 else ''
        except (OSError, ValueError, http_error): return ''
    with concurrent.futures.ThreadPoolExecutor(6) as pool: return {'pictures': list(pool.map(get, r.get('far', [])[:80]))}
import http.client; http_error = http.client.HTTPException

# ------------------------------------------------------------ sending. Only Pli's own Send comes here, see apps/pli/pli.js
def address(a): return bool(re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}\.)+[A-Za-z0-9-]{2,63}", str(a or '')))
def send(to, subject, text, cc=(), reply=None):
    """{'sent'}, {'problem'}: it did not go, or {'unsure'}: Google gave no answer, so it may have gone."""
    to, cc = [str(a).strip() for a in to], [str(a).strip() for a in cc or ()]; bad = [a for a in to + cc if not address(a)]
    if not to: return {'problem': 'Who is it for?'}
    if bad: return {'problem': f'“{bad[0]}” doesn’t look like an email address.'}
    if len(to + cc) > 50: return {'problem': 'That is more than 50 people. Gmail in Web is made for that.'}
    k = kept(); g = email.message.EmailMessage(); g['From'] = email.utils.formataddr((clean(k.get('name'), 100), k.get('who', ''))); g['To'] = ', '.join(to)
    if cc: g['Cc'] = ', '.join(cc)
    g['Subject'] = clean(subject, 900); g['Date'] = email.utils.formatdate(localtime=True); body = {}
    if reply:
        ref = lambda s: ' '.join(re.findall(r'<[^<>\s]{1,300}>', str(s or ''))[-20:])
        if ref(reply.get('ref')): g['In-Reply-To'] = ref(reply['ref']); g['References'] = (ref(reply.get('refs')) + ' ' + ref(reply['ref'])).strip()
        if ok(reply.get('thread') or '-'): body['threadId'] = reply['thread']
    g.set_content(str(text).replace('\r', '')[:500_000])
    try: return {'sent': api('/messages/send', {**body, 'raw': base64.urlsafe_b64encode(g.as_bytes()).decode()}, once=True, wait=90).get('id', 'yes')}
    except No as e: return {'problem': str(e)}
    except Unsure: return {'unsure': True}
