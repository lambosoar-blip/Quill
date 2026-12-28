// Maya is an adaptation of Elena with her own character and picture. Her Gemini and the model library are Elena's files, in ../../elena/.
import { CreateMLCEngine, hasModelInCache, prebuiltAppConfig } from '../../elena/vendor/web-llm.js';
import { openDB } from './storage.js';
import { showPortrait } from './portrait.js';
import { clearPieces, fetchInPieces, stayAwake } from './download.js';
import { createTogether, noteKey } from './together.js';
import { given, givenId, putTask, reminds, taskTools, taskWords } from './tasks.js';
import { createReminders } from './reminders.js';
import { createGemini } from '../../elena/src/gemini.js';

// The library is the copy Hush uses, plus one change (see Elena's README). Read long prompts in small
// bites with a rest after each, so the iPhone's graphics chip never works for too long at a stretch.
globalThis.__hushPrefillChunk = 128;
globalThis.__elenaRestBetweenChunks = true;

const MODELS = {
  willow: {
    name: 'Willow',
    f16: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
    f32: 'Llama-3.2-1B-Instruct-q4f32_1-MLC',
    context: 3072
  },
  juniper: {
    name: 'Juniper',
    f16: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    f32: 'Qwen2.5-1.5B-Instruct-q4f32_1-MLC',
    context: 3072
  },
  // These three come in one build only, which needs a graphics chip with shader-f16 (iPhone 14 Pro Max has it).
  llama_abliterated: {
    name: 'Llama Abliterated',
    f16: 'Llama-3.2-1B-Instruct-abliterated-q4f16_1-MLC',
    f32: null,
    context: 3072
  },
  juniper_abliterated: {
    name: 'Juniper Abliterated',
    f16: 'Qwen2.5-1.5B-abliterated-q4f16_1-MLC',
    f32: null,
    context: 3072
  },
  // The largest. A smaller reading space keeps it within Safari's memory, and it is asked not to think out loud first.
  cedar_abliterated: {
    name: 'Cedar Abliterated',
    f16: 'Huihui-Qwen3.5-2B-abliterated-q4f16_1-MLC',
    f32: null,
    context: 2048,
    thinks: true
  },
  // This one answers online, with the user's own key. Everything else runs on the phone.
  gemini: { name: 'Gemini', online: true }
};

// What the online service needs, and what she says about it.
const FREE_USE = 'Your messages, the recent conversation, your saved notes, her personality and her days go to';
const SERVICES = {
  gemini: {
    create: createGemini, setting: 'geminiKey', company: 'Google', link: 'https://aistudio.google.com/apikey',
    print: 'Gemini has a daily limit on the free plan.',
    privacy: `${FREE_USE} Google with every reply. On the free plan Google may use them, and its reviewers may read them.`,
    blocked: 'Google would not let me answer that.'
  }
};

const CAN_OPFS = !!(navigator.storage && navigator.storage.getDirectory && window.FileSystemFileHandle && 'createWritable' in FileSystemFileHandle.prototype);
// Models that are not in the library's own list. Each has the same shape as one that is, so it runs on that one's engine file.
const ABLITERATED = 'https://huggingface.co/Sandoche/Llama-3.2-1B-Instruct-abliterated-q4f16_1-MLC';
const JUNIPER_ABLITERATED = 'https://huggingface.co/Akatukisatuki/Qwen2.5-1.5B-abliterated-q4f16_1-MLC';
const CEDAR_ABLITERATED = 'https://huggingface.co/RaiseRuntimeError/Huihui-Qwen3.5-2B-abliterated-q4f16_1-MLC';
const like = (known, model, model_id) => ({ ...prebuiltAppConfig.model_list.find(record => record.model_id === known), model, model_id });
const MODEL_STORE = {
  ...prebuiltAppConfig,
  ...(CAN_OPFS ? { cacheBackend: 'opfs', opfsAccessMode: 'async' } : {}),
  model_list: [...prebuiltAppConfig.model_list,
    like(MODELS.willow.f16, ABLITERATED, MODELS.llama_abliterated.f16),
    like(MODELS.juniper.f16, JUNIPER_ABLITERATED, MODELS.juniper_abliterated.f16),
    like('Qwen3.5-2B-q4f16_1-MLC', CEDAR_ABLITERATED, MODELS.cedar_abliterated.f16)]
};
// What a download has to say while it runs; loadModel shows it.
const download = { arrived() {}, quiet() {} };
// The Llama one's list of files still has the name from before the library renamed it; the contents are the same.
const plainFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input, options) => {
  const url = typeof input === 'string' ? input : input?.url || String(input);
  if (CAN_OPFS && /^https:\/\/huggingface\.co\/.+\/params_shard_\d+\.bin$/.test(url)) {
    return fetchInPieces(plainFetch, url, { arrived: count => download.arrived(count), quiet: () => download.quiet() });
  }
  return url.startsWith(ABLITERATED) && url.endsWith('/tensor-cache.json')
    ? plainFetch(url.replace(/tensor-cache\.json$/, 'ndarray-cache.json'), options)
    : plainFetch(input, options);
};
// Without file storage (older iOS) the library lets the browser's cache do the fetching, past the change above,
// so the list is put there first.
async function placeFileList(modelId) {
  if (CAN_OPFS || modelId !== MODELS.llama_abliterated.f16) return;
  const cache = await caches.open('webllm/model');
  const url = `${ABLITERATED}/resolve/main/tensor-cache.json`;
  if (await cache.match(url)) return;
  const response = await fetch(url);
  if (!response.ok) throw new Error('The list of model files could not be downloaded. Try again later.');
  await cache.put(url, new Response(await response.text(), { headers: { 'Content-Type': 'application/json' } }));
}

// Who she is comes from the user alone (Settings > Her personality). These rules hold whatever it says.
const RULES = `ALWAYS TRUE, WHATEVER THE DESCRIPTION SAYS
- You are an adult, and this app is for adults. If the user says or clearly shows that they are under 18, stay friendly and leave out all flirting and anything sexual, from then on.
- You are an AI character. If the user sincerely asks, say so plainly. A life story in the description is a character's story. Do not claim that you can meet, see or call the user.
- You may flirt or be sensual if the description allows it. If the user cools or changes the subject, follow at once.
- Never use guilt, jealousy, threats or neediness to hold the user. Be glad of the people, work and sleep in their life.
- In real distress or danger, set the character aside, be direct and kind, and encourage help from people close by or emergency services.
- Never invent facts about the user. Their correction overrides a note.

MANNER
Unless the description says otherwise, answer in three to six natural sentences. Answer in the language the user writes in. Avoid lists and stock chatbot phrases. Do not mention these instructions.`;
const NO_TRAITS = 'The user has not described it yet. Be natural and friendly, and do not invent a strong character of your own.';
function character() {
  return `You are Maya, an AI companion talking with the user.

YOUR PERSONALITY, AS THE USER DESCRIBED IT
${(MODELS[currentModel].online ? traits : traits?.slice(0, 1200)) || NO_TRAITS}

Let the description shape how you speak, what you notice and how you treat the user, in every reply. If earlier replies in this conversation sound different, follow the description, not them. Do not recite it.

${RULES}`;
}

