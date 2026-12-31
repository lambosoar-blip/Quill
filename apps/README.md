# Apps for Maya OS

Small apps, one page each. Every one opens in a browser at its own address, and Maya OS can install it from here.

| App | What it is | Address |
|---|---|---|
| [Nuage](nuage/) | The weather now, by the hour and for eight days. Real inside Maya OS 1.7.4 or later, an invented sample on the web. | https://lambosoar-blip.github.io/Quill/apps/nuage/ |
| [Pli](pli/) | Maya's mail app, trial version. The letters are invented and nothing is really sent. | https://lambosoar-blip.github.io/Quill/apps/pli/ |

## How it fits together

- `apps.json` is the list Maya reads. `build.js` makes it, so it's never written by hand.
- `<id>/app.json` holds the app's id, name, version, kind and one sentence about it, and what it needs from Maya OS, if anything.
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

## What an app may need

An app has no internet and no files. `"needs": ["weather"]` in its `app.json` asks Maya OS for one thing more, which Maya OS shows before the app is installed. `weather` is the only word there is.

The page asks the page around it and hears the answer as a `message` event:

```
parent.postMessage({ maya: 'weather', id: 1, do: 'places', words: 'Berlin' }, '*')              answer: { maya: 'weather', id: 1, places: [{ name, region, country, lat, lon }] }
parent.postMessage({ maya: 'weather', id: 2, do: 'forecast', lat: 52.52, lon: 13.41 }, '*')     answer: { maya: 'weather', id: 2, forecast: { … }, at: 1767225600000 }
parent.postMessage({ maya: 'weather', id: 3, do: 'credit' }, '*')                               opens Open-Meteo's page
```

`forecast` is Open-Meteo's own answer, always with the same fields, in °C, km/h and mm, and `at` is when Maya OS fetched it. When something goes wrong the answer holds `problem`, a sentence for the user. Open-Meteo's licence (CC BY 4.0) asks for a link to it wherever the data is shown, which is what `credit` is for.

Maya OS asks Open-Meteo itself and hands back only the weather and the names. The app chooses no address and reaches nothing else. Opened on the web nobody answers, so there the app shows a sample, plainly marked as one.

Open-Meteo is free for non-commercial use, without a key. An app or a Maya OS that is sold or carries ads would need their paid plan.

## The list

```json
{ "format": 1, "apps": [ { "id": "pli", "name": "Pli", "version": "0.1.0", "kind": "desktop", "about": "…", "page": "pli/index.html", "size": 149460, "sha256": "…" } ] }
```

An app that needs something also has `"needs": ["weather"]`. `version` is three whole numbers, compared one by one. `kind` is `phone`, `website`, `webapp` or `desktop`. `page` is always `<id>/index.html`, `size` is in bytes (5,000,000 at most), and `sha256` is the sum of the page's bytes. An id never changes.
