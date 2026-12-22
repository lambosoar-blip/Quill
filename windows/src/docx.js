// Word (.docx) files: reading into Quill's blocks, and writing them back out.
import JSZip from 'jszip';
import { newBlock, sameLook, xmlEscape, dataUrlParts, bytesToDataUrl, imageType, hexColor, DEFAULT_FONT, DEFAULT_SIZE } from './model.js';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// ---------------------------------------------------------------- reading

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('This Word file is damaged.');
  return doc;
}
const local = (el) => el.localName;
function kids(el, name) {
  const out = [];
  if (!el) return out;
  for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (!name || local(c) === name) out.push(c);
  return out;
}
const kid = (el, name) => kids(el, name)[0] || null;
const wattr = (el, name) => (el ? (el.getAttributeNS(W_NS, name) ?? el.getAttribute('w:' + name)) : null);
function onOff(el) {
  if (!el) return undefined;
  const v = wattr(el, 'val');
  return !(v === '0' || v === 'false' || v === 'off' || v === 'none');
}

const HIGHLIGHT = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000',
  darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000',
  darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000', white: '#ffffff' };

function readRPr(rPr, theme, into) {
  const f = into || {};
  if (!rPr) return f;
  const b = onOff(kid(rPr, 'b')); if (b !== undefined) f.b = b;
  const i = onOff(kid(rPr, 'i')); if (i !== undefined) f.i = i;
  const u = kid(rPr, 'u'); if (u) f.u = wattr(u, 'val') !== 'none';
  const s = onOff(kid(rPr, 'strike')) || onOff(kid(rPr, 'dstrike')); if (s !== undefined) f.s = s;
  const va = kid(rPr, 'vertAlign');
  if (va) { const v = wattr(va, 'val'); f.va = v === 'superscript' ? 'sup' : v === 'subscript' ? 'sub' : null; }
  const color = kid(rPr, 'color');
  if (color) { const v = wattr(color, 'val'); f.color = v && v !== 'auto' ? hexColor(v) : null; }
  const sz = kid(rPr, 'sz');
  if (sz) { const v = parseInt(wattr(sz, 'val'), 10); if (v > 0) f.size = v / 2; }
  const fonts = kid(rPr, 'rFonts');
  if (fonts) {
    const name = wattr(fonts, 'ascii') || wattr(fonts, 'hAnsi');
    const th = wattr(fonts, 'asciiTheme') || wattr(fonts, 'hAnsiTheme');
    if (name) f.font = name;
    else if (th) f.font = /major/i.test(th) ? theme.major : theme.minor;
  }
  const hl = kid(rPr, 'highlight');
  if (hl) { const v = wattr(hl, 'val'); f.bg = HIGHLIGHT[v] || null; }
  const shd = kid(rPr, 'shd');
  if (shd && !hl) { const v = wattr(shd, 'fill'); const c = v && v !== 'auto' ? hexColor(v) : null; if (c && c !== '#ffffff') f.bg = c; }
  return f;
}

function readStyles(xml, theme) {
  const styles = {};
  const defaults = {};
  if (!xml) return { styles, defaults };
  const doc = parseXml(xml);
  const root = doc.documentElement;
  const dd = kid(root, 'docDefaults');
  if (dd) readRPr(kid(kid(dd, 'rPrDefault'), 'rPr'), theme, defaults);
  for (const st of kids(root, 'style')) {
    const id = wattr(st, 'styleId');
    const name = (wattr(kid(st, 'name'), 'val') || '').toLowerCase();
    const pPr = kid(st, 'pPr');
    styles[id] = {
      type: wattr(st, 'type'), name,
      basedOn: wattr(kid(st, 'basedOn'), 'val'),
      rPr: kid(st, 'rPr'), jc: wattr(kid(pPr, 'jc'), 'val'),
      numPr: kid(pPr, 'numPr'),
      isDefault: wattr(st, 'default') === '1' || wattr(st, 'default') === 'true',
    };
  }
  return { styles, defaults };
}

function styleChain(styles, id) {
  const chain = [];
  let guard = 0;
  while (id && styles[id] && guard++ < 20) { chain.unshift(styles[id]); id = styles[id].basedOn; }
  return chain;
}

