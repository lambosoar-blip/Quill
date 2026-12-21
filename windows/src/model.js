// Quill's document model: every file format is read into this, and written from it.
//
// A document is a list of blocks:
//   { kind: 'p' | 'title' | 'heading', list: null | 'ul' | 'ol', level: 0..8,
//     align: null | 'left' | 'center' | 'right' | 'justify', pageBreak: bool, runs: [...] }
// A run is one stretch of text with the same look:
//   { text, b, i, u, s, va: 'sup' | 'sub', font, size (pt), color '#rrggbb', bg '#rrggbb', href }
// or a line break { br: true }, or a picture { img: { src (data: URL), w, h (CSS px) } }.

export const DEFAULT_FONT = 'Georgia';
export const DEFAULT_SIZE = 12;

const BLOCK_TAGS = /^(P|DIV|H[1-6]|LI|UL|OL|BLOCKQUOTE|PRE|SECTION|ARTICLE|HEADER|FOOTER|MAIN|ASIDE|NAV|TABLE|TBODY|THEAD|TFOOT|TR|TD|TH|CAPTION|FIGURE|FIGCAPTION|DL|DT|DD|ADDRESS|CENTER|HR)$/;
const SKIP_TAGS = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|IFRAME|OBJECT|EMBED|HEAD|TITLE|META|LINK|SVG|CANVAS|BUTTON|INPUT|SELECT|TEXTAREA|VIDEO|AUDIO)$/;
const NAMED_SIZES = { 'xx-small': 7, 'x-small': 7.5, small: 10, medium: 12, large: 13.5, 'x-large': 18, 'xx-large': 24, 'xxx-large': 36 };

export function newBlock(kind) {
  return { kind: kind || 'p', list: null, level: 0, align: null, pageBreak: false, runs: [] };
}

export function blocksFromText(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  return lines.map((line) => {
    const b = newBlock('p');
    if (line) b.runs.push({ text: line });
    return b;
  });
}

export function plainText(blocks) {
  return blocks.map((b) => {
    let t = '';
    for (const r of b.runs) {
      if (r.br) t += '\n';
      else if (r.text) t += r.text;
    }
    if (b.list === 'ul') t = '\u2022 ' + t;
    return t;
  }).join('\n');
}

