# -*- coding: utf-8 -*-
# Quill: a very simple word processor for macOS (10.9 and later).
# Runs on the Python + Cocoa bridge that ships with the Mac, so nothing
# needs installing.
from __future__ import print_function, unicode_literals

import os
import re
import sys

import objc
import AppKit
import Foundation
from AppKit import (NSApplication, NSApp, NSObject, NSWindow, NSScrollView,
                    NSTextView, NSMenu, NSMenuItem, NSFont, NSFontManager,
                    NSOpenPanel, NSSavePanel, NSAlert, NSTextField,
                    NSPopUpButton, NSImage, NSColor, NSView)
from Foundation import NSURL, NSData, NSBundle, NSMakeRange

try:
    import proofui  # the AI proofreader (needs the internet)
except Exception as e:  # never let it stop Quill from opening
    print("AI proofreader unavailable:", e)
    proofui = None

try:
    import wordcount  # the word count at the bottom of the window
except Exception as e:  # never let it stop Quill from opening
    print("Word count unavailable:", repr(e))
    wordcount = None

try:
    import pagebreaks  # page breaks in Word, RTF and OpenDocument files
except Exception as e:  # never let it stop Quill from opening
    print("Page breaks in files unavailable:", repr(e))
    pagebreaks = None

APP_NAME = "Quill"
HERE = os.path.dirname(os.path.abspath(__file__))

# Show "Quill" in the menu bar instead of "Python".
for _getter in ("infoDictionary", "localizedInfoDictionary"):
    try:
        getattr(NSBundle.mainBundle(), _getter)()["CFBundleName"] = APP_NAME
    except Exception:
        pass


def const(name, fallback):
    return getattr(AppKit, name, fallback)


DOC_TYPE_KEY = const("NSDocumentTypeDocumentAttribute", "DocumentType")
DOC_TYPE_OPTION = const("NSDocumentTypeDocumentOption", "DocumentType")
TYPE_DOCX = const("NSOfficeOpenXMLTextDocumentType", "NSOfficeOpenXML")
TYPE_DOC = const("NSDocFormatTextDocumentType", "NSDocFormat")
TYPE_RTF = const("NSRTFTextDocumentType", "NSRTF")
TYPE_TXT = const("NSPlainTextDocumentType", "NSPlainText")
TYPE_ODT = const("NSOpenDocumentTextDocumentType", "NSOpenDocument")

SAVE_FORMATS = [
    ("Word Document (.docx)", "docx", TYPE_DOCX),
    ("Rich Text (.rtf)", "rtf", TYPE_RTF),
    ("Plain Text (.txt)", "txt", TYPE_TXT),
    ("OpenDocument (.odt)", "odt", TYPE_ODT),
]
BREAK = "\f"  # what a page break is inside a document
BREAK_KINDS = {TYPE_DOCX: "docx", TYPE_RTF: "rtf", TYPE_ODT: "odt"}
EXT_TO_TYPE = {"docx": TYPE_DOCX, "doc": TYPE_DOC, "rtf": TYPE_RTF,
               "txt": TYPE_TXT, "md": TYPE_TXT, "odt": TYPE_ODT}
OPEN_TYPES = ["docx", "doc", "rtf", "txt", "md", "odt", "html", "htm"]

DEFAULT_FONT = NSFont.fontWithName_size_("Georgia", 12) or \
    NSFont.userFontOfSize_(12)

controllers = []


def alert(title, text, buttons=("OK",)):
    a = NSAlert.alloc().init()
    a.setMessageText_(title)
    a.setInformativeText_(text)
    for b in buttons:
        a.addButtonWithTitle_(b)
    return a.runModal() - 1000  # 0 = first button


# ---------------------------------------------------------------- windows

PAGE_SIZES = [  # (menu title, width, height) in points
    ("A4", 595.0, 842.0),
    ("A5", 420.0, 595.0),
    ("US Letter", 612.0, 792.0),
    ("US Legal", 612.0, 1008.0),
]
NO_PAGES = "none"
PAGE_MARGIN = 72.0     # one inch, like Word and Pages
PAGE_GAP = 24.0        # grey space between pages
TOOLBAR_H = 36.0
HOVER_ZONE = 14.0      # how close to the top the pointer must be
FOOTER_H = 22.0        # the strip under the page that holds the word count


def page_size(name):
    for title, w, h in PAGE_SIZES:
        if title == name:
            return w, h
    return PAGE_SIZES[0][1], PAGE_SIZES[0][2]


def default_page_format():
    v = AppKit.NSUserDefaults.standardUserDefaults().stringForKey_("pageFormat")
    if v == NO_PAGES or v in [p[0] for p in PAGE_SIZES]:
        return v
    return "A4"


def line_icon(kind):
    """Small template images for the alignment buttons."""
    img = NSImage.alloc().initWithSize_((16, 14))
    img.lockFocus()
    NSColor.blackColor().set()
    widths = [16, 10, 16, 10] if kind != "justify" else [16, 16, 16, 16]
    for i, w in enumerate(widths):
        if kind in ("left", "justify"):
            x = 0
        elif kind == "center":
            x = (16 - w) / 2.0
        else:
            x = 16 - w
        AppKit.NSBezierPath.fillRect_(((x, 12 - i * 3.7), (w, 1.6)))
    img.unlockFocus()
    img.setTemplate_(True)
    return img


def page_rect(desk, i):
    x = max(PAGE_GAP, (desk.bounds().size.width - desk.pageW) / 2.0)
    y = PAGE_GAP + i * (desk.pageH + PAGE_GAP)
    return ((x, y), (desk.pageW, desk.pageH))


class PageDeskView(NSView):
    """Grey desk with white sheets of paper; the text views sit on the sheets."""

    def initWithFrame_(self, frame):
        self = super(PageDeskView, self).initWithFrame_(frame)
        if self is None:
            return None
        self.pageW, self.pageH = page_size("A4")
        self.count = 0
        return self

    def isFlipped(self):
        return True

    def drawRect_(self, rect):
        NSColor.colorWithCalibratedWhite_alpha_(0.86, 1.0).set()
        AppKit.NSRectFill(rect)
        shadow = AppKit.NSShadow.alloc().init()
        shadow.setShadowOffset_((0, -1.5))
        shadow.setShadowBlurRadius_(5)
        shadow.setShadowColor_(NSColor.colorWithCalibratedWhite_alpha_(0, 0.25))
        AppKit.NSGraphicsContext.saveGraphicsState()
        shadow.set()
        NSColor.whiteColor().set()
        for i in range(self.count):
            AppKit.NSRectFill(page_rect(self, i))
        AppKit.NSGraphicsContext.restoreGraphicsState()


class PrintPagesView(NSView):
    """The pages of a document with page breaks, one under the other, each
    exactly as tall as the printed page, so the printer starts a new sheet
    where Quill does."""

    def isFlipped(self):
        return True

    def drawRect_(self, rect):
        lm, h = self.pageLayout, self.pageH
        for i, tc in enumerate(lm.textContainers()):
            top = i * h
            if top + h <= rect.origin.y or top >= rect.origin.y + rect.size.height:
                continue
            g = lm.glyphRangeForTextContainer_(tc)
            if g.length:
                lm.drawBackgroundForGlyphRange_atPoint_(g, (0, top))
                lm.drawGlyphsForGlyphRange_atPoint_(g, (0, top))


