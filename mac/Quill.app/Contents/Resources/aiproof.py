# -*- coding: utf-8 -*-
# Quill's AI proofreader. The Mac is too old to run an AI model itself, so
# each finished sentence goes to Google's Gemini (free plan) and the answers
# come back as violet underlines. Must stay Python 2.7 compatible.
from __future__ import print_function, unicode_literals

import json
import os
import re
import subprocess
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
CA_FILE = os.path.join(HERE, "google-roots.pem")
CURL = "/usr/bin/curl"
KEY_PAGE = "https://aistudio.google.com/apikey"
API = "https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent"
MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest",
          "gemini-3.1-flash-lite", "gemini-2.5-flash-lite", "gemini-flash-latest"]

AUTO_BATCH = 12      # sentences per request while typing
FULL_BATCH = 25      # sentences per request for "Proofread Whole Document"
GAP = 4.5            # seconds between requests (free plan allows ~15 a minute)
BUSY_WAIT = 60.0     # after "too many requests"

PROMPT = (
    "You are a careful proofreader. You get numbered sentences from a piece of "
    "writing, often fiction. For each sentence find only real mistakes: grammar, "
    "spelling, typos, missing or doubled words, wrong word (their/there, its/it's, "
    "affect/effect, then/than), subject-verb agreement, tense slips, wrong word "
    "forms (walked quick -> walked quickly), and clearly wrong punctuation such "
    "as a comma splice. Do NOT flag style, voice, word choice that is merely "
    "unusual, deliberate fragments, dialogue that imitates how people talk, "
    "British or American spellings, the Oxford comma, or anything that is a "
    "matter of taste. Never rewrite a whole sentence.\n"
    "Answer with a JSON array, one object per mistake:\n"
    "  id: the sentence id\n"
    "  problem: the wrong words, copied character for character from the "
    "sentence, as short as possible but long enough to appear only once in it\n"
    "  fix: the corrected words that replace problem (empty string to delete)\n"
    "  why: a short, friendly reason in plain English, at most 12 words\n"
    "Answer [] when every sentence is fine.")

SCHEMA = {
    "type": "ARRAY",
    "items": {
        "type": "OBJECT",
        "properties": {
            "id": {"type": "INTEGER"},
            "problem": {"type": "STRING"},
            "fix": {"type": "STRING"},
            "why": {"type": "STRING"},
        },
        "required": ["id", "problem", "fix", "why"],
    },
}

# ---------------------------------------------------------------- sentences

ABBREV = set("mr mrs ms dr st jr sr prof mt vs etc e.g i.e no fig ch vol".split())
END = re.compile("[.!?\u2026]+[\"'\u201d\u2019)\\]]*(?=\\s|$)")
PARA = re.compile("[^\n\r\f\u2028\u2029]+")


_last = [None, None]  # (text, result) of the most recent call


def sentences(text):
    """[(start, end, sentence, finished)] for every sentence in text.
    Splitting a long document is slow on an old Mac, and Quill asks for the
    same text several times in a row, so the last answer is reused."""
    text = "%s" % text
    if _last[0] is not None and _last[0] == text:
        return _last[1]
    out = _split(text)
    _last[0], _last[1] = text, out
    return out


def _split(text):
    out = []
    for p in PARA.finditer(text):
        para, base = p.group(0), p.start()
        start = len(para) - len(para.lstrip())
        for m in END.finditer(para):
            if m.end() <= start:
                continue
            word = para[start:m.start()].split()
            last = word[-1].lower().rstrip(".") if word else ""
            nxt = para[m.end():].lstrip()[:1]
            if m.group(0) == "." and (last in ABBREV or (len(last) == 1 and last.isalpha())):
                continue  # Mr. Smith, J. R. Tolkien
            if nxt and nxt.islower():
                continue  # "Wait... no" and the like: not the end yet
            out.append((base + start, base + m.end(), para[start:m.end()], True))
            rest = para[m.end():]
            start = m.end() + len(rest) - len(rest.lstrip())
        tail = para[start:].rstrip()
        if tail:
            out.append((base + start, base + start + len(tail), tail, False))
    return out


def worth_checking(s):
    return 2 <= len(s.split()) and len(s) <= 800


# ---------------------------------------------------------------- talking to Gemini

def build_body(batch):
    listing = json.dumps([{"id": i, "sentence": s} for i, s in enumerate(batch)],
                         ensure_ascii=False, indent=0)
    return {
        "systemInstruction": {"parts": [{"text": PROMPT}]},
        "contents": [{"role": "user", "parts": [{"text": "Sentences:\n" + listing}]}],
        "generationConfig": {"responseMimeType": "application/json",
                             "responseSchema": SCHEMA},
    }


