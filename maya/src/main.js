// Maya is an adaptation of Elena with her own character and picture. Her Gemini is Elena's file, in ../../elena/.
import { openDB } from './storage.js';
import { showPortrait } from './portrait.js';
import { createTogether, noteKey } from './together.js';
import { given, givenId, putTask, reminds, taskTools, taskWords } from './tasks.js';
import { createReminders } from './reminders.js';
import { createGemini } from '../../elena/src/gemini.js';
import { createHaiku } from './haiku.js';
import { tidy } from './tidy.js';

// Who can answer. Both are online, with the user's own key, and neither ever steps in for the other.
const SENDS = 'Your messages, the recent conversation, your saved notes, her personality and her days go to';
const MODELS = {
  gemini: {
    name: 'Gemini', create: createGemini, setting: 'geminiKey', company: 'Google', link: 'https://aistudio.google.com/apikey', get: 'Get a free key from Google',
    print: 'Gemini has a daily limit on the free plan.',
    privacy: `${SENDS} Google with every reply. On the free plan Google may use them, and its reviewers may read them.`
  },
  haiku: {
    name: 'Claude Haiku', create: key => createHaiku(key, countCost), setting: 'claudeKey', company: 'Anthropic', link: 'https://platform.claude.com/settings/keys', get: 'Get a key from Anthropic',
    print: 'Haiku is paid from your credit at Anthropic, well under a cent for each reply. A web search costs one cent more. Settings shows what it has cost this month.',
    privacy: `${SENDS} Anthropic with every reply, and nothing goes to Google. Anthropic normally deletes them within 30 days, but may keep them longer if they seem to break its rules.`
  }
};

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
${traits || NO_TRAITS}

Let the description shape how you speak, what you notice and how you treat the user, in every reply. If earlier replies in this conversation sound different, follow the description, not them. Do not recite it.