def print_pages(text, w, h):
    """A view with text laid out on w x h pages, or None if it won't fit."""
    st = AppKit.NSTextStorage.alloc().init()
    lm = AppKit.NSLayoutManager.alloc().init()
    st.addLayoutManager_(lm)
    st.setAttributedString_(text)
    total = lm.numberOfGlyphs()
    pages = 0
    while True:
        tc = AppKit.NSTextContainer.alloc().initWithContainerSize_((w, h))
        lm.addTextContainer_(tc)
        pages += 1
        g = lm.glyphRangeForTextContainer_(tc)
        if g.location + g.length >= total:
            break
        if g.length == 0 or pages >= 5000:
            return None  # a picture taller than the page, for instance
    view = PrintPagesView.alloc().initWithFrame_(((0, 0), (w, h * pages)))
    view.pageStorage, view.pageLayout, view.pageH = st, lm, h
    return view


class QuillTextView(NSTextView):
    """A text view that tells the proofreader about every click, so a click
    on a violet underline opens its suggestion every time."""

    def acceptsFirstMouse_(self, event):
        return True  # one click works even when the window was in the back

    def mouseDown_(self, event):
        super(QuillTextView, self).mouseDown_(event)  # returns once the click is over
        owner = self.delegate()
        proof = getattr(owner, "proof", None) if owner is not None else None
        if proof is not None:
            try:
                proof.clickedAt_((self, event))
            except Exception:
                pass


