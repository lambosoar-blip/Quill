"""For Easel (../apps/easel): the letters that designs use, and answers that arrive word by word."""
import base64, hashlib, json, os, pathlib, re, urllib.request
CACHE = pathlib.Path.home() / '.cache/maya-letters'
# Google gives the small modern files, cut to one alphabet, only to a browser that it knows: the one on this stick
AGENT = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0'
def get(url, most):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': AGENT}), timeout=20) as r: return r.read(most)
def letters(url):
    """The style sheet of Google Fonts with the letters inside it, so that a design needs no internet itself. '' when it can't be had."""
    if not re.fullmatch(r'https://fonts\.googleapis\.com/css\?display=swap&family=[\w+:,%.-]+(&text=[\w%.-]+)?', url): return ''
    p = CACHE / (hashlib.sha256(url.encode()).hexdigest()[:32] + '.css')
    try: return p.read_text()
    except OSError: pass
    out, had = [], {}
    try:
        for name, rule in re.findall(r'(?:/\* ([\w-]+) \*/\s*)?(@font-face \{.*?\})', get(url, 2_000_000).decode(), re.S):
            if name not in ('latin', 'latin-ext', ''): continue
            u = re.search(r'url\((https://fonts\.gstatic\.com/[\w./?=&-]+)\)', rule)
            if not u: continue
            if u[1] not in had: had[u[1]] = base64.b64encode(get(u[1], 1_000_000)).decode()
            out.append(rule.replace(u[0], 'url(data:font/woff2;base64,' + had[u[1]] + ')'))
    except (OSError, ValueError) as e: print('letters:', e); return ''
    text = '\n'.join(out)
    if text:
        CACHE.mkdir(parents=True, exist_ok=True); p.write_text(text)
        for old in sorted(CACHE.glob('*.css'), key=lambda f: f.stat().st_mtime)[:-40]: old.unlink(missing_ok=True)
    return text

def spoken(url, body):
    """The same question, asked so that the answer comes while it is written: (address, body)."""
    if ':generateContent' in url: return url.replace(':generateContent', ':streamGenerateContent') + '?alt=sse', body
    return url, json.dumps({**json.loads(body), 'stream': True})
class Answer:
    """Puts the pieces together again to the one answer that brain.js and haiku.js know."""
    def __init__(self, url): self.google = ':streamGenerateContent' in url; self.text = ''; self.usage = {}; self.end = ''; self.odd = None; self.block = None
    def take(self, line):
        """One line of what arrives; gives back the new words."""
        if not line.startswith('data:'): return ''
        try: d = json.loads(line[5:])
        except ValueError: return ''
        new = ''
        if self.google:
            c = (d.get('candidates') or [{}])[0]; self.usage = d.get('usageMetadata') or self.usage; self.end = c.get('finishReason') or self.end; self.block = d.get('promptFeedback') or self.block
            if 'error' in d: self.odd = d
            new = ''.join(p.get('text', '') for p in (c.get('content') or {}).get('parts') or [] if not p.get('thought'))
        else:
            k = d.get('type')
            if k == 'message_start': self.usage.update(d['message'].get('usage') or {})
            elif k == 'content_block_delta': new = d['delta'].get('text', '') if d['delta'].get('type') == 'text_delta' else ''
            elif k == 'message_delta': self.end = d['delta'].get('stop_reason') or self.end; self.usage.update({a: b for a, b in (d.get('usage') or {}).items() if b is not None})
            elif k == 'error': self.odd = d
        self.text += new; return new
    def whole(self):
        """(status, text) as if it had come in one go."""
        if self.odd: return self.odd['error'].get('code', 500) if self.google else 529 if self.odd['error'].get('type') == 'overloaded_error' else 500, json.dumps(self.odd)
        if self.google: return 200, json.dumps({'candidates': [{'content': {'role': 'model', 'parts': [{'text': self.text}] if self.text else []}, 'finishReason': self.end}], 'usageMetadata': self.usage, **({'promptFeedback': self.block} if self.block else {})})
        return 200, json.dumps({'content': [{'type': 'text', 'text': self.text}] if self.text else [], 'stop_reason': self.end or 'end_turn', 'usage': self.usage})