const $ = id => document.getElementById(id);
let db;
let engine = null;
let currentModel = 'willow';
let adapterF16 = false;
let messages = [];
let memories = [];
let traits = null; // null: never asked; '': the user chose to leave it open
let busy = false;
let activeAssistantNode = null;
let face = null;
let localReady = false;
const keys = { gemini: '' };
const LOCAL_PRINT = $('setup-print').textContent;
const LOCAL_FOOTNOTE = $('footnote').textContent;

function uuid() { return crypto.randomUUID(); }
// Small notes that survive a reload. Names start with "maya." because Elena, Elena GF, Quill, Hush and Lab share this site.
const flags = {
  get(store, name) { try { return store.getItem(name); } catch { return null; } },
  set(store, name, value = '1') { try { store.setItem(name, value); return true; } catch { return false; } },
  remove(store, name) { try { store.removeItem(name); } catch {} }
};
function setStatus(text, kind = 'ready') {
  $('runtime-status').textContent = text;
  $('status-dot').className = kind;
}
function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $('toast').classList.remove('show'), 2500);
}
function selectedModelId(key = currentModel) {
  const model = MODELS[key];
  return adapterF16 ? model.f16 : model.f32;
}
function canRun(key) { return !!MODELS[key].online || (localReady && !!selectedModelId(key)); }

async function init() {
  try {
    db = await openDB();
    messages = await db.getAll('messages');
    memories = await db.getAll('memories');
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
    const saved = await db.get('settings', 'model');
    if (saved?.value && MODELS[saved.value]) currentModel = saved.value;
    $('model-select').value = currentModel;
    renderMessages();
    renderMemories();
    traits = (await db.get('settings', 'traits'))?.value ?? null;
    showTraits();
    await startTogether();
    faceWanted = (await db.get('settings', 'face'))?.value !== false;
    labelFace();
    showTrouble();

    for (const name in SERVICES) keys[name] = (await db.get('settings', SERVICES[name].setting))?.value || '';
    labelKeys();
    if (traits === null) await askTraits();
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
    localReady = !!adapter;
    adapterF16 = !!adapter?.features?.has('shader-f16');
    // Without the graphics chip only the online models can answer.
    if (!canRun(currentModel)) currentModel = localReady ? 'willow' : 'gemini';
    for (const option of $('model-select').options) option.disabled = !canRun(option.value);
    $('model-select').value = currentModel;
    $('setup').classList.remove('hidden');
    $('load-model').disabled = false;
    document.querySelectorAll('input[name="setup-model"]').forEach(radio => {
      radio.disabled = !canRun(radio.value);
      radio.closest('.model-option').classList.toggle('off', radio.disabled);
      radio.addEventListener('change', () => { if (busy) return; currentModel = radio.value; describeSetup(); });
    });
    pickSetup(currentModel);
    $('load-model').addEventListener('click', () => loadModel(currentModel));
    await wakeSavedModel(saved?.value);
  } catch (error) {
    console.error(error);
    $('unsupported').classList.remove('hidden');
  }
}

// Safari reloads pages often. If her model is already on this iPhone, start it without asking again,
// unless the last start never finished (it may have been too big, and would only fail again).
async function wakeSavedModel(key) {
  const unfinished = flags.get(localStorage, 'maya.starting');
  flags.remove(localStorage, 'maya.starting');
  const retry = flags.get(sessionStorage, 'maya.retry');
  flags.remove(sessionStorage, 'maya.retry');
  const chosen = flags.get(sessionStorage, 'maya.open');
  flags.remove(sessionStorage, 'maya.open');
  if (unfinished) { explainCrash(unfinished); return; }
  if (MODELS[chosen] && !MODELS[chosen].online && canRun(chosen)) { await loadModel(chosen); return; }
  if (!MODELS[key]) return;
  if (MODELS[key].online) { if (keys[key]) await loadModel(key, true); return; }
  if (!canRun(key)) return;
  if (!(await hasModelInCache(selectedModelId(key), MODEL_STORE).catch(() => false))) return;
  await loadModel(key);
  if (engine && retry && messages.at(-1)?.role === 'user') await answer();
}

// Safari closes a page that asks too much of the phone, without a word. The note left behind says who was running.
let running = '';
function watch(key, step = 'getting ready') {
  running = key && `${key}|${step}`;
  if (key) flags.set(localStorage, 'maya.starting', running); else flags.remove(localStorage, 'maya.starting');
}
// Kept for Settings, so that a problem can be described exactly. It holds no part of the conversation.
function noteTrouble(text) { flags.set(localStorage, 'maya.trouble', `${new Date().toLocaleString()}: ${text}`.slice(0, 400)); showTrouble(); }
function showTrouble() {
  const text = flags.get(localStorage, 'maya.trouble');
  $('trouble').textContent = text ? `Last problem, ${text}` : '';
  $('trouble').classList.toggle('hidden', !text);
}
// Leaving the app is not a crash: iOS may close it in the background at any time.
document.addEventListener('visibilitychange', () => {
  if (!running) return;
  if (document.hidden) flags.remove(localStorage, 'maya.starting'); else flags.set(localStorage, 'maya.starting', running);
});
function explainCrash(note) {
  const [key, step = 'running'] = note.split('|');
  const model = MODELS[key];
  if (!model || model.online) return;
  noteTrouble(`Safari closed the page while ${model.name} was ${step}`);
  if (step !== 'getting ready') flags.set(localStorage, 'maya.light');
  const online = Object.keys(SERVICES).find(name => keys[name]);
  if (online) currentModel = online;
  pickSetup(currentModel);
  $('model-status').textContent = `Safari closed Maya while ${model.name} was ${step}. This iPhone was probably short of memory. Close Elena, Hush and other apps and try again${online ? `, or go on with ${MODELS[online].name}` : ', or choose Gemini'}.`;
}

// Her personality. Asked for once, before anything else, and open to change at any time in Settings.
function showTraits() {
  $('traits-state').textContent = traits ? 'Yours' : 'Not set';
  $('traits-input').value = traits || '';
}
async function saveTraits(text) {
  const changed = text !== (traits || '');
  traits = text;
  await db.put('settings', { key: 'traits', value: text });
  showTraits();
  if (changed) together?.sync();
  return changed;
}
// Earlier replies pull her back to how she used to sound, so offer a clean page. Notes stay either way.
async function offerFreshStart() {
  if (!messages.length) return;
  if (!confirm('Start a new conversation too? Her earlier replies can pull her back to her old manner. Your saved notes stay. Cancel keeps this conversation.' + onBoth())) return;
  await db.clear('messages');
  messages = [];
  renderMessages();
  together?.sync();
}
function askTraits() {
  const before = ['setup', 'app'].filter(id => !$(id).classList.contains('hidden'));
  before.forEach(id => $(id).classList.add('hidden'));
  $('ask-input').value = '';
  $('ask').classList.remove('hidden');
  return new Promise(resolve => {
    const finish = async text => {
      $('ask-form').onsubmit = $('ask-later').onclick = null;
      if (await saveTraits(text)) await offerFreshStart();
      $('ask').classList.add('hidden');
      before.forEach(id => $(id).classList.remove('hidden'));
      resolve();
    };
    $('ask-form').onsubmit = event => { event.preventDefault(); const text = $('ask-input').value.trim(); if (text) finish(text); };
    $('ask-later').onclick = () => finish('');
  });
}

