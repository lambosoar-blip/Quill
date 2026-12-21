// Every file format Quill opens and saves, in one place.
import { marked } from 'marked';
import { blocksFromElement, blocksFromText, plainText, newBlock } from './model.js';
import { readDocx, writeDocx } from './docx.js';
import { readOdt, writeOdt } from './odt.js';
import { readRtf, writeRtf } from './rtf.js';
import { docText } from './doc.js';

export const OPEN_EXTS = ['docx', 'doc', 'rtf', 'odt', 'txt', 'md', 'markdown', 'html', 'htm'];
export const SAVE_FORMATS = [
  { ext: 'docx', name: 'Word Document' },
  { ext: 'rtf', name: 'Rich Text' },
  { ext: 'odt', name: 'OpenDocument Text' },
  { ext: 'txt', name: 'Plain Text' },
  { ext: 'md', name: 'Markdown' },
];

export function decodeText(bytes) {
  if (typeof bytes === 'string') return bytes;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); } catch (e) {}
  return new TextDecoder('windows-1252').decode(bytes);
}

export function blocksFromHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return blocksFromElement(doc.body, { collapse: true });
}

export async function readFile(ext, bytes) {
  ext = (ext || '').toLowerCase();
  if (ext === 'docx' || ext === 'docm' || ext === 'dotx') return readDocx(bytes);
  if (ext === 'odt') return readOdt(bytes);
  if (ext === 'rtf') return readRtf(bytes);
  if (ext === 'html' || ext === 'htm') return blocksFromHtml(decodeText(bytes));
  if (ext === 'md' || ext === 'markdown') return blocksFromHtml(marked.parse(decodeText(bytes), { gfm: true, breaks: false }));
  if (bytes && bytes[0] === 0xd0 && bytes[1] === 0xcf) return blocksFromText(docText(bytes));
  // a .docx that was renamed, or a file that says it's .doc but is really rtf
  if (bytes && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    try { return await readDocx(bytes); } catch (e) { /* fall through */ }
  }
  const text = decodeText(bytes);
  if (/^\s*\{\\rtf/.test(text)) return readRtf(bytes);
  return blocksFromText(text);
}

// ---------------------------------------------------------------- Markdown out

function mdEscape(t) {
  return t.replace(/([\\`*_[\]#<>])/g, '\\$1').replace(/^(\s*)([-+]|\d+\.)(\s)/, '$1\\$2$3');
}

function markdown(blocks) {
  const lines = [];
  const counters = [];
  let prevList = false;
  for (const b of blocks) {
    let t = '';
    for (const r of b.runs) {
      if (r.br) { t += '  \n'; continue; }
      if (r.img || !r.text) continue;
      let x = mdEscape(r.text);
      const lead = x.match(/^\s*/)[0], trail = x.match(/\s*$/)[0];
      let core = x.trim();
      if (core) {
        if (r.s) core = `~~${core}~~`;
        if (r.i) core = `*${core}*`;
        if (r.b && b.kind === 'p') core = `**${core}**`;
        if (r.href) core = `[${core}](${r.href})`;
      }
      t += lead + core + (core ? trail : '');
    }
    if (b.kind === 'title') t = '# ' + t;
    else if (b.kind === 'heading') t = '## ' + t;
    if (b.list) {
      counters.length = b.level + 1;
      counters[b.level] = (counters[b.level] || 0) + 1;
      t = '   '.repeat(b.level) + (b.list === 'ol' ? counters[b.level] + '. ' : '- ') + t;
      if (!prevList && lines.length) lines.push('');
      lines.push(t);
      prevList = true;
      continue;
    }
    counters.length = 0;
    if (lines.length) lines.push('');
    lines.push(t);
    prevList = false;
  }
  return lines.join('\n') + '\n';
}

// page: { w, h } in points
export async function writeFile(ext, blocks, page) {
  ext = (ext || 'docx').toLowerCase();
  if (ext === 'rtf') return writeRtf(blocks, page);
  if (ext === 'odt') return writeOdt(blocks, page);
  if (ext === 'txt') return new TextEncoder().encode(plainText(blocks).replace(/\n/g, '\r\n'));
  if (ext === 'md' || ext === 'markdown') return new TextEncoder().encode(markdown(blocks).replace(/\n/g, '\r\n'));
  return writeDocx(blocks, page);
}

export { newBlock };
