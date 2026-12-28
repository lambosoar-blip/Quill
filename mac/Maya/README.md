# Maya for the Mac

A companion with a life of her own, for OS X 10.11 and later, on Intel and Apple silicon, from one app. She thinks with Google's Gemini and the user's own key, and speaks with Apple's voices. She shares the picture and the rules with the iPhone Maya in `/maya/`, and, if the user turns on sync, the conversation, notebook, personality and diary too.

- `app/main.m`: the native side (window, menu bar, files, network, voice, notifications, open at login).
- `app/brain.js`: what she thinks: conversation, notebook, tasks, album checks, diary, usage meter. It runs in JavaScriptCore inside the app, so it works while the window is closed. Plain ES5, because 10.11 has an old engine.
- `web/`: what the window shows. Also ES5, and CSS without variables, grid or `gap`.
- `build.sh`: builds `Maya.app` on a Mac. The compiler refuses anything newer than 10.11 that is not behind a check. Python is not used, because Apple removed it in macOS 12.3.
- `test/brain.test.js`: her mind with a pretend Mac (`node test/brain.test.js`; `REAL=1` also lets Google check the form of each request, without a key). `test/mac.sh`: the real app against a pretend Google; `.github/workflows/maya-mac.yml` runs it on several Macs.

## Good to know

- Google Search inside Gemini is free only with the 2.5 models, and Google no longer gives those to new keys. Maya tries it once a day; when it is refused she searches by herself: public feeds from Bing, Google News and Wikipedia, two review feeds for albums, Open-Meteo for the weather, and then the pages themselves, which Gemini reads. Before those come services for assistants that need no account for light use: Parallel, Exa and Tavily, in that order, until one has something. Whoever refuses is left alone for twenty minutes. They count by internet address, so shared addresses are sometimes refused. With the user's own Tavily key, Tavily is asked instead of these. The free use is meant for personal assistants; a product for sale would need its own agreement. An answer without sources is not used. `test/live.js` tries this on the real web.
- Albums are checked in Apple's catalogue. One that turns out to be older than 200 days is dropped and the message is written again.
- `app/roots.pem` is Mozilla's list of certificate authorities (from certifi, MPL 2.0), for Macs too old to know today's.
- Her diary is written when the time comes: every four hours by day, or when the Mac wakes or the window opens. She reads one real thing a day.
- Google cannot be asked how much is left, so the meter counts here. Its day starts at midnight in California. Real daily limits are learned from refusals.
- On the Mac: `~/Library/Application Support/Maya`. `diary.md`, `notebook.md`, `her personality.md` and `her world.md` are plain text; the key is in `settings.json`, readable only by the user; `problems.txt` lists errors.
- Tasks are shared with the iPhone from 1.3 on (`TASK` in `brain.js`). Before a task is done, she looks at the service first, so that two devices don't both do it.
- Sync is optional: `maya/src/sync.js` (copied into the app by `build.sh`) decides what is newer, `brain.js` says what is shared (`shared`, `takeOver`), and `main.m` holds the locks. Keys, settings and the usage count are never shared. The Mac owns the diary and the tasks; the iPhone shows them. `sync.json` is the list of what this Mac has shared. If a file is missing or damaged, everything is fetched again instead of counting as removed. See `/sync-service/`.