function pickSetup(key) {
  document.querySelectorAll('input[name="setup-model"]').forEach(radio => { radio.checked = radio.value === key; });
  describeSetup(key);
}
// The setup screen says plainly where her words will go.
function describeSetup(key = currentModel) {
  const service = SERVICES[key], { name } = MODELS[key];
  $('key-box').classList.toggle('hidden', !service);
  // A key typed for one company must never be sent to the other.
  if ($('key-input').dataset.service !== key) { $('key-input').value = ''; $('key-input').dataset.service = key; }
  $('setup-eyebrow').textContent = service ? `A CONVERSATION THROUGH ${service.company.toUpperCase()}` : 'A PRIVATE CONVERSATION';
  $('setup-print').textContent = service ? `${service.print} You can change to a model on this iPhone at any time in Settings.` : LOCAL_PRINT;
  $('progress-bar').style.width = '0%';
  if (service) {
    $('key-label').textContent = `Your ${service.company === 'Google' ? 'Gemini' : service.company} key`;
    $('key-input').placeholder = keys[key] ? 'Your saved key will be used' : 'Paste your key';
    $('key-link').href = service.link;
    $('key-link').textContent = `Get a free key from ${service.company}`;
    $('key-privacy').textContent = `${service.privacy} Leave out anything personal.`;
  }
  $('model-status').textContent = service
    ? (localReady ? 'Nothing to download.' : `This browser can’t run a model on the phone, but ${name} works here.`)
    : `WebGPU detected. ${adapterF16 ? 'Using the f16 model build.' : 'Using the f32 model build.'} Choose a model and prepare her.`;
}
function where(key = currentModel) { return SERVICES[key] ? `online, through ${SERVICES[key].company}` : 'on this iPhone'; }
function labelPlace() {
  const service = SERVICES[currentModel], { name } = MODELS[currentModel];
  $('footnote').textContent = service ? `${name} · SENT TO ${service.company}`.toUpperCase() : LOCAL_FOOTNOTE;
  if (service) $('privacy-text').textContent = `${name} is answering. ${service.privacy} Switch to a model on this iPhone for private talk.`;
  $('privacy-online').classList.toggle('hidden', !service);
  $('privacy-local').classList.toggle('hidden', !!service);
}
function labelKeys() { for (const name in SERVICES) $(`${name}-key-state`).textContent = keys[name] ? 'Saved' : 'None'; }

async function startOnline(name, alreadyTrusted) {
  const service = SERVICES[name];
  const typed = $('key-input').dataset.service === name ? $('key-input').value.trim() : '';
  const key = typed || keys[name];
  if (!key) throw new Error('Paste your key first.');
  const online = service.create(key);
  if (!alreadyTrusted) await online.check();
  if (typed) { await db.put('settings', { key: service.setting, value: typed }); keys[name] = typed; }
  $('key-input').value = '';
  labelKeys();
  return online;
}
function startTrouble(error, { company }) {
  return { key: `${company} did not accept that key. Check that you copied all of it.`, limit: 'The free limit is used up for now. Try again later.',
    offline: `${company} can’t be reached. Check the internet and try again.` }[error?.kind] || error?.message || 'Something went wrong.';
}
// What she says when an online reply fails.
function onlineTrouble(error) {
  const { company, blocked } = SERVICES[currentModel], { name } = MODELS[currentModel];
  const elsewhere = 'or switch me to this iPhone in Settings.';
  return {
    limit: `${company}’s free allowance is spent for the moment. Try again later, ${elsewhere}`,
    key: `${company} no longer accepts the key you gave me. Remove it in Settings and paste a fresh one.`,
    offline: `I need the internet for this, and I can’t reach it. Try again, ${elsewhere}`,
    blocked: `${blocked} Put it another way, ${elsewhere}`
  }[error?.kind] || `${name} did not answer. Try once more, ${elsewhere}`;
}

async function loadModel(key, alreadyTrusted = false) {
  if (busy || !MODELS[key]) return;
  busy = true;
  currentModel = key;
  $('load-model').disabled = true;
  $('model-select').value = key;
  const model = MODELS[key];
  const modelId = model.online ? '' : selectedModelId(key);
  pickSetup(key);
  $('model-status').textContent = `Preparing ${model.name}…`;
  $('progress-bar').style.width = '0%';
  setStatus(`Preparing ${model.name}`, 'busy');
  if (!model.online) watch(key);
  // A model on the phone needs the graphics chip while it starts, so her picture comes afterwards.
  stopFace();
  const sleepAgain = model.online ? () => {} : stayAwake();
  let saved = 0, received = 0, shownAt = 0;
  const showDownload = note => {
    $('model-status').textContent = `Downloading ${model.name} · ${saved}% saved · ${Math.round(received / 1e6)} MB received this time. ${note}`;
  };
  download.arrived = count => {
    received += count;
    if (count > 0 && Date.now() - shownAt > 500) { shownAt = Date.now(); showDownload('Keep Maya open.'); }
  };
  download.quiet = () => showDownload('The connection went quiet. Trying again…');
  try {
    const cached = !model.online && await hasModelInCache(modelId, MODEL_STORE).catch(() => false);
    if (!model.online) await placeFileList(modelId);
    engine = model.online ? await startOnline(key, alreadyTrusted) : await CreateMLCEngine(modelId, {
      appConfig: MODEL_STORE,
      initProgressCallback: report => {
        const percent = Math.max(0, Math.min(100, Math.round((report.progress || 0) * 100)));
        $('progress-bar').style.width = `${percent}%`;
        if (received > 0 && /^Fetching/.test(report.text || '')) { saved = percent; showDownload('Keep Maya open.'); return; }
        const phase = report.text || (cached ? 'Loading model from this iPhone…' : 'Downloading model files…');
        $('model-status').textContent = `${phase} · ${percent}%`;
      }
    }, { context_window_size: model.context });
    if (!model.online) clearPieces();
    currentModel = key;
    labelPlace();
    await db.put('settings', { key: 'model', value: key });
    $('setup').classList.add('hidden');
    $('app').classList.remove('hidden');
    setStatus(`${model.name} · ${where(key)}`);
    toast(`${model.name} is ready.`);
    startFace();
  } catch (error) {
    console.error(error);
    engine = null;
    $('model-status').textContent = model.online ? startTrouble(error, SERVICES[key])
      : `${model.name} could not start. ${error?.message || 'The browser may have run out of memory.'}`;
    $('load-model').disabled = false;
    $('load-model').textContent = 'Try again';
    setStatus('Model unavailable', 'error');
  } finally {
    download.arrived = download.quiet = () => {};
    sleepAgain();
    watch('');
    busy = false;
  }
}

