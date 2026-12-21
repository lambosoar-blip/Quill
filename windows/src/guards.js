// Guards on AI suggestions: changes Quill never offers, whoever suggested them.
//  - adding or removing a quotation mark
//  - swapping British and American spelling (colour/color, realise/realize, grey/gray...)
//  - changing a capital letter right after dialogue ("Hello," she said / "Hello," She said)

const QUOTE = /["\u201c\u201d\u201e\u00ab\u00bb\u2039\u203a]/;
const SINGLE = /['\u2018\u2019\u201a]/;
const LETTER = /[\p{L}\p{N}]/u;

// quotation marks in a piece of text; an apostrophe between two letters (it's, don't) isn't one
export function quoteCount(text) {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (QUOTE.test(c)) n++;
    else if (SINGLE.test(c)) {
      const before = text[i - 1] || ' ', after = text[i + 1] || ' ';
      if (!(LETTER.test(before) && LETTER.test(after))) n++;
    }
  }
  return n;
}

const PAIRS = [
  ['aluminium', 'aluminum'], ['grey', 'gray'], ['plough', 'plow'], ['programme', 'program'], ['tyre', 'tire'],
  ['kerb', 'curb'], ['mum', 'mom'], ['cheque', 'check'], ['draught', 'draft'], ['pyjamas', 'pajamas'],
  ['sceptic', 'skeptic'], ['sceptical', 'skeptical'], ['mould', 'mold'], ['smoulder', 'smolder'], ['moult', 'molt'],
  ['judgement', 'judgment'], ['ageing', 'aging'], ['learnt', 'learned'], ['spelt', 'spelled'], ['dreamt', 'dreamed'],
  ['burnt', 'burned'], ['spoilt', 'spoiled'], ['leapt', 'leaped'], ['knelt', 'kneeled'], ['whilst', 'while'],
  ['amongst', 'among'], ['storey', 'story'], ['gaol', 'jail'], ['manoeuvre', 'maneuver'], ['moustache', 'mustache'],
  ['cosy', 'cozy'], ['jewellery', 'jewelry'], ['practise', 'practice'], ['licence', 'license'], ['enrol', 'enroll'],
  ['fulfil', 'fulfill'], ['instil', 'instill'], ['skilful', 'skillful'], ['wilful', 'willful'], ['axe', 'ax'],
  ['doughnut', 'donut'], ['arse', 'ass'], ['towards', 'toward'], ['afterwards', 'afterward'], ['backwards', 'backward'],
  ['forwards', 'forward'], ['upwards', 'upward'], ['downwards', 'downward'], ['catalogue', 'catalog'], ['analogue', 'analog'],
  ['dialogue', 'dialog'], ['speciality', 'specialty'], ['artefact', 'artifact'], ['sulphur', 'sulfur'], ['oestrogen', 'estrogen'], ['odour', 'odor'], ['odours', 'odors'],
];
const PAIR_MAP = new Map();
for (const [uk, us] of PAIRS) { PAIR_MAP.set(uk, us); PAIR_MAP.set(us, us); }

// turn a word into one shared spelling, so British and American forms meet
function canon(word) {
  let w = word.toLowerCase();
  // inflected forms of the fixed pairs: greyish, moulds, practised...
  for (const [uk, us] of PAIRS) {
    if (w.startsWith(uk) && w.length - uk.length <= 4) { w = us + w.slice(uk.length); break; }
  }
  w = w.replace(/([a-z])ae([a-z])/g, '$1e$2'); // encyclopaedia, anaesthetic, paediatric
  w = w.replace(/([^aeiou])oe([^aeiosu])/g, '$1e$2'); // foetus, diarrhoea (not does, goes, shoes)
  w = w.replace(/^(.{3,})our(s|ed|ing|ful|less|ite|ites|able|ably|er|ers)?$/, '$1or$2'); // colour, favourite, honourable
  w = w.replace(/^(.{3,})our(i|a)/, '$1or$2'); // humourist, glamourous
  w = w.replace(/^(.{3,})is(e|es|ed|ing|ation|ations|er|ers)$/, '$1iz$2'); // realise, organisation
  w = w.replace(/^(.{2,})ys(e|es|ed|ing)$/, '$1yz$2'); // analyse, paralyse
  w = w.replace(/^(.{2,}[^aeiou])re(s|d)?$/, '$1er$2'); // centre, theatre, metres, centred
  w = w.replace(/^(.{2,})ence(s)?$/, '$1ense$2'); // defence, offence
  w = w.replace(/^(.{3,})ogue(s)?$/, '$1og$2'); // catalogue
  w = w.replace(/^(travel|cancel|model|label|level|fuel|refuel|signal|total|marvel|quarrel|jewel|dial|duel|counsel|channel|tunnel|panel|rival|equal|pedal|shovel|snorkel|libel|grovel|swivel|yodel|unravel|enamel|initial|funnel|bevel|chisel|dishevel|barrel|tranquil)l(ed|ing|er|ers|ist|ists)$/, '$1$2');
  w = w.replace(/^(lik|sal|siz|lov|mov|rat|us|liv|nam|tun|unmistak|unshak)eable$/, '$1able'); // likeable
  w = w.replace(/^(fulfil|instil|enrol|distil)l?ment$/, '$1lment');
  return w;
}

export function isSpellingVariant(a, b) {
  if (!a || !b) return false;
  const x = a.toLowerCase(), y = b.toLowerCase();
  if (x === y) return false;
  if (PAIR_MAP.has(x) && PAIR_MAP.has(y) && PAIR_MAP.get(x) === PAIR_MAP.get(y)) return true;
  return canon(x) === canon(y);
}

function words(t) { return t.match(/[\p{L}\p{M}'\u2019-]+/gu) || []; }

// true when the fix is only a British/American swap of the same words
export function onlySpellingSwap(problem, fix) {
  const a = words(problem), b = words(fix);
  if (!a.length || a.length !== b.length) return false;
  let swapped = false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].toLowerCase() === b[i].toLowerCase()) continue;
    if (!isSpellingVariant(a[i], b[i])) return false;
    swapped = true;
  }
  return swapped;
}

// does the fix change the capital of the first word after a closing quotation mark?
export function capitalAfterDialogue(sentence, start, problem, fix) {
  const before = sentence.slice(0, start).replace(/\s+$/, '');
  if (!before) return false;
  const last = before[before.length - 1];
  if (!QUOTE.test(last) && !/[\u2019']/.test(last)) return false;
  // a closing mark: the one before it is a letter or punctuation, not a space
  const prev = before[before.length - 2] || '';
  if (/\s/.test(prev)) return false;
  const a = problem.trimStart(), b = fix.trimStart();
  if (!a || !b) return false;
  return a[0] !== b[0] && a[0].toLowerCase() === b[0].toLowerCase();
}

// The one check every suggestion goes through. issue: { problem, fix }.
// Returns a reason string when the suggestion is blocked, or null.
export function blockedReason(sentence, issue) {
  const i = sentence.indexOf(issue.problem);
  if (i < 0) return 'not found';
  const after = sentence.slice(0, i) + issue.fix + sentence.slice(i + issue.problem.length);
  if (quoteCount(after) !== quoteCount(sentence)) return 'quotation mark';
  if (onlySpellingSwap(issue.problem, issue.fix)) return 'spelling variant';
  if (capitalAfterDialogue(sentence, i, issue.problem, issue.fix)) return 'capital after dialogue';
  return null;
}

// for rewrites of a whole sentence (the clunky-sentence ideas): keep the dialogue marks as they were
export function rewriteAllowed(sentence, rewrite) {
  if (!rewrite || rewrite.trim() === sentence.trim()) return false;
  return quoteCount(rewrite) === quoteCount(sentence);
}

// Tidy an AI rewrite so it keeps the writer's choices: their British or American
// spellings, and the small letter after a line of dialogue.
export function fixRewrite(sentence, rewrite) {
  if (!rewrite) return rewrite;
  const original = sentence.match(/[\p{L}\p{M}'\u2019-]+/gu) || [];
  let out = rewrite.replace(/[\p{L}\p{M}'\u2019-]+/gu, (w) => {
    if (original.includes(w)) return w;
    const twin = original.find((o) => isSpellingVariant(o, w));
    if (!twin) return w;
    // keep the rewrite's capital if it moved the word to the start
    return /^\p{Lu}/u.test(w) && !/^\p{Lu}/u.test(twin) ? twin[0].toUpperCase() + twin.slice(1) : twin;
  });
  // "Hello," she said  ->  never "Hello," She said
  const lowerAfter = new Set();
  const re = /["\u201d\u2019']\s+(\p{Ll}[\p{L}'\u2019]*)/gu;
  let m;
  while ((m = re.exec(sentence))) lowerAfter.add(m[1]);
  out = out.replace(/(["\u201d\u2019']\s+)(\p{Lu})([\p{L}'\u2019]*)/gu, (all, pre, first, rest) => {
    const w = first.toLowerCase() + rest;
    return lowerAfter.has(w) ? pre + w : all;
  });
  return out;
}
