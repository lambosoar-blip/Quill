#!/usr/bin/python3
"""python3 test/pli.test.py [folder for pictures]: Pli in Maya OS's own window (lab.py) with the pretend Gmail (google.js): read and unread, by the
button, the menu, for several at once, by asking Maya, and when Google refuses."""
import json, os, pathlib, shutil, subprocess, sys, time, urllib.request
here = pathlib.Path(__file__).resolve().parent; sys.path.insert(0, str(here)); from lab import Lab
PICS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None; PORT = 8900 + os.getpid() % 60; G = f'http://127.0.0.1:{PORT}'; home = pathlib.Path(f'/tmp/pli-{PORT}'); shutil.rmtree(home, ignore_errors=True); c = home / '.config/maya'; c.mkdir(parents=True); (home / 'Maya').mkdir(); (home / 'Documents').mkdir(); log = pathlib.Path(f'/tmp/pli-log-{PORT}'); log.unlink(missing_ok=True)
if PICS: PICS.mkdir(parents=True, exist_ok=True)
(c / 'drive.json').write_text(json.dumps({'id': 'x', 'secret': 'GOCSPX-test_secret', 'refresh': 'long1', 'who': 'sam@example.com'})); (c / 'mail.json').write_text(json.dumps({'id': 'x', 'secret': 'GOCSPX-test_secret', 'refresh': 'long1', 'who': 'sam@example.com', 'was': 'sam@example.com', 'name': 'Sam'}))
google = subprocess.Popen(['node', str(here / 'google.js'), str(PORT), str(log)]); ai = subprocess.Popen(['node', str(here / 'ai.js'), str(PORT + 90), f'/tmp/pli-ai-{PORT}']); time.sleep(1)
L = Lab(home, size='1440x900', key={'claude': 'sk-ant-api03-x', 'claudeOk': True, 'brain': 'haiku'}, MAYA_GOOGLE=G, no_proxy='127.0.0.1', MAYA_API=f'http://127.0.0.1:{PORT + 90}/', MAYA_CLAUDE=f'http://127.0.0.1:{PORT + 90}/claude'); good = 0
def ok(what, x=True):
    global good
    assert x, what; good += 1; print('ok ', what, flush=True)
def shot(n): PICS and L.shot(PICS / f'{n}.png')
def put(s): urllib.request.urlopen(f'{G}/set?{s}').read()
def gmail(): return [m['id'] for m in json.loads(urllib.request.urlopen(urllib.request.Request(f'{G}/gmail/v1/users/me/messages?labelIds=UNREAD&labelIds=INBOX', headers={'Authorization': 'Bearer ' + L.js('return window.pass')})).read())['messages']]
D = "const f = document.querySelector('iframe[title=Pli]'), d = f.contentDocument, all = s => [...d.querySelectorAll(s)].filter(e => e.getClientRects().length); "
def at(sel, text=None): return L.until(f'{sel} {text or ""}', lambda: L.js(D + f'const e = all({json.dumps(sel)}).filter(e => !{json.dumps(text)} || e.textContent.includes({json.dumps(text)}))[0]; if (!e) return null; e.scrollIntoView({{ block: "nearest" }}); const r = e.getBoundingClientRect(), o = f.getBoundingClientRect(); return [o.left + r.left + Math.min(60, r.width / 2), o.top + r.top + r.height / 2]'))
def click(sel, text=None, button=1, hold=None):
    x, y = at(sel, text); L.x_('mousemove', round(x), round(y)); time.sleep(.08); hold and L.x_('keydown', hold); L.x_('click', button); hold and L.x_('keyup', hold); time.sleep(.3)
def new(): return L.js(D + "return all('.row.new b').map(e => e.textContent)")
def badge(): return L.js("return OS.badge('pli')")
def server():   # who counts as unread at the pretend Google
    r = [json.loads(x) for x in log.read_text().splitlines()]; return [x for x in r if 'odify' in x.get('url', '')]
