// Reads Excel, Word and PowerPoint files without Office. The files are zips of XML.
import { moved, colNumber } from './audit.js';

async function unzip(buffer) { // name -> () => text
  const view = new DataView(buffer), bytes = new Uint8Array(buffer), files = new Map(), names = new TextDecoder();
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip');
  for (let i = 0, at = view.getUint32(end + 16, true); i < view.getUint16(end + 10, true); i++) {
    const how = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true), full = view.getUint32(at + 24, true), n = view.getUint16(at + 28, true), start = view.getUint32(at + 42, true);
    files.set(names.decode(bytes.subarray(at + 46, at + 46 + n)).replace(/^\//, ''), async () => {
      if (full > 400e6) throw new Error('too large');
      const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true), raw = bytes.subarray(from, from + size);
      return how ? new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : names.decode(raw);
    });
    at += 46 + n + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}
const xml = async (files, name) => files.has(name) ? new DOMParser().parseFromString(await files.get(name)(), 'application/xml') : null;
const all = (node, tag) => node ? [...node.getElementsByTagNameNS('*', tag)] : [];
const first = (node, tag) => node?.getElementsByTagNameNS('*', tag)[0];
const rid = node => [...node.attributes].find(a => a.localName === 'id' && a.namespaceURI)?.value;
const beside = (base, target) => target.startsWith('/') ? target.slice(1) : new URL(target, `http://x/${base}`).pathname.slice(1);
async function links(files, name) {
  const at = name.lastIndexOf('/'), doc = await xml(files, `${name.slice(0, at)}/_rels/${name.slice(at + 1)}.rels`);
  return new Map(all(doc, 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('TargetMode') === 'External' ? r.getAttribute('Target') : beside(name, r.getAttribute('Target'))]));
}
const letters = node => all(node, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');

export async function readExcel(buffer) { // the sheets, as audit.js wants them
  const files = await unzip(buffer), book = await xml(files, 'xl/workbook.xml'), to = await links(files, 'xl/workbook.xml');
  const words = all(await xml(files, 'xl/sharedStrings.xml'), 'si').map(letters), styles = await xml(files, 'xl/styles.xml');
  const own = new Map(all(styles, 'numFmt').map(f => [+f.getAttribute('numFmtId'), f.getAttribute('formatCode')]));
  const dates = all(first(styles, 'cellXfs'), 'xf').map(x => { const id = +x.getAttribute('numFmtId'); return (id >= 14 && id <= 22) || (own.has(id) && /[dy]/i.test(own.get(id).replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))); });
  const old = first(book, 'workbookPr')?.getAttribute('date1904') === '1' ? 1462 : 0, sheets = [];
  for (const s of all(first(book, 'sheets'), 'sheet')) {
    const doc = await xml(files, to.get(rid(s))), cells = new Map(), shared = new Map();
    if (!first(doc, 'sheetData')) continue; // a chart
    for (const node of all(doc, 'c')) {
      const m = /^([A-Z]+)(\d+)$/.exec(node.getAttribute('r') || '');
      if (!m) continue;
      const x = { r: +m[2], c: colNumber(m[1]) }, type = node.getAttribute('t'), raw = first(node, 'v')?.textContent, f = first(node, 'f');
      if (f) {
        const si = f.getAttribute('si');
        if (f.textContent) { x.f = `=${f.textContent}`; if (f.getAttribute('t') === 'shared') shared.set(si, x); } else if (shared.has(si)) { const o = shared.get(si); x.f = moved(o.f, x.r - o.r, x.c - o.c); }
      }
      if (type === 'inlineStr') x.v = letters(node);
      else if (raw != null) {
        if (type === 's') x.v = words[+raw] ?? ''; else if (type === 'e') x.e = raw; else if (type === 'b') x.v = raw === '1'; else if (type === 'str') x.v = raw;
        else if (type === 'd') x.v = raw; else { x.v = +raw; if (dates[+node.getAttribute('s')] && !x.f) x.v = new Date(Math.round((x.v + old - 25569) * 864e5)).toISOString().replace(/T00:00:00.000Z|:\d\d\.\d{3}Z/, '').replace('T', ' '); }
      }
      if (x.f || x.e || (x.v !== undefined && x.v !== '')) cells.set(`${x.r},${x.c}`, x);
    }
    const hiddenCols = all(doc, 'col').filter(c => c.getAttribute('hidden') === '1').flatMap(c => { const a = +c.getAttribute('min'), b = Math.min(+c.getAttribute('max'), a + 200); return Array.from({ length: b - a + 1 }, (_, i) => a + i); });
    sheets.push({ name: s.getAttribute('name'), hidden: /hidden/i.test(s.getAttribute('state') || ''), hiddenRows: all(doc, 'row').filter(r => r.getAttribute('hidden') === '1').map(r => +r.getAttribute('r')), hiddenCols, cells });
  }
  return sheets;
}
export async function readWord(buffer) { // the text, one line for each paragraph
  const doc = await xml(await unzip(buffer), 'word/document.xml');
  return all(doc, 'p').map(p => all(p, '*').filter(n => ['t', 'tab', 'br'].includes(n.localName) && n.parentNode.localName === 'r').map(n => n.localName === 't' ? n.textContent : n.localName === 'tab' ? '\t' : '\n').join('')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
export async function readSlides(buffer) { // [{ n, text, notes }]
  const files = await unzip(buffer), to = await links(files, 'ppt/presentation.xml'), deck = await xml(files, 'ppt/presentation.xml'), out = [];
  for (const s of all(deck, 'sldId')) {
    const name = to.get(rid(s)), doc = await xml(files, name), notes = [...(await links(files, name)).values()].find(t => /notesSlide/.test(t));
    const text = node => all(node, 'p').map(letters).filter(l => l.trim()).join('\n');
    out.push({ n: out.length + 1, text: text(doc), notes: notes ? text(await xml(files, notes)).replace(/\n?\d+$/, '') : '' });
  }
  return out;
}
export const slidesText = slides => slides.map(s => `Slide ${s.n}\n${s.text}${s.notes ? `\nNotes: ${s.notes}` : ''}`).join('\n\n');
