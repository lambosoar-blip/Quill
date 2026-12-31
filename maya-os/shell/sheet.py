#!/usr/bin/python3
"""Reads a spreadsheet for the viewer beside Maya: sheet.py <file>. Out comes JSON: the sheets, and in them the words of each cell as the
program that saved it would show them. Nothing is worked out again and no macro ever runs; charts and colours are left out.
It is a program of its own, with little memory and time, because the file may come from anywhere and be made to do harm."""
import datetime, decimal, json, math, re, resource, sys, zipfile
from xml.etree import ElementTree
ROWS, COLUMNS, CELLS, LONG = 20000, 256, 600000, 2000       # what is shown at most: of a sheet, of a row, in all, of one cell

# ---------------------------------------------------------------- how a number is written
BUILT = {1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'dd/mm/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm',
         21: 'h:mm:ss', 22: 'dd/mm/yyyy h:mm', 37: '#,##0;(#,##0)', 38: '#,##0;(#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;(#,##0.00)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@'}
def general(x):
    if x == int(x) and abs(x) < 1e15: return str(int(x))
    return f'{x:.10g}'.replace('e', 'E')
def pieces(code):
    """The parts of a format between its semicolons, without the colours; each a list of (kind, text)."""
    out = [[]]; i = 0
    while i < len(code):
        c = code[i]
        if c == '"': j = code.find('"', i + 1); j = len(code) if j < 0 else j; out[-1].append(('text', code[i + 1:j])); i = j + 1; continue
        if c == '\\': out[-1].append(('text', code[i + 1:i + 2])); i += 2; continue
        if c == '_': i += 2; out[-1].append(('text', ' ')); continue
        if c == '*': i += 2; continue
        if c == '[':
            j = code.find(']', i); w = code[i + 1:j] if j > 0 else ''
            if re.fullmatch(r'h+|m+|s+', w, re.I): out[-1].append(('all', w.lower()))
            elif w.startswith('$'): out[-1].append(('text', w[1:].split('-')[0]))
            i = j + 1 if j > 0 else i + 1; continue
        if c == ';': out.append([]); i += 1; continue
        m = re.match(r'AM/PM|A/P|y+|m+|d+|h+|s+(\.0+)?', code[i:], re.I)
        if m: out[-1].append(('time', m[0])); i += len(m[0]); continue
        out[-1].append(('sign', c)); i += 1
    return out
def moment(x, part, base):
    if x < 0 or x > 2958466: return None
    whole = x
    if base == 1904: x += 1462
    elif x < 60: x += 1      # Excel counts a 29 February 1900 that never was
    half = any(k == 'time' and w.upper() in ('AM/PM', 'A/P') for k, w in part)
    exact = any(k == 'time' and '.' in w for k, w in part); t = datetime.datetime(1899, 12, 30) + datetime.timedelta(milliseconds=round(x * 86400000) if exact else round(x * 86400) * 1000); out = ''; seen = [w.lower() if k in ('time', 'all') else '' for k, w in part]
    for i, (k, w) in enumerate(part):
        l = w.lower()
        if k == 'all': n = {'h': whole * 24, 'm': whole * 1440, 's': whole * 86400}[l[0]]; out += str(int(n + 1e-9)).zfill(len(l)); continue
        if k != 'time': out += w; continue
        if l in ('am/pm', 'a/p'): out += t.strftime('%p') if len(l) > 3 else t.strftime('%p')[0]
        elif l[0] == 'y': out += t.strftime('%Y') if len(l) > 2 else t.strftime('%y')
        elif l[0] == 'd': out += str(t.day).zfill(len(l)) if len(l) < 3 else t.strftime('%a' if len(l) == 3 else '%A')
        elif l[0] == 'h': h = (t.hour % 12 or 12) if half else t.hour; out += str(h).zfill(len(l))
        elif l[0] == 's': out += str(t.second).zfill(min(2, len(l.split('.')[0]))) + (f'.{t.microsecond:06d}'[:len(l.split(".")[1]) + 1] if '.' in l else '')
        else:   # minutes after hours or before seconds, months otherwise
            before = next((s for s in reversed(seen[:i]) if s), ''); after = next((s for s in seen[i + 1:] if s), '')
            if before[:1] == 'h' or after[:1] == 's': out += str(t.minute).zfill(len(l))
            else: out += str(t.month).zfill(len(l)) if len(l) < 3 else t.strftime('%b' if len(l) == 3 else '%B')
    return out