export function hasFormatting(blocks) {
  for (const b of blocks) {
    if (b.kind !== 'p' || b.list || (b.align && b.align !== 'left')) return true;
    for (const r of b.runs) {
      if (r.img || r.b || r.i || r.u || r.s || r.va || r.color || r.bg || r.href) return true;
      if ((r.font && r.font !== DEFAULT_FONT) || (r.size && r.size !== DEFAULT_SIZE)) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------- colours and sizes

export function hexColor(value) {
  if (!value) return null;
  const v = String(value).trim().toLowerCase();
  if (!v || v === 'transparent' || v === 'inherit' || v === 'initial' || v === 'auto' || v === 'currentcolor') return null;
  let m = v.match(/^#([0-9a-f]{3})$/);
  if (m) return '#' + m[1].split('').map((c) => c + c).join('');
  m = v.match(/^#?([0-9a-f]{6})$/);
  if (m) return '#' + m[1];
  m = v.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/);
  if (m) {
    if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
    return '#' + [m[1], m[2], m[3]].map((n) => Math.max(0, Math.min(255, Math.round(+n))).toString(16).padStart(2, '0')).join('');
  }
  const named = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00',
    gray: '#808080', grey: '#808080', silver: '#c0c0c0', maroon: '#800000', purple: '#800080', navy: '#000080',
    teal: '#008080', olive: '#808000', orange: '#ffa500', fuchsia: '#ff00ff', aqua: '#00ffff', lime: '#00ff00' };
  return named[v] || null;
}

function sizeInPt(value, inherited) {
  if (!value) return null;
  const v = String(value).trim().toLowerCase();
  if (NAMED_SIZES[v]) return NAMED_SIZES[v];
  const m = v.match(/^([\d.]+)(pt|px|em|rem|%)?$/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (!isFinite(n) || n <= 0) return null;
  const unit = m[2] || 'px';
  let pt = unit === 'pt' ? n : unit === 'px' ? n * 0.75 : unit === '%' ? (inherited || DEFAULT_SIZE) * n / 100 : (inherited || DEFAULT_SIZE) * n;
  pt = Math.round(pt * 2) / 2;
  return pt >= 1 && pt <= 400 ? pt : null;
}

function cleanFont(value) {
  if (!value) return null;
  const first = String(value).split(',')[0].trim().replace(/^["']|["']$/g, '').trim();
  if (!first || /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|inherit|initial|-webkit-)/i.test(first)) return null;
  return first;
}

// ---------------------------------------------------------------- HTML -> blocks

// collapse: true for HTML from a file or the clipboard (ordinary HTML whitespace rules);
// false for Quill's own editor, which keeps spaces as typed.
export function blocksFromElement(root, opts = {}) {
  const collapse = opts.collapse !== false;
  const blocks = [];
  let cur = null;
  let lastSpace = true;

  function current() {
    if (!cur) {
      cur = newBlock('p');
      blocks.push(cur);
      lastSpace = true;
    }
    return cur;
  }
  function endBlock() {
    if (cur) {
      // the editor puts a <br> at the end of a paragraph to keep it open: not a real line break
      const tail = cur.runs[cur.runs.length - 1];
      if (tail && tail.br) cur.runs.pop();
      if (collapse) {
        const last = cur.runs[cur.runs.length - 1];
        if (last && last.text) last.text = last.text.replace(/ +$/, '');
        cur.runs = cur.runs.filter((r) => r.br || r.img || r.text);
      }
    }
    cur = null;
  }
  function addText(text, fmt) {
    if (collapse) {
      text = text.replace(/[\t\n\r\f ]+/g, ' ');
      if (lastSpace) text = text.replace(/^ /, '');
      if (!text) return;
      lastSpace = / $/.test(text);
    }
    text = text.replace(/\u00a0/g, ' ').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    if (!text) return;
    const b = current();
    const last = b.runs[b.runs.length - 1];
    const run = Object.assign({ text }, fmt);
    if (last && last.text !== undefined && sameLook(last, run)) last.text += text;
    else b.runs.push(run);
  }

  function walk(node, fmt, ctx) {
    for (let n = node.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) { addText(n.nodeValue, fmt); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName.toUpperCase();
      if (SKIP_TAGS.test(tag)) continue;
      if (n.getAttribute && (n.getAttribute('aria-hidden') === 'true' && n.hasAttribute('data-quill-ui'))) continue;
      if (tag === 'BR') { current().runs.push({ br: true }); lastSpace = true; continue; }
      if (tag === 'IMG') {
        const src = n.getAttribute('src') || '';
        if (/^data:image\/(png|jpe?g|gif|bmp|webp);base64,/i.test(src)) {
          const w = parseFloat(n.getAttribute('width')) || parseFloat(n.style && n.style.width) || n.naturalWidth || 0;
          const h = parseFloat(n.getAttribute('height')) || parseFloat(n.style && n.style.height) || n.naturalHeight || 0;
          current().runs.push({ img: { src, w: Math.round(w) || null, h: Math.round(h) || null } });
          lastSpace = false;
        }
        continue;
      }
      const f = Object.assign({}, fmt);
      if (tag === 'B' || tag === 'STRONG') f.b = true;
      if (tag === 'I' || tag === 'EM' || tag === 'CITE' || tag === 'DFN') f.i = true;
      if (tag === 'U' || tag === 'INS') f.u = true;
      if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') f.s = true;
      if (tag === 'SUP') f.va = 'sup';
      if (tag === 'SUB') f.va = 'sub';
      if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP' || tag === 'TT' || tag === 'PRE') f.font = 'Consolas';
      if (tag === 'A') {
        const href = n.getAttribute('href') || '';
        if (/^(https?:|mailto:)/i.test(href)) f.href = href;
      }
      if (tag === 'FONT') {
        const face = cleanFont(n.getAttribute('face'));
        if (face) f.font = face;
        const c = hexColor(n.getAttribute('color'));
        if (c) f.color = c;
        const sz = { 1: 7.5, 2: 10, 3: 12, 4: 13.5, 5: 18, 6: 24, 7: 36 }[n.getAttribute('size')];
        if (sz) f.size = sz;
      }
      const st = n.style;
      if (st) {
        const fw = st.fontWeight;
        if (fw) f.b = /bold|bolder|[6-9]00/.test(fw);
        if (st.fontStyle) f.i = /italic|oblique/.test(st.fontStyle);
        const deco = (st.textDecorationLine || st.textDecoration || '');
        if (/underline/.test(deco)) f.u = true;
        if (/line-through/.test(deco)) f.s = true;
        if (/none/.test(deco) && tag !== 'A') { f.u = false; f.s = false; }
        const ff = cleanFont(st.fontFamily);
        if (ff) f.font = ff;
        const fs = sizeInPt(st.fontSize, f.size);
        if (fs) f.size = fs;
        const c = hexColor(st.color);
        if (c) f.color = c;
        const bg = hexColor(st.backgroundColor);
        if (bg && bg !== '#ffffff') f.bg = bg;
        if (st.verticalAlign === 'super') f.va = 'sup';
        if (st.verticalAlign === 'sub') f.va = 'sub';
      }
      if (!BLOCK_TAGS.test(tag) && !(st && /^(block|list-item|flex|grid|table)/.test(st.display || ''))) {
        walk(n, f, ctx);
        continue;
      }

      // a block
      if (tag === 'UL' || tag === 'OL') {
        endBlock();
        walk(n, f, { list: tag === 'OL' ? 'ol' : 'ul', level: ctx.list ? ctx.level + 1 : 0, align: ctx.align });
        endBlock();
        continue;
      }
      if (tag === 'HR') { endBlock(); continue; }
      if (tag === 'TR') { endBlock(); walk(n, f, ctx); endBlock(); continue; }
      endBlock();
      const align = blockAlign(n) || ctx.align;
      let kind = 'p';
      if (tag === 'H1') kind = 'title';
      else if (/^H[2-6]$/.test(tag)) kind = 'heading';
      else if (n.getAttribute && n.getAttribute('data-kind') === 'title') kind = 'title';
      else if (n.getAttribute && n.getAttribute('data-kind') === 'heading') kind = 'heading';
      if (kind !== 'p') { delete f.b; delete f.size; }
      const childCtx = { list: ctx.list, level: ctx.level, align };
      const isContainer = /^(TABLE|TBODY|THEAD|TFOOT|SECTION|ARTICLE|MAIN|HEADER|FOOTER|ASIDE|NAV|FIGURE|DL)$/.test(tag);
      if (!isContainer) {
        cur = newBlock(kind);
        cur.align = align && align !== 'left' ? align : null;
        if (tag === 'LI' && ctx.list) { cur.list = ctx.list; cur.level = Math.min(8, ctx.level); }
        if (st && /always|page/.test(st.breakBefore || st.pageBreakBefore || '')) cur.pageBreak = true;
        blocks.push(cur);
        lastSpace = true;
      }
      if (tag === 'TD' || tag === 'TH') {
        walk(n, f, childCtx);
        if (cur && cur.runs.length) addText(' ', f);
        continue;
      }
      walk(n, f, childCtx);
      endBlock();
    }
  }
  walk(root, {}, { list: null, level: 0, align: null });
  endBlock();
  // drop empty blocks the HTML made only by nesting (an empty block between two filled ones is a blank line)
  const out = collapse ? blocks.filter((b, i) => b.runs.length || b.pageBreak || (i > 0 && i < blocks.length - 1)) : blocks;
  for (const b of out) {
    if (!collapse) continue;
    const first = b.runs[0];
    if (first && first.text) first.text = first.text.replace(/^ +/, '');
    b.runs = b.runs.filter((r) => r.br || r.img || r.text);
  }
  return out.length ? out : [newBlock('p')];
}

function blockAlign(el) {
  let a = (el.style && el.style.textAlign) || (el.getAttribute && el.getAttribute('align')) || '';
  if (el.tagName && el.tagName.toUpperCase() === 'CENTER') a = 'center';
  a = a.toLowerCase();
  if (a === 'start') return 'left';
  if (a === 'end') return 'right';
  return ['left', 'center', 'right', 'justify'].includes(a) ? a : null;
}

export function sameLook(a, b) {
  return !!a.b === !!b.b && !!a.i === !!b.i && !!a.u === !!b.u && !!a.s === !!b.s &&
    (a.va || null) === (b.va || null) && (a.font || null) === (b.font || null) &&
    (a.size || null) === (b.size || null) && (a.color || null) === (b.color || null) &&
    (a.bg || null) === (b.bg || null) && (a.href || null) === (b.href || null);
}

// ---------------------------------------------------------------- blocks -> HTML (for the editor)

export function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function runHtml(r) {
  if (r.br) return '<br>';
  if (r.img) {
    const w = r.img.w ? ` width="${Math.round(r.img.w)}"` : '';
    const h = r.img.h ? ` height="${Math.round(r.img.h)}"` : '';
    return `<img src="${escapeHtml(r.img.src)}"${w}${h}>`;
  }
  let html = escapeHtml(r.text || '');
  if (!html) return '';
  const style = [];
  if (r.font && r.font !== DEFAULT_FONT) style.push(`font-family: '${r.font.replace(/["'\\;{}<>]/g, '')}'`);
  if (r.size && r.size !== DEFAULT_SIZE) style.push(`font-size: ${r.size}pt`);
  if (r.color) style.push(`color: ${r.color}`);
  if (r.bg) style.push(`background-color: ${r.bg}`);
  if (style.length) html = `<span style="${style.join('; ')}">${html}</span>`;
  if (r.va) html = `<${r.va}>${html}</${r.va}>`;
  if (r.s) html = `<s>${html}</s>`;
  if (r.u) html = `<u>${html}</u>`;
  if (r.i) html = `<i>${html}</i>`;
  if (r.b) html = `<b>${html}</b>`;
  if (r.href) html = `<a href="${escapeHtml(r.href)}">${html}</a>`;
  return html;
}

function blockInner(b) {
  let html = b.runs.map(runHtml).join('');
  // a line break at the very end needs a second <br> to show
  if (b.runs.length && b.runs[b.runs.length - 1].br) html += '<br>';
  return html || '<br>';
}

export function blocksToHtml(blocks) {
  let out = '';
  const stack = []; // open lists: { tag, level }
  function closeTo(level) {
    while (stack.length && stack[stack.length - 1].level >= level) out += '</li></' + stack.pop().tag + '>';
  }
  for (const b of blocks) {
    const style = [];
    if (b.align && b.align !== 'left') style.push(`text-align: ${b.align}`);
    if (b.pageBreak) style.push('break-before: page');
    const attr = style.length ? ` style="${style.join('; ')}"` : '';
    if (b.list) {
      const tag = b.list === 'ol' ? 'ol' : 'ul';
      const L = b.level;
      while (stack.length && stack[stack.length - 1].level > L) out += '</li></' + stack.pop().tag + '>';
      let top = stack[stack.length - 1];
      if (top && top.level === L && top.tag !== tag) { out += '</li></' + stack.pop().tag + '>'; top = stack[stack.length - 1]; }
      if (top && top.level === L) out += '</li>';
      else { out += `<${tag}>`; stack.push({ tag, level: L }); }
      out += `<li${attr}>` + blockInner(b);
      continue;
    }
    closeTo(0);
    const tag = b.kind === 'title' ? 'h1' : b.kind === 'heading' ? 'h2' : 'p';
    out += `<${tag}${attr}>${blockInner(b)}</${tag}>`;
  }
  closeTo(0);
  return out || '<p><br></p>';
}

// ---------------------------------------------------------------- helpers for writers

export function dataUrlParts(src) {
  const m = /^data:image\/([a-z+]+);base64,(.*)$/i.exec(src || '');
  if (!m) return null;
  let type = m[1].toLowerCase();
  if (type === 'jpg') type = 'jpeg';
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { type, ext: type === 'jpeg' ? 'jpg' : type, bytes };
}

export function bytesToDataUrl(bytes, type) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return `data:${type};base64,${btoa(bin)}`;
}

export function imageType(name) {
  const ext = String(name).split('.').pop().toLowerCase();
  return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' }[ext] || null;
}

export function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
}
