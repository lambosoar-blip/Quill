// Lets Elena speak through Google's Gemini with the user's own key, instead of a model on the phone.
// It answers in the same shape as WebLLM, so the chat code doesn't care which one is running.

const API = 'https://generativelanguage.googleapis.com/v1beta/';
// Quickest first, each with the least silent thinking it accepts. When one has reached its free limit or is busy,
// the next one answers. 3.8 Flash is the sharpest but often queues for a long time on the free plan, so it comes late.
const MODELS = {
  'gemini-3.5-flash-lite': 'minimal',
  'gemini-3.6-flash': 'minimal',
  'gemini-3.1-flash-lite': 'minimal',
  'gemini-3.8-flash': 'low',
  'gemini-flash-latest': 'low',
  'gemini-2.5-flash-lite': '' // doesn't think unless asked
};
const REST = 10 * 60 * 1000, SHORT_REST = 2 * 60 * 1000;
// How long a model may stay silent before a second one is asked as well.
const PATIENCE = 6000;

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

// Maya also gives files with a message ({ type, data }, in base64) and `most`, the longest answer. Elena gives neither.
function request({ messages, temperature, top_p, tools, more = [], last, most = 3000 }, thinking, model) {
  const contents = [];
  for (const { role, content, files = [] } of messages) {
    if (role === 'system') continue;
    const as = role === 'assistant' ? 'model' : 'user';
    const last = contents.at(-1), seen = files.map(({ type, data }) => ({ inlineData: { mimeType: type, data } }));
    if (last?.role === as) { last.parts[0].text += `\n\n${content}`; last.parts.push(...seen); }
    else if (last || as === 'user') contents.push({ role: as, parts: [{ text: content }, ...seen] });
  }
  return {
    systemInstruction: { parts: [{ text: messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n') }] },
    // A tool call remembers which model made it. When another one goes on, Google asks for this word instead.
    contents: [...contents, ...more.map(turn => ({ ...turn, parts: turn.parts.map(part => part.thoughtSignature && turn.by !== model ? { ...part, thoughtSignature: 'skip_thought_signature_validator' } : part) })).map(({ by, ...turn }) => turn)],
    ...(tools && { tools: [{ functionDeclarations: tools }], ...(last && { toolConfig: { functionCallingConfig: { mode: 'NONE' } } }) }),
    // The limit counts her silent thinking too, so it is well above the length of a reply.
    generationConfig: { temperature, topP: top_p, maxOutputTokens: most, ...(thinking && { thinkingConfig: { thinkingLevel: thinking } }) }
  };
}

// Google sends the reply as lines that start with "data:"; a line can arrive in pieces.
async function* pieces(response, model) {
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
        if (part.functionCall) spoke = true;
        else if (part.thought || !part.text) { if (part.thoughtSignature) yield { part, model }; continue; }
        spoke = true;
        yield { choices: [{ delta: { content: part.functionCall ? '' : part.text } }], part, model };
      }
    }
    if (step.done) break;
  }
  if (!spoke && why) throw new GeminiError('blocked', why);
}

export function createGemini(key) {
  const resting = new Map();
  const rest = (model, time) => resting.set(model, Date.now() + time);

  // Resolves once the model has said its first words.
  async function open(model, options, signal) {
    const path = `models/${model}:streamGenerateContent?alt=sse`;
    let response = await ask(path, key, request(options, MODELS[model], model), signal);
    let why = response.ok ? '' : await reason(response);
    if (response.status === 400 && /thinking/i.test(why)) {
      response = await ask(path, key, request(options, '', model), signal);
      why = response.ok ? '' : await reason(response);
    }
    if (response.ok) {
      const stream = pieces(response, model), first = await stream.next();
      return (async function* () { if (!first.done) { yield first.value; yield* stream; } })();
    }
    const { status } = response, detail = `${status} ${why}`;
    if (badKey(status, why)) throw new GeminiError('key', why);
    if (status === 429 || status === 404) rest(model, REST);
    else if (status >= 500) rest(model, SHORT_REST);
    const error = new GeminiError(status === 429 ? 'limit' : 'other', detail);
    error.next = (status === 429 || status === 404 || status >= 500) && !/location is not supported/i.test(why);
    throw error;
  }

  // With tools (and use, which does what she asks for and gives the result), she goes on until she has said something.
  async function* talk(options) {
    const more = [];
    for (let round = 0; ; round++) {
      const parts = [], last = round >= 4;
      let by = '';
      for await (const piece of await answer({ ...options, more, last })) {
        by = piece.model; parts.push(piece.part);
        if (piece.choices?.[0].delta.content) yield piece;
      }
      const calls = parts.filter(part => part.functionCall).map(part => part.functionCall);
      if (!calls.length || last) return;
      const results = [];
      for (const call of calls) results.push({ functionResponse: { ...(call.id && { id: call.id }), name: call.name, response: { result: await options.use(call.name, call.args || {}) } } });
      more.push({ role: 'model', parts, by }, { role: 'user', parts: results });
    }
  }
  const create = async options => options.tools ? talk(options) : answer(options);

  function answer(options) {
    const all = Object.keys(MODELS), ready = all.filter(model => (resting.get(model) || 0) < Date.now());
    const queue = ready.length ? ready : all;
    const asked = new Map();
    let timer, helped = false, over = false, limited = false;
    return new Promise((resolve, reject) => {
      const finish = (settle, value) => {
        over = true;
        clearTimeout(timer);
        for (const other of asked.values()) other.abort();
        settle(value);
      };
      const launch = () => {
        const model = queue.shift(), control = new AbortController();
        asked.set(model, control);
        clearTimeout(timer);
        // One helper at most, so a slow moment can't eat the free allowance. None (alone) while a picture is on its way: it would go twice.
        if (!helped && queue.length && !options.alone) timer = setTimeout(() => { helped = true; launch(); }, PATIENCE);
        open(model, options, options.stop && AbortSignal.any ? AbortSignal.any([control.signal, options.stop]) : control.signal).then(stream => {
          if (over) return;
          asked.delete(model);
          for (const slow of asked.keys()) rest(slow, REST);
          finish(resolve, stream);
        }, error => {
          if (over) return;
          asked.delete(model);
          limited ||= error.kind === 'limit';
          if (error.next && queue.length) launch();
          else if (asked.size && (error.next || error.kind === 'offline')) return;
          else finish(reject, error.next && limited ? new GeminiError('limit', error.message) : error);
        });
      };
      launch();
    });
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
