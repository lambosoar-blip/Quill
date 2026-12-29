// A little Markdown, built as real elements, so nothing in a text can become part of the page.
import { isWeb } from './words.js';

const el = (tag, text, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const link = (url, words) => { const a = el('a', words); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };
const INLINE = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])|\s?\[(\d+)\]|\*\*([^*\n]+)\*\*|(?<![\w*])[*_]([^*_\n]+)[*_](?!\w)|`([^`\n]+)`/g;

function inline(into, text, sources) {
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    into.append(text.slice(at, m.index)); at = m.index + m[0].length;
    if (m[2]) into.append(link(m[2], m[1]));
    else if (m[3]) into.append(link(m[3], m[3].replace(/^https?:\/\/(www\.)?/, '').slice(0, 50)));
    else if (m[4]) { const s = sources?.[m[4] - 1]; if (s && isWeb(s.url)) { const sup = el('sup'), a = link(s.url, m[4]); a.title = s.title; a.setAttribute('aria-label', `Source ${m[4]}: ${s.title}`); sup.append(a); into.append(sup); } }
    else if (m[5]) { const b = el('strong'); inline(b, m[5], sources); into.append(b); }
    else if (m[6]) { const i = el('em'); inline(i, m[6], sources); into.append(i); }
    else into.append(m[7]);
  }
  into.append(text.slice(at));
}
function blocks(into, text, sources) {
  let list = null, para = null, table = null;
  const cells = row => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.replace(/\\\|/g, '|').trim()), lines = text.split('\n');
  for (const [i, raw] of lines.entries()) {
    if (table || (/^\s*\|.*\|/.test(raw) && /^\s*\|?[\s:|-]*-[\s:|-]*$/.test(lines[i + 1] || ''))) { // a table: a line of names, a line of dashes, then rows
      if (/^\s*\|/.test(raw)) {
        if (!table) { table = el('table'); const box = el('div', null, 'grid'); box.append(table); into.append(box); list = para = null; }
        else if (/^[\s:|-]+$/.test(raw)) continue;
        const tr = el('tr'); for (const c of cells(raw)) { const td = el(table.children.length ? 'td' : 'th'); inline(td, c, sources); tr.append(td); } table.append(tr); continue;
      }
      table = null;
    }
    const line = raw.trimEnd(), item = /^\s*(?:([-*\u2022])|(\d+)[.)])\s+(.*)$/.exec(line);
    if (!line.trim()) { para = null; continue; }
    if (item) {
      const tag = item[1] ? 'ul' : 'ol';
      if (list?.localName !== tag) { list = el(tag); if (item[2] > 1) list.start = item[2]; into.append(list); }
      const li = el('li'); inline(li, item[3], sources); list.append(li); para = null; continue;
    }
    list = null;
    const head = /^#{1,6}\s+(.*)$/.exec(line);
    if (head) { const h = el('h3'); inline(h, head[1].replace(/^\*\*(.*)\*\*$/, '$1'), sources); into.append(h); para = null; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { para = null; continue; } // a ruled line says nothing here
    if (para) para.append(el('br')); else into.append(para = el('p'));
    inline(para, line, sources);
  }
}
// draft(text) makes the card for a text that will be sent or pasted elsewhere.
export function rich(text, sources, draft) {
  const box = el('div', null, 'words');
  String(text).split(/```/).forEach((piece, i) => {
    if (i % 2) box.append(draft(piece.replace(/^[a-z]*\r?\n?/i, '').trim())); else blocks(box, piece, sources);
  });
  return box;
}
