"""Finished apps from the user's own GitHub: the list, and one page at a time. Nothing else is ever fetched from there, and nothing is
installed here: github.js does that, after the user pressed Install. An app is code from outside, so it only ever runs in the closed
frame of ../apps/easel/app.html. The format is described in the repository, in apps/README.md."""
import hashlib, json, os, re, urllib.error, urllib.request
BASE = os.environ.get('MAYA_APPS') or 'https://lambosoar-blip.github.io/Quill/apps/'   # the first is a pretend GitHub, for the tests
MOST = 5_000_000
DOOR = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src data: blob:; form-action \'none\'; base-uri \'none\'">'
KINDS = ('phone', 'website', 'webapp', 'desktop')
LATER = 'It is being changed on GitHub just now. Try again in ten minutes.'
class No(Exception): pass
class Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a): return None   # no other address, wherever it points
def get(path, most):
    q = urllib.request.Request(BASE + path, headers={'User-Agent': 'MayaOS', 'Cache-Control': 'no-cache'})
    try:
        with urllib.request.build_opener(Stay).open(q, timeout=40) as r: d = r.read(most + 1)
    except urllib.error.HTTPError as e: raise No('There are no apps on GitHub yet.' if e.code == 404 and path == 'apps.json' else LATER if e.code == 404 else f'GitHub did not hand it over ({e.code}).')
    except OSError: raise No('GitHub could not be reached. Is this computer connected to the internet?')
    if len(d) > most: raise No('What GitHub sent is larger than an app may be, so it was refused.')
    return d
def words(v, most): return v if isinstance(v, str) and 1 <= len(v.strip()) and len(v) <= most and not re.search(r'[\x00-\x1f\x7f\u200b-\u200f\u2028-\u202e\u2066-\u2069]', v) else None
def entry(a):
    """One line of the list, or None when anything about it is not as it should be."""
    if not isinstance(a, dict) or not all(isinstance(a.get(k), str) for k in ('id', 'version', 'kind', 'page', 'sha256')): return None
    ok = re.fullmatch(r'[a-z][a-z0-9-]{1,30}', a['id']) and words(a.get('name'), 40) and words(a.get('about'), 200) and re.fullmatch(r'\d{1,4}\.\d{1,4}\.\d{1,4}', a['version'], re.A) and a['kind'] in KINDS and a['page'] == a['id'] + '/index.html' and re.fullmatch(r'[0-9a-f]{64}', a['sha256'])
    if not ok or type(a.get('size')) is not int or not 0 < a['size'] <= MOST: return None
    d = a.get('design'); return {**{k: a[k] for k in ('id', 'version', 'kind', 'size', 'sha256')}, 'name': a['name'].strip(), 'about': a['about'].strip(), 'design': d if isinstance(d, str) and re.fullmatch(r'[\w-]{1,60}', d, re.A) else ''}
def look():
    """{'list'} or {'problem'}."""
    try:
        try: d = json.loads(get('apps.json', 300_000))
        except (ValueError, RecursionError): raise No('The list of apps on GitHub can\u2019t be read. It may be about to change; try again in ten minutes.')
        if not isinstance(d, dict) or not isinstance(d.get('apps'), list): raise No('The list of apps on GitHub is not one that I can read.')
        if d.get('format') != 1: raise No('The apps on GitHub need a newer Maya OS. Look for an update first.')
        out, seen = [], set()
        for a in map(entry, d['apps'][:200]):
            if a and a['id'] not in seen: seen.add(a['id']); out.append(a)
        return {'list': out}
    except No as e: return {'problem': str(e)}
def fetch(id, version, sha256):
    """The page of the app that the user was shown and said yes to: the same version, to the letter. {'html', …} or {'problem'}."""
    try:
        r = look()
        if 'problem' in r: raise No(r['problem'])
        a = next((x for x in r['list'] if x['id'] == id), None)
        if not a: raise No('It is not on GitHub any more.')
        if a['version'] != version or a['sha256'] != sha256: raise No('There is another version on GitHub now than the one you were shown. Look once more.')
        d = get(a['id'] + '/index.html', MOST)
        if len(d) != a['size'] or hashlib.sha256(d).hexdigest() != a['sha256']: raise No(LATER + ' Nothing was installed.')
        try: t = d.decode('utf-8')
        except UnicodeDecodeError: t = ''
        style = t.find('<style>'); script = re.search(r'<script\b', t, re.I)
        if DOOR not in t or style < 0 or script and script.start() < style: raise No('This page is not made the way Maya\u2019s apps have to be, so it was not installed.')
        return {**a, 'html': t}
    except No as e: return {'problem': str(e)}
