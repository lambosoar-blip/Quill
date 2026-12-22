# -*- coding: utf-8 -*-
# Quill's word count. No Mac code in here, so it can be tested anywhere.
# Must stay Python 2.7 compatible.
#
# What counts as one word: anything between spaces that has a letter or a
# number in it. So "don't", "l'homme", "dit-il", "well-known" and "1,250" are
# one word each. Dashes and dots split words even when no space is typed
# (wait--what and wait...what are two words), and a "* * *" or a lone dash is
# not a word. A match starts at a letter and runs to the next gap, so accents
# stored as separate characters (as in Malagasy n + diaeresis) stay inside it.
from __future__ import unicode_literals

import re

WORD = re.compile(
    "[^\\W_]"                                                 # a letter or number
    "(?:[^\\s\u2012\u2013\u2014\u2015\u2026\ufffc.\\-]+"      # up to a space or dash
    "|-(?!-)|\\.(?!\\.))*",                                   # "well-known", "3.5"
    re.UNICODE)


class WordCounter(object):
    """Counts a document paragraph by paragraph and remembers each answer, so
    after a keystroke in a long novel only one paragraph is counted again."""

    def __init__(self):
        self.known = {}  # paragraph -> its number of words

    def count(self, text):
        known, now, total = self.known, {}, 0
        for para in ("%s" % text).split("\n"):
            n = known.get(para)
            if n is None:
                n = len(WORD.findall(para))
            now[para] = n
            total += n
        self.known = now  # forget paragraphs that are gone
        return total


def describe(n):
    return "1 word" if n == 1 else "{:,} words".format(n)
