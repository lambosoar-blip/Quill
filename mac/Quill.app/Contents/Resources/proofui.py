# -*- coding: utf-8 -*-
# The look and feel of Quill's AI proofreader: violet underlines, the little
# suggestion bubble, the set-up window. The talking to Gemini is in aiproof.py.
# Must stay Python 2.7 / El Capitan compatible: plain method names are
# camelCase without underscores, because PyObjC turns underscores into colons.
from __future__ import print_function, unicode_literals

import time

import objc
import AppKit
import Foundation
from AppKit import NSObject, NSView, NSColor, NSFont, NSTextField, NSButton
from Foundation import NSMakeRange

import aiproof

VIOLET = NSColor.colorWithCalibratedRed_green_blue_alpha_(0.451, 0.341, 0.722, 1.0)
VIOLET_WASH = NSColor.colorWithCalibratedRed_green_blue_alpha_(0.937, 0.914, 0.973, 1.0)
GREY = NSColor.colorWithCalibratedWhite_alpha_(0.45, 1.0)
SPARK = "\u2726"

MARK_KEYS = (AppKit.NSUnderlineStyleAttributeName,
             AppKit.NSUnderlineColorAttributeName,
             AppKit.NSBackgroundColorAttributeName)
MARK_ATTRS = {AppKit.NSUnderlineStyleAttributeName: 2,   # thick
              AppKit.NSUnderlineColorAttributeName: VIOLET,
              AppKit.NSBackgroundColorAttributeName: VIOLET_WASH}


def defaults():
    return AppKit.NSUserDefaults.standardUserDefaults()


def saved_key():
    return (defaults().stringForKey_("geminiKey") or "").strip()


def auto_on():
    return bool(defaults().boolForKey_("aiProofAuto"))


def q(s):
    return "\u201c%s\u201d" % s


def run_alert(title, text, buttons=("OK",), accessory=None, field=None):
    a = AppKit.NSAlert.alloc().init()
    a.setMessageText_(title)
    a.setInformativeText_(text)
    for b in buttons:
        a.addButtonWithTitle_(b)
    if accessory is not None:
        a.setAccessoryView_(accessory)
    if field is not None:
        a.window().setInitialFirstResponder_(field)
    return a.runModal() - 1000


# ---------------------------------------------------------------- bubble pieces

class FlippedView(NSView):
    def isFlipped(self):
        return True


def label(text, font, color, width, y, view, x=16.0):
    f = NSTextField.alloc().initWithFrame_(((x, y), (width, 20)))
    f.setStringValue_(text)
    f.setFont_(font)
    f.setTextColor_(color)
    f.setEditable_(False)
    f.setSelectable_(False)
    f.setBordered_(False)
    f.setBezeled_(False)
    f.cell().setWraps_(True)
    f.cell().setLineBreakMode_(0)
    f.setDrawsBackground_(False)
    h = f.cell().cellSizeForBounds_(((0, 0), (width, 10000))).height
    f.setFrameSize_((width, h))
    view.addSubview_(f)
    return f


def pill(title, target, action, x, y, view, max_w):
    attrs = {AppKit.NSFontAttributeName: NSFont.boldSystemFontOfSize_(13),
             AppKit.NSForegroundColorAttributeName: NSColor.whiteColor()}
    s = Foundation.NSAttributedString.alloc().initWithString_attributes_(title, attrs)
    w = min(max_w, s.size().width + 32)
    b = NSButton.alloc().initWithFrame_(((x, y), (w, 28)))
    b.setBordered_(False)
    b.setAttributedTitle_(s)
    b.setWantsLayer_(True)
    try:
        b.layer().setBackgroundColor_(VIOLET.CGColor())
        b.layer().setCornerRadius_(14.0)
    except Exception:
        b.setBordered_(True)
        b.setBezelStyle_(1)
    b.setTarget_(target)
    b.setAction_(action)
    view.addSubview_(b)
    return b


