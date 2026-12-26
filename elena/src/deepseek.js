// Lets Elena speak through DeepSeek's free models at OpenRouter, with the user's own key.
// It answers in the same shape as WebLLM, so the chat code doesn't care which one is running.

const API = 'https://openrouter.ai/api/v1/';
// Newest first. Only names that end in ":free" are ever asked, so a reply can never cost anything.
const KNOWN = ['deepseek/deepseek-v4.1-flash-1214:free', 'deepseek/deepseek-v4-flash-0731:free', 'deepseek/deepseek-v4-flash:free'];
const isFree = id => /^deepseek\/[\w.-]+:free$/.test(id);
// How long to wait for her first words before giving up on a busy model.
const PATIENCE = 60000;

export class DeepSeekError extends Error {
  // kind: key, limit, busy, consent, gone, offline, blocked or other
  constructor(kind, detail = '') { super(`DeepSeek ${kind}${detail ? `: ${detail}` : ''}`); this.name = 'DeepSeekError'; this.kind = kind; }
}

function kindOf(code, message = '') {
  if (/data policy|privacy/i.test(message)) return 'consent';
  if (code === 401) return 'key';
  if (code === 402 || (code === 403 && /limit/i.test(message)) || (code === 429 && /per.?day|daily/i.test(message))) return 'limit';
  if (code === 403) return /moderat|flagged|guardrail/i.test(message) ? 'blocked' : 'key';
  if (code === 404 || (code === 400 && /valid model|no endpoints/i.test(message))) return 'gone';
  if (code === 408 || code === 429 || code >= 500) return 'busy';
  return 'other';
}
const problem = (error, status) => {
  const message = String(error?.message || '');
  const code = Number(error?.code) || status;
  return new DeepSeekError(kindOf(code, message), `${code} ${message}`.trim());
};

async function ask(path, key, body, signal) {
  let response;
  try {
    // The key travels in a header, never in the address.
    response = await fetch(API + path, {
      method: body ? 'POST' : 'GET', signal, referrerPolicy: 'no-referrer',
      headers: { ...(key && { Authorization: `Bearer ${key}` }), ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) })
    });
  } catch (error) { throw new DeepSeekError(signal?.aborted ? 'busy' : 'offline', error?.message); }
  if (response.ok) return response;
  let error;
  try { ({ error } = await response.json()); } catch {}
  throw problem(error, response.status);
}

// The reply comes as lines that start with "data:"; a line can arrive in pieces. Lines that start with ":" only say "still here".
async function* pieces(response, signal) {
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let rest = '', spoke = false, why = '';
  for (;;) {
    let step;
    try { step = await reader.read(); } catch (error) { throw new DeepSeekError(signal.aborted ? 'busy' : 'offline', error?.message); }
    rest += step.done ? `${decoder.decode()}\n` : decoder.decode(step.value, { stream: true });
    const lines = rest.split(/\r?\n/);
    rest = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      let data;
      try { data = JSON.parse(line.slice(5)); } catch { continue; }
      if (data.error) throw problem(data.error, 502);
      const choice = data.choices?.[0];
      why = choice?.finish_reason || why;
      const content = choice?.delta?.content; // her silent thinking, if any, comes under another name
      if (!content) continue;
      spoke = true;
      yield { choices: [{ delta: { content } }] };
    }
    if (step.done) break;
  }
  if (!spoke && why === 'content_filter') throw new DeepSeekError('blocked', why);
}

export function createDeepSeek(key) {
  let models = KNOWN, looked = false, quiet = true;

  // Free models come and go. The list needs no key.
  async function lookAgain() {
    looked = true;
    const { data = [] } = await (await ask('models')).json();
    const free = data.filter(({ id }) => isFree(id)).sort((a, b) => (b.created || 0) - (a.created || 0)).map(({ id }) => id);
    if (!free.length) throw new DeepSeekError('gone', 'no free DeepSeek model is listed');
    models = free;
  }

  async function open(options) {
    const control = new AbortController();
    const timer = setTimeout(() => control.abort(), PATIENCE);
    try {
      const { messages, temperature, top_p } = options;
      const response = await ask('chat/completions', key, {
        // The service tries the next name by itself when one is busy or gone.
        model: models[0], models: models.slice(0, 3), messages, temperature, top_p, stream: true,
        max_tokens: 3000, ...(quiet && { reasoning: { enabled: false } })
      }, control.signal);
      const stream = pieces(response, control.signal), first = await stream.next();
      return (async function* () { if (!first.done) { yield first.value; yield* stream; } })();
    } finally { clearTimeout(timer); }
  }

  async function create(options) {
    try { return await open(options); }
    catch (error) {
      // Some models can't be told to skip their silent thinking.
      if (quiet && error.kind === 'other' && /reasoning|thinking/i.test(error.message)) { quiet = false; return create(options); }
      if (error.kind === 'gone' && !looked) { await lookAgain(); return create(options); }
      throw error;
    }
  }

  return {
    // Asks only about the key, so checking it uses up no replies.
    async check() { await ask('key', key); },
    async resetChat() {},
    async unload() {},
    chat: { completions: { create } }
  };
}
