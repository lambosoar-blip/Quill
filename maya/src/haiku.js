// Lets Maya speak through Anthropic's Claude Haiku with the user's own key. It answers in the same shape as
// ../../elena/src/gemini.js, so the chat code doesn't care which one is running. Nothing here ever asks Google instead.
const API = 'https://api.anthropic.com/v1/messages', MODEL = 'claude-haiku-5-5';
// Dollars for a million tokens. A prompt over 100,000 tokens costs five times as much.
const PRICE = { read: 0.10, keep: 0.125, kept: 0.01, write: 0.50 }, LONG = 100000;
const SILENCE = 60000; // how long the connection may say nothing at all

export class HaikuError extends Error {
  // kind: key, credit, limit, place, busy, slow, offline, blocked or other
  constructor(kind, detail = '') { super(`Haiku ${kind}${detail ? `: ${detail}` : ''}`); this.name = 'HaikuError'; this.kind = kind; }
}

function kindOf(status, error = {}) {
  const { type = '', message = '', details } = error;
  if (status === 401 || type === 'authentication_error') return 'key';
  if (status === 402 || type === 'billing_error' || /credit balance/i.test(message)) return 'credit';
  if (details?.error_code === 'enforced_spend_limit_reached' || /spend|usage limit/i.test(message)) return 'limit';
  if (status === 403) return 'place';
  return status === 429 || status >= 500 || /overloaded|rate_limit|api_error|timeout/.test(type) ? 'busy' : 'other';
}
export function dollars(usage) {
  const read = usage.input_tokens || 0, keep = usage.cache_creation_input_tokens || 0, kept = usage.cache_read_input_tokens || 0;
  return (read * PRICE.read + keep * PRICE.keep + kept * PRICE.kept + (usage.output_tokens || 0) * PRICE.write) / 1e6 * (read + keep + kept > LONG ? 5 : 1);
}

// The tools are written for Gemini, which has its types in capitals.
function schema(s) {
  if (Array.isArray(s)) return s.map(schema);
  if (!s || typeof s !== 'object') return s;
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === 'type' && typeof v === 'string' ? v.toLowerCase() : schema(v)]));
}
function turns(messages) {
  const out = [];
  for (const { role, content } of messages) {
    if (role === 'system' || !content?.trim()) continue;
    const last = out.at(-1);
    if (last?.role === role) last.content += `\n\n${content}`;
    else if (last || role === 'user') out.push({ role, content });
  }
  // It only accepts a conversation that ends with the user.
  while (out.at(-1)?.role === 'assistant') out.pop();
  return out;
}

