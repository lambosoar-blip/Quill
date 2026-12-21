// Ideas for clunky sentences, from Google's Gemini (free plan, the writer's own key).
// GECToR fixes mistakes on the computer itself but can only change single words; this
// optional second look is what offers smoother versions of whole sentences.
export const KEY_PAGE = 'https://aistudio.google.com/apikey';
const MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-flash-latest'];
export const BATCH = 12;

const PROMPT =
  'You help a fiction writer. You get numbered sentences from their writing. Flag only sentences that read ' +
  'clunky: tangled word order, a pile-up of clauses, needless repetition, a phrase that trips the reader. ' +
  'Leave alone sentences that are merely plain, deliberate fragments, dialogue that imitates how people talk, ' +
  'and anything that is a matter of taste. Do not flag grammar or spelling mistakes; another tool does that. ' +
  'For each flagged sentence give one or two smoother versions that keep the meaning, the voice, the tense, ' +
  'the point of view, every quotation mark exactly as it is, and the writer\u2019s British or American spelling. ' +
  'Change as little as you can.\n' +
  'Answer with a JSON array, one object per flagged sentence:\n' +
  '  id: the sentence id\n' +
  '  why: what makes it clunky, in plain friendly English, at most 12 words\n' +
  '  alternatives: an array of one or two rewritten sentences\n' +
  'Answer [] when every sentence reads well.';

const SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: { id: { type: 'INTEGER' }, why: { type: 'STRING' }, alternatives: { type: 'ARRAY', items: { type: 'STRING' } } },
    required: ['id', 'why', 'alternatives'],
  },
};

function parse(raw, batch) {
  const data = JSON.parse(raw);
  let text = '';
  const cand = (data.candidates || [])[0];
  for (const part of ((cand && cand.content) || {}).parts || []) if (!part.thought && part.text) text += part.text;
  text = text.trim().replace(/^```(json)?/, '').replace(/```$/, '').trim();
  const found = {};
  for (const s of batch) found[s] = [];
  let items = text ? JSON.parse(text) : [];
  if (!Array.isArray(items)) items = [items];
  for (const it of items) {
    const s = batch[parseInt(it && it.id, 10)];
    if (s === undefined) continue;
    const alts = (Array.isArray(it.alternatives) ? it.alternatives : []).map((a) => String(a).trim()).filter((a) => a && a !== s);
    if (alts.length) found[s].push({ kind: 'clunky', why: String(it.why || '').trim(), alternatives: alts.slice(0, 2) });
  }
  return found;
}

function message(raw) { try { return (JSON.parse(raw).error || {}).message || raw; } catch (e) { return raw; } }

// post(url, headers, body) -> { status, text }, from the app shell (no network in the page)
// returns { status: ok | badkey | busy | offline | error, result, model }
export async function askGemini(post, key, batch, model, apiUrl) {
  const api = apiUrl || 'https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent';
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: PROMPT }] },
    contents: [{ role: 'user', parts: [{ text: 'Sentences:\n' + JSON.stringify(batch.map((s, i) => ({ id: i, sentence: s }))) }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA },
  });
  const models = (model ? [model] : []).concat(MODELS.filter((m) => m !== model));
  let last = { status: 'error', result: 'No AI model answered.' };
  let busy = null;
  for (const m of models) {
    let res;
    try { res = await post(api.replace('%s', m), { 'Content-Type': 'application/json; charset=utf-8', 'x-goog-api-key': key }, body); }
    catch (e) { return { status: 'offline', result: String((e && e.message) || e) }; }
    if (!res || res.status === 0) return { status: 'offline', result: (res && res.text) || 'no connection' };
    const msg = message(res.text);
    if (res.status === 200) {
      try { return { status: 'ok', result: parse(res.text, batch), model: m }; }
      catch (e) { return { status: 'error', result: "Couldn't read the AI's answer (" + e.message + ')', model: m }; }
    }
    if (res.status === 404) { last = { status: 'error', result: msg }; continue; }
    if ((res.status === 400 && /key|permission/i.test(msg)) || res.status === 401 || res.status === 403) return { status: 'badkey', result: msg };
    if ([429, 500, 502, 503, 504].includes(res.status)) { busy = { status: 'busy', result: msg }; continue; }
    return { status: 'error', result: (res.status + ' ' + msg).slice(0, 300), model: m };
  }
  return busy || last;
}
