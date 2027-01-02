#!/usr/bin/python3
"""python3 test/mail.test.py: Pli's letters, with a pretend Gmail (test/google.js with gmail.js, on port 8791). Nothing on the internet is asked."""
import base64, email, email.policy, json, os, pathlib, shutil, subprocess, sys, tempfile, time, types, urllib.request
here = pathlib.Path(__file__).resolve().parent; sys.path.insert(0, str(here.parent / 'shell')); sys.dont_write_bytecode = True
home = pathlib.Path(tempfile.mkdtemp(prefix='maya-mail-')).resolve(); G = 'http://127.0.0.1:8791'; log = home / 'google.log'
os.environ.update(MAYA_FILES=str(home), MAYA_GOOGLE=G, XDG_CONFIG_HOME=str(home / '.config')); (home / 'Downloads').mkdir(); (home / '.config/maya').mkdir(parents=True)
gi = types.ModuleType('gi'); gi.repository = types.ModuleType('gi.repository'); gi.repository.Gio = gi.repository.GLib = types.SimpleNamespace(); gi.require_version = lambda *a: None; sys.modules.update({'gi': gi, 'gi.repository': gi.repository})
import hands, drive, mail
class GLib: idle_add = staticmethod(lambda f: f())
def web(u): threading.Thread(target=lambda: urllib.request.urlopen(u).read(), daemon=True).start()
import threading
m = types.SimpleNamespace(HOME=home, HERS=home / 'Maya', GLib=GLib, free_name=lambda p: p if not p.exists() else p.with_name('2 ' + p.name), keep=lambda p, d, b=False: p.write_bytes(d), Maya=types.SimpleNamespace(me=types.SimpleNamespace(do_web=web)))
hands.m = drive.m = mail.m = m; time.sleep = lambda s, real=time.sleep: real(min(s, .05)); good = 0
def same(a, b, what=''):
    global good
    assert a == b, f'{what}: {a!r} instead of {b!r}'; good += 1
