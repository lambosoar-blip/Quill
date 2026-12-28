// Dates, times and small pieces of text.
export const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const two = n => String(n).padStart(2, '0');
export const ymd = t => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
export const hm = t => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
// The time elsewhere, so that she neither guesses nor has to look it up.
const CITIES = { 'New York': 'America/New_York', 'Los Angeles': 'America/Los_Angeles', 'S\u00e3o Paulo': 'America/Sao_Paulo', London: 'Europe/London', Paris: 'Europe/Paris', Johannesburg: 'Africa/Johannesburg', Antananarivo: 'Indian/Antananarivo', Mauritius: 'Indian/Mauritius', Dubai: 'Asia/Dubai', Mumbai: 'Asia/Kolkata', Singapore: 'Asia/Singapore', Beijing: 'Asia/Shanghai', Tokyo: 'Asia/Tokyo', Sydney: 'Australia/Sydney' };
export const elsewhere = t => Object.entries(CITIES).map(([city, timeZone]) => `${city} ${new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(t).replace(',', '')}`).join(', ') + `, UTC ${new Date(t).toISOString().slice(11, 16)}`;
export const longDate = t => { const d = new Date(t); return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${hm(t)}`; };
export function dayName(t, now) {
  const start = x => { const d = new Date(x); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  const gap = Math.round((start(t) - start(now)) / DAY), d = new Date(t);
  if (gap >= -1 && gap <= 1) return ['Yesterday', 'Today', 'Tomorrow'][gap + 1];
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}
export function span(ms) {
  if (ms < 2 * MIN) return 'a moment';
  if (ms < 90 * MIN) return `${Math.round(ms / MIN)} minutes`;
  return ms < 36 * HOUR ? `${Math.round(ms / HOUR)} hours` : `${Math.round(ms / DAY)} days`;
}
export const trim = s => String(s ?? '').trim();
export const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? `${s.slice(0, n - 1)}\u2026` : s; };
export const isWeb = url => /^https?:\/\/[^\s"'<>]+$/i.test(url || '');
export const siteOf = url => (/^https?:\/\/(?:www\.)?([^/:?#]+)/i.exec(url) || [])[1] || '';
export const spoken = text => trim(String(text).replace(/```\w*\n?/g, '').replace(/\[\d+\]/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, '')
  .replace(/[*_`#>|]+/g, '').replace(/\p{Extended_Pictographic}/gu, '').replace(/[ \t]+([.,;:!?])/g, '$1').replace(/[ \t]{2,}/g, ' '));