function readNumbering(xml) {
  const nums = {};
  if (!xml) return nums;
  const root = parseXml(xml).documentElement;
  const abstract = {};
  for (const a of kids(root, 'abstractNum')) {
    const levels = {};
    for (const lvl of kids(a, 'lvl')) levels[wattr(lvl, 'ilvl')] = wattr(kid(lvl, 'numFmt'), 'val');
    abstract[wattr(a, 'abstractNumId')] = levels;
  }
  for (const n of kids(root, 'num')) nums[wattr(n, 'numId')] = abstract[wattr(kid(n, 'abstractNumId'), 'val')] || {};
  return nums;
}

function readTheme(xml) {
  const theme = { major: 'Calibri Light', minor: 'Calibri' };
  if (!xml) return theme;
  const m1 = /<a:majorFont>\s*<a:latin typeface="([^"]*)"/.exec(xml);
  const m2 = /<a:minorFont>\s*<a:latin typeface="([^"]*)"/.exec(xml);
  if (m1 && m1[1]) theme.major = m1[1];
  if (m2 && m2[1]) theme.minor = m2[1];
  return theme;
}

function readRels(xml) {
  const rels = {};
  if (!xml) return rels;
  const root = parseXml(xml).documentElement;
  for (const r of kids(root, 'Relationship')) rels[r.getAttribute('Id')] = { target: r.getAttribute('Target'), external: r.getAttribute('TargetMode') === 'External' };
  return rels;
}

