// Rich Text Format (.rtf): reading and writing.
import { newBlock, sameLook, dataUrlParts, bytesToDataUrl, DEFAULT_FONT, DEFAULT_SIZE } from './model.js';

// ---------------------------------------------------------------- reading

const SKIP_DESTS = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'header', 'headerl', 'headerr', 'headerf',
  'footer', 'footerl', 'footerr', 'footerf', 'footnote', 'annotation', 'fldinst', 'xmlnstbl', 'listtable',
  'listoverridetable', 'rsidtbl', 'generator', 'themedata', 'colorschememapping', 'datastore', 'latentstyles',
  'pgdsctbl', 'revtbl', 'filetbl', 'nonshppict', 'object', 'objdata', 'bkmkstart', 'bkmkend', 'xe', 'tc', 'private',
  'userprops', 'docvar', 'template', 'mmathPr', 'pnseclvl', 'shpinst', 'shptxt', 'sp', 'sn', 'sv', 'wgrffmtfilter',
  'background', 'ftnsep', 'ftnsepc', 'aftnsep', 'aftnsepc', 'pntxta', 'pntxtb', 'atnid', 'atnauthor', 'listpicture']);

const SPECIAL = { emdash: '\u2014', endash: '\u2013', bullet: '\u2022', lquote: '\u2018', rquote: '\u2019',
  ldblquote: '\u201c', rdblquote: '\u201d', tab: '\t', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005' };

function decoderFor(cp) {
  try { return new TextDecoder('windows-' + cp); } catch (e) {}
  try { return new TextDecoder('cp' + cp); } catch (e) {}
  return new TextDecoder('windows-1252');
}

export function readRtf(bytes) {
  // RTF is 7-bit text; decode as Latin-1 so every byte stays one char
  const src = typeof bytes === 'string' ? bytes : new TextDecoder('latin1').decode(bytes);
  if (!/^\s*\{\\rtf/.test(src)) throw new Error("This isn't an RTF file Quill can read.");
  let decoder = decoderFor(1252);
  const fonts = {};
  const colors = [];
  const blocks = [];
  let block = newBlock('p');
  let para = { align: null, list: false, kind: null };
  let st = { b: false, i: false, u: false, s: false, va: null, f: null, fs: 24, cf: 0, hl: 0, cb: 0, uc: 1, skip: false, dest: null };
  const stack = [];
  let pendingBytes = [];
  let ucSkip = 0;
  let defaultFont = null;
  // picture being read
  let pict = null;
  let fontEntry = null;
  let colorEntry = null;

  function fmt() {
    const r = {};
    if (st.b) r.b = true;
    if (st.i) r.i = true;
    if (st.u) r.u = true;
    if (st.s) r.s = true;
    if (st.va) r.va = st.va;
    const font = fonts[st.f !== null ? st.f : defaultFont];
    if (font && font !== DEFAULT_FONT) r.font = font;
    const size = st.fs / 2;
    if (size !== DEFAULT_SIZE) r.size = size;
    const c = colors[st.cf];
    if (st.cf && c && c !== '#000000') r.color = c;
    const bg = colors[st.hl || st.cb];
    if ((st.hl || st.cb) && bg && bg !== '#ffffff') r.bg = bg;
    return r;
  }
  function flushBytes() {
    if (!pendingBytes.length) return;
    const text = decoder.decode(new Uint8Array(pendingBytes));
    pendingBytes = [];
    emit(text);
  }
  function emit(text) {
    if (!text) return;
    if (st.dest === 'fonttbl') { if (fontEntry) fontEntry.name += text; return; }
    if (st.dest === 'colortbl') { return; }
    if (st.skip) return;
    const r = Object.assign({ text }, fmt());
    const last = block.runs[block.runs.length - 1];
    if (last && last.text !== undefined && sameLook(last, r)) last.text += text;
    else block.runs.push(r);
  }
  function endPara() {
    flushBytes();
    block.align = para.align;
    if (para.list && !block.list) {
      block.list = para.kind || 'ul';
      // drop the bullet text Word puts in front of list items
      const first = block.runs[0];
      if (first && first.text) first.text = first.text.replace(/^[\u2022\u00b7\-\u25e6\u25aa\d]+[.)]?\t?\s*/, '');
      if (first && !first.text) block.runs.shift();
    }
    blocks.push(block);
    block = newBlock('p');
  }

  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '{') {
      flushBytes();
      stack.push(Object.assign({}, st));
      i++;
      continue;
    }
    if (c === '}') {
      flushBytes();
      if (st.dest === 'fonttbl' && fontEntry && stack.length && stack[stack.length - 1].dest !== 'fonttbl') fontEntry = null;
      if (st.dest === 'pict' && pict && (!stack.length || stack[stack.length - 1].dest !== 'pict')) {
        if (pict.type && pict.hex) {
          const hex = pict.hex.replace(/[^0-9a-f]/gi, '');
          const bytes2 = new Uint8Array(hex.length >> 1);
          for (let k = 0; k < bytes2.length; k++) bytes2[k] = parseInt(hex.substr(k * 2, 2), 16);
          const w = pict.goalw ? Math.round(pict.goalw / 15 * (pict.scalex || 100) / 100) : null;
          const h = pict.goalh ? Math.round(pict.goalh / 15 * (pict.scaley || 100) / 100) : null;
          block.runs.push({ img: { src: bytesToDataUrl(bytes2, pict.type), w, h } });
        }
        pict = null;
      }
      st = stack.pop() || st;
      i++;
      continue;
    }
    if (c === '\\') {
      const next = src[i + 1];
      if (next === undefined) break;
      if (/[a-zA-Z]/.test(next)) {
        let j = i + 1;
        while (j < n && /[a-zA-Z]/.test(src[j])) j++;
        const word = src.slice(i + 1, j);
        let param = null;
        let k = j;
        if (src[k] === '-' || /[0-9]/.test(src[k] || '')) {
          let m = k + 1;
          while (m < n && /[0-9]/.test(src[m])) m++;
          param = parseInt(src.slice(k, m), 10);
          k = m;
        }
        if (src[k] === ' ') k++;
        i = k;
        if (word !== 'u' && word !== 'bin') flushBytes();
        if (ucSkip > 0 && word !== 'u') { ucSkip--; continue; }
        control(word, param);
        continue;
      }
      // control symbol
      if (next === "'") {
        const hex = src.substr(i + 2, 2);
        i += 4;
        if (ucSkip > 0) { ucSkip--; continue; }
        if (st.dest === 'pict') continue;
        pendingBytes.push(parseInt(hex, 16));
        continue;
      }
      i += 2;
      if (ucSkip > 0) { ucSkip--; continue; }
      if (next === '*') { st.skip = true; st.dest = 'unknown'; continue; }
      if (next === '~') { emit('\u00a0'); continue; }
      if (next === '_') { emit('\u2011'); continue; }
      if (next === '-') continue;
      if (next === '\n' || next === '\r') { if (!st.skip) endPara(); continue; }
      emit(next);
      continue;
    }
    if (c === '\r' || c === '\n') { i++; continue; }
    if (st.dest === 'pict') {
      let j = i;
      while (j < n && src[j] !== '\\' && src[j] !== '{' && src[j] !== '}') j++;
      if (pict) pict.hex += src.slice(i, j);
      i = j;
      continue;
    }
    if (ucSkip > 0) { ucSkip--; i++; continue; }
    if (st.dest === 'colortbl' && c === ';') {
      colors.push(colorEntry ? '#' + [colorEntry.r, colorEntry.g, colorEntry.b].map((v) => (v || 0).toString(16).padStart(2, '0')).join('') : null);
      colorEntry = null;
      i++;
      continue;
    }
    if (st.dest === 'fonttbl') {
      if (c === ';') {
        if (fontEntry) { fonts[fontEntry.id] = fontEntry.name.trim(); }
        i++;
        continue;
      }
      if (fontEntry) fontEntry.name += c;
      i++;
      continue;
    }
    pendingBytes.push(c.charCodeAt(0) & 0xff);
    i++;
  }
  flushBytes();
  if (block.runs.length) endPara();

  function control(word, p) {
    switch (word) {
      case 'ansicpg': if (p) decoder = decoderFor(p); return;
      case 'deff': defaultFont = p; return;
      case 'fonttbl': st.dest = 'fonttbl'; st.skip = true; return;
      case 'colortbl': st.dest = 'colortbl'; st.skip = true; colors.length = 0; return;
      case 'f':
        if (st.dest === 'fonttbl') { fontEntry = { id: p, name: '' }; return; }
        st.f = p; return;
      case 'red': if (st.dest === 'colortbl') { colorEntry = colorEntry || {}; colorEntry.r = p; } return;
      case 'green': if (st.dest === 'colortbl') { colorEntry = colorEntry || {}; colorEntry.g = p; } return;
      case 'blue': if (st.dest === 'colortbl') { colorEntry = colorEntry || {}; colorEntry.b = p; } return;
      case 'pict': st.dest = 'pict'; st.skip = true; pict = { hex: '', type: null }; return;
      case 'pngblip': if (pict) pict.type = 'image/png'; return;
      case 'jpegblip': if (pict) pict.type = 'image/jpeg'; return;
      case 'picwgoal': if (pict) pict.goalw = p; return;
      case 'pichgoal': if (pict) pict.goalh = p; return;
      case 'picscalex': if (pict) pict.scalex = p; return;
      case 'picscaley': if (pict) pict.scaley = p; return;
      case 'shppict': return; // contains a \pict we want
      case 'fldrslt': st.skip = false; st.dest = null; return;
      case 'pntext': case 'listtext': st.skip = true; st.dest = 'listtext'; para.list = true; return;
      case 'ls': para.list = true; return;
      case 'pn': st.skip = true; st.dest = 'pn'; para.list = true; return;
      case 'pndec': case 'pnucrm': case 'pnlcrm': case 'pnucltr': case 'pnlcltr': case 'pnlvlbody': para.kind = 'ol'; return;
      case 'pnlvlblt': para.kind = 'ul'; return;
      case 'uc': st.uc = p === null ? 1 : p; return;
      case 'u': {
        flushBytes();
        let code = p;
        if (code < 0) code += 65536;
        emit(String.fromCharCode(code));
        ucSkip = st.uc;
        return;
      }
      case 'par': case 'sect': if (!st.skip) endPara(); return;
      case 'line': if (!st.skip) block.runs.push({ br: true }); return;
      case 'page': if (!st.skip) { if (block.runs.length) endPara(); block.pageBreak = true; } return;
      case 'pard': para = { align: null, list: false, kind: null }; return;
      case 'ql': para.align = null; return;
      case 'qc': para.align = 'center'; return;
      case 'qr': para.align = 'right'; return;
      case 'qj': para.align = 'justify'; return;
      case 'plain': Object.assign(st, { b: false, i: false, u: false, s: false, va: null, f: null, fs: 24, cf: 0, hl: 0, cb: 0 }); return;
      case 'b': st.b = p !== 0; return;
      case 'i': st.i = p !== 0; return;
      case 'ul': case 'uld': case 'uldb': case 'ulw': case 'ulwave': case 'uldash': st.u = p !== 0; return;
      case 'ulnone': st.u = false; return;
      case 'strike': case 'striked': st.s = p !== 0; return;
      case 'super': st.va = 'sup'; return;
      case 'sub': st.va = 'sub'; return;
      case 'nosupersub': st.va = null; return;
      case 'fs': if (p > 0) st.fs = p; return;
      case 'cf': st.cf = p || 0; return;
      case 'highlight': st.hl = p || 0; return;
      case 'cb': case 'chcbpat': st.cb = p || 0; return;
      case 'bin': i += Math.max(0, p || 0); return;
      default:
        if (SPECIAL[word] !== undefined) { if (!st.skip) emit(SPECIAL[word]); return; }
        if (SKIP_DESTS.has(word)) { st.skip = true; st.dest = word; }
    }
  }

  // RTF files end with a final \par; an empty last paragraph from that is noise
  while (blocks.length > 1 && !blocks[blocks.length - 1].runs.length && !blocks[blocks.length - 1].pageBreak) blocks.pop();
  return blocks.length ? blocks : [newBlock('p')];
}

