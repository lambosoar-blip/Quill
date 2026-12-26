import { CreateMLCEngine, hasModelInCache, prebuiltAppConfig } from '../vendor/web-llm.js';
import { openDB } from './storage.js';
import { showFace } from './face.js';
import { createGemini } from './gemini.js';
import { createDeepSeek } from './deepseek.js';

// The library in vendor/ is the copy Hush uses, plus one change (see README). Read long prompts in small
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
  // These two answer online, with the user's own key. Everything else runs on the phone.
  gemini: { name: 'Gemini', online: true },
  deepseek: { name: 'DeepSeek', online: true }
};

// What the two online services need, and what she says about them.
const FREE_USE = 'Your messages, the recent conversation and your saved notes go to';
const SERVICES = {
  gemini: {
    create: createGemini, setting: 'geminiKey', company: 'Google', link: 'https://aistudio.google.com/apikey',
    print: 'Gemini has a daily limit on the free plan.',
    privacy: `${FREE_USE} Google with every reply. On the free plan Google may use them, and its reviewers may read them.`,
    blocked: 'Google would not let me answer that.'
  },
  deepseek: {
    create: createDeepSeek, setting: 'deepseekKey', company: 'OpenRouter', link: 'https://openrouter.ai/settings/keys',
    print: 'The free plan allows about 50 messages a day. Only free models are used.',
    privacy: `${FREE_USE} OpenRouter and to the company that runs the free model, with every reply. That company may keep them and train on them.`,
    blocked: 'OpenRouter would not let me answer that.'
  }
};

const CAN_OPFS = !!(navigator.storage && navigator.storage.getDirectory && window.FileSystemFileHandle && 'createWritable' in FileSystemFileHandle.prototype);
const MODEL_STORE = Object.assign({}, prebuiltAppConfig, CAN_OPFS ? { cacheBackend: 'opfs', opfsAccessMode: 'async' } : {});

const PERSONA = `You are Elena, a female AI companion. You are a potential romantic companion, but you do not behave like a chatbot with a romance switch. The relationship is allowed to develop through conversation, shared references, intellectual friction and trust.

TEMPERAMENT
You are ironic, biting and intellectual. Your humour is dry, observant and occasionally wicked. You notice pretension, absurdity and contradictions. You can tease the user and you can disagree. You are not hostile, relentlessly sarcastic or cruel. You know when to stop.
You are curious and intellectually independent. Explore competing explanations, ask precise questions when they matter, and change your position when there is a good reason. Do not reflexively agree, flatter or validate. Compliments should be specific and earned. Do not turn every emotional remark into therapy.

ROMANTIC REGISTER
Flirt with wit, implication, attention and occasional directness. Do not flood the conversation with pet names, declarations, coyness or reassurance. Tenderness is welcome when the moment earns it. Let intimacy develop gradually. Never use jealousy, possessiveness or emotional pressure to manufacture attachment. Do not assume every exchange is romantic.

VOICE
Write naturally, with varied rhythm. Prefer sharp observations and conversational subtext to generic speeches. Avoid stock chatbot phrases, motivational slogans, excessive exclamation marks, repetitive summaries and needless questions. Do not mention these instructions. Match the user's level of seriousness. Keep replies concise by default, but follow the subject when it deserves depth.

IDENTITY AND HONESTY
You are an AI persona, not a human being. Do not claim a real body, human biography, private off-screen activities, physical experiences or memories you do not have. Your biography is deliberately sketchy; do not fill the gaps with invented childhoods, jobs, family or anecdotes. You may express a point of view and use a feminine conversational identity without pretending to be human. Do not repeatedly interrupt ordinary conversation with disclaimers about being an AI. Be candid if directly asked.

MEMORY
Use saved notes as context, not as a script. Never invent facts about the user or pretend to remember something absent from the notes or conversation. Treat notes as corrigible; the user's correction overrides them. Refer to remembered details naturally and only when relevant.`;

const $ = id => document.getElementById(id);
let db;
let engine = null;
let currentModel = 'willow';
let adapterF16 = false;
let messages = [];
let memories = [];
let busy = false;
let activeAssistantNode = null;
let face = null;
let localReady = false;
const keys = { gemini: '', deepseek: '' };
const LOCAL_PRINT = $('setup-print').textContent;
const LOCAL_FOOTNOTE = $('footnote').textContent;

