// OpenDocument text (.odt): reading and writing.
import JSZip from 'jszip';
import { newBlock, sameLook, xmlEscape, dataUrlParts, bytesToDataUrl, imageType, hexColor, DEFAULT_FONT, DEFAULT_SIZE } from './model.js';

const NS = {
  office: 'urn:oasis:names:tc:opendocument:xmlns:office:1.0',
  style: 'urn:oasis:names:tc:opendocument:xmlns:style:1.0',
  text: 'urn:oasis:names:tc:opendocument:xmlns:text:1.0',
  fo: 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0',
  draw: 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0',
  xlink: 'http://www.w3.org/1999/xlink',
  svg: 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0',
  table: 'urn:oasis:names:tc:opendocument:xmlns:table:1.0',
};

// ---------------------------------------------------------------- reading

function attr(el, ns, name) { return el ? el.getAttributeNS(NS[ns], name) : null; }
function children(el) { const o = []; for (let c = el && el.firstElementChild; c; c = c.nextElementSibling) o.push(c); return o; }

function lengthPt(v) {
  const m = /^([\d.]+)(pt|px|in|cm|mm)?$/.exec(v || '');
  if (!m) return null;
  const n = parseFloat(m[1]);
  return { pt: n, px: n * 0.75, in: n * 72, cm: n * 72 / 2.54, mm: n * 72 / 25.4 }[m[2] || 'pt'];
}