class DocController(NSObject):

    def initWithTitle_(self, title):
        self = super(DocController, self).init()
        if self is None:
            return None
        self.path = None
        self.formatPopup = None
        self.savePanel = None
        self.pageFormat = default_page_format()
        self.toolbarShown = False
        self.textViews = []
        self.layoutManager = None
        self.desk = None
        self.pagesPending = False
        self.proof = None
        self.aiButton = None
        self.footerH = 0.0  # stays 0 if the word count can't be shown
        self.wordLabel = None
        self.wordCounter = None

        style = 1 | 2 | 4 | 8  # titled, closable, miniaturizable, resizable
        win = NSWindow.alloc().initWithContentRect_styleMask_backing_defer_(
            ((0, 0), (820, 860)), style, 2, False)
        win.setReleasedWhenClosed_(False)
        win.setMinSize_((420, 300))
        win.setTitle_(title)
        win.setDelegate_(self)
        win.setAcceptsMouseMovedEvents_(True)
        win.center()
        if controllers:
            top = controllers[-1].window.frame()
            win.setFrameTopLeftPoint_((top.origin.x + 24,
                                       top.origin.y + top.size.height - 24))
        self.window = win

        content = win.contentView()
        scroll = NSScrollView.alloc().initWithFrame_(content.bounds())
        scroll.setHasVerticalScroller_(True)
        scroll.setHasHorizontalScroller_(True)
        scroll.setAutohidesScrollers_(True)
        scroll.setAutoresizingMask_(2 | 16)
        scroll.setHasHorizontalRuler_(True)
        scroll.setRulersVisible_(False)
        content.addSubview_(scroll)
        self.scroll = scroll
        self.buildWordCount()
        try:
            scroll.setAllowsMagnification_(True)  # pinch to zoom too
            scroll.setMinMagnification_(0.5)
            scroll.setMaxMagnification_(3.0)
        except Exception:
            pass

        self.storage = AppKit.NSTextStorage.alloc().init()
        if proofui is not None:
            self.proof = proofui.ProofReader.alloc().initWithController_(self)
        self.buildToolbar()
        self.buildTextViews()
        if self.proof is not None:
            self.proof.updateButton()

        area = AppKit.NSTrackingArea.alloc().initWithRect_options_owner_userInfo_(
            ((0, 0), (0, 0)), 0x02 | 0x20 | 0x200, self, None)
        content.addTrackingArea_(area)
        return self

    # ---- the word count at the bottom
    # An extra, so every step is guarded: if anything here fails, the count
    # goes away and writing, saving and the proofreader carry on as before.
    def buildWordCount(self):
        if wordcount is None:
            return
        try:
            b = self.window.contentView().bounds()
            f = NSTextField.alloc().initWithFrame_(
                ((0, 4), (b.size.width, FOOTER_H - 7)))
            f.setEditable_(False)
            f.setSelectable_(False)
            f.setBordered_(False)
            f.setBezeled_(False)
            f.setDrawsBackground_(False)
            f.setFont_(NSFont.systemFontOfSize_(11))
            f.setTextColor_(NSColor.colorWithCalibratedWhite_alpha_(0.45, 1.0))
            f.setAlignment_(const("NSCenterTextAlignment", 2))
            f.setAutoresizingMask_(2 | 32)  # width sizable, stays at the bottom
            f.setStringValue_(wordcount.describe(0))
            self.window.contentView().addSubview_(f)
            self.scroll.setFrame_(((0, FOOTER_H),
                                   (b.size.width, b.size.height - FOOTER_H)))
            self.wordCounter = wordcount.WordCounter()
            self.wordLabel = f
            self.footerH = FOOTER_H
        except Exception as e:
            print("Word count unavailable:", repr(e))

    def wordsChanged(self):
        """Count again once the typing pauses, never on every key."""
        if self.wordLabel is None:
            return
        try:
            NSObject.cancelPreviousPerformRequestsWithTarget_selector_object_(
                self, "countWords:", None)
            self.performSelector_withObject_afterDelay_("countWords:", None, 0.4)
        except Exception as e:
            print("Word count problem:", repr(e))

    def countWords_(self, ignored):
        if self.wordLabel is None:
            return
        try:
            n = self.wordCounter.count(self.storage.string())
            self.wordLabel.setStringValue_(wordcount.describe(n))
        except Exception as e:
            print("Word count problem:", repr(e))
            self.wordLabel.setStringValue_("")  # better no count than a wrong one

    def stopWordCount(self):
        if self.wordLabel is None:
            return
        try:
            NSObject.cancelPreviousPerformRequestsWithTarget_selector_object_(
                self, "countWords:", None)
        except Exception as e:
            print("Word count problem:", repr(e))

    # ---- the toolbar that appears at the top
    def buildToolbar(self):
        content = self.window.contentView()
        b = content.bounds()
        try:
            bar = AppKit.NSVisualEffectView.alloc().initWithFrame_(
                ((0, b.size.height - TOOLBAR_H), (b.size.width, TOOLBAR_H)))
            bar.setWantsLayer_(True)
            bar.setBlendingMode_(1)  # within window
        except Exception:
            bar = NSView.alloc().initWithFrame_(
                ((0, b.size.height - TOOLBAR_H), (b.size.width, TOOLBAR_H)))
        bar.setAutoresizingMask_(2 | 8)  # width sizable, stays at the top
        bar.setHidden_(True)
        fm = NSFontManager.sharedFontManager()
        x = [10.0]

        def button(title, action, target=None, tag=0, width=None, image=None, attrs=None):
            w = width or 30
            btn = AppKit.NSButton.alloc().initWithFrame_(((x[0], 6), (w, 24)))
            btn.setBezelStyle_(11)  # textured rounded, the usual toolbar look
            btn.setRefusesFirstResponder_(True)
            if image is not None:
                btn.setImage_(image)
                btn.setTitle_("")
            elif attrs is not None:
                btn.setAttributedTitle_(
                    Foundation.NSAttributedString.alloc().initWithString_attributes_(title, attrs))
            else:
                btn.setTitle_(title)
            btn.setTarget_(target)
            btn.setAction_(action)
            btn.setTag_(tag)
            bar.addSubview_(btn)
            x[0] += w + 4
            return btn

        def gap():
            x[0] += 10

        sys_font = NSFont.systemFontOfSize_(13)
        serif = NSFont.fontWithName_size_("Georgia", 13) or sys_font
        serif_bold = fm.convertFont_toHaveTrait_(serif, 2)
        button("Normal", "applyStyle:", self, tag=0, width=64,
               attrs={AppKit.NSFontAttributeName: serif})
        button("Title", "applyStyle:", self, tag=1, width=52,
               attrs={AppKit.NSFontAttributeName: fm.convertFont_toSize_(serif_bold, 14)})
        button("Heading", "applyStyle:", self, tag=2, width=72,
               attrs={AppKit.NSFontAttributeName: fm.convertFont_toHaveTrait_(serif_bold, 1)})
        gap()
        button("Fonts", "orderFrontFontPanel:", fm, width=64)
        button("Colors", "orderFrontColorPanel:", NSApplication.sharedApplication(), width=64)
        gap()
        button("B", "addFontTrait:", fm, tag=2,
               attrs={AppKit.NSFontAttributeName: NSFont.boldSystemFontOfSize_(13)})
        italic = fm.convertFont_toHaveTrait_(NSFont.fontWithName_size_("Georgia", 14) or sys_font, 1)
        button("I", "addFontTrait:", fm, tag=1, attrs={AppKit.NSFontAttributeName: italic})
        button("U", "underline:", None,
               attrs={AppKit.NSFontAttributeName: sys_font, AppKit.NSUnderlineStyleAttributeName: 1})
        gap()
        button("", "alignLeft:", None, image=line_icon("left"))
        button("", "alignCenter:", None, image=line_icon("center"))
        button("", "alignRight:", None, image=line_icon("right"))
        button("", "alignJustified:", None, image=line_icon("justify"))
        if self.proof is not None:
            gap()
            self.aiButton = button("AI Proofread", "showAIMenu:", self, width=170)
        content.addSubview_positioned_relativeTo_(bar, 1, None)  # above the text
        self.toolbar = bar

    def setToolbarShown_(self, shown):
        if shown == self.toolbarShown:
            return
        self.toolbarShown = shown
        b = self.window.contentView().bounds()
        top = TOOLBAR_H if shown else 0
        self.toolbar.setFrame_(((0, b.size.height - TOOLBAR_H), (b.size.width, TOOLBAR_H)))
        self.toolbar.setHidden_(not shown)
        self.scroll.setFrame_(((0, self.footerH),
                               (b.size.width, b.size.height - top - self.footerH)))
        self.scroll.setRulersVisible_(shown)

    # El Capitan insists that whoever watches the mouse also answers these
    def mouseEntered_(self, event):
        pass

    def mouseExited_(self, event):
        pass

    def mouseMoved_(self, event):
        if getattr(self, "menuOpen", False):
            return  # keep the toolbar (and the AI button) up while its menu is open
        content = self.window.contentView()
        p = content.convertPoint_fromView_(event.locationInWindow(), None)
        h = content.bounds().size.height
        if not self.toolbarShown:
            if p.y >= h - HOVER_ZONE:
                self.setToolbarShown_(True)
        else:
            clip = self.scroll.contentView()
            q = clip.convertPoint_fromView_(event.locationInWindow(), None)
            if AppKit.NSPointInRect(q, clip.bounds()):
                self.setToolbarShown_(False)

    # ---- text views: one long sheet, or real pages
    def configureTextView_(self, tv):
        tv.setRichText_(True)
        tv.setImportsGraphics_(True)
        tv.setAllowsUndo_(True)
        tv.setUsesFontPanel_(True)
        tv.setUsesRuler_(True)
        try:
            tv.setUsesFindBar_(True)
            tv.setIncrementalSearchingEnabled_(True)
        except Exception:
            pass
        tv.setContinuousSpellCheckingEnabled_(True)
        tv.setBackgroundColor_(NSColor.whiteColor())
        tv.setDrawsBackground_(True)
        tv.setTypingAttributes_({AppKit.NSFontAttributeName: DEFAULT_FONT})
        tv.setDelegate_(self)

    def buildTextViews(self):
        if self.pageFormat == NO_PAGES and self.hasBreaks():
            # On one endless sheet there is no next page for the text after a
            # break to go to, and it could vanish from view.
            self.pageFormat = PAGE_SIZES[0][0]
        selection = self.textViews[0].selectedRange() if self.textViews else None
        hadFocus = any(self.window.firstResponder() == t for t in self.textViews)
        if self.layoutManager is not None:
            self.layoutManager.setDelegate_(None)
            self.storage.removeLayoutManager_(self.layoutManager)
        for t in self.textViews:
            t.removeFromSuperview()
        self.textViews = []

        lm = AppKit.NSLayoutManager.alloc().init()
        self.storage.addLayoutManager_(lm)
        self.layoutManager = lm
        size = self.scroll.contentSize()

        if self.pageFormat == NO_PAGES:
            self.desk = None
            tc = AppKit.NSTextContainer.alloc().initWithContainerSize_((size.width, 1e7))
            tc.setWidthTracksTextView_(True)
            lm.addTextContainer_(tc)
            tv = QuillTextView.alloc().initWithFrame_textContainer_(
                ((0, 0), (size.width, size.height)), tc)
            tv.setMinSize_((0, size.height))
            tv.setMaxSize_((1e7, 1e7))
            tv.setVerticallyResizable_(True)
            tv.setHorizontallyResizable_(False)
            tv.setAutoresizingMask_(2)
            tv.setTextContainerInset_((48, 36))
            self.configureTextView_(tv)
            self.textViews.append(tv)
            self.scroll.setDocumentView_(tv)
            self.scroll.setBackgroundColor_(NSColor.whiteColor())
        else:
            desk = PageDeskView.alloc().initWithFrame_(((0, 0), (size.width, size.height)))
            desk.pageW, desk.pageH = page_size(self.pageFormat)
            self.desk = desk
            self.scroll.setDocumentView_(desk)
            self.scroll.setBackgroundColor_(NSColor.colorWithCalibratedWhite_alpha_(0.86, 1.0))
            lm.setDelegate_(self)
            self.addPage()
            self.fitDesk()
            self.adjustPages_(None)

        if selection is not None:
            end = self.storage.length()
            loc = min(selection.location, end)
            self.textViews[0].setSelectedRange_(NSMakeRange(loc, min(selection.length, end - loc)))
        if hadFocus or selection is None:
            self.window.makeFirstResponder_(self.textViews[0])
        self.textViews[0].scrollRangeToVisible_(self.textViews[0].selectedRange())
        if self.proof is not None:
            self.proof.closeBubble()
            self.proof.refreshMarks()

    def addPage(self):
        desk = self.desk
        i = len(self.textViews)
        w = desk.pageW - 2 * PAGE_MARGIN
        h = desk.pageH - 2 * PAGE_MARGIN
        tc = AppKit.NSTextContainer.alloc().initWithContainerSize_((w, h))
        tc.setWidthTracksTextView_(False)
        tc.setHeightTracksTextView_(False)
        self.layoutManager.addTextContainer_(tc)
        tv = QuillTextView.alloc().initWithFrame_textContainer_(((0, 0), (w, h)), tc)
        tv.setHorizontallyResizable_(False)
        tv.setVerticallyResizable_(False)
        self.configureTextView_(tv)
        desk.addSubview_(tv)
        self.textViews.append(tv)
        desk.count = len(self.textViews)
        self.fitDesk()

    def removeLastPage(self):
        if len(self.textViews) <= 1:
            return
        tv = self.textViews.pop()
        n = len(self.layoutManager.textContainers())
        self.layoutManager.removeTextContainerAtIndex_(n - 1)
        tv.removeFromSuperview()
        self.desk.count = len(self.textViews)
        self.fitDesk()

    def fitDesk(self):
        """Size the grey desk to hold every page, and centre the pages."""
        desk = self.desk
        if desk is None:
            return
        clip = self.scroll.contentView().bounds().size
        width = max(clip.width, desk.pageW + 2 * PAGE_GAP)
        height = max(clip.height, PAGE_GAP + desk.count * (desk.pageH + PAGE_GAP))
        desk.setFrameSize_((width, height))
        for i, tv in enumerate(self.textViews):
            (px, py), _ = page_rect(desk, i)
            tv.setFrameOrigin_((px + PAGE_MARGIN, py + PAGE_MARGIN))
        desk.setNeedsDisplay_(True)

    def layoutManager_didCompleteLayoutForTextContainer_atEnd_(self, lm, tc, atEnd):
        # Never change pages in the middle of layout: do it right after.
        if self.desk is not None and not self.pagesPending:
            self.pagesPending = True
            self.performSelector_withObject_afterDelay_("adjustPages:", None, 0.0)

    def adjustPages_(self, ignored):
        self.pagesPending = True
        try:
            self.fitPagesToText()
        finally:
            self.pagesPending = False

    def fitPagesToText(self):
        lm = self.layoutManager
        if self.desk is None or lm is None:
            return
        total = lm.numberOfGlyphs()
        # a break at the very end still gets its new page, ready to type on
        n = self.storage.length()
        open_end = n > 0 and char_at(self.storage, n - 1) == BREAK
        for _ in range(2000):  # safety limit
            last = lm.textContainers()[-1]
            r = lm.glyphRangeForTextContainer_(last)
            if r.location + r.length >= total and not (open_end and r.length):
                break
            if r.length == 0 and len(self.textViews) > 1:
                break  # something too big to fit on a page; don't loop
            self.addPage()
        while len(self.textViews) > 1:
            containers = lm.textContainers()
            r = lm.glyphRangeForTextContainer_(containers[-1])
            prev = lm.glyphRangeForTextContainer_(containers[-2])
            if r.length == 0 and prev.location + prev.length >= total \
                    and not (open_end and prev.length):
                self.removeLastPage()
            else:
                break

    def windowDidResize_(self, note):
        if self.toolbarShown:
            b = self.window.contentView().bounds()
            self.scroll.setFrame_(((0, self.footerH),
                                   (b.size.width, b.size.height - TOOLBAR_H - self.footerH)))
        self.fitDesk()

    # ---- preset styles: Normal, Title, Heading (like the iPhone app)
    def currentTextView(self):
        fr = self.window.firstResponder()
        for t in self.textViews:
            if fr == t:
                return t
        return self.textViews[0]

    def applyStyle_(self, sender):
        tag = sender.tag()
        fm = NSFontManager.sharedFontManager()
        base = DEFAULT_FONT
        if tag == 1:
            font = fm.convertFont_toSize_(fm.convertFont_toHaveTrait_(base, 2), 24)
            before, after = 4.0, 14.0
        elif tag == 2:
            font = fm.convertFont_toSize_(fm.convertFont_toHaveTrait_(base, 2), 16)
            before, after = 14.0, 4.0
        else:
            font = base
            before, after = 0.0, 6.0
        tv = self.currentTextView()
        st = self.storage
        rng = st.string().paragraphRangeForRange_(tv.selectedRange())
        para = None
        if st.length():
            existing = st.attribute_atIndex_effectiveRange_(
                AppKit.NSParagraphStyleAttributeName, min(rng.location, st.length() - 1), None)
            existing = existing[0] if isinstance(existing, tuple) else existing
            if existing is not None:
                para = existing.mutableCopy()
        if para is None:
            para = AppKit.NSMutableParagraphStyle.alloc().init()
        para.setParagraphSpacingBefore_(before)
        para.setParagraphSpacing_(after)
        attrs = {AppKit.NSFontAttributeName: font,
                 AppKit.NSParagraphStyleAttributeName: para}
        if rng.length and tv.shouldChangeTextInRange_replacementString_(rng, None):
            st.beginEditing()
            st.addAttributes_range_(attrs, rng)
            st.endEditing()
            tv.didChangeText()
        typing = dict(tv.typingAttributes())
        typing.update(attrs)
        tv.setTypingAttributes_(typing)
        self.window.makeFirstResponder_(tv)

    # ---- page breaks
    def hasBreaks(self):
        return BREAK in self.storage.string()

    def insertPageBreak_(self, sender):
        try:
            self.putPageBreak()
        except Exception as e:
            print("Page break problem:", repr(e))
            AppKit.NSBeep()

    def putPageBreak(self):
        if self.desk is None:  # No Page View: switch this document to pages
            self.pageFormat = PAGE_SIZES[0][0]
            self.buildTextViews()
        tv = self.currentTextView()
        st = self.storage
        sel = tv.selectedRange()
        loc, length = sel.location, sel.length
        # The break always starts a paragraph of its own, so making the next
        # line a heading doesn't touch the last paragraph of the old page.
        fresh = loc == 0 or char_at(st, loc - 1) in "\n\r\u2029" + BREAK
        if not fresh and not length and loc < st.length() and char_at(st, loc) == "\n":
            loc += 1  # at the end of a paragraph: break before the next one
            fresh = True
        text = BREAK if fresh else "\n" + BREAK
        after = loc + length
        if after < st.length() and char_at(st, after) != "\n":
            attrs = attrs_at(st, after)
        else:
            attrs = dict(tv.typingAttributes())
        rng = NSMakeRange(loc, length)
        if not tv.shouldChangeTextInRange_replacementString_(rng, text):
            return
        st.beginEditing()
        st.replaceCharactersInRange_withAttributedString_(
            rng, Foundation.NSAttributedString.alloc().initWithString_attributes_(text, attrs))
        st.endEditing()
        tv.didChangeText()
        self.adjustPages_(None)
        self.showTopOfPageAt_(loc + len(text))
        self.currentTextView().setTypingAttributes_(attrs)

    def showTopOfPageAt_(self, loc):
        """Put the cursor at loc, the first place on a page, and show it."""
        tv = self.textViews[-1]
        if loc < self.storage.length():
            lm = self.layoutManager
            g = lm.glyphRangeForCharacterRange_actualCharacterRange_(NSMakeRange(loc, 1), None)
            g = g[0] if isinstance(g, tuple) else g
            tc = lm.textContainerForGlyphAtIndex_effectiveRange_(g.location, None)
            tc = tc[0] if isinstance(tc, tuple) else tc
            for t in self.textViews:
                if t.textContainer() == tc:
                    tv = t
        self.window.makeFirstResponder_(tv)
        tv.setSelectedRange_(NSMakeRange(loc, 0))
        tv.scrollRectToVisible_(((0, 0), (10, 40)))

    def showPages_(self, ignored):
        """A page break was pasted into No Page View: switch to pages."""
        try:
            if self.desk is None and self.hasBreaks():
                self.buildTextViews()
        except Exception as e:
            print("Page break problem:", repr(e))

    # ---- page format menu
    def setPageFormat_(self, sender):
        fmt = sender.representedObject()
        if fmt == self.pageFormat:
            return
        if fmt == NO_PAGES and self.hasBreaks():
            alert("This document has page breaks",
                  "Page breaks need pages to show on, so this document stays "
                  "in page view. Delete its page breaks to use No Page View.")
            return
        self.pageFormat = fmt
        AppKit.NSUserDefaults.standardUserDefaults().setObject_forKey_(fmt, "pageFormat")
        self.buildTextViews()

    def validateMenuItem_(self, mi):
        if mi.action() == "setPageFormat:":
            mi.setState_(1 if mi.representedObject() == self.pageFormat else 0)
        if mi.action() == "zoomTo:":
            try:
                cur = int(round(self.scroll.magnification() * 100))
            except Exception:
                cur = 100
            mi.setState_(1 if mi.tag() == cur else 0)
        if mi.action() == "toggleAIProof:":
            mi.setState_(1 if proofui is not None and proofui.auto_on() else 0)
            return self.proof is not None
        if mi.action() in ("proofreadDocument:", "setUpAIKey:"):
            return self.proof is not None
        if mi.action() == "nextAISuggestion:":
            return self.proof is not None and bool(self.proof.marks)
        return True

    # ---- AI proofreader
    def showAIMenu_(self, sender):
        if self.proof is None:
            return
        m = NSMenu.alloc().initWithTitle_("AI")
        m.setAutoenablesItems_(False)
        on = proofui.auto_on()
        for title, action, state in (
                ("Check Sentences as I Type", "toggleAIProof:", 1 if on else 0),
                ("Proofread Whole Document", "proofreadDocument:", 0),
                ("Next Suggestion", "nextAISuggestion:", 0),
                (None, None, 0),
                ("Set Up Free AI Key\u2026", "setUpAIKey:", 0)):
            if title is None:
                m.addItem_(NSMenuItem.separatorItem())
                continue
            mi = m.addItemWithTitle_action_keyEquivalent_(title, action, "")
            mi.setTarget_(self)
            mi.setState_(state)
            if action == "nextAISuggestion:":
                mi.setEnabled_(bool(self.proof.marks))
        # Open the menu from the window itself, just under the button. Opening
        # it from the button could leave an invisible menu holding every click
        # when the hover toolbar hid the button, so the text seemed frozen.
        self.proof.closeBubble()
        content = self.window.contentView()
        f = sender.convertRect_toView_(sender.bounds(), content)
        below = (f.origin.x, f.origin.y - 4)  # the content view counts up from the bottom
        self.menuOpen = True
        try:
            m.popUpMenuPositioningItem_atLocation_inView_(None, below, content)
        finally:
            self.menuOpen = False

    def toggleAIProof_(self, sender):
        if self.proof is not None:
            self.proof.toggleAuto()
            for c in controllers:
                if c.proof is not None:
                    c.proof.updateButton()

    def proofreadDocument_(self, sender):
        if self.proof is not None:
            self.proof.proofreadAll()

    def nextAISuggestion_(self, sender):
        if self.proof is not None:
            self.proof.showNext()

    def setUpAIKey_(self, sender):
        if self.proof is not None:
            self.proof.setUpKey()

    # ---- printing at the chosen paper size
    def printDocument_(self, sender):
        w, h = page_size(self.pageFormat if self.pageFormat != NO_PAGES else "A4")
        info = AppKit.NSPrintInfo.sharedPrintInfo().copy()
        info.setPaperSize_((w, h))
        for side in ("Top", "Bottom", "Left", "Right"):
            getattr(info, "set%sMargin_" % side)(PAGE_MARGIN)
        info.setHorizontalPagination_(1)  # fit to width
        info.setVerticallyCentered_(False)
        if self.hasBreaks():
            tv = print_pages(self.storage, w - 2 * PAGE_MARGIN, h - 2 * PAGE_MARGIN)
            if tv is None:
                alert("Couldn't print this document",
                      "Something in it, such as a picture, is too big for one page.")
                return
        else:
            tv = NSTextView.alloc().initWithFrame_(((0, 0), (w - 2 * PAGE_MARGIN, 100)))
            tv.textStorage().setAttributedString_(self.storage)
            tv.setHorizontallyResizable_(False)
            tv.setVerticallyResizable_(True)
            tv.layoutManager().ensureLayoutForTextContainer_(tv.textContainer())
            tv.sizeToFit()
        op = AppKit.NSPrintOperation.printOperationWithView_printInfo_(tv, info)
        op.runOperation()

    # ---- basics
    # ---- zoom
    def setZoom_(self, z):
        try:
            self.scroll.setMagnification_(z)
        except Exception:
            return
        AppKit.NSUserDefaults.standardUserDefaults().setDouble_forKey_(z, "zoom")
        self.fitDesk()

    def zoomTo_(self, sender):
        self.setZoom_(sender.tag() / 100.0)

    def zoomIn_(self, sender):
        self.setZoom_(min(3.0, round(self.scroll.magnification() / 0.25 + 1) * 0.25))

    def zoomOut_(self, sender):
        self.setZoom_(max(0.5, round(self.scroll.magnification() / 0.25 - 1) * 0.25))

    def show(self):
        z = AppKit.NSUserDefaults.standardUserDefaults().doubleForKey_("zoom") or 1.25
        self.setZoom_(z)
        controllers.append(self)
        self.window.makeKeyAndOrderFront_(None)
        self.window.makeFirstResponder_(self.textViews[0])

    def isBlank(self):
        return (self.path is None and not self.window.isDocumentEdited()
                and self.storage.length() == 0)

    def setContent_(self, attributed):
        self.storage.setAttributedString_(attributed)
        if self.desk is None and self.hasBreaks():
            self.buildTextViews()
        if self.desk is not None:
            self.adjustPages_(None)
        if self.proof is not None:
            self.proof.documentLoaded()
        self.countWords_(None)
        tv = self.textViews[0]
        tv.setSelectedRange_(NSMakeRange(0, 0))
        tv.scrollRangeToVisible_(NSMakeRange(0, 0))
        tv.undoManager().removeAllActions()

    def setPath_(self, path):
        self.path = path
        self.window.setTitleWithRepresentedFilename_(path)

    def markEdited_(self, edited):
        self.window.setDocumentEdited_(edited)

    # text view delegate
    def textDidChange_(self, note):
        self.markEdited_(True)
        if self.proof is not None:
            self.proof.textChanged()
        self.wordsChanged()
        if self.desk is None and self.hasBreaks():
            self.performSelector_withObject_afterDelay_("showPages:", None, 0.0)

    def textViewDidChangeSelection_(self, note):
        if self.proof is not None:
            self.proof.clickedIn_(note.object())

    # ---- saving
    def saveDocument_(self, sender):
        if self.path is None:
            self.saveDocumentAs_(sender)
        else:
            self.writeTo_(self.path)

    def saveDocumentAs_(self, sender):
        panel = NSSavePanel.savePanel()
        popup = NSPopUpButton.alloc().initWithFrame_pullsDown_(
            ((0, 0), (240, 26)), False)
        for label, ext, t in SAVE_FORMATS:
            popup.addItemWithTitle_(label)
        start = 0
        if self.path:
            ext = os.path.splitext(self.path)[1].lower().lstrip(".")
            for i, f in enumerate(SAVE_FORMATS):
                if f[1] == ext:
                    start = i
        popup.selectItemAtIndex_(start)
        popup.setTarget_(self)
        popup.setAction_("formatChanged:")
        panel.setAccessoryView_(popup)
        self.formatPopup = popup
        self.savePanel = panel
        panel.setAllowedFileTypes_([SAVE_FORMATS[start][1]])
        panel.setCanSelectHiddenExtension_(True)
        if self.path:
            panel.setDirectoryURL_(NSURL.fileURLWithPath_(os.path.dirname(self.path)))
            base = os.path.splitext(os.path.basename(self.path))[0]
        else:
            base = self.window.title()
        panel.setNameFieldStringValue_(base)
        if panel.runModal() == 1:
            self.writeTo_(panel.URL().path())
        self.formatPopup = None
        self.savePanel = None

    def formatChanged_(self, sender):
        ext = SAVE_FORMATS[sender.indexOfSelectedItem()][1]
        if self.savePanel is not None:
            self.savePanel.setAllowedFileTypes_([ext])

    def writeTo_(self, path):
        ext = os.path.splitext(path)[1].lower().lstrip(".")
        doctype = EXT_TO_TYPE.get(ext, TYPE_DOCX)
        if doctype == TYPE_DOC:
            doctype = TYPE_DOCX
            path = os.path.splitext(path)[0] + ".docx"
        storage = self.storage
        data, breaks_kept = None, True
        if doctype in BREAK_KINDS and self.hasBreaks():
            try:
                data = data_with_breaks(storage, doctype)
            except Exception as e:
                print("Page breaks not saved:", repr(e))
                breaks_kept = False  # save the usual way, and say so below
        if data is None:
            data = file_data(storage, doctype)
        if data is None or not data.writeToFile_atomically_(path, True):
            alert("Couldn't save", "Quill wasn't able to save to\n" + path)
            return False
        self.setPath_(path)
        self.markEdited_(False)
        if not breaks_kept:
            alert("Saved, but check the page breaks",
                  "All your text is saved. Quill couldn't be sure that the page "
                  "breaks were saved in this file, so look for them when you "
                  "open it again.")
        return True

    # ---- closing
    def confirmClose(self):
        """True if it's fine to close this window."""
        if not self.window.isDocumentEdited():
            return True
        self.window.makeKeyAndOrderFront_(None)
        choice = alert('Save changes to "%s"?' % self.window.title(),
                       "Your changes will be lost if you don't save them.",
                       ("Save", "Cancel", "Don't Save"))
        if choice == 0:
            self.saveDocument_(None)
            return not self.window.isDocumentEdited()
        return choice == 2

    def windowShouldClose_(self, sender):
        return self.confirmClose()

    def windowWillClose_(self, note):
        self.stopWordCount()
        if self.proof is not None:
            self.proof.closeBubble()
            self.proof.stopClickWatch()
            NSObject.cancelPreviousPerformRequestsWithTarget_(self.proof)
        if self in controllers:
            controllers.remove(self)