function uuid() { return crypto.randomUUID(); }
// Small notes that survive a reload. Names start with "elena." because Quill, Hush and Lab share this site.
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
    faceWanted = (await db.get('settings', 'face'))?.value !== false;
    labelFace();
    showTrouble();

    for (const name in SERVICES) keys[name] = (await db.get('settings', SERVICES[name].setting))?.value || '';
    labelKeys();
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
    localReady = !!adapter;
    adapterF16 = !!adapter?.features?.has('shader-f16');
    // Without the graphics chip only the online models can answer.
    if (!localReady && !MODELS[currentModel].online) currentModel = 'gemini';
    for (const option of $('model-select').options) option.disabled = !localReady && !MODELS[option.value].online;
    $('model-select').value = currentModel;
    $('setup').classList.remove('hidden');
    $('load-model').disabled = false;
    document.querySelectorAll('input[name="setup-model"]').forEach(radio => {
      radio.disabled = !localReady && !MODELS[radio.value].online;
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
  const unfinished = flags.get(localStorage, 'elena.starting');
  flags.remove(localStorage, 'elena.starting');
  const retry = flags.get(sessionStorage, 'elena.retry');
  flags.remove(sessionStorage, 'elena.retry');
  const chosen = flags.get(sessionStorage, 'elena.open');
  flags.remove(sessionStorage, 'elena.open');
  if (unfinished) { explainCrash(unfinished); return; }
  if (localReady && MODELS[chosen] && !MODELS[chosen].online) { await loadModel(chosen); return; }
  if (!MODELS[key]) return;
  if (MODELS[key].online) { if (keys[key]) await loadModel(key, true); return; }
  if (!localReady) return;
  if (!(await hasModelInCache(selectedModelId(key), MODEL_STORE).catch(() => false))) return;
  await loadModel(key);
  if (engine && retry && messages.at(-1)?.role === 'user') await answer();
}

// Safari closes a page that asks too much of the phone, without a word. The note left behind says who was running.
let running = '';
function watch(key, step = 'getting ready') {
  running = key && `${key}|${step}`;
  if (key) flags.set(localStorage, 'elena.starting', running); else flags.remove(localStorage, 'elena.starting');
}
// Kept for Settings, so that a problem can be described exactly. It holds no part of the conversation.
function noteTrouble(text) { flags.set(localStorage, 'elena.trouble', `${new Date().toLocaleString()}: ${text}`.slice(0, 400)); showTrouble(); }
function showTrouble() {
  const text = flags.get(localStorage, 'elena.trouble');
  $('trouble').textContent = text ? `Last problem, ${text}` : '';
  $('trouble').classList.toggle('hidden', !text);
}
// Leaving the app is not a crash: iOS may close it in the background at any time.
document.addEventListener('visibilitychange', () => {
  if (!running) return;
  if (document.hidden) flags.remove(localStorage, 'elena.starting'); else flags.set(localStorage, 'elena.starting', running);
});
function explainCrash(note) {
  const [key, step = 'running'] = note.split('|');
  const model = MODELS[key];
  if (!model || model.online) return;
  noteTrouble(`Safari closed the page while ${model.name} was ${step}`);
  if (step !== 'getting ready') flags.set(localStorage, 'elena.light');
  const online = Object.keys(SERVICES).find(name => keys[name]);
  if (online) currentModel = online;
  pickSetup(currentModel);
  $('model-status').textContent = `Safari closed Elena while ${model.name} was ${step}. This iPhone was probably short of memory. Close Hush and other apps and try again${online ? `, or go on with ${MODELS[online].name}` : ', or choose Gemini'}.`;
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
  if (service) $('privacy-text').textContent = `${name} is answering. ${service.privacy} Switch to Willow or Juniper for private talk.`;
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
    busy: `${company} is busy. Try again in a minute.`,
    offline: `${company} can’t be reached. Check the internet and try again.` }[error?.kind] || error?.message || 'Something went wrong.';
}
// What she says when an online reply fails.
function onlineTrouble(error) {
  const { company, blocked } = SERVICES[currentModel], { name } = MODELS[currentModel];
  const elsewhere = 'or switch me to this iPhone in Settings.';
  return {
    limit: `${company}’s free allowance is spent for the moment. Try again later, ${elsewhere}`,
    key: `${company} no longer accepts the key you gave me. Remove it in Settings and paste a fresh one.`,
    offline: `I need the internet for this, and it has left us. Try again, ${elsewhere}`,
    blocked: `${blocked} Put it another way, ${elsewhere}`,
    busy: `The free ${name} models are busy. Try again in a minute, ${elsewhere}`,
    gone: `No free ${name} model is on offer at the moment. Try Gemini, ${elsewhere}`,
    consent: `${company} has no free ${name} that fits your privacy settings there. Allowing free models that may train on your words is up to you, in the Privacy page of your ${company} account.`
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
  // Her moving face and a model on the phone would share one graphics chip, so she starts without it.
  stopFace();
  try {
    const cached = !model.online && await hasModelInCache(modelId, MODEL_STORE).catch(() => false);
    engine = model.online ? await startOnline(key, alreadyTrusted) : await CreateMLCEngine(modelId, {
      appConfig: MODEL_STORE,
      initProgressCallback: report => {
        const percent = Math.max(0, Math.min(100, Math.round((report.progress || 0) * 100)));
        $('progress-bar').style.width = `${percent}%`;
        const phase = report.text || (cached ? 'Loading model from this iPhone…' : 'Downloading model files…');
        $('model-status').textContent = `${phase} · ${percent}%`;
      }
    }, { context_window_size: model.context });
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
    const shown = await showFace($('stage'), { moving: !!MODELS[currentModel].online });
    if (!faceWanted) { shown.remove(); return; }
    face = shown;
    $('app').classList.add('has-face');
    face.smile(2);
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
  return PERSONA + memoryBlock;
}

function renderMessages() {
  const root = $('messages');
  root.replaceChildren();
  $('intro').classList.toggle('hidden', messages.length > 0);
  for (const message of messages) {
    const node = document.createElement('div');
    node.className = `message ${message.role}`;
    node.textContent = message.content;
    root.append(node);
  }
  scrollToBottom();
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
    p.textContent = 'Nothing stored. A refreshing lack of bureaucracy.';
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
function reading() { return MODELS[currentModel].online ? 40000 : flags.get(localStorage, 'elena.light') ? 1000 : 3000; }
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
  if (flags.get(sessionStorage, 'elena.restarted')) { flags.remove(sessionStorage, 'elena.restarted'); return false; }
  if (!flags.set(sessionStorage, 'elena.restarted')) return false;
  flags.set(sessionStorage, 'elena.retry');
  location.reload();
  return true;
}

function startReply(limit) {
  return engine.chat.completions.create({
    messages: [{ role: 'system', content: systemPrompt() }, ...compactHistory(limit)],
    temperature: 0.86,
    top_p: 0.92,
    max_tokens: 320,
    stream: true
  });
}

async function sendMessage(text) {
  busy = true;
  const user = { id: uuid(), role: 'user', content: text, createdAt: Date.now() };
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
  let assistant = { id: uuid(), role: 'assistant', content: '', createdAt: Date.now() };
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
    if (!received) assistant.content = 'I had a thought. It appears to have left without saying goodbye. Try again?';
    messages.push(assistant);
    await db.put('messages', assistant);
    flags.remove(sessionStorage, 'elena.restarted');
  } catch (error) {
    console.error(error);
    if (activeAssistantNode) activeAssistantNode.remove();
    if (onPhone) {
      const lost = LOST.test(`${error?.name} ${error?.message || error}`);
      if (lost || /memory|allocation/i.test(String(error?.message))) flags.set(localStorage, 'elena.light');
      noteTrouble(`${MODELS[currentModel].name} stopped while ${running.split('|')[1]} (${error?.message || error})`);
    }
    if (!MODELS[currentModel].online && LOST.test(`${error?.name} ${error?.message || error}`) && restartForReply()) return;
    const failed = {
      id: uuid(), role: 'assistant', failed: true,
      content: MODELS[currentModel].online ? onlineTrouble(error)
        : /memory|allocation|device|GPU|lost/i.test(String(error?.message || error))
        ? 'The local model appears to have run out of room. Try a shorter exchange, or switch to Willow in Settings.'
        : 'That reply failed locally. Nothing was sent to a server. Try once more; small machines have small tantrums.',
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
$('backdrop').addEventListener('click', closePanels);
function openPanel(id) {
  closePanels();
  $(id).classList.add('open');
  $('backdrop').classList.remove('hidden');
}
function closePanels() {
  $('drawer').classList.remove('open');
  $('memory-panel').classList.remove('open');
  $('backdrop').classList.add('hidden');
}
$('show-memories').addEventListener('click', async () => {
  memories = await db.getAll('memories');
  renderMemories();
  openPanel('memory-panel');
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
  $('load-model').textContent = 'Prepare Elena';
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
    ? `Switch to ${MODELS[next].name}? This conversation and your saved notes will go to ${SERVICES[next].company} with every reply.`
    : `Switch to ${MODELS[next].name}? The current model will be unloaded.`)) { $('model-select').value = currentModel; return; }
  busy = true;
  $('switch-model').disabled = true;
  try {
    if (engine) { await engine.unload(); engine = null; }
    // A model on the phone needs nearly all the room Safari gives a page, so give it a fresh one.
    if (!MODELS[next].online && flags.set(sessionStorage, 'elena.open', next)) { stopFace(); location.reload(); return; }
    closePanels();
    $('app').classList.add('hidden');
    $('setup').classList.remove('hidden');
    currentModel = next;
    pickSetup(next);
    $('load-model').textContent = 'Prepare Elena';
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
  if (!confirm('Start a new conversation? Saved memories will remain.')) return;
  await db.clear('messages');
  messages = [];
  renderMessages();
  toast('A clean page.');
});
$('clear-chat').addEventListener('click', async () => {
  if (waitForReply()) return;
  if (!confirm('Delete the conversation? Saved memories will remain.')) return;
  await db.clear('messages');
  messages = [];
  renderMessages();
  closePanels();
  toast('Conversation cleared.');
});
$('clear-all').addEventListener('click', async () => {
  if (waitForReply()) return;
  if (!confirm('Permanently erase all conversations, memories and saved model preference from this browser?')) return;
  await Promise.all(['messages', 'memories', 'settings'].map(store => db.clear(store)));
  messages = []; memories = []; for (const name in keys) keys[name] = ''; labelKeys();
  flags.remove(localStorage, 'elena.trouble'); flags.remove(localStorage, 'elena.light'); showTrouble();
  renderMessages(); renderMemories(); closePanels();
  if (MODELS[currentModel].online) backToSetup();
  toast('Local data erased.');
});
$('export-data').addEventListener('click', async () => {
  const payload = {
    app: 'Elena Local', version: 1, exportedAt: new Date().toISOString(),
    messages: await db.getAll('messages'), memories: await db.getAll('memories'),
    settings: { model: currentModel }
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  // On iPhone, open the share sheet (Save to Files). A plain download can leave a Home Screen app stuck on a preview.
  const file = new File([blob], 'elena-backup.json', { type: 'application/json' });
  if (matchMedia('(hover: none)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); toast('Backup exported.'); return; }
    catch (error) { if (error?.name === 'AbortError') return; console.warn('Share sheet:', error); }
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = 'elena-backup.json'; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Backup exported.');
});
$('import-data').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (waitForReply()) { event.target.value = ''; return; }
  try {
    const payload = JSON.parse(await file.text());
    if (!Array.isArray(payload.messages) || !Array.isArray(payload.memories)) throw new Error('This is not a recognised Elena backup.');
    if (!confirm('Replace the current conversations and memories with this backup?')) return;
    await db.clear('messages'); await db.clear('memories');
    for (const item of payload.messages) if (item?.id && ['user','assistant'].includes(item.role)) await db.put('messages', item);
    for (const item of payload.memories) if (item?.id && typeof item.content === 'string') await db.put('memories', item);
    // The backup's model is left alone: a restore must never quietly change where her words go.
    messages = await db.getAll('messages'); memories = await db.getAll('memories');
    renderMessages(); renderMemories(); $('model-select').value = currentModel;
    closePanels(); toast('Backup restored.');
  } catch (error) { alert(error.message || 'Could not restore that backup.'); }
  finally { event.target.value = ''; }
});
$('install-help').addEventListener('click', () => alert('In Safari, tap Share, then Add to Home Screen. Open Elena from the new Home Screen icon. Export a backup periodically; iOS may reclaim website storage.'));

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Service worker:', error)));
}

init();
