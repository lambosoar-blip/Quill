# MahAi

A professional assistant for the iPhone, as a Home Screen web app: https://lambosoar-blip.github.io/Quill/mahai/

She grew out of Maya, but has no face, no private life and no phone models. She thinks with Gemini only, with the user's own key. For confidential work that key needs billing: Google's reviewers may read what is sent on the free plan.

- `src/mind.js`: who she is (`PERSONALITY`, which the user can change, and `RULES`, which stay), the conversation, notes, tasks, and what is shared.
- `src/google.js`, `src/search.js`: Gemini, and looking things up: Google Search where the key allows it, then Parallel, Exa and Wikipedia, or a service the user has a key for. The free use of Parallel and Exa is meant for personal assistants, so read their terms before selling this.
- `src/files.js`: attached PDFs, photos, recordings and text files. They stay on the device that got them.
- `src/schedule.js`: when tasks are due. A reminder has the same number on every device, so it never appears twice.
- `src/sync.js`, `src/locks.js`: several devices in step, through `sync-service/`.
- `src/push.js`, `sw.js`: reminders while she is closed, and opening without a connection. Bump `VERSION` in `sw.js` when files change; Maya uses `schedule.js`, `words.js` and `locks.js` as well, so bump hers too when those change.
- `node mahai/test/app.test.mjs [folder for pictures]` tries everything in a real browser with a pretend Google. Run `npm install` in `sync-service` first.