# ---------------------------------------------------------------- loading

def char_at(text, i):
    """One character of an attributed string, without copying all of it."""
    return "%s" % text.attributedSubstringFromRange_(NSMakeRange(i, 1)).string()


def attrs_at(text, i):
    a = text.attributesAtIndex_effectiveRange_(i, None)
    a = dict(a[0] if isinstance(a, tuple) else a)
    a.pop(AppKit.NSAttachmentAttributeName, None)  # a break isn't a picture
    return a


def file_data(text, doctype):
    res = text.dataFromRange_documentAttributes_error_(
        NSMakeRange(0, text.length()), {DOC_TYPE_KEY: doctype}, None)
    return res[0] if isinstance(res, tuple) else res


def raw_bytes(data):
    b = data.bytes()  # a buffer or a memoryview, depending on the Python
    return b.tobytes() if hasattr(b, "tobytes") else bytes(b)


def find_last(text, what, end):
    """Where `what` last appears before end, or -1."""
    r = text.string().rangeOfString_options_range_(what, 4 | 2, NSMakeRange(0, end))
    return r.location if r.length else -1  # 4: from the back, 2: exact letters


def data_with_breaks(storage, doctype):
    """The file's contents with real page breaks in it. Raises when it can't
    be sure of that; the document on screen is never touched."""
    if pagebreaks is None:
        raise RuntimeError("no pagebreaks module")
    kind = BREAK_KINDS[doctype]
    if pagebreaks.MARK in storage.string():
        raise ValueError("the text holds the marker")
    m = AppKit.NSMutableAttributedString.alloc().initWithAttributedString_(storage)
    count, i = 0, find_last(m, BREAK, m.length())
    while i >= 0:
        new = pagebreaks.MARK
        if kind == "odt":
            # there a break belongs to a paragraph, and never to the first one
            if i == 0 or char_at(m, i - 1) != "\n":
                new = "\n" + new
        elif i + 1 < m.length() and char_at(m, i + 1) == "\n":
            new += "\n"  # Word hides an empty line that only holds a break
        m.replaceCharactersInRange_withString_(NSMakeRange(i, 1), new)
        count += 1
        i = find_last(m, BREAK, i) if i else -1
    data = file_data(m, doctype)
    raw = pagebreaks.finish(kind, raw_bytes(data), count)
    return NSData.dataWithBytes_length_(raw, len(raw))


