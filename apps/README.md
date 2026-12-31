# Apps for Maya OS

Small apps, one page each. Every one opens in a browser at its own address, and Maya OS can install it from here.

| App | What it is | Address |
|---|---|---|
| [Pli](pli/) | Maya's mail app, trial version. The letters are invented and nothing is really sent. | https://lambosoar-blip.github.io/Quill/apps/pli/ |

## How it fits together

- `apps.json` is the list Maya reads. `build.js` makes it, so it's never written by hand.
- `<id>/app.json` holds the app's id, name, version, kind and one sentence about it.
- `<id>/index.html` is the whole app in one file, fonts and pictures included. If the app has a `src/` folder, `build.js` makes the page from it. Otherwise the page is taken as it is.
- `fonts/` holds Noto Sans and Noto Serif (Latin letters), under the SIL Open Font License 1.1, in full in `fonts/OFL.txt`.

After any change, raise `version` in `app.json` and run:

```
node apps/build.js
```

`node apps/build.js --check` changes nothing, and fails if a page or the list is out of date.

## Rules for a page

- It fetches nothing and links nowhere. The `Content-Security-Policy` line in its head, which `build.js` insists on, holds it to that.
- It has a plain `<style>` before its first script, because Maya OS puts the app's memory in front of it.
- It remembers things in `localStorage`, under names that begin with its own id, in less than 1.5 MB, and still works when it can't.
- It says inside what is invented or only pretended.

## The list

```json
{ "format": 1, "apps": [ { "id": "pli", "name": "Pli", "version": "0.1.0", "kind": "desktop", "about": "…", "page": "pli/index.html", "size": 149460, "sha256": "…" } ] }
```

`version` is three whole numbers, compared one by one. `kind` is `phone`, `website`, `webapp` or `desktop`. `page` is always `<id>/index.html`, `size` is in bytes (5,000,000 at most), and `sha256` is the sum of the page's bytes. An id never changes.
