// Quill's AI proofreader, the part that talks to Google's Gemini (free plan).
// Runs in the main process, so the window never waits on the network.
'use strict';

const KEY_PAGE = 'https://aistudio.google.com/apikey';
// QUILL_GEMINI_URL lets the automatic tests point Quill at a pretend Gemini.
const API = (process.env.QUILL_GEMINI_URL || 'https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent');
const MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-flash-latest'];

const AUTO_BATCH = 12; // sentences per request while typing
const FULL_BATCH = 25; // sentences per request for "Proofread Whole Document"
const FAST = !!process.env.QUILL_TEST_FAST; // the automatic tests don't wait a minute
const GAP = FAST ? 200 : 4500; // ms between requests (the free plan allows about 15 a minute)
const BUSY_WAIT = FAST ? 1500 : 60000; // after every model said "too many requests"

const PROMPT =
  'You are a careful proofreader. You get numbered sentences from a piece of ' +
  'writing, often fiction. For each sentence find only real mistakes: grammar, ' +
  'spelling, typos, missing or doubled words, wrong word (their/there, its/it\'s, ' +
  'affect/effect, then/than), subject-verb agreement, tense slips, wrong word ' +
  'forms (walked quick -> walked quickly), and clearly wrong punctuation such ' +
  'as a comma splice. Do NOT flag style, voice, word choice that is merely ' +
  'unusual, deliberate fragments, dialogue that imitates how people talk, ' +
  'British or American spellings, the Oxford comma, or anything that is a ' +
  'matter of taste. Never rewrite a whole sentence.\n' +
  'Answer with a JSON array, one object per mistake:\n' +
  '  id: the sentence id\n' +
  '  problem: the wrong words, copied character for character from the ' +
  'sentence, as short as possible but long enough to appear only once in it\n' +
  '  fix: the corrected words that replace problem (empty string to delete)\n' +
  '  why: a short, friendly reason in plain English, at most 12 words\n' +
  'Answer [] when every sentence is fine.';

const SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: { id: { type: 'INTEGER' }, problem: { type: 'STRING' }, fix: { type: 'STRING' }, why: { type: 'STRING' } },
    required: ['id', 'problem', 'fix', 'why'],
  },
};

function buildBody(batch) {
  return {
    systemInstruction: { parts: [{ text: PROMPT }] },
    contents: [{ role: 'user', parts: [{ text: 'Sentences:\n' + JSON.stringify(batch.map((s, i) => ({ id: i, sentence: s }))) }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA },
  };
}

function parseAnswer(raw, batch) {
  const data = JSON.parse(raw);
  let text = '';
  const cand = (data.candidates || [])[0];
  for (const part of ((cand && cand.content) || {}).parts || []) if (!part.thought && part.text) text += part.text;
  text = text.trim();
  if (text.startsWith('```')) text = text.replace(/^`+(json)?/, '').replace(/`+$/, '').trim();
  const found = {};
  for (const s of batch) found[s] = [];
  let items = text ? JSON.parse(text) : [];
  if (!Array.isArray(items)) items = [items];
  for (const it of items) {
    const s = batch[parseInt(it && it.id, 10)];
    if (s === undefined) continue;
    const problem = String(it.problem || '').trim();
    const fix = String(it.fix || '').trim();
    const why = String(it.why || '').trim();
    if (!problem || !s.includes(problem) || fix === problem) continue;
    if (found[s].some((x) => x.problem === problem)) continue;
    found[s].push({ problem, fix, why });
  }
  return found;
}

function errorMessage(raw) {
  try { return (JSON.parse(raw).error || {}).message || raw; } catch (e) { return raw; }
}

// Returns { status, result, model }. status: ok, badkey, busy, offline, error.
async function askGemini(fetchFn, key, batch, model) {
  const body = JSON.stringify(buildBody(batch));
  const models = (model ? [model] : []).concat(MODELS.filter((m) => m !== model));
  let last = { status: 'error', result: 'No AI model answered.' };
  let busy = null; // a model said it is overloaded or out of free quota
  for (const m of models) {
    let res, raw;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 45000);
      try {
        res = await fetchFn(API.replace('%s', m), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'x-goog-api-key': key },
          body, signal: ctrl.signal,
        });
        raw = await res.text();
      } finally { clearTimeout(timer); }
    } catch (e) {
      return { status: 'offline', result: String((e && e.message) || e || 'no connection') };
    }
    const code = res.status;
    const msg = errorMessage(raw);
    if (code === 200) {
      try { return { status: 'ok', result: parseAnswer(raw, batch), model: m }; }
      catch (e) { return { status: 'error', result: "Couldn't read the AI's answer (" + e.message + ')', model: m }; }
    }
    if (code === 404) { last = { status: 'error', result: msg }; continue; } // that model isn't offered any more
    if ((code === 400 && /key|permission/i.test(msg)) || code === 401 || code === 403) return { status: 'badkey', result: msg };
    if ([429, 500, 502, 503, 504].includes(code)) { busy = { status: 'busy', result: msg }; continue; } // try the next model
    return { status: 'error', result: (code + ' ' + msg).slice(0, 300), model: m };
  }
  return busy || last;
}

// One request at a time for the whole app, spaced out for the free plan.
let chain = Promise.resolve();
let nextOk = 0;
function ask(fetchFn, key, batch, model) {
  const run = async () => {
    const wait = nextOk - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    let res;
    try { res = await askGemini(fetchFn, key, batch, model); } catch (e) { res = { status: 'error', result: String(e) }; }
    nextOk = Date.now() + (res.status === 'busy' ? BUSY_WAIT : GAP);
    return res;
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}

module.exports = { ask, KEY_PAGE, AUTO_BATCH, FULL_BATCH, GAP, BUSY_WAIT, MODELS, _test: { parseAnswer, askGemini } };