${RULES}`;
}

const $ = id => document.getElementById(id);
let db;
let engine = null;
let currentModel = 'gemini';
let messages = [];
let memories = [];
let traits = null; // null: never asked; '': the user chose to leave it open
let busy = false;
let activeAssistantNode = null;
let face = null;
const keys = { gemini: '', haiku: '' };
let costs = {}; // what Haiku cost, by month

function uuid() { return crypto.randomUUID(); }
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
    for (const name in MODELS) keys[name] = (await db.get('settings', MODELS[name].setting))?.value || '';
    costs = (await db.get('settings', 'costs'))?.value || {};
    labelKeys();
    if (traits === null) await askTraits();
    // Someone who used a model on the phone chooses anew: her words must not start to go online by themselves.
    $('setup-notice').classList.toggle('hidden', !saved?.value || !!MODELS[saved.value]);
    $('setup').classList.remove('hidden');
    $('load-model').disabled = false;
    document.querySelectorAll('input[name="setup-model"]').forEach(radio => {
      radio.addEventListener('change', () => { if (busy) return; currentModel = radio.value; describeSetup(); });
    });
    pickSetup(currentModel);
    $('load-model').addEventListener('click', () => loadModel(currentModel));
    tidy();
    // Safari reloads pages often, so go on without asking again.
    if (keys[saved?.value]) await loadModel(saved.value, true);
  } catch (error) {
    console.error(error);
    $('unsupported').classList.remove('hidden');
  }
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
  const { name, company, print, link, get, privacy } = MODELS[key];
  // A key typed for one company must never be sent to the other.
  if ($('key-input').dataset.service !== key) { $('key-input').value = ''; $('key-input').dataset.service = key; }
  $('setup-eyebrow').textContent = `A CONVERSATION THROUGH ${company.toUpperCase()}`;
  $('setup-print').textContent = `${print} You can change who answers at any time in Settings.`;
  $('key-label').textContent = `Your ${name} key`;
  $('key-input').placeholder = keys[key] ? 'Your saved key will be used' : 'Paste your key';
  $('key-link').href = link;
  $('key-link').textContent = get;
  $('key-privacy').textContent = `${privacy} Leave out anything personal.`;
  $('model-status').textContent = '';
}
function where(key = currentModel) { return `online, through ${MODELS[key].company}`; }
function labelPlace() {
  const { name, company, privacy } = MODELS[currentModel];
  $('footnote').textContent = `${name} · SENT TO ${company}`.toUpperCase();
  $('privacy-text').textContent = `${name} is answering. ${privacy}`;
}
// Haiku's price, counted here from what Anthropic reports with each answer.
const month = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
function countCost(dollars, searches) {
  const now = costs[month()] || { dollars: 0, answers: 0 };
  costs = Object.fromEntries(Object.entries({ ...costs, [month()]: { dollars: now.dollars + dollars, answers: now.answers + 1, searches: (now.searches || 0) + searches } }).sort().slice(-12));
  const value = costs; write(() => db.put('settings', { key: 'costs', value }));
  labelCost();
}
function labelCost() {
  const { dollars: spent = 0, searches = 0 } = costs[month()] || {};
  $('haiku-cost').classList.toggle('hidden', !keys.haiku && !spent);
  $('haiku-cost').textContent = !spent ? 'Haiku has cost nothing this month.' : `Haiku has cost ${spent < 0.01 ? 'less than a cent' : `$${spent.toFixed(2)}`} this month${searches ? `, with ${searches} web search${searches === 1 ? '' : 'es'}` : ''}, by Maya’s own count. Anthropic’s page has the exact bill.`;
}
function labelKeys() { for (const name in MODELS) $(`${name}-key-state`).textContent = keys[name] ? 'Saved' : 'None'; labelCost(); }

async function startOnline(name, alreadyTrusted) {
  const service = MODELS[name];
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
  return {
    key: `${company} did not accept that key. Check that you copied all of it.`,
    limit: company === 'Google' ? 'The free limit is used up for now. Try again later.' : 'The spending limit at Anthropic is reached. You can change it on Anthropic’s page.',
    credit: 'The key is right, but there is no credit at Anthropic. Add some on Anthropic’s page, then try again.',
    place: 'Anthropic does not allow this key to use Haiku.', busy: `${company} is very busy just now. Try again in a minute.`,
    slow: `${company} took too long to answer. Try again.`, offline: `${company} can’t be reached. Check the internet and try again.`
  }[error?.kind] || (error?.kind ? `${company} did not answer as expected. Try again.` : error?.message) || 'Something went wrong.';
}
// What she says when a reply fails.
function onlineTrouble(error) {
  const { name, company } = MODELS[currentModel];
  const elsewhere = `or let ${currentModel === 'gemini' ? 'Haiku' : 'Gemini'} answer, in Settings.`;
  return {
    limit: company === 'Google' ? `Google’s free allowance is spent for the moment. Try again later, ${elsewhere}` : `The spending limit at Anthropic is reached. Change it on Anthropic’s page, ${elsewhere}`,
    credit: `The credit at Anthropic is used up. Add some on Anthropic’s page, ${elsewhere}`,
    key: `${company} no longer accepts the key you gave me. Remove it in Settings and paste a fresh one.`,
    place: `Anthropic does not allow this key to use Haiku. Paste another one, ${elsewhere}`,
    busy: `${company} is very busy just now. Try again in a minute, ${elsewhere}`,
    offline: 'I need the internet for this, and I can’t reach it. Try again in a moment.',
    blocked: `${company} would not let me answer that. Put it another way, ${elsewhere}`
  }[error?.kind] || `${name} did not answer. Try once more, ${elsewhere}`;
}

async function loadModel(key, alreadyTrusted = false) {
  if (busy || !MODELS[key]) return;
  busy = true;
  currentModel = key;
  $('load-model').disabled = true;
  $('model-select').value = key;
  const model = MODELS[key];
  pickSetup(key);
  $('model-status').textContent = `Asking ${model.company}…`;
  setStatus(`Preparing ${model.name}`, 'busy');
  try {
    engine = await startOnline(key, alreadyTrusted);
    labelPlace();
    await db.put('settings', { key: 'model', value: key });
    $('setup-notice').classList.add('hidden');
    $('setup').classList.add('hidden');
    $('app').classList.remove('hidden');
    setStatus(`${model.name} · ${where(key)}`);
    toast(`${model.name} is ready.`);
    startFace();
  } catch (error) {
    console.error(error);
    engine = null;
    $('model-status').textContent = startTrouble(error, model);
    $('load-model').disabled = false;
    $('load-model').textContent = 'Try again';
    setStatus('Not ready', 'error');
  } finally { busy = false; }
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
    const shown = await showPortrait($('stage'));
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
  const notes = memories.slice(-80).map(item => `• ${item.content}`).join('\n').slice(0, 12000);
  const memoryBlock = notes ? `\n\nSAVED NOTES ABOUT THE USER\n${notes}` : '\n\nSAVED NOTES\nThere are no saved notes yet. Do not infer personal facts.';
  return character() + memoryBlock + herDays() + taskWords(tasks(), macTakes()) + clocks();
}
// Without this she guesses the time.
function clocks() {
  const cities = { 'New York': 'America/New_York', 'Los Angeles': 'America/Los_Angeles', 'S\u00e3o Paulo': 'America/Sao_Paulo', London: 'Europe/London', Paris: 'Europe/Paris', Johannesburg: 'Africa/Johannesburg', Antananarivo: 'Indian/Antananarivo', Mauritius: 'Indian/Mauritius', Dubai: 'Asia/Dubai', Mumbai: 'Asia/Kolkata', Singapore: 'Asia/Singapore', Beijing: 'Asia/Shanghai', Tokyo: 'Asia/Tokyo', Sydney: 'Australia/Sydney' }, at = (timeZone, more) => new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', hour: '2-digit', minute: '2-digit', ...more }).format(new Date());
  return `\n\nNOW\nWhere the user is: ${at(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}. These clocks are exact at this very moment, summer and winter time included:\n${Object.entries(cities).map(([city, zone]) => `- ${city}: ${at(zone)}`).join('\n')}\nFor these cities copy the clock as it stands. Never work it out from the user\u2019s own time with a difference you remember. To say what time it is now, use these clocks, not a time from earlier in the conversation. For another place, start from the listed city that shares its time zone. Don\u2019t mention the time unless it matters.\nThe app puts in brackets, above each message of the user, when it was sent, by the user\u2019s own clock. The conversation may have gone on for days and on several devices. What you or the user said earlier about the time, such as \u201cgood night\u201d or \u201cit\u2019s past midnight\u201d, was about that moment: it was not a mistake, so don\u2019t correct it. Never write such brackets yourself.\nWhen the user asks a plain question, whatever your mood, your first sentence answers it exactly, for example with the hour and minutes. Tease afterwards if you like, never instead. If you don\u2019t know, say so in a few words.`;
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

// When the user sent it, for her alone: she can't tell otherwise that last night's greeting was last night, above all when it was
// said on another device. Always the full date, so that an old message reads the same each time. Not on her own, or she would copy it.
function sentAt(time) { return new Date(time).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
function compactHistory(limit = 40000) {
  // What was said to a model on the phone (before version 16), or before that was noted down, stays here. The full conversation remains stored.
  const recent = messages.filter(message => !message.failed && message.online).slice(-80).map(({ role, content, createdAt }) => ({ role, content: role === 'user' ? `[${sentAt(createdAt)}]\n${content}` : content }));
  let chars = 0;
  const kept = [];
  for (let i = recent.length - 1; i >= 0; i--) {
    const cost = recent[i].content.length;
    if (chars + cost > limit && kept.length > 0) break;
    kept.unshift(recent[i]);
    chars += cost;
  }
  return kept;
}

async function sendMessage(text) {
  busy = true;
  const user = { id: uuid(), role: 'user', content: text, createdAt: Date.now(), online: true };
  messages.push(user);
  await db.put('messages', user);
  renderMessages();
  await answer();
}

async function answer() {
  busy = true;
  setGenerating(true);
  face?.think();
  let assistant = { id: uuid(), role: 'assistant', content: '', createdAt: Date.now(), online: true };
  savedNow = [];
  try {
    const stream = await engine.chat.completions.create({
      messages: [{ role: 'system', content: systemPrompt() }, ...compactHistory()],
      temperature: 0.86, top_p: 0.92, // for Gemini; Haiku takes neither
      tools: taskTools(macTakes()), use: useTool
    });
    const node = document.createElement('div');
    node.className = 'message assistant';
    $('messages').append(node);
    activeAssistantNode = node;
    let received = false, searching = false;
    const sources = [];
    for await (const chunk of stream) {
      if (chunk.searching) { searching = true; setStatus(`${MODELS[currentModel].name} · searching the web`, 'busy'); }
      if (chunk.source && !sources.some(s => s.url === chunk.source.url)) sources.push(chunk.source);
      const piece = chunk.choices?.[0]?.delta?.content || '';
      if (!piece) continue;
      received = true;
      assistant.content += piece;
      node.textContent = assistant.content;
      if (searching) { searching = false; setStatus(`${MODELS[currentModel].name} · answering`, 'busy'); }
      face?.say(piece);
      scrollToBottom();
    }
    if (!received) assistant.content = 'I lost that one. Say it again?';
    if (savedNow.length || sources.length) assistant.more = { ...(savedNow.length && { saved: savedNow }), ...(sources.length && { sources: sources.slice(0, 6) }) };
    messages.push(assistant);
    await db.put('messages', assistant);
    if (assistant.more) drawLater = true;
  } catch (error) {
    console.error(error);
    if (activeAssistantNode) activeAssistantNode.remove();
    const failed = { id: uuid(), role: 'assistant', failed: true, content: onlineTrouble(error), createdAt: Date.now() };
    messages.push(failed);
    await db.put('messages', failed);
    renderMessages();
  } finally {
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
for (const name in MODELS) $(`forget-${name}`).addEventListener('click', async () => {
  const label = MODELS[name].name;
  if (!keys[name]) { toast(`No key is saved. Choose ${label} above to add one.`); return; }
  if (waitForReply() || !confirm(`Remove your ${label} key from this iPhone?`)) return;
  await db.delete('settings', MODELS[name].setting);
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
  if (!confirm(`Switch to ${MODELS[next].name}? This conversation, your saved notes, her personality and her days will go to ${MODELS[next].company} with every reply.${next === 'haiku' && together?.state().on ? ' Sync is on, so your Mac still uses them with Google’s Gemini.' : ''}`)) { $('model-select').value = currentModel; return; }
  currentModel = next;
  stopFace();
  backToSetup();
  // Without a key there is nothing to try yet; the screen asks for one.
  if (keys[next]) await loadModel(next); else $('model-status').textContent = `${MODELS[next].name} needs a key first.`;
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
  if (!confirm('Permanently erase all conversations, memories, her personality and your keys from this browser?' + (together?.state().on ? ' This iPhone also leaves the sync. Your Mac and the shared copy stay as they are.' : ''))) return;
  await reminders?.stop();
  together?.leave(); theirs = {}; shareAll = false; await writes;
  await Promise.all(['messages', 'memories', 'settings'].map(store => db.clear(store)));
  messages = []; memories = []; showSync(); for (const name in keys) keys[name] = ''; labelKeys();
  renderMessages(); renderMemories(); closePanels();
  traits = null; showTraits();
  costs = {}; labelCost(); backToSetup();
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
let shareAll = false; // also chats had with a model on the phone (before version 16), and chats from before that was noted down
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
// What she did on the Mac, so that she knows it here too.
function herDays() {
  if (!theirs['p:world'] && !pages().length) return '';
  const diary = pages().slice(-12).map(p => `${p.when}${p.mood ? ` (${p.mood})` : ''}: ${p.text}`).join('\n').slice(-6000);
  return `\n\nYOUR WORLD\n${String(theirs['p:world'] || 'Not described.').slice(0, 6000)}`
    + `\n\nUNDER WAY\n${(theirs['p:life'] || []).map(t => `- ${t.name}: ${t.state}`).join('\n') || '- Nothing in particular.'}`
    + `\n\nYOUR DIARY, NEWEST LAST\n${diary || 'Nothing yet.'}`
    + '\n\nThis is your own imagined life. Mention it when it fits, never as a list, and do not add large events to it. What the diary says you read, with a link, is real. You write the diary and look things up on the user\u2019s Mac.' + (currentModel === 'gemini' ? ' Here you cannot look things up on the web, so say so if asked.' : '');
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