export async function readDocx(bytes) {
  let zip;
  try { zip = await JSZip.loadAsync(bytes); } catch (e) { throw new Error("This isn't a Word (.docx) file Quill can read."); }
  const text = async (name) => { const f = zip.file(name); return f ? f.async('string') : null; };
  const mainXml = await text('word/document.xml');
  if (!mainXml) throw new Error("This isn't a Word (.docx) file Quill can read.");
  const theme = readTheme(await text('word/theme/theme1.xml'));
  const { styles, defaults } = readStyles(await text('word/styles.xml'), theme);
  const numbering = readNumbering(await text('word/numbering.xml'));
  const rels = readRels(await text('word/_rels/document.xml.rels'));
  const defaultParaStyle = Object.keys(styles).find((k) => styles[k].type === 'paragraph' && styles[k].isDefault);
  const images = {};
  async function image(rid) {
    const rel = rels[rid];
    if (!rel || rel.external) return null;
    const target = rel.target.startsWith('/') ? rel.target.slice(1) : normalizePath('word/' + rel.target);
    if (images[target] !== undefined) return images[target];
    const f = zip.file(target);
    const type = imageType(target);
    images[target] = f && type ? bytesToDataUrl(await f.async('uint8array'), type) : null;
    return images[target];
  }

  const body = kid(parseXml(mainXml).documentElement, 'body');
  const blocks = [];

  async function paragraph(p) {
    const pPr = kid(p, 'pPr');
    const styleId = wattr(kid(pPr, 'pStyle'), 'val') || defaultParaStyle;
    const chain = styleChain(styles, styleId);
    const names = chain.map((s) => s.name);
    const block = newBlock('p');
    if (names.includes('title')) block.kind = 'title';
    else if (names.some((n) => /^heading \d$/.test(n)) || names.includes('subtitle')) block.kind = 'heading';
    let jc = wattr(kid(pPr, 'jc'), 'val');
    if (!jc) for (const s of chain) if (s.jc) jc = s.jc;
    block.align = { center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' }[jc] || null;
    let numPr = kid(pPr, 'numPr');
    if (!numPr) for (const s of chain) if (s.numPr) numPr = s.numPr;
    if (numPr) {
      const numId = wattr(kid(numPr, 'numId'), 'val');
      const ilvl = wattr(kid(numPr, 'ilvl'), 'val') || '0';
      if (numId && numId !== '0') {
        const fmt = (numbering[numId] || {})[ilvl] || 'bullet';
        block.list = fmt === 'bullet' || fmt === 'none' ? 'ul' : 'ol';
        block.level = Math.min(8, parseInt(ilvl, 10) || 0);
      }
    }
    if (onOff(kid(pPr, 'pageBreakBefore'))) block.pageBreak = true;

    const base = Object.assign({}, defaults);
    for (const s of chain) readRPr(s.rPr, theme, base);

    async function runs(parent, href) {
      for (const el of kids(parent)) {
        const n = local(el);
        if (n === 'r') await run(el, href);
        else if (n === 'hyperlink') {
          const rel = rels[el.getAttributeNS(R_NS, 'id') || el.getAttribute('r:id')];
          await runs(el, rel && rel.external && /^(https?:|mailto:)/i.test(rel.target) ? rel.target : href);
        } else if (n === 'ins' || n === 'smartTag' || n === 'fldSimple' || n === 'customXml') await runs(el, href);
        else if (n === 'sdt') await runs(kid(el, 'sdtContent'), href);
      }
    }
    let inField = 0;
    async function run(r, href) {
      const rPr = kid(r, 'rPr');
      const f = Object.assign({}, base);
      const rStyle = wattr(kid(rPr, 'rStyle'), 'val');
      for (const s of styleChain(styles, rStyle)) readRPr(s.rPr, theme, f);
      readRPr(rPr, theme, f);
      if (href) f.href = href;
      for (const el of kids(r)) {
        const n = local(el);
        if (n === 'fldChar') {
          const t = wattr(el, 'fldCharType');
          if (t === 'begin') inField++;
          else if (t === 'separate' || t === 'end') inField = Math.max(0, inField - 1);
        } else if (n === 't' && !inField) push(el.textContent, f);
        else if (n === 'tab') push('\t', f);
        else if (n === 'noBreakHyphen') push('\u2011', f);
        else if (n === 'softHyphen') push('\u00ad', f);
        else if (n === 'sym') { const c = parseInt(wattr(el, 'char'), 16); if (c) push(String.fromCharCode(c > 0xf000 ? c - 0xf000 : c), f); }
        else if (n === 'br' || n === 'cr') {
          if (wattr(el, 'type') === 'page') { if (block.runs.length) pageAfter = true; else block.pageBreak = true; }
          else block.runs.push({ br: true });
        } else if (n === 'drawing' || n === 'pict' || n === 'object') {
          const blip = el.getElementsByTagNameNS('*', 'blip')[0];
          const vml = el.getElementsByTagNameNS('*', 'imagedata')[0];
          const rid = blip ? (blip.getAttributeNS(R_NS, 'embed') || blip.getAttribute('r:embed')) :
            vml ? (vml.getAttributeNS(R_NS, 'id') || vml.getAttribute('r:id')) : null;
          const src = rid ? await image(rid) : null;
          if (src) {
            const ext = el.getElementsByTagNameNS('*', 'extent')[0];
            const cx = ext ? parseInt(ext.getAttribute('cx'), 10) : 0;
            const cy = ext ? parseInt(ext.getAttribute('cy'), 10) : 0;
            block.runs.push({ img: { src, w: cx ? Math.round(cx / 9525) : null, h: cy ? Math.round(cy / 9525) : null } });
          }
        }
      }
    }
    function push(text, f) {
      if (!text) return;
      const r = cleanRun(Object.assign({ text }, f), block.kind);
      const last = block.runs[block.runs.length - 1];
      if (last && last.text !== undefined && sameLook(last, r)) last.text += text;
      else block.runs.push(r);
    }
    let pageAfter = false;
    await runs(p);
    blocks.push(block);
    if (pageAfter) { const nb = newBlock('p'); nb.pageBreak = true; blocks.push(nb); }
  }

  async function container(el) {
    for (const c of kids(el)) {
      const n = local(c);
      if (n === 'p') await paragraph(c);
      else if (n === 'tbl') {
        for (const tr of kids(c, 'tr')) for (const tc of kids(tr, 'tc')) await container(tc);
      } else if (n === 'sdt') await container(kid(c, 'sdtContent'));
      else if (n === 'customXml') await container(c);
    }
  }
  await container(body);
  return blocks.length ? blocks : [newBlock('p')];
}

function normalizePath(p) {
  const out = [];
  for (const part of p.split('/')) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
}

function cleanRun(r, kind) {
  // keep only what differs from Quill's own look
  if (!r.b) delete r.b;
  if (!r.i) delete r.i;
  if (!r.u) delete r.u;
  if (!r.s) delete r.s;
  if (!r.va) delete r.va;
  if (!r.color || r.color === '#000000') delete r.color;
  if (!r.bg) delete r.bg;
  if (!r.font || r.font === DEFAULT_FONT) delete r.font;
  if (!r.size || (kind === 'p' && r.size === DEFAULT_SIZE)) delete r.size;
  if (kind !== 'p') { delete r.b; if (r.size && (r.size >= 14)) delete r.size; }
  return r;
}

// ---------------------------------------------------------------- writing

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const WNS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

function pStyleXml(id, name, ppr, rpr) {
  return `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/>` +
    `<w:next w:val="Normal"/><w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
}

const STYLES = HEAD + `<w:styles ${WNS}>` +
  '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia" w:eastAsia="Georgia"/>' +
  '<w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault>' +
  '<w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  pStyleXml('Title', 'Title', '<w:keepNext/><w:spacing w:before="80" w:after="280"/><w:outlineLvl w:val="0"/>', '<w:b/><w:sz w:val="48"/><w:szCs w:val="48"/>') +
  pStyleXml('Heading1', 'heading 1', '<w:keepNext/><w:spacing w:before="280" w:after="80"/><w:outlineLvl w:val="0"/>', '<w:b/><w:sz w:val="32"/><w:szCs w:val="32"/>') +
  '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>' +
  '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>' +
  '</w:styles>';

function numberingXml(lists) {
  function levels(ordered) {
    const fmts = ['decimal', 'lowerLetter', 'lowerRoman'];
    const bullets = ['\u2022', '\u25E6', '\u25AA'];
    let x = '';
    for (let i = 0; i < 9; i++) {
      x += `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${ordered ? fmts[i % 3] : 'bullet'}"/>` +
        `<w:lvlText w:val="${ordered ? '%' + (i + 1) + '.' : bullets[i % 3]}"/><w:lvlJc w:val="left"/>` +
        `<w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
    }
    return x;
  }
  let x = HEAD + `<w:numbering ${WNS}>` +
    `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels(false)}</w:abstractNum>` +
    `<w:abstractNum w:abstractNumId="2"><w:multiLevelType w:val="hybridMultilevel"/>${levels(true)}</w:abstractNum>`;
  lists.forEach((ordered, i) => {
    x += `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${ordered ? 2 : 1}"/>`;
    if (ordered) for (let l = 0; l < 9; l++) x += `<w:lvlOverride w:ilvl="${l}"><w:startOverride w:val="1"/></w:lvlOverride>`;
    x += '</w:num>';
  });
  return x + '</w:numbering>';
}

