// Nuage, the weather. It has no internet of its own: it asks the page it runs in, which is Maya OS, and gets an answer only
// because app.json says that it needs the weather. Opened by itself it shows an invented sample and says so.
const $ = i => document.getElementById(i), SAMPLE = window.parent === window;
let asked = 0; const waits = {};
const ask = q => new Promise(done => {   // always answers: with what Maya OS says, or with a problem in words
  const id = ++asked; waits[id] = a => { clearTimeout(late); delete waits[id]; done(a); };
  const late = setTimeout(() => waits[id]({ problem: 'Maya OS didn’t answer. Nuage needs version 1.7.4 or later.' }), 45e3); window.parent.postMessage({ maya: 'weather', id, ...q }, '*');
});
addEventListener('message', e => { const d = e.data; if (!SAMPLE && e.source === window.parent && d && d.maya === 'weather' && waits[d.id]) waits[d.id](d); });
const HOUR = 3600, KEY = 'nuage.v1', MOST = 12, FRESH = 30 * 60e3, OLD = 60 * 60e3, GONE = 72 * HOUR * 1e3;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const num = v => typeof v === 'number' && isFinite(v) ? v : null, word = (v, n = 80) => typeof v === 'string' ? v.trim().slice(0, n) : '';
const clock = () => Date.now();

/* ---------- what is kept ---------- */
let state = { places: [], shown: 0, f: false };
const same = (a, b) => a.lat.toFixed(2) === b.lat.toFixed(2) && a.lon.toFixed(2) === b.lon.toFixed(2);
const spot = p => { const lat = num(p && p.lat), lon = num(p && p.lon), name = word(p && p.name); return name && lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { name, region: word(p.region), country: word(p.country), lat, lon } : null; };
// Open-Meteo's own answer, as Maya OS passes it on, turned into rows of plain numbers. Its times are the place's own.
const NOW = { temp: 'temperature_2m', feels: 'apparent_temperature', humidity: 'relative_humidity_2m', day: 'is_day', code: 'weather_code', wind: 'wind_speed_10m', gust: 'wind_gusts_10m', dir: 'wind_direction_10m' };
const HOURS = { temp: 'temperature_2m', chance: 'precipitation_probability', rain: 'precipitation', code: 'weather_code', wind: 'wind_speed_10m', day: 'is_day' };
const DAYS = { code: 'weather_code', max: 'temperature_2m_max', min: 'temperature_2m_min', rain: 'precipitation_sum', chance: 'precipitation_probability_max', wind: 'wind_speed_10m_max', uv: 'uv_index_max', rise: 'sunrise', set: 'sunset' };
const taken = (f, made) => {
  if (!f || typeof f !== 'object') return null; const offset = num(f.utc_offset_seconds) || 0, stamp = t => { if (typeof t !== 'string') return num(t); const n = Date.parse(t + (t.length < 11 ? 'T00:00Z' : 'Z')); return isNaN(n) ? null : n / 1e3 - offset; };
  const rows = (o, map) => o && Array.isArray(o.time) ? o.time.map((t, i) => { const r = { time: stamp(t) }; for (const k in map) { const v = Array.isArray(o[map[k]]) ? o[map[k]][i] : null; r[k] = k === 'rise' || k === 'set' ? stamp(v) : v; } return r; }) : [];
  const now = f.current ? { time: stamp(f.current.time) } : null; if (now) for (const k in NOW) now[k] = f.current[NOW[k]];
  return sound({ at: made, zone: f.timezone, offset, now, hours: rows(f.hourly, HOURS), days: rows(f.daily, DAYS) });
};
// Every forecast is looked over, whether it is new or was kept.
const sound = w => {
  if (!w || num(w.at) === null || !Array.isArray(w.hours) || !Array.isArray(w.days)) return null;
  const row = (o, keys) => { const r = { time: num(o && o.time) }; for (const k of keys) r[k] = num(o && o[k]); return r; }, list = (a, n, map) => a.slice(0, n).map(o => row(o, Object.keys(map))).filter(o => o.time !== null).sort((x, y) => x.time - y.time);
  const hours = list(w.hours, 200, HOURS), days = list(w.days, 9, DAYS); if (!hours.length || !days.length) return null;
  const now = w.now && num(w.now.time) !== null ? row(w.now, Object.keys(NOW)) : null, lit = t => { const d = days.filter(x => x.time <= t).pop(); return !d || d.rise === null || d.set === null ? null : t >= d.rise && t < d.set ? 1 : 0; };
  for (const h of hours) if (h.day === null) h.day = lit(h.time + HOUR / 2); if (now && now.day === null) now.day = lit(now.time);
  return { at: w.at, zone: word(w.zone), offset: num(w.offset) || 0, now, hours, days };
};
const keep = () => { if (!SAMPLE) try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} };
if (!SAMPLE) try {
  const k = JSON.parse(localStorage.getItem(KEY)) || {};
  for (const p of Array.isArray(k.places) ? k.places.slice(0, MOST) : []) { const s = spot(p); if (s) { s.last = sound(p.last); state.places.push(s); } }
  state.shown = Math.max(0, Math.min(state.places.length - 1, Math.floor(num(k.shown) || 0))); state.f = k.f === true;
} catch (e) {}

