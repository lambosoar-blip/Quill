// The editor's text as one plain string, with a way back from string positions to
// places in the page. Used by Find and by the AI proofreader.
const BLOCK = /^(P|DIV|H[1-6]|LI|UL|OL|BLOCKQUOTE|PRE|TABLE|TR|TD|TH|SECTION|ARTICLE|HEADER|FOOTER|FIGURE)$/;

export function textMap(root) {
  const segs = []; // { node, start, len }
  let text = '';
  function visit(el) {
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) {
        segs.push({ node: n, start: text.length, len: n.nodeValue.length });
        text += n.nodeValue;
      } else if (n.nodeType === 1) {
        const tag = n.tagName;
        if (tag === 'BR') { text += '\n'; continue; }
        if (tag === 'IMG') { text += '\uFFFC'; continue; }
        const block = BLOCK.test(tag);
        if (block && text && text[text.length - 1] !== '\n') text += '\n';
        visit(n);
        if (block && text && text[text.length - 1] !== '\n') text += '\n';
      }
    }
  }
  visit(root);
  return { text, segs, root };
}

// string position -> [textNode, offset]
export function locate(map, pos, preferEnd) {
  const segs = map.segs;
  let lo = 0, hi = segs.length - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (segs[mid].start <= pos) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (best < 0) return segs.length ? [segs[0].node, 0] : null;
  let s = segs[best];
  // at the boundary between two text nodes, the start of a range belongs to the next one
  if (!preferEnd && pos === s.start + s.len && best + 1 < segs.length && segs[best + 1].start === pos) s = segs[best + 1];
  if (preferEnd && pos === s.start && best > 0 && segs[best - 1].start + segs[best - 1].len === pos) s = segs[best - 1];
  return [s.node, Math.max(0, Math.min(s.len, pos - s.start))];
}

export function rangeFor(map, start, end) {
  const a = locate(map, start, false);
  const b = locate(map, end, true);
  if (!a || !b) return null;
  const r = document.createRange();
  try { r.setStart(a[0], a[1]); r.setEnd(b[0], b[1]); } catch (e) { return null; }
  return r;
}

// a place in the page -> string position (or -1)
export function positionOf(map, node, offset) {
  if (node.nodeType === 3) {
    for (const s of map.segs) if (s.node === node) return s.start + offset;
    return -1;
  }
  // an element: find the first text node at or after that child
  const r = document.createRange();
  for (const s of map.segs) {
    r.setStart(node, offset);
    r.collapse(true);
    const cmp = r.comparePoint(s.node, 0);
    if (cmp >= 0) return s.start;
  }
  return map.text.length;
}
