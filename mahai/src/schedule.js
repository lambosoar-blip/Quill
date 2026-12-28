// When tasks are due. A task counts from `since`: the moment it was set, or the last time it was done.
import { HOUR, DAYS, ymd, trim, clip } from './words.js';

export const KINDS = ['remind', 'search', 'write'], HOW_OFTEN = ['once', 'hours', 'day', 'weekdays', 'week', 'month'];
const FIELDS = ['title', 'what', 'kind', 'every', 'time', 'days', 'day', 'hours', 'date', 'paused'];

export function scheduleWords(t, now) {
  switch (t.every) {
    case 'once': return `once, ${t.date === ymd(now) ? 'today' : t.date} at ${t.time}`;
    case 'hours': return t.hours === 1 ? 'every hour' : `every ${t.hours} hours`;
    case 'day': return `every day at ${t.time}`;
    case 'weekdays': return `Monday to Friday at ${t.time}`;
    case 'month': return `every month on day ${t.day} at ${t.time}`;
    default: return `every ${t.days.map(d => DAYS[d]).join(' and ')} at ${t.time}`;
  }
}
export function nextTime(t, after) { // 0 when there is none
  if (t.every === 'hours') return after + t.hours * HOUR;
  const [hour, minute] = t.time.split(':').map(Number);
  if (t.every === 'once') {
    const [y, m, d] = t.date.split('-').map(Number), once = new Date(y, m - 1, d, hour, minute).getTime();
    return once > after ? once : 0;
  }
  const start = new Date(after);
  for (let i = 0; i < 400; i++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, hour, minute), w = day.getDay();
    if (day.getTime() <= after) continue;
    if (t.every === 'day' || (t.every === 'weekdays' && w > 0 && w < 6) || (t.every === 'week' && t.days.includes(w))) return day.getTime();
    if (t.every === 'month' && day.getDate() === Math.min(t.day, new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate())) return day.getTime();
  }
  return 0;
}
export const due = t => t.paused ? 0 : nextTime(t, t.since);

// Puts a task together from what was asked and checks it. Gives { task } or { problem }.
export function makeTask(old, asked, now) {
  const t = { ...old };
  for (const f of FIELDS) if (asked[f] !== undefined && asked[f] !== null && asked[f] !== '') t[f] = asked[f];
  t.what = clip(trim(t.what), 1500);
  if (!t.what) return { problem: 'Say what it is about.' };
  t.title = clip(trim(t.title), 60) || clip(t.what, 40);
  if (!KINDS.includes(t.kind)) t.kind = 'remind';
  if (!HOW_OFTEN.includes(t.every)) return { problem: 'Choose how often.' };
  const time = /^(\d{1,2}):(\d{2})/.exec(trim(t.time || '09:00'));
  if (!time || +time[1] > 23 || +time[2] > 59) return { problem: 'The time should look like 08:30.' };
  t.time = `${time[1].padStart(2, '0')}:${time[2]}`;
  t.paused = !!t.paused;
  if (t.every === 'hours') { t.hours = Math.round(+t.hours); if (!(t.hours >= 1 && t.hours <= 168)) return { problem: 'Choose between 1 and 168 hours.' }; }
  if (t.every === 'week') { t.days = [...new Set([].concat(t.days || []).map(Number))].filter(d => d >= 0 && d <= 6).sort(); if (!t.days.length) return { problem: 'Choose at least one day.' }; }
  if (t.every === 'month') { t.day = Math.round(+t.day); if (!(t.day >= 1 && t.day <= 31)) return { problem: 'Choose a day from 1 to 31.' }; }
  if (t.every === 'once' && !/^\d{4}-\d{2}-\d{2}$/.test(t.date || '')) return { problem: 'Choose a date.' };
  t.since = now;
  if (!t.paused && !nextTime(t, now)) return { problem: 'That moment has already passed.' };
  return { task: t };
}
// The coming times of all tasks, for reminders while the app is closed.
export function coming(tasks, now, most = 150) {
  const list = [];
  for (const t of tasks) {
    let at = due(t);
    for (let i = 0; at && i < 20 && at < now + 60 * 24 * HOUR; i++) { if (at > now) list.push({ at, task: t }); at = nextTime(t, at); }
  }
  return list.sort((a, b) => a.at - b.at).slice(0, most);
}
