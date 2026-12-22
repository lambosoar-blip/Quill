// The GECToR proofreader, running away from the page so typing never waits for it.
import * as ort from 'onnxruntime-web/wasm';
import { Bpe } from './bpe.js';
import { GectorEngine } from './engine.js';
import { splitWords, fixesFrom } from './words.js';

let engine = null;
const MAX_WORDS = 70; // GECToR reads at most 80 word pieces

async function init(urls, wasmBase) {
  ort.env.wasm.wasmPaths = wasmBase;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  ort.env.wasm.proxy = false;
  const get = async (name, type) => {
    const r = await fetch(urls[name]);
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return type === 'json' ? r.json() : type === 'text' ? r.text() : new Uint8Array(await r.arrayBuffer());
  };
  const [meta, labels, verbs, vocab, merges, model] = await Promise.all([
    get('meta', 'json'), get('labels', 'json'), get('verbs', 'json'),
    get('vocab', 'json'), get('merges', 'text'), get('model', 'bin'),
  ]);
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  const run = async (ids, mask, B, T) => {
    const out = await session.run({ input_ids: new ort.Tensor('int64', ids, [B, T]), attention_mask: new ort.Tensor('int64', mask, [B, T]) });
    return { labels: out.logits_labels.data, d: out.logits_d.data };
  };
  engine = new GectorEngine({ run, bpe: new Bpe(vocab, merges, { $START: meta.startId }), labels, verbs, meta });
}

async function check(sentences) {
  const prepared = sentences.map((s) => {
    const words = splitWords(s);
    return { s, words, ok: words.length > 0 && words.length <= MAX_WORDS };
  });
  const todo = prepared.filter((p) => p.ok);
  const fixed = todo.length ? await engine.correct(todo.map((p) => p.words.map((w) => w.norm))) : [];
  const out = {};
  for (const p of prepared) out[p.s] = [];
  todo.forEach((p, i) => { out[p.s] = fixesFrom(p.s, p.words, fixed[i]); });
  return out;
}

self.onmessage = async (e) => {
  const { id, type } = e.data;
  try {
    if (type === 'init') { const t0 = performance.now(); await init(e.data.urls, e.data.wasmBase); self.postMessage({ id, ok: true, ms: performance.now() - t0 }); }
    else if (type === 'check') self.postMessage({ id, ok: true, result: await check(e.data.sentences) });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
};
