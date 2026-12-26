# Elena — local AI companion

A static iPhone web app / PWA. Inference runs on the device through WebLLM + WebGPU. There is no server, account, API key, metered inference or cloud fallback.

## Character

Elena is ironic, biting and intellectual, with a potential romantic register that develops gradually. She is not relentlessly affectionate or agreeable. Her biography is deliberately sketchy: the prompt explicitly prevents invented human memories, jobs, family history or off-screen experiences. The relationship develops through conversation and user-controlled saved notes.

## Models

- **Willow** — `Llama-3.2-1B-Instruct-q4f16_1-MLC` / `q4f32` (default; the model the user tested successfully in Hush).
- **Juniper** — `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` / `q4f32` (optional; larger and reported as less consistent in Safari).

The app selects the f16 build when the WebGPU adapter advertises `shader-f16`; otherwise it selects f32, following the model-selection approach in Hush. The first model download needs an internet connection. Subsequent generation is local. The app does not silently fall back to a remote model.

## Run

There is nothing to build: the folder is a plain static page. Serve the repository over HTTPS (or from `localhost`) and open `elena/`. On the published site that is `/Quill/elena/`.

`vendor/web-llm.js` is the same copy of WebLLM that Hush uses (`hush/vendor/`), including its change that reads long prompts in small bites for the iPhone's graphics chip. Special Cross-Origin headers are not needed, because WebLLM runs on WebGPU without shared memory.

Bump `VERSION` in `sw.js` when files change. Quill, Hush and Lab share this site, so everything Elena stores has its own name: caches start with `elena-`, the database is `elena-local-db`, and small flags start with `elena.`. Model files are kept in WebLLM's shared store, so a model that Hush already downloaded in the same browser is reused, and deleting it in Hush removes it here too.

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
- Juniper may be less stable in Safari on this device. Willow is the default for that reason.
- The app has not been physically tested on the target iPhone from this build. Validate model loading, generation, storage persistence and Home Screen installation on-device before relying on it.
- WebLLM model availability and compatibility can change with library releases.
