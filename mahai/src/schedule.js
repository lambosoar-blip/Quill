// When tasks are due. A task counts from `since`: the moment it was set, or the last time it was done.
import { HOUR, DAYS, ymd, trim, clip } from './words.js';

// A task's time belongs to the time zone it was set in, so every device names the same moment, also on a journey.
// Tasks without a zone (Maya's, and older ones) go by the clock of the device.
export const here = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } };
const clocks = new Map();
function clockIn(zone, at) { // what the clock on the wall shows there, as if it were UTC
  if (!clocks.has(zone)) clocks.set(zone, new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  const p = Object.fromEntries(clocks.get(zone).formatToParts(at).map(x => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
function moment(zone, y, m, d, hour, minute) { // m from 0
  if (!zone) return new Date(y, m, d, hour, minute).getTime();
  const wall = Date.UTC(y, m, d, hour, minute), first = wall - (clockIn(zone, wall) - wall);
  return wall - (clockIn(zone, first) - first); // once more, for the days when the clocks change
}
const elsewhere = zone => { if (!zone || zone === here()) return ''; try { clockIn(zone, 0); return zone; } catch { return ''; } };

export const KINDS = ['remind', 'search', 'write'], HOW_OFTEN = ['once', 'hours', 'day', 'weekdays', 'week', 'month'];
// A task with an open date stays on the list until it is done or gets a date. It is kept as a day that never comes,
// so that a MahAi from before this existed simply never finds it due.
const NEVER = '9999-12-31';
export const isOpen = t => t.every === 'once' && t.date === NEVER;
const FIELDS = ['title', 'what', 'kind', 'every', 'time', 'days', 'day', 'hours', 'date', 'zone', 'paused'];
const USED = { once: ['date', 'time'], hours: ['hours'], day: ['time'], weekdays: ['time'], week: ['days', 'time'], month: ['day', 'time'] };
export const rhythm = t => JSON.stringify([t.every, ...(USED[t.every] || []).map(f => t[f])]); // the same for tasks with the same times

export function scheduleWords(t, now) {
  const words = plainWords(t, now), place = t.every !== 'hours' && !isOpen(t) && elsewhere(t.zone);
  return place ? `${words} (${place.split('/').pop().replace(/_/g, ' ')} time)` : words;
}
function plainWords(t, now) {
  if (isOpen(t)) return 'open date';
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
  if (isOpen(t)) return 0;
  if (t.every === 'hours') return after + t.hours * HOUR;
  const [hour, minute] = t.time.split(':').map(Number), zone = elsewhere(t.zone);
  if (t.every === 'once') {
    const [y, m, d] = t.date.split('-').map(Number), once = moment(zone, y, m - 1, d, hour, minute);
    return once > after ? once : 0;
  }
  const now = new Date(after), start = zone ? new Date(clockIn(zone, after)) : new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  for (let i = 0; i < 400; i++) { // the days of the calendar there; UTC only serves to count them
    const day = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + i)), w = day.getUTCDay(), [y, m, d] = [day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()];
    if (!(t.every === 'day' || (t.every === 'weekdays' && w > 0 && w < 6) || (t.every === 'week' && t.days.includes(w)) || (t.every === 'month' && d === Math.min(t.day, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())))) continue;
    const at = moment(zone, y, m, d, hour, minute);
    if (at > after) return at;
  }
  return 0;
}
export const due = t => t.paused ? 0 : nextTime(t, t.since);

// "15:00", also "3:00 PM" or "15h30"; '' when it is no time.
export function readTime(text) {
  const m = /^(\d{1,2})(?:\s*[:.h]\s*(\d{2})(?::\d{2})?)?\s*(?:([ap])\.?\s?m\.?)?$/i.exec(trim(text));
  if (!m || (!m[2] && !m[3])) return '';
  let hour = +m[1];
  if (m[3]) { if (hour < 1 || hour > 12) return ''; hour = hour % 12 + (/p/i.test(m[3]) ? 12 : 0); }
  return hour > 23 || +(m[2] || 0) > 59 ? '' : `${String(hour).padStart(2, '0')}:${m[2] || '00'}`;
}
export function realDate(text) { // 31 February is none
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || ''), d = m && new Date(Date.UTC(+m[1], m[2] - 1, +m[3]));
  return !!d && d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3];
}
// Puts a task together from what was asked and checks it. Gives { task } or { problem }.
export function makeTask(old, asked, now) {
  const t = { ...old };
  for (const f of FIELDS) if (asked[f] !== undefined && asked[f] !== null && asked[f] !== '') t[f] = asked[f];
  t.what = clip(trim(t.what), 1500);
  if (!t.what) return { problem: 'Say what it is about.' };
  t.title = clip(trim(t.title), 60) || clip(t.what, 40);
  if (asked.every === 'open') Object.assign(t, { every: 'once', date: NEVER, time: '09:00' });
  else if (old && isOpen(old) && !asked.date && (asked.every === 'once' || asked.time)) return { problem: 'Choose a date.' };
  t.kind ||= 'remind';
  if (!KINDS.includes(t.kind)) return { problem: 'Choose what to do: remind, search or write.' };
  if (!HOW_OFTEN.includes(t.every)) return { problem: 'Choose how often.' };
  if (t.every === 'hours') t.time ||= '09:00'; // not used
  if (!trim(t.time)) return { problem: 'The time is missing.' };
  if (!(t.time = readTime(t.time))) return { problem: 'The time should look like 08:30.' };
  t.paused = !!t.paused;
  if (t.every === 'hours') { t.hours = Math.round(+t.hours); if (!(t.hours >= 1 && t.hours <= 168)) return { problem: 'Choose between 1 and 168 hours.' }; }
  if (t.every === 'week') { t.days = [...new Set([].concat(t.days || []).map(Number))].filter(d => d >= 0 && d <= 6).sort(); if (!t.days.length) return { problem: 'Choose at least one day.' }; }
  if (t.every === 'month') { t.day = Math.round(+t.day); if (!(t.day >= 1 && t.day <= 31)) return { problem: 'Choose a day from 1 to 31.' }; }
  if (t.every === 'once' && !(t.date = trim(t.date))) return { problem: 'Choose a date.' };
  if (t.every === 'once' && !realDate(t.date)) return { problem: 'There is no such date.' };
  t.since = now;
  if (!t.paused && !isOpen(t) && !nextTime(t, now)) return { problem: 'That moment has already passed.' };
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
