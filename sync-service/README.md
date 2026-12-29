# Maya's sync service

A small Cloudflare Worker. Each code has a locker of its own (a Durable Object with a little SQLite database), which the free plan includes. It lets the iPhone Maya and the Mac Maya share one conversation, notebook, personality and diary.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/lambosoar-blip/quill/tree/main/sync-service)

- **Nobody needs an account except the owner of the service.** The first device makes a code of 25 letters and digits; the other device types it.
- **The service can't read anything.** The locker number, the password and the keys all come from the code, on the device. Records arrive locked (AES-256, signed with HMAC-SHA256) and even their names are scrambled. The service sees sizes, times and how many there are. It keeps no log.
- **Limits**: 60,000 records or 60 MB for each code, 10 new codes a day from one address. A code that nobody has used for 400 days is erased. Cloudflare's free plan allows 100,000 requests a day; an open Maya asks up to three times a minute.
- The merging is in `maya/src/sync.js`, used by both apps. Its `ADDRESS` is where this service runs. While it is empty, both apps hide everything about sync.
- This repository's copy runs at `quill.lambosoar.workers.dev`. Cloudflare builds it again after every change on `main`, with **Root directory** set to `sync-service`. Without that setting it would serve the whole repository as a website instead.
- `npm install && npm test` runs the real service on your own computer with several pretend devices.
- **MahAi**'s page is served from here too (`assets` in `wrangler.jsonc`), so she has an address of her own.
- **MahAi** (`mahai/`) uses the same service with keys of its own, so a Maya code never opens a MahAi locker. Her devices can also leave the times of coming reminders (`/push`), each with its words locked. At that time the service wakes the devices through the push service of their maker, and they fetch the words (`/due`). For this part it does see when something is due.
