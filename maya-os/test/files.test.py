#!/usr/bin/python3
"""python3 test/files.test.py: spreadsheets, ZIP files, the closed box for scripts, and what is asked of Google Drive (test/google.js, on
port 8791). In a folder of its own; the parts of Maya that need a screen are not loaded."""
import importlib, json, os, pathlib, shutil, subprocess, sys, tempfile, time, types, urllib.request, zipfile
here = pathlib.Path(__file__).resolve().parent; shell = here.parent / 'shell'; sys.path.insert(0, str(shell)); sys.dont_write_bytecode = True
home = pathlib.Path(tempfile.mkdtemp(prefix='maya-test-')).resolve(); G = 'http://127.0.0.1:8791'
os.environ.update(MAYA_FILES=str(home), MAYA_GOOGLE=G, XDG_CONFIG_HOME=str(home / '.config')); [(home / d).mkdir() for d in ('Documents', 'Downloads', 'Media', 'Maya', '.config', '.config/maya')]
gi = types.ModuleType('gi'); gi.repository = types.ModuleType('gi.repository'); gi.repository.Gio = gi.repository.GLib = types.SimpleNamespace(); gi.require_version = lambda *a: None; sys.modules.update({'gi': gi, 'gi.repository': gi.repository})
import hands, drive, papers, media, sheet
def inside(p): p = (home / str(p).lstrip('/')).resolve(); return p if p == home or home in p.parents else home
def free(p, folder=False):
    n, q = 2, p; stem, end = (p.name, '') if folder else (p.stem, p.suffix)
    while q.exists(): q = p.with_name(f'{stem} {n}{end}'); n += 1
    return q
m = types.SimpleNamespace(HOME=home, HERS=home / 'Maya', inside=inside, free_name=free, keep=lambda p, t, born=False: (p.parent.mkdir(parents=True, exist_ok=True), p.write_text(t)), kind_of=lambda p: 'text', SOUNDS={'.mp3'}, FILMS={'.mp4'}, Maya=types.SimpleNamespace(me=types.SimpleNamespace(later=lambda *a: None)))
hands.m = drive.m = papers.m = media.m = m; drive.tell = lambda *a: None
good = 0
def same(a, b, what=''):
    global good
    assert a == b, f'{what}: {a!r} instead of {b!r}'; good += 1

# numbers, as Excel writes them
for x, code, want in [(1234.5, '#,##0.00', '1,234.50'), (-1234.5, '#,##0.00;[Red](#,##0.00)', '(1,234.50)'), (0.075, '0.0%', '7.5%'), (46023, 'd mmm yyyy', '1 Jan 2026'), (46023.5, 'yyyy-mm-dd hh:mm', '2026-01-01 12:00'), (1.5, '[h]:mm', '36:00'),
                      (1200000, '#,##0.00 "Ar"', '1,200,000.00 Ar'), (12345, '0.00E+00', '1.23E+04'), (2.5, '0', '3'), (7, '000', '007'), (0.1 + 0.2, 'General', '0.3'), (1e21, 'General', '1E+21')]:
    r = sheet.written(x, code); same(r if isinstance(r, str) else r[0], want, code)