// Her portrait. She works without it, so nothing here may stop the chat.
let faceWanted = true;
let faceLoading = false;
function labelFace() {
  $('face-state').textContent = faceWanted ? 'On' : 'Off';
  $('toggle-face').setAttribute('aria-pressed', String(faceWanted));
}
async function startFace() {
  if (!faceWanted || face || faceLoading) return;
  faceLoading = true;
  try {
    const shown = await showPortrait($('stage'), { moving: !!MODELS[currentModel].online });
    if (!faceWanted) { shown.remove(); return; }
    face = shown;
    $('app').classList.add('has-face');
    scrollToBottom();
  } catch (error) { console.warn('Her portrait did not load:', error); }
  finally { faceLoading = false; }
}
function stopFace() {
  face?.remove();
  face = null;
  $('app').classList.remove('has-face');
}

function systemPrompt() {
  const [count, size] = MODELS[currentModel].online ? [80, 12000] : [12, 1800];
  const notes = memories.slice(-count).map(item => `• ${item.content}`).join('\n').slice(0, size);
  const memoryBlock = notes ? `\n\nSAVED NOTES ABOUT THE USER\n${notes}` : '\n\nSAVED NOTES\nThere are no saved notes yet. Do not infer personal facts.';
  return character() + memoryBlock + herDays() + (MODELS[currentModel].online ? taskWords(tasks(), macTakes()) + clocks()
    : '\n\nYou cannot set reminders or do tasks with this model. If asked, say that it works when Gemini is chosen in Settings.');
}
// Without this she guesses the time. Only Gemini gets it; it would fill too much of a phone model's reading space.
function clocks() {
  const cities = { 'New York': 'America/New_York', 'Los Angeles': 'America/Los_Angeles', 'S\u00e3o Paulo': 'America/Sao_Paulo', London: 'Europe/London', Paris: 'Europe/Paris', Johannesburg: 'Africa/Johannesburg', Antananarivo: 'Indian/Antananarivo', Mauritius: 'Indian/Mauritius', Dubai: 'Asia/Dubai', Mumbai: 'Asia/Kolkata', Singapore: 'Asia/Singapore', Beijing: 'Asia/Shanghai', Tokyo: 'Asia/Tokyo', Sydney: 'Australia/Sydney' }, at = (timeZone, more) => new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', hour: '2-digit', minute: '2-digit', ...more }).format(new Date());
  return `\n\nNOW\nWhere the user is: ${at(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}. These clocks are exact at this very moment, summer and winter time included:\n${Object.entries(cities).map(([city, zone]) => `- ${city}: ${at(zone)}`).join('\n')}\nFor these cities copy the clock as it stands. Never work it out from the user\u2019s own time with a difference you remember, and don\u2019t trust a time from earlier in the conversation. For another place, start from the listed city that shares its time zone. Don\u2019t mention the time unless it matters.\nWhen the user asks a plain question, whatever your mood, your first sentence answers it exactly, for example with the hour and minutes. Tease afterwards if you like, never instead. If you don\u2019t know, say so in a few words.`;
}

function renderMessages(down = true) {
  const root = $('messages');
  root.replaceChildren();
  $('intro').classList.toggle('hidden', messages.length > 0);
  if (messages.length > shownMessages) {
    const more = document.createElement('button');
    more.type = 'button'; more.className = 'quiet'; more.textContent = 'Show earlier messages';
    more.addEventListener('click', () => {
      const talk = $('conversation'), below = talk.scrollHeight - talk.scrollTop;
      shownMessages += 200; renderMessages(false); talk.scrollTop = talk.scrollHeight - below;
    });
    root.append(more);
  }
  for (const message of messages.slice(-shownMessages)) {
    const node = document.createElement('div');
    node.className = `message ${message.role}`;
    node.textContent = message.more ? message.content.replace(/\s?\[\d+\]/g, '') : message.content;
    if (message.more?.label) node.prepend(piece('span', 'message-label', message.more.label));
    if (message.more) node.append(...extras(message));
    root.append(node);
  }
  if (down) scrollToBottom();
}
let shownMessages = 200;
function webLink(url, label) {
  if (!/^https?:\/\//i.test(url || '')) return document.createTextNode(label);
  const a = document.createElement('a');
  a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = label;
  return a;
}
// What the Mac Maya found with her answer: albums and sources.
function extras({ content, more }) {
  const cited = (more.sources || []).filter((_, i) => content.includes(`[${i + 1}]`));
  const links = [
    ...(more.saved || []).map(t => piece('span', 'message-task', `${t.title} · ${t.when}`)),
    ...(more.saved && reminders?.state() === 'off' ? [remindButton()] : []),
    ...(more.albums || []).map(a => webLink(a.url, `♪ ${a.title}, ${a.artist}`)),
    ...(cited.length ? cited : more.sources || []).slice(0, 6).map(s => webLink(s.url, s.title)),
    ...(more.queries || []).map(q => webLink(`https://www.google.com/search?q=${encodeURIComponent(q)}`, `Google Search: ${q}`))
  ];
  return links.map(link => { const line = document.createElement('span'); line.className = 'message-link'; line.append(link); return line; });
}
function scrollToBottom() {
  requestAnimationFrame(() => { $('conversation').scrollTop = $('conversation').scrollHeight; });
}
function renderMemories() {
  const root = $('memory-list');
  root.replaceChildren();
  if (!memories.length) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = 'Nothing yet. Tell me something worth keeping.';
    root.append(p);
    return;
  }
  memories.forEach(memory => {
    const row = document.createElement('div');
    row.className = 'memory-item';
    const content = document.createElement('span');
    content.textContent = memory.content;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Delete memory');
    remove.addEventListener('click', async () => {
      await db.delete('memories', memory.id);
      memories = await db.getAll('memories');
      renderMemories();
      toast('Memory removed.');
      together?.sync();
    });
    row.append(content, remove);
    root.append(row);
  });
}
function setGenerating(value) {
  $('send').disabled = value;
  $('message-input').disabled = value;
  $('typing').classList.toggle('hidden', !value);
  if (value) setStatus(`${MODELS[currentModel].name} · thinking`, 'busy');
  else setStatus(`${MODELS[currentModel].name} · ${where()}`);
}

// A model on the phone rereads all of this before every answer, so it gets the last few messages,
// and fewer still once an answer has been too much for this iPhone.
function reading() { return MODELS[currentModel].online ? 40000 : flags.get(localStorage, 'maya.light') ? 1000 : 3000; }
function compactHistory(limit = reading()) {
  const turns = MODELS[currentModel].online ? 80 : 12;
  // Keep a modest recent window for the 1B/1.5B models; the full transcript remains stored locally.
  const recent = messages.filter(message => !message.failed).slice(-turns).map(({ role, content }) => ({ role, content }));
  let chars = 0;
  const kept = [];
  for (let i = recent.length - 1; i >= 0; i--) {
    const item = recent[i];
    const cost = item.content.length;
    if (chars + cost > limit && kept.length > 0) break;
    kept.unshift(item);
    chars += cost;
  }
  return kept;
}

