# Elena — local AI companion

A static iPhone web app / PWA. She runs on the device through WebLLM + WebGPU, or, if the user chooses it, online through Google's Gemini or a free DeepSeek model at OpenRouter, with the user's own key. There is no server of ours, and she never changes from one to the other by herself.

## Character

Elena is ironic, biting and intellectual, with a potential romantic register that develops gradually. She is not relentlessly affectionate or agreeable. Her biography is deliberately sketchy: the prompt explicitly prevents invented human memories, jobs, family history or off-screen experiences. The relationship develops through conversation and user-controlled saved notes.

## Models

- **Willow** — `Llama-3.2-1B-Instruct-q4f16_1-MLC` / `q4f32` (default; the model the user tested successfully in Hush).
- **Juniper** — `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` / `q4f32` (optional; larger and reported as less consistent in Safari).

The app selects the f16 build when the WebGPU adapter advertises `shader-f16`; otherwise it selects f32, following the model-selection approach in Hush. The first model download needs an internet connection. Subsequent generation is local. The app does not silently fall back to a remote model.

- **Gemini** — optional and online (`src/gemini.js`). The user pastes a key from aistudio.google.com/apikey. The key is kept only in this browser's database, sent only to Google in a header, and left out of backups. Messages, recent history and saved notes go to Google with each reply; on the free plan Google may use them and reviewers may read them. It asks the quickest model first (3.5 Flash-Lite) and moves on when one is busy or at its free limit; if nothing has been said after six seconds it asks one more model as well and uses whichever speaks first. It also works in browsers without WebGPU.

- **DeepSeek** — optional and online (`src/deepseek.js`), through OpenRouter with the user's own key from openrouter.ai/settings/keys. Only models named `deepseek/…:free` are ever asked, so replies cost nothing; if the known ones are withdrawn it looks up which free ones are listed. The free plan allows about 50 requests a day. The key is kept like the Gemini one. Messages, recent history and saved notes go to OpenRouter and to the company running the free model, which may keep them and train on them.

## Run

There is nothing to build: the folder is a plain static page. Serve the repository over HTTPS (or from `localhost`) and open `elena/`. On the published site that is `/Quill/elena/`.

`vendor/web-llm.js` is the same copy of WebLLM that Hush uses (`hush/vendor/`), including its change that reads long prompts in small bites for the iPhone's graphics chip. Elena's copy has one more change, switched on by `__elenaRestBetweenChunks`: the library waits for the chip after each bite, instead of queueing the whole prompt. Elena needs it because her instructions alone are far longer than Hush's. Special Cross-Origin headers are not needed, because WebLLM runs on WebGPU without shared memory.

Bump `VERSION` in `sw.js` when files change. Quill, Hush and Lab share this site, so everything Elena stores has its own name: caches start with `elena-`, the database is `elena-local-db`, and small flags start with `elena.`. Model files are kept in WebLLM's shared store, so a model that Hush already downloaded in the same browser is reused, and deleting it in Hush removes it here too.

## Her face

`src/face.js` animates one portrait: she breathes, blinks, glances about, looks away while thinking and moves her lips with the letters of the reply. It draws 30 times a second with WebGL from two pictures in `face/` (about 105 KB together), and stops when the page is hidden. If the pictures or WebGL fail, the still portrait or the original look stays. **Settings > Show her face** turns it off. This is for Gemini only: a model on the phone needs the graphics chip and the memory for itself, so with Willow or Juniper the portrait only breathes, through CSS. With Reduce Motion on, the portrait stays still.

She is an invented person: the pictures were generated with Canva's image tool for this app. `moves.webp` holds closed eyes and three mouth shapes, lined up with the 904 x 1200 portrait; their positions are in the drawing code.

## iPhone setup

1. Open the site in Safari (iOS 26 or later).
2. Tap Share, then Add to Home Screen, and open Elena from the icon. The icon keeps its own storage, so do this before the download.
3. Leave Willow selected and tap Prepare Elena, on Wi-Fi, with the app on screen.
4. From then on she starts by herself and works offline.
5. Export a backup periodically from Settings.

## Memory and privacy

Chats and explicit notes are stored in IndexedDB in the browser. The user adds, edits by deleting/re-adding, and removes notes. Notes are included in the system prompt; the app does not make a second model call to extract memories. Full chat history is stored, but only a small recent window is sent to the model each turn. This keeps prompts manageable for 1B/1.5B models.

Browser storage is local, but it is not end-to-end encrypted. iOS may reclaim website storage. Export backups periodically. Clearing Safari website data can erase conversations and notes.

## Known limitations

- The local models are small. Expect weaker reasoning, more repetition and less reliable long-context continuity than a cloud frontier model.
- With a model on the phone she rereads only the last 3,000 characters or so of the conversation, and 1,000 once an answer has crashed on this iPhone. Settings shows the last problem in words that can be passed on.
- Juniper may be less stable in Safari on this device. Willow is the default for that reason.
- The app has not been physically tested on the target iPhone from this build. Validate model loading, generation, storage persistence and Home Screen installation on-device before relying on it.
- WebLLM model availability and compatibility can change with library releases.