/* ---------- words and numbers ---------- */
const WORDS = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy', 45: 'Fog', 48: 'Freezing fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Light showers', 81: 'Showers', 82: 'Violent showers', 85: 'Snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm with hail', 97: 'Heavy thunderstorm', 99: 'Thunderstorm with heavy hail' };
const says = c => WORDS[c] || 'Unknown sky', snowy = c => c >= 71 && c <= 77 || c === 85 || c === 86, falls = c => c >= 51;
const r0 = n => Math.round(n) + 0, deg = t => t === null ? '–' : r0(state.f ? t * 9 / 5 + 32 : t) + '°';
const speed = v => v === null ? '–' : state.f ? r0(v / 1.609344) + ' mph' : r0(v) + ' km/h';
const wet = m => m === null ? '–' : state.f ? (m > 0 && m < .254 ? 'under 0.01 in' : (m / 25.4).toFixed(m ? 2 : 0) + ' in') : m > 0 && m < .1 ? 'under 0.1 mm' : (m >= 10 ? r0(m) : +m.toFixed(1)) + ' mm';
const wind = d => d === null ? '' : ', ' + ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round((d % 360 + 360) % 360 / 45) % 8];
// Times are the place's own. If this computer doesn't know the place's time zone, the offset that came along serves.
const makers = {};
const at = (w, t, opts) => { const make = z => { const k = z + JSON.stringify(opts); return makers[k] = makers[k] || new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: z }); }; try { if (w.zone) return make(w.zone).format(t * 1e3); } catch (e) {} return make('UTC').format((t + w.offset) * 1e3); };
const hm = (w, t) => at(w, t, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), date = (w, t) => at(w, t, { year: 'numeric', month: '2-digit', day: '2-digit' });
const dayName = (w, t, long) => { const n = clock() / 1e3; if (date(w, t) === date(w, n)) return 'Today'; if (date(w, t) === date(w, n + 24 * HOUR)) return 'Tomorrow'; return at(w, t, long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric' }); };
const ago = ms => { const m = Math.round(ms / 60e3), h = Math.round(m / 60); return m < 1 ? 'just now' : m < 60 ? m + (m === 1 ? ' minute' : ' minutes') + ' ago' : h < 48 ? h + (h === 1 ? ' hour' : ' hours') + ' ago' : Math.round(h / 24) + ' days ago'; };
const when = ms => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) + ' at ' + new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/* ---------- the colour of the sky, hour by hour ---------- */
const sky = (c, day, edge) => {
  const n = day === 0;
  if (c === null) return '#3a4447';
  if (c >= 95) return n ? '#3a3553' : '#5c567c';
  if (snowy(c)) return n ? '#6d7d8a' : '#dbe5e8';
  if (c === 65 || c === 82 || c === 67) return n ? '#1d3342' : '#2f4f66';
  if (falls(c)) return n ? '#263f4f' : c < 60 || c === 80 ? '#7f9aa7' : '#47697f';
  if (c === 45 || c === 48) return n ? '#4b5557' : '#bcc2bd';
  if (edge && c < 3) return '#e6a878';
  if (c === 3) return n ? '#2c373d' : '#a3b0b4';
  if (c === 2) return n ? '#21303d' : '#9cc5d8';
  return n ? '#15233c' : '#74b6db';
};
const light = h => { const v = [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255).map(x => x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
const inkOn = h => light(h) > .19 ? '#0b151b' : '#f6f9f8';
// Rain and showers are counted over the hour before each time, so a slot takes them from the hour that follows.
const slotsOf = w => w.hours.map((h, i) => {
  const n = w.hours[i + 1] && w.hours[i + 1].time - h.time === HOUR ? w.hours[i + 1] : null, code = n && n.code !== null && (falls(n.code) || falls(h.code)) ? n.code : h.code;
  const edge = w.days.some(d => [d.rise, d.set].some(t => t !== null && t >= h.time && t < h.time + HOUR));
  return { time: h.time, temp: h.temp, wind: h.wind, day: h.day, code, rain: n ? n.rain : null, chance: n ? n.chance : null, sky: sky(code, edge ? 1 : h.day, edge) };
});

/* ---------- drawings, still ---------- */
const PATH = 'M60 118a27 27 0 0 1 1-54 40 40 0 0 1 77-8 31 31 0 0 1 6 62z';
const drawing = (c, day) => {
  const col = sky(c, day, false), dark = light(col) < .19, cloud = c >= 95 || falls(c) && !snowy(c) ? (dark ? '#8a9aa3' : '#dfe7e9') : dark ? '#75848c' : snowy(c) ? '#a9bbc4' : '#f4f7f6';
  const orb = day === 0 ? '<path d="M190 34a34 34 0 1 0 24 58 30 30 0 0 1-24-58z" fill="#f3e8c8"/>' : '<circle cx="190" cy="66" r="36" fill="#f7cf83"/>';
  const stars = day === 0 && c <= 2 ? [[40, 40], [92, 24], [130, 62], [66, 92], [236, 128], [150, 136]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.700" fill="#f3e8c8"/>`).join('') : '';
  const puff = (x, y, s) => `<path d="${PATH}" transform="translate(${x} ${y}) scale(${s})" fill="${cloud}"/>`, down = (n, f) => Array.from({ length: n }, (_, i) => f(74 + i % 6 * 24 + (i > 5 ? 11 : 0), 138 + (i > 5 ? 26 : 0))).join('');
  let s = '';
  if (c === null) return '';
  if (c === 0) s = orb; else if (c === 1) s = orb + puff(100, 62, .5); else if (c === 2) s = orb + puff(58, 24, .85);
  else if (c === 3) s = `<g opacity=".7">${puff(94, -14, .8)}</g>` + puff(24, 22, 1.05);
  else if (c === 45 || c === 48) s = [44, 70, 96, 122].map((y, i) => `<rect x="${40 + i % 2 * 26}" y="${y}" width="170" height="10" rx="5" fill="${dark ? '#8d999b' : '#eef1ee'}"/>`).join('');
  else s = puff(22, 4, 1.05) + (snowy(c) ? down(12, (x, y) => `<circle cx="${x}" cy="${y + 4}" r="4" fill="${dark ? '#f4f7f6' : '#fff'}" stroke="#8fa3ad" stroke-width="${dark ? 0 : 1}"/>`) : down(c === 51 || c === 61 || c === 80 ? 6 : 12, (x, y) => `<path d="m${x} ${y}-6 16" stroke="${dark ? '#8cc7e6' : '#23455a'}" stroke-width="3.500" stroke-linecap="round"/>`)) + (c >= 95 ? '<path d="m128 118-16 30h16l-8 26 30-38h-17l9-18z" fill="#f7cf83"/>' : '');
  return `<svg viewBox="0 0 250 200" preserveAspectRatio="xMaxYMid meet">${stars}${s}</svg>`;
};

/* ---------- the page ---------- */
let day = 0, picked = 0, asking = null, trouble = '', shownSlots = [];   // day: 0 = the next 24 hours, or the start of the chosen day
const here = () => state.places[state.shown] || null;
const useful = p => p && p.last && clock() - p.last.at < GONE && p.last.hours[p.last.hours.length - 1].time * 1e3 > clock() ? p.last : null;
const slotNow = w => { const s = slotsOf(w), n = clock() / 1e3; return s.find(h => n >= h.time && n < h.time + HOUR) || null; };
const bare = t => word(t, 160).replace(/[.\s]+$/, ''), ODD = 'The weather service didn’t answer properly';

function coming(w) {
  const n = clock() / 1e3, s = slotsOf(w).filter(h => h.time + HOUR > n).slice(0, 24), hit = h => falls(h.code) && (h.rain === null || h.rain > 0 || h.chance >= 50) || h.rain >= .1 && (h.chance === null || h.chance >= 40);
  if (s.length < 12) return '';
  const what = i => snowy(s[i].code) ? 'Snow' : s[i].code >= 95 ? 'Thunderstorms' : 'Rain', first = s.findIndex(hit), time = h => hm(w, h.time) === '00:00' ? 'midnight' : hm(w, h.time) + (date(w, h.time) === date(w, n) ? '' : ' tomorrow');
  if (first < 0) return 'It should stay dry for the next ' + s.length + ' hours.';
  let end = first; while (end < s.length && hit(s[end])) end++;
  const to = end < s.length ? time(s[end]) : '';
  return what(first) + (what(first) === 'Thunderstorms' ? ' are' : ' is') + ' likely ' + (first === 0 ? (to ? 'until about ' + to : 'for the next ' + s.length + ' hours') : 'from about ' + time(s[first]) + (to ? ' to ' + to : '')) + '.';
}
function facts(rows) { $('facts').replaceChildren(...rows.filter(r => r[1] && r[1] !== '–').map(([k, v]) => { const d = el('div'); d.append(el('dt', '', k), el('dd', '', v)); return d; })); $('facts').hidden = !$('facts').children.length; }

function draw() { const k = document.activeElement && document.activeElement.dataset.k; paint(); const b = k && document.querySelector(`[data-k="${k}"]`); if (b && b !== document.activeElement) b.focus({ preventScroll: true }); }
function paint() {
  const p = here(), w = useful(p); $('sample').hidden = !SAMPLE; $('first').hidden = !!p; $('page').hidden = !p; $('foot').hidden = !p; list();
  $('c').className = state.f ? '' : 'on'; $('f').className = state.f ? 'on' : ''; $('c').setAttribute('aria-pressed', !state.f); $('f').setAttribute('aria-pressed', state.f); if (!p) return;
  $('name').textContent = p.name; $('where').textContent = [p.region !== p.name && p.region, p.country].filter(Boolean).join(', ');
  const busy = asking === p, age = p.last ? clock() - p.last.at : 0;
  $('again').disabled = busy; $('again').hidden = SAMPLE; $('credit').hidden = $('lic').hidden = SAMPLE || !w; $('fetched').textContent = SAMPLE ? 'Invented, not fetched' : busy ? 'Fetching the forecast…' : p.last ? 'Fetched ' + ago(Math.max(0, age)) + ', ' + when(p.last.at) : 'Not fetched yet';
  // Old, or missing: said above the weather, never left to be guessed.
  let old = '';
  if (!SAMPLE && !busy) {
    const why = trouble;
    if (w && (why || age > OLD)) old = (why ? why + '. ' : '') + 'This forecast is from ' + when(p.last.at) + ', ' + ago(age) + '.' + (age > 24 * HOUR * 1e3 ? ' It may be wrong by now.' : '');
    else if (!w && why) old = why + '. There’s no forecast to show.' + (p.last ? ' The last one, from ' + when(p.last.at) + ', is too old.' : '');
    else if (w && Math.abs(age) !== age && age < -5 * 60e3) old = 'This computer’s clock was changed after the forecast came, so its age isn’t certain.';
    else if (w && w.now && Math.abs(w.at / 1e3 - w.now.time) > 45 * 60) old = 'This computer’s clock seems to be wrong, so the hours marked as now may be too.';
  }
  $('old').hidden = !old; $('old').textContent = old;
  for (const i of ['next', 'ahead']) $(i).hidden = !w;
  if (!w) { $('sky').style.background = '#232d31'; $('sky').style.color = '#eaeeed'; $('pic').textContent = ''; $('when').textContent = ''; $('deg').textContent = ''; $('what').textContent = busy ? 'Fetching the forecast…' : 'No forecast yet'; $('feels').textContent = ''; facts([]); return; }
  const s = slotNow(w), live = w.now && Math.abs(clock() - w.at) < OLD ? w.now : null, n = live || s || { temp: null, code: null, day: 1, wind: null }, col = sky(n.code, n.day, false), today = w.days.filter(d => d.time <= clock() / 1e3).pop() || w.days[0];
  $('sky').style.background = col; $('sky').style.color = inkOn(col); $('pic').innerHTML = drawing(n.code, n.day);
  $('when').textContent = (SAMPLE ? 'Invented, ' : '') + (live ? SAMPLE ? 'now' : 'Now' : s ? 'Expected at ' + hm(w, s.time) : '') + (live && hm(w, clock() / 1e3) !== new Date(clock()).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) ? ', ' + hm(w, clock() / 1e3) + ' there' : '');
  $('deg').textContent = deg(n.temp); $('what').textContent = says(n.code); $('feels').textContent = [live && live.feels !== null && 'Feels like ' + deg(live.feels), today.max !== null && today.min !== null && 'today ' + deg(today.min) + ' to ' + deg(today.max)].filter(Boolean).join(', ').replace(/^t/, 'T');
  $('next').textContent = coming(w); $('next').hidden = !$('next').textContent;
  facts([['Wind', speed(n.wind) + (live ? wind(live.dir) : '')], ['Gusts', live ? speed(live.gust) : ''], ['Humidity', live && live.humidity !== null ? r0(live.humidity) + '%' : ''], [snowy(today.code) ? 'Snow today, as water' : 'Rain today', wet(today.rain)], ['Strongest sun', today.uv === null ? '' : 'UV ' + r0(today.uv)], ['Daylight', today.rise && today.set ? hm(w, today.rise) + ' to ' + hm(w, today.set) : '']]);
  week(w); hours(w);
}

const spanOf = (w, i) => [w.days[i].time, w.days[i + 1] ? w.days[i + 1].time : w.days[i].time + 24 * HOUR];
function week(w) {
  const all = slotsOf(w), n = clock() / 1e3;
  const axis = el('div', 'axis'); axis.append(...['0', '6', '12', '18', '24'].map(t => el('span', '', t)));
  $('days').replaceChildren(axis, ...w.days.map((d, i) => {
    const [a, b] = spanOf(w, i); if (b <= n) return null;
    const h = all.filter(x => x.time >= a && x.time < b), r = el('button', 'day' + (day === d.time ? ' on' : '')), mid = el('span'), band = el('span', 'band'), hl = el('span', 'hl'), name = dayName(w, d.time + 12 * HOUR), note = el('small');
    band.style.display = 'block'; band.style.background = h.length > 20 ? 'linear-gradient(90deg,' + h.map((x, k) => `${x.sky} ${(k / h.length * 100).toFixed(2)}% ${((k + 1) / h.length * 100).toFixed(2)}%`).join(',') + ')' : sky(d.code, 1, false);
    note.textContent = says(d.code); if (d.rain >= .1 || d.chance >= 30) { const x = el('span', 'wet', [d.rain >= .1 && wet(d.rain), d.chance !== null && r0(d.chance) + '% chance' + (d.rain >= .1 ? '' : d.max !== null && d.max <= 1 ? ' of snow' : ' of rain')].filter(Boolean).join(', ')); note.append(', ', x); }
    const lo = el('span', '', deg(d.min)); hl.append(lo, '  ' + deg(d.max)); mid.append(band, note); r.append(el('span', '', name), mid, hl);
    r.dataset.k = 'd' + d.time; r.setAttribute('aria-pressed', day === d.time); r.setAttribute('aria-label', `${name}: ${note.textContent}, ${deg(d.min)} to ${deg(d.max)}`);
    r.onclick = () => { day = day === d.time ? 0 : d.time; picked = 0; draw(); if (day) $('ht').scrollIntoView({ block: 'nearest' }); }; return r;
  }).filter(Boolean));
}

// The hours: the temperature as a line, the sky as a band, and the rain hanging under it.
function hours(w) {
  const all = slotsOf(w), n = clock() / 1e3, i = w.days.findIndex(d => d.time === day); if (i < 0) day = 0;
  const span = day ? spanOf(w, i) : null; shownSlots = day ? all.filter(h => h.time >= span[0] && h.time < span[1]) : all.filter(h => h.time + HOUR > n).slice(0, 24);
  $('ht').textContent = day ? dayName(w, day + 12 * HOUR, true) : 'Next ' + shownSlots.length + ' hours'; $('back').hidden = !day; picked = Math.max(0, Math.min(picked, shownSlots.length - 1)); chart(w);
}
function chart(w) {
  const s = shownSlots, W = Math.max(280, $('chart').clientWidth || 640), cw = W / (s.length || 1), T = s.map(h => h.temp).filter(t => t !== null), lo = Math.min(...T), hi = Math.max(...T), y = t => hi === lo ? 48 : 66 - (t - lo) / (hi - lo) * 36, x = k => (k + .5) * cw, f = v => v.toFixed(1);
  const every = cw < 17 ? 4 : cw < 26 ? 3 : 2, off = Math.floor(every / 2), k = s[picked]; let o = '', line = '', pen = 'M';
  if (k) o += `<rect x="${f(picked * cw)}" y="0" width="${f(cw)}" height="190" fill="#fff" opacity=".09"/>`;
  s.forEach((h, j) => {
    o += `<rect x="${f(j * cw)}" y="82" width="${f(cw + .6)}" height="30" fill="${h.sky}"/>`;
    if (h.rain > 0) o += `<rect x="${f(j * cw + cw * .2)}" y="112" width="${f(cw * .6)}" height="${f(Math.max(3, Math.min(1, Math.sqrt(h.rain / 8)) * 48))}" fill="#8cc7e6"/>`;
    if (h.temp === null) pen = 'M'; else { line += pen + f(x(j)) + ' ' + f(y(h.temp)); pen = 'L'; }
    if (j % every === off) { o += `<text x="${f(x(j))}" y="184">${hm(w, h.time).slice(0, 2)}</text>`; if (h.temp !== null) o += `<text class="t" x="${f(x(j))}" y="${f(y(h.temp) - 10)}">${deg(h.temp)}</text>`; }
  });
  o += `<path d="${line}" fill="none" stroke="#f0bd78" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`; if (k && k.temp !== null) o += `<circle cx="${f(x(picked))}" cy="${f(y(k.temp))}" r="4" fill="#f0bd78"/>`;
  $('chart').innerHTML = `<svg viewBox="0 0 ${W} 190" preserveAspectRatio="none" aria-hidden="true">${o}</svg>`; if (!k) { $('one').textContent = 'There’s no hour by hour forecast for this day yet.'; return; }
  const t = [says(k.code), deg(k.temp), k.rain > 0 ? wet(k.rain) + (k.chance === null ? '' : ` (${r0(k.chance)}% chance)`) : k.chance >= 20 ? r0(k.chance) + '% chance of ' + (k.temp !== null && k.temp <= 1 ? 'snow' : 'rain') : k.rain === null ? '' : 'dry', 'wind ' + speed(k.wind)].filter(Boolean).join(', ');
  const b = el('b', '', hm(w, k.time) + ' to ' + hm(w, k.time + HOUR)); $('one').replaceChildren(b, '  ' + t);
  const c = $('chart'); c.setAttribute('aria-valuemax', s.length - 1); c.setAttribute('aria-valuenow', picked); c.setAttribute('aria-valuetext', b.textContent + ', ' + t);
}
const choose = i => { const w = useful(here()), n = Math.max(0, Math.min(shownSlots.length - 1, i)); if (w && n !== picked) { picked = n; chart(w); } };
const point = e => { const r = $('chart').getBoundingClientRect(); if (r.width) choose(Math.floor((e.clientX - r.left) / r.width * shownSlots.length)); };
$('chart').addEventListener('pointermove', point); $('chart').addEventListener('pointerdown', point);
$('chart').addEventListener('keydown', e => { const to = { ArrowLeft: picked - 1, ArrowRight: picked + 1, Home: 0, End: 99 }[e.key]; if (to !== undefined) { e.preventDefault(); choose(to); } });

/* ---------- fetching, through Maya OS ---------- */
async function fetchFor(p) {
  if (SAMPLE || !p || asking === p) return; asking = p; trouble = ''; draw(); let a = null;
  a = await ask({ do: 'forecast', lat: p.lat, lon: p.lon });
  if (asking === p) asking = null; if (state.places.indexOf(p) < 0) { draw(); return; }
  const w = a.problem ? null : taken(a.forecast, a.at); if (w) { p.last = w; keep(); }
  if (p === here()) trouble = w ? '' : bare(a.problem) || ODD; draw();
}
const look = () => { const p = here(); if (p && (!p.last || Math.abs(clock() - p.last.at) > FRESH)) fetchFor(p); else draw(); };
const show = i => { state.shown = i; day = 0; picked = 0; trouble = ''; keep(); shut(); $('main').scrollTop = 0; look(); };
$('again').onclick = () => fetchFor(here()); $('credit').onclick = async () => { const a = await ask({ do: 'credit' }); if (a.problem) toast('Their page is open-meteo.com. Type it in Web to visit it.'); };
$('c').onclick = () => { state.f = false; keep(); draw(); }; $('f').onclick = () => { state.f = true; keep(); draw(); }; $('back').onclick = () => { day = 0; picked = 0; draw(); };

/* ---------- places ---------- */
let late = 0, undo = null, search = 0;
const toast = (t, back) => { clearTimeout(late); undo = back; $('tt').textContent = t; $('tu').hidden = !back; $('toast').hidden = false; late = setTimeout(() => { $('toast').hidden = true; }, 7000); };
$('tu').onclick = () => { $('toast').hidden = true; if (undo) undo(); undo = null; };
const say = t => { $('say').textContent = t; $('say').hidden = !t; };
const opened = () => { $('side').classList.add('open'); $('q').focus(); }, shut = () => { $('side').classList.remove('open'); $('found').replaceChildren(); $('q').value = ''; search++; say(''); };
$('places').onclick = $('start').onclick = opened; $('done').onclick = shut;
function list() {
  $('yours').hidden = !state.places.length; $('fine').hidden = SAMPLE; $('done').hidden = !state.places.length;
  $('kept').replaceChildren(...state.places.map((p, i) => {
    const li = el('li', i === state.shown ? 'on' : ''), b = el('button', 'in'), n = el('span', '', p.name), w = p.last && clock() - p.last.at < 3 * OLD ? useful(p) : null, s = w && slotNow(w), x = el('button', 'out');
    n.append(el('small', '', p.country)); b.append(n); const t = w && w.now && clock() - w.at < OLD ? w.now.temp : s ? s.temp : null; if (t !== null) b.append(el('b', '', deg(t))); b.dataset.k = 'p' + i; b.onclick = () => show(i); if (i === state.shown) b.setAttribute('aria-current', 'true');
    x.innerHTML = '<svg class="ic" viewBox="0 0 20 20" aria-hidden="true"><path d="m5.500 5.500 9 9M14.500 5.500l-9 9"/></svg>'; x.title = 'Take ' + p.name + ' off the list'; x.setAttribute('aria-label', x.title);
    x.onclick = () => { const was = here(); state.places.splice(i, 1); state.shown = was === p ? Math.min(i, Math.max(0, state.places.length - 1)) : state.places.indexOf(was); trouble = ''; day = 0; keep(); toast(p.name + ' is off your list', () => { state.places.splice(i, 0, p); state.shown = i; keep(); look(); }); look(); };
    li.append(b); if (!SAMPLE) li.append(x); return li;
  }));
}
const add = p => { let i = state.places.findIndex(x => same(x, p)); if (i < 0) { if (state.places.length >= MOST) return say('The list holds ' + MOST + ' places. Take one off first.'); state.places.push(p); i = state.places.length - 1; } show(i); };
$('find').addEventListener('submit', async e => {
  e.preventDefault(); const t = $('q').value.replace(/[^\p{L}\p{M}.', -]/gu, ' ').replace(/\s+/g, ' ').trim(), mine = ++search; $('found').replaceChildren(); if (SAMPLE) return say('Finding a town works once Maya OS has installed Nuage. These places are invented.');
  if (t.length < 2) return say('Write at least two letters.'); say('Looking…'); const a = await ask({ do: 'places', words: t });
  if (mine !== search) return; if (a.problem || !Array.isArray(a.places)) return say((bare(a.problem) || ODD) + '.');
  const got = a.places.slice(0, 8).map(spot).filter(Boolean); say(got.length ? '' : 'No town called “' + t + '”. Try the start of its name, or a larger town nearby.');
  $('found').replaceChildren(...got.map(p => { const b = el('button', '', p.name); b.append(el('small', '', [p.region !== p.name && p.region, p.country].filter(Boolean).join(', '))); b.onclick = () => add(p); return b; }));
});

/* ---------- the sample: invented places, invented weather ---------- */
function invent(name, about, lat, mid, swing, codes) {   // in this computer's own time
  const n = clock() / 1e3, off = -new Date().getTimezoneOffset() * 60, start = Math.floor((n + off) / 86400) * 86400 - off, hours = [], days = [], sun = h => h >= 6 && h < 19 ? 1 : 0;
  for (let i = 0; i < 192; i++) { const h = i % 24, d = i / 24 | 0, c = codes[Math.floor(i / 5) % codes.length], rain = falls(c) ? .4 + i * 7 % 5 * .5 : 0; hours.push({ time: start + i * HOUR, temp: mid + Math.sin((h - 9) / 24 * 2 * Math.PI) * swing + Math.sin(d * 2) * 1.5, chance: rain ? 55 + i * 13 % 40 : i * 7 % 15, rain, code: c, wind: 8 + i * 5 % 11, day: sun(h) }); }
  for (let d = 0; d < 8; d++) { const h = hours.slice(d * 24, d * 24 + 24), t = h.map(x => x.temp); days.push({ time: start + d * 86400, code: Math.max(...h.map(x => x.code)), max: Math.max(...t), min: Math.min(...t), rain: h.reduce((s, x) => s + x.rain, 0), chance: Math.max(...h.map(x => x.chance)), wind: 19, uv: mid > 5 ? 7 : 1, rise: start + d * 86400 + 6 * HOUR + 600, set: start + d * 86400 + 18 * HOUR + 1500 }); }
  const s = hours[Math.floor((n - start) / HOUR)]; return { name, region: '', country: about, lat, lon: 0, last: sound({ at: clock(), zone: '', offset: off, now: { ...s, time: n, feels: s.temp - 1, humidity: 71, gust: s.wind + 9, dir: 120 }, hours, days }) };
}
if (SAMPLE) state.places = [invent('Sample Harbour', 'An invented town by the sea', 1, 21, 4.5, [1, 2, 3, 61, 63, 3, 2, 0, 0, 80, 2]), invent('Sample Peak', 'An invented village in the mountains', 2, -3, 3, [3, 71, 73, 3, 1, 0, 45, 85]), invent('Sample Dune', 'An invented desert town', 3, 31, 8, [0, 0, 1, 0, 2, 0, 0])];

/* ---------- start ---------- */
let wide = 0; addEventListener('resize', () => { const w = innerWidth; if (w === wide) return; wide = w; const l = useful(here()); if (l) chart(l); });
setInterval(() => { if (!document.hidden && document.body.clientWidth) look(); }, 5 * 60e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); });
look();