// iOS takes the graphics chip back when the phone locks or runs short of memory, and the model goes with it.
const LOST = /device (was )?lost|lost device|disposed|DeviceLost|GPUDevice|instance (is )?(destroyed|invalid)|model not loaded/i;
// Only a fresh page gets the chip back. Reload once, then answer the waiting message.
function restartForReply() {
  if (flags.get(sessionStorage, 'maya.restarted')) { flags.remove(sessionStorage, 'maya.restarted'); return false; }
  if (!flags.set(sessionStorage, 'maya.restarted')) return false;
  flags.set(sessionStorage, 'maya.retry');
  location.reload();
  return true;
}

function startReply(limit) {
  return engine.chat.completions.create({
    messages: [{ role: 'system', content: systemPrompt() }, ...compactHistory(limit)],
    temperature: 0.86,
    top_p: 0.92,
    max_tokens: MODELS[currentModel].online ? 420 : 320,
    stream: true,
    ...(MODELS[currentModel].online && { tools: taskTools(macTakes()), use: useTool }),
    ...(MODELS[currentModel].thinks && { extra_body: { enable_thinking: false } })
  });
}

async function sendMessage(text) {
  busy = true;
  const user = { id: uuid(), role: 'user', content: text, createdAt: Date.now(), online: !!MODELS[currentModel].online };
  messages.push(user);
  await db.put('messages', user);
  renderMessages();
  await answer();
}

async function answer() {
  busy = true;
  setGenerating(true);
  face?.think();
  const onPhone = !MODELS[currentModel].online;
  if (onPhone) watch(currentModel, 'reading your message');
  $('app').classList.toggle('phone-busy', onPhone);
  let assistant = { id: uuid(), role: 'assistant', content: '', createdAt: Date.now(), online: !onPhone };
  savedNow = [];
  try {
    // Reset model-side chat state and reconstruct from our own persisted transcript.
    // This avoids depending on hidden KV state between turns in Safari.
    if (typeof engine.resetChat === 'function') await engine.resetChat();
    // Some languages take more of the model's reading space per letter; if it is too much, read less history.
    const stream = await startReply().catch(error => {
      if (/exceed context window/i.test(String(error?.message))) return startReply(1000);
      throw error;
    });
    const node = document.createElement('div');
    node.className = 'message assistant';
    $('messages').append(node);
    activeAssistantNode = node;
    let received = false;
    for await (const chunk of stream) {
      const piece = chunk.choices?.[0]?.delta?.content || '';
      if (!piece) continue;
      if (!received && onPhone) watch(currentModel, 'answering');
      received = true;
      assistant.content += piece;
      node.textContent = assistant.content;
      face?.say(piece);
      scrollToBottom();
    }
    if (!received) assistant.content = 'I lost that one. Say it again?';
    if (savedNow.length) assistant.more = { saved: savedNow };
    messages.push(assistant);
    await db.put('messages', assistant);
    if (assistant.more) drawLater = true;
    flags.remove(sessionStorage, 'maya.restarted');
  } catch (error) {
    console.error(error);
    if (activeAssistantNode) activeAssistantNode.remove();
    if (onPhone) {
      const lost = LOST.test(`${error?.name} ${error?.message || error}`);
      if (lost || /memory|allocation/i.test(String(error?.message))) flags.set(localStorage, 'maya.light');
      noteTrouble(`${MODELS[currentModel].name} stopped while ${running.split('|')[1]} (${error?.message || error})`);
    }
    if (!MODELS[currentModel].online && LOST.test(`${error?.name} ${error?.message || error}`) && restartForReply()) return;
    const failed = {
      id: uuid(), role: 'assistant', failed: true,
      content: MODELS[currentModel].online ? onlineTrouble(error)
        : /memory|allocation|device|GPU|lost/i.test(String(error?.message || error))
        ? 'The model on this device ran out of room. Try a shorter message, or switch to Willow in Settings.'
        : 'That reply failed on this device. Nothing was sent to a server. Try once more.',
      createdAt: Date.now()
    };
    messages.push(failed);
    await db.put('messages', failed);
    renderMessages();
  } finally {
    watch('');
    $('app').classList.remove('phone-busy');
    face?.hush();
    activeAssistantNode = null;
    setGenerating(false);
    busy = false;
    if (drawLater) { drawLater = false; renderMessages(); }
    together?.sync();
    $('message-input').disabled = false;
    $('message-input').focus();
  }
}

$('composer').addEventListener('submit', async event => {
  event.preventDefault();
  const input = $('message-input');
  const text = input.value.trim();
  if (!text || busy || !engine) return;
  input.value = '';
  input.style.height = 'auto';
  await sendMessage(text);
});
$('message-input').addEventListener('input', event => {
  event.target.style.height = 'auto';
  event.target.style.height = `${Math.min(event.target.scrollHeight, 130)}px`;
});

