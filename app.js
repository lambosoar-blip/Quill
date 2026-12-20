/* Quill for iPhone and iPad */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var editor = $('#editor');
  var current = null;          // the open document
  var saveTimer = null;
  var savedRange = null;
  var pendingExport = null;    // { docx: Promise<Blob>, txt: Blob }

  /* ------------------------------------------------------------ storage */
  var store = {
    db: null,
    open: function () {
      var self = this;
      return new Promise(function (resolve, reject) {
        var req = indexedDB.open('quill', 1);
        req.onupgradeneeded = function () { req.result.createObjectStore('docs', { keyPath: 'id' }); };
        req.onsuccess = function () { self.db = req.result; resolve(); };
        req.onerror = function () { reject(req.error); };
      });
    },
    req: function (mode, fn) {
      var self = this;
      return new Promise(function (resolve, reject) {
        var r = fn(self.db.transaction('docs', mode).objectStore('docs'));
        r.onsuccess = function () { resolve(r.result); };
        r.onerror = function () { reject(r.error); };
      });
    },
    all: function () { return this.req('readonly', function (s) { return s.getAll(); }); },
    get: function (id) { return this.req('readonly', function (s) { return s.get(id); }); },
    put: function (d) { return this.req('readwrite', function (s) { return s.put(d); }); },
    del: function (id) { return this.req('readwrite', function (s) { return s.delete(id); }); }
  };
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});

  /* ------------------------------------------------------------ helpers */
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  function toast(msg, actionLabel, action) {
    var t = $('#toast');
    t.textContent = msg;
    if (actionLabel) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = actionLabel;
      b.addEventListener('click', function () { t.classList.remove('show'); action(); });
      t.appendChild(b);
    }
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.classList.remove('show'); }, actionLabel ? 5000 : 2400);
  }

  function escapeHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function titleOf(text) {
    var line = (text || '').split('\n').map(function (l) { return l.trim(); })
      .filter(Boolean)[0] || '';
    return line.length > 70 ? line.slice(0, 68) + '…' : (line || 'Untitled');
  }

  function niceDate(ts) {
    var d = new Date(ts), now = new Date();
    if (d.toDateString() === now.toDateString())
      return 'Today, ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    var y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  }

  function loadScript(src) {
    loadScript.cache = loadScript.cache || {};
    if (!loadScript.cache[src]) {
      loadScript.cache[src] = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = src; s.onload = resolve;
        s.onerror = function () { delete loadScript.cache[src]; reject(new Error('load ' + src)); };
        document.head.appendChild(s);
      });
    }
    return loadScript.cache[src];
  }

  /* -------------------------------------------- cleaning imported text */
  var BLOCK = { P: 'p', DIV: 'p', H1: 'h1', H2: 'h2', H3: 'h3', H4: 'h3', H5: 'h3', H6: 'h3',
                BLOCKQUOTE: 'blockquote', LI: 'li', UL: 'ul', OL: 'ol', TR: 'p', PRE: 'p',
                SECTION: 'div', ARTICLE: 'div', HEADER: 'div', FOOTER: 'div', MAIN: 'div',
                TABLE: 'div', TBODY: 'div', THEAD: 'div' };
  var INLINE = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', BR: 'br' };
  var DROP = /^(SCRIPT|STYLE|META|LINK|TITLE|HEAD|IMG|SVG|IFRAME|OBJECT|EMBED|NOSCRIPT|TEMPLATE|BUTTON|INPUT|SELECT|TEXTAREA|VIDEO|AUDIO|CANVAS|FORM)$/;

  function clean(src, out) {
    var kids = Array.prototype.slice.call(src.childNodes);
    kids.forEach(function (n) {
      if (n.nodeType === 3) { out.appendChild(document.createTextNode(n.nodeValue)); return; }
      if (n.nodeType !== 1) return;
      var tag = n.tagName.toUpperCase();
      if (DROP.test(tag)) return;
      var st = n.style || {};
      if (BLOCK[tag]) {
        var el = document.createElement(BLOCK[tag]);
        var a = st.textAlign || n.getAttribute('align') || '';
        if (/^(left|center|right|justify)$/.test(a)) el.style.textAlign = a;
        clean(n, el);
        out.appendChild(el);
      } else if (INLINE[tag]) {
        var il = document.createElement(INLINE[tag]);
        clean(n, il);
        out.appendChild(il);
      } else if (tag === 'TD' || tag === 'TH') {
        clean(n, out);
        out.appendChild(document.createTextNode(' '));
      } else {
        // spans and anything else: keep bold / italic / underline, drop the rest
        var wrap = null, inner = null;
        var add = function (t) { var e = document.createElement(t); if (inner) inner.appendChild(e); else wrap = e; inner = e; };
        if (/bold|[6-9]00/.test(st.fontWeight || '')) add('b');
        if (/italic/.test(st.fontStyle || '')) add('i');
        if (/underline/.test((st.textDecoration || '') + ' ' + (st.textDecorationLine || ''))) add('u');
        if (wrap) { clean(n, inner); out.appendChild(wrap); } else clean(n, out);
      }
    });
  }

  function sanitize(html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var box = document.createElement('div');
    clean(doc.body, box);
    return box.innerHTML;
  }

  function textToHtml(text) {
    return text.replace(/\r\n?/g, '\n').split(/\n/).map(function (line) {
      return line.trim() ? '<p>' + escapeHtml(line) + '</p>' : '<p><br></p>';
    }).join('');
  }

  /* ------------------------------------------------------------ library */
  var TRASH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';

  function setEditing(on) {
    document.body.classList.toggle('editing', on);
    $('#editBtn').textContent = on ? 'Done' : 'Edit';
    closeSwipes();
  }

  function closeSwipes(except) {
    Array.prototype.forEach.call(document.querySelectorAll('.doc-item.open'), function (i) {
      if (i !== except) i.classList.remove('open');
    });
  }

  function removeDoc(d, li) {
    li.classList.add('removing');
    setTimeout(function () {
      store.del(d.id).then(function () {
        li.remove();
        var left = document.querySelectorAll('.doc-item').length;
        if (!left) { setEditing(false); $('#editBtn').hidden = true; $('#empty').hidden = false; }
        toast('Document deleted', 'Undo', function () { store.put(d).then(showLibrary); });
      });
    }, 280);
  }

  function addSwipe(li, card) {
    var sx = 0, sy = 0, dx = 0, base = 0, dragging = null;
    card.addEventListener('touchstart', function (e) {
      if (document.body.classList.contains('editing')) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = 0; dragging = null;
      base = li.classList.contains('open') ? -100 : 0;
    }, { passive: true });
    card.addEventListener('touchmove', function (e) {
      if (dragging === false || document.body.classList.contains('editing')) return;
      dx = e.touches[0].clientX - sx;
      var dy = e.touches[0].clientY - sy;
      if (dragging === null) {
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) { dragging = true; li.classList.add('dragging'); closeSwipes(li); }
        else if (Math.abs(dy) > 8) { dragging = false; return; }
        else return;
      }
      e.preventDefault();
      var x = Math.min(0, Math.max(-150, base + dx));
      card.style.transform = 'translateX(' + x + 'px)';
    }, { passive: false });
    card.addEventListener('touchend', function () {
      if (!dragging) return;
      li.classList.remove('dragging');
      card.style.transform = '';
      li.classList.toggle('open', base + dx < -45);
      li.justSwiped = true;
      setTimeout(function () { li.justSwiped = false; }, 400);
      dragging = null;
    });
  }

  function showLibrary() {
    if (window.quillUpdateReady) { location.reload(); return; }
    document.body.className = 'show-library';
    current = null;
    window.quillCurrentDoc = null;
    document.dispatchEvent(new CustomEvent('quill:close'));
    store.all().then(function (docs) {
      docs.sort(function (a, b) { return b.updated - a.updated; });
      var list = $('#docList');
      list.innerHTML = '';
      $('#empty').hidden = docs.length > 0;
      $('#editBtn').hidden = docs.length === 0;
      setEditing(false);
      docs.forEach(function (d) {
        var li = document.createElement('li');
        li.className = 'doc-item';
        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'doc-del';
        del.innerHTML = TRASH_ICON + '<span>Delete</span>';
        del.addEventListener('click', function () { removeDoc(d, li); });
        var card = document.createElement('div');
        card.className = 'doc-card';
        var h = document.createElement('h2'); h.textContent = d.title;
        var p = document.createElement('p'); p.textContent = d.snippet || '';
        var t = document.createElement('time'); t.textContent = niceDate(d.updated);
        card.appendChild(h); card.appendChild(p); card.appendChild(t);
        card.addEventListener('click', function () {
          if (li.justSwiped || document.body.classList.contains('editing')) return;
          if (document.querySelector('.doc-item.open')) { closeSwipes(); return; }
          openDoc(d.id);
        });
        addSwipe(li, card);
        li.appendChild(del); li.appendChild(card);
        list.appendChild(li);
      });
    });
  }

  $('#editBtn').addEventListener('click', function () {
    setEditing(!document.body.classList.contains('editing'));
  });

  function openDoc(id) {
    store.get(id).then(function (d) { if (d) showEditor(d); });
  }

  function showEditor(doc, focus) {
    current = doc;
    editor.innerHTML = doc.html || '';
    document.body.className = 'show-editor';
    window.scrollTo(0, 0);
    $('#saveState').textContent = '';
    refreshMeta();
    updateToolbar();
    window.quillCurrentDoc = doc;
    document.dispatchEvent(new CustomEvent('quill:open', { detail: doc }));
    if (focus) {
      editor.focus();
      var r = document.createRange();
      r.selectNodeContents(editor); r.collapse(false);
      var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }
  }

  function newDoc(html, title) {
    var now = Date.now();
    return { id: uid(), title: title || 'Untitled', html: html || '', snippet: '', created: now, updated: now };
  }

  /* ------------------------------------------------------------ saving */
  function refreshMeta() {
    var text = editor.innerText || '';
    var empty = !text.trim() && !editor.querySelector('li');
    editor.classList.toggle('is-empty', empty);
    var words = (text.match(/\S+/g) || []).length;
    $('#wordCount').textContent = words ? words.toLocaleString() + (words === 1 ? ' word' : ' words') : '';
    return text;
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!current) return Promise.resolve();
    var text = refreshMeta();
    current.html = editor.innerHTML;
    current.title = titleOf(text);
    var lines = text.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    current.snippet = lines.slice(1).join(' ').replace(/\s+/g, ' ').slice(0, 180);
    current.updated = Date.now();
    var doc = current;
    return store.put(doc).then(function () {
      if (current === doc) {
        $('#saveState').textContent = 'Saved';
      }
    }).catch(function () { toast('Couldn’t save on this device'); });
  }

  function scheduleSave() {
    $('#saveState').textContent = '';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 700);
  }

  editor.addEventListener('input', function () { refreshMeta(); scheduleSave(); pendingExport = null; });
  document.addEventListener('visibilitychange', function () { if (document.hidden && saveTimer) saveNow(); });
  window.addEventListener('pagehide', function () { if (saveTimer) saveNow(); });

  /* ------------------------------------------------------------ toolbar */
  function remember() {
    var sel = window.getSelection();
    if (sel.rangeCount && editor.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
  }

  function restore() {
    if (document.activeElement !== editor) editor.focus();
    if (savedRange) {
      var sel = window.getSelection();
      if (!sel.rangeCount || !editor.contains(sel.anchorNode)) { sel.removeAllRanges(); sel.addRange(savedRange); }
    }
  }

  function currentBlock() {
    var v = (document.queryCommandValue('formatBlock') || '').toLowerCase().replace(/[<>]/g, '');
    return v;
  }

  function updateToolbar() {
    var inEditor = document.activeElement === editor;
    Array.prototype.forEach.call(document.querySelectorAll('#toolbar [data-cmd]'), function (b) {
      var c = b.getAttribute('data-cmd');
      var on = false;
      if (inEditor && c !== 'undo' && c !== 'redo') { try { on = document.queryCommandState(c); } catch (e) {} }
      b.classList.toggle('on', !!on);
    });
    var blk = inEditor ? currentBlock() : '';
    Array.prototype.forEach.call(document.querySelectorAll('#toolbar [data-block]'), function (b) {
      var want = b.getAttribute('data-block');
      var on = inEditor && (blk === want || (want === 'p' && (blk === 'div' || blk === '')));
      b.classList.toggle('on', on);
    });
  }

  document.addEventListener('selectionchange', function () { remember(); updateToolbar(); });

  var toolbar = $('#toolbar');
  // keep the keyboard up and the text selected when tapping the toolbar
  toolbar.addEventListener('mousedown', function (e) { e.preventDefault(); });
  toolbar.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    restore();
    var cmd = b.getAttribute('data-cmd');
    var blk = b.getAttribute('data-block');
    if (cmd) {
      document.execCommand(cmd, false, null);
    } else if (blk) {
      var now = currentBlock();
      var target = (now === blk && blk !== 'p') ? 'p' : blk;
      document.execCommand('formatBlock', false, '<' + target + '>');
    }
    refreshMeta();
    scheduleSave();
    pendingExport = null;
    updateToolbar();
  });

  // keyboard shortcuts on iPad with a keyboard
  editor.addEventListener('keydown', function (e) {
    if (!(e.metaKey || e.ctrlKey)) return;
    var k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); saveNow(); toast('Saved'); }
  });

  // paste: keep bold, italic, headings and lists, drop the rest
  editor.addEventListener('paste', function (e) {
    var cd = e.clipboardData;
    if (!cd) return;
    var html = cd.getData('text/html');
    var text = cd.getData('text/plain');
    if (!html && !text) return;
    e.preventDefault();
    var clean = html ? sanitize(html) : textToHtml(text);
    if (!html && text.indexOf('\n') < 0) document.execCommand('insertText', false, text);
    else document.execCommand('insertHTML', false, clean);
  });

  /* ------------------------------------------------------------ opening files */
  $('#importBtn').addEventListener('click', function () { $('#fileInput').click(); });

  $('#fileInput').addEventListener('change', function () {
    var file = this.files && this.files[0];
    this.value = '';
    if (!file) return;
    var name = file.name.replace(/\.[^.]+$/, '');
    var ext = (file.name.split('.').pop() || '').toLowerCase();
    var job;
    if (ext === 'docx') {
      toast('Opening…');
      job = Promise.all([loadScript('vendor/mammoth.browser.min.js'), file.arrayBuffer()])
        .then(function (r) {
          return window.mammoth.convertToHtml({ arrayBuffer: r[1] }, {
            styleMap: ['p[style-name=\'Title\'] => h1:fresh', 'p[style-name=\'Subtitle\'] => h2:fresh'],
            convertImage: window.mammoth.images.imgElement(function () { return Promise.resolve({ src: '' }); })
          });
        })
        .then(function (res) { return sanitize(res.value); });
    } else if (ext === 'html' || ext === 'htm') {
      job = file.text().then(sanitize);
    } else if (ext === 'txt' || ext === 'md' || /^text\//.test(file.type)) {
      job = file.text().then(textToHtml);
    } else {
      toast('Quill can open Word (.docx) and text files');
      return;
    }
    job.then(function (html) {
      var d = newDoc(html, name);
      showEditor(d);
      return saveNow();
    }).catch(function () {
      toast('Sorry, that file couldn’t be opened');
    });
  });

  /* ------------------------------------------------------------ share sheet */
  function fileName(ext) {
    var base = (current && current.title !== 'Untitled' ? current.title : 'Quill document')
      .replace(/…$/, '').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 60) || 'Quill document';
    return base + '.' + ext;
  }

  function prepareExports() {
    var txt = new Blob([(editor.innerText || '').replace(/\n{3,}/g, '\n\n')], { type: 'text/plain' });
    var docx = loadScript('vendor/jszip.min.js').then(function () {
      return window.QuillDocx.toBlob(editor);
    });
    docx.catch(function () {});
    pendingExport = { docx: docx, txt: txt, ready: null };
    docx.then(function (b) { if (pendingExport) pendingExport.ready = b; });
  }

  function deliver(blob, name) {
    var file;
    try { file = new File([blob], name, { type: blob.type }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file] }).catch(function (e) {
        if (e && e.name !== 'AbortError') download(blob, name);
      });
    } else {
      download(blob, name);
    }
  }

  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }

  function openSheet() {
    saveNow();
    prepareExports();
    editor.blur();
    $('#sheet').hidden = false;
  }
  function closeSheet() { $('#sheet').hidden = true; }

  $('#shareBtn').addEventListener('click', openSheet);
  Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (el) {
    el.addEventListener('click', closeSheet);
  });

  $('#exportDocx').addEventListener('click', function () {
    var p = pendingExport;
    closeSheet();
    if (p && p.ready) { deliver(p.ready, fileName('docx')); return; }
    (p ? p.docx : Promise.reject()).then(function (b) { deliver(b, fileName('docx')); })
      .catch(function () { toast('Couldn’t make the Word file. Try again.'); });
  });

  $('#exportTxt').addEventListener('click', function () {
    var p = pendingExport;
    closeSheet();
    deliver(p ? p.txt : new Blob([editor.innerText], { type: 'text/plain' }), fileName('txt'));
  });

  $('#deleteBtn').addEventListener('click', function () {
    if (!current) return;
    if (!window.confirm('Delete “' + current.title + '”? This can’t be undone.')) return;
    var id = current.id;
    clearTimeout(saveTimer); saveTimer = null;
    current = null;
    closeSheet();
    store.del(id).then(showLibrary);
  });

  /* ------------------------------------------------------------ navigation */
  $('#newBtn').addEventListener('click', function () {
    showEditor(newDoc('', 'Untitled'), true);
  });

  $('#backBtn').addEventListener('click', function () {
    editor.blur();
    var doc = current;
    var done = saveTimer ? saveNow() : Promise.resolve();
    done.then(function () {
      // throw away documents that were never written in
      if (doc && !(editor.innerText || '').trim() && !editor.querySelector('li')) return store.del(doc.id);
    }).then(showLibrary);
  });

  /* ------------------------------------------------------------ start */
  store.open().then(showLibrary).catch(function () {
    toast('This browser can’t store documents. Try Safari.');
  });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () {});
    // when a new version arrives, reload (but never while someone is writing)
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (document.body.classList.contains('show-library')) location.reload();
        else window.quillUpdateReady = true;
      });
    }
  }
})();