def plain_button(title, target, action, x, y, view):
    attrs = {AppKit.NSFontAttributeName: NSFont.systemFontOfSize_(13),
             AppKit.NSForegroundColorAttributeName: GREY}
    s = Foundation.NSAttributedString.alloc().initWithString_attributes_(title, attrs)
    b = NSButton.alloc().initWithFrame_(((x, y), (s.size().width + 8, 22)))
    b.setBordered_(False)
    b.setAttributedTitle_(s)
    b.setTarget_(target)
    b.setAction_(action)
    view.addSubview_(b)
    return b


# ---------------------------------------------------------------- the proofreader

class ProofReader(NSObject):
    """One per document window."""

    def initWithController_(self, controller):
        self = super(ProofReader, self).init()
        if self is None:
            return None
        self.c = controller
        self.issues = {}       # sentence -> [{"problem", "fix", "why"}]
        self.checked = set()   # sentences the AI has already looked at
        self.baseline = set()  # sentences that were there when the file opened
        self.ignored = set()   # (sentence, problem)
        self.inflight = set()
        self.marks = []        # [(start, length, sentence, issue)]
        self.full = False      # proofreading the whole document
        self.fullTotal = 0
        self.model = defaults().stringForKey_("geminiModel") or None
        self.popover = None
        self.current = None
        self.status = ""
        self.warned = False
        self.pending = None
        self.monitor = None   # no event monitor: see clickedAt_
        return self

    # ---- what's on screen
    def on(self):
        return auto_on() or self.full

    def updateButton(self):
        btn = getattr(self.c, "aiButton", None)
        if btn is None:
            return
        if self.status:
            title = SPARK + " " + self.status
        elif self.marks:
            n = len(self.marks)
            title = SPARK + " %d suggestion%s" % (n, "" if n == 1 else "s")
        else:
            title = SPARK + (" AI Proofread" if self.on() else " AI Proofread: Off")
        color = VIOLET if (self.on() or self.marks) else GREY
        attrs = {AppKit.NSFontAttributeName: NSFont.systemFontOfSize_(12),
                 AppKit.NSForegroundColorAttributeName: color}
        btn.setAttributedTitle_(
            Foundation.NSAttributedString.alloc().initWithString_attributes_(title, attrs))

    def setStatus_(self, text):
        self.status = text or ""
        self.updateButton()

    def refreshMarks(self):
        lm = self.c.layoutManager
        st = self.c.storage
        if lm is None:
            return
        text = st.string()
        marks = []
        present = set()
        for start, end, s, finished in aiproof.sentences(text):
            present.add(s)
            for issue in self.issues.get(s, []):
                if (s, issue["problem"]) in self.ignored:
                    continue
                i = s.find(issue["problem"])
                if i < 0:
                    continue
                marks.append((start + i, len(issue["problem"]), s, issue))
        for s in list(self.issues):
            if s not in present:
                del self.issues[s]
        # repainting every underline makes the whole document redraw, which
        # is slow on long texts: only do it when the underlines really moved
        spots = [(m[0], m[1]) for m in marks]
        if spots != getattr(self, "spots", None) or st.length() != getattr(self, "drawnLength", -1):
            everything = NSMakeRange(0, st.length())
            for k in MARK_KEYS:
                lm.removeTemporaryAttribute_forCharacterRange_(k, everything)
            for start, length in spots:
                lm.addTemporaryAttributes_forCharacterRange_(MARK_ATTRS, NSMakeRange(start, length))
            self.spots = spots
            self.drawnLength = st.length()
        self.marks = marks
        self.updateButton()

    # ---- typing
    def textChanged(self):
        NSObject.cancelPreviousPerformRequestsWithTarget_selector_object_(self, "refresh:", None)
        self.performSelector_withObject_afterDelay_("refresh:", None, 0.25)
        NSObject.cancelPreviousPerformRequestsWithTarget_selector_object_(self, "wake:", None)
        if self.on():
            self.performSelector_withObject_afterDelay_("wake:", None, 1.5)

    def refresh_(self, ignored):
        self.refreshMarks()

    def documentLoaded(self):
        """A file was opened: leave its existing sentences alone unless asked."""
        self.issues, self.checked, self.ignored, self.marks = {}, set(), set(), []
        self.baseline = set(s for _, _, s, _ in aiproof.sentences(self.c.storage.string()))
        self.full = False
        self.refreshMarks()

    def waiting(self):
        """Sentences that still need the AI's look, in document order."""
        out, seen = [], set()
        for start, end, s, finished in aiproof.sentences(self.c.storage.string()):
            if not finished or s in seen or s in self.checked or s in self.inflight:
                continue
            if not self.full and s in self.baseline:
                continue
            if not aiproof.worth_checking(s):
                continue
            seen.add(s)
            out.append(s)
        return out

    # ---- asking the AI
    def wake_(self, ignored):
        if not self.on():
            return
        key = saved_key()
        if not key:
            self.full = False
            self.setStatus_("needs a free key")
            return
        todo = self.waiting()
        if not todo:
            if self.full and not self.inflight:
                self.finishFull()
            return
        delay = aiproof.Pace.wait()
        if delay:
            NSObject.cancelPreviousPerformRequestsWithTarget_selector_object_(self, "wake:", None)
            self.performSelector_withObject_afterDelay_("wake:", None, delay)
            return
        batch = todo[:aiproof.FULL_BATCH if self.full else aiproof.AUTO_BATCH]
        self.inflight.update(batch)
        aiproof.Pace.busy = True
        if self.full:
            done = self.fullTotal - len(todo)
            self.setStatus_("Checking\u2026 %d%%" % int(100.0 * max(0, done) / max(1, self.fullTotal)))
        else:
            self.setStatus_("Checking\u2026")
        me = self

        def finished(res):
            pool = Foundation.NSAutoreleasePool.alloc().init()
            me.performSelectorOnMainThread_withObject_waitUntilDone_(
                "gotAnswer:", {"res": res, "batch": batch}, False)
            del pool

        aiproof.Request(key, batch, self.model, finished).start()

    def gotAnswer_(self, info):
        status, result, model = info["res"]
        batch = info["batch"]
        self.inflight.difference_update(batch)
        aiproof.Pace.busy = False
        aiproof.Pace.next_ok = time.time() + aiproof.GAP
        self.status = ""
        if status == "ok":
            if model and model != self.model:
                self.model = model
                defaults().setObject_forKey_(model, "geminiModel")
            for s, found in result.items():
                self.checked.add(s)
                if found:
                    self.issues[s] = found
            self.refreshMarks()
            NSObject.cancelPreviousPerformRequestsWithTarget_selector_object_(self, "wake:", None)
            self.performSelector_withObject_afterDelay_("wake:", None, aiproof.GAP + 0.1)
            return
        if status == "busy":
            aiproof.Pace.next_ok = time.time() + aiproof.BUSY_WAIT
            self.setStatus_("resting a minute (free limit)")
            self.performSelector_withObject_afterDelay_("wake:", None, aiproof.BUSY_WAIT + 1)
            return
        self.full = False
        if status == "offline":
            self.setStatus_("offline")
            self.performSelector_withObject_afterDelay_("wake:", None, 30.0)
            return
        self.setStatus_({"badkey": "key isn't working", "tls": "can't connect securely"}
                        .get(status, "AI hiccup"))
        if not self.warned:
            self.warned = True
            if status == "badkey":
                run_alert("Google didn't accept the AI key",
                          "Open Edit \u25B8 AI Proofreader \u25B8 Set Up Free AI Key\u2026 "
                          "and paste a fresh key.\n\nGoogle said: " + result[:300])
            elif status == "tls":
                run_alert("Quill couldn't connect securely to Google",
                          "This Mac's secure connection to Google failed.\n\n" + result[:300])
            else:
                run_alert("The AI proofreader had a problem", result[:400])

    # ---- whole document
    def proofreadAll(self):
        if not saved_key() and not self.setUpKey():
            return
        self.full = True
        self.warned = False
        self.fullTotal = len(self.waiting())
        if not self.fullTotal:
            self.full = False
            self.refreshMarks()
            self.finishFull()
            return
        self.wake_(None)

    def finishFull(self):
        self.full = False
        self.status = ""
        self.refreshMarks()
        n = len(self.marks)
        if n:
            run_alert("%d AI suggestion%s" % (n, "" if n == 1 else "s"),
                      "They're underlined in violet. Click one to see what the AI "
                      "suggests, or use Edit \u25B8 AI Proofreader \u25B8 Next Suggestion.")
            self.showNext()
        else:
            run_alert("No problems found", "The AI read every sentence and had nothing to flag.")

    # ---- the suggestion bubble
    # Clicks are watched directly, not through selection changes: after the
    # first bubble closes, the next click often only brings the document
    # window back to the front, so the cursor never moves and no selection
    # change arrives. That is why the bubble used to open only once.
    def startClickWatch(self):
        me = self

        def handler(ev):
            try:
                me.mouseDownSeen_(ev)
            except Exception:
                pass
            return ev

        try:
            self.monitor = AppKit.NSEvent.addLocalMonitorForEventsMatchingMask_handler_(
                1 << 1, handler)  # left mouse down
        except Exception:
            self.monitor = None  # fall back to selection changes

    def stopClickWatch(self):
        if self.monitor is not None:
            AppKit.NSEvent.removeMonitor_(self.monitor)
            self.monitor = None

    def mouseDownSeen_(self, ev):
        if not self.marks or ev.window() is None or ev.window() != self.c.window:
            return
        if ev.clickCount() != 1:
            return
        for tv in self.c.textViews:
            p = tv.convertPoint_fromView_(ev.locationInWindow(), None)
            if not AppKit.NSPointInRect(p, tv.visibleRect()):
                continue
            idx = tv.characterIndexForInsertionAtPoint_(p)
            for mark in self.marks:
                start, length = mark[0], mark[1]
                if start <= idx <= start + length:
                    # open it once the click (and any drag) is over
                    self.pending = (tv, mark)
                    NSObject.cancelPreviousPerformRequestsWithTarget_selector_object_(
                        self, "showPending:", None)
                    self.performSelector_withObject_afterDelay_("showPending:", None, 0.15)
                    return
            return

    def clickedAt_(self, info):
        """Called by Quill's text view after every click on it (see
        QuillTextView in quill.py), with the text view and the click."""
        tv, ev = info
        try:
            self.mouseDownSeen_(ev)
        except Exception:
            pass

    def clickedIn_(self, tv):
        return  # clicks now come through clickedAt_
        ev = AppKit.NSApp.currentEvent()
        if ev is None or ev.type() not in (1, 2):  # only on a mouse click
            return
        sel = tv.selectedRange()
        if sel.length:
            return
        for mark in self.marks:
            start, length = mark[0], mark[1]
            if start <= sel.location <= start + length:
                # wait until the click is over before opening the bubble
                self.pending = (tv, mark)
                self.performSelector_withObject_afterDelay_("showPending:", None, 0.05)
                return

    def showPending_(self, ignored):
        pending, self.pending = getattr(self, "pending", None), None
        if pending is None or pending[1] not in self.marks:
            return
        tv = pending[0]
        if tv.selectedRange().length:
            return  # they dragged to select text, not clicked a suggestion
        self.showBubble_forMark_(tv, pending[1])

    def showNext(self):
        if not self.marks:
            AppKit.NSBeep()
            return
        tv = self.c.currentTextView()
        here = tv.selectedRange().location
        later = [m for m in self.marks if m[0] > here]
        mark = (later or self.marks)[0]
        rng = NSMakeRange(mark[0], mark[1])
        # find the page that holds it
        lm = self.c.layoutManager
        g = lm.glyphRangeForCharacterRange_actualCharacterRange_(rng, None)
        g = g[0] if isinstance(g, tuple) else g
        tc = lm.textContainerForGlyphAtIndex_effectiveRange_(g.location, None)
        tc = tc[0] if isinstance(tc, tuple) else tc
        for t in self.c.textViews:
            if t.textContainer() == tc:
                tv = t
        self.c.window.makeFirstResponder_(tv)
        tv.setSelectedRange_(NSMakeRange(mark[0], 0))
        tv.scrollRangeToVisible_(rng)
        self.showBubble_forMark_(tv, mark)

    def showBubble_forMark_(self, tv, mark):
        start, length, s, issue = mark
        self.closeBubble()
        self.current = (tv, mark)
        W = 300.0
        inner = W - 32
        view = FlippedView.alloc().initWithFrame_(((0, 0), (W, 100)))
        y = 14.0
        head = label(SPARK + "  AI SUGGESTION", NSFont.boldSystemFontOfSize_(11), VIOLET, inner, y, view)
        y += head.frame().size.height + 4
        why = issue["why"] or ("Try %s instead of %s." % (q(issue["fix"]), q(issue["problem"]))
                               if issue["fix"] else "Remove %s." % q(issue["problem"]))
        msg = label(why, NSFont.systemFontOfSize_(13), NSColor.blackColor(), inner, y, view)
        y += msg.frame().size.height + 10

        i = s.find(issue["problem"])
        fixed = s[:i] + issue["fix"] + s[i + len(issue["problem"]):] if i >= 0 else s
        fixed = " ".join(fixed.split())
        box = NSView.alloc().initWithFrame_(((16, y), (inner, 40)))
        box.setWantsLayer_(True)
        try:
            box.layer().setBackgroundColor_(VIOLET_WASH.CGColor())
            box.layer().setCornerRadius_(8.0)
        except Exception:
            pass
        serif = NSFont.fontWithName_size_("Georgia-Italic", 13) or NSFont.systemFontOfSize_(13)
        whole = label(fixed, serif, NSColor.colorWithCalibratedRed_green_blue_alpha_(0.29, 0.24, 0.42, 1.0),
                      inner - 20, 8, box, x=10)
        box.setFrameSize_((inner, whole.frame().size.height + 16))
        view.addSubview_(box)
        y += box.frame().size.height + 12

        title = issue["fix"] if issue["fix"] else "Remove " + q(issue["problem"])
        pill(title, self, "acceptFix:", 16, y, view, inner)
        y += 28 + 12
        line = AppKit.NSBox.alloc().initWithFrame_(((16, y), (inner, 1)))
        line.setBoxType_(2)  # separator
        view.addSubview_(line)
        y += 8
        plain_button("Ignore", self, "ignoreIssue:", 12, y, view)
        y += 22 + 10
        view.setFrameSize_((W, y))

        vc = AppKit.NSViewController.alloc().init()
        vc.setView_(view)
        pop = AppKit.NSPopover.alloc().init()
        pop.setContentViewController_(vc)
        pop.setContentSize_((W, y))
        pop.setBehavior_(1)  # closes when you click elsewhere
        try:
            pop.setAppearance_(AppKit.NSAppearance.appearanceNamed_("NSAppearanceNameAqua"))
        except Exception:
            pass
        self.popover = pop

        lm = tv.layoutManager()
        g = lm.glyphRangeForCharacterRange_actualCharacterRange_(NSMakeRange(start, length), None)
        g = g[0] if isinstance(g, tuple) else g
        rect = lm.boundingRectForGlyphRange_inTextContainer_(g, tv.textContainer())
        o = tv.textContainerOrigin()
        rect = ((rect.origin.x + o.x, rect.origin.y + o.y), (rect.size.width, rect.size.height))
        pop.showRelativeToRect_ofView_preferredEdge_(rect, tv, 3)  # under the words

    def closeBubble(self):
        if self.popover is not None:
            self.popover.close()
            self.popover = None

    def acceptFix_(self, sender):
        if self.current is None:
            return
        tv, (start, length, s, issue) = self.current
        self.closeBubble()
        st = self.c.storage
        text = st.string()
        if text[start:start + length] != issue["problem"]:
            self.refreshMarks()
            return
        fix = issue["fix"]
        if not fix:  # deleting words: don't leave a double space behind
            if start + length < len(text) and text[start + length] == " " and \
                    (start == 0 or text[start - 1] in " \n"):
                length += 1
            elif start > 0 and text[start - 1] == " ":
                start -= 1
                length += 1
        rng = NSMakeRange(start, length)
        rest = [x for x in self.issues.get(s, []) if x is not issue]
        if not tv.shouldChangeTextInRange_replacementString_(rng, fix):
            return
        st.beginEditing()
        st.replaceCharactersInRange_withString_(rng, fix)
        st.endEditing()
        tv.didChangeText()
        # the corrected sentence counts as checked; keep its other suggestions
        for a, b, new_s, _ in aiproof.sentences(st.string()):
            if a <= start <= b:
                self.checked.add(new_s)
                rest = [x for x in rest if x["problem"] in new_s]
                if rest:
                    self.issues[new_s] = rest
                break
        self.current = None
        self.refreshMarks()

    def ignoreIssue_(self, sender):
        if self.current is None:
            return
        tv, (start, length, s, issue) = self.current
        self.ignored.add((s, issue["problem"]))
        self.closeBubble()
        self.current = None
        self.refreshMarks()

    # ---- turning it on, and the key
    def toggleAuto(self):
        if not auto_on() and not saved_key():
            if not self.setUpKey():
                return
        defaults().setBool_forKey_(not auto_on(), "aiProofAuto")
        self.status = ""
        self.warned = False
        self.updateButton()
        if auto_on():
            self.wake_(None)

    def setUpKey(self):
        """The set-up window. True if a key was saved."""
        field = NSTextField.alloc().initWithFrame_(((0, 0), (380, 24)))
        field.setPlaceholderString_("Paste your key here (it starts with AIza\u2026)")
        field.setStringValue_(saved_key())
        text = ("Quill sends each sentence you finish to Google's free Gemini AI, "
                "which checks it and sends back suggestions. This needs a free key "
                "from Google (about a minute):\n\n"
                "1. Click \u201cGet a Free Key\u201d and sign in with your Google account.\n"
                "2. Click \u201cCreate API key\u201d, then copy it.\n"
                "3. Paste it below and click Save.\n\n"
                "The page is aistudio.google.com/apikey if you'd rather open it on "
                "another device. On the free plan Google may use the text it checks "
                "to improve its products.")
        while True:
            choice = run_alert("Set up the AI proofreader", text,
                               ("Save", "Cancel", "Get a Free Key\u2026"), field, field)
            if choice == 2:
                AppKit.NSWorkspace.sharedWorkspace().openURL_(
                    Foundation.NSURL.URLWithString_(aiproof.KEY_PAGE))
                continue
            if choice != 0:
                return False
            key = "".join(field.stringValue().split())
            if not key:
                return False
            defaults().setObject_forKey_(key, "geminiKey")
            self.status = ""
            self.warned = False
            self.updateButton()
            self.testKey()
            return True

    def testKey(self):
        """Check the key straight away, so the person knows it works."""
        self.setStatus_("testing the key\u2026")
        me = self
        sample = ["Their was a cat sleeping on the the windowsill."]

        def finished(res):
            pool = Foundation.NSAutoreleasePool.alloc().init()
            me.performSelectorOnMainThread_withObject_waitUntilDone_("testDone:", res, False)
            del pool

        aiproof.Request(saved_key(), sample, self.model, finished).start()

    def testDone_(self, res):
        status, result, model = res
        self.status = ""
        self.updateButton()
        if status == "ok":
            if model:
                self.model = model
                defaults().setObject_forKey_(model, "geminiModel")
            found = list(result.values())[0]
            eg = ""
            if found:
                eg = "\n\nAs a test, it read \u201cTheir was a cat sleeping on the the " \
                     "windowsill.\u201d and suggested: " + \
                     "; ".join("%s \u2192 %s" % (q(x["problem"]), q(x["fix"]) if x["fix"] else "remove")
                               for x in found)
            run_alert("The AI proofreader is ready", "Your key works." + eg)
        elif status == "badkey":
            run_alert("Google didn't accept that key",
                      "Copy the key again from aistudio.google.com/apikey and paste it "
                      "into Edit \u25B8 AI Proofreader \u25B8 Set Up Free AI Key\u2026\n\n"
                      "Google said: " + result[:300])
        elif status == "offline":
            run_alert("Couldn't reach Google", "Check the internet connection, then try "
                      "Set Up Free AI Key\u2026 again.\n\n" + result[:300])
        elif status == "busy":
            run_alert("The AI proofreader is ready",
                      "Your key was accepted (Google asked Quill to slow down for a minute).")
        else:
            run_alert("The AI test didn't work", result[:400])