def parse_answer(raw, batch):
    """Gemini's reply -> {sentence: [issue, ...]} for every sentence in batch."""
    data = json.loads(raw)
    text = ""
    for cand in data.get("candidates") or []:
        for part in (cand.get("content") or {}).get("parts") or []:
            if not part.get("thought") and part.get("text"):
                text += part["text"]
        break
    text = text.strip()
    if text.startswith("```"):
        text = text.strip("`").lstrip("json").strip()
    found = dict((s, []) for s in batch)
    items = json.loads(text) if text else []
    if isinstance(items, dict):
        items = [items]
    for it in items:
        try:
            s = batch[int(it.get("id"))]
        except (TypeError, ValueError, IndexError):
            continue
        problem = (it.get("problem") or "").strip()
        fix = (it.get("fix") or "").strip()
        why = (it.get("why") or "").strip()
        if not problem or problem not in s or fix == problem:
            continue
        if any(x["problem"] == problem for x in found[s]):
            continue
        found[s].append({"problem": problem, "fix": fix, "why": why})
    return found


def run_curl(url, key, body_path, out_path, use_roots):
    args = [CURL, "-sS", "--max-time", "45", "-X", "POST",
            "-H", "Content-Type: application/json; charset=utf-8",
            "-K", "-", "--data-binary", "@" + body_path,
            "-o", out_path, "-w", "%{http_code}"]
    if use_roots:
        args += ["--cacert", CA_FILE]
    args.append(url)
    p = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE)
    # the key goes in through stdin so it never shows up in the process list
    out, err = p.communicate(('header = "x-goog-api-key: %s"\n' % key).encode("utf-8"))
    return p.returncode, out.decode("utf-8", "replace").strip(), err.decode("utf-8", "replace")


def ask_gemini(key, batch, model=None):
    """Returns (status, result, model). status: ok, badkey, busy, offline,
    tls, error. result is {sentence: issues} when ok, else a message."""
    fd, body_path = tempfile.mkstemp(suffix=".json")
    out_fd, out_path = tempfile.mkstemp(suffix=".json")
    os.close(out_fd)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(json.dumps(build_body(batch), ensure_ascii=False).encode("utf-8"))
        models = ([model] if model else []) + [m for m in MODELS if m != model]
        use_roots = False
        last = ("error", "No AI model answered.", None)
        busy = None  # set when a model said it is overloaded or out of free quota
        for m in models:
            rc, code, err = run_curl(API % m, key, body_path, out_path, use_roots)
            if rc in (35, 51, 58, 60, 77) and not use_roots and os.path.exists(CA_FILE):
                use_roots = True  # this old Mac doesn't know Google's newer certificates
                rc, code, err = run_curl(API % m, key, body_path, out_path, use_roots)
            if rc in (35, 51, 58, 60, 77):
                return ("tls", err.strip() or "secure connection failed", None)
            if rc != 0:
                return ("offline", err.strip() or "no connection", None)
            try:
                with open(out_path, "rb") as f:
                    raw = f.read().decode("utf-8", "replace")
            except IOError:
                raw = ""
            msg = raw
            try:
                msg = json.loads(raw).get("error", {}).get("message") or raw
            except Exception:
                pass
            if code == "200":
                try:
                    return ("ok", parse_answer(raw, batch), m)
                except Exception as e:
                    return ("error", "Couldn't read the AI's answer (%s)" % e, m)
            if code == "404":
                last = ("error", msg, None)
                continue  # that model isn't offered any more; try the next one
            if code in ("400", "401", "403") and ("key" in msg.lower() or "permission" in msg.lower()
                                                  or code != "400"):
                return ("badkey", msg, None)
            if code in ("429", "500", "502", "503", "504"):
                # "high demand" or this model's free quota is used up: each
                # model has its own capacity and quota, so try the next one
                busy = ("busy", msg, None)
                continue
            return ("error", "%s %s" % (code, msg[:300]), m)
        return busy or last
    finally:
        for p in (body_path, out_path):
            try:
                os.remove(p)
            except OSError:
                pass


class Request(threading.Thread):
    """Runs ask_gemini off the main thread, then calls done(result) on it."""

    def __init__(self, key, batch, model, done):
        threading.Thread.__init__(self)
        self.daemon = True
        self.args_ = (key, batch, model)
        self.done = done

    def run(self):
        try:
            res = ask_gemini(*self.args_)
        except Exception as e:
            res = ("error", "%s" % e, None)
        self.done(res)


# ---------------------------------------------------------------- shared pacing

class Pace(object):
    busy = False
    next_ok = 0.0

    @classmethod
    def wait(cls):
        return 0.0 if not cls.busy and time.time() >= cls.next_ok else \
            max(1.0, cls.next_ok - time.time())