def put(s): urllib.request.urlopen(f'{G}/set?{s}').read()
def lines(): return [json.loads(l) for l in log.read_text().splitlines()]
g = subprocess.Popen(['node', str(here / 'google.js'), '8791', str(log)])
try:
    for n in range(60):
        try: put('x=1'); break
        except OSError: time.sleep(9); __import__('threading').Event().wait(.1)
    # switching it on, step by step
    same(mail.state()['key'], False); same('comes first' in mail.connect(), True); d = home / '.config/maya/drive.json'; d.write_text(json.dumps({'id': 'x', 'secret': 'GOCSPX-test_secret', 'refresh': 'long1', 'who': 'sam@example.com'})); before = d.read_text()
    put('mailoff=1'); same(mail.connect(), mail.OFF); same((mail.state()['half'], mail.state()['on']), (True, False)); same(mail.connect(), mail.OFF); same(sum(x.get('url', '').startswith('/auth') for x in lines()), 1, 'Google is asked for the leave once')
    put('mailoff=0'); same(mail.connect(), ''); same((mail.state()['on'], mail.state()['who'], mail.state()['name']), (True, 'sam@example.com', 'Sam Prétend')); same(d.read_text(), before, 'Drive is untouched'); same('gmail.modify&' in next(x['url'] for x in lines() if x.get('url', '').startswith('/auth')), True); same('drive' in next(x['url'] for x in lines() if x.get('url', '').startswith('/auth')).split('scope=')[1].split('&')[0], False)
    same(oct(mail.book().stat().st_mode)[-3:], '600'); same(len(drive.look('')['list']) > 0, True, 'Drive goes on')
    # the list
    r = mail.look(); same(len(r['list']), 40); same(r['list'][0]['subject'], 'Friday, and the chairs'); same(r['list'][0]['fresh'], True); same(len(mail.look('', r['page'])['list']), 25); n = len(lines()); mail.look(); same(len(lines()) - n, 2, 'what is known is not asked again')
    same([x['name'] for x in r['list'] if 'roux' in x['addr']], ['Noémie Roux']); same([x['sent'] for x in mail.look('sent before')['list']], [True])
    by = {x['subject']: x['id'] for x in r['list']}; l = {k: mail.letter(by[k]) for k in ('Friday, and the chairs', 'Your parcel is on hold', 'Third proof of the cover', 'New bank details', 'Re: Café')}
    # what comes out of a hostile letter: only known tags, only known looks, no address that is fetched
    t = json.dumps(l['Your parcel is on hold']['tree']); same([w for w in ('script', 'HACKED', 'position', 'url(', 'iframe', 'form', 'onclick', 'javascript', '3000') if w in t], []); w = l['Your parcel is on hold']; same('HIDDEN' in w['words'], False); same((w['spies'], len(w['far'])), (1, 1))
    for bad in ('<a href=" java\tscript:alert(1)">x</a>', '<a href="data:text/html,x">x</a>', '<a href="file:///home/maya">x</a>', '<img src="file:///etc/passwd">', '<img src="data:image/svg+xml;base64,PHN2Zz4=">', '<div style="background:u\\72l(http://x)">', '<div style="width:calc(100% * 99)">', '<div style="margin-top:-900px">', '<style><b>x</b></style>', '<math><mtext><script>1</script></mtext></math>', '<noscript><p title="</noscript><img src=x onerror=1>">'):
        t = json.dumps(mail.tree(bad).top); same([x for x in ('script', 'data:text', 'file:', 'svg', 'http', 'calc', '900', 'onerror', '"b"') if x in t], [], bad)
    same(mail.tree('<div>' * 5000 + 'deep').n, 5000); same(mail.words(mail.tree('a' * 10 + '<p style="font-size:0">no</p><p>yes</p>').top), 'aaaaaaaaaa\nyes')
    same(l['Re: Café']['words'], 'Déjà vu, à bientôt.'); same(l['New bank details']['reply'][0]['addr'], 'someone@third.example'); same(l['Friday, and the chairs']['tree'][2][-1][0], 'blockquote')
    p = l['Third proof of the cover']; same(list(p['near']), ['logo@k']); same([f['name'] for f in p['files']], ['Cover, proof 3.pdf', 'bashrc'] if [f['name'] for f in p['files']][1] == 'bashrc' else ['Cover, proof 3.pdf', p['files'][1]['name']]); f = mail.file(p['id'], p['files'][1]['n']); same((home / f['path']).parent, home / 'Downloads', 'a file stays in Downloads'); same((home / '.bashrc').exists(), False)
    n = len(lines()); mail.letter(p['id']); same(len(lines()), n, 'an opened letter comes from the shelf'); same(oct(next(mail.shelf().glob('18*.json')).stat().st_mode)[-3:], '600'); same('problem' in mail.letter('../drive'), True)
    same(mail.far(w['id'])['pictures'][0][:15], 'data:image/png;'); same([mail.away(u) for u in ('http://192.168.1.1/x', 'http://localhost/x', 'http://127.0.0.1:9/x', 'file:///etc/passwd', 'http://[::1]/')], [False] * 5, 'nothing in the house')
    same(mail.opened([w['id']]), ''); same(mail.look()['list'][1]['fresh'], False); two = [x['id'] for x in mail.look()['list'][:2]]; same(mail.opened(two, True), ''); same([x['fresh'] for x in mail.look()['list'][:2]], [True, True], 'unread again'); same(mail.opened(two), ''); same([x['fresh'] for x in mail.look()['list'][:2]], [False, False]); same(mail.opened([two[0]], True), ''); same('problem' in mail.look(), False); same(mail.opened(['../x']), 'There is no such letter.'); same(mail.put_away(w['id']), ''); same(w['id'] in [x['id'] for x in mail.look()['list']], False); same(mail.put_away(w['id'], True), ''); same(w['id'] in [x['id'] for x in mail.look()['list']], True)
    # how many are unread, and which ones Gmail sorts among the offers
    n = mail.unread(); put('mailpost=1'); l2 = mail.look()['list']; same([x['subject'] for x in l2 if x['news']], ['Last chance today: 40% off']); same((mail.unread(), mail.unread(True)), (n + 5, n + 4)); b = len([x for x in lines() if 'modify' in x.get('url', '')]); mail.letter(l2[0]['id']); same(len([x for x in lines() if 'modify' in x.get('url', '')]), b, 'reading leaves it unread')
    # sending
    def out(): return [email.message_from_string(x['sent'], policy=email.policy.default) for x in lines() if 'sent' in x]
    q = l['Friday, and the chairs']; same('sent' in mail.send([q['addr']], 'Re: É', 'Hello,\n\nyes.', ['noor.haddad@example.net'], {'thread': q['thread'], 'ref': q['ref'], 'refs': q['refs']}), True); s = out()[-1]; same((s['To'], s['Cc'], s['Subject'], s['In-Reply-To'], s.get_content()), ('claire@vasseur.example', 'noor.haddad@example.net', 'Re: É', '<18f3e8@example.org>', 'Hello,\n\nyes.\n')); same('Sam' in s['From'], True)
    for to in ([], ['x'], ['a@b.example\nBcc: thief@example.org'], ['Claire <claire@vasseur.example>'], ['a@b.example, c@d.example'], ['ä@b.example']): same('problem' in mail.send(to, 's', 't'), True, repr(to))
    n = len(out()); mail.send(['a@b.example'], 'x\nBcc: thief@example.org', 't'); same(out()[-1]['Bcc'], None); same(len(out()), n + 1)
    put('mailbusy=1'); same('problem' in mail.send(['a@b.example'], 's', 't'), True); put('mailbusy=0&mailcut=1'); n = len(out()); same(mail.send(['a@b.example'], 's', 't'), {'unsure': True}); same(len(out()), n + 1, 'never sent twice'); put('mailcut=0')
    # the end of it
    mail.lease.clear(); put('expired=1'); same('ended the connection' in mail.look()['problem'], True); same((mail.state()['on'], bool(mail.state()['problem'])), (False, True)); same(drive.state()['on'], True); put('expired=0'); same(mail.connect(), ''); n = len(lines()); mail.forget(); same([x for x in lines()[n:] if 'revoke' in x.get('url', '')], [], 'Drive would end with it'); same((mail.book().exists(), mail.shelf().exists(), drive.state()['on']), (False, False, True))
    mail.connect(); drive.forget(); same(any('revoke' in x.get('url', '') for x in lines()), False); mail.forget(); same(any('revoke' in x.get('url', '') for x in lines()), True)
finally: g.kill(); shutil.rmtree(home, ignore_errors=True)
print(good, 'checks, all good')
