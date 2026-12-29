// What falls on which day. Without a screen, so it can be tested by itself.
import { isOpen, nextTime, scheduleWords } from './schedule.js';
import { DAY, MIN, ymd } from './words.js';

export const dayStart = t => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
export const addDays = (t, n) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); }; // also when a day has 23 hours
export const weekStart = t => addDays(t, -((new Date(t).getDay() + 6) % 7)); // Monday
export const good = t => { try { scheduleWords(t, 0); if (t.every === 'hours' ? !(t.hours >= 1) : !/^\d\d:\d\d$/.test(t.time)) return false; nextTime(t, Date.now()); return !!t.title; } catch { return false; } };

// Every task that falls between two moments: { at, task, done }. MahAi keeps no list of when repeating tasks were done
// before today, so they are shown from today on; what was planned once stays on its day.
export function between(tasks, from, to, now, repeats = true) {
  const list = [], today = dayStart(now);
  for (const t of tasks) {
    if (t.every === 'hours' || (t.paused && !t.done) || isOpen(t)) continue;
    if (t.every === 'once') { const at = nextTime(t, 0); if (at >= from && at < to) list.push({ at, task: t, done: !!t.done || t.last >= at }); continue; }
    if (!repeats || t.done) continue;
    for (let at = nextTime(t, Math.max(from, today) - 1), n = 0; at && at < to && n < 500; at = nextTime(t, at), n++) { const done = at <= now && (t.last || 0) >= at - MIN; if (done || at > (t.since || 0)) list.push({ at, task: t, done }); } // an hour that had passed when it was set was never planned
  }
  return list.sort((a, b) => a.at - b.at || a.task.title.localeCompare(b.task.title));
}
export function days(list, from, count) { // a list for each day, the empty ones too
  const by = new Map(Array.from({ length: count }, (_, i) => [ymd(addDays(from, i)), []]));
  for (const x of list) by.get(ymd(x.at))?.push(x);
  return [...by.values()].map((items, i) => ({ at: addDays(from, i), items }));
}
export const throughout = tasks => tasks.filter(t => t.every === 'hours' && !t.paused);
export const open = tasks => tasks.filter(t => isOpen(t) && !t.done && !t.paused);
export const waiting = tasks => tasks.filter(t => t.paused && !t.done);
export const monthDays = t => { const d = new Date(t), first = new Date(d.getFullYear(), d.getMonth(), 1).getTime(), from = weekStart(first), last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getTime(); return { from, count: Math.round((dayStart(last) - from) / DAY) + 1 > 35 ? 42 : Math.round((dayStart(last) - from) / DAY) + 1 > 28 ? 35 : 28, month: d.getMonth() }; };

export function example(now) { // what the page shows before a code is entered
  const on = n => ymd(addDays(now, n)), t = (title, what, kind, every, time, more = {}) => ({ id: title, title, what, kind, every, time, since: now - DAY, ...more });
  return [
    t('Board pack to the printer', 'Send the final board pack to the printer. Check page 14 first.', 'remind', 'once', '10:30', { date: on(1) }), t('Call the bank', 'Call the bank about the new credit line.', 'remind', 'once', '15:00', { date: on(1) }),
    t('Flight to Mauritius', 'Leave for the airport. Passport is in the blue folder.', 'remind', 'once', '05:45', { date: on(4) }), t('Contract with the supplier', 'The offer ends today.', 'remind', 'once', '16:00', { date: on(9) }), t('Birthday of the accountant', 'Flowers, not chocolate.', 'remind', 'once', '08:30', { date: on(16) }),
    t('Morning overview', 'Write what is on today, and what I am likely to forget.', 'write', 'weekdays', '07:30'), t('Vanilla prices', 'Look up what changed in vanilla export prices.', 'search', 'week', '08:00', { days: [1, 4] }), t('Team meeting', 'Team meeting in ten minutes. Bring the open points.', 'remind', 'week', '09:50', { days: [1] }),
    t('Weekly report', 'Draft the weekly report from my notes.', 'write', 'week', '16:30', { days: [5] }), t('Payroll', 'Approve the payroll.', 'remind', 'month', '11:00', { day: 27 }), t('Look up from the screen', 'Stand up for two minutes.', 'remind', 'hours', '09:00', { hours: 2 }), t('Dentist', 'Find a date with the dentist.', 'remind', 'once', '12:00', { date: on(20), paused: true }), t('New chairs for the meeting room', 'Ask two suppliers for a price.', 'remind', 'once', '09:00', { date: '9999-12-31' })
  ];
}
