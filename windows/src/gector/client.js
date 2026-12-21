// The page's side of the GECToR proofreader: starts the worker and asks it to check sentences.
export class GectorClient {
  constructor(urls, wasmBase) {
    this.urls = urls;
    this.wasmBase = wasmBase;
    this.worker = null;
    this.seq = 0;
    this.waiting = new Map();
    this.ready = null;
  }
  call(msg) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage(Object.assign({ id }, msg));
    });
  }
  start() {
    if (!this.ready) {
      this.worker = new Worker('gector-worker.js', { type: 'module' });
      this.worker.onmessage = (e) => {
        const w = this.waiting.get(e.data.id);
        if (!w) return;
        this.waiting.delete(e.data.id);
        if (e.data.ok) w.resolve(e.data); else w.reject(new Error(e.data.error));
      };
      this.worker.onerror = (e) => { for (const w of this.waiting.values()) w.reject(new Error(e.message || 'proofreader stopped')); this.waiting.clear(); this.ready = null; };
      this.ready = this.call({ type: 'init', urls: this.urls, wasmBase: this.wasmBase }).catch((err) => { this.ready = null; throw err; });
    }
    return this.ready;
  }
  async check(sentences) {
    await this.start();
    const r = await this.call({ type: 'check', sentences });
    return r.result;
  }
}