export function createHaiku(key, paid = () => {}) {
  // One question. Yields the words as they come, and returns everything it said and why it stopped.
  async function* once(body) {
    const control = new AbortController();
    let timer, silent = false;
    const listen = () => { clearTimeout(timer); timer = setTimeout(() => { silent = true; control.abort(); }, SILENCE); };
    const broken = error => new HaikuError(silent ? 'slow' : 'offline', error?.message);
    const usage = {}, blocks = [];
    let stop = '';
    listen();
    try {
      let response;
      try {
        // The key travels in a header, never in the address. The long header is how Anthropic lets a web page ask directly.
        response = await fetch(API, {
          method: 'POST', signal: control.signal, referrerPolicy: 'no-referrer', body: JSON.stringify({ model: MODEL, stream: true, ...body }),
          headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' }
        });
      } catch (error) { throw broken(error); }
      if (!response.ok) {
        const { error } = await response.json().catch(() => ({}));
        throw new HaikuError(kindOf(response.status, error), `${response.status} ${error?.message || ''}`);
      }
      const reader = response.body.getReader(), decoder = new TextDecoder();
      for (let rest = ''; ;) {
        let step;
        try { step = await reader.read(); } catch (error) { throw broken(error); }
        listen();
        rest += step.done ? `${decoder.decode()}\n` : decoder.decode(step.value, { stream: true });
        const lines = rest.split(/\r?\n/);
        rest = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          let data;
          try { data = JSON.parse(line.slice(5)); } catch { continue; }
          const { type, index, delta } = data;
          if (type === 'error') throw new HaikuError(kindOf(0, data.error), data.error?.message);
          if (type === 'message_start') Object.assign(usage, data.message.usage);
          else if (type === 'content_block_start') {
            blocks[index] = { ...data.content_block, ...(data.content_block.type === 'tool_use' && { input: '' }) };
            if (blocks[index].text) yield blocks[index].text;
          } else if (type === 'content_block_delta') {
            const block = blocks[index];
            if (delta.type === 'text_delta') { block.text += delta.text; yield delta.text; }
            else if (delta.type === 'input_json_delta') block.input += delta.partial_json;
            else if (delta.type === 'thinking_delta') block.thinking += delta.thinking;
            else if (delta.type === 'signature_delta') block.signature = delta.signature;
          } else if (type === 'message_delta') { stop = delta.stop_reason || stop; Object.assign(usage, data.usage); }
        }
        if (step.done) break;
      }
      if (!stop) throw new HaikuError('offline', 'the answer broke off');
    } finally {
      clearTimeout(timer);
      control.abort();
      if (usage.input_tokens !== undefined) paid(dollars(usage));
    }
    if (stop === 'refusal') throw new HaikuError('blocked');
    return { stop, blocks };
  }
  // A busy moment is waited out, but only while nothing has been said yet.
  async function* patient(body) {
    for (let tries = 0; ; tries++) {
      let spoke = false;
      try {
        const stream = once(body);
        for (;;) { const step = await stream.next(); if (step.done) return step.value; spoke = true; yield step.value; }
      } catch (error) {
        if (error.kind !== 'busy' || spoke || tries >= 2) throw error;
        await new Promise(done => setTimeout(done, tries ? 6000 : 2000));
      }
    }
  }

  // With tools (and use, which does what she asks for and gives the result), she goes on until she has said something.
  async function* talk({ messages, tools, use }) {
    const body = {
      max_tokens: 16000, output_config: { effort: 'medium' }, // the limit counts her silent thinking too
      system: messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n'),
      ...(tools && { tools: tools.map(({ name, description, parameters }) => ({ name, description, input_schema: schema(parameters) })) })
    };
    let said = turns(messages), spoke = false;
    for (let round = 0; ; round++) {
      const last = round >= 4, stream = patient({ ...body, messages: said, ...(tools && last && { tool_choice: { type: 'none' } }) });
      let fresh = true, step;
      while (!(step = await stream.next()).done) {
        yield { choices: [{ delta: { content: fresh && spoke ? `\n\n${step.value}` : step.value } }] };
        fresh = false; spoke = true;
      }
      // Anything but tool_use means that a tool call may have been cut off, and then it must not run.
      if (step.value.stop !== 'tool_use' || last) return;
      const content = step.value.blocks.filter(b => b && (b.type !== 'text' || b.text)).map(b => b.type === 'tool_use' ? { ...b, input: JSON.parse(b.input || '{}') } : b), results = [];
      for (const call of content.filter(b => b.type === 'tool_use')) results.push({ type: 'tool_result', tool_use_id: call.id, content: String(await use(call.name, call.input)) });
      said = [...said, { role: 'assistant', content }, { role: 'user', content: results }];
    }
  }
  return {
    // One small question, because only that shows whether there is credit. It costs next to nothing.
    async check() {
      if (!/^sk-ant-[\w-]+$/.test(key)) throw new HaikuError('key', 'not a key from Anthropic');
      for await (const _ of patient({ max_tokens: 1000, output_config: { effort: 'low' }, messages: [{ role: 'user', content: 'Say hello.' }] }));
    },
    chat: { completions: { create: async options => talk(options) } }
  };
}