def load_with_breaks(data, path, doctype):
    """The document with its page breaks, or None if it has none."""
    if pagebreaks is None:
        return None
    if path is not None:
        doctype = EXT_TO_TYPE.get(os.path.splitext(path)[1].lower().lstrip("."))
    kind = BREAK_KINDS.get(doctype)
    if kind is None:
        return None
    if path is not None:
        with open(path, "rb") as f:
            raw = f.read()
    else:
        raw = raw_bytes(data)
    marked = pagebreaks.mark(kind, raw)
    if marked is None:
        return None
    raw, count = marked
    res = AppKit.NSAttributedString.alloc().initWithData_options_documentAttributes_error_(
        NSData.dataWithBytes_length_(raw, len(raw)), {DOC_TYPE_OPTION: doctype}, None, None)
    res = res[0] if isinstance(res, tuple) else res
    m = AppKit.NSMutableAttributedString.alloc().initWithAttributedString_(res)
    size = len(pagebreaks.MARK)
    i = find_last(m, pagebreaks.MARK, m.length())
    while i >= 0:
        count -= 1
        m.replaceCharactersInRange_withString_(NSMakeRange(i, size), BREAK)
        at = i
        if kind != "odt" and i + 1 < m.length() and char_at(m, i + 1) == "\n":
            # Word starts the new page with the next paragraph, not with the
            # end of this one, so the break moves in front of that paragraph
            if i > 0 and char_at(m, i - 1) not in "\n" + BREAK:
                m.replaceCharactersInRange_withString_(NSMakeRange(i, 2), "\n" + BREAK)
                at = i + 1
            else:
                m.deleteCharactersInRange_(NSMakeRange(i + 1, 1))
        if at + 1 < m.length() and char_at(m, at + 1) != "\n":
            m.setAttributes_range_(attrs_at(m, at + 1), NSMakeRange(at, 1))
        i = find_last(m, pagebreaks.MARK, i) if i else -1
    if count:
        raise ValueError("%d page breaks went missing" % count)
    return m