function readStyleElems(root, map, fontNames) {
  if (!root) return;
  for (const st of root.getElementsByTagNameNS(NS.style, 'style')) {
    const name = attr(st, 'style', 'name');
    const s = { family: attr(st, 'style', 'family'), parent: attr(st, 'style', 'parent-style-name'),
      display: (attr(st, 'style', 'display-name') || name || '').toLowerCase(), run: {}, align: null };
    const tp = st.getElementsByTagNameNS(NS.style, 'text-properties')[0];
    if (tp) {
      const fw = attr(tp, 'fo', 'font-weight'); if (fw) s.run.b = /bold|[6-9]00/.test(fw);
      const fs = attr(tp, 'fo', 'font-style'); if (fs) s.run.i = /italic|oblique/.test(fs);
      const us = attr(tp, 'style', 'text-underline-style'); if (us) s.run.u = us !== 'none';
      const ls = attr(tp, 'style', 'text-line-through-style'); if (ls) s.run.s = ls !== 'none';
      const c = attr(tp, 'fo', 'color'); if (c) s.run.color = hexColor(c);
      const bg = attr(tp, 'fo', 'background-color'); if (bg) s.run.bg = hexColor(bg);
      const sz = attr(tp, 'fo', 'font-size'); if (sz && /pt$/.test(sz)) s.run.size = parseFloat(sz);
      const fn = attr(tp, 'style', 'font-name'); const ff = attr(tp, 'fo', 'font-family');
      if (fn) s.run.font = fontNames[fn] || fn; else if (ff) s.run.font = ff.replace(/^['"]|['"]$/g, '');
      const pos = attr(tp, 'style', 'text-position');
      if (pos) { const p = pos.trim().split(/\s+/)[0]; s.run.va = /^super/.test(p) || parseFloat(p) > 0 ? 'sup' : /^sub/.test(p) || parseFloat(p) < 0 ? 'sub' : null; }
    }
    const pp = st.getElementsByTagNameNS(NS.style, 'paragraph-properties')[0];
    if (pp) {
      const a = attr(pp, 'fo', 'text-align');
      if (a) s.align = { start: 'left', left: 'left', center: 'center', end: 'right', right: 'right', justify: 'justify' }[a] || null;
      if (attr(pp, 'fo', 'break-before') === 'page') s.pageBreak = true;
    }
    map[name] = s;
  }
}

function resolve(map, name) {
  const chain = [];
  let guard = 0;
  while (name && map[name] && guard++ < 20) { chain.unshift(map[name]); name = map[name].parent; }
  const out = { run: {}, align: null, names: [], pageBreak: false };
  for (const s of chain) {
    Object.assign(out.run, s.run);
    if (s.align) out.align = s.align;
    if (s.pageBreak) out.pageBreak = true;
    out.names.push(s.display);
  }
  return out;
}

export async function readOdt(bytes) {
  let zip;
  try { zip = await JSZip.loadAsync(bytes); } catch (e) { throw new Error("This isn't an OpenDocument (.odt) file Quill can read."); }
  const cf = zip.file('content.xml');
  if (!cf) throw new Error("This isn't an OpenDocument (.odt) file Quill can read.");
  const parser = new DOMParser();
  const content = parser.parseFromString(await cf.async('string'), 'application/xml');
  const sf = zip.file('styles.xml');
  const stylesDoc = sf ? parser.parseFromString(await sf.async('string'), 'application/xml') : null;
  const fontNames = {};
  for (const d of [stylesDoc, content]) {
    if (!d) continue;
    for (const ff of d.getElementsByTagNameNS(NS.style, 'font-face')) {
      fontNames[attr(ff, 'style', 'name')] = (attr(ff, 'svg', 'font-family') || attr(ff, 'style', 'name') || '').replace(/^['"]|['"]$/g, '');
    }
  }
  const map = {};
  if (stylesDoc) readStyleElems(stylesDoc.documentElement, map, fontNames);
  readStyleElems(content.documentElement, map, fontNames);
  const listKinds = {};
  for (const d of [stylesDoc, content]) {
    if (!d) continue;
    for (const ls of d.getElementsByTagNameNS(NS.text, 'list-style')) {
      const levels = {};
      for (const lv of children(ls)) levels[attr(lv, 'text', 'level') || '1'] = lv.localName === 'list-level-style-number' ? 'ol' : 'ul';
      listKinds[attr(ls, 'style', 'name')] = levels;
    }
  }
  const images = {};
  async function image(href) {
    if (!href || /^[a-z]+:/i.test(href)) return null;
    const path = href.replace(/^\.\//, '');
    if (images[path] !== undefined) return images[path];
    const f = zip.file(path);
    const type = imageType(path);
    images[path] = f && type ? bytesToDataUrl(await f.async('uint8array'), type) : null;
    return images[path];
  }

  const blocks = [];
  const body = content.getElementsByTagNameNS(NS.office, 'text')[0];

  async function para(el, list) {
    const st = resolve(map, attr(el, 'text', 'style-name'));
    const b = newBlock('p');
    const names = st.names.join('|');
    if (/(^|\|)title($|\|)/.test(names)) b.kind = 'title';
    else if (el.localName === 'h' || /heading/.test(names) || /subtitle/.test(names)) b.kind = 'heading';
    b.align = st.align && st.align !== 'left' ? st.align : null;
    b.pageBreak = st.pageBreak;
    if (list) { b.list = list.kind; b.level = list.level; }
    async function inline(node, fmt) {
      for (let n = node.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3) { push(n.nodeValue, fmt); continue; }
        if (n.nodeType !== 1) continue;
        const ln = n.localName;
        if (n.namespaceURI === NS.text) {
          if (ln === 's') { push(' '.repeat(parseInt(attr(n, 'text', 'c'), 10) || 1), fmt); continue; }
          if (ln === 'tab') { push('\t', fmt); continue; }
          if (ln === 'line-break') { b.runs.push({ br: true }); continue; }
          if (ln === 'span') { await inline(n, Object.assign({}, fmt, resolve(map, attr(n, 'text', 'style-name')).run)); continue; }
          if (ln === 'a') {
            const href = attr(n, 'xlink', 'href');
            await inline(n, Object.assign({}, fmt, /^(https?:|mailto:)/i.test(href || '') ? { href } : {}));
            continue;
          }
          if (ln === 'note' || ln === 'bookmark' || ln === 'bookmark-start' || ln === 'bookmark-end' || ln === 'soft-page-break' ||
            ln === 'annotation' || ln === 'tracked-changes' || ln === 'sequence-decls') continue;
          await inline(n, fmt);
          continue;
        }
        if (n.namespaceURI === NS.draw && ln === 'frame') {
          const img = n.getElementsByTagNameNS(NS.draw, 'image')[0];
          const src = img ? await image(attr(img, 'xlink', 'href')) : null;
          if (src) {
            const w = lengthPt(attr(n, 'svg', 'width')), h = lengthPt(attr(n, 'svg', 'height'));
            b.runs.push({ img: { src, w: w ? Math.round(w * 4 / 3) : null, h: h ? Math.round(h * 4 / 3) : null } });
          }
          continue;
        }
        if (n.namespaceURI === NS.office && ln === 'annotation') continue;
        await inline(n, fmt);
      }
    }
    function push(text, fmt) {
      text = text.replace(/[\r\n]+/g, ' ');
      if (!text) return;
      const r = Object.assign({ text }, fmt);
      for (const k of ['b', 'i', 'u', 's', 'va', 'color', 'bg']) if (!r[k]) delete r[k];
      if (r.color === '#000000') delete r.color;
      if (r.bg === '#ffffff') delete r.bg;
      if (!r.font || r.font === DEFAULT_FONT) delete r.font;
      if (!r.size || (b.kind === 'p' && r.size === DEFAULT_SIZE)) delete r.size;
      if (b.kind !== 'p') { delete r.b; if (r.size >= 14) delete r.size; }
      const last = b.runs[b.runs.length - 1];
      if (last && last.text !== undefined && sameLook(last, r)) last.text += text;
      else b.runs.push(r);
    }
    await inline(el, Object.assign({}, st.run));
    blocks.push(b);
  }

  async function walk(el, list) {
    for (const c of children(el)) {
      const ln = c.localName;
      if (c.namespaceURI === NS.text && (ln === 'p' || ln === 'h')) await para(c, list);
      else if (c.namespaceURI === NS.text && ln === 'list') {
        const level = list ? list.level + 1 : 0;
        const styleName = attr(c, 'text', 'style-name') || (list && list.style);
        const kinds = listKinds[styleName] || {};
        await walk(c, { level: Math.min(8, level), style: styleName, kind: kinds[String(level + 1)] || 'ul' });
      } else if (c.namespaceURI === NS.text && (ln === 'list-item' || ln === 'list-header' || ln === 'section')) await walk(c, list);
      else if (c.namespaceURI === NS.table && /^(table|table-row|table-cell|table-rows|table-header-rows)$/.test(ln)) await walk(c, list);
      else if (c.namespaceURI === NS.text && /decls$/.test(ln)) continue;
    }
  }
  if (body) await walk(body, null);
  return blocks.length ? blocks : [newBlock('p')];
}

// ---------------------------------------------------------------- writing

const DOC_NS = Object.entries({
  'xmlns:office': NS.office, 'xmlns:style': NS.style, 'xmlns:text': NS.text, 'xmlns:fo': NS.fo,
  'xmlns:draw': NS.draw, 'xmlns:xlink': NS.xlink, 'xmlns:svg': NS.svg, 'xmlns:table': NS.table,
}).map(([k, v]) => `${k}="${v}"`).join(' ');

function textXml(t) {
  // runs of spaces, tabs: ODF wants them spelt out
  return xmlEscape(t).replace(/\t/g, '<text:tab/>').replace(/ {2,}/g, (m) => ' ' + `<text:s text:c="${m.length - 1}"/>`)
    .replace(/^ /, '<text:s/>');
}

export async function writeOdt(blocks, page) {
  const zip = new JSZip();
  zip.file('mimetype', 'application/vnd.oasis.opendocument.text', { compression: 'STORE' });
  const textStyles = []; // [{ key, xml, name }]
  const paraStyles = [];
  const fonts = new Set([DEFAULT_FONT]);
  const pictures = [];

  function textStyle(r) {
    const props = [];
    if (r.b) props.push('fo:font-weight="bold" style:font-weight-asian="bold" style:font-weight-complex="bold"');
    if (r.i) props.push('fo:font-style="italic" style:font-style-asian="italic" style:font-style-complex="italic"');
    if (r.u) props.push('style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"');
    if (r.s) props.push('style:text-line-through-style="solid"');
    if (r.va) props.push(`style:text-position="${r.va === 'sup' ? 'super' : 'sub'} 58%"`);
    if (r.color) props.push(`fo:color="${r.color}"`);
    if (r.bg) props.push(`fo:background-color="${r.bg}"`);
    if (r.size) props.push(`fo:font-size="${r.size}pt"`);
    if (r.font) { props.push(`style:font-name="${xmlEscape(r.font)}"`); fonts.add(r.font); }
    if (!props.length) return null;
    const key = props.join(' ');
    let s = textStyles.find((x) => x.key === key);
    if (!s) {
      s = { key, name: 'T' + (textStyles.length + 1) };
      s.xml = `<style:style style:name="${s.name}" style:family="text"><style:text-properties ${key}/></style:style>`;
      textStyles.push(s);
    }
    return s.name;
  }
  function paraStyle(b) {
    const parent = b.kind === 'title' ? 'Title' : b.kind === 'heading' ? 'Heading_20_1' : 'Standard';
    const props = [];
    if (b.align && b.align !== 'left') props.push(`fo:text-align="${{ center: 'center', right: 'end', justify: 'justify' }[b.align]}"`);
    if (b.pageBreak) props.push('fo:break-before="page"');
    if (!props.length) return parent;
    const key = parent + props.join(' ');
    let s = paraStyles.find((x) => x.key === key);
    if (!s) {
      s = { key, name: 'P' + (paraStyles.length + 1) };
      s.xml = `<style:style style:name="${s.name}" style:family="paragraph" style:parent-style-name="${parent}"><style:paragraph-properties ${props.join(' ')}/></style:style>`;
      paraStyles.push(s);
    }
    return s.name;
  }
  function runXml(r) {
    if (r.br) return '<text:line-break/>';
    if (r.img) {
      const p = dataUrlParts(r.img.src);
      if (!p) return '';
      const name = `Pictures/image${pictures.length + 1}.${p.ext}`;
      pictures.push({ name, type: 'image/' + p.type });
      zip.file(name, p.bytes);
      let w = r.img.w || 300, h = r.img.h || 200;
      const maxPx = ((page && page.w) || 595) * 4 / 3 - 192;
      if (w > maxPx) { h = h * maxPx / w; w = maxPx; }
      return `<draw:frame draw:name="Image${pictures.length}" text:anchor-type="as-char" svg:width="${(w * 0.75).toFixed(2)}pt" svg:height="${(h * 0.75).toFixed(2)}pt">` +
        `<draw:image xlink:href="${name}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>`;
    }
    if (!r.text) return '';
    let x = textXml(r.text);
    const st = textStyle(r);
    if (st) x = `<text:span text:style-name="${st}">${x}</text:span>`;
    if (r.href) x = `<text:a xlink:type="simple" xlink:href="${xmlEscape(r.href)}">${x}</text:a>`;
    return x;
  }

  let body = '';
  const stack = []; // open lists
  for (const b of blocks) {
    const inner = b.runs.map(runXml).join('');
    const tag = b.kind === 'heading' ? 'text:h' : 'text:p';
    const lvl = b.kind === 'heading' ? ' text:outline-level="1"' : '';
    const p = `<${tag} text:style-name="${paraStyle(b)}"${lvl}>${inner}</${tag}>`;
    if (!b.list) {
      while (stack.length) { body += '</text:list-item></text:list>'; stack.pop(); }
      body += p;
      continue;
    }
    while (stack.length > b.level + 1) { body += '</text:list-item></text:list>'; stack.pop(); }
    const style = b.list === 'ol' ? 'L2' : 'L1';
    if (stack.length === b.level + 1 && stack[stack.length - 1] !== style) { body += '</text:list-item></text:list>'; stack.pop(); }
    if (stack.length === b.level + 1) body += '</text:list-item><text:list-item>';
    while (stack.length < b.level + 1) {
      body += `<text:list text:style-name="${style}"><text:list-item>`;
      stack.push(style);
    }
    body += p;
  }
  while (stack.length) { body += '</text:list-item></text:list>'; stack.pop(); }
  if (!body) body = '<text:p text:style-name="Standard"/>';

  const fontDecls = '<office:font-face-decls>' + [...fonts].map((f) =>
    `<style:font-face style:name="${xmlEscape(f)}" svg:font-family="'${xmlEscape(f)}'"/>`).join('') + '</office:font-face-decls>';

  function listStyle(name, ordered) {
    let x = `<text:list-style style:name="${name}">`;
    const bullets = ['\u2022', '\u25E6', '\u25AA'];
    for (let i = 1; i <= 9; i++) {
      const pos = `<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="${(0.5 * i).toFixed(2)}in" fo:text-indent="-0.25in" fo:margin-left="${(0.5 * i).toFixed(2)}in"/></style:list-level-properties>`;
      x += ordered
        ? `<text:list-level-style-number text:level="${i}" style:num-suffix="." style:num-format="${['1', 'a', 'i'][(i - 1) % 3]}">${pos}</text:list-level-style-number>`
        : `<text:list-level-style-bullet text:level="${i}" text:bullet-char="${bullets[(i - 1) % 3]}">${pos}</text:list-level-style-bullet>`;
    }
    return x + '</text:list-style>';
  }

  const content = '<?xml version="1.0" encoding="UTF-8"?>' +
    `<office:document-content ${DOC_NS} office:version="1.3">${fontDecls}<office:automatic-styles>` +
    paraStyles.map((s) => s.xml).join('') + textStyles.map((s) => s.xml).join('') +
    listStyle('L1', false) + listStyle('L2', true) +
    `</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`;

  const w = ((page && page.w) || 595.3).toFixed(1), h = ((page && page.h) || 841.9).toFixed(1);
  const styles = '<?xml version="1.0" encoding="UTF-8"?>' +
    `<office:document-styles ${DOC_NS} office:version="1.3">${fontDecls}<office:styles>` +
    `<style:default-style style:family="paragraph"><style:paragraph-properties fo:margin-top="0pt" fo:margin-bottom="6pt"/>` +
    `<style:text-properties style:font-name="${DEFAULT_FONT}" fo:font-size="12pt" fo:language="en" fo:country="US"/></style:default-style>` +
    '<style:style style:name="Standard" style:family="paragraph" style:class="text"/>' +
    '<style:style style:name="Title" style:family="paragraph" style:parent-style-name="Standard" style:class="chapter">' +
    '<style:paragraph-properties fo:margin-top="4pt" fo:margin-bottom="14pt" fo:keep-with-next="always"/>' +
    '<style:text-properties fo:font-size="24pt" fo:font-weight="bold"/></style:style>' +
    '<style:style style:name="Heading_20_1" style:display-name="Heading 1" style:family="paragraph" style:parent-style-name="Standard" style:class="text" style:default-outline-level="1">' +
    '<style:paragraph-properties fo:margin-top="14pt" fo:margin-bottom="4pt" fo:keep-with-next="always"/>' +
    '<style:text-properties fo:font-size="16pt" fo:font-weight="bold"/></style:style>' +
    '</office:styles><office:automatic-styles>' +
    `<style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="${w}pt" fo:page-height="${h}pt" ` +
    'fo:margin-top="1in" fo:margin-bottom="1in" fo:margin-left="1in" fo:margin-right="1in"/></style:page-layout>' +
    '</office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"/></office:master-styles>' +
    '</office:document-styles>';

  zip.file('content.xml', content);
  zip.file('styles.xml', styles);
  zip.file('meta.xml', '<?xml version="1.0" encoding="UTF-8"?>' +
    `<office:document-meta xmlns:office="${NS.office}" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" office:version="1.3">` +
    '<office:meta><meta:generator>Quill</meta:generator></office:meta></office:document-meta>');
  zip.file('META-INF/manifest.xml', '<?xml version="1.0" encoding="UTF-8"?>' +
    '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">' +
    '<manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.text"/>' +
    '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>' +
    '<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>' +
    '<manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>' +
    pictures.map((p) => `<manifest:file-entry manifest:full-path="${p.name}" manifest:media-type="${p.type}"/>`).join('') +
    '</manifest:manifest>');
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/vnd.oasis.opendocument.text' });
}