// ---------------------------------------------------------------- writing

function rtfText(t) {
  let out = '';
  for (const ch of t) {
    const code = ch.codePointAt(0);
    if (ch === '\\' || ch === '{' || ch === '}') out += '\\' + ch;
    else if (ch === '\t') out += '\\tab ';
    else if (code < 0x80) out += ch;
    else if (code <= 0xffff) out += `\\u${code > 32767 ? code - 65536 : code}?`;
    else {
      const s = ch; // surrogate pair
      for (let k = 0; k < s.length; k++) { const c = s.charCodeAt(k); out += `\\u${c > 32767 ? c - 65536 : c}?`; }
    }
  }
  return out;
}

export function writeRtf(blocks, page) {
  const fonts = [DEFAULT_FONT];
  const colors = [];
  const fontId = (f) => { let k = fonts.indexOf(f); if (k < 0) { fonts.push(f); k = fonts.length - 1; } return k; };
  const colorId = (c) => { let k = colors.indexOf(c); if (k < 0) { colors.push(c); k = colors.length - 1; } return k + 1; };
  let body = '';
  const counters = [];
  const kinds = [];
  for (const b of blocks) {
    let pard = '\\pard\\plain';
    if (b.pageBreak) pard += '\\pagebb';
    pard += { center: '\\qc', right: '\\qr', justify: '\\qj' }[b.align] || '\\ql';
    let base = '\\f0\\fs24';
    if (b.kind === 'title') { pard += '\\sb80\\sa280\\keepn'; base = '\\f0\\fs48\\b'; }
    else if (b.kind === 'heading') { pard += '\\sb280\\sa80\\keepn'; base = '\\f0\\fs32\\b'; }
    else pard += '\\sa120';
    let prefix = '';
    if (b.list) {
      const indent = 720 * (b.level + 1);
      pard += `\\fi-360\\li${indent}`;
      counters.length = b.level + 1;
      if (kinds[b.level] !== b.list) counters[b.level] = 0;
      kinds.length = b.level + 1;
      kinds[b.level] = b.list;
      counters[b.level] = (counters[b.level] || 0) + 1;
      // old-style Word list numbering: Word, LibreOffice and Quill all understand it
      prefix = b.list === 'ol'
        ? `{\\pntext ${counters[b.level]}.\\tab}{\\*\\pn\\pnlvlbody\\pndec\\pnstart${counters[b.level]}\\pnindent360{\\pntxta .}}`
        : `{\\pntext \\'95\\tab}{\\*\\pn\\pnlvlblt\\pnf0\\pnindent360{\\pntxtb \\'95}}`;
    } else { counters.length = 0; kinds.length = 0; }
    let inner = '';
    for (const r of b.runs) {
      if (r.br) { inner += '\\line '; continue; }
      if (r.img) {
        const p = dataUrlParts(r.img.src);
        if (!p || (p.type !== 'png' && p.type !== 'jpeg')) continue;
        let hex = '';
        for (let k = 0; k < p.bytes.length; k++) { hex += p.bytes[k].toString(16).padStart(2, '0'); if (k % 64 === 63) hex += '\n'; }
        const w = Math.round((r.img.w || 300) * 15), h = Math.round((r.img.h || 200) * 15);
        inner += `{\\pict\\${p.type === 'png' ? 'pngblip' : 'jpegblip'}\\picwgoal${w}\\pichgoal${h}\n${hex}}`;
        continue;
      }
      if (!r.text) continue;
      let f = '';
      if (r.font) f += `\\f${fontId(r.font)}`;
      if (r.size) f += `\\fs${Math.round(r.size * 2)}`;
      if (r.b) f += '\\b';
      if (r.i) f += '\\i';
      if (r.u) f += '\\ul';
      if (r.s) f += '\\strike';
      if (r.va) f += r.va === 'sup' ? '\\super' : '\\sub';
      if (r.color) f += `\\cf${colorId(r.color)}`;
      if (r.bg) f += `\\highlight${colorId(r.bg)}\\chcbpat${colorId(r.bg)}`;
      let text = (f ? `{${f} ` : '') + rtfText(r.text) + (f ? '}' : '');
      if (r.href) text = `{\\field{\\*\\fldinst{HYPERLINK "${r.href.replace(/["\\{}]/g, '')}"}}{\\fldrslt{\\ul\\cf${colorId('#0563c1')} ${text}}}}`;
      inner += text;
    }
    body += `${pard}${base} ${prefix}${inner}\\par\n`;
  }
  const fontTbl = '{\\fonttbl' + fonts.map((f, k) => `{\\f${k}\\fnil\\fcharset0 ${rtfText(f)};}`).join('') + '}';
  const colorTbl = '{\\colortbl;' + colors.map((c) => `\\red${parseInt(c.slice(1, 3), 16)}\\green${parseInt(c.slice(3, 5), 16)}\\blue${parseInt(c.slice(5, 7), 16)};`).join('') + '}';
  const pw = Math.round(((page && page.w) || 595.3) * 20), ph = Math.round(((page && page.h) || 841.9) * 20);
  const doc = `{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1${fontTbl}${colorTbl}` +
    `{\\*\\generator Quill;}\\paperw${pw}\\paperh${ph}\\margl1440\\margr1440\\margt1440\\margb1440\\viewkind4\n${body}}`;
  const out = new Uint8Array(doc.length);
  for (let k = 0; k < doc.length; k++) out[k] = doc.charCodeAt(k) & 0x7f;
  return out;
}