def load_attributed(data=None, path=None, doctype=None):
    try:
        found = load_with_breaks(data, path, doctype)
        if found is not None:
            return found
    except Exception as e:  # open it the usual way instead
        print("Page breaks not read:", repr(e))
    opts = {}
    if doctype:
        opts[DOC_TYPE_OPTION] = doctype
    if path is not None:
        url = NSURL.fileURLWithPath_(path)
        res = AppKit.NSAttributedString.alloc() \
            .initWithURL_options_documentAttributes_error_(url, opts, None, None)
    else:
        res = AppKit.NSAttributedString.alloc() \
            .initWithData_options_documentAttributes_error_(data, opts, None, None)
    return res[0] if isinstance(res, tuple) else res


def google_doc_id(text):
    text = (text or "").strip()
    m = re.search(r"/document/(?:u/\d+/)?d/([A-Za-z0-9_-]{20,})", text)
    if m:
        return m.group(1)
    if re.match(r"^[A-Za-z0-9_-]{20,}$", text):
        return text
    return None


# ---------------------------------------------------------------- app

class AppDelegate(NSObject):

    def init(self):
        self = super(AppDelegate, self).init()
        self.untitledCount = 0
        self.launched = False
        return self

    def newController(self):
        self.untitledCount += 1
        title = "Untitled" if self.untitledCount == 1 else \
            "Untitled %d" % self.untitledCount
        return DocController.alloc().initWithTitle_(title)

    def reusableController(self):
        key = NSApp.keyWindow()
        for c in controllers:
            if c.window == key and c.isBlank():
                return c
        return None

    # ---- menu actions
    def newDocument_(self, sender):
        self.newController().show()

    def openDocument_(self, sender):
        panel = NSOpenPanel.openPanel()
        panel.setAllowedFileTypes_(OPEN_TYPES)
        panel.setAllowsMultipleSelection_(True)
        if panel.runModal() == 1:
            for url in panel.URLs():
                self.openPath_(url.path())

    def openPath_(self, path):
        for c in controllers:
            if c.path == path:
                c.window.makeKeyAndOrderFront_(None)
                return True
        attributed = load_attributed(path=path)
        if attributed is None:
            alert("Couldn't open this file",
                  os.path.basename(path) + " isn't a document Quill can read.")
            return False
        c = self.reusableController() or self.newController()
        c.setContent_(attributed)
        c.setPath_(path)
        c.markEdited_(False)
        if c not in controllers:
            c.show()
        AppKit.NSDocumentController.sharedDocumentController() \
            .noteNewRecentDocumentURL_(NSURL.fileURLWithPath_(path))
        return True

    def openGoogleDoc_(self, sender):
        a = NSAlert.alloc().init()
        a.setMessageText_("Open a Google Doc")
        a.setInformativeText_(
            "Paste the link to your Google Doc. It needs to be shared as "
            "\u201cAnyone with the link can view\u201d.")
        a.addButtonWithTitle_("Open")
        a.addButtonWithTitle_("Cancel")
        field = NSTextField.alloc().initWithFrame_(((0, 0), (380, 24)))
        field.setPlaceholderString_("https://docs.google.com/document/d/\u2026")
        pb = AppKit.NSPasteboard.generalPasteboard().stringForType_(
            AppKit.NSStringPboardType)
        if pb and google_doc_id(pb):
            field.setStringValue_(pb)
        a.setAccessoryView_(field)
        a.window().setInitialFirstResponder_(field)
        if a.runModal() != 1000:
            return
        doc_id = google_doc_id(field.stringValue())
        if not doc_id:
            alert("That doesn't look like a Google Doc link",
                  "Copy the address from the top of your Google Doc "
                  "(it contains docs.google.com/document/d/\u2026) and try again.")
            return
        url = NSURL.URLWithString_(
            "https://docs.google.com/document/d/%s/export?format=docx" % doc_id)
        res = NSData.dataWithContentsOfURL_options_error_(url, 0, None)
        data = res[0] if isinstance(res, tuple) else res
        if data is None:
            alert("Couldn't reach Google Docs",
                  "Check your internet connection and try again.")
            return
        pk = NSData.dataWithBytes_length_(b"PK", 2)
        if data.length() < 2 or not data.subdataWithRange_(
                NSMakeRange(0, 2)).isEqualToData_(pk):
            alert("This Google Doc is private",
                  "Quill can only open Google Docs shared by link.\n\n"
                  "In Google Docs, click Share and choose \u201cAnyone with "
                  "the link\u201d. Or use File \u25B8 Download \u25B8 Microsoft "
                  "Word (.docx) and open that file in Quill.")
            return
        attributed = load_attributed(data=data, doctype=TYPE_DOCX)
        if attributed is None:
            alert("Couldn't read this Google Doc",
                  "Try File \u25B8 Download \u25B8 Microsoft Word (.docx) in "
                  "Google Docs, then open the file in Quill.")
            return
        c = self.reusableController() or self.newController()
        c.window.setTitle_("Google Doc")
        c.setContent_(attributed)
        c.markEdited_(True)
        if c not in controllers:
            c.show()

    # ---- application delegate
    def applicationDidFinishLaunching_(self, note):
        self.launched = True
        NSApp.activateIgnoringOtherApps_(True)
        if not controllers:
            self.newDocument_(None)

    def application_openFile_(self, app, path):
        if os.path.abspath(path).startswith(HERE):
            return True  # macOS passes our own program file along; ignore it
        return self.openPath_(path)

    def applicationShouldHandleReopen_hasVisibleWindows_(self, app, visible):
        if not visible:
            self.newDocument_(None)
        return True

    def applicationShouldTerminate_(self, app):
        for c in list(controllers):
            if not c.confirmClose():
                return 0  # cancel
        return 1  # quit now

    def applicationShouldTerminateAfterLastWindowClosed_(self, app):
        return False


