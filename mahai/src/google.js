// Asking Gemini. When a model has reached its limit, is busy or is slow, the next one answers.
import { MIN, HOUR, DAY, clip } from './words.js';

const API = 'https://generativelanguage.googleapis.com/v1beta/';
// The least silent thinking each model accepts; she should answer quickly.
const THINK = { 'gemini-3.8-flash': 'low', 'gemini-3.6-flash': 'minimal', 'gemini-3.5-flash-lite': 'minimal', 'gemini-3.1-flash-lite': 'minimal', 'gemini-flash-latest': 'low' };
// 3.8 Flash is the sharpest, but it often keeps people waiting for minutes, so it only stands in for the others.
export const THOROUGH = ['gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-3.1-flash-lite'];
export const QUICK = ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.1-flash-lite', 'gemini-flash-latest'];
// For documents, advice and explanations the thinking is worth waiting for. Without it the answers come out thin.
const THINK_DEEP = { 'gemini-3.8-flash': 'low', 'gemini-3.6-flash': 'medium', 'gemini-3.5-flash-lite': 'medium', 'gemini-3.1-flash-lite': 'medium', 'gemini-flash-latest': 'low' };
const FIRST_WORD = 25000, BETWEEN = 25000, PATIENCE = 2500; // after PATIENCE without a word, a second model is asked as well
// The second one is a lighter model. When depth counts, it gets its turn only if the first one stays silent for long.
const DEEP = { first: 70000, between: 45000, patience: 18000 };

const WHY = {
  key: 'Google did not accept the Gemini key. Copy it again from Google\u2019s page and paste it once more.',
  limit: 'Gemini has reached its limit for now. It usually comes back within a minute; on the free plan sometimes only the next day.',
  offline: 'This device is not connected to the internet.',
  slow: 'Google is taking too long to answer just now.',
  cut: 'The connection to Google broke off, and trying again did not help.',
  blocked: 'Google would not let me answer that.',
  place: 'Google says Gemini is not available from where you are.',
  nosearch: 'The web search gave nothing I can rely on.',
  other: 'Gemini could not answer just now.'
};
export class Trouble extends Error { constructor(kind, detail = '') { super(WHY[kind] || WHY.other); this.kind = kind; this.detail = detail; } }

const resting = new Map(), wait = ms => new Promise(done => setTimeout(done, ms));
export const wakeAll = () => resting.clear();

async function once(key, model, body, { heard, deep, first = deep ? DEEP.first : FIRST_WORD, stop = new AbortController() }) {
  let alarm = setTimeout(() => stop.abort('slow'), first);
  const again = () => { clearTimeout(alarm); alarm = setTimeout(() => stop.abort('slow'), deep ? DEEP.between : BETWEEN); };
  try {
    const response = await fetch(`${API}models/${model}:streamGenerateContent?alt=sse`, { method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) });
    if (!response.ok) return { status: response.status, why: await response.text() };
    const answer = { model, parts: [], text: '', calls: [], grounding: {}, stop: '' };
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let left = '';
    for (;;) {
      const { done, value } = await reader.read();
      again();
      left += done ? '\n' : decoder.decode(value, { stream: true });
      const lines = left.split(/\r?\n/);
      left = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const data = JSON.parse(line.slice(5)), piece = data.candidates?.[0];
        if (data.error) return { status: data.error.code || 500, why: JSON.stringify(data.error) };
        answer.stop = data.promptFeedback?.blockReason || piece?.finishReason || answer.stop;
        if (piece?.groundingMetadata) answer.grounding = { ...answer.grounding, ...piece.groundingMetadata };
        for (const part of piece?.content?.parts || []) {
          if (!answer.parts.length) heard?.('');
          answer.parts.push(part);
          if (part.functionCall) answer.calls.push(part.functionCall);
          else if (part.text && !part.thought) { answer.text += part.text; heard?.(answer.text); }
        }
      }
      if (done) break;
    }
    if (!answer.stop) return { status: 0, lost: 'cut' }; // it broke off in the middle
    answer.text = answer.text.trim();
    return { status: 200, answer };
  } catch (error) {
    return { status: 0, lost: stop.signal.aborted ? 'slow' : navigator.onLine === false ? 'offline' : 'cut', why: String(error) };
  } finally { clearTimeout(alarm); }
}

