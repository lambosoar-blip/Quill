// Trackpads and mice, in Settings and for Maya. What is there and how it stands comes from pointer.py; each change works at once and is
// kept for that device. What a device can't do is not shown.
(function () {
'use strict';
var P = OS.panes, el = P.el, button = P.button, $ = function (id) { return document.getElementById(id); }, part = el('div'), st = null, held = false; part.id = 's-pointer';
(function () { var s = $('s-sync'); s.parentNode.insertBefore(part, s); var b = document.querySelector('[data-view="settings"]'); if (b) b.addEventListener('click', look); })();
function look() { OS.hand('pointers', {}, function (r) { if (r) { st = r; draw(); } }); }
OS.on('pointers', look);
function change(d, key, value) { OS.hand('pointerSet', { key: key, value: value, name: d ? d.name : '', pad: d ? d.pad : null }, function (r) { if (r) { st = r; if (!held) draw(); } }); }
function slide(d, key, words, low, high, lo, hi) {
  var l = el('label', 'slide'), i = el('input'); l.appendChild(el('span', 'what', words)); l.appendChild(el('span', 'end', lo)); i.type = 'range'; i.min = low; i.max = high; i.step = (high - low) / 20; i.value = d[key]; i.setAttribute('aria-label', words); l.appendChild(i); l.appendChild(el('span', 'end', hi));
  i.oninput = function () { held = true; clearTimeout(i.late); i.late = setTimeout(function () { change(d, key, +i.value); }, 60); }; i.onchange = function () { held = false; }; return l;
}
function tick(d, key, words, turn) { var l = el('label', 'check'), i = el('input'); i.type = 'checkbox'; i.checked = turn ? !d[key] : d[key]; i.onchange = function () { change(key === 'gestures' ? null : d, key, turn ? !i.checked : i.checked); }; l.appendChild(i); l.appendChild(document.createTextNode(' ' + words)); return l; }
function choice(d, key, words, list) { var p = el('p', 'choice'), n = key + Math.random(); p.appendChild(el('span', 'what', words)); list.forEach(function (x) { var l = el('label', 'check'), i = el('input'); i.type = 'radio'; i.name = n; i.checked = d[key] === x[0]; i.onchange = function () { change(d, key, x[0]); }; l.appendChild(i); l.appendChild(document.createTextNode(' ' + x[1])); p.appendChild(l); }); return p; }
function nice(n) { return n.replace(/^\w+:\d\d \w{4}:\w{4} /, '').replace(/\s*(Touchpad|TouchPad|Mouse)$/i, ' $1').trim(); }
function draw() {
  part.textContent = ''; part.appendChild(el('h3', '', 'Trackpad and mouse')); if (!st || !st.devices.length) return part.appendChild(el('p', 'small', 'None is seen here right now.'));
  var pads = st.devices.filter(function (d) { return d.pad; });
  st.devices.slice().sort(function (a, b) { return b.pad - a.pad; }).forEach(function (d) {
    var b = el('div', 'device'); b.appendChild(el('p', 'lead', d.pad ? 'Trackpad' : 'Mouse')).appendChild(el('span', 'small', ' ' + nice(d.name)));
    b.appendChild(slide(d, 'speed', 'Pointer', -1, 1, 'slow', 'fast')); if (d.scroll) b.appendChild(slide(d, 'scroll', 'Scrolling', .3, 1.5, 'slow', 'fast'));
    if (d.turned !== null) b.appendChild(choice(d, 'turned', 'Two fingers up'.replace('Two fingers', d.pad ? 'Two fingers' : 'Wheel'), [[true, d.pad ? 'move the page up, like paper' : 'moves the page up, like paper'], [false, d.pad ? 'go up in the page' : 'goes up in the page']]));
    if (d.tap != null) b.appendChild(el('p')).appendChild(tick(d, 'tap', 'A tap is a click'));
    if (d.right) b.appendChild(choice(d, 'right', 'Right click', [['fingers', 'press with two fingers'], ['corner', 'press the lower right corner']])); if (d.pad && d.tap) b.appendChild(el('p', 'small', 'A tap with two fingers is a right click too.'));
    if (d.pause != null) b.appendChild(el('p')).appendChild(tick(d, 'pause', 'It rests while you type')); if (d.left != null) b.appendChild(el('p')).appendChild(tick(d, 'left', 'For the left hand: the two buttons change places')); if (d.quick != null) b.appendChild(el('p')).appendChild(tick(d, 'quick', 'A quick move goes further than a slow one'));
    if (d.pad && st.gestures != null && d === pads[0]) { b.appendChild(el('p')).appendChild(tick(st, 'gestures', 'Gestures with three fingers')); b.appendChild(el('p', 'small', 'Up shows the dock with what is open, down goes home to Maya, left and right go to the next window and the one before. In the browser two fingers sideways go back and forward, and two fingers apart zoom, from the next time it is opened.')); }
    b.appendChild(button('Back to the original', 'link', function () { change(d, 'original', true); })); part.appendChild(b);
  });
  if (!pads.length) part.appendChild(el('p', 'small', 'A trackpad has more to choose here. One that is connected by Bluetooth can be passed on as an ordinary mouse, as on an older iMac; then it has only these.'));
}
OS.pointerUse = function (a, done) {
  OS.hand('pointers', {}, function (r) {
    if (!r || !r.devices.length) return done('No trackpad and no mouse is seen right now.'); st = r; var pad = a.device === 'trackpad' ? true : a.device === 'mouse' ? false : null, l = r.devices.filter(function (d) { return pad === null || d.pad === pad; }); if (!l.length) return done('There is no ' + a.device + ' here; only ' + (pad ? 'a mouse. A Bluetooth trackpad can be passed on as an ordinary mouse.' : 'a trackpad.'));
    function tell(r) { st = r; draw(); var w = r.devices.filter(function (d) { return pad === null || d.pad === pad; }).map(function (d) { return (d.pad ? 'Trackpad' : 'Mouse') + ' \u201c' + nice(d.name) + '\u201d: pointer speed ' + Math.round(d.speed * 100) + ' (from -100 to 100)' + (d.scroll ? ', scrolling speed ' + Math.round(d.scroll * 100) + ' (from 30 to 150, 100 is usual)' : '') + (d.turned !== null ? ', the page ' + (d.turned ? 'follows the fingers' : 'goes against the fingers, as with a wheel') : '') + (d.tap != null ? ', tap to click ' + (d.tap ? 'on' : 'off') : '') + (d.right ? ', right click by ' + (d.right === 'fingers' ? 'two fingers' : 'the lower right corner') : '') + (d.pause != null ? ', rests while typing ' + (d.pause ? 'on' : 'off') : '') + (d.left != null ? ', left-handed ' + (d.left ? 'on' : 'off') : '') + (d.quick != null ? ', acceleration ' + (d.quick ? 'on' : 'off') : ''); }).join('. '); done(w + '.' + (r.gestures != null ? ' Gestures with three fingers: ' + (r.gestures ? 'on' : 'off') + '.' : '')); }
    if (a.do === 'see') return tell(r); if (a.do === 'original') return OS.hand('pointerSet', { key: 'original', value: true, name: '', pad: pad }, tell);
    var d = l[0], jobs = []; if (a.speed != null) jobs.push(['speed', a.speed / 100]); if (a.faster) jobs.push(['speed', Math.max(-1, Math.min(1, d.speed + (a.faster === 'faster' ? .25 : -.25)))]); if (a.scroll_speed != null) jobs.push(['scroll', a.scroll_speed / 100]);
    [['page_follows_fingers', 'turned'], ['tap_to_click', 'tap'], ['rest_while_typing', 'pause'], ['left_handed', 'left'], ['acceleration', 'quick'], ['gestures', 'gestures']].forEach(function (x) { if (typeof a[x[0]] === 'boolean') jobs.push([x[1], a[x[0]]]); }); if (a.right_click) jobs.push(['right', a.right_click === 'two_fingers' ? 'fingers' : 'corner']);
    if (!jobs.length) return done('What should change?'); var miss = jobs.filter(function (j) { return j[0] !== 'gestures' && l.every(function (d) { return d[j[0]] == null; }); }); if (miss.length) return done('That device can\u2019t do this.');
    (function next(r) { var j = jobs.shift(); if (!j) return tell(r); OS.hand('pointerSet', { key: j[0], value: j[1], name: '', pad: pad }, next); })(r);
  });
};
})();
