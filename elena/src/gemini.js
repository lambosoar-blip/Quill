// Lets Elena speak through Google's Gemini with the user's own key, instead of a model on the phone.
// It answers in the same shape as WebLLM, so the chat code doesn't care which one is running.

const API = 'https://generativelanguage.googleapis.com/v1beta/';
// Best first. When one has reached its free limit or is busy, the next one answers.
const MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-flash-latest', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'];
const REST = 10 * 60 * 1000;

export class GeminiError extends Error {
  // kind: key, limit, offline, blocked or other
  constructor(kind, detail = '') { super(`Gemini ${kind}${detail ? `: ${detail}` : ''}`); this.name = 'GeminiError'; this.kind = kind; }
}

async function ask(path, key, body, signal) {
  try {
    // The key travels in a header, never in the address.
    return await fetch(API + path, {
      method: body ? 'POST' : 'GET', signal, referrerPolicy: 'no-referrer',
      headers: { 'x-goog-api-key': key, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) })
    });
  } catch (error) { throw new GeminiError('offline', error?.message); }
}
async function reason(response) {
  try { const { error } = await response.json(); return `${error?.message || ''} ${JSON.stringify(error?.details || '')}`; } catch { return ''; }
}
const badKey = (status, why) => status === 401 || status === 403 || (status === 400 && /api.?key/i.test(why));

function request({ messages, temperature, top_p }, thinking) {
  const contents = [];
  for (const { role, content } of messages) {
    if (role === 'system') continue;
    const as = role === 'assistant' ? 'model' : 'user';
    const last = contents.at(-1);
    if (last?.role === as) last.parts[0].text += `\n\n${content}`;
    else if (last || as === 'user') contents.push({ role: as, parts: [{ text: content }] });
  }
  return {
    systemInstruction: { parts: [{ text: messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n') }] },
    contents,
    // The limit counts her silent thinking too, so it is well above the length of a reply.
    generationConfig: { temperature, topP: top_p, maxOutputTokens: 3000, ...(thinking && { thinkingConfig: { thinkingLevel: 'low' } }) }
  };
}

// Google sends the reply as lines that start with "data:"; a line can arrive in pieces.
async function* pieces(response) {
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let rest = '', spoke = false, why = '';
  for (;;) {
    let step;
    try { step = await reader.read(); } catch (error) { throw new GeminiError('offline', error?.message); }
    rest += step.done ? `${decoder.decode()}\n` : decoder.decode(step.value, { stream: true });
    const lines = rest.split(/\r?\n/);
    rest = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      let data;
      try { data = JSON.parse(line.slice(5)); } catch { continue; }
      if (data.error) throw new GeminiError('other', data.error.message);
      const answer = data.candidates?.[0];
      why = data.promptFeedback?.blockReason || (/SAFETY|PROHIBITED|BLOCKLIST|SPII|RECITATION/.test(answer?.finishReason) ? answer.finishReason : why);
      for (const part of answer?.content?.parts || []) {
        if (part.thought || !part.text) continue;
        spoke = true;
        yield { choices: [{ delta: { content: part.text } }] };
      }
    }
    if (step.done) break;
  }
  if (!spoke && why) throw new GeminiError('blocked', why);
}

export function createGemini(key) {
  const resting = new Map();
  async function create(options) {
    let limited = false, last = '';
    const now = Date.now();
    const ready = MODELS.filter(model => (resting.get(model) || 0) < now);
    for (const model of ready.length ? ready : MODELS) {
      // models from before 3.5 don't know the "low" setting
      let response = await ask(`models/${model}:streamGenerateContent?alt=sse`, key, request(options, !model.includes('2.5')));
      let why = response.ok ? '' : await reason(response);
      if (response.status === 400 && /thinking/i.test(why)) {
        response = await ask(`models/${model}:streamGenerateContent?alt=sse`, key, request(options, false));
        why = response.ok ? '' : await reason(response);
      }
      if (response.ok) return pieces(response);
      if (badKey(response.status, why)) throw new GeminiError('key', why);
      if (/location is not supported/i.test(why)) throw new GeminiError('other', why);
      last = `${response.status} ${why}`;
      if (response.status === 429) limited = true;
      if (response.status === 429 || response.status === 404) resting.set(model, Date.now() + REST);
      else if (response.status < 500) break;
    }
    throw new GeminiError(limited ? 'limit' : 'other', last);
  }
  return {
    // Asks only for the list of models, so checking the key uses up no replies.
    async check() {
      const response = await ask('models?pageSize=1', key);
      if (response.ok) return;
      const why = await reason(response);
      throw new GeminiError(badKey(response.status, why) ? 'key' : response.status === 429 ? 'limit' : 'other', `${response.status} ${why}`);
    },
    async resetChat() {},
    async unload() {},
    chat: { completions: { create } }
  };
}
