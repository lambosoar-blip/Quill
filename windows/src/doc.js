// The text of old Word documents (.doc, Word 97 to 2003). Formatting isn't read,
// only the words and paragraphs, which is what most people need from an old file.

function u16(b, o) { return b[o] | (b[o + 1] << 8); }
function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

// a minimal reader for the "compound file" container that .doc files live in
function readCfb(buf) {
  const sig = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) throw new Error("This isn't an old Word file.");
  const sectorSize = 1 << u16(buf, 0x1e);
  const miniSize = 1 << u16(buf, 0x20);
  const nFat = u32(buf, 0x2c);
  const dirStart = u32(buf, 0x30);
  const miniCutoff = u32(buf, 0x38);
  const miniFatStart = u32(buf, 0x3c);
  let difStart = u32(buf, 0x44);
  const nDif = u32(buf, 0x48);
  const off = (s) => (s + 1) * sectorSize;
  const fatSectors = [];
  for (let i = 0; i < 109 && fatSectors.length < nFat; i++) fatSectors.push(u32(buf, 0x4c + i * 4));
  for (let d = 0; d < nDif && difStart < 0xfffffffa; d++) {
    const o = off(difStart);
    for (let i = 0; i < sectorSize / 4 - 1 && fatSectors.length < nFat; i++) fatSectors.push(u32(buf, o + i * 4));
    difStart = u32(buf, o + sectorSize - 4);
  }
  const fat = [];
  for (const s of fatSectors) { const o = off(s); for (let i = 0; i < sectorSize / 4; i++) fat.push(u32(buf, o + i * 4)); }
  const chain = (start, table) => {
    const out = [];
    let s = start;
    const seen = new Set();
    while (s < 0xfffffffa && !seen.has(s) && s < table.length) { seen.add(s); out.push(s); s = table[s]; }
    return out;
  };
  const readChain = (start, size) => {
    const parts = chain(start, fat);
    const out = new Uint8Array(parts.length * sectorSize);
    parts.forEach((s, i) => out.set(buf.subarray(off(s), off(s) + sectorSize), i * sectorSize));
    return size === undefined ? out : out.subarray(0, size);
  };
  const dir = readChain(dirStart);
  const entries = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const nameLen = u16(dir, o + 64);
    let name = '';
    for (let i = 0; i < nameLen / 2 - 1; i++) name += String.fromCharCode(u16(dir, o + i * 2));
    entries.push({ name, type: dir[o + 66], start: u32(dir, o + 116), size: u32(dir, o + 120) });
  }
  const root = entries[0];
  const miniFat = [];
  if (miniFatStart < 0xfffffffa) { const mf = readChain(miniFatStart); for (let i = 0; i + 4 <= mf.length; i += 4) miniFat.push(u32(mf, i)); }
  const miniStream = root ? readChain(root.start) : new Uint8Array();
  return (name) => {
    const e = entries.find((x) => x.name === name && x.type === 2);
    if (!e) return null;
    if (e.size < miniCutoff) {
      const parts = chain(e.start, miniFat);
      const out = new Uint8Array(parts.length * miniSize);
      parts.forEach((s, i) => out.set(miniStream.subarray(s * miniSize, (s + 1) * miniSize), i * miniSize));
      return out.subarray(0, e.size);
    }
    return readChain(e.start, e.size);
  };
}

export function docText(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const stream = readCfb(buf);
  const word = stream('WordDocument');
  if (!word || u16(word, 0) !== 0xa5ec) throw new Error("This isn't a Word 97-2003 document.");
  const flags = u16(word, 0x0a);
  if (flags & 0x0100) throw new Error('This Word document is password protected.');
  const table = stream(flags & 0x0200 ? '1Table' : '0Table');
  if (!table) throw new Error('This Word document is damaged.');
  // where the piece table is: FibRgFcLcb97.fcClx / lcbClx
  const csw = u16(word, 32);
  const fibRgLw = 34 + csw * 2;
  const cslw = u16(word, fibRgLw);
  const fibRgFcLcb = fibRgLw + 2 + cslw * 4 + 2;
  const fcClx = u32(word, fibRgFcLcb + 33 * 8);
  const lcbClx = u32(word, fibRgFcLcb + 33 * 8 + 4);
  let o = fcClx;
  const endClx = fcClx + lcbClx;
  while (o < endClx && table[o] === 0x01) o += 3 + u16(table, o + 1); // skip formatting runs
  if (table[o] !== 0x02) throw new Error('This Word document is damaged.');
  const lcb = u32(table, o + 1);
  const plc = o + 5;
  const n = (lcb - 4) / 12;
  let text = '';
  for (let i = 0; i < n; i++) {
    const cpStart = u32(table, plc + i * 4), cpEnd = u32(table, plc + (i + 1) * 4);
    const pcd = plc + (n + 1) * 4 + i * 8;
    const fc = u32(table, pcd + 2);
    const compressed = (fc & 0x40000000) !== 0;
    const len = cpEnd - cpStart;
    if (compressed) {
      const start = (fc & 0x3fffffff) / 2;
      text += new TextDecoder('windows-1252').decode(word.subarray(start, start + len));
    } else {
      text += new TextDecoder('utf-16le').decode(word.subarray(fc, fc + len * 2));
    }
  }
  // fields: keep what they show, drop their codes
  let out = '';
  let depth = 0;
  const showing = [];
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    if (c === 0x13) { depth++; showing.push(false); continue; }
    if (c === 0x14) { if (showing.length) showing[showing.length - 1] = true; continue; }
    if (c === 0x15) { depth = Math.max(0, depth - 1); showing.pop(); continue; }
    if (showing.length && !showing[showing.length - 1]) continue;
    if (c === 0x0d || c === 0x07) out += '\n';
    else if (c === 0x0b || c === 0x0c || c === 0x0e) out += '\n';
    else if (c === 0x1e) out += '-';
    else if (c === 0x1f) continue;
    else if (c === 0x01 || c === 0x08 || c < 0x09) continue;
    else out += ch;
  }
  return out.replace(/\n+$/, '');
}