# ---------------------------------------------------------------- menus

def item(menu, title, action, key="", mods=None, target=None, tag=None):
    mi = NSMenuItem.alloc().initWithTitle_action_keyEquivalent_(title, action, key)
    if mods is not None:
        mi.setKeyEquivalentModifierMask_(mods)
    if target is not None:
        mi.setTarget_(target)
    if tag is not None:
        mi.setTag_(tag)
    menu.addItem_(mi)
    return mi


def submenu(bar, title):
    top = NSMenuItem.alloc().initWithTitle_action_keyEquivalent_(title, None, "")
    m = NSMenu.alloc().initWithTitle_(title)
    top.setSubmenu_(m)
    bar.addItem_(top)
    return m


def build_menus(app, delegate):
    CMD, SHIFT, OPT = 1 << 20, 1 << 17, 1 << 19
    fm = NSFontManager.sharedFontManager()
    bar = NSMenu.alloc().init()

    m = submenu(bar, APP_NAME)
    item(m, "About " + APP_NAME, "orderFrontStandardAboutPanel:")
    m.addItem_(NSMenuItem.separatorItem())
    services = NSMenu.alloc().initWithTitle_("Services")
    item(m, "Services", None).setSubmenu_(services)
    app.setServicesMenu_(services)
    m.addItem_(NSMenuItem.separatorItem())
    item(m, "Hide " + APP_NAME, "hide:", "h")
    item(m, "Hide Others", "hideOtherApplications:", "h", CMD | OPT)
    item(m, "Show All", "unhideAllApplications:")
    m.addItem_(NSMenuItem.separatorItem())
    item(m, "Quit " + APP_NAME, "terminate:", "q")

    m = submenu(bar, "File")
    item(m, "New", "newDocument:", "n", target=delegate)
    item(m, "Open\u2026", "openDocument:", "o", target=delegate)
    item(m, "Open Google Doc\u2026", "openGoogleDoc:", "o", CMD | SHIFT,
         target=delegate)
    m.addItem_(NSMenuItem.separatorItem())
    item(m, "Close", "performClose:", "w")
    item(m, "Save", "saveDocument:", "s")
    item(m, "Save As\u2026", "saveDocumentAs:", "s", CMD | SHIFT)
    m.addItem_(NSMenuItem.separatorItem())
    item(m, "Print\u2026", "printDocument:", "p")

    m = submenu(bar, "Edit")
    item(m, "Undo", "undo:", "z")
    item(m, "Redo", "redo:", "z", CMD | SHIFT)
    m.addItem_(NSMenuItem.separatorItem())
    item(m, "Cut", "cut:", "x")
    item(m, "Copy", "copy:", "c")
    item(m, "Paste", "paste:", "v")
    item(m, "Paste and Match Style", "pasteAsPlainText:", "v", CMD | SHIFT | OPT)
    item(m, "Select All", "selectAll:", "a")
    m.addItem_(NSMenuItem.separatorItem())
    item(m, "Insert Page Break", "insertPageBreak:", "\r")
    m.addItem_(NSMenuItem.separatorItem())
    item(m, "Find\u2026", "performTextFinderAction:", "f", tag=1)
    item(m, "Find and Replace\u2026", "performTextFinderAction:", "f",
         CMD | OPT, tag=12)
    item(m, "Find Next", "performTextFinderAction:", "g", tag=2)
    item(m, "Find Previous", "performTextFinderAction:", "g", CMD | SHIFT, tag=3)
    m.addItem_(NSMenuItem.separatorItem())
    item(m, "Check Spelling", "showGuessPanel:", ":")
    ai = NSMenu.alloc().initWithTitle_("AI Proofreader")
    item(m, "AI Proofreader", None).setSubmenu_(ai)
    item(ai, "Check Sentences as I Type", "toggleAIProof:")
    item(ai, "Proofread Whole Document", "proofreadDocument:", "p", CMD | OPT)
    item(ai, "Next Suggestion", "nextAISuggestion:", "'", CMD | OPT)
    ai.addItem_(NSMenuItem.separatorItem())
    item(ai, "Set Up Free AI Key\u2026", "setUpAIKey:")

    m = submenu(bar, "Format")
    item(m, "Normal Text", "applyStyle:", "0", CMD | OPT, tag=0)
    item(m, "Title", "applyStyle:", "1", CMD | OPT, tag=1)
    item(m, "Heading", "applyStyle:", "2", CMD | OPT, tag=2)
    m.addItem_(NSMenuItem.separatorItem())
    item(m, "Show Fonts", "orderFrontFontPanel:", "t", target=fm)
    item(m, "Show Colors", "orderFrontColorPanel:", "c", CMD | SHIFT)
    m.addItem_(NSMenuItem.separatorItem())
    item(m, "Bold", "addFontTrait:", "b", target=fm, tag=2)
    item(m, "Italic", "addFontTrait:", "i", target=fm, tag=1)
    item(m, "Underline", "underline:", "u")
    m.addItem_(NSMenuItem.separatorItem())
    item(m, "Bigger", "modifyFont:", "+", target=fm, tag=3)
    item(m, "Smaller", "modifyFont:", "-", target=fm, tag=4)
    m.addItem_(NSMenuItem.separatorItem())
    item(m, "Align Left", "alignLeft:", "{")
    item(m, "Center", "alignCenter:", "|")
    item(m, "Justify", "alignJustified:", "")
    item(m, "Align Right", "alignRight:", "}")

    m = submenu(bar, "View")
    for title, w, h in PAGE_SIZES:
        mi = item(m, "%s Page" % title, "setPageFormat:")
        mi.setRepresentedObject_(title)
    m.addItem_(NSMenuItem.separatorItem())
    mi = item(m, "No Page View", "setPageFormat:")
    mi.setRepresentedObject_(NO_PAGES)
    m.addItem_(NSMenuItem.separatorItem())
    for pct in (75, 100, 125, 150, 200):
        item(m, "Zoom %d%%" % pct, "zoomTo:", tag=pct)
    item(m, "Zoom In", "zoomIn:", "=")
    item(m, "Zoom Out", "zoomOut:", "-", CMD | OPT)

    m = submenu(bar, "Window")
    item(m, "Minimize", "performMiniaturize:", "m")
    item(m, "Zoom", "performZoom:")
    m.addItem_(NSMenuItem.separatorItem())
    item(m, "Bring All to Front", "arrangeInFront:")
    app.setWindowsMenu_(m)

    app.setMainMenu_(bar)


def main():
    # stop macOS from treating our own program file as a document to open
    AppKit.NSUserDefaults.standardUserDefaults().registerDefaults_(
        {"NSTreatUnknownArgumentsAsOpen": "NO"})
    app = NSApplication.sharedApplication()
    app.setActivationPolicy_(0)  # regular app with Dock icon
    icon = NSImage.alloc().initWithContentsOfFile_(os.path.join(HERE, "Quill.icns"))
    if icon is not None:
        app.setApplicationIconImage_(icon)
    delegate = AppDelegate.alloc().init()
    app.setDelegate_(delegate)
    build_menus(app, delegate)
    app.run()


if __name__ == "__main__":
    main()
