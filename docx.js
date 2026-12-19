/* Quill: turns the page into a Word (.docx) file. Needs JSZip. */
(function (global) {
  'use strict';

  var BLOCKS = /^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|SECTION|ARTICLE|TABLE|TBODY|THEAD|TR|TD|TH)$/;
  var ALIGN = { left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', justify: 'both' };

  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  }
  function isBlock(n) { return n.nodeType === 1 && BLOCKS.test(n.tagName); }
  function isBr(n) { return n.nodeType === 1 && n.tagName === 'BR'; }

  function run(text, f) {
    var pr = '';
    if (f.b) pr += '<w:b/>';
    if (f.i) pr += '<w:i/>';
    if (f.u) pr += '<w:u w:val="single"/>';
    return '<w:r>' + (pr ? '<w:rPr>' + pr + '</w:rPr>' : '') +
           '<w:t xml:space="preserve">' + esc(text) + '</w:t></w:r>';
  }

  function runs(nodes, fmt, out) {
    for (var k = 0; k < nodes.length; k++) {
      var n = nodes[k];
      if (n.nodeType === 3) {
        var t = n.nodeValue.replace(/\u00a0/g, ' ').replace(/[\r\n\t]+/g, ' ');
        if (t) out.push(run(t, fmt));
      } else if (n.nodeType === 1) {
        if (isBr(n)) { out.push('<w:r><w:br/></w:r>'); continue; }
        if (isBlock(n)) continue;
        var f = { b: fmt.b, i: fmt.i, u: fmt.u };
        var tag = n.tagName;
        if (tag === 'B' || tag === 'STRONG') f.b = 1;
        if (tag === 'I' || tag === 'EM') f.i = 1;
        if (tag === 'U') f.u = 1;
        var st = n.style;
        if (st) {
          if (/bold|[6-9]00/.test(st.fontWeight || '')) f.b = 1;
          if (/italic/.test(st.fontStyle || '')) f.i = 1;
          if (/underline/.test((st.textDecoration || '') + ' ' + (st.textDecorationLine || ''))) f.u = 1;
        }
        runs(n.childNodes, f, out);
      }
    }
  }

  function paragraph(nodes, p) {
    var out = [];
    runs(nodes, {}, out);
    var ppr = '';
    if (p.style) ppr += '<w:pStyle w:val="' + p.style + '"/>';
    if (p.numId) ppr += '<w:numPr><w:ilvl w:val="' + Math.min(p.lvl, 2) + '"/><w:numId w:val="' + p.numId + '"/></w:numPr>';
    if (p.align && ALIGN[p.align]) ppr += '<w:jc w:val="' + ALIGN[p.align] + '"/>';
    return '<w:p>' + (ppr ? '<w:pPr>' + ppr + '</w:pPr>' : '') + out.join('') + '</w:p>';
  }

  function hasText(nodes) {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.nodeType === 3 && n.nodeValue.replace(/\u00a0/g, ' ').trim()) return true;
      if (n.nodeType === 1 && (n.textContent || '').trim()) return true;
    }
    return false;
  }

  function walk(container, props, body, ctx) {
    var pending = [];
    function flush() {
      var hadBr = false;
      while (pending.length && (isBr(pending[pending.length - 1]) ||
             (pending[pending.length - 1].nodeType === 3 && !pending[pending.length - 1].nodeValue.trim()))) {
        if (isBr(pending.pop())) hadBr = true;
      }
      if (hasText(pending)) body.push(paragraph(pending, props));
      else if (hadBr) body.push(paragraph([], props));
      pending = [];
    }
    var kids = container.childNodes;
    for (var k = 0; k < kids.length; k++) {
      var n = kids[k];
      if (!isBlock(n)) { pending.push(n); continue; }
      flush();
      var tag = n.tagName;
      var p = { style: props.style, numId: props.numId, lvl: props.lvl, align: props.align };
      var a = n.style && n.style.textAlign;
      if (a) p.align = a;
      if (/^H1$/.test(tag)) { p.style = 'Heading1'; p.numId = null; }
      else if (/^H2$/.test(tag)) { p.style = 'Heading2'; p.numId = null; }
      else if (/^H[3-6]$/.test(tag)) { p.style = 'Heading3'; p.numId = null; }
      else if (tag === 'BLOCKQUOTE') p.style = 'Quote';
      if (tag === 'UL' || tag === 'OL') {
        var lvl = ctx.lvl + 1;
        p.numId = ctx.newList(tag === 'OL');
        p.lvl = lvl;
        walk(n, p, body, { lvl: lvl, newList: ctx.newList });
        continue;
      }
      walk(n, p, body, ctx);
    }
    flush();
  }

  function levels(ordered) {
    var fmts = ordered ? ['decimal', 'lowerLetter', 'lowerRoman'] : ['bullet', 'bullet', 'bullet'];
    var bullets = ['\u2022', '\u25E6', '\u25AA'];
    var xml = '';
    for (var i = 0; i < 3; i++) {
      xml += '<w:lvl w:ilvl="' + i + '"><w:start w:val="1"/><w:numFmt w:val="' + fmts[i] + '"/>' +
             '<w:lvlText w:val="' + (ordered ? '%' + (i + 1) + '.' : bullets[i]) + '"/><w:lvlJc w:val="left"/>' +
             '<w:pPr><w:ind w:left="' + (720 * (i + 1)) + '" w:hanging="360"/></w:pPr></w:lvl>';
    }
    return xml;
  }

  var W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
          'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  var HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  function style(id, name, ppr, rpr) {
    return '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' + name + '"/>' +
           '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
           '<w:pPr>' + ppr + '</w:pPr><w:rPr>' + rpr + '</w:rPr></w:style>';
  }

  var STYLES = HEAD + '<w:styles ' + W + '>' +
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia" w:eastAsia="Georgia"/>' +
    '<w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    style('Heading1', 'heading 1', '<w:keepNext/><w:spacing w:before="120" w:after="200"/><w:outlineLvl w:val="0"/>',
          '<w:b/><w:sz w:val="40"/><w:szCs w:val="40"/>') +
    style('Heading2', 'heading 2', '<w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="1"/>',
          '<w:b/><w:sz w:val="30"/><w:szCs w:val="30"/>') +
    style('Heading3', 'heading 3', '<w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="2"/>',
          '<w:b/><w:sz w:val="26"/><w:szCs w:val="26"/>') +
    style('Quote', 'Quote', '<w:ind w:left="720"/>', '<w:i/>') +
    '</w:styles>';

  function build(root) {
    var lists = [];
    function newList(ordered) { lists.push(ordered); return lists.length; }
    var body = [];
    walk(root, {}, body, { lvl: -1, newList: newList });
    if (!body.length) body.push('<w:p/>');

    var doc = HEAD + '<w:document ' + W + '><w:body>' + body.join('') +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>' +
      '</w:sectPr></w:body></w:document>';

    var numbering = HEAD + '<w:numbering ' + W + '>' +
      '<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>' + levels(false) + '</w:abstractNum>' +
      '<w:abstractNum w:abstractNumId="2"><w:multiLevelType w:val="hybridMultilevel"/>' + levels(true) + '</w:abstractNum>';
    for (var i = 0; i < lists.length; i++) {
      numbering += '<w:num w:numId="' + (i + 1) + '"><w:abstractNumId w:val="' + (lists[i] ? 2 : 1) + '"/>' +
        (lists[i] ? '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>' +
                    '<w:lvlOverride w:ilvl="1"><w:startOverride w:val="1"/></w:lvlOverride>' +
                    '<w:lvlOverride w:ilvl="2"><w:startOverride w:val="1"/></w:lvlOverride>' : '') +
        '</w:num>';
    }
    numbering += '</w:numbering>';

    var zip = new global.JSZip();
    zip.file('[Content_Types].xml', HEAD +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
      '</Types>');
    zip.file('_rels/.rels', HEAD +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>');
    zip.file('word/_rels/document.xml.rels', HEAD +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
      '</Relationships>');
    zip.file('word/document.xml', doc);
    zip.file('word/styles.xml', STYLES);
    zip.file('word/numbering.xml', numbering);
    return zip;
  }

  global.QuillDocx = {
    toBlob: function (root) {
      return build(root).generateAsync({
        type: 'blob',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        compression: 'DEFLATE'
      });
    },
    toBuffer: function (root) {
      return build(root).generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
