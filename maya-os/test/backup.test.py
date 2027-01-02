"""The backup, against the pretend Google: what goes there and that it is locked, that only what changed goes again, a line that breaks off,
what is tidied and what never, bringing things back one by one, and a new stick that begins from it. python3 backup.test.py"""
import json, os, pathlib, shutil, subprocess, sys, time, urllib.request, base64
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from lab import Lab
PORT = 8791; G = f'http://127.0.0.1:{PORT}'; T = pathlib.Path('/tmp/backup'); shutil.rmtree(T, ignore_errors=True); T.mkdir()
def get(p): return json.loads(urllib.request.urlopen(G + p, timeout=10).read())
g = subprocess.Popen(['node', str(pathlib.Path(__file__).with_name('google.js')), str(PORT), str(T / 'google.log')]); time.sleep(.8)
def ok(w, x): print(('ok   ' if x else 'FAIL ') + w, flush=True); bad.append(w) if not x else None
bad = []
try:
    h = T / 'home'; (h / 'Documents/Letters').mkdir(parents=True); (h / 'Downloads').mkdir(); (h / 'Maya').mkdir(); (h / 'Pictures').mkdir()
    (h / 'Documents/Letters/To the bank.txt').write_text('SECRETWORD about the bank\n' * 40); (h / 'Documents/Poem.md').write_text('# Sea\nblue'); (h / 'Documents/Table.xlsx').write_bytes(b'PK-not-a-text'); (h / 'Downloads/Film.txt').write_text('downloaded'); (h / 'Pictures/Cat.png').write_bytes(b'\x89PNG' + os.urandom(3000)); (h / 'Documents/Large.docx').write_bytes(os.urandom(5_000_000))
    (h / 'Maya/stickies.json').write_text(json.dumps([{'id': 'aaaa', 'text': 'milk', 'colour': 1, 'at': 5, 'made': 5}, {'id': 'bbbb', 'text': 'bread', 'colour': 2, 'at': 4, 'made': 4}])); (h / 'Maya/contacts.json').write_text(json.dumps({'format': 1, 'people': [{'id': 'c1', 'name': 'Ada Byron', 'phones': ['123'], 'emails': []}, {'id': 'c2', 'name': 'Bo Li', 'phones': [], 'emails': ['bo@example.com']}], 'gone': []}))
    os.utime(h / 'Documents/Poem.md', (1_700_000_000, 1_700_000_000))
    env = dict(MAYA_GOOGLE=G, MAYA_BACKUP_AGE='0', MAYA_BACKUP_WAIT='999999')
    L = Lab(h, **env); js = L.js
    hand = lambda n, a=None: js(f'return await new Promise(d => OS.hand({json.dumps(n)}, {json.dumps(a or {})}, d))', 120)
    ok('off at first', hand('backupState')['on'] is False); ok('refuses without Drive', 'not connected' in hand('backupOn', {'word': 'four calm river stones'}))
    hand('driveKey', {'text': '1-x.apps.googleusercontent.com "client_secret":"GOCSPX-test_secret"'})
    js("window.w = ''; OS.hand('driveConnect', {}, r => { window.w = r === '' ? 'yes' : r })"); L.until('sign-in page', lambda: L.webs); urllib.request.urlopen(L.webs[-1]).read(); L.until('connected', "return w === 'yes'")
    ok('a weak password is refused', 'at least 10' in hand('backupOn', {'word': '123456789012'}))
    L.js("Maya.go('settings')"); L.js("document.querySelector('[data-view=settings]').click()"); time.sleep(.6); L.js("document.getElementById('s-backup').scrollIntoView()"); L.shot(T / 'settings-off.png')
    a, b = L.js("const f = document.querySelectorAll('#s-backup input'); f[0].value = f[1].value = 'four calm river stones'; [...document.querySelectorAll('#s-backup .button')].filter(b => /Switch the backup on/.test(b.textContent))[0].click(); return [1, 1]")
    done = lambda: L.until('a backup', lambda: (lambda s: s['done'] and s['now']['state'] == '' and s)(hand('backupState')), 90); s = done()
    d = get('/dump?data=1'); own = [f for f in d if (f.get('properties') or {}).get('maya') == 'backup']; pieces = [f for f in own if f['properties']['kind'] == 'piece']; blob = b''.join(base64.b64decode(f['data']) for f in own if f.get('data'))
    ok(f'the first one is there: {s["files"]} files, {len(pieces)} pieces', s['files'] >= 6 and len(pieces) == s['files'] or len(pieces) >= 5)
    ok('nothing can be read in it', b'SECRETWORD' not in blob and b'milk' not in blob and b'Ada' not in blob and not any('bank' in f['name'] for f in own) and b'AIzaTEST' not in blob)
    L.js("document.getElementById('s-backup').scrollIntoView()"); L.shot(T / 'settings-on.png')
    sets = hand('backupSets')['list']; day = sets[0]['days'][0]; q = dict(folder=sets[0]['folder'], id=day[1], name=day[3]); inside = [f['path'] for f in hand('backupLook', q)['texts']]
    ok('texts yes; spreadsheets, downloads and pictures no', set(inside) == {'Documents/Letters/To the bank.txt', 'Documents/Poem.md', 'Documents/Large.docx'})
    # only what changed
    n = len(pieces); (h / 'Documents/Poem.md').write_text('# Sea\nblue and green'); ok('a picture can be chosen', hand('backupChoose', {'paths': ['Pictures/Cat.png']})['done'] == ['Pictures/Cat.png'])
    before = hand('backupState')['done']; log0 = (T / 'google.log').read_text().count('/upload/'); hand('backupNow'); L.until('the second', lambda: (lambda s: s['done'] > before and s['now']['state'] == '')(hand('backupState')), 60); ups = (T / 'google.log').read_text().count('/upload/') - log0
    ok(f'only what changed goes again ({ups} sent)', ups <= 6); d = get('/dump'); ok('the picture is in it, and one list a day stays', sum(f['name'].startswith('list ') for f in d) == 1 and 'Pictures/Cat.png' in [x['path'] for x in (lambda z: hand('backupLook', dict(folder=z['folder'], id=z['days'][0][1], name=z['days'][0][3]))['texts'])(hand('backupSets')['list'][0])])
    pieces2 = [f for f in d if (f.get('properties') or {}).get('kind') == 'piece']; ok('what no list needs is tidied away', len(pieces2) <= n + 2)
    others = [f['id'] for f in d if not (f.get('properties') or {}).get('maya')]; ok('nothing else in the Drive is touched', len(others) == 12)
    # the line breaks off in the middle, and it goes on
    for i in range(12): (h / f'Documents/New {i}.txt').write_text(f'text {i} ' * 50)
    get('/set?ups=0&after=5'); before = hand('backupState')['done']; hand('backupNow'); L.until('it waits', lambda: hand('backupState')['now']['state'] == 'waiting', 40); there = sum(1 for f in get('/dump') if (f.get('properties') or {}).get('kind') == 'piece'); get('/set?down=0'); log0 = (T / 'google.log').read_text().count('"m":"POST","url":"/upload/'); hand('backupNow')
    L.until('it went on', lambda: hand('backupState')['done'] > before, 60); ok('after a broken line it goes on, without sending again what had arrived', (T / 'google.log').read_text().count('"m":"POST","url":"/upload/') - log0 <= 12 - 4 + 4)
    # seven days
    names = lambda: sorted(f['name'][5:15] for f in get('/dump') if f['name'].startswith('list '))
    py = lambda day: L.ask(py=day) if False else None
    import datetime
    L.close(); os.environ['PYTHONDONTWRITEBYTECODE'] = '1'
    probe = T / 'days.py'; probe.write_text(f'''import sys, types, pathlib, json, os
sys.path.insert(0, sys.argv[1]); import maya, backup, datetime, time
m = backup.m = maya.drive.m = maya.hands.m = maya.papers.m = maya.step.m = maya.media.m = maya
backup.tell = maya.drive.tell = lambda *a: None
for i in range(9):
    d = (datetime.date.today() - datetime.timedelta(days=12 - i)).isoformat(); backup.today = lambda: d
    import urllib.request; urllib.request.urlopen('{G}/set?date=' + d).read(); (maya.HOME / 'Documents/Diary.txt').write_text('day ' + d); backup.round_()
urllib.request.urlopen('{G}/set?date=').read()
''')
    subprocess.run(['/usr/bin/python3.12', str(probe), str(pathlib.Path.home() / 'w/work/payload/maya')], env={**os.environ, 'MAYA_FILES': str(h), 'XDG_CONFIG_HOME': str(h / '.config'), **env}, check=True, timeout=200)
    ok('seven days stay, the newest', len(names()) == 7 and names()[-1] == datetime.date.today().isoformat() or print(names()))
    L = Lab(h, **env); hand = lambda n, a=None: L.js(f'return await new Promise(d => OS.hand({json.dumps(n)}, {json.dumps(a or {})}, d))', 120)
    # one by one
    z = hand('backupSets')['list'][0]; old = z['days'][-1]; q = dict(folder=z['folder'], id=old[1], name=old[3]); r = hand('backupBring', {**q, 'paths': ['Documents/Diary.txt']})
    ok('a text that has changed since stays, the old one lies beside it', r['done'] and 'from the backup' in r['done'][0] and (h / r['done'][0]).read_text().startswith('day ') and (h / 'Documents/Diary.txt').read_text() != (h / r['done'][0]).read_text())
    (h / 'Documents/Poem.md').unlink(); r = hand('backupBring', {**q, 'paths': ['Documents/Poem.md', 'Documents/Letters/To the bank.txt']}); ok('a lost one is back in its place; one that is the same stays', r['done'] == ['Documents/Poem.md'] and r['same'] == ['Documents/Letters/To the bank.txt'])
    L.js("OS.openApp('notes')"); L.js("OS.stickies.remove('milk'); OS.contacts.open(); OS.contacts.remove('c2')"); L.js("OS.backup.back()"); L.until('the page', "return !!document.querySelector('.back-list .check')"); time.sleep(.4); L.shot(T / 'back.png')
    L.click('.back-rest .link', 'notes that are gone'); L.until('the note', "return OS.stickies.all().includes('milk')"); L.click('.back-rest .link', 'contacts that are gone'); L.until('the contact', "return OS.contacts.list().some(c => c.name === 'Bo Li')"); ok('notes and contacts that are gone come back', L.js("return OS.stickies.all().length") == 2)
    L.js("OS.openApp('docs'); OS.browse('Pictures')"); L.click('#shelf .file', 'Cat.png', 3); ok('the menu of a file', L.js("return [...document.querySelectorAll('.menu button')].some(b => b.textContent === 'Leave out of the backup')")); L.shot(T / 'menu.png')
    keep_ = {p.name: p.read_bytes() for p in (h / 'Maya').iterdir() if p.is_file()}; L.close()
    # a new stick
    h2 = T / 'new'; L = Lab(h2, key=False, **env); hand = lambda n, a=None: L.js(f'return await new Promise(d => OS.hand({json.dumps(n)}, {json.dumps(a or {})}, d))', 120)
    L.js("OS.begin({online: true, words: 'Connected.'})"); time.sleep(.5); L.shot(T / 'begin-key.png'); L.click('#setup-key .link', 'I have a backup'); L.until('the key page', "return !!document.querySelector('#setup-begin .secret')"); L.shot(T / 'begin-1.png')
    L.js("document.querySelector('#setup-begin .secret').value = '1-x.apps.googleusercontent.com \"client_secret\":\"GOCSPX-test_secret\"'; [...document.querySelectorAll('#setup-begin button')].filter(b => b.textContent === 'Save')[0].click()"); L.until('connect', "return [...document.querySelectorAll('#setup-begin button')].some(b => b.textContent === 'Connect')"); L.js("[...document.querySelectorAll('#setup-begin button')].filter(b => b.textContent === 'Connect')[0].click()"); L.until('sign-in page', lambda: L.webs); urllib.request.urlopen(L.webs[-1]).read(); L.until('the days', "return !!document.querySelector('#setup-begin select')", 20); L.shot(T / 'begin-2.png')
    L.click('#setup-begin .button', 'Bring everything back'); L.until('the password', "return !!document.querySelector('#setup-begin [type=password]')"); L.js("document.querySelector('#setup-begin [type=password]').value = 'wrong words here now'; [...document.querySelectorAll('#setup-begin button')].filter(b => b.textContent === 'Open it')[0].click()"); L.until('refused', "return /does not open/.test(document.getElementById('setup-begin').textContent)")
    ok('a wrong password opens nothing', not (h2 / 'Documents/Poem.md').exists()); L.js("document.querySelector('#setup-begin [type=password]').value = 'four calm river stones'; [...document.querySelectorAll('#setup-begin button')].filter(b => b.textContent === 'Open it')[0].click()"); L.until('all back', "return /Everything is back/.test(document.getElementById('setup-begin').textContent)", 60); L.shot(T / 'begin-3.png')
    L.js("[...document.querySelectorAll('#setup-begin button')].filter(b => b.textContent === 'Go on')[0].click()"); time.sleep(3); L.until('Maya', "return !document.getElementById('main').classList.contains('hidden') && OS.stickies"); L.shot(T / 'begin-4.png')
    ok('the new stick has the texts with their dates', (h2 / 'Documents/Letters/To the bank.txt').read_bytes() == (h / 'Documents/Letters/To the bank.txt').read_bytes() and (h2 / 'Documents/Large.docx').read_bytes() == (h / 'Documents/Large.docx').read_bytes() and abs((h2 / 'Documents/Letters/To the bank.txt').stat().st_mtime - (h / 'Documents/Letters/To the bank.txt').stat().st_mtime) < .001)
    ok('the picture that was chosen too', (h2 / 'Pictures/Cat.png').exists()); ok('notes, contacts, name and key', L.js("return OS.stickies.all().length === 2 && OS.contacts.list().length === 2 && JSON.parse(Brain.state()).settings.name === 'Lam'")); ok('no backup of its own yet', hand('backupState')['on'] is False)
    # its own one beside the old
    hand('backupOn', {'word': 'another five words here please'}); L.until('its own', lambda: hand('backupState')['done'], 60); ok('two backups lie side by side', len(hand('backupSets')['list']) == 2 and len([x for x in names() if x]) == 8)
    hand('backupPassword', {'word': 'yet another set of words'}); L.until('the new lock', lambda: sum(f['name'] == 'lock' for f in get('/dump')) == 2 and hand('backupState')['now']['state'] == '', 30); time.sleep(1)
    ok('removing it takes only its own', hand('backupAway') == '' and len(hand('backupSets')['list']) == 1 and len([f for f in get('/dump') if not (f.get('properties') or {}).get('maya')]) == 12)
    L.close()
finally: g.terminate()
print('\nall good' if not bad else f'\n{len(bad)} failed: {bad}'); sys.exit(bool(bad))