def count(n): L.until(f'{n} on the icon', lambda: badge() == str(n) if n else badge() == '', 10)
try:
    L.until('Pli', "return OS.mail.on()"); L.js("OS.openApp('pli')"); at('.row', 'Claire'); L.until('the number', "return OS.badge('pli')"); first = new(); n = int(badge()); ok('unread letters stand out, and are counted', first[:2] == ['Claire Vasseur', 'Parcel Desk'] and n == len(first)); shot('1-list')
    click('.row', 'Claire'); at('.act.mark', 'Mark unread'); count(n - 1); ok('opened: read, here and in the number', 'Claire Vasseur' not in new())
    click('.act.mark'); count(n); ok('marked unread again from the open letter', 'Claire Vasseur' in new() and 'Mark read' in L.js(D + "return all('.act.mark')[0].textContent")); shot('2-unread')
    click('#again'); time.sleep(1.5); L.js("OS.openApp('carnet')"); time.sleep(.5); L.js("OS.openApp('pli')"); time.sleep(1.5); ok('it stays unread while it is open, also after a new look and coming back', 'Claire Vasseur' in new() and badge() == str(n))
    L.js("OS.windows.out('pli')"); L.until('its own window', "return OS.windows.is('pli')"); time.sleep(3); ok('and in a window of its own', badge() == str(n)); L.js("OS.windows.back('pli')"); time.sleep(2); L.js("OS.openApp('pli')"); at('.row', 'Claire'); time.sleep(1); ok('and back from there', 'Claire Vasseur' in new() and badge() == str(n))
    click('.row', 'Claire'); count(n - 1); ok('opened again: read')
    click('.row', 'Bruno', 3); shot('3-menu'); click('.menu button', 'Mark as unread'); count(n); ok('with the menu, without opening it', 'Bruno Keller' in new() and L.js(D + "return d.querySelector('.in h2').textContent") == 'Friday, and the chairs'); click('.row', 'Bruno', 3); click('.menu button', 'Mark as read'); count(n - 1); ok('and read again', 'Bruno Keller' not in new())
    click('.row', 'Bruno', 3); L.x_('key', 'Escape'); ok('Escape closes the menu', L.js(D + "return !d.querySelector('.menu')"))
    click('.row', 'Bruno', 3); click('.menu button', 'Choose several'); click('.row', 'Roux'); click('.row', 'Seat 3'); shot('4-several'); ok('several are chosen', L.js(D + "return d.getElementById('picked').textContent") == '3 chosen' and L.js(D + "return d.querySelector('.in h2').textContent") == 'Friday, and the chairs'); k = len(server()); click('#picks button', 'Mark unread'); count(n + 2); ok('marked with one question to Google', len(server()) == k + 1 and {'Bruno Keller', 'No\u00e9mie Roux'} <= set(new()) and L.js(D + "return d.getElementById('picks').hidden"))
    click('.row', 'Claire', hold='ctrl'); click('.row', 'Roux', hold='shift'); ok('with Ctrl and Shift, a whole stretch', L.js(D + "return d.getElementById('picked').textContent") == '5 chosen'); click('.row', 'Parcel', 3); shot('5-many'); click('.menu button', 'Mark 5 letters as read'); count(n - 3 if n - 3 > 0 else 1 if len(new()) else 0); ok('read with the menu', not {'Claire Vasseur', 'Parcel Desk', 'Bruno Keller', 'No\u00e9mie Roux'} & set(new()))
    # Google refuses
    put('markoff=1'); click('.row', 'Roux', 3); click('.menu button', 'Mark as unread'); L.until('the refusal', lambda: 'Gmail said no' in (L.js(D + "return d.getElementById('tt').textContent") or '')); L.until('it is turned back', lambda: 'No\u00e9mie Roux' not in new()); ok('when Google refuses it says so, and nothing looks marked'); put('markoff=0')
    # one after the other, fast
    click('.row', 'Claire'); time.sleep(.6)
    for i in range(3): click('.act.mark')
    time.sleep(1.5); click('#again'); time.sleep(1); ok('three fast presses: the last one counts', 'Claire Vasseur' in new()); click('.row', 'Claire'); time.sleep(.8)
    # Maya
    def say(**a): return L.say(json.dumps({'tool': 'mail', **a}))
    click('.row', 'Claire'); r = say(do='mark_unread', which='this'); time.sleep(.5); ok('asking Maya, for the one that is open', 'Claire Vasseur' in new()); say(do='find', which='roux'); k = len(server()); say(do='mark_unread', which='1'); time.sleep(.5); ok('after she has seen names from outside, only a button', len(server()) == k); shot('6-maya'); L.click('.act, button', 'Mark this letter as unread'); L.until('pressed', lambda: len(server()) == k + 1); ok('and the press does it')
    b = server()[-1]; ok('only the mark for unread is ever touched', all(set(json.loads(x['body']).get('addLabelIds', []) + json.loads(x['body']).get('removeLabelIds', [])) == {'UNREAD'} for x in server() if x.get('body')))
finally: google.terminate(); ai.terminate(); L.close()
print(good, 'checks passed')
