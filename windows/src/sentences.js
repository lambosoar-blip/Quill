// Splitting text into sentences for the AI proofreader (same rules as the Mac version).
const ABBREV = new Set('mr mrs ms dr st jr sr prof mt vs etc e.g i.e no fig ch vol'.split(' '));
const END = /[.!?\u2026]+["'\u201d\u2019)\]]*(?=\s|$)/g;
const PARA = /[^\n\r\u2028\u2029]+/g;

let lastText = null;
let lastResult = null;

// [{ start, end, s, finished }] for every sentence in text. Reuses the last answer
// when the text hasn't changed, so repeated calls cost nothing.
export function sentences(text) {
  if (text === lastText) return lastResult;
  const out = [];
  PARA.lastIndex = 0;
  let p;
  while ((p = PARA.exec(text))) {
    const para = p[0], base = p.index;
    let start = para.length - para.trimStart().length;
    END.lastIndex = 0;
    let m;
    while ((m = END.exec(para))) {
      const mEnd = m.index + m[0].length;
      if (mEnd <= start) continue;
      const words = para.slice(start, m.index).split(/\s+/).filter(Boolean);
      const last = words.length ? words[words.length - 1].toLowerCase().replace(/\.+$/, '') : '';
      const nxt = para.slice(mEnd).trimStart().slice(0, 1);
      if (m[0] === '.' && (ABBREV.has(last) || (last.length === 1 && /\p{L}/u.test(last)))) continue; // Mr. Smith, J. R. Tolkien
      if (nxt && nxt !== nxt.toUpperCase() && nxt === nxt.toLowerCase()) continue; // "Wait... no": not the end yet
      out.push({ start: base + start, end: base + mEnd, s: para.slice(start, mEnd), finished: true });
      const rest = para.slice(mEnd);
      start = mEnd + rest.length - rest.trimStart().length;
    }
    const tail = para.slice(start).trimEnd();
    if (tail) out.push({ start: base + start, end: base + start + tail.length, s: tail, finished: false });
  }
  lastText = text;
  lastResult = out;
  return out;
}

export function worthChecking(s) {
  const words = s.split(/\s+/).filter(Boolean).length;
  return words >= 2 && s.length <= 800;
}
