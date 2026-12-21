// Between a sentence as written and GECToR's words: splitting it the way GECToR's
// training text was split ("did n't", "it 's", commas on their own), and turning
// GECToR's corrected words back into small fixes on the original text.

const CLITIC = /^(.+?)(n['\u2019]t|['\u2019](?:s|re|ve|ll|d|m|S|RE|VE|LL|D|M))$/;
const PUNCT = /^[.,!?;:\u2026"\u201c\u201d\u2018\u2019'()[\]{}\u2014\u2013\u00ab\u00bb*/\\]$/;

// [{ text, norm, start, end }]
export function splitWords(sentence) {
  const out = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(sentence))) {
    let chunk = m[0];
    let base = m.index;
    const lead = [], trail = [];
    // opening punctuation
    for (;;) {
      const c = chunk[0];
      if (chunk.length > 1 && /["\u201c\u2018'(\[{\u00ab]/.test(c)) { lead.push({ text: c, start: base, end: base + 1 }); chunk = chunk.slice(1); base += 1; continue; }
      break;
    }
    // closing punctuation (keep "..." together, and dots of abbreviations like "U.S.")
    let end = base + chunk.length;
    for (;;) {
      if (chunk.length > 1 && /(\.\.\.|\u2026)$/.test(chunk)) {
        const n = chunk.endsWith('\u2026') ? 1 : 3;
        trail.unshift({ text: chunk.slice(-n), start: end - n, end });
        chunk = chunk.slice(0, -n); end -= n; continue;
      }
      const c = chunk[chunk.length - 1];
      if (chunk.length > 1 && /[.,!?;:"\u201d\u2019')\]}\u00bb]/.test(c)) {
        if (c === '.' && /^(?:[A-Za-z]\.)+[A-Za-z]?\.?$/.test(chunk) && chunk.length > 2) break; // U.S.
        if ((c === '\u2019' || c === "'") && /[sS]['\u2019]$/.test(chunk) && !/^['\u2018]/.test(m[0])) {
          // plural possessive (the dogs'): keep with the word unless it closes a quote
        }
        trail.unshift({ text: c, start: end - 1, end });
        chunk = chunk.slice(0, -1); end -= 1; continue;
      }
      break;
    }
    const mid = [];
    if (chunk) {
      // inner punctuation that stands alone: "word,word" or em dashes between words
      const parts = chunk.split(/([\u2014\u2013]|--)/).filter((p) => p !== '');
      let pos = base;
      for (const p of parts) {
        const cl = CLITIC.exec(p);
        if (cl && /\p{L}/u.test(cl[1])) {
          let stem = cl[1], tail = cl[2];
          // can't -> ca n't, won't -> wo n't (as the training text was split)
          mid.push({ text: stem, start: pos, end: pos + stem.length });
          mid.push({ text: tail, start: pos + stem.length, end: pos + p.length });
        } else mid.push({ text: p, start: pos, end: pos + p.length });
        pos += p.length;
      }
    }
    for (const t of [...lead, ...mid, ...trail]) out.push(t);
  }
  for (const t of out) t.norm = normalize(t.text);
  return out;
}

export function normalize(t) {
  return t.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d\u00ab\u00bb]/g, '"').replace(/\u2026/g, '...')
    .replace(/[\u2014]/g, '--').replace(/\u2013/g, '-');
}

const NO_SPACE_BEFORE = /^([.,!?;:)\]}\u2026"\u201d\u2019]|\.\.\.|n['\u2019]t|['\u2019](s|re|ve|ll|d|m)|%)$/i;
const NO_SPACE_AFTER = /^([(\[{\u201c\u2018$#])$/;

function joinWords(words) {
  let s = '';
  words.forEach((w, i) => {
    if (i > 0 && !NO_SPACE_BEFORE.test(w) && !NO_SPACE_AFTER.test(words[i - 1])) s += ' ';
    s += w;
  });
  return s;
}

// back to the writer's own style of apostrophes when the sentence uses curly ones
function restyle(word, curly) {
  return curly ? word.replace(/'/g, '\u2019') : word;
}

// longest common subsequence between two word lists -> list of [i0, i1, j0, j1] changes
function diff(a, b) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const hunks = [];
  let i = 0, j = 0, hi = -1, hj = -1;
  const flush = () => { if (hi >= 0) { hunks.push([hi, i, hj, j]); hi = -1; } };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { flush(); i++; j++; continue; }
    if (hi < 0) { hi = i; hj = j; }
    if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) j++;
    else i++;
  }
  flush();
  return hunks;
}

function isPunct(w) { return PUNCT.test(w) || w === '...'; }
const q = (s) => `\u201c${s}\u201d`;

function explain(src, dst, before, after) {
  const s = joinWords(src), d = joinWords(dst);
  if (!dst.length) {
    if (src.length === 1 && (src[0].toLowerCase() === (before || '').toLowerCase() || src[0].toLowerCase() === (after || '').toLowerCase())) return 'This word is doubled.';
    if (src.every(isPunct)) return `This ${src.length === 1 && src[0] === ',' ? 'comma' : 'punctuation'} isn\u2019t needed.`;
    return src.length === 1 ? `${q(s)} isn\u2019t needed here.` : 'These words aren\u2019t needed here.';
  }
  if (!src.length) {
    if (dst.length === 1 && dst[0] === ',') return 'A comma belongs here.';
    if (dst.every(isPunct)) return 'Punctuation is missing here.';
    return `A word seems to be missing: ${q(d)}.`;
  }
  if (s.toLowerCase() === d.toLowerCase()) return /^[A-Z]/.test(d) ? 'This needs a capital letter.' : 'This doesn\u2019t need a capital letter.';
  if (src.length === 1 && dst.length === 1) {
    const a = src[0].toLowerCase(), b = dst[0].toLowerCase();
    if (a + 's' === b || a === b + 's' || a + 'es' === b || a === b + 'es') return 'Check singular and plural here.';
    if (isPunct(a) && isPunct(b)) return `Use ${q(dst[0])} here.`;
  }
  return `Try ${q(d)} instead of ${q(s)}.`;
}

// original sentence + its words + GECToR's corrected words -> [{ problem, fix, why, at }]
export function fixesFrom(sentence, words, corrected) {
  const curly = /\u2019/.test(sentence);
  const a = words.map((w) => w.norm);
  const b = corrected.filter((w) => w !== '');
  const issues = [];
  for (const [i0, i1, j0, j1] of diff(a, b)) {
    const dst = b.slice(j0, j1).map((w) => restyle(w, curly));
    const src = words.slice(i0, i1);
    let start, end, fixWords;
    if (src.length) {
      start = src[0].start; end = src[src.length - 1].end;
      fixWords = dst;
    } else if (i0 > 0) {
      const prev = words[i0 - 1];
      start = prev.start; end = prev.end;
      fixWords = [prev.text].concat(dst);
    } else if (words.length) {
      const next = words[0];
      start = next.start; end = next.end;
      fixWords = dst.concat([next.text]);
    } else continue;
    const problem = sentence.slice(start, end);
    let fix = joinWords(fixWords);
    // a deleted word at the start of a span: keep the spacing tidy
    if (!fixWords.length) fix = '';
    if (problem === fix) continue;
    issues.push({ problem, fix, at: start, why: explain(src.map((w) => w.text), dst, (words[i0 - 1] || {}).text, (words[i1] || {}).text), source: 'gector' });
  }
  return issues;
}