def written(x, code, base=1900):
    """A number as the format says; plainly when the format is one we don't know."""
    try:
        if not code or code.lower() == 'general' or not math.isfinite(x): return general(x)
        parts = pieces(code); p = parts[0]; minus = x < 0
        if len(parts) > 1 and x < 0: p = parts[1]; x = -x; minus = False
        elif len(parts) > 2 and x == 0: p = parts[2]
        if any(k in ('time', 'all') for k, _ in p): return moment(-x if minus else x, p, base) if not minus else general(x)
        s = ''.join(w for k, w in p if k == 'sign')
        if '@' in s or 'General' in ''.join(w for _, w in p): return general(-x if minus and x > 0 else x)
        if '/' in s: return general(x)
        spots = [i for i, (k, w) in enumerate(p) if k == 'sign' and w in '0#?.,' and (w in '0#?' or any(kk == 'sign' and ww in '0#?' for kk, ww in p[i + 1:i + 2] + p[max(0, i - 1):i]))]
        if not spots: return ''.join(w for _, w in p)
        a, b = spots[0], spots[-1]; mask = ''.join(w for k, w in p[a:b + 1] if k == 'sign' and w in '0#?.,'); x = abs(x) * 100 ** s.count('%')
        while mask.endswith(','): mask = mask[:-1]; x /= 1000
        whole, _, rest = mask.partition('.'); e = re.search(r'E[+-]?(0+)', s, re.I)
        if e:
            mant = len(re.search(r'\.?([0#?]*)E', s, re.I)[1]) if '.' in s.upper().split('E')[0] else 0; t = f'{x:.{mant}E}'; m, n = t.split('E'); return ('-' if minus else '') + f'{m}E{n[0]}{n[1:].lstrip("0").zfill(len(e[1]))}'
        most = len(rest.replace(',', '')); least = rest.count('0'); d = f"{decimal.Decimal(f'{x:.15g}').quantize(decimal.Decimal(1).scaleb(-most), decimal.ROUND_HALF_UP):f}"; n, _, f = d.partition('.')
        while len(f) > least and f.endswith('0'): f = f[:-1]
        n = n.zfill(whole.count('0')) if whole.count('0') else n.lstrip('0')
        if ',' in whole: n = re.sub(r'(?<=\d)(?=(\d{3})+$)', ',', n)
        num = n + ('.' + f if f or rest and least == 0 and f else ''); zero = not re.search('[1-9]', num)
        def words(l): return ''.join(w for k, w in l if k == 'text' or w not in '0#?.,')
        return ('-' if minus and not zero else '') + words(p[:a]) + num + words(p[b + 1:])
    except (ValueError, OverflowError, KeyError, IndexError, decimal.InvalidOperation): return general(x)

# ---------------------------------------------------------------- the files
left = CELLS
def spend(n):
    global left; left -= n; return left > 0
def cut(t): t = str(t); return t if len(t) <= LONG else t[:LONG] + '\u2026'
def tag(e): return e.tag.rsplit('}', 1)[-1]
def column(ref): n = 0; [n := n * 26 + ord(c) - 64 for c in re.match(r'[A-Z]*', ref)[0]]; return n - 1
def part(z, name):
    i = z.getinfo(name)
    if i.file_size > 400_000_000: raise ValueError('too large')
    return z.open(i)
