# -*- coding: utf-8 -*-
# Page breaks in saved files. No Mac code in here, so it can be tested
# anywhere. Must stay Python 2.7 compatible.
#
# Inside Quill a page break is one form feed character. How well the Mac
# turns that into a Word, RTF or OpenDocument page break isn't documented, so
# Quill doesn't leave it to the Mac: it puts a plain-letters marker where the
# break is, lets the Mac write the file, then swaps the marker for the real
# thing. Opening a file does the same the other way round.
from __future__ import unicode_literals

import io
import re
import zipfile
from xml.etree import ElementTree

MARK = "QuillPageBreakQzxjk"  # letters only, so every format writes it as is
KINDS = ("docx", "rtf", "odt")
INSIDE = {"docx": "word/document.xml", "odt": "content.xml"}


class Trouble(Exception):
    pass


def finish(kind, data, count):
    """A file the Mac wrote with `count` markers in it -> the same file with
    real page breaks. Raises if that can't be done exactly."""
    if kind == "rtf":
        mark = MARK.encode("ascii")
        if data.count(mark) != count:
            raise Trouble("markers in the RTF: %d, not %d" % (data.count(mark), count))
        return data.replace(mark, b"\\page ")
    xml = _read(kind, data)
    if xml.count(MARK) != count:
        raise Trouble("markers in the file: %d, not %d" % (xml.count(MARK), count))
    xml = _finish_docx(xml) if kind == "docx" else _finish_odt(xml, count)
    return _replace(kind, data, xml)


def mark(kind, data):
    """A file someone opens -> (the same file with markers, how many), or
    None when it has no page breaks."""
    if kind == "rtf":
        return _mark_rtf(data)
    xml = _read(kind, data)
    if MARK in xml:
        return None
    xml = _mark_docx(xml) if kind == "docx" else _mark_odt(xml)
    n = xml.count(MARK)
    return (_replace(kind, data, xml), n) if n else None


# ---------------------------------------------------------------- the zip

