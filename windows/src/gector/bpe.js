// RoBERTa's byte-level BPE tokenizer, enough of it for GECToR: words already split,
// a space put before each word, and the extra $START token.
const PAT = /'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+/gu;

function bytesToUnicode() {
  const bs = [];
  for (let b = 33; b <= 126; b++) bs.push(b);
  for (let b = 161; b <= 172; b++) bs.push(b);
  for (let b = 174; b <= 255; b++) bs.push(b);
  const cs = bs.slice();
  let n = 0;
  for (let b = 0; b < 256; b++) if (!bs.includes(b)) { bs.push(b); cs.push(256 + n); n++; }
  const map = new Array(256);
  bs.forEach((b, i) => { map[b] = String.fromCharCode(cs[i]); });
  return map;
}

export class Bpe {
  constructor(vocab, merges, specials) {
    this.vocab = vocab; // token -> id
    this.ranks = new Map();
    const lines = merges.split('\n');
    let r = 0;
    for (const line of lines) {
      if (!line || line.startsWith('#version')) continue;
      this.ranks.set(line, r++);
    }
    this.byteMap = bytesToUnicode();
    this.encoder = new TextEncoder();
    this.cache = new Map();
    this.specials = specials || {}; // e.g. { $START: 50265 }
  }

  bpe(token) {
    const hit = this.cache.get(token);
    if (hit) return hit;
    let word = Array.from(token);
    if (word.length > 1) {
      for (;;) {
        let best = null, bestRank = Infinity;
        for (let i = 0; i < word.length - 1; i++) {
          const r = this.ranks.get(word[i] + ' ' + word[i + 1]);
          if (r !== undefined && r < bestRank) { bestRank = r; best = i; }
        }
        if (best === null) break;
        const a = word[best], b = word[best + 1];
        const merged = [];
        for (let i = 0; i < word.length;) {
          if (i < word.length - 1 && word[i] === a && word[i + 1] === b) { merged.push(a + b); i += 2; } else { merged.push(word[i]); i++; }
        }
        word = merged;
        if (word.length === 1) break;
      }
    }
    if (this.cache.size > 50000) this.cache.clear();
    this.cache.set(token, word);
    return word;
  }

  // ids for one word, as the fast tokenizer does with add_prefix_space and is_split_into_words
  wordIds(word) {
    if (this.specials[word] !== undefined) return [this.specials[word]];
    const out = [];
    const text = ' ' + word;
    PAT.lastIndex = 0;
    let m;
    while ((m = PAT.exec(text))) {
      const bytes = this.encoder.encode(m[0]);
      let s = '';
      for (const b of bytes) s += this.byteMap[b];
      for (const piece of this.bpe(s)) {
        const id = this.vocab[piece];
        if (id !== undefined) out.push(id);
      }
    }
    return out;
  }

  // words -> { ids, wordIds } cut at maxLength, like truncation=True
  encodeWords(words, maxLength) {
    const ids = [], wordIds = [];
    for (let w = 0; w < words.length; w++) {
      for (const id of this.wordIds(words[w])) {
        if (ids.length >= maxLength) return { ids, wordIds };
        ids.push(id);
        wordIds.push(w);
      }
    }
    return { ids, wordIds };
  }
}
