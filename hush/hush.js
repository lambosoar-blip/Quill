import * as webllm from './vendor/web-llm.js';

// Read long prompts in small bites, so iPhone's graphics chip never works on one piece for too long.
globalThis.__hushPrefillChunk = 128;

// Write down why the graphics chip gives up, if it does, so the Lab can show it.
if (window.GPUAdapter && GPUAdapter.prototype.requestDevice) {
  var origRequestDevice = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = function (desc) {
    return origRequestDevice.call(this, desc).then(function (dev) {
      dev.lost.then(function (info) {
        if (info && info.reason === 'destroyed') return;
        logError('graphics chip lost', ((info && info.reason) || '?') + ' / ' + ((info && info.message) || 'no message'));
      });
      var seen = 0;
      dev.addEventListener('uncapturederror', function (e) {
        if (seen++ < 3) logError('graphics chip error', (e.error && e.error.constructor && e.error.constructor.name || '') + ': ' + (e.error && e.error.message));
      });
      return dev;
    });
  };
}

var HUSH_VERSION = 8;
var $ = function (id) { return document.getElementById(id); };
function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

/* ---------- brains (models) ---------- */
var MODELS = [
  { key: 'tiny',  name: 'Pebble', size: '360M', blurb: 'Tiny and quick, but simple-minded.',
    f16: 'SmolLM2-360M-Instruct-q4f16_1-MLC', f32: 'SmolLM2-360M-Instruct-q4f32_1-MLC' },
  { key: 'llama1', name: 'Willow', size: '1B', blurb: 'Fast and sensible. Passed your iPhone test at 24 words a second.', badge: 'Recommended',
    f16: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', f32: 'Llama-3.2-1B-Instruct-q4f32_1-MLC' },
  { key: 'qwen15', name: 'Juniper', size: '1.5B', blurb: 'Noticeably smarter, a little slower.',
    f16: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', f32: 'Qwen2.5-1.5B-Instruct-q4f32_1-MLC' },
  { key: 'qwen35', name: 'Cedar', size: '2B', blurb: 'The newest design, and the best at facts for its size.', badge: 'Smartest', think: true, ctx: 2048,
    f16: 'Qwen3.5-2B-q4f16_1-MLC', f32: 'Qwen3.5-2B-q4f32_1-MLC' },
  { key: 'llama3', name: 'Oak', size: '3B', blurb: 'Big and well-read, but slower. May be too big for Safari’s memory.', badge: 'Experimental', warn: true, ctx: 2048,
    f16: 'Llama-3.2-3B-Instruct-q4f16_1-MLC', f32: 'Llama-3.2-3B-Instruct-q4f32_1-MLC' }
];
var DEFAULTS = {
  temperature: 0.7, maxTokens: 512,
  persona: 'You are Hush, a warm, thoughtful assistant that runs privately on the user’s iPhone. Keep answers clear and reasonably short unless asked for more.'
};
var IDEAS = ['Help me write a kind birthday message', 'Explain black holes simply', 'Give me three dinner ideas', 'Make this sentence sound better: …'];

var state = {
  f16: false, webgpu: false, gpu: '', engine: null, loadedKey: null, loading: false,
  generating: false, chat: null, settings: Object.assign({}, DEFAULTS), lastModel: null,
  stats: {}, cached: {}, errors: JSON.parse(localStorage.getItem('hush.errors') || '[]')
};
/* Where brains are kept. The private file area (OPFS) is sturdier than the browser cache,
   so use it when Safari supports writing files there; otherwise fall back to the cache. */
var CAN_OPFS = !!(navigator.storage && navigator.storage.getDirectory && window.FileSystemFileHandle &&
  'createWritable' in FileSystemFileHandle.prototype);
var STORE = Object.assign({}, webllm.prebuiltAppConfig, CAN_OPFS ? { cacheBackend: 'opfs', opfsAccessMode: 'async' } : {});
var OLD_STORE = webllm.prebuiltAppConfig; // where earlier versions of Hush kept brains
function modelId(m) { return state.f16 ? m.f16 : m.f32; }
function byKey(k) { return MODELS.find(function (m) { return m.key === k; }); }
function memGB(m) {
  var rec = webllm.prebuiltAppConfig.model_list.find(function (r) { return r.model_id === modelId(m); });
  return rec ? (rec.vram_required_MB / 1024).toFixed(1) + ' GB' : '?';
}
function logError(where, err) {
  var msg = String(err && err.message || err);
  // Note where in the engine it happened (function name and line), for Claude to read.
  var trail = String(err && err.stack || '').split('\n').slice(0, 6).map(function (l) {
    var m = l.match(/^\s*(?:at\s+)?([^@(\s]*)[@(\s]*.*?([\w.-]+\.js):(\d+)/);
    return m ? (m[1] || '?') + ':' + m[3] : '';
  }).filter(Boolean).join(' < ');
  state.errors.unshift(new Date().toLocaleTimeString() + '  ' + where + ': ' + msg.slice(0, 400) + (trail ? ' [' + trail + ']' : ''));
  state.errors = state.errors.slice(0, 8);
  try { localStorage.setItem('hush.errors', JSON.stringify(state.errors)); } catch (e) {}
  renderDiag();
  return msg;
}
function toast(text) {
  var t = $('toast'); t.textContent = text; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 2600);
}

/* ---------- storage (IndexedDB) ---------- */
var db;
function openDB() {
  return new Promise(function (res, rej) {
    var r = indexedDB.open('hush', 1);
    r.onupgradeneeded = function () {
      var d = r.result;
      if (!d.objectStoreNames.contains('chats')) d.createObjectStore('chats', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
    };
    r.onsuccess = function () { res(r.result); };
    r.onerror = function () { rej(r.error); };
  });
}
function tx(store, mode, fn) {
  return new Promise(function (res, rej) {
    if (!db) return res(null);
    var t = db.transaction(store, mode), s = t.objectStore(store), out = fn(s);
    t.oncomplete = function () { res(out && 'result' in out ? out.result : out); };
    t.onerror = function () { rej(t.error); };
  });
}
var kvGet = function (k) { return tx('kv', 'readonly', function (s) { return s.get(k); }); };
var kvSet = function (k, v) { return tx('kv', 'readwrite', function (s) { s.put(v, k); }).catch(function () {}); };
var allChats = function () { return tx('chats', 'readonly', function (s) { return s.getAll(); }).then(function (l) { return (l || []).sort(function (a, b) { return b.updated - a.updated; }); }); };
var saveChat = function (c) { c.updated = Date.now(); return tx('chats', 'readwrite', function (s) { s.put(c); }).catch(function (e) { logError('saving chat', e); }); };
var deleteChat = function (id) { return tx('chats', 'readwrite', function (s) { s.delete(id); }); };

/* ---------- status chip ---------- */
function setStatus(kind, text) {
  var c = $('statusChip');
  c.className = 'chip ' + kind + (navigator.onLine ? '' : ' offline');
  $('statusText').textContent = text;
}
function refreshStatus() {
  if (state.loading) return;
  if (!state.webgpu) return setStatus('err', 'Can’t run on this browser');
  if (!state.engine) return setStatus('', state.lastModel ? 'Asleep · tap to wake' : 'No brain yet');
  var m = byKey(state.loadedKey);
  setStatus('ready', navigator.onLine ? m.name + ' · on this iPhone' : 'Offline · still working');
}
addEventListener('online', refreshStatus);
addEventListener('offline', refreshStatus);
$('statusChip').addEventListener('click', function () {
  if (!state.engine && !state.loading && state.lastModel) loadModel(byKey(state.lastModel));
  else openSheet('labSheet');
});

/* ---------- loading a brain ---------- */
async function loadModel(m, onProgress) {
  if (state.loading) return false;
  state.loading = true; renderModels();
  var id = modelId(m);
  var cached = false;
  try { cached = await webllm.hasModelInCache(id, STORE); } catch (e) {}
  localStorage.setItem('hush.pending', m.key);
  $('loadbar').hidden = false; $('loadFill').style.width = '0';
  setStatus('busy', cached ? 'Waking up ' + m.name + '…' : 'Downloading ' + m.name + '…');
  var t0 = performance.now();
  try {
    if (state.engine) { await state.engine.unload(); state.engine = null; state.loadedKey = null; }
    await askToKeep();
    var progress = function (r) {
      var pct = Math.round(r.progress * 100), t = r.text || '';
      var mbm = t.match(/(\d+)\s*MB/);
      var label = /shader|GPU/i.test(t) ? 'Warming up…'
        : cached ? 'Waking up ' + m.name + '… ' + pct + '%'
        : 'Downloading ' + m.name + '… ' + pct + '%';
      $('loadFill').style.width = pct + '%';
      setStatus('busy', label);
      if (onProgress) onProgress(r.progress, label + (mbm && !cached ? ' · ' + mbm[1] + ' MB' : ''));
    };
    // Big brains get a shorter memory of the chat, so they fit in Safari's share of the phone's memory.
    state.engine = await webllm.CreateMLCEngine(id, { initProgressCallback: progress, appConfig: STORE }, m.ctx ? { context_window_size: m.ctx } : undefined);
    if (CAN_OPFS) webllm.deleteModelAllInfoInCache(id, OLD_STORE).catch(function () {});
    state.loadedKey = m.key; state.lastModel = m.key; state.cached[m.key] = true;
    state.stats.loadSecs = Math.round((performance.now() - t0) / 1000);
    state.stats.loadFrom = cached ? 'phone' : 'internet';
    kvSet('lastModel', m.key);
    return true;
  } catch (err) {
    state.engine = null; state.loadedKey = null;
    var msg = logError('loading ' + m.name, err);
    if (LOST.test(msg) && !onProgress && hardRestart(false)) return false;
    var plain = /memory|allocation|device (was )?lost|OOM/i.test(msg) ? m.name + ' is too big for this iPhone’s memory. Try a smaller brain.'
      : /network|fetch|Failed to load/i.test(msg) ? 'The download stopped. Check the internet and try again.'
      : /quota|storage/i.test(msg) ? 'Not enough storage space for ' + m.name + '.'
      : 'Couldn’t load ' + m.name + '. Details are in the Lab.';
    toast(plain);
    if (onProgress) onProgress(0, plain);
    return false;
  } finally {
    localStorage.removeItem('hush.pending');
    if (state.engine) sessionStorage.removeItem('hush.restarted');
    state.loading = false; $('loadbar').hidden = true;
    refreshStatus(); renderModels(); renderDiag(); updateStorage();
  }
}

// Ask iOS not to clear Hush's storage when space runs low.
async function askToKeep() {
  if (!navigator.storage) return;
  try {
    state.persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    if (!state.persisted && navigator.storage.persist) state.persisted = await navigator.storage.persist();
  } catch (e) {}
  renderDiag();
}

// Some brains can 'think out loud' first. Hush asks them not to, and hides it if they do.
function stripThinking(t) { return t.replace(/<think>[\s\S]*?(<\/think>\s*|$)/g, '').replace(/^\s+/, ''); }

/* ---------- conversation ---------- */
function newChat() {
  state.chat = { id: 'c' + Date.now() + Math.random().toString(36).slice(2, 6), title: 'New chat', created: Date.now(), updated: Date.now(), messages: [] };
  renderChat();
}

function escapeHTML(s) { return s.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function inline(s) {
  return s.replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?]|$)/g, '$1<em>$2</em>');
}
function renderMarkdown(src) {
  src = stripThinking(src);
  var out = [], parts = escapeHTML(src).split(/```/);
  parts.forEach(function (part, i) {
    if (i % 2) { out.push('<pre><code>' + part.replace(/^[\w+-]*\n/, '') + '</code></pre>'); return; }
    part.split(/\n{2,}/).forEach(function (block) {
      block = block.replace(/^\n+|\n+$/g, '');
      if (!block) return;
      var lines = block.split('\n');
      if (lines.every(function (l) { return /^\s*[-*•]\s+/.test(l); })) {
        out.push('<ul>' + lines.map(function (l) { return '<li>' + inline(l.replace(/^\s*[-*•]\s+/, '')) + '</li>'; }).join('') + '</ul>');
      } else if (lines.every(function (l) { return /^\s*\d+[.)]\s+/.test(l); })) {
        out.push('<ol>' + lines.map(function (l) { return '<li>' + inline(l.replace(/^\s*\d+[.)]\s+/, '')) + '</li>'; }).join('') + '</ol>');
      } else if (/^#{1,6}\s/.test(block)) {
        var h = lines.shift().replace(/^#+\s*/, '');
        out.push('<h4>' + inline(h) + '</h4>' + (lines.length ? '<p>' + inline(lines.join('<br>')) + '</p>' : ''));
      } else {
        out.push('<p>' + inline(lines.join('<br>')) + '</p>');
      }
    });
  });
  return out.join('');
}

function msgNode(m) {
  if (m.role === 'user') {
    var u = el('div', 'msg user');
    if (m.content.length <= 600) { u.textContent = m.content; return u; }
    var body = el('span', null, m.content.slice(0, 360).replace(/\s+\S*$/, '') + '…');
    var more = el('button', 'more', 'Show all ' + m.content.split(/\s+/).length.toLocaleString() + ' words'); more.type = 'button';
    more.onclick = function () {
      var open = more.dataset.open === '1';
      body.textContent = open ? m.content.slice(0, 360).replace(/\s+\S*$/, '') + '…' : m.content;
      more.textContent = open ? 'Show all ' + m.content.split(/\s+/).length.toLocaleString() + ' words' : 'Show less';
      more.dataset.open = open ? '0' : '1';
    };
    u.appendChild(body); u.appendChild(more);
    return u;
  }
  var wrap = el('div', 'msg ai');
  wrap.innerHTML = renderMarkdown(m.content || '');
  if (m.stopped) wrap.appendChild(el('p', 'thinking', '(stopped)'));
  return wrap;
}
function toolsFor(m, isLast) {
  var t = el('div', 'msg-tools');
  var copy = el('button', null, 'Copy'); copy.type = 'button';
  copy.onclick = function () { navigator.clipboard.writeText(m.content).then(function () { toast('Copied'); }); };
  t.appendChild(copy);
  if (isLast) {
    var again = el('button', null, 'Try again'); again.type = 'button';
    again.onclick = function () { regenerate(); };
    t.appendChild(again);
  }
  return t;
}
function renderChat() {
  var box = $('messages'); box.textContent = '';
  var msgs = state.chat ? state.chat.messages : [];
  $('empty').hidden = msgs.length > 0;
  msgs.forEach(function (m, i) {
    box.appendChild(msgNode(m));
    if (m.role === 'assistant' && m.content) box.appendChild(toolsFor(m, i === msgs.length - 1));
  });
  scrollDown(true);
}
function scrollDown(force) {
  var c = $('chat');
  if (force || c.scrollHeight - c.scrollTop - c.clientHeight < 160) c.scrollTop = c.scrollHeight;
}

// Brains read about 4,096 word-pieces at once, answer included. Roughly 3 characters per piece, to be safe.
function contextSize() { var m = byKey(state.loadedKey); return (m && m.ctx) || 4096; }
function answerLength() { return Math.min(state.settings.maxTokens, Math.floor(contextSize() / 2)); }
function charBudget(shrink) {
  var persona = (state.settings.persona || DEFAULTS.persona).length / 3;
  return Math.max(1500, Math.floor((contextSize() - answerLength() - persona - 150) * 3 * (shrink || 1)));
}
function buildPrompt(shrink) {
  var budget = charBudget(shrink), used = 0, picked = [];
  state.trimmed = false;
  var msgs = state.chat.messages;
  for (var i = msgs.length - 1; i >= 0; i--) {
    var m = msgs[i];
    if (!m.content || (m.role !== 'user' && m.role !== 'assistant')) continue;
    var text = m.content;
    if (used + text.length > budget) {
      if (picked.length) break;
      text = '[The start of this message was too long to read and was cut.]\n…' + text.slice(text.length - (budget - 80));
      state.trimmed = true;
    }
    used += text.length;
    picked.unshift({ role: m.role, content: text });
  }
  if (picked.length && picked[0].role === 'assistant') picked.shift();
  var out = [{ role: 'system', content: state.settings.persona || DEFAULTS.persona }].concat(picked);
  state.lastPromptChars = out.reduce(function (n, m) { return n + m.content.length; }, 0);
  return out;
}
var LOST = /device (was )?lost|lost device|disposed|DeviceLost|GPUDevice|compatible GPU|instance (is )?(destroyed|invalid)/i;
// A lost graphics chip can only be fully reset by reloading the page. Do it once, then carry on.
function hardRestart(retry) {
  if (sessionStorage.getItem('hush.restarted')) return false;
  sessionStorage.setItem('hush.restarted', '1');
  if (retry) sessionStorage.setItem('hush.retry', state.chat ? state.chat.id : '1');
  location.reload();
  return true;
}

async function ensureEngine() {
  if (state.engine) return true;
  var m = byKey(state.lastModel) || MODELS[1];
  if (!state.cached[m.key] && !navigator.onLine) { toast('No brain downloaded yet, and you’re offline.'); return false; }
  return loadModel(m);
}

async function send(text) {
  if (state.generating || !text.trim()) return;
  if (!state.chat) newChat();
  state.chat.messages.push({ role: 'user', content: text.trim() });
  if (state.chat.title === 'New chat') state.chat.title = text.trim().slice(0, 48);
  renderChat(); saveChat(state.chat);
  await answer();
}

async function regenerate() {
  if (state.generating) return;
  var msgs = state.chat.messages;
  if (msgs.length && msgs[msgs.length - 1].role === 'assistant') msgs.pop();
  renderChat();
  await answer();
}

async function answer() {
  state.generating = true; setComposerBusy(true);
  var reply = { role: 'assistant', content: '' };
  var node = el('div', 'msg ai typing');
  node.appendChild(el('p', 'thinking', state.engine ? '' : 'Waking up…'));
  $('messages').appendChild(node); scrollDown(true);
  try {
    if (!(await ensureEngine())) { node.remove(); return; }
    state.chat.messages.push(reply);
    node.innerHTML = '';
    var t0 = performance.now(), first = 0, count = 0, usage = null, pending = false;
    var make = async function (shrink) {
      // Start each answer with a clean slate: the brain re-reads the chat instead of continuing
      // from its last answer, which is the step that trips Juniper on follow-up questions.
      await state.engine.resetChat();
      return state.engine.chat.completions.create({
        messages: buildPrompt(shrink), stream: true, stream_options: { include_usage: true },
        temperature: state.settings.temperature, max_tokens: answerLength(),
        extra_body: byKey(state.loadedKey).think ? { enable_thinking: false } : undefined
      });
    };
    var stream;
    try { stream = await make(1); }
    catch (e) { if (/exceed context window/i.test(String(e && e.message))) stream = await make(0.6); else throw e; }
    if (state.trimmed) toast(byKey(state.loadedKey).name + ' can only read about ' + Math.round(charBudget() / 6 / 100) * 100 + ' words at once, so it read the last part.');
    for await (var chunk of stream) {
      var d = chunk.choices && chunk.choices[0] && chunk.choices[0].delta && chunk.choices[0].delta.content;
      if (d) {
        if (!first) first = performance.now();
        count++; reply.content += d;
        if (!pending) {
          pending = true;
          requestAnimationFrame(function () { pending = false; node.innerHTML = renderMarkdown(reply.content); scrollDown(); });
        }
      }
      if (chunk.usage) usage = chunk.usage;
    }
    reply.content = stripThinking(reply.content);
    var ex = usage && usage.extra || {};
    state.stats.speed = ex.decode_tokens_per_s || (first ? count / ((performance.now() - first) / 1000) : 0);
    state.stats.firstWord = ex.time_to_first_token_s || (first ? (first - t0) / 1000 : 0);
    state.stats.promptTokens = usage ? usage.prompt_tokens : null;
    state.stats.replyTokens = usage ? usage.completion_tokens : count;
  } catch (err) {
    var msg = logError('answering (' + (state.lastPromptChars || 0) + ' characters to read)', err);
    if (LOST.test(msg) || /memory|GPU/i.test(msg)) {
      state.engine = null; state.loadedKey = null;
      state.chat.messages = state.chat.messages.filter(function (m) { return m.role !== 'assistant' || m.content; });
      await saveChat(state.chat);
      if (hardRestart(true)) return;
      state.chat.messages.push({ role: 'note', content: 'The brain fell asleep because the iPhone took its memory back. Tap “Try again” to wake it.' });
    } else {
      state.chat.messages.push({ role: 'note', content: 'Something went wrong. Details are in the Lab.' });
    }
  } finally {
    if (state.chat) {
      state.chat.messages = state.chat.messages.filter(function (m) { return m.role !== 'assistant' || m.content; });
      var notes = state.chat.messages.filter(function (m) { return m.role === 'note'; });
      renderChat();
      notes.forEach(function (n) { $('messages').appendChild(el('div', 'msg note err', n.content)); });
      state.chat.messages = state.chat.messages.filter(function (m) { return m.role !== 'note'; });
      if (notes.length && state.chat.messages.length) {
        var retry = el('div', 'msg-tools'), b = el('button', null, 'Try again'); b.type = 'button';
        b.onclick = function () { regenerate(); }; retry.appendChild(b); retry.style.alignSelf = 'center';
        $('messages').appendChild(retry);
      }
      scrollDown(true);
      saveChat(state.chat);
    }
    state.generating = false; setComposerBusy(false); refreshStatus(); renderDiag();
  }
}

function setComposerBusy(b) { $('sendBtn').hidden = b; $('stopBtn').hidden = !b; }
$('stopBtn').addEventListener('click', function () { if (state.engine) state.engine.interruptGenerate(); });

var input = $('input');
function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 140) + 'px'; }
input.addEventListener('input', autosize);
input.addEventListener('keydown', function (e) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover: hover)').matches) { e.preventDefault(); $('composer').requestSubmit(); }
});
$('composer').addEventListener('submit', function (e) {
  e.preventDefault();
  var t = input.value; if (!t.trim() || state.generating) return;
  input.value = ''; autosize(); send(t);
});

IDEAS.forEach(function (idea) {
  var b = el('button', null, idea); b.type = 'button';
  b.onclick = function () {
    if (/…$/.test(idea)) { input.value = idea.replace('…', ''); autosize(); input.focus(); }
    else send(idea);
  };
  $('ideas').appendChild(b);
});

/* ---------- sheets ---------- */
function openSheet(id) {
  closeSheets();
  $(id).classList.add('open'); $(id).setAttribute('aria-hidden', 'false'); $('scrim').hidden = false;
  if (id === 'chatsSheet') renderChatList();
  if (id === 'labSheet') { renderModels(); renderDiag(); updateStorage(); }
}
function closeSheets() {
  ['chatsSheet', 'labSheet'].forEach(function (id) { $(id).classList.remove('open'); $(id).setAttribute('aria-hidden', 'true'); });
  $('scrim').hidden = true;
}
$('chatsBtn').onclick = function () { openSheet('chatsSheet'); };
$('labBtn').onclick = function () { openSheet('labSheet'); };
$('scrim').onclick = closeSheets;
document.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = closeSheets; });
$('newChatBtn').onclick = function () { if (state.generating) return; newChat(); closeSheets(); input.focus(); };

function when(ts) {
  var d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
async function renderChatList() {
  var ul = $('chatList'); ul.textContent = '';
  var list = (await allChats()).filter(function (c) { return c.messages.length; });
  if (!list.length) { ul.appendChild(el('li', 'none', 'No saved chats yet.')); return; }
  list.forEach(function (c) {
    var li = el('li', state.chat && state.chat.id === c.id ? 'current' : '');
    var open = el('button', 'open'); open.type = 'button';
    open.appendChild(el('span', 't', c.title)); open.appendChild(el('span', 'd', when(c.updated)));
    open.onclick = function () { if (state.generating) return; state.chat = c; renderChat(); closeSheets(); };
    var del = el('button', 'del'); del.type = 'button'; del.setAttribute('aria-label', 'Delete chat');
    del.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';
    del.onclick = async function () {
      if (state.generating && state.chat && state.chat.id === c.id) return;
      await deleteChat(c.id);
      if (state.chat && state.chat.id === c.id) newChat();
      renderChatList(); toast('Chat deleted');
    };
    li.appendChild(open); li.appendChild(del); ul.appendChild(li);
  });
}

/* ---------- lab ---------- */
function renderModels() {
  var box = $('modelList'); box.textContent = '';
  MODELS.forEach(function (m) {
    var row = el('div', 'model' + (state.loadedKey === m.key ? ' current' : ''));
    row.appendChild(el('span', 'sz', m.size));
    var inf = el('span', 'inf');
    var nm = el('span', 'nm', m.name + ' ');
    if (m.badge) nm.appendChild(el('span', 'badge' + (m.warn ? ' warn' : ''), m.badge));
    inf.appendChild(nm);
    var status = state.loadedKey === m.key ? 'In use' : state.cached[m.key] ? 'Downloaded' : 'Not downloaded';
    inf.appendChild(el('span', 'sb', m.blurb + ' Needs about ' + memGB(m) + '. ' + status + '.'));
    row.appendChild(inf);
    var act = el('span', 'act');
    if (state.loadedKey !== m.key) {
      var use = el('button', null, state.cached[m.key] ? 'Use' : 'Download'); use.type = 'button';
      use.disabled = state.loading || state.generating;
      use.onclick = function () { loadModel(m); };
      act.appendChild(use);
      if (state.cached[m.key]) {
        var del = el('button', 'del', 'Delete'); del.type = 'button';
        del.disabled = state.loading;
        del.onclick = async function () {
          try { await webllm.deleteModelAllInfoInCache(modelId(m), STORE); } catch (e) { logError('deleting', e); }
          state.cached[m.key] = false; renderModels(); updateStorage(); toast(m.name + ' deleted');
        };
        act.appendChild(del);
      }
    }
    row.appendChild(act);
    box.appendChild(row);
  });
  $('unloadBtn').disabled = !state.engine || state.loading || state.generating;
}
$('unloadBtn').onclick = async function () {
  if (!state.engine || state.generating) return;
  try { await state.engine.unload(); } catch (e) {}
  state.engine = null; state.loadedKey = null; refreshStatus(); renderModels(); renderDiag(); toast('Brain asleep. Memory freed.');
};

function renderSettings() {
  var s = state.settings;
  $('temp').value = s.temperature; $('tempVal').textContent = (+s.temperature).toFixed(1);
  $('maxLen').value = s.maxTokens; $('lenVal').textContent = '~' + Math.round(s.maxTokens * 0.75) + ' words';
  $('persona').value = s.persona;
}
function saveSettings() { kvSet('settings', state.settings); }
$('temp').oninput = function () { state.settings.temperature = +this.value; renderSettings(); saveSettings(); };
$('maxLen').oninput = function () { state.settings.maxTokens = +this.value; renderSettings(); saveSettings(); };
$('persona').onchange = function () { state.settings.persona = this.value.trim() || DEFAULTS.persona; saveSettings(); };
$('resetStyle').onclick = function () { state.settings = Object.assign({}, DEFAULTS); renderSettings(); saveSettings(); toast('Back to defaults'); };

function renderDiag() {
  var ua = navigator.userAgent, v = ua.match(/Version\/([\d.]+)/);
  var m = byKey(state.loadedKey), s = state.stats;
  var rows = [
    ['Hush version', String(HUSH_VERSION)],
    ['Browser', v ? 'Safari ' + v[1] : 'Other'],
    ['Home Screen app', isStandalone() ? 'Yes' : 'No (in Safari)'],
    ['Graphics chip', state.webgpu ? 'WebGPU on' + (state.gpu ? ' (' + state.gpu + ')' : '') : 'Not available'],
    ['Fast maths (16-bit)', state.f16 ? 'Yes' : 'No'],
    ['Brains kept in', CAN_OPFS ? 'Private files (sturdy)' : 'Browser cache'],
    ['Protected from clean-up', state.persisted ? 'Yes' : 'Not yet'],
    ['Internet', navigator.onLine ? 'Connected (not used for chats)' : 'Offline'],
    ['Brain', m ? m.name + ' · ' + modelId(m) : 'None loaded'],
    ['Memory it needs', m ? memGB(m) : '–'],
    ['Last load', s.loadSecs != null ? s.loadSecs + ' s from ' + s.loadFrom : '–'],
    ['Speed', s.speed ? s.speed.toFixed(1) + ' word-pieces/s' : '–'],
    ['First word after', s.firstWord ? s.firstWord.toFixed(1) + ' s' : '–'],
    ['Last question size', s.promptTokens != null ? s.promptTokens + ' word-pieces' : '–'],
    ['Last answer size', s.replyTokens != null ? s.replyTokens + ' word-pieces' : '–']
  ];
  var dl = $('diag'); dl.textContent = '';
  rows.forEach(function (r) { dl.appendChild(el('dt', null, r[0])); dl.appendChild(el('dd', null, r[1])); });
  $('errors').textContent = state.errors.length ? 'Recent problems:\n' + state.errors.join('\n') : '';
  state.diagText = rows.map(function (r) { return r[0] + ': ' + r[1]; }).join('\n') + '\n' + navigator.userAgent +
    (state.errors.length ? '\nRecent problems:\n' + state.errors.join('\n') : '\nNo recent problems.');
}

async function updateStorage() {
  if (!navigator.storage || !navigator.storage.estimate) return;
  try {
    var e = await navigator.storage.estimate();
    $('storageInfo').textContent = 'Hush is using about ' + (e.usage / 1073741824).toFixed(2) + ' GB of ' + (e.quota / 1073741824).toFixed(0) + ' GB it may use.';
  } catch (err) {}
}
$('copyDiag').onclick = function () {
  renderDiag();
  navigator.clipboard.writeText('Hush details\n' + state.diagText).then(function () { toast('Copied. Paste it to Claude.'); });
};
$('wipeChats').onclick = async function () {
  if (state.generating) return;
  if (!confirm('Delete all chats? This can’t be undone.')) return;
  await tx('chats', 'readwrite', function (s) { s.clear(); });
  newChat(); renderChatList(); toast('All chats deleted');
};
$('wipeModels').onclick = async function () {
  if (state.generating || state.loading) return;
  if (state.engine) { try { await state.engine.unload(); } catch (e) {} state.engine = null; state.loadedKey = null; }
  for (var m of MODELS) for (var id of [m.f16, m.f32]) { for (var st of [STORE, OLD_STORE]) { try { await webllm.deleteModelAllInfoInCache(id, st); } catch (e) {} } }
  MODELS.forEach(function (m) { state.cached[m.key] = false; });
  state.lastModel = null; kvSet('lastModel', null);
  refreshStatus(); renderModels(); updateStorage(); toast('All brains deleted');
  showSetup();
};

/* ---------- backup to / from Files ---------- */
// All brains live under one folder in Hush's private files. A backup is that folder packed into one .tar file.
var STORE_DIR = 'tvmjs-opfs-store';
async function listStore() {
  var out = [], root = await navigator.storage.getDirectory(), top;
  try { top = await root.getDirectoryHandle(STORE_DIR); } catch (e) { return out; }
  async function walk(dir, path) {
    for await (var entry of dir.entries()) {
      var name = entry[0], h = entry[1];
      if (h.kind === 'directory') await walk(h, path + name + '/');
      else out.push({ path: path + name, file: await h.getFile() });
    }
  }
  await walk(top, STORE_DIR + '/');
  return out;
}
function tarHeader(path, size) {
  var b = new Uint8Array(512), enc = new TextEncoder();
  var name = path, prefix = '';
  if (path.length > 99) { var i = path.lastIndexOf('/'); prefix = path.slice(0, i); name = path.slice(i + 1); }
  function put(str, off, len) { var bytes = enc.encode(str); b.set(bytes.subarray(0, len), off); }
  function oct(n, len) { return n.toString(8).padStart(len - 1, '0') + '\0'; }
  put(name, 0, 100); put(oct(420, 8), 100, 8); put(oct(0, 8), 108, 8); put(oct(0, 8), 116, 8);
  put(oct(size, 12), 124, 12); put(oct(Math.floor(Date.now() / 1000), 12), 136, 12);
  put('        ', 148, 8); put('0', 156, 1); put('ustar\0', 257, 6); put('00', 263, 2); put(prefix, 345, 155);
  var sum = 0; for (var k = 0; k < 512; k++) sum += b[k];
  put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return b;
}
async function saveBrains() {
  var files = await listStore();
  if (!files.length) { toast('No brains downloaded yet.'); return; }
  $('backupText').textContent = 'Packing…';
  var parts = [], total = 0;
  files.forEach(function (f) {
    parts.push(tarHeader(f.path, f.file.size), f.file);
    var pad = (512 - f.file.size % 512) % 512;
    if (pad) parts.push(new Uint8Array(pad));
    total += f.file.size;
  });
  parts.push(new Uint8Array(1024));
  var names = MODELS.filter(function (m) { return state.cached[m.key]; }).map(function (m) { return m.name; }).join(' + ') || 'brains';
  var out = new File(parts, 'Hush ' + names + '.tar', { type: 'application/x-tar' });
  $('backupText').textContent = 'Ready: ' + (total / 1073741824).toFixed(2) + ' GB. Choose “Save to Files”.';
  try {
    if (navigator.canShare && navigator.canShare({ files: [out] })) { await navigator.share({ files: [out] }); return; }
  } catch (e) { if (e && e.name === 'AbortError') { $('backupText').textContent = ''; return; } logError('saving brains', e); }
  var a = document.createElement('a'); a.href = URL.createObjectURL(out); a.download = out.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
}
async function loadBrainsFrom(file, show) {
  var root = await navigator.storage.getDirectory(), dec = new TextDecoder();
  var off = 0, count = 0;
  function str(bytes, a, n) { return dec.decode(bytes.subarray(a, a + n)).replace(/\0.*$/s, ''); }
  while (off + 512 <= file.size) {
    var head = new Uint8Array(await file.slice(off, off + 512).arrayBuffer());
    if (head.every(function (x) { return x === 0; })) break;
    var name = str(head, 0, 100), prefix = str(head, 345, 155), size = parseInt(str(head, 124, 12).trim(), 8) || 0;
    var path = prefix ? prefix + '/' + name : name;
    off += 512;
    if (path.indexOf(STORE_DIR + '/') === 0 && path.indexOf('..') < 0 && head[156] !== 53) {
      var bits = path.split('/'), dir = root;
      for (var i = 0; i < bits.length - 1; i++) dir = await dir.getDirectoryHandle(bits[i], { create: true });
      var fh = await dir.getFileHandle(bits[bits.length - 1], { create: true });
      var w = await fh.createWritable();
      await w.write(file.slice(off, off + size)); await w.close();
      count++;
      show(Math.round(off / file.size * 100));
    }
    off += size + (512 - size % 512) % 512;
  }
  return count;
}
function pickBrainFile(onDone) {
  var input = $('brainFile');
  input.value = '';
  input.onchange = async function () {
    var f = input.files && input.files[0];
    if (!f) return;
    var show = function (pct) { $('backupText').textContent = 'Loading… ' + pct + '%'; $('setupText').textContent = 'Loading from Files… ' + pct + '%'; };
    $('setupProgress').hidden = $('setup').hidden;
    try {
      var n = await loadBrainsFrom(f, show);
      if (!n) throw new Error('No Hush brains found in that file.');
      for (var m of MODELS) { try { state.cached[m.key] = await webllm.hasModelInCache(modelId(m), STORE); } catch (e) {} }
      $('backupText').textContent = 'Loaded. ' + MODELS.filter(function (m) { return state.cached[m.key]; }).map(function (m) { return m.name; }).join(', ') + ' ready.';
      renderModels(); updateStorage();
      if (onDone) onDone();
    } catch (e) {
      var msg = logError('loading brains from Files', e);
      $('backupText').textContent = $('setupText').textContent = 'Couldn’t load that file. ' + msg.slice(0, 120);
    }
  };
  input.click();
}
$('saveBrains').onclick = function () { saveBrains().catch(function (e) { $('backupText').textContent = 'Couldn’t save: ' + logError('saving brains', e).slice(0, 120); }); };
$('loadBrains').onclick = function () { pickBrainFile(null); };
$('setupLoad').onclick = function () {
  pickBrainFile(async function () {
    var m = MODELS.find(function (x) { return state.cached[x.key] && x.key === 'llama1'; }) || MODELS.find(function (x) { return state.cached[x.key]; });
    if (m && await loadModel(m, function (p, label) { $('setupFill').style.width = Math.round(p * 100) + '%'; $('setupText').textContent = label; })) {
      $('setup').hidden = true; toast(m.name + ' is ready');
    }
  });
};

/* ---------- first-run setup ---------- */
function isStandalone() { return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches; }
var setupPick = 'llama1';
function renderSetupModels() {
  var box = $('setupModels'); box.textContent = '';
  MODELS.forEach(function (m) {
    var row = el('button', 'model pick' + (setupPick === m.key ? ' sel' : '')); row.type = 'button';
    row.appendChild(el('span', 'radio'));
    var inf = el('span', 'inf');
    inf.appendChild(el('span', 'nm', m.name + ' · ' + m.size));
    inf.appendChild(el('span', 'sb', m.blurb));
    row.appendChild(inf);
    if (m.badge) { var a = el('span', 'act'); a.appendChild(el('span', 'badge' + (m.warn ? ' warn' : ''), m.badge)); row.appendChild(a); }
    row.onclick = function () { if (state.loading) return; setupPick = m.key; renderSetupModels(); };
    box.appendChild(row);
  });
}
function showSetup(note) {
  $('setup').hidden = false;
  $('homeTip').hidden = isStandalone() || !/iPhone|iPad/.test(navigator.userAgent);
  if (note) { $('setupNote').textContent = note; $('setupNote').hidden = false; }
  $('setupLoad').hidden = !CAN_OPFS;
  renderSetupModels();
}
$('setupGo').onclick = async function () {
  var m = byKey(setupPick);
  $('setupGo').disabled = true; $('setupProgress').hidden = false;
  var ok = await loadModel(m, function (p, label) {
    $('setupFill').style.width = Math.round(p * 100) + '%'; $('setupText').textContent = label;
  });
  $('setupGo').disabled = false;
  if (ok) { $('setup').hidden = true; $('setupProgress').hidden = true; input.focus(); toast(m.name + ' is ready'); }
};

/* ---------- start ---------- */
async function checkGPU() {
  if (!navigator.gpu) return false;
  try {
    var a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!a) return false;
    state.f16 = a.features.has('shader-f16');
    var i = a.info || {}; state.gpu = [i.vendor, i.architecture].filter(Boolean).join(' ');
    return true;
  } catch (e) { return false; }
}

async function start() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  try { db = await openDB(); } catch (e) { logError('opening storage', e); }
  var saved = await kvGet('settings').catch(function () { return null; });
  if (saved) state.settings = Object.assign({}, DEFAULTS, saved);
  renderSettings();
  state.lastModel = await kvGet('lastModel').catch(function () { return null; });

  var chats = await allChats().catch(function () { return []; });
  state.chat = chats.find(function (c) { return c.messages.length; }) || null;
  if (!state.chat) newChat(); else renderChat();

  state.webgpu = await checkGPU();
  if (!state.webgpu) {
    setStatus('err', 'Can’t run on this browser');
    showSetup('This browser can’t use the graphics chip, so Hush can’t think here. On iPhone you need iOS 26 or later.');
    $('setupGo').disabled = true; renderDiag(); return;
  }
  for (var m of MODELS) { try { state.cached[m.key] = await webllm.hasModelInCache(modelId(m), STORE); } catch (e) {} }
  askToKeep();
  $('backupBox').hidden = !CAN_OPFS;

  var crashed = localStorage.getItem('hush.pending');
  localStorage.removeItem('hush.pending');
  var crashNote = crashed && byKey(crashed) ? 'Last time Hush closed while loading ' + byKey(crashed).name + '. It’s probably too big for this iPhone, so pick a smaller one.' : '';

  refreshStatus(); renderDiag();
  var last = byKey(state.lastModel);
  if (last && state.cached[last.key] && !crashNote) {
    var retry = sessionStorage.getItem('hush.retry');
    sessionStorage.removeItem('hush.retry');
    loadModel(last).then(function (ok) {
      var msgs = state.chat ? state.chat.messages : [];
      if (ok && retry && msgs.length && msgs[msgs.length - 1].role === 'user') answer();
    });
  } else if (!MODELS.some(function (m) { return state.cached[m.key]; })) {
    showSetup(crashNote);
  } else {
    if (crashNote) toast(crashNote);
    refreshStatus();
  }
}

// iOS may take the graphics chip back while Hush is in the background.
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible') { refreshStatus(); }
});

start();
