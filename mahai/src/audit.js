// Looking for slips in a workbook, by fixed rules, cell by cell. Gemini only judges and explains what is found here.
// A sheet: { name, hidden, hiddenRows: [1..], hiddenCols: [1..], cells: Map('row,col' -> { r, c, f, v, e }) }
//   f: the formula in A1 style with its '=', v: the value, e: an error such as #REF!
export const colName = c => { let s = ''; for (; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s; };
export const colNumber = name => [...name].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
export const address = (r, c) => colName(c) + r;
const key = (r, c) => `${r},${c}`;

// Pieces of a formula: strings and quoted sheet names, references, everything else.
const PIECES = /"(?:[^"]|"")*"|'(?:[^']|'')*'!|(?<![\w.$])(\$?)([A-Z]{1,3})(\$?)(\d{1,7})(?![\w(.!])|(?<![\w.$:])(\$?)([A-Z]{1,3}):(\$?)([A-Z]{1,3})(?![\w(.!])/g;
// The same formula copied to another cell gives the same text here, as in Excel's R1C1 style.
export function relative(formula, r, c) {
  const row = (fixed, n) => fixed ? `R${n}` : `R[${n - r}]`, col = (fixed, name) => fixed ? `C${colNumber(name)}` : `C[${colNumber(name) - c}]`;
  return formula.replace(PIECES, (all, fc, cn, fr, rn, f1, c1, f2, c2) => cn ? row(fr, +rn) + col(fc, cn) : c1 ? `${col(f1, c1)}:${col(f2, c2)}` : all);
}
export function moved(formula, down, right) { // the formula as Excel would copy it
  const col = (fixed, name) => fixed ? `$${name}` : colName(Math.max(1, colNumber(name) + right));
  return formula.replace(PIECES, (all, fc, cn, fr, rn, f1, c1, f2, c2) => cn ? `${col(fc, cn)}${fr ? `$${rn}` : Math.max(1, +rn + down)}` : c1 ? `${col(f1, c1)}:${col(f2, c2)}` : all);
}
const isNumber = cell => typeof cell?.v === 'number';
const isYear = v => Number.isInteger(v) && v >= 1950 && v <= 2100;
const looksNumeric = s => typeof s === 'string' && /^\s*[-+(]?[\s\u00a0\u202f]*(?:\d{1,3}(?:[ ,.\u00a0\u202f]\d{3})+|\d+)(?:[.,]\d+)?\s*%?\)?\s*$/.test(s) && !/^\s*0\d/.test(s) && s.replace(/\D/g, '').length < 12;
const USUAL = new Set([0, 1, 2, 3, 4, 7, 10, 12, 24, 30, 31, 52, 60, 90, 100, 360, 365, 366, 1000, 10000, 1000000]);
const show = v => typeof v === 'number' ? String(+v.toPrecision(10)) : String(v);