def xlsx(path):
    z = zipfile.ZipFile(path); names = {n.lower(): n for n in z.namelist()}; rel = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
    def at(n): return names.get(n.lower().lstrip('/'))
    main = 'xl/workbook.xml'
    for r in ElementTree.parse(part(z, at('_rels/.rels'))).getroot() if at('_rels/.rels') else []:
        if r.get('Type', '').endswith('/officeDocument'): main = r.get('Target').lstrip('/')
    base = main.rsplit('/', 1)[0] + '/' if '/' in main else ''; links = {}
    for r in ElementTree.parse(part(z, at(f'{base}_rels/{main.rsplit("/", 1)[-1]}.rels'))).getroot(): t = r.get('Target') or ''; links[r.get('Id')] = (r.get('Type', '').rsplit('/', 1)[-1], t.lstrip('/') if t.startswith('/') else base + t)
    book = ElementTree.parse(part(z, at(main))).getroot(); sheets, year = [], 1900
    for e in book.iter():
        if tag(e) == 'workbookPr' and e.get('date1904') in ('1', 'true'): year = 1904
        if tag(e) == 'sheet' and e.get('state', 'visible') == 'visible' and links.get(e.get(rel), ('',))[0] == 'worksheet': sheets.append((e.get('name'), links[e.get(rel)][1]))
    words, codes, bold = [], [], []
    for kind, where in links.values():
        if kind == 'sharedStrings' and at(where):
            for _, e in ElementTree.iterparse(part(z, at(where))):
                if tag(e) == 'si': words.append(cut(''.join(t.text or '' for r in e for t in ([r] if tag(r) == 't' else r if tag(r) == 'r' else []) if tag(t) == 't'))); e.clear()
        if kind == 'styles' and at(where):
            s = ElementTree.parse(part(z, at(where))).getroot(); own = {}; fonts = []
            for e in s.iter():
                if tag(e) == 'numFmt': own[int(e.get('numFmtId'))] = e.get('formatCode')
                if tag(e) == 'fonts': fonts = [any(tag(b) == 'b' and b.get('val') not in ('0', 'false') for b in f) for f in e]
            for e in s:
                if tag(e) == 'cellXfs': codes = [own.get(int(x.get('numFmtId') or 0), BUILT.get(int(x.get('numFmtId') or 0), '')) for x in e]; bold = [bool(fonts[int(x.get('fontId') or 0)]) if int(x.get('fontId') or 0) < len(fonts) else False for x in e]
    out = []
    for name, where in sheets[:60]:
        s = {'name': name, 'rows': [], 'wide': {}, 'join': [], 'more': False}; out.append(s); row = -1
        if not at(where) or left <= 0: s['more'] = left <= 0; continue
        for ev, e in ElementTree.iterparse(part(z, at(where)), ('start', 'end')):
            t = tag(e)
            if ev == 'start':
                if t == 'row': row = int(e.get('r') or row + 2) - 1
                continue
            if t == 'col':
                if e.get('width') and int(e.get('min')) <= COLUMNS:
                    for c in range(int(e.get('min')) - 1, min(COLUMNS, int(e.get('max')))): s['wide'][c] = 0 if e.get('hidden') in ('1', 'true') else round(float(e.get('width')), 1)
            elif t == 'mergeCell' and len(s['join']) < 5000:
                m = re.fullmatch(r'([A-Z]+)(\d+):([A-Z]+)(\d+)', e.get('ref') or '')
                if m: s['join'].append([int(m[2]) - 1, column(m[1]), int(m[4]) - int(m[2]) + 1, column(m[3]) - column(m[1]) + 1])
            elif t == 'row':
                if row >= ROWS or left <= 0: s['more'] = True; break
                cells, at_ = [], -1
                for c in e:
                    if tag(c) != 'c': continue
                    at_ = column(c.get('r')) if c.get('r') else at_ + 1
                    if at_ >= COLUMNS: s['more'] = True; break
                    v = next((x.text or '' for x in c if tag(x) == 'v'), None); k = c.get('t', 'n'); f = int(c.get('s') or 0); how = 'n'
                    if k == 'inlineStr': w = cut(''.join(x.text or '' for i in c if tag(i) == 'is' for x in i.iter() if tag(x) == 't')); how = ''
                    elif not v:   # a sum that no program has worked out yet
                        w = next((cut('=' + x.text) for x in c if tag(x) == 'f' and x.text), ''); how = 'f'
                    elif k == 's': w = words[int(v)] if v.isdigit() and int(v) < len(words) else ''; how = ''
                    elif k == 'b': w = 'TRUE' if v == '1' else 'FALSE'; how = 'c'
                    elif k in ('str', 'e'): w = cut(v); how = '' if k == 'str' else 'c'
                    elif k == 'd': w = v.replace('T', ' ')
                    else:
                        try: w = written(float(v), codes[f] if f < len(codes) else '', year)
                        except ValueError: w = cut(v)
                    if w != '': cells.append([at_, w, how + ('b' if f < len(bold) and bold[f] else '')])
                e.clear()
                if cells: spend(len(cells)); s['rows'].append([row, cells])
    return out