# a spreadsheet, and files that only say they are one
S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'; R = 'http://schemas.openxmlformats.org'
def book(p, rows, head=''):
    with zipfile.ZipFile(p, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('xl/workbook.xml', f'<workbook {S} xmlns:r="{R}/officeDocument/2006/relationships"><sheets><sheet name="One" sheetId="1" r:id="r1"/></sheets></workbook>')
        z.writestr('xl/_rels/workbook.xml.rels', f'<Relationships xmlns="{R}/package/2006/relationships"><Relationship Id="r1" Type="{R}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'); z.writestr('xl/worksheets/sheet1.xml', f'{head}<worksheet {S}><sheetData>{rows}</sheetData></worksheet>')
D = home / 'Documents'
book(D / 'a.xlsx', '<row r="1"><c r="A1" t="inlineStr"><is><t>&lt;b&gt;Rent</t></is></c><c r="B1"><v>5</v></c></row><row r="3"><c r="A3"><f>SUM(B1:B1)</f></c></row>')
r = papers.sheet('Documents/a.xlsx'); same(r['sheets'][0]['name'], 'One'); same(r['sheets'][0]['rows'][0][1][0][1], '<b>Rent'); same(r['sheets'][0]['rows'][0][1][1][1], '5'); same(r['sheets'][0]['rows'][1][0], 2)
L = ''.join(f'<!ENTITY e{n} "{f"&e{n - 1};" * 10 if n else "aaaaaaaaaa"}">' for n in range(10)); cell = '<row r="1"><c r="A1" t="inlineStr"><is><t>%s</t></is></c></row>'
book(D / 'bomb.xlsx', cell % '&e9;', f'<!DOCTYPE x [{L}]>'); (D / 'secret.txt').write_text('secret'); book(D / 'file.xlsx', cell % '&f;', f'<!DOCTYPE x [<!ENTITY f SYSTEM "file://{D}/secret.txt">]>'); same('secret' in json.dumps(papers.sheet('Documents/file.xlsx')), False, 'a file from outside')
same('problem' in papers.sheet('Documents/bomb.xlsx'), True, 'entities')
(D / 'junk.xls').write_bytes(b'\xd0\xcf\x11\xe0' + b'x' * 4000); same('problem' in papers.sheet('Documents/junk.xls'), True); same('problem' in papers.sheet('../../etc/passwd'), True)

# ZIP files stay in their folder
with zipfile.ZipFile(D / 'evil.zip', 'w') as z:
    for n in ('../../out.txt', '/etc/out', '..\\out', 'ok.txt', 'ok.txt', '__MACOSX/._x'): z.writestr(n, n)
    i = zipfile.ZipInfo('link'); i.external_attr = 0o120777 << 16; z.writestr(i, '/etc/passwd')
same(papers.look_in('Documents/evil.zip')['count'], 6); r = papers.unpack('Documents/evil.zip'); same(r, {'path': 'Documents/evil', 'skipped': 4}); same(sorted(p.name for p in (D / 'evil').iterdir()), ['ok 2.txt', 'ok.txt']); same((home / 'out.txt').exists() or (home.parent / 'out.txt').exists(), False)
same(papers.unpack('Documents/evil.zip')['path'], 'Documents/evil 2', 'never over what is there'); same('problem' in papers.look_in('Documents/junk.xls'), True)
same(papers.write_script('../x.exe', 'print(1)')['path'].startswith('Documents/Scripts/'), True)

# the closed box
if shutil.which('bwrap') and subprocess.run(['bwrap', '--unshare-all', '--ro-bind', '/', '/', 'true'], capture_output=True).returncode == 0:
    C = D / 'Code'; C.mkdir(); (D / 'private.txt').write_text('secret'); (C / 'link').symlink_to(D / 'private.txt')
    (C / 'try.py').write_text('''import os, socket
def t(f):
    try: return bool(f() or 1)
    except Exception: return False
print([t(f) for f in (lambda: os.listdir('.'), lambda: open('../private.txt'), lambda: open('link'), lambda: open('made', 'w'), lambda: socket.create_connection(('127.0.0.1', 8791), 2), lambda: socket.socket(socket.AF_UNIX), lambda: os.listdir('/run'))])
''')
    def box(*on): return json.loads(subprocess.run([sys.executable, str(shell / 'box.py'), str(C / 'try.py'), *on, '--here'], capture_output=True, text=True, timeout=60).stdout.lower())
else: C = None; print('no bwrap here: the box was not tried')

# Google Drive: the only thing ever deleted there is the copy that was just made for a PDF
log = home / 'google.log'; g = subprocess.Popen(['node', str(here / 'google.js'), '8791', str(log)]); time.sleep(1.2)
def put(s): urllib.request.urlopen(f'{G}/set?{s}').read()
def deleted(): return [x['url'] for x in map(json.loads, log.read_text().splitlines()) if x['m'] not in ('GET', 'POST', 'PUT')]
try:
    if C: same(box('net', 'write'), [True, False, False, True, True, False, False], 'with both switches'); (C / 'made').unlink(); same(box(), [True, False, False, False, False, False, False], 'closed')
    (home / '.config/maya/drive.json').write_text(json.dumps({'id': 'x', 'secret': 'GOCSPX-test_secret', 'refresh': 'long1'})); (D / 'Talk.pptx').write_bytes(b'PK slides')
    r = drive.slides('Documents/Talk.pptx'); same(r, {'pdf': 'Documents/Talk.pdf', 'left': ''}); d = deleted(); same(len(d), 1); same(d[0].startswith('/drive/v3/files/n'), True); same(drive.slides_known('Documents/Talk.pptx'), {'pdf': 'Documents/Talk.pdf'})
    put('nodelete=1'); r = drive.slides('Documents/Talk.pptx'); same('From Maya' in r['left'] and 'Talk' in r['left'], True, 'where the copy is'); put('nodelete=0&big=1'); r = drive.slides('Documents/Talk.pptx'); same('10 MB' in r['problem'], True); same(len(deleted()), 3); put('big=0')
    a = drive.fetch('g1'); same(a['path'], 'Downloads/Plan for the summer.docx'); same(drive.origin(a['path'])['fresh'], True); (D / 'Mine.docx').write_bytes(b'PK mine'); drive.kept_as(a['path'], 'Documents/Mine.docx'); same((home / a['path']).exists(), False); same(drive.origin('Documents/Mine.docx')['fresh'], False)
    same(drive.fetch('g1')['ask'], True); same(drive.fetch('g1', 'fresh')['path'], a['path']); same(drive.fetch('g1', 'mine')['path'], 'Documents/Mine.docx'); same((D / 'Mine.docx').read_bytes(), b'PK mine', 'their own copy'); same(drive.fetch('g1')['ask'], True)
    r = drive.send(['Documents/Mine.docx'], True); same(r['link'].startswith('https://docs.google.com/document/d/n'), True); same(len(deleted()), 3, 'nothing else was ever deleted')
finally: g.kill(); shutil.rmtree(home, ignore_errors=True)
print(good, 'checks, all good')