function look(sheet) {
  const { cells } = sheet, found = [], at = (r, c) => cells.get(key(r, c)), rel = new Map();
  const add = (cell, kind, certainty, text, same = '') => found.push({ sheet: sheet.name, r: cell.r, c: cell.c, kind, certainty, text, same });
  for (const [k, x] of cells) if (x.f) rel.set(k, relative(x.f, x.r, x.c));
  const form = (r, c) => rel.get(key(r, c));

  for (const x of cells.values()) {
    const { r, c } = x, mine = form(r, c);
    if (x.e) add(x, 'error', 'certain', `shows ${x.e}${x.f ? ` (${x.f})` : ''}`, x.e);
    let told = false;
    for (const [dr, dc, where] of [[0, 1, 'row'], [1, 0, 'column']]) {
      if (told) break;
      const back = form(r - dr, c - dc), next = form(r + dr, c + dc);
      if (!mine && isNumber(x) && !isYear(x.v)) {
        let runBack = 0, runNext = 0;
        while (back && form(r - dr * (runBack + 1), c - dc * (runBack + 1)) === back) runBack++;
        while (next && form(r + dr * (runNext + 1), c + dc * (runNext + 1)) === next) runNext++;
        const between = back && back === next, end = runBack >= 3 || runNext >= 3;
        if (between || end) {
          const near = back && (between || runBack >= 3) ? at(r - dr, c - dc) : at(r + dr, c + dc);
          add(x, 'typed', between ? 'likely' : 'possible', `is the typed number ${show(x.v)}, while ${between ? 'the cells on both sides' : `the ${near === at(r - dr, c - dc) ? runBack : runNext} cells beside it`} in the ${where} are the same formula (${address(near.r, near.c)}: ${near.f})`);
          told = true;
        }
      } else if (mine && back && back === next && back !== mine) {
        const across = [form(r - dc, c - dr), form(r + dc, c + dr)]; // a line of totals differs from its neighbours for a good reason
        if (across.includes(mine)) continue;
        const near = at(r - dr, c - dc);
        add(x, 'different', 'likely', `has ${x.f}, which does not follow the pattern on both sides in the ${where} (${address(near.r, near.c)}: ${near.f})`);
        told = true;
      }
    }
    if (mine) {
      for (const m of x.f.matchAll(/\bSUM\(\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)\)/g)) {
        const c1 = colNumber(m[1]), r1 = +m[2], c2 = colNumber(m[3]), r2 = +m[4], missed = [];
        const counts = (rr, cc) => { const y = at(rr, cc); return isNumber(y) && !(isYear(y.v) && !y.f) ? y : null; };
        if (c1 === c2 && c1 === c && r2 < r) {
          for (let i = r2 + 1; i < r && i <= r2 + 50; i++) if (counts(i, c)) missed.push(address(i, c));
          if (counts(r1 - 1, c) && !/\bSUM\(|\bSUBTOTAL\(/.test(at(r1 - 1, c).f || '')) missed.unshift(address(r1 - 1, c));
        } else if (r1 === r2 && r1 === r && c2 < c) {
          for (let i = c2 + 1; i < c && i <= c2 + 50; i++) if (counts(r, i)) missed.push(address(r, i));
          if (counts(r, c1 - 1)) missed.unshift(address(r, c1 - 1));
        }
        if (missed.length) add(x, 'short', 'likely', `adds up ${m[0].slice(4, -1).replace(/\$/g, '')} but leaves out ${missed.slice(0, 6).join(', ')}${missed.length > 6 ? ` and ${missed.length - 6} more` : ''}`);
      }
      const bare = x.f.replace(PIECES, all => all.startsWith('"') ? '""' : 'X');
      const inside = [...bare.matchAll(/(?:[*/+\-^]\s*|[=(,;]\s*(?=[\d.]+%?\s*[*/+\-^]))(\d+(?:\.\d+)?|\.\d+)(%?)(?![\w.])/g)].filter(m => m[2] || !USUAL.has(+m[1])).map(m => m[1] + m[2]);
      if (inside.length) add(x, 'buried', 'possible', `has ${[...new Set(inside)].join(' and ')} written inside the formula (${x.f}); a cell of its own would be easier to see and change`, mine);
      if (/\[[^\]]+\.xl\w*\]/i.test(x.f) || /\[\d+\]/.test(x.f.replace(/\w\[[^\]]*\]/g, ''))) add(x, 'link', 'certain', `takes its value from another file (${x.f})`, 'link');
    } else if (looksNumeric(x.v)) {
      const near = [[-1, 0], [1, 0], [0, -1], [0, 1]].filter(([a, b]) => isNumber(at(r + a, c + b))).length;
      if (near) add(x, 'text', 'likely', `holds \u201c${String(x.v).trim()}\u201d as text, so totals skip it`);
    }
  }
  return found;
}
const ORDER = ['error', 'typed', 'short', 'different', 'text', 'link', 'buried', 'hidden'];
// Findings side by side that say the same become one.
function gather(list) {
  const out = [];
  for (const line of ['down', 'across']) {
    const rest = [];
    list.sort((a, b) => line === 'down' ? a.c - b.c || a.r - b.r : a.r - b.r || a.c - b.c);
    for (const f of list) {
      const last = rest.at(-1), one = last && last.kind === f.kind && f.same && last.same === f.same;
      if (one && line === 'down' && last.c === f.c && last.r2 + 1 === f.r && last.c2 === f.c) last.r2 = f.r;
      else if (one && line === 'across' && last.r === f.r && last.r2 === (f.r2 ?? f.r) && last.c2 + 1 === f.c) last.c2 = f.c2 ?? f.c;
      else rest.push({ ...f, r2: f.r2 ?? f.r, c2: f.c2 ?? f.c });
    }
    list = rest;
  }
  for (const f of list) out.push({ sheet: f.sheet, cell: address(f.r, f.c) + (f.r2 > f.r || f.c2 > f.c ? `:${address(f.r2, f.c2)}` : ''), kind: f.kind, certainty: f.certainty, text: f.text });
  return out;
}
export function audit(sheets) {
  const all = [];
  let cells = 0, formulas = 0;
  for (const sheet of sheets) {
    cells += sheet.cells.size; for (const x of sheet.cells.values()) if (x.f) formulas++;
    all.push(...gather(look(sheet)));
    const hidden = [sheet.hidden && 'the whole sheet is hidden', sheet.hiddenRows?.length && `hidden rows ${ranges(sheet.hiddenRows)}`, sheet.hiddenCols?.length && `hidden columns ${ranges(sheet.hiddenCols, colName)}`].filter(Boolean);
    if (hidden.length && sheet.cells.size) all.push({ sheet: sheet.name, cell: '', kind: 'hidden', certainty: 'certain', text: hidden.join('; ') });
  }
  all.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  return { cells, formulas, findings: all };
}
function ranges(list, name = String) {
  const out = [];
  for (const n of [...list].sort((a, b) => a - b)) { const last = out.at(-1); if (last && last[1] + 1 === n) last[1] = n; else out.push([n, n]); }
  return out.slice(0, 12).map(([a, b]) => a === b ? name(a) : `${name(a)} to ${name(b)}`).join(', ') + (out.length > 12 ? ' and more' : '');
}

// A sheet as text for Gemini: one line for each row, formulas shown with their results.
export function sheetText(sheet, most = 60000) {
  const rows = new Map();
  for (const x of sheet.cells.values()) { if (!rows.has(x.r)) rows.set(x.r, []); rows.get(x.r).push(x); }
  let out = `Sheet \u201c${sheet.name}\u201d${sheet.hidden ? ' (hidden)' : ''}\n`;
  for (const [, list] of [...rows].sort((a, b) => a[0] - b[0])) {
    const line = list.sort((a, b) => a.c - b.c).map(x => `${address(x.r, x.c)}: ${x.e || (typeof x.v === 'string' ? x.v.replace(/\s+/g, ' ').slice(0, 400) : show(x.v ?? ''))}${x.f ? ` {${x.f.slice(0, 200)}}` : ''}`).join(' | ');
    if (out.length + line.length > most) return `${out}(The sheet goes on; ask for a range to see more.)\n`;
    out += `${line}\n`;
  }
  return out;
}
