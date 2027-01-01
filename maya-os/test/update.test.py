#!/usr/bin/python3
"""python3 test/update.test.py: the Update page looks again each time it is opened, and the message about an update goes when the page is there."""
import json, pathlib, shutil, subprocess, sys, time; sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); from lab import Lab
H = '/tmp/maya-update'; shutil.rmtree(H, ignore_errors=True); L = Lab(H)
def shown(): return int(subprocess.run(['dunstctl', 'count', 'displayed'], env={**L.env, 'DBUS_SESSION_BUS_ADDRESS': open(L.env['XDG_RUNTIME_DIR'] + '/bus').read().strip()}, capture_output=True, text=True).stdout or -1)
def page(): return L.js("return document.getElementById('update-box').innerText")
L.js("window.asked = 0; const p = OS.post; OS.post = function (n, a) { if (n === 'news') return void window.asked++; return p(n, a); }; window.found = (v, n) => OS.got('news', { mine: '1.7.4', newer: n !== false, version: v, words: ['One.', 'Two.', 'Three.'] })")
L.js("found('1.7.5')"); L.until('the message', lambda: shown() == 1); L.js("OS.openApp('update')"); L.until('the message goes', lambda: shown() == 0); a = L.js('return window.asked')
assert a == 1 and '1.7.5 is ready' in page() and 'Looking whether' in page(), (a, page()); L.js("found('1.7.7')"); assert '1.7.7 is ready' in page() and 'Looking' not in page() and '1.7.5' not in page(), page()
time.sleep(.5); assert shown() == 0, 'no message over the open page'; L.js("OS.panes.shut(); OS.openApp('update')"); assert L.js('return window.asked') == 2
L.js("OS.got('news', { mine: '1.7.8', newer: false, version: '1.7.8', words: [] })"); assert 'newest' in page() and 'Look again' in page(); L.js("[...document.querySelectorAll('#update-box button')].find(b => /again/.test(b.textContent)).click()"); assert L.js('return window.asked') == 3
L.js("found('1.7.9')"); L.js("const b = [...document.querySelectorAll('#update-box button')].find(b => /Update Maya/.test(b.textContent)); const p = OS.post; OS.post = () => {}; b.click(); OS.post = p; OS.panes.shut(); OS.openApp('update')"); assert L.js('return window.asked') == 3 and 'Fetching' in page(), 'not while one is put in place'; L.close(); print('all good')
