# MahAi

A professional assistant for the iPhone, as a Home Screen web app: https://quill.lambosoar.workers.dev/ (an address of her own, served by the Worker in `sync-service/`, so no other app can reach her data). The old address, https://lambosoar-blip.github.io/Quill/mahai/, still works and shows how to move.

She grew out of Maya, but has no face, no private life and no phone models. She thinks with Gemini only, with the user's own key. For confidential work that key needs billing: Google's reviewers may read what is sent on the free plan.

- `src/mind.js`: who she is (`PERSONALITY`, which the user can change, and `RULES`, which stay), the conversation, notes, tasks, and what is shared.
- `src/google.js`, `src/search.js`: Gemini, and looking things up: Google Search where the key allows it, then Parallel, Exa and Wikipedia, or a service the user has a key for. The free use of Parallel and Exa is meant for personal assistants, so read their terms before selling this.
- `plugins/`: extras for the PC, such as Odoo. `list.json` says what each one is called, which tools it adds and which requests count as reading; `src/plugins.js` fetches it from her own address, checks its seal, runs it shut off from her data, and stops every other request. After a change raise `version` and run `node mahai/plugins/seal.mjs`. New plugins appear in the app without an update unless they need a higher `level`.
- `src/plan.js`, `src/planning.js`, `src/planning.css`: the planning by day, week and month, shown under Tasks and on the calendar page. A task with an open date is kept as `once` on 9999-12-31, so that an older MahAi can live with it.
- `src/store.js`: what is kept on the device. Settings with the keys, plugin connections and the sync code are locked: by Windows on the PC, elsewhere with a key the browser never hands out.
- `calendar/`: the planning in a browser: her tasks by day, week and month, to read or print. It opens the shared copy with the sync code, keeps only the tasks and never writes. `node mahai/calendar/single.mjs "MahAi Planning.html"` makes one file that opens from anywhere; `test/calendar.test.mjs` tries that file. A separate app with its own icon is meant to follow.
- `src/files.js`: attached PDFs, photos, recordings and text files. They stay on the device that got them.
- `src/backup.js`: one file with everything but keys and attached files, locked with a password. Bringing it back adds what is missing and replaces nothing.
- `src/move.js`: the way from the old address to the new one. `_headers` holds the security policy of the new address; the same policy is in `index.html` for the old one, and `windows/scripts/page.mjs` takes it out for Windows, which has its own. A new service she talks to must be added to both.
- `src/schedule.js`: when tasks are due, each in the time zone it was made in. A reminder has the same number on every device, so it never appears twice.
- `src/sync.js`, `src/locks.js`: several devices in step, through `sync-service/`. A task changed on two devices is combined part by part; what loses stays 30 days under "Removed or replaced", on that device.
- `src/push.js`, `sw.js`: reminders while she is closed, and opening without a connection. Bump `VERSION` in `sw.js` when files change; Maya uses `schedule.js`, `words.js` and `locks.js` as well, so bump hers too when those change.
- `node mahai/test/app.test.mjs [folder for pictures]` tries everything in a real browser with a pretend Google. `care.test.mjs` tries backup, undo, clashes, a new code and the move; `schedule.test.mjs` the dates, `planning.test.mjs` full answers, open dates, the planning and the locked keys, `plugins.test.mjs` the plugins with a pretend Odoo (or a real one, see its first lines). Run `npm install` in `sync-service` first.
