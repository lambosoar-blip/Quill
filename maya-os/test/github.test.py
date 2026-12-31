#!/usr/bin/python3
"""python3 test/github.test.py: what Maya accepts from the user's GitHub. A pretend one is on port 8793; nothing on the internet is asked."""
import functools, hashlib, http.server, json, os, pathlib, sys, tempfile, threading
sys.dont_write_bytecode = True; sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / 'shell')); os.environ['MAYA_APPS'] = 'http://127.0.0.1:8793/'
import github
there = pathlib.Path(tempfile.mkdtemp(prefix='maya-github-')); asked = []; turn = {}
class Server(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        asked.append(self.path)
        if turn.get('to') and self.path == '/apps.json': self.send_response(302); self.send_header('Location', turn['to']); self.end_headers(); return
        super().do_GET()
s = http.server.ThreadingHTTPServer(('127.0.0.1', 8793), functools.partial(Server, directory=str(there))); threading.Thread(target=s.serve_forever, daemon=True).start()
good = 0
def same(a, b, what=''):
    global good
    assert a == b, f'{what}: {a!r} instead of {b!r}'; good += 1
def app(id='one', body='<style>p{}</style><p>One<script>1</script>', door=github.DOOR, **more):
    d = ('<!DOCTYPE html><html><head>' + door + body).encode(); (there / id).mkdir(exist_ok=True); (there / id / 'index.html').write_bytes(d)
    return {'id': id, 'name': 'One', 'version': '1.0.0', 'kind': 'phone', 'about': 'A test.', 'page': id + '/index.html', 'size': len(d), 'sha256': hashlib.sha256(d).hexdigest(), **more}
def put(*l, format=1): (there / 'apps.json').write_text(json.dumps({'format': format, 'apps': list(l)}))
def take(a): return github.fetch(a['id'], a['version'], a['sha256'])
same(github.look(), {'problem': 'There are no apps on GitHub yet.'})
a = app(design='abc123'); put(a); r = github.look(); same([x['name'] for x in r['list']], ['One']); same(r['list'][0]['design'], 'abc123'); same(take(a)['html'].startswith('<!DOCTYPE html>'), True)
for k, v in dict(id='Up', name='', version='1.0', kind='program', about='x' * 201, page='../x.html', size=6_000_000, sha256='00').items(): put({**a, k: v}); same(github.look(), {'list': []}, k)
for v in ('a\u202eb', 'a\nb', 'x' * 41, 7): put({**a, 'name': v}); same(github.look(), {'list': []}, repr(v))
for x in (None, 'text', [], {}, {**a, 'size': True}, {**a, 'size': '12'}, {**a, 'version': '\u0661.0.0'}): put(x); same(github.look(), {'list': []}, repr(x)[:40])
put(a, a); same(len(github.look()['list']), 1, 'the same one twice')
put(a, format=2); same('newer Maya OS' in github.look()['problem'], True); (there / 'apps.json').write_text('{"format":1,'); same('problem' in github.look(), True); (there / 'apps.json').write_text('[' * 100000); same('problem' in github.look(), True)
for bad in ({**a, 'sha256': '0' * 64}, {**a, 'size': a['size'] + 1}): put(bad); same('Nothing was installed' in take(bad)['problem'], True)
put({**a, 'version': '1.0.1'}); same('another version' in take(a)['problem'], True); put(); same('not on GitHub' in take(a)['problem'], True)
for more in (dict(door=''), dict(body='<p>no style'), dict(body='<script>1</script><style>p{}</style>'), dict(body='<STYLE>p{}</STYLE>'), dict(door=github.DOOR.replace("default-src 'none'", 'default-src *'))): b = app(**more); put(b); same('not made the way' in take(b)['problem'], True)
b = app(); (there / 'one/index.html').write_bytes(b'\xff' * b['size']); b['sha256'] = hashlib.sha256(b'\xff' * b['size']).hexdigest(); put(b); same('problem' in take(b), True, 'not text')
put(a); turn['to'] = 'http://127.0.0.1:8793/elsewhere.json'; same('problem' in github.look(), True); same('/elsewhere.json' in asked, False, 'no other address is asked')
s.shutdown(); s.server_close(); same('internet' in github.look()['problem'], True); print(good, 'checks, all good')