// Asks one model and, when someone is waiting and it stays silent, one more; whoever speaks first goes on.
function firstToSpeak(key, model, queue, bodyFor, opt, rest) {
  return new Promise(resolve => {
    const running = new Map();
    let winner = '', timer;
    const start = m => {
      const stop = new AbortController();
      running.set(m, stop);
      once(key, m, bodyFor(m), { ...opt, stop, heard(text) {
        if (!winner) { winner = m; clearTimeout(timer); for (const [other, s] of running) if (other !== m) { rest(other, 3 * MIN); s.abort('late'); } }
        if (winner === m && text) opt.heard?.(text);
      } }).then(result => {
        if (winner && winner !== m) return;
        running.delete(m);
        if (!winner && result.status !== 200 && running.size) { rest(m, 2 * MIN); return; } // the other one may still answer
        clearTimeout(timer); for (const s of running.values()) s.abort('late');
        resolve({ ...result, model: m });
      });
    };
    start(model);
    if (opt.heard && !opt.search) timer = setTimeout(() => { if (queue.length) start(queue.shift()); }, opt.deep ? DEEP.patience : PATIENCE);
  });
}

// opt: deep (think it through), search (its limits are counted apart), pinned (the model that made the last tool call), heard(text so far),
// again() when a new attempt starts, first (how long to wait for the first word), enough (she may have nothing to add), used(model) for the count.
export async function ask(key, models, body, opt = {}) {
  const tag = opt.search ? 'search ' : '', awake = models.filter(m => (resting.get(tag + m) || 0) < Date.now());
  const queue = [...(awake.length ? awake : models)];
  if (opt.pinned && queue.includes(opt.pinned)) queue.unshift(...queue.splice(queue.indexOf(opt.pinned), 1));
  let limited = false, lost = 0, thinking = true, detail = '', model = queue.shift();
  while (model) {
    const bodyFor = m => {
      const b = structuredClone(body);
      b.generationConfig ||= {};
      const level = (opt.deep ? THINK_DEEP : THINK)[m];
      if (thinking && level) b.generationConfig.thinkingConfig = { thinkingLevel: level };
      // A tool call remembers which model made it. When another one goes on, Google asks for this word instead.
      if (opt.pinned && opt.pinned !== m) for (const c of b.contents) for (const p of c.parts) if (p.thoughtSignature) p.thoughtSignature = 'skip_thought_signature_validator';
      return b;
    };
    const { status, answer, why = '', lost: how, model: spoke } = await firstToSpeak(key, model, queue, bodyFor, opt, (m, time) => resting.set(tag + m, Date.now() + time));
    model = spoke;
    detail = `${model} ${status} ${clip(why, 300)}`;
    if (status === 200) {
      opt.used?.(model);
      if (answer.text || answer.calls.length || (opt.enough && answer.stop === 'STOP')) return answer;
      if (/SAFETY|PROHIBITED|BLOCKLIST|SPII/.test(answer.stop)) throw new Trouble('blocked', answer.stop);
    } else if (!status) { // one lost connection is common and means little
      if (++lost > 2) throw new Trouble(how, why);
      opt.again?.();
      if (how === 'slow') resting.set(tag + model, Date.now() + 10 * MIN); // perhaps only this one is slow
      else { await wait(lost === 1 ? 1000 : 3500); continue; }
      if (!queue.length) throw new Trouble('slow', why);
    } else {
      if (status === 400 && thinking && /thinking/i.test(why)) { thinking = false; continue; }
      if (/location is not supported/i.test(why)) throw new Trouble('place', why);
      if (status === 401 || (status === 403 && !opt.search) || (status === 400 && /api.?key/i.test(why))) throw new Trouble('key', why);
      if (status === 429) { limited = true; resting.set(tag + model, Date.now() + (/PerDay/i.test(why) ? HOUR : 2 * MIN)); }
      else resting.set(tag + model, Date.now() + (status === 404 ? DAY : 2 * MIN));
      opt.again?.();
    }
    thinking = true; model = queue.shift();
  }
  console.warn('gemini:', detail);
  throw new Trouble(limited ? 'limit' : 'other', detail);
}
export async function askJSON(key, system, prompt, schema, opt) {
  const answer = await ask(key, opt?.models || QUICK, {
    systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { maxOutputTokens: opt?.deep ? 16000 : 5000, responseMimeType: 'application/json', responseSchema: schema }
  }, opt);
  try { return JSON.parse(answer.text.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { throw new Trouble('other', 'no JSON'); }
}
export async function checkKey(key) { // '' when the key is good, otherwise the kind of trouble
  try {
    const response = await fetch(`${API}models?pageSize=1`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(20000) });
    if (response.ok || response.status === 429) return '';
    return /location is not supported/i.test(await response.text()) ? 'place' : response.status >= 500 ? 'other' : 'key';
  } catch { return navigator.onLine === false ? 'offline' : 'cut'; }
}