function textXml(text) {
  // tabs become <w:tab/>; everything else is a <w:t>
  return text.split('\t').map((t) => (t ? `<w:t xml:space="preserve">${xmlEscape(t)}</w:t>` : '')).join('<w:tab/>');
}

// page: { w, h } in points
export async function writeDocx(blocks, page) {
  const zip = new JSZip();
  const rels = [
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>',
  ];
  let relId = 10;
  const linkIds = {};
  const media = new Set();
  let imgCount = 0;
  const lists = [];
  let listRun = null; // current list numbering: { ordered, numId } per top-level sequence

  function rPr(r) {
    let x = '';
    if (r.href) x += '<w:rStyle w:val="Hyperlink"/>';
    if (r.font) x += `<w:rFonts w:ascii="${xmlEscape(r.font)}" w:hAnsi="${xmlEscape(r.font)}" w:cs="${xmlEscape(r.font)}" w:eastAsia="${xmlEscape(r.font)}"/>`;
    if (r.b) x += '<w:b/><w:bCs/>';
    if (r.i) x += '<w:i/><w:iCs/>';
    if (r.s) x += '<w:strike/>';
    if (r.color) x += `<w:color w:val="${r.color.slice(1).toUpperCase()}"/>`;
    if (r.size) x += `<w:sz w:val="${Math.round(r.size * 2)}"/><w:szCs w:val="${Math.round(r.size * 2)}"/>`;
    if (r.bg) x += `<w:shd w:val="clear" w:color="auto" w:fill="${r.bg.slice(1).toUpperCase()}"/>`;
    if (r.u) x += '<w:u w:val="single"/>';
    if (r.va) x += `<w:vertAlign w:val="${r.va === 'sup' ? 'superscript' : 'subscript'}"/>`;
    return x ? `<w:rPr>${x}</w:rPr>` : '';
  }

  function imageXml(img) {
    const parts = dataUrlParts(img.src);
    if (!parts) return '';
    imgCount++;
    const name = `image${imgCount}.${parts.ext}`;
    zip.file('word/media/' + name, parts.bytes);
    media.add(parts.ext);
    const id = 'rId' + (relId++);
    rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}"/>`);
    let w = img.w || 300, h = img.h || 200;
    const maxW = ((page && page.w) || 595) - 144; // fit between the margins (pt)
    const maxPx = maxW * 4 / 3;
    if (w > maxPx) { h = h * maxPx / w; w = maxPx; }
    const cx = Math.round(w * 9525), cy = Math.round(h * 9525);
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>` +
      `<wp:docPr id="${imgCount}" name="Picture ${imgCount}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:pic><pic:nvPicPr><pic:cNvPr id="${imgCount}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
      `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  }

  function runXml(r) {
    if (r.br) return '<w:r><w:br/></w:r>';
    if (r.img) return imageXml(r.img);
    if (!r.text) return '';
    return `<w:r>${rPr(r)}${textXml(r.text)}</w:r>`;
  }

  const body = [];
  for (const b of blocks) {
    let ppr = '';
    if (b.kind === 'title') ppr += '<w:pStyle w:val="Title"/>';
    else if (b.kind === 'heading') ppr += '<w:pStyle w:val="Heading1"/>';
    else if (b.list) ppr += '<w:pStyle w:val="ListParagraph"/>';
    if (b.pageBreak) ppr += '<w:pageBreakBefore/>';
    if (b.list) {
      const ordered = b.list === 'ol';
      if (!listRun || (b.level === 0 && listRun.ordered !== ordered)) {
        lists.push(ordered);
        listRun = { ordered, numId: lists.length };
      }
      ppr += `<w:numPr><w:ilvl w:val="${b.level}"/><w:numId w:val="${listRun.numId}"/></w:numPr>`;
    } else listRun = null;
    if (b.align && b.align !== 'left') ppr += `<w:jc w:val="${b.align === 'justify' ? 'both' : b.align}"/>`;
    let inner = '';
    let i = 0;
    while (i < b.runs.length) {
      const r = b.runs[i];
      if (r.href && !r.br && !r.img) {
        let id = linkIds[r.href];
        if (!id) {
          id = linkIds[r.href] = 'rId' + (relId++);
          rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlEscape(r.href)}" TargetMode="External"/>`);
        }
        let x = '';
        while (i < b.runs.length && b.runs[i].href === r.href && !b.runs[i].br && !b.runs[i].img) x += runXml(b.runs[i++]);
        inner += `<w:hyperlink r:id="${id}">${x}</w:hyperlink>`;
        continue;
      }
      inner += runXml(r);
      i++;
    }
    body.push(`<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inner}</w:p>`);
  }
  if (!body.length) body.push('<w:p/>');

  const pw = Math.round(((page && page.w) || 595.3) * 20);
  const ph = Math.round(((page && page.h) || 841.9) * 20);
  const doc = HEAD + `<w:document ${WNS}><w:body>${body.join('')}` +
    `<w:sectPr><w:pgSz w:w="${pw}" w:h="${ph}"/>` +
    '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>' +
    '</w:sectPr></w:body></w:document>';

  let defaults = '';
  for (const ext of media) {
    const ct = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' }[ext];
    if (ct) defaults += `<Default Extension="${ext}" ContentType="${ct}"/>`;
  }
  zip.file('[Content_Types].xml', HEAD +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' + defaults +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
    '</Types>');
  zip.file('_rels/.rels', HEAD +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>');
  zip.file('word/document.xml', doc);
  zip.file('word/styles.xml', STYLES);
  zip.file('word/numbering.xml', numberingXml(lists));
  zip.file('word/_rels/document.xml.rels', HEAD +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rels.join('') + '</Relationships>');
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export { DEFAULT_SIZE };
