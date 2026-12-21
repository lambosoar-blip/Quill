// GECToR in JavaScript: the same steps as gotutiyan's Python predict(), run on the
// ONNX model. `run(inputIds, mask, batch, seq)` is given by the caller (onnxruntime-web
// in Quill, onnxruntime-node in the checks) and returns { labels, d } logits.

export function pyCapitalize(s) {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

export function gTransform(token, label, verbs) {
  switch (label) {
    case '$TRANSFORM_CASE_LOWER': return token.toLowerCase();
    case '$TRANSFORM_CASE_UPPER': return token.toUpperCase();
    case '$TRANSFORM_CASE_CAPITAL': return pyCapitalize(token);
    case '$TRANSFORM_CASE_CAPITAL_1': return token.length <= 1 ? token : token[0] + pyCapitalize(token.slice(1));
    case '$TRANSFORM_AGREEMENT_PLURAL': return token + 's';
    case '$TRANSFORM_AGREEMENT_SINGULAR': return token.slice(0, -1);
    case '$TRANSFORM_SPLIT_HYPHEN': return token.split('-').join(' ');
    default: {
      const key = `${token}_${label.slice('$TRANSFORM_VERB_'.length)}`;
      const v = verbs[key];
      return v === undefined ? null : v;
    }
  }
}

export function processToken(token, label, verbs) {
  if (label.includes('$APPEND_')) return token + ' ' + label.replace('$APPEND_', '');
  if (token === '$START') return token;
  if (label === '<PAD>' || label === '<OOV>' || label === '$KEEP') return token;
  if (label.includes('$TRANSFORM_')) return gTransform(token, label, verbs);
  if (label.includes('$REPLACE_')) return label.replace('$REPLACE_', '');
  if (label === '$DELETE') return label;
  if (label.includes('$MERGE_')) return token + ' ' + label;
  return token;
}

export function editByTags(tokens, labels, verbs) {
  let edited = [];
  const n = Math.min(tokens.length, labels.length);
  for (let i = 0; i < n; i++) {
    let t = processToken(tokens[i], labels[i], verbs);
    if (t === null || t === undefined) t = tokens[i];
    edited = edited.concat(t.split(' '));
  }
  if (tokens.length > labels.length) edited = edited.concat(tokens.slice(labels.length));
  const s = edited.join(' ')
    .split(' $MERGE_HYPHEN ').join('-')
    .split(' $MERGE_SPACE ').join('')
    .split(' $DELETE').join('')
    .split('$DELETE ').join('');
  return s.split(' ');
}

export class GectorEngine {
  constructor({ run, bpe, labels, verbs, meta }) {
    this.run = run;
    this.bpe = bpe;
    this.labels = labels;
    this.verbs = verbs;
    this.meta = meta;
    this.L = labels.length;
    this.noCorrection = new Set(meta.noCorrection);
  }

  // one pass over a batch of word lists: [{ labels, noCorrection }]
  async tag(batch) {
    const { maxLength, padId, keepIndex, incorrectIndex, keepConfidence, minErrorProb } = this.meta;
    const enc = batch.map((words) => this.bpe.encodeWords(words, maxLength));
    const B = batch.length;
    const T = Math.max(1, ...enc.map((e) => e.ids.length));
    const ids = new BigInt64Array(B * T).fill(BigInt(padId));
    const mask = new BigInt64Array(B * T);
    enc.forEach((e, b) => e.ids.forEach((id, t) => { ids[b * T + t] = BigInt(id); mask[b * T + t] = 1n; }));
    const out = await this.run(ids, mask, B, T);
    const L = this.L;
    const D = out.d.length / (B * T);
    const results = [];
    for (let b = 0; b < B; b++) {
      const e = enc[b];
      const n = e.ids.length;
      const pred = new Int32Array(n);
      const maxProb = new Float64Array(n);
      let maxErr = 0;
      let prevWord = 0; // gector's word mask starts with previous id 0, so the first word never counts
      for (let t = 0; t < n; t++) {
        const off = (b * T + t) * L;
        let m = -Infinity;
        for (let k = 0; k < L; k++) if (out.labels[off + k] > m) m = out.labels[off + k];
        let z = 0;
        for (let k = 0; k < L; k++) z += Math.exp(out.labels[off + k] - m);
        let best = -1, bestP = -Infinity;
        for (let k = 0; k < L; k++) {
          let p = Math.exp(out.labels[off + k] - m) / z;
          if (k === keepIndex) p += keepConfidence;
          if (p > bestP) { bestP = p; best = k; }
        }
        pred[t] = best;
        maxProb[t] = bestP;
        const doff = (b * T + t) * D;
        let dm = -Infinity;
        for (let k = 0; k < D; k++) if (out.d[doff + k] > dm) dm = out.d[doff + k];
        let dz = 0;
        for (let k = 0; k < D; k++) dz += Math.exp(out.d[doff + k] - dm);
        const pInc = Math.exp(out.d[doff + incorrectIndex] - dm) / dz;
        const w = e.wordIds[t];
        const masked = w !== prevWord ? 1 : 0;
        prevWord = w;
        if (masked && pInc > maxErr) maxErr = pInc;
      }
      if (maxErr < minErrorProb) pred.fill(keepIndex);
      for (let t = 0; t < n; t++) if (maxProb[t] < minErrorProb) pred[t] = keepIndex;
      const labels = [];
      let noCorr = true;
      let prevW = null;
      for (let t = 0; t < n; t++) {
        const w = e.wordIds[t];
        if (w !== prevW) {
          labels.push(this.labels[pred[t]]);
          if (!this.noCorrection.has(pred[t])) noCorr = false;
        }
        prevW = w;
      }
      results.push({ labels, noCorrection: noCorr });
    }
    return results;
  }

  // GECToR's iterative correction. sentences: arrays of words. Returns arrays of words.
  // One sentence per run by default: the 8-bit model scales its numbers over the whole
  // batch, so checking sentences together would let one sentence change another's answer.
  async correct(sentences, batchSize = 1) {
    const iterations = this.meta.iterations || 5;
    const final = new Array(sentences.length).fill(null);
    let todo = sentences.map((w) => ['$START'].concat(w));
    let idx = sentences.map((_, i) => i);
    for (let it = 0; it < iterations && todo.length; it++) {
      const tagged = [];
      for (let i = 0; i < todo.length; i += batchSize) tagged.push(...(await this.tag(todo.slice(i, i + batchSize))));
      const nt = [], ni = [];
      tagged.forEach((r, i) => {
        if (r.noCorrection) final[idx[i]] = todo[i];
        else { nt.push(editByTags(todo[i], r.labels, this.verbs)); ni.push(idx[i]); }
      });
      todo = nt;
      idx = ni;
    }
    todo.forEach((t, i) => { final[idx[i]] = t; });
    return final.map((t) => t.join(' ').split('$START ').join('').split(' '));
  }
}