def ods(path):
    z = zipfile.ZipFile(path); out = []; s = None; row = 0; name = ''; unseen = set()
    def has(e, n): return next((v for k, v in e.attrib.items() if k.endswith('}' + n)), None)
    for ev, e in ElementTree.iterparse(part(z, 'content.xml'), ('start', 'end')):
        t = tag(e)
        if ev == 'start':
            if t == 'style': name = has(e, 'name')
            if t == 'table-properties' and has(e, 'display') == 'false': unseen.add(name)
            if t == 'table': s = {'name': has(e, 'name'), 'rows': [], 'wide': {}, 'join': [], 'more': False}; row = 0; s if has(e, 'style-name') in unseen else out.append(s)
            continue
        if t != 'table-row' or s is None: continue
        again = int(has(e, 'number-rows-repeated') or 1); cells, c = [], 0
        for x in e:
            if tag(x) not in ('table-cell', 'covered-table-cell'): continue
            n = int(has(x, 'number-columns-repeated') or 1); w = cut('\n'.join(''.join(p.itertext()) for p in x if tag(p) == 'p')); k = has(x, 'value-type'); a, b = int(has(x, 'number-rows-spanned') or 1), int(has(x, 'number-columns-spanned') or 1)
            if (a > 1 or b > 1) and c < COLUMNS: s['join'].append([row, c, a, b])
            if w: cells += [[c + i, w, 'n' if k in ('float', 'percentage', 'currency', 'date', 'time') else ''] for i in range(min(n, COLUMNS - c))]
            c += n
        if cells:
            for i in range(min(again, 1000)):
                if row + i >= ROWS or not spend(len(cells)): s['more'] = True; break
                s['rows'].append([row + i, cells])
        row += again; e.clear()
    return out[:60]
def xls(path):
    import xlrd
    try: b = xlrd.open_workbook(path, formatting_info=True, on_demand=True)
    except NotImplementedError: b = xlrd.open_workbook(path, on_demand=True)
    out = []; year = 1904 if b.datemode else 1900
    for n in range(min(b.nsheets, 60)):
        h = b.sheet_by_index(n)
        if h.visibility: continue
        s = {'name': h.name, 'rows': [], 'wide': {c: 0 if i.hidden else round(i.width / 256, 1) for c, i in h.colinfo_map.items() if c < COLUMNS}, 'join': [[a, c, z - a, d - c] for a, z, c, d in h.merged_cells], 'more': h.nrows > ROWS or h.ncols > COLUMNS}; out.append(s)
        for r in range(min(h.nrows, ROWS)):
            cells = []
            for c in range(min(h.row_len(r), COLUMNS)):
                x = h.cell(r, c); k = x.ctype
                if k in (0, 6): continue
                f = b.xf_list[x.xf_index] if x.xf_index is not None and b.xf_list else None; code = b.format_map[f.format_key].format_str if f and f.format_key in b.format_map else ('dd/mm/yyyy' if k == 3 else '')
                w, how = (cut(x.value), '') if k == 1 else (('FALSE', 'TRUE')[bool(x.value)], 'c') if k == 4 else (xlrd.error_text_from_code.get(x.value, '#?'), 'c') if k == 5 else (written(x.value, code, year), 'n')
                if w != '': cells.append([c, w, how + ('b' if f and b.font_list[f.font_index].bold else '')])
            if cells:
                if not spend(len(cells)): s['more'] = True; break
                s['rows'].append([r, cells])
        b.unload_sheet(n)
    return out
def read(path):
    with open(path, 'rb') as f: head = f.read(8)
    if head[:2] == b'PK':
        with zipfile.ZipFile(path) as z: names = z.namelist()
        if 'content.xml' in names: return ods(path)
        if any(n.lower().endswith('.bin') and 'worksheets/' in n.lower() for n in names): raise ValueError('xlsb')
        return xlsx(path)
    if head == b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1':
        with open(path, 'rb') as f:
            if 'EncryptedPackage'.encode('utf-16-le') in f.read(8_000_000): raise PermissionError
        return xls(path)
    raise ValueError('kind')
if __name__ == '__main__':
    resource.setrlimit(resource.RLIMIT_DATA, (900 << 20,) * 2); resource.setrlimit(resource.RLIMIT_CPU, (90, 95)); resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
    try: out = {'sheets': read(sys.argv[1])}
    except PermissionError: out = {'problem': 'This spreadsheet is closed with a password, so it can\u2019t be shown here.'}
    except MemoryError: out = {'problem': 'This spreadsheet is too large to show here.'}
    except Exception as e:
        print(repr(e), file=sys.stderr); w = str(e).lower()
        out = {'problem': 'This spreadsheet is closed with a password, so it can\u2019t be shown here.' if 'encrypt' in w else 'This kind of Excel file (.xlsb) can\u2019t be shown here.' if w == 'xlsb' else 'This spreadsheet is too large to show here.' if w == 'too large' else 'This file is damaged, or is not a spreadsheet.'}
    sys.stdout.write(json.dumps(out, ensure_ascii=False))
