// Tasks on the iPhone. They are shared with the Mac as they are (records k:…, in the shape that mac/Maya/app/brain.js also writes).
// The iPhone does the reminders. Looking up, music and writing at a set time are done by a Mac in sync, while it is awake.
import { makeTask, nextTime, scheduleWords } from '../../mahai/src/schedule.js';

const KINDS = ['remind', 'search', 'music', 'write'];
export const reminds = t => !!t.every && t.kind === 'remind' && !t.paused && t.next > 0;
// The same on every device, so that a reminder which two of them give appears once.
export const givenId = (id, at) => `t${id}-${at.toString(36)}`;
const id = () => Date.now().toString(36) + [...crypto.getRandomValues(new Uint8Array(4))].map(b => b.toString(36)).join('');

// Gives { id, task } or { problem }. mac: whether a Mac that takes tasks is in sync.
export function putTask(theirs, which, asked, mac) {
  const old = which ? theirs[`k:${which}`] : null, kind = KINDS.includes(asked.kind) ? asked.kind : old?.kind || 'remind';
  if (which && !old) return { problem: 'There is no task with that id.' };
  if (old && !old.every) return { problem: 'This one can only be changed on the Mac, until Maya there is updated.' };
  if (kind !== 'remind' && !mac) return { problem: 'Here only reminders are possible. Looking up or writing at a set time needs the newest Maya on the user\u2019s Mac, in sync with this iPhone.' };
  const { task, problem } = makeTask({ last: 0, result: '', ...old, kind: 'remind' }, { ...asked, kind: 'remind' }, Date.now());
  if (problem) return { problem };
  const { since, ...t } = task;
  return { id: which || id(), task: { ...t, kind, next: nextTime(t, since), when: scheduleWords(t, 0) } };
}
export function given(t, now) { // after a reminder was given
  let next = nextTime(t, t.next);
  if (next && next <= now) next = nextTime(t, now); // what was missed meanwhile is not made up for
  return { ...t, last: now, result: 'Said.', next, paused: !next };
}

export const taskTools = mac => [
  { name: 'save_task', description: 'Set a reminder or another task for a set time, once or regularly, or change one that exists.',
    parameters: { type: 'OBJECT', properties: {
      id: { type: 'STRING', description: 'Only to change an existing task.' },
      title: { type: 'STRING', description: 'Two to five words.' },
      what: { type: 'STRING', description: 'What to do, complete enough to follow weeks later. For remind: the exact words to say to the user.' },
      kind: { type: 'STRING', enum: mac ? KINDS : ['remind'], description: `remind: say fixed words.${mac ? ' search: look something up. music: find albums. write: say or ask something in your own words. All but remind are done on the Mac.' : ''}` },
      every: { type: 'STRING', enum: ['once', 'hours', 'day', 'weekdays', 'week', 'month'] },
      time: { type: 'STRING', description: '24-hour time where the user is, HH:MM.' },
      days: { type: 'ARRAY', items: { type: 'INTEGER' }, description: 'For week: 0 is Sunday, 6 is Saturday.' },
      day: { type: 'INTEGER', description: 'For month: 1 to 31.' },
      hours: { type: 'INTEGER', description: 'For hours: the number of hours between two times.' },
      date: { type: 'STRING', description: 'For once: YYYY-MM-DD.' },
      paused: { type: 'BOOLEAN' }
    }, required: ['title', 'what', 'kind', 'every'] } },
  { name: 'delete_task', description: 'Delete a task. The user is asked to confirm.', parameters: { type: 'OBJECT', properties: { id: { type: 'STRING' } }, required: ['id'] } }
];
export function taskWords(tasks, mac) {
  return '\n\nTASKS AND REMINDERS\nWhen the user wants to be reminded, or wants something at a set time, use save_task and then say the day and the time in your own manner. Never say that something is set, changed or deleted unless the tool answered so. If the time is missing, ask for it. '
    + (mac ? 'You look things up, find music and write at set times on the user\u2019s Mac, when it is awake. Reminders work here too.' : 'Here you can only remind; say so if they want you to look something up at a set time.')
    + `\n${tasks.map(t => `- id ${t.id}: ${t.title} (${t.kind || 'task'}, ${t.when}${t.paused ? ', done or paused' : ''}): ${String(t.what).slice(0, 200)}`).join('\n') || 'There are none yet.'}`;
}
// The coming reminders, for the service that wakes the phone while Maya is closed.
export function coming(tasks, now, most = 150) {
  const list = [];
  for (const t of tasks.filter(reminds)) for (let at = t.next, i = 0; at && i < 20 && at < now + 60 * 864e5; i++, at = nextTime(t, at)) if (at > now) list.push({ at, task: t });
  return list.sort((a, b) => a.at - b.at).slice(0, most);
}
