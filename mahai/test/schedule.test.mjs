// Dates, times and repeated tasks. `node mahai/test/schedule.test.mjs`
import assert from 'node:assert';
process.env.TZ = 'Indian/Antananarivo';
const { makeTask, nextTime, isOpen, readTime, realDate, coming, rhythm, scheduleWords } = await import('../src/schedule.js');
const at = s => new Date(s).getTime(), iso = t => new Date(t).toISOString().slice(0, 16), now = at('2027-01-29T10:00+03:00'); // a Friday
const ask = (a, old) => makeTask(old, { what: 'x', kind: 'remind', every: 'once', ...a }, now);
const list = (a, n) => { const t = ask(a).task, out = []; for (let x = t.since, i = 0; i < n && (x = nextTime(t, x)); i++) out.push(iso(x)); return out; };

for (const [said, meant] of [['15:00', '15:00'], ['8:05', '08:05'], ['3:00 PM', '15:00'], ['3 pm', '15:00'], ['12:30 am', '00:30'], ['12 p.m.', '12:00'], ['15h30', '15:30'], ['08:30:00', '08:30'],
  ['25:00', ''], ['09:60', ''], ['09:005', ''], ['15', ''], ['13 pm', ''], ['0 am', ''], ['noon', ''], ['15:00 tomorrow', ''], ['', '']]) assert.equal(readTime(said), meant, said);
for (const [d, good] of [['2027-02-28', 1], ['2027-02-29', 0], ['2028-02-29', 1], ['2027-02-31', 0], ['2027-13-01', 0], ['2027-00-10', 0], ['27-01-01', 0], ['2027-1-1', 0]]) assert.equal(realDate(d), !!good, d);
assert.match(ask({ date: '2027-02-31', time: '09:00' }).problem, /no such date/); assert.match(ask({ date: '2027-02-01' }).problem, /time is missing/); assert.match(ask({ date: '2027-01-28', time: '09:00' }).problem, /passed/);
assert.match(ask({ kind: 'dance', date: '2027-02-01', time: '09:00' }).problem, /what to do/); assert.match(ask({ every: 'fortnight', time: '09:00' }).problem, /how often/); assert.match(ask({ every: 'week', days: [9], time: '09:00' }).problem, /one day/);

assert.deepEqual(list({ date: '2027-01-29', time: '10:01' }, 3), ['2027-01-29T07:01']);
assert.deepEqual(list({ every: 'day', time: '09:00' }, 2), ['2027-01-30T06:00', '2027-01-31T06:00']);
assert.deepEqual(list({ every: 'weekdays', time: '11:00' }, 3), ['2027-01-29T08:00', '2027-02-01T08:00', '2027-02-02T08:00']);
assert.deepEqual(list({ every: 'week', days: [0, 3], time: '09:00' }, 3), ['2027-01-31T06:00', '2027-02-03T06:00', '2027-02-07T06:00']);
assert.deepEqual(list({ every: 'month', day: 31, time: '09:00' }, 3), ['2027-01-31T06:00', '2027-02-28T06:00', '2027-03-31T06:00']);
assert.deepEqual(list({ every: 'hours', hours: 6 }, 2), ['2027-01-29T13:00', '2027-01-29T19:00']);

// set in Paris: the same moment here, also when the clocks change there (28 March 2027)
assert.deepEqual(list({ every: 'day', time: '08:00', zone: 'Europe/Paris' }, 1), ['2027-01-30T07:00']);
const paris = ask({ every: 'day', time: '08:00', zone: 'Europe/Paris' }).task;
assert.deepEqual([nextTime(paris, at('2027-03-27T07:00Z')), nextTime(paris, at('2027-03-28T06:00Z'))].map(iso), ['2027-03-28T06:00', '2027-03-29T06:00']);
assert.equal(iso(nextTime({ ...paris, time: '02:30' }, at('2027-03-27T12:00Z'))).slice(0, 10), '2027-03-28'); // a time that does not exist that night
assert.deepEqual(list({ every: 'week', days: [1], time: '00:30', zone: 'Asia/Tokyo' }, 1), ['2027-01-31T15:30']); // Monday there, still Sunday here
assert.equal(scheduleWords(paris, now), 'every day at 08:00 (Paris time)'); assert.equal(scheduleWords({ ...paris, zone: 'Indian/Antananarivo' }, now), 'every day at 08:00');
for (const every of ['day', 'weekdays']) assert.equal(nextTime({ ...paris, every, zone: 'Indian/Antananarivo' }, now), nextTime({ ...paris, every, zone: '' }, now));
assert.equal(nextTime({ ...paris, zone: 'Not/There' }, now), nextTime({ ...paris, zone: '' }, now)); // an unknown zone must not stop the others

assert.equal(rhythm(ask({ date: '2027-02-01', time: '9:00', hours: 4 }).task), rhythm(ask({ date: '2027-02-01', time: '09:00' }).task));
const many = coming([paris, ask({ date: '2027-02-01', time: '09:00' }).task], now); assert.equal(many.length, 21); assert(many.every((x, i) => !i || x.at >= many[i - 1].at));
// no day yet: never due, last in line, and an older MahAi reads it as a far date
const open = ask({ every: 'open' }).task; assert(isOpen(open)); assert.equal(open.every, 'once'); assert.equal(nextTime(open, now), 0); assert.equal(scheduleWords(open, now), 'open date'); assert.equal(coming([open], now).length, 0);
const dated = ask({ every: 'once', date: '2027-02-01', time: '09:00' }, open).task; assert(!isOpen(dated)); assert.deepEqual(iso(nextTime(dated, now)), '2027-02-01T06:00'); assert(isOpen(ask({ every: 'open' }, dated).task)); assert.match(ask({ every: 'once' }, open).problem, /date/i);
console.log('All well.');
