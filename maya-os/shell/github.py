"""Finished apps from the user's own GitHub: the list, and one page at a time. Nothing else is ever fetched from there, and nothing is
installed here: github.js does that, after the user pressed Install. An app is code from outside, so it only ever runs in the closed
frame of ../apps/easel/app.html. The format is described in the repository, in apps/README.md."""
import collections, hashlib, json, os, re, threading, time, urllib.error, urllib.parse, urllib.request
BASE = os.environ.get('MAYA_APPS') or 'https://lambosoar-blip.github.io/Quill/apps/'   # the first is a pretend GitHub, for the tests
MOST = 5_000_000
DOOR = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src data: blob:; form-action \'none\'; base-uri \'none\'">'
NEEDS = ('weather',)   # what an app may ask of Maya, when its entry says so and the user saw it before Install; there is nothing else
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
    d, n = a.get('design'), a.get('needs', [])
    if not isinstance(n, list) or len(n) > 9 or not all(isinstance(x, str) for x in n): return None
    return {**{k: a[k] for k in ('id', 'version', 'kind', 'size', 'sha256')}, 'name': 'Pli (from GitHub)' if a['name'].strip().lower() == 'pli' else a['name'].strip(), 'about': a['about'].strip(), 'needs': [x for x in NEEDS if x in n], 'later': any(x not in NEEDS for x in n), 'design': d if isinstance(d, str) and re.fullmatch(r'[\w-]{1,60}', d, re.A) else ''}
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
        if a['later']: raise No('This app needs a newer Maya OS. Look for an update first.')
        if a['version'] != version or a['sha256'] != sha256: raise No('There is another version on GitHub now than the one you were shown. Look once more.')
        d = get(a['id'] + '/index.html', MOST)
        if len(d) != a['size'] or hashlib.sha256(d).hexdigest() != a['sha256']: raise No(LATER + ' Nothing was installed.')
        try: t = d.decode('utf-8')
        except UnicodeDecodeError: t = ''
        style = t.find('<style>'); script = re.search(r'<script\b', t, re.I)
        if DOOR not in t or style < 0 or script and script.start() < style: raise No('This page is not made the way Maya\u2019s apps have to be, so it was not installed.')
        return {**a, 'html': t}
    except No as e: return {'problem': str(e)}

# ------------------------------------------------------------ the one door for an app: the weather
# Fixed questions to one fixed service. The app gives letters of a place, or two rounded numbers, and gets plain figures back.
SKY = os.environ.get('MAYA_WEATHER'); PLACES = (SKY or 'https://geocoding-api.open-meteo.com') + '/v1/search?'; FORECAST = (SKY or 'https://api.open-meteo.com') + '/v1/forecast?'
GIVE = {'current': 'temperature_2m apparent_temperature relative_humidity_2m is_day precipitation weather_code wind_speed_10m wind_gusts_10m wind_direction_10m', 'hourly': 'temperature_2m precipitation_probability precipitation weather_code wind_speed_10m is_day', 'daily': 'weather_code temperature_2m_max temperature_2m_min sunrise sunset precipitation_sum precipitation_probability_max wind_speed_10m_max uv_index_max'}
known, asks, gate = {}, collections.deque(), threading.Lock()
def weather(do='', words='', lat=None, lon=None, **other):
    if do == 'places':
        if not isinstance(words, str) or not 2 <= len(words.strip()) <= 60 or not re.fullmatch(r"[^\W\d_][\w .',\u2019-]*", words.strip()) or re.search(r'\d', words): return {'problem': 'Write the name of a town, in letters.'}
        url = PLACES + urllib.parse.urlencode({'name': words.strip(), 'count': 8, 'language': 'en'})
    elif do == 'forecast':
        if any(type(x) not in (int, float) for x in (lat, lon)) or not (-90 <= lat <= 90 and -180 <= lon <= 180): return {'problem': 'That is not a place on earth.'}
        url = FORECAST + urllib.parse.urlencode({'latitude': f'{lat:.2f}', 'longitude': f'{lon:.2f}', 'timezone': 'auto', 'forecast_days': 8, **{k: v.replace(' ', ',') for k, v in GIVE.items()}}, safe=',')
    else: return {'problem': 'Maya can only be asked for the weather.'}
    now = time.time()
    with gate:
        for k in [k for k, v in known.items() if now - v[0] > 900]: del known[k]
        if url in known: return known[url][1]
        while asks and now - asks[0] > 3600: asks.popleft()
        if len(asks) >= 60: return {'problem': 'That was asked very often. Try again in an hour.'}
        asks.append(now)
    try:
        with urllib.request.build_opener(Stay).open(urllib.request.Request(url, headers={'User-Agent': 'MayaOS'}), timeout=20) as r: d = json.loads(r.read(400_000))
        num = lambda v: v if type(v) in (int, float) or isinstance(v, str) and len(v) < 40 else None
        if do == 'places': out = {'places': [{'name': str(p.get('name'))[:80], 'region': str(p.get('admin1') or '')[:80], 'country': str(p.get('country') or '')[:80], 'lat': round(float(p['latitude']), 2), 'lon': round(float(p['longitude']), 2)} for p in (d.get('results') or [])[:8]]}
        else:
            f = {k: num(d.get(k)) for k in ('timezone', 'utc_offset_seconds')}
            for part, names in GIVE.items(): f[part] = {n: num(d[part].get(n)) if part == 'current' else [num(x) for x in (d[part].get(n) or [])[:200]] for n in ['time', *names.split()]}
            out = {'forecast': f, 'at': int(now * 1000)}
    except OSError: return {'problem': 'The weather could not be fetched. Is this computer connected to the internet?'}
    except (ValueError, KeyError, TypeError, AttributeError, RecursionError): return {'problem': 'The weather service gave no answer that can be read.'}
    with gate: known[url] = (now, out)
    return out