def _read(kind, data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return z.read(INSIDE[kind]).decode("utf-8")


def _replace(kind, data, xml):
    raw = xml.encode("utf-8")
    ElementTree.fromstring(raw)  # raises if we'd be writing a broken file
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as old:
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as new:
            for info in old.infolist():
                body = raw if info.filename == INSIDE[kind] else old.read(info.filename)
                z = zipfile.ZipInfo(info.filename, info.date_time)
                z.compress_type = info.compress_type
                z.external_attr = info.external_attr
                new.writestr(z, body)
    return out.getvalue()


# ---------------------------------------------------------------- Word

BR = re.compile("<w:br\\b[^>]*\\bw:type=[\"']page[\"'][^>]*?(?:/>|>\\s*</w:br>)")
PPR = re.compile("<w:pPr>(?:(?!</w:pPr>).)*</w:pPr>", re.S)
BEFORE = re.compile("<w:pageBreakBefore\\b(?![^>]*w:val=[\"'](?:0|false|off)[\"'])")


def _finish_docx(xml):
    return xml.replace(MARK, "</w:t><w:br w:type=\"page\"/><w:t xml:space=\"preserve\">")


def _mark_docx(xml):
    xml = BR.sub("<w:t>%s</w:t>" % MARK, xml)

    # paragraphs told to start on a new page, unless they start the document
    def before(m):
        ppr = m.group(0)
        if not BEFORE.search(ppr) or "<w:pPrChange" in ppr or \
                len(re.findall("<w:p[ >]", xml[:m.start()])) < 2:
            return ppr
        return ppr + "<w:r><w:t>%s</w:t></w:r>" % MARK

    return PPR.sub(before, xml) if "<w:pageBreakBefore" in xml else xml


# ---------------------------------------------------------------- RTF

# braces and backslashes that are text, page breaks, "start this paragraph on a
# new page", paragraph ends, and the braces around groups
RTF_WORD = re.compile(b"\\\\(?:[\\\\{}]|(pagebb|page|par|stylesheet)(?![a-zA-Z0-9-]) ?)|[{}]")


def _mark_rtf(data):
    token = MARK.encode("ascii")
    if token in data:
        return None
    # "styles" is how deep we are in the list of styles, which isn't text
    state = {"found": 0, "text": False, "depth": 0, "styles": None}

    def swap(m):
        all_of_it, word = m.group(0), m.group(1)
        if all_of_it == b"{":
            state["depth"] += 1
        elif all_of_it == b"}":
            if state["styles"] == state["depth"]:
                state["styles"] = None
            state["depth"] -= 1
        elif word == b"stylesheet":
            state["styles"] = state["depth"]
        elif state["styles"] is None:
            if word == b"par":
                state["text"] = True
            elif word == b"page" or (word == b"pagebb" and state["text"]):
                state["found"] += 1
                return b"{}" + token  # the {} keeps it apart from a code before it
        return all_of_it

    out = RTF_WORD.sub(swap, data)
    return (out, state["found"]) if state["found"] else None


# ---------------------------------------------------------------- OpenDocument
# Here a page break isn't a character: it's a paragraph style that says
# "start on a new page". So each paragraph with a marker gets a copy of its
# own style with that added.

ODT_PARA = re.compile("<text:(p|h)\\b([^>]*)>((?:<text:span\\b[^>]*>)*)" + MARK)
ODT_NAME = re.compile("\\btext:style-name=\"([^\"]*)\"")
ODT_STYLE = re.compile("<style:style\\b([^>]*?)(?:/>|>(.*?)</style:style>)", re.S)
ODT_END = re.compile("</office:automatic-styles>|<office:automatic-styles\\s*/>")
ODT_ANY = re.compile("<text:(p|h)\\b([^>]*?)(/?)>")


def _odt_attr(attrs, name):
    m = re.search("\\b%s=\"([^\"]*)\"" % name, attrs)
    return m.group(1) if m else None


def _finish_odt(xml, count):
    styles = {}
    for m in ODT_STYLE.finditer(xml):
        if _odt_attr(m.group(1), "style:family") == "paragraph":
            styles[_odt_attr(m.group(1), "style:name")] = (m.group(1), m.group(2) or "")
    made = {}

    def new_style(name):
        if name in made:
            return made[name][0]
        new = "QuillBreak%d" % (len(made) + 1)
        if name in styles:
            attrs, body = styles[name]
            attrs = re.sub("\\bstyle:name=\"[^\"]*\"", "style:name=\"%s\"" % new, attrs)
            attrs = re.sub("\\s*\\bstyle:display-name=\"[^\"]*\"", "", attrs)
        else:
            attrs, body = " style:name=\"%s\" style:family=\"paragraph\"" % new, ""
            if name:
                attrs += " style:parent-style-name=\"%s\"" % name
        body = re.sub("\\s*\\bfo:break-before=\"[^\"]*\"", "", body)
        if "<style:paragraph-properties" in body:
            body = body.replace("<style:paragraph-properties",
                                "<style:paragraph-properties fo:break-before=\"page\"", 1)
        else:
            body = "<style:paragraph-properties fo:break-before=\"page\"/>" + body
        made[name] = (new, "<style:style%s>%s</style:style>" % (attrs, body))
        return new

    def para(m):
        attrs = m.group(2)
        old = ODT_NAME.search(attrs)
        new = " text:style-name=\"%s\"" % new_style(old.group(1) if old else None)
        attrs = ODT_NAME.sub("", attrs).rstrip() + new
        return "<text:%s%s>%s" % (m.group(1), attrs, m.group(3))

    xml, n = ODT_PARA.subn(para, xml)
    if n != count or MARK in xml:
        raise Trouble("a page break wasn't at the start of a paragraph")
    extra = "".join(s for _, s in made.values())
    end = ODT_END.search(xml)
    if end is None:
        raise Trouble("nowhere to put the styles")
    if end.group(0).startswith("</"):
        return xml[:end.start()] + extra + xml[end.start():]
    return xml[:end.start()] + "<office:automatic-styles>" + extra + \
        "</office:automatic-styles>" + xml[end.end():]


def _mark_odt(xml):
    names = set()
    for m in ODT_STYLE.finditer(xml):
        if re.search("\\bfo:break-before=\"page\"", m.group(2) or ""):
            names.add(_odt_attr(m.group(1), "style:name"))
    if not names:
        return xml
    seen = []

    def para(m):
        first = not seen
        seen.append(1)
        name = ODT_NAME.search(m.group(2))
        if first or name is None or name.group(1) not in names:
            return m.group(0)
        if m.group(3):  # an empty paragraph
            return "<text:%s%s>%s</text:%s>" % (m.group(1), m.group(2), MARK, m.group(1))
        return m.group(0) + MARK

    return ODT_ANY.sub(para, xml)
