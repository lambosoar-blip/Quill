/* Quill's AI second look: a small grammar-correcting model (T5 base, about 250 MB),
   run on the phone's processor in the background. Downloaded once, then offline. */
// The AI library comes from the jsDelivr CDN the first time; Quill's offline helper keeps a copy.
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';

const MODEL = 'Xenova/t5-base-grammar-correction';
env.allowLocalModels = false;
env.useBrowserCache = true;
env.backends.onnx.wasm.numThreads = 1;

let fixer = null;
let loading = null;

function load() {
  if (!loading) {
    const files = {};
    loading = pipeline('text2text-generation', MODEL, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (p) => {
        if (p.status === 'progress' && p.file) {
          files[p.file] = { loaded: p.loaded || 0, total: p.total || 0 };
          let loaded = 0, total = 0;
          for (const f of Object.values(files)) { loaded += f.loaded; total += f.total; }
          postMessage({ type: 'progress', loaded, total });
        }
      }
    }).then((p) => { fixer = p; postMessage({ type: 'ready' }); return p; })
      .catch((e) => { loading = null; postMessage({ type: 'error', message: String(e && e.message || e) }); throw e; });
  }
  return loading;
}

onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'load') { load().catch(() => {}); return; }
  if (m.type === 'fix') {
    try {
      const f = fixer || await load();
      const words = m.text.split(/\s+/).length;
      const out = await f('grammar: ' + m.text, { max_new_tokens: Math.min(256, Math.round(words * 2.2) + 16), num_beams: 1 });
      postMessage({ type: 'result', id: m.id, text: m.text, out: out[0].generated_text });
    } catch (err) {
      postMessage({ type: 'result', id: m.id, text: m.text, out: null });
    }
  }
};
