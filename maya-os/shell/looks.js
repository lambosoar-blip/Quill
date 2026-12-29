// The looks ("skins") of the chat. The colours are in looks.css, by the attribute data-skin; the choice is in Maya/looks.json.
(function () {
'use strict';
var P = OS.panes, el = P.el, view = document.getElementById('view-talk'), now = '';
var LOOKS = [['water', 'Deep water', 'the first look'], ['club', 'Night club', 'plum and brass'], ['letter', 'Letter', 'ink on cream paper, no bubbles'], ['phone', 'Telephone', 'white, blue bubbles'], ['garden', 'Garden', 'pale green, by day'], ['clipper', 'Clipper', 'a blue DOS screen'], ['phosphor', 'Phosphor', 'a green terminal']];
function wear(id) { now = id; if (id === 'water') view.removeAttribute('data-skin'); else view.setAttribute('data-skin', id); }
function choose(id) { wear(id); OS.ask('write', ['looks.json', JSON.stringify({ chat: id })]); }
try { var kept = JSON.parse(OS.ask('read', ['looks.json'])); if (LOOKS.some(function (l) { return l[0] === kept.chat; })) wear(kept.chat); } catch (e) {}
now = now || 'water';
OS.looks = {
  ids: LOOKS.map(function (l) { return l[0]; }),
  words: LOOKS.map(function (l) { return l[0] + ' (' + l[1] + ': ' + l[2] + ')'; }).join(', '),
  use: function (id) {   // what Maya is told
    var l = LOOKS.filter(function (l) { return l[0] === id; })[0]; if (!l) return 'The chat now looks like ' + now + '. There are: ' + this.words + '.';
    choose(id); return 'The chat now has the look \u201c' + l[1] + '\u201d.';
  },
  panel: function (p) {
    p.appendChild(el('h3', '', 'Look of the chat'));
    LOOKS.forEach(function (l) {
      var b = P.button('', 'skin' + (l[0] === now ? ' on' : ''), function () { choose(l[0]); Array.prototype.forEach.call(p.querySelectorAll('.skin'), function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); });
      b.setAttribute('aria-pressed', l[0] === now);
      var s = el('span', 'sample'); s.setAttribute('data-skin', l[0]); s.appendChild(el('i', 'hers', 'Hello')); s.appendChild(el('i', 'mine', 'Hi')); b.appendChild(s);
      var w = el('span', 'words'); w.appendChild(el('b', '', l[1])); w.appendChild(el('small', '', l[2].charAt(0).toUpperCase() + l[2].slice(1))); b.appendChild(w); p.appendChild(b);
    });
    p.appendChild(el('p', 'small', 'Or tell Maya: \u201cgive the chat the night club look\u201d.'));
  }
};
})();
