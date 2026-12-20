import * as webllm from './vendor/web-llm.js';

var $ = function (id) { return document.getElementById(id); };

/* The three test models, smallest first. Each has a 16-bit and a 32-bit build;
   the 32-bit one is used when the phone's graphics chip lacks the 16-bit mode. */
var MODELS = [
  { key: 'tiny',  label: 'Tiny',   size: '360M', about: 'SmolLM2 · 360 million',
    f16: 'SmolLM2-360M-Instruct-q4f16_1-MLC',   f32: 'SmolLM2-360M-Instruct-q4f32_1-MLC' },
  { key: 'small', label: 'Small',  size: '0.5B', about: 'Qwen 2.5 · half a billion',
    f16: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',   f32: 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC' },
  { key: 'big',   label: 'Bigger', size: '1B',   about: 'Llama 3.2 · 1 billion',
    f16: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',   f32: 'Llama-3.2-1B-Instruct-q4f32_1-MLC' }
];
var TEST_PROMPT = 'In two short sentences, explain why the sky is blue.';
var LS_RESULTS = 'lab.results', LS_PENDING = 'lab.pending';

var env = { safari: '', webgpu: false, f16: false, gpu: '', maxBuf: 0, maxBind: 0, quotaGB: 0 };
var engine = null, engineModel = null, busy = false, chatting = false, history = [];
var results = load(LS_RESULTS, {});

function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
function mb(bytes) { return Math.round(bytes / 1048576) + ' MB'; }
function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function modelId(m) { return env.f16 ? m.f16 : m.f32; }
function memNeeded(m) {
  var rec = webllm.prebuiltAppConfig.model_list.find(function (r) { return r.model_id === modelId(m); });
  return rec && rec.vram_required_MB ? (rec.vram_required_MB / 1024).toFixed(1) + ' GB' : '?';
}

/* ---------- Step 1: quick check ---------- */

function addCheck(state, what, val) {
  var li = el('li');
  li.appendChild(el('span', 'mark ' + state, { ok: '✓', bad: '✕', meh: '!', wait: '…' }[state]));
  var w = el('span', 'what', what);
  if (val) w.appendChild(el('span', 'val', val));
  li.appendChild(w);
  $('checks').appendChild(li);
}

async function runChecks() {
  var ua = navigator.userAgent;
  var v = ua.match(/Version\/(\d+(\.\d+)?)/);
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  env.safari = v ? v[1] : '';
  var device = isIOS ? (/iPad/.test(ua) ? 'iPad' : 'iPhone') : (/Mac/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android' : 'Computer');
  env.device = device;

  if (env.safari) {
    var major = parseFloat(env.safari);
    addCheck(major >= 26 ? 'ok' : 'bad', 'Safari ' + env.safari + ' on ' + device,
      major >= 26 ? 'New enough for this test.' : 'Needs iOS 26 or later. Update in Settings › General › Software Update.');
  } else {
    addCheck('meh', 'Browser: not Safari', 'Fine for a preview, but the real test is Safari on your iPhone.');
  }

  if (!navigator.gpu) {
    addCheck('bad', 'Graphics chip access', 'This browser does not let web pages use the graphics chip (WebGPU).');
    verdict('bad', 'This phone or browser can’t run the AI yet. If iOS is older than 26, updating should fix it.');
    return false;
  }
  var adapter = null;
  try { adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); } catch (e) {}
  if (!adapter) {
    addCheck('bad', 'Graphics chip access', 'The browser has the feature but refused to hand over the chip.');
    verdict('bad', 'The graphics chip is not available right now. Try closing other apps and reloading.');
    return false;
  }
  env.webgpu = true;
  var info = adapter.info || {};
  env.gpu = [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || 'available';
  addCheck('ok', 'Graphics chip access', 'WebGPU is on' + (env.gpu !== 'available' ? ' (' + env.gpu + ')' : '') + '.');

  env.f16 = adapter.features.has('shader-f16');
  addCheck(env.f16 ? 'ok' : 'meh', 'Fast maths mode',
    env.f16 ? 'Supported, so the leaner versions of the models will be used.' : 'Not supported, so slightly larger versions of the models will be used.');

  env.maxBuf = adapter.limits.maxBufferSize;
  env.maxBind = adapter.limits.maxStorageBufferBindingSize;
  var bigEnough = env.maxBind >= 128 * 1048576;
  addCheck(bigEnough ? 'ok' : 'meh', 'Largest memory block allowed',
    mb(env.maxBuf) + ' per block, ' + mb(env.maxBind) + ' per binding.' + (bigEnough ? '' : ' This is tight and may stop bigger models.'));

  if (navigator.storage && navigator.storage.estimate) {
    try {
      var est = await navigator.storage.estimate();
      env.quotaGB = (est.quota || 0) / 1073741824;
      addCheck(env.quotaGB > 3 ? 'ok' : 'meh', 'Room for downloads',
        'About ' + env.quotaGB.toFixed(1) + ' GB available to this page.');
    } catch (e) {}
  }
  verdict('ok', 'Good news: the basics are in place. Now let’s see if a real model runs.');
  return true;
}

function verdict(state, text) { var p = $('checkVerdict'); p.className = 'verdict ' + state; p.textContent = text; }

/* ---------- Step 2: models ---------- */

function renderModels() {
  var box = $('models'); box.textContent = '';
  MODELS.forEach(function (m) {
    var b = el('button', 'model' + (engineModel === m.key ? ' active' : ''));
    b.type = 'button'; b.disabled = busy || !env.webgpu;
    b.appendChild(el('span', 'size', m.size));
    var info = el('span', 'info');
    info.appendChild(el('span', 'name', m.label));
    info.appendChild(el('span', 'sub', m.about + ' · needs about ' + memNeeded(m)));
    b.appendChild(info);
    var r = results[m.key];
    var tag = r ? el('span', 'tag ' + r.state, r.short) : el('span', 'tag', 'Start');
    b.appendChild(tag);
    b.addEventListener('click', function () { testModel(m); });
    box.appendChild(b);
  });
}

function stage(text, pct, detail) {
  $('runStage').textContent = text;
  if (pct != null) $('barFill').style.width = Math.round(pct * 100) + '%';
  $('runDetail').textContent = detail || '';
}

function speedWords(tps) {
  if (tps >= 8) return { state: 'ok', short: 'Smooth', text: 'Smooth: about ' + tps.toFixed(1) + ' word-pieces a second, faster than you can read.' };
  if (tps >= 3) return { state: 'meh', short: 'Slow-ish', text: 'Usable: about ' + tps.toFixed(1) + ' word-pieces a second, a bit slower than reading speed.' };
  return { state: 'bad', short: 'Too slow', text: 'Too slow: about ' + tps.toFixed(1) + ' word-pieces a second.' };
}

async function testModel(m) {
  if (busy) return;
  busy = true; renderModels();
  var id = modelId(m);
  $('run').hidden = false; $('ask').hidden = true; $('answer').hidden = true; $('speed').hidden = true;
  $('runName').textContent = m.label + ' (' + m.size + ')';
  $('run').scrollIntoView({ behavior: 'smooth', block: 'start' });
  save(LS_PENDING, { key: m.key, label: m.label, at: Date.now() });
  var t0 = performance.now();
  try {
    if (engine) { stage('Clearing the last model…', 0); await engine.unload(); engine = null; engineModel = null; }
    if (navigator.storage && navigator.storage.persist) { try { await navigator.storage.persist(); } catch (e) {} }
    var cached = false;
    try { cached = await webllm.hasModelInCache(id); } catch (e) {}
    stage(cached ? 'Loading from the phone…' : 'Downloading…', 0);
    engine = await webllm.CreateMLCEngine(id, {
      initProgressCallback: function (r) {
        var t = r.text || '';
        var label = /shader|GPU/i.test(t) ? 'Warming up the graphics chip…'
          : /cache/i.test(t) && !/fetch/i.test(t) ? 'Loading from the phone…'
          : /fetch/i.test(t) && !cached ? 'Downloading… ' + Math.round(r.progress * 100) + '%'
          : 'Loading… ' + Math.round(r.progress * 100) + '%';
        var mbm = t.match(/(\d+)\s*MB/);
        stage(label, r.progress, mbm ? mbm[1] + ' MB so far' : '');
      }
    });
    engineModel = m.key;
    var loadSecs = (performance.now() - t0) / 1000;
    stage('Answering a test question…', 1, 'Loaded in ' + Math.round(loadSecs) + ' s.');
    history = [];
    var out = await generate(TEST_PROMPT);
    localStorage.removeItem(LS_PENDING);
    var tps = out.usage && out.usage.extra ? out.usage.extra.decode_tokens_per_s : out.tps;
    var s = speedWords(tps || 0);
    $('speed').className = 'speed ' + s.state; $('speed').textContent = s.text; $('speed').hidden = false;
    stage('Done', 1, 'Loaded in ' + Math.round(loadSecs) + ' s' + (cached ? ' (from the phone)' : ' (including download)') + '.');
    results[m.key] = { state: s.state, short: s.short, label: m.label, id: id, tps: +(tps || 0).toFixed(1),
      loadSecs: Math.round(loadSecs), fromCache: cached,
      firstWordSecs: out.usage && out.usage.extra ? +out.usage.extra.time_to_first_token_s.toFixed(1) : null,
      sample: out.text.slice(0, 160) };
    $('ask').hidden = false;
  } catch (err) {
    localStorage.removeItem(LS_PENDING);
    engine = null; engineModel = null;
    var msg = String(err && err.message || err);
    var plain = /out of memory|allocation|buffer|device (was )?lost|OOM/i.test(msg) ? 'Ran out of memory.'
      : /network|fetch|Failed to load/i.test(msg) ? 'Download failed. Check the connection and try again.'
      : /storage|quota/i.test(msg) ? 'Not enough storage space for the download.'
      : 'Something went wrong.';
    stage('Didn’t work', 0, plain + ' (' + msg.slice(0, 200) + ')');
    results[m.key] = { state: 'bad', short: 'Failed', label: m.label, id: id, error: plain, detail: msg.slice(0, 300) };
  }
  save(LS_RESULTS, results);
  busy = false; renderModels(); renderResults(); updateStorage();
}

async function generate(prompt) {
  var a = $('answer');
  a.hidden = false; a.textContent = '';
  a.appendChild(el('span', 'q', prompt));
  var body = document.createTextNode(''); a.appendChild(body);
  a.classList.add('typing');
  history.push({ role: 'user', content: prompt });
  chatting = true; $('stopBtn').hidden = false; $('sendBtn').disabled = true;
  var text = '', usage = null, count = 0, tStart = 0;
  try {
    var stream = await engine.chat.completions.create({
      messages: history.slice(-6), stream: true, stream_options: { include_usage: true },
      temperature: 0.7, max_tokens: 256
    });
    for await (var chunk of stream) {
      var d = chunk.choices && chunk.choices[0] && chunk.choices[0].delta && chunk.choices[0].delta.content;
      if (d) { if (!tStart) tStart = performance.now(); count++; text += d; body.nodeValue = text; }
      if (chunk.usage) usage = chunk.usage;
    }
  } finally {
    a.classList.remove('typing');
    chatting = false; $('stopBtn').hidden = true; $('sendBtn').disabled = false;
  }
  history.push({ role: 'assistant', content: text });
  var secs = tStart ? (performance.now() - tStart) / 1000 : 0;
  return { text: text, usage: usage, tps: secs ? count / secs : 0 };
}

$('ask').addEventListener('submit', async function (e) {
  e.preventDefault();
  var q = $('askText').value.trim();
  if (!q || !engine || chatting) return;
  $('askText').value = '';
  try {
    var out = await generate(q);
    var tps = out.usage && out.usage.extra ? out.usage.extra.decode_tokens_per_s : out.tps;
    var s = speedWords(tps || 0);
    $('speed').className = 'speed ' + s.state; $('speed').textContent = s.text; $('speed').hidden = false;
  } catch (err) {
    $('runDetail').textContent = 'That one failed: ' + String(err && err.message || err).slice(0, 200);
  }
});
$('askText').addEventListener('keydown', function (e) {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('ask').requestSubmit(); }
});
$('stopBtn').addEventListener('click', function () { if (engine) engine.interruptGenerate(); });

/* ---------- Step 3: results ---------- */

function renderResults() {
  var ul = $('results'); ul.textContent = '';
  var keys = MODELS.map(function (m) { return m.key; }).filter(function (k) { return results[k]; });
  if (!keys.length) { ul.appendChild(el('li', 'empty', 'Nothing tested yet.')); $('copyBtn').disabled = true; return; }
  keys.forEach(function (k) {
    var r = results[k], li = el('li');
    li.appendChild(el('strong', null, r.label + ': ' + r.short));
    li.appendChild(document.createTextNode(r.error ? r.error
      : r.tps + ' word-pieces a second, ready in ' + r.loadSecs + ' s' + (r.fromCache ? ' from the phone' : ' including download') + '.'));
    ul.appendChild(li);
  });
  $('copyBtn').disabled = false;
}

function report() {
  var lines = ['Local AI test results', new Date().toLocaleString(),
    'Device: ' + (env.device || '?') + ', Safari ' + (env.safari || 'n/a'),
    'WebGPU: ' + (env.webgpu ? 'yes (' + env.gpu + ')' : 'no') + ', 16-bit: ' + (env.f16 ? 'yes' : 'no'),
    'Max buffer: ' + mb(env.maxBuf) + ', max binding: ' + mb(env.maxBind) + ', storage quota: ' + env.quotaGB.toFixed(1) + ' GB',
    'UA: ' + navigator.userAgent, ''];
  MODELS.forEach(function (m) {
    var r = results[m.key]; if (!r) return;
    lines.push(r.label + ' [' + r.id + ']: ' + (r.error ? 'FAILED: ' + r.error + ' / ' + r.detail
      : r.tps + ' tok/s, first word ' + r.firstWordSecs + ' s, load ' + r.loadSecs + ' s' + (r.fromCache ? ' (cached)' : ' (with download)') + ', sample: "' + r.sample + '"'));
  });
  var crash = load('lab.crashes', []);
  if (crash.length) lines.push('Page restarted while loading: ' + crash.join(', '));
  return lines.join('\n');
}

$('copyBtn').addEventListener('click', async function () {
  var text = report();
  try { await navigator.clipboard.writeText(text); }
  catch (e) {
    var t = el('textarea'); t.value = text; document.body.appendChild(t); t.select();
    document.execCommand('copy'); t.remove();
  }
  $('copied').hidden = false;
  setTimeout(function () { $('copied').hidden = true; }, 4000);
});

/* ---------- storage ---------- */

async function updateStorage() {
  if (!navigator.storage || !navigator.storage.estimate) return;
  try {
    var est = await navigator.storage.estimate();
    $('storage').textContent = 'This test is using about ' + mb(est.usage || 0) + ' on your phone.';
  } catch (e) {}
}

$('deleteBtn').addEventListener('click', async function () {
  if (busy) return;
  busy = true; renderModels();
  if (engine) { try { await engine.unload(); } catch (e) {} engine = null; engineModel = null; }
  for (var m of MODELS) {
    for (var id of [m.f16, m.f32]) { try { await webllm.deleteModelAllInfoInCache(id); } catch (e) {} }
  }
  $('run').hidden = true; $('ask').hidden = true;
  busy = false; renderModels(); updateStorage();
  $('storage').textContent = 'Downloaded models deleted.';
  setTimeout(updateStorage, 1500);
});

/* ---------- start ---------- */

(function crashCheck() {
  var p = load(LS_PENDING, null);
  if (!p) return;
  localStorage.removeItem(LS_PENDING);
  var crashes = load('lab.crashes', []); crashes.push(p.label); save('lab.crashes', crashes);
  results[p.key] = { state: 'bad', short: 'Too big', label: p.label, id: '', error: 'The page restarted while this model was loading. Safari most likely ran out of memory.', detail: 'page reloaded mid-load' };
  save(LS_RESULTS, results);
  var n = $('crashNote');
  n.textContent = 'Last time, the page restarted while “' + p.label + '” was loading. That usually means Safari ran out of memory, so that model is probably too big for this phone. Smaller ones may still work.';
  n.hidden = false;
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});

runChecks().then(function () { renderModels(); renderResults(); updateStorage(); });
renderModels(); renderResults();
