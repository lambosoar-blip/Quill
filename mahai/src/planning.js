// The tasks as a planning: a document of days, a week or a month. MahAi and the calendar page show the same.
import { isOpen, nextTime, scheduleWords } from './schedule.js';
import { hm, trim } from './words.js';
import { addDays, between, dayStart, days, monthDays, open, throughout, waiting, weekStart } from './plan.js';

const el = (tag, cls, ...inside) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...inside.filter(x => x != null && x !== '')); return n; };
const press = (cls, act, ...inside) => { const b = el('button', cls, ...inside); b.type = 'button'; b.onclick = act; return b; };
const say = (t, how) => new Intl.DateTimeFormat('en-GB', how).format(t);
export const KIND = { remind: 'Reminder', search: 'Look-up', write: 'Writing' };
const PARTS = [['Morning', 0, 12], ['Afternoon', 12, 17], ['Evening', 17, 24]], SPAN = 14;

// pick(task, { at, done }): one was tapped. moved(): another day or view was chosen inside, so draw again.
export function createPlanning({ pick, moved }) {
  let view = 'plan', at = Date.now(), day = dayStart(Date.now());
  const openOne = t => press('pitem popen', () => pick(t, {}), el('span', '', el('strong', '', t.title), trim(t.what) && t.what !== t.title ? el('small', '', t.what) : null), el('em', '', KIND[t.kind]));
  const openStrip = all => { const some = open(all); return some.length ? el('section', 'pshelf', el('h3', '', 'Open date'), ...some.map(t => press(`bit ${t.kind}`, () => pick(t, {}), el('strong', '', t.title)))) : null; };
  const cls = x => `${x.task.kind}${x.done ? ' pdone' : ''}`;
  const bit = x => press(`bit ${cls(x)}`, () => pick(x.task, x), el('time', '', hm(x.at)), ' ', el('strong', '', x.task.title));
  const key = () => el('p', 'pkey', ...Object.entries(KIND).map(([k, words]) => el('span', k, words)));
  const range = (from, to) => { const a = new Date(from), b = new Date(to), year = { day: 'numeric', month: 'long', year: 'numeric' }; return `${say(from, a.getFullYear() !== b.getFullYear() ? year : a.getMonth() !== b.getMonth() ? { day: 'numeric', month: 'long' } : { day: 'numeric' })} to ${say(to, year)}`; };
  
  function planning(all, now, repeats) {
    const from = dayStart(at), list = days(between(all, from, addDays(from, SPAN), now, repeats), from, SPAN), today = dayStart(now), box = el('section', 'psheet', el('h2', 'ptitle', 'Planning'), el('p', 'psub', range(from, addDays(from, SPAN - 1))));
    let free = [];
    const gap = () => { if (free.length) box.append(el('section', 'pday', el('h2', '', el('span', '', free.length === 1 ? say(free[0], { weekday: 'long', day: 'numeric' }) : `${say(free[0], { weekday: 'short', day: 'numeric' })} to ${say(free.at(-1), { weekday: 'short', day: 'numeric' })}`)), el('p', 'pfree', 'Nothing planned'))); free = []; };
    for (const d of list) {
      if (!d.items.length && d.at !== today) { free.push(d.at); continue; }
      gap();
      box.append(el('section', `pday${d.at === today ? ' pnow' : ''}`, el('h2', '', el('b', '', String(new Date(d.at).getDate())), say(d.at, { weekday: 'long' }), el('br'), el('span', '', d.at === today ? 'Today' : say(d.at, { month: 'long' }))),
        el('div', '', ...(d.items.length ? d.items.map(x => press(`pitem ${x.done ? 'pdone' : ''}`, () => pick(x.task, x), el('time', '', hm(x.at)), el('span', '', el('strong', '', x.task.title), trim(x.task.what) && x.task.what !== x.task.title ? el('small', '', x.task.what) : null), el('em', '', [x.done ? 'Done' : KIND[x.task.kind], x.task.every === 'once' ? '' : 'repeats'].filter(Boolean).join(', ')))) : [el('p', 'pfree', 'Nothing planned today')]))));
    }
    gap();
    const later = between(all, addDays(from, SPAN), addDays(from, 400), now, false), still = waiting(all), some = open(all);
    if (some.length) box.append(el('section', 'pday', el('h2', '', 'Open date'), el('div', '', ...some.map(openOne))));
    if (later.length || still.length) box.append(el('section', 'paside', ...(later.length ? [el('h2', '', 'Later, once'), el('ul', '', ...later.map(x => el('li', '', `${say(x.at, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}, ${hm(x.at)}: ${x.task.title}`)))] : []), ...(still.length ? [el('h2', '', 'Paused'), el('ul', '', ...still.map(t => el('li', '', `${t.title}, ${isOpen(t) ? 'open date' : t.every === 'once' ? `${say(nextTime(t, 0), { weekday: 'short', day: 'numeric', month: 'long' })}, ${t.time}` : scheduleWords(t, now)}`)))] : [])));
    return box;
  }
  function week(all, now, repeats) {
    const from = weekStart(at), list = days(between(all, from, addDays(from, 7), now, repeats), from, 7), today = dayStart(now), mark = d => d.at === today ? 'pnow' : '';
    return el('section', 'print-wide', el('h2', 'ptitle', range(from, addDays(from, 6))), el('p', 'psub', `${list.reduce((n, d) => n + d.items.length, 0) || 'Nothing'} planned this week`), el('div', 'pwide', el('table', 'pweek',
      el('thead', '', el('tr', '', el('th', 'ppart'), ...list.map(d => el('th', mark(d), el('b', '', String(new Date(d.at).getDate())), say(d.at, { weekday: 'long' }))))),
      el('tbody', '', ...PARTS.map(([name, a, b]) => el('tr', '', el('th', 'ppart', name), ...list.map(d => el('td', mark(d), ...d.items.filter(x => { const h = new Date(x.at).getHours(); return h >= a && h < b; }).map(bit)))))))), key());
  }
  function month(all, now, repeats) {
    const m = monthDays(at), list = days(between(all, m.from, addDays(m.from, m.count), now, repeats), m.from, m.count), today = dayStart(now), rows = [];
    for (let i = 0; i < list.length; i += 7) rows.push(el('tr', '', ...list.slice(i, i + 7).map(d => el('td', `${new Date(d.at).getMonth() === m.month ? '' : 'pout'} ${d.at === today ? 'pnow' : ''}`, el('span', 'pn', String(new Date(d.at).getDate())), ...d.items.slice(0, d.items.length > 4 ? 3 : 4).map(bit), d.items.length > 4 ? press('link pmore', () => { at = d.at; view = 'plan'; moved(); }, `${d.items.length - 3} more`) : null))));
    return el('section', 'print-wide', el('h2', 'ptitle', say(at, { month: 'long', year: 'numeric' })), el('div', 'pwide', el('table', 'pmonth', el('thead', '', el('tr', '', ...list.slice(0, 7).map(d => el('th', '', say(d.at, { weekday: 'long' }))))), el('tbody', '', ...rows))), key());
  }
  return {
    // { page, same }: same is text that changes only when the drawing would
    draw(all, now, repeats, empty) {
      const often = throughout(all);
      if (dayStart(now) !== day) { if (dayStart(at) === day) at = now; day = dayStart(now); }
      const page = all.length ? { plan: planning, week, month }[view](all, now, repeats) : el('section', 'psheet', el('h2', 'ptitle', 'Planning'), el('p', 'psub', empty));
      if (often.length && repeats) page.prepend(el('p', 'pstrip', `All day long: ${often.map(t => `${t.title}, ${scheduleWords(t, now)}`).join('; ')}`)); // inside the page, so it prints on the same sheet
      if (all.length && view !== 'plan') page.append(...[openStrip(all)].filter(Boolean));
      return page;
    },
    mark: () => [view, at], view: () => view, show(v) { view = v; }, today() { at = Date.now(); },
    move(n) { if (view === 'month') { const d = new Date(at); at = new Date(d.getFullYear(), d.getMonth() + n, 1).getTime(); } else at = addDays(at, n * (view === 'week' ? 7 : SPAN)); }
  };
}