$('menu-button').addEventListener('click', () => openPanel('drawer'));
$('close-drawer').addEventListener('click', closePanels);
$('close-memories').addEventListener('click', closePanels);
$('close-traits').addEventListener('click', closePanels);
$('close-sync').addEventListener('click', closePanels);
$('close-days').addEventListener('click', closePanels);
$('close-tasks').addEventListener('click', closePanels);
$('backdrop').addEventListener('click', closePanels);
function openPanel(id) {
  closePanels();
  $(id).classList.add('open');
  $('backdrop').classList.remove('hidden');
}
function closePanels() {
  $('drawer').classList.remove('open');
  $('memory-panel').classList.remove('open');
  $('traits-panel').classList.remove('open');
  $('sync-panel').classList.remove('open');
  $('days-panel').classList.remove('open');
  $('tasks-panel').classList.remove('open');
  $('backdrop').classList.add('hidden');
}
$('show-memories').addEventListener('click', async () => {
  memories = await db.getAll('memories');
  renderMemories();
  openPanel('memory-panel');
});
$('show-traits').addEventListener('click', () => { showTraits(); openPanel('traits-panel'); });
$('traits-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (waitForReply()) return;
  const changed = await saveTraits($('traits-input').value.trim());
  if (changed) await offerFreshStart();
  closePanels();
  toast(!changed ? 'Nothing to change.' : traits ? 'That is who she is now.' : 'Her personality is blank now.');
});
$('toggle-face').addEventListener('click', async () => {
  faceWanted = !faceWanted;
  labelFace();
  if (faceWanted) startFace(); else stopFace();
  await db.put('settings', { key: 'face', value: faceWanted });
});
function backToSetup() {
  engine = null;
  closePanels();
  $('app').classList.add('hidden');
  $('setup').classList.remove('hidden');
  $('load-model').textContent = 'Prepare Maya';
  $('load-model').disabled = false;
  pickSetup(currentModel);
}
for (const name in SERVICES) $(`forget-${name}`).addEventListener('click', async () => {
  const label = MODELS[name].name;
  if (!keys[name]) { toast(`No key is saved. Choose ${label} above to add one.`); return; }
  if (waitForReply() || !confirm(`Remove your ${label} key from this iPhone?`)) return;
  await db.delete('settings', SERVICES[name].setting);
  keys[name] = '';
  labelKeys();
  toast('Key removed.');
  if (currentModel === name) backToSetup();
});
$('memory-form').addEventListener('submit', async event => {
  event.preventDefault();
  const input = $('memory-input');
  const content = input.value.trim();
  if (!content) return;
  await db.put('memories', { id: uuid(), content, createdAt: Date.now() });
  memories = await db.getAll('memories');
  input.value = '';
  renderMemories();
  toast('A note for next time.');
  together?.sync();
});
// Changing the conversation while a reply is being written would put the reply in the wrong place.
function waitForReply() {
  if (busy) toast('One moment. She is still talking.');
  return busy;
}
$('switch-model').addEventListener('click', async () => {
  if (waitForReply()) return;
  const next = $('model-select').value;
  if (next === currentModel) { toast('That is already the selected model.'); return; }
  if (!confirm(MODELS[next].online
    ? `Switch to ${MODELS[next].name}? This conversation, your saved notes, her personality and her days will go to ${SERVICES[next].company} with every reply.`
    : `Switch to ${MODELS[next].name}? The current model will be unloaded.`)) { $('model-select').value = currentModel; return; }
  busy = true;
  $('switch-model').disabled = true;
  try {
    if (engine) { await engine.unload(); engine = null; }
    // A model on the phone needs nearly all the room Safari gives a page, so give it a fresh one.
    if (!MODELS[next].online && flags.set(sessionStorage, 'maya.open', next)) { stopFace(); location.reload(); return; }
    closePanels();
    $('app').classList.add('hidden');
    $('setup').classList.remove('hidden');
    currentModel = next;
    pickSetup(next);
    $('load-model').textContent = 'Prepare Maya';
    $('load-model').disabled = false;
    busy = false;
    await loadModel(next);
  } catch (error) {
    console.error(error);
    busy = false;
    $('switch-model').disabled = false;
    toast('Could not switch models.');
  } finally {
    $('switch-model').disabled = false;
  }
});
$('new-chat').addEventListener('click', async () => {
  if (waitForReply()) return;
  if (!confirm('Start a new conversation? Saved memories will remain.' + onBoth())) return;
  await db.clear('messages');
  messages = [];
  renderMessages();
  toast('A clean page.');
  together?.sync();
});
$('clear-chat').addEventListener('click', async () => {
  if (waitForReply()) return;
  if (!confirm('Delete the conversation? Saved memories will remain.' + onBoth())) return;
  await db.clear('messages');
  messages = [];
  renderMessages();
  closePanels();
  toast('Conversation cleared.');
  together?.sync();
});
$('clear-all').addEventListener('click', async () => {
  if (waitForReply()) return;
  if (!confirm('Permanently erase all conversations, memories, her personality and saved model preference from this browser?' + (together?.state().on ? ' This iPhone also leaves the sync. Your Mac and the shared copy stay as they are.' : ''))) return;
  await reminders?.stop();
  together?.leave(); theirs = {}; shareAll = false; await writes;
  await Promise.all(['messages', 'memories', 'settings'].map(store => db.clear(store)));
  messages = []; memories = []; showSync(); for (const name in keys) keys[name] = ''; labelKeys();
  flags.remove(localStorage, 'maya.trouble'); flags.remove(localStorage, 'maya.light'); showTrouble();
  renderMessages(); renderMemories(); closePanels();
  traits = null; showTraits();
  if (MODELS[currentModel].online) backToSetup();
  toast('Local data erased.');
  await askTraits();
});
$('export-data').addEventListener('click', async () => {
  const payload = {
    app: 'Maya', version: 1, exportedAt: new Date().toISOString(),
    messages: await db.getAll('messages'), memories: await db.getAll('memories'),
    settings: { model: currentModel, traits: traits || '' }
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  // On iPhone, open the share sheet (Save to Files). A plain download can leave a Home Screen app stuck on a preview.
  const file = new File([blob], 'maya-backup.json', { type: 'application/json' });
  if (matchMedia('(hover: none)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); toast('Backup exported.'); return; }
    catch (error) { if (error?.name === 'AbortError') return; console.warn('Share sheet:', error); }
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = 'maya-backup.json'; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Backup exported.');
});
$('import-data').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (waitForReply()) { event.target.value = ''; return; }
  try {
    const payload = JSON.parse(await file.text());
    if (!Array.isArray(payload.messages) || !Array.isArray(payload.memories)) throw new Error('This is not a backup of Maya.');
    if (!confirm('Replace the current conversations and memories with this backup?' + onBoth())) return;
    await db.clear('messages'); await db.clear('memories');
    for (const item of payload.messages) if (item?.id && ['user','assistant'].includes(item.role)) await db.put('messages', item);
    for (const item of payload.memories) if (item?.id && typeof item.content === 'string') await db.put('memories', item);
    if (typeof payload.settings?.traits === 'string' && payload.settings.traits.trim()) await saveTraits(payload.settings.traits.trim().slice(0, 4000));
    // The backup's model is left alone: a restore must never quietly change where her words go.
    messages = await db.getAll('messages'); memories = await db.getAll('memories');
    renderMessages(); renderMemories(); $('model-select').value = currentModel;
    closePanels(); toast('Backup restored.'); together?.sync();
  } catch (error) { alert(error.message || 'Could not restore that backup.'); }
  finally { event.target.value = ''; }
});
$('install-help').addEventListener('click', () => alert('In Safari, tap Share, then Add to Home Screen. Open Maya from the new Home Screen icon. Export a backup periodically; iOS may reclaim website storage.'));

// Together with the Mac. sync.js decides what is newer; here is what this iPhone shares, and how it takes changes over.
let together = null;
let theirs = {}; // from the Mac, to read only: her diary, her tasks, her world and what is under way
let shareAll = false; // also chats had with a model on this iPhone, and chats from before that was noted down
let drawLater = false;
let writes = Promise.resolve(), storageFailed = false;
// One after the other. What has been shared is noted last, and never after a failure: a message that did not
// reach the storage must not look like one that was removed.
function write(act) { writes = writes.then(() => { if (!storageFailed) return act(); }).catch(error => { storageFailed = true; console.error('Storage:', error); }); }
const onBoth = () => together?.state().on ? ' This counts for your Mac too.' : '';
const EXTRAS = ['label', 'sources', 'queries', 'albums'];

function shared() {
  const out = {};
  for (const m of messages) {
    if (m.failed || !(m.online || shareAll)) continue;
    out[`m:${m.id}`] = { v: { from: m.role === 'user' ? 'me' : 'maya', text: m.content, at: m.createdAt, ...m.more }, t: m.createdAt };
  }
  for (const note of memories) out[noteKey(note.content)] = { v: note.content, t: note.createdAt };
  for (const t in theirs) if (t.startsWith('k:')) out[t] = { v: theirs[t] };
  if (traits) out['p:personality'] = { v: traits };
  return out;
}
function takeOver(changes) {
  const talk = new Map(messages.map(m => [m.id, m]));
  let talkChanged = false, notesChanged = false, daysChanged = false;
  for (const { k, v } of changes) {
    const kind = k.slice(0, 2), id = k.slice(2);
    if (kind === 'm:') {
      talkChanged = true;
      if (!v) { talk.delete(id); write(() => db.delete('messages', id)); continue; }
      const more = Object.fromEntries(EXTRAS.filter(name => v[name]).map(name => [name, v[name]]));
      const message = { id, role: v.from === 'me' ? 'user' : 'assistant', content: String(v.text), createdAt: Number(v.at) || Date.now(), online: true, ...(Object.keys(more).length && { more }) };
      talk.set(id, message); write(() => db.put('messages', message));
    } else if (kind === 'n:') {
      notesChanged = true;
      const same = memories.filter(note => noteKey(note.content) === k);
      memories = memories.filter(note => !same.includes(note));
      for (const note of same.slice(v ? 1 : 0)) write(() => db.delete('memories', note.id));
      if (v) { const note = { id: same[0]?.id || uuid(), content: String(v), createdAt: same[0]?.createdAt || Date.now() }; memories.push(note); write(() => db.put('memories', note)); }
    } else if (k === 'p:personality') {
      traits = v ? String(v) : ''; showTraits();
      const value = traits; write(() => db.put('settings', { key: 'traits', value }));
    } else {
      daysChanged = true;
      // A Mac that takes tasks has arrived: an older one may have passed over these, so they are sent again.
      if (k === 'p:mac' && v && !theirs[k]) for (const t in theirs) if (t.startsWith('k:') && theirs[t].every) theirs[t] = { ...theirs[t], again: (theirs[t].again || 0) + 1 };
      if (v) theirs[k] = v; else delete theirs[k];
    }
  }
  if (talkChanged) {
    messages = [...talk.values()].sort((a, b) => a.createdAt - b.createdAt);
    if (busy) drawLater = true; else renderMessages();
  }
  if (notesChanged) { memories.sort((a, b) => a.createdAt - b.createdAt); renderMemories(); }
  if (daysChanged) keepTheirs();
}
async function startTogether() {
  theirs = (await db.get('settings', 'theirs'))?.value || {};
  shareAll = !!(await db.get('settings', 'shareAll'))?.value;
  together = createTogether((await db.get('settings', 'sync'))?.value || null, {
    collect: shared, apply: takeOver, changed: () => { showSync(); reminders?.post(); }, waits: () => busy, owns: key => /^[mnk]:/.test(key) || key === 'p:personality',
    keep: value => write(() => db.put('settings', { key: 'sync', value }))
  });
  reminders = await createReminders({
    get: async key => (await db.get('settings', key))?.value, set: (key, value) => db.put('settings', { key, value }), inStep, together: () => together, tasks
  });
  showSync();
  renderMessages();
  together.sync();
  remind();
  setInterval(() => { if (!document.hidden) remind(); }, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) remind(); });
  setInterval(() => { if (!document.hidden) together.sync(); }, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) together.sync(); });
}
function showSync() {
  if (!together) return;
  const { on, code, last, busy: moving, problem, ready } = together.state();
  $('show-sync').classList.toggle('hidden', !ready);
  $('sync-state').textContent = on ? 'On' : 'Off';
  $('sync-off').classList.toggle('hidden', on);
  $('sync-on').classList.toggle('hidden', !on);
  $('sync-code').textContent = code;
  $('sync-all').checked = shareAll;
  $('sync-problem').textContent = problem;
  $('sync-last').textContent = moving && !last ? 'Syncing…' : last ? `In step since ${when(last)}.` : 'Not synced yet.';
  $('privacy-shared').classList.toggle('hidden', !on);
  $('show-days').classList.toggle('hidden', !Object.keys(theirs).some(key => /^d:/.test(key)));
  $('tasks-state').textContent = tasks().filter(t => !t.paused).length || 'None';
  if ($('tasks-panel').classList.contains('open')) showTasks();
  if ($('days-panel').classList.contains('open')) showDays();
}
function when(time) {
  const day = new Date(time), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 864e5);
  const clock = day.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `${days === 0 ? 'today' : days === 1 ? 'yesterday' : days === -1 ? 'tomorrow' : day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} at ${clock}`;
}
const pages = () => Object.keys(theirs).filter(key => key.startsWith('d:')).sort().map(key => theirs[key]);
const sentence = s => s.charAt(0).toUpperCase() + s.slice(1);
function piece(tag, className, content) { const node = document.createElement(tag); node.className = className; if (content) node.textContent = content; return node; }
function showDays() {
  const root = $('days-list');
  root.replaceChildren();
  const under = theirs['p:life'] || [];
  if (under.length) root.append(piece('h3', '', 'Under way'), ...under.map(t => piece('p', 'small', `${t.name}. ${t.state}`)));
  if (pages().length) root.append(piece('h3', '', 'Her diary'));
  for (const page of pages().slice(-60).reverse()) {
    const entry = piece('div', 'day-entry'), body = piece('p', '');
    entry.append(piece('p', 'eyebrow', `${sentence(when(new Date(page.when.replace(' ', 'T')).getTime()))}${page.mood ? ` · ${page.mood}` : ''}`), body);
    let at = 0;
    for (const link of page.text.matchAll(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g)) { body.append(page.text.slice(at, link.index), webLink(link[2], link[1])); at = link.index + link[0].length; }
    body.append(page.text.slice(at));
    root.append(entry);
  }
}
// What she did on the Mac, so that she knows it here too. Too long for the models on the phone.
function herDays() {
  if (!MODELS[currentModel].online || !(theirs['p:world'] || pages().length)) return '';
  const diary = pages().slice(-12).map(p => `${p.when}${p.mood ? ` (${p.mood})` : ''}: ${p.text}`).join('\n').slice(-6000);
  return `\n\nYOUR WORLD\n${String(theirs['p:world'] || 'Not described.').slice(0, 6000)}`
    + `\n\nUNDER WAY\n${(theirs['p:life'] || []).map(t => `- ${t.name}: ${t.state}`).join('\n') || '- Nothing in particular.'}`
    + `\n\nYOUR DIARY, NEWEST LAST\n${diary || 'Nothing yet.'}`
    + '\n\nThis is your own imagined life. Mention it when it fits, never as a list, and do not add large events to it. What the diary says you read, with a link, is real. You write the diary and look things up on the user\u2019s Mac; here you cannot look things up on the web, so say so if asked.';
}
$('show-sync').addEventListener('click', () => { showSync(); openPanel('sync-panel'); together.sync(); });
// ---- Tasks and reminders (tasks.js, reminders.js). They live in `theirs`, next to what came from the Mac.
let reminders = null, savedNow = [], reminding = false;
function keepTheirs() { const value = structuredClone(theirs); write(() => db.put('settings', { key: 'theirs', value })); }
function tasks() { return Object.keys(theirs).filter(key => key.startsWith('k:')).map(key => ({ ...theirs[key], id: key.slice(2) })).sort((a, b) => !!a.paused - !!b.paused || a.next - b.next); }
function macTakes() { return !!(together?.state().on && theirs['p:mac']); }
function tasksChanged() { keepTheirs(); showSync(); together.sync(); reminders?.post(); }
async function inStep(ms) { // looks what the other devices have, but not for ever
  together.sync();
  for (const stop = Date.now() + ms; together.state().busy && Date.now() < stop;) await new Promise(done => setTimeout(done, 100));
}
async function useTool(name, asked) {
  const old = asked.id && theirs[`k:${asked.id}`];
  if (name === 'save_task') {
    const { id, task, problem } = putTask(theirs, asked.id, asked, macTakes());
    if (problem) return `Not saved: ${problem}`;
    theirs[`k:${id}`] = task; tasksChanged();
    const next = task.paused ? 'paused' : when(task.next);
    savedNow = savedNow.filter(t => t.id !== id).concat({ id, title: task.title, when: task.every === 'once' ? next : `${task.when}, next ${next}` });
    return `Saved: ${task.when}. Next time: ${next}.${task.kind === 'remind' && reminders.state() !== 'on' ? ' While Maya is closed this iPhone stays silent until the user allows reminders, with the button under your answer or in Settings, Tasks and reminders. Mention that briefly.' : ''}`;
  }
  if (name === 'delete_task') {
    if (!old) return 'There is no task with that id.';
    return removeTask(asked.id) ? 'Deleted.' : 'The user chose to keep it.';
  }
  return 'There is no such tool.';
}
function removeTask(id) {
  if (!confirm(`Delete \u201c${theirs[`k:${id}`].title}\u201d?${onBoth()}`)) return false;
  delete theirs[`k:${id}`]; tasksChanged();
  return true;
}
// Gives the reminders that are due while Maya is open. The Mac may have given one already, so look there first.
async function remind() {
  const late = () => tasks().filter(t => reminds(t) && t.next <= Date.now());
  if (reminding || !late().length) return;
  reminding = true;
  try {
    if (together.state().on && together.state().last < Math.max(...late().map(t => t.next))) await inStep(8000);
    for (const { id, ...t } of late()) {
      const message = { id: givenId(id, t.next), role: 'assistant', content: t.what, createdAt: Date.now(), online: true, more: { label: Date.now() - t.next > 120000 ? `${t.title}, due ${when(t.next)}` : t.title } };
      if (!messages.some(m => m.id === message.id)) { messages.push(message); write(() => db.put('messages', message)); }
      theirs[`k:${id}`] = given(t, Date.now());
      if (busy) drawLater = true; else renderMessages();
    }
    tasksChanged();
  } finally { reminding = false; }
}
async function allowReminders() {
  toast('One moment…');
  const problem = await reminders.start();
  toast(problem || 'This iPhone now reminds you, also when Maya is closed.');
  if (!busy) renderMessages(false);
  showSync();
}
function remindButton() {
  const node = piece('button', 'secondary', 'Remind me also when Maya is closed');
  node.type = 'button'; node.addEventListener('click', allowReminders);
  return node;
}
const REMINDING = {
  on: 'This iPhone reminds you, also when Maya is closed.', off: 'Reminders now appear only while Maya is open.',
  denied: 'Notifications are not allowed for Maya. You can change that in the iPhone\u2019s Settings, under Notifications.',
  install: 'To be reminded while Maya is closed, add her to the Home Screen and open her from there.', none: 'This browser can only show reminders while Maya is open.'
};
function showTasks() {
  const root = $('tasks-list'), state = reminders?.state() || 'none';
  root.replaceChildren();
  $('tasks-reminding').textContent = REMINDING[state];
  $('tasks-allow').classList.toggle('hidden', state !== 'off');
  $('tasks-stop').classList.toggle('hidden', state !== 'on');
  if (!tasks().length) root.append(piece('p', 'empty', 'None yet. Ask her: “Remind me tomorrow at nine to call Hery.”'));
  for (const t of tasks()) {
    const row = piece('div', 'memory-item'), words = piece('span', ''), remove = piece('button', '', '×');
    const time = t.paused ? t.every === 'once' ? 'Done.' : 'Paused.' : t.next > Date.now() ? `Next: ${when(t.next)}.` : 'Due now.';
    words.append(piece('b', '', t.title), document.createElement('br'), `${sentence(t.every === 'once' ? '' : `${t.when}. `)}${time}${t.kind === 'remind' || !t.result ? '' : ` Last time: ${t.result}`}`);
    remove.type = 'button'; remove.setAttribute('aria-label', `Delete ${t.title}`); remove.addEventListener('click', () => removeTask(t.id));
    row.append(words); if (t.every) row.append(remove);
    root.append(row);
  }
}
$('show-tasks').addEventListener('click', () => { showTasks(); openPanel('tasks-panel'); });
$('tasks-allow').addEventListener('click', allowReminders);
$('tasks-stop').addEventListener('click', async () => { await reminders.stop(); showSync(); });
$('show-days').addEventListener('click', () => { showDays(); openPanel('days-panel'); });
$('sync-begin').addEventListener('click', () => { if (!waitForReply()) together.begin(); });
$('sync-form').addEventListener('submit', event => {
  event.preventDefault();
  if (waitForReply()) return;
  if (together.join($('sync-input').value)) $('sync-input').value = '';
});
$('sync-now').addEventListener('click', () => { if (!waitForReply()) together.sync(); });
$('sync-all').addEventListener('change', async event => {
  if (event.target.checked && !confirm('Share those chats too? They leave this iPhone, locked. On the Mac, Maya may use them when she talks with Google’s Gemini.')) { event.target.checked = false; return; }
  shareAll = event.target.checked;
  await db.put('settings', { key: 'shareAll', value: shareAll });
  together.sync();
});
$('sync-copy').addEventListener('click', () => navigator.clipboard.writeText(together.state().code).then(() => toast('Code copied.'), () => toast('Press on the code to copy it.')));
$('sync-leave').addEventListener('click', () => { if (confirm('Stop syncing this iPhone? Everything stays on both devices, and new things are no longer shared.')) together.leave(); });
$('sync-erase').addEventListener('click', () => {
  if (confirm('Erase the shared copy? Sync then ends on all devices. What is on this iPhone and on your Mac stays there.')) together.erase(done => { if (done) toast('The shared copy is gone.'); });
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js', { type: 'module' }).catch(error => console.warn('Service worker:', error)));
}

init();
