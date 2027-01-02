// Quill, Easel and Pli in a window of their own. An app is in one place at a time: beside Maya or in its window. Before it goes from one
// to the other it puts aside what is not saved yet, so that nothing is lost and it goes on where it was. The window is ../windows
// .html, opened by this page (maya.py makes the real window of it); everything in it speaks with this page, as it does beside Maya.
(function () {
'use strict';
var P = OS.panes, el = P.el, own = {}, out = {};   // own: id to { name, make, leave }; out: id to its window, or to true while it opens
function is(id) { return !!out[id]; }
OS.windows = {
  // make(body, was): builds the app in this place. leave(): it is about to go; answers with what `make` gets, or with words that say why it can't now.
  can: function (id, name, how) { own[id] = { name: name, make: how.make, leave: how.leave }; }, movable: function (id) { return !!own[id]; },
  is: is, near: function (id) { return P.shown() === id || is(id); }, names: function () { return Object.keys(out).filter(function (i) { return own[i]; }).map(function (i) { return own[i].name; }); },
  front: function (id) { OS.post('windowFront', [id]); },
  out: function (id, done) {
    done = done || function () {}; var a = own[id]; if (!a) return done('Only Quill, Easel and Pli can have a window of their own.'); if (is(id)) { this.front(id); return done(''); }
    if (!P.has(id)) OS.openApp(id); setTimeout(function () {
      if (!P.has(id)) return done(a.name + ' is not switched on yet.');
      Promise.resolve(a.leave()).then(function (was) {
        if (typeof was === 'string' && was) { OS.post('notify', [a.name, was]); return done(was); }
        function none() { delete out[id]; P.refill(id, function (body) { var x = a.was; a.was = null; a.make(body, x); }); OS.openApp(id); done('The window could not be opened.'); }
        a.was = was; out[id] = true; P.empty(id); if (P.shown() === id) P.shut(); a.done = done; a.none = none;
        OS.post('windowOpen', [id]);   // comes back as `opens`: WebKit lets a page open a window only when the program itself asks it to, or right after a click
        setTimeout(function () { if (a.done === done) { a.done = null; try { out[id].close(); } catch (e) {} OS.post('windowGone', [id]); none(); } }, 20000);
      }).catch(function (e) { OS.post('log', ['window: ' + e]); done('That did not work.'); });
    }, P.has(id) ? 0 : 900);
  },
  opens: function (id) { var a = own[id], w; if (!a || out[id] !== true) return; w = window.open('window.html#' + id, '_blank'); if (w) out[id] = w; else { a.done = null; a.none(); } },
  ready: function (id, w, place) { var a = own[id], d = a && a.done; if (!a || !out[id]) return w.close(); out[id] = w; a.done = null; a.make(place, a.was); a.was = null; if (d) d(''); OS.dock.again(); },
  back: back, snap: function (id, how) { OS.post('snap', ['maya-' + id, how]); }
};
// Back beside Maya. `quiet`: without showing it there.
function back(id, quiet) {
  var a = own[id], w = out[id]; if (!a || !w || a.going) return Promise.resolve(); a.going = true;
  return Promise.resolve(w === true ? a.was : a.leave(true)).catch(function (e) { OS.post('log', ['window: ' + e]); }).then(function (was) {
    a.going = false; delete out[id]; a.was = typeof was === 'string' ? null : was; try { w.close(); } catch (e) {} OS.post('windowGone', [id]); if (P.has(id)) P.refill(id, function (body) { var x = a.was; a.was = null; a.make(body, x); });
    if (!quiet && !P.shown()) OS.openApp(id); OS.dock.again();
  });
}
OS.on('windowClose', function (id) { back(id, false); });
OS.on('room', function (side) { var c = document.body.classList; c.toggle('beside', !!side); c.toggle('from-left', side === 'left'); c.toggle('from-right', side === 'right'); });   // a window of its own lies on that half
})();
