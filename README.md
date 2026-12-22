# Quill

A simple, quiet word processor for iPhone and iPad (works in any modern browser).

Open the site in Safari, tap **Share ▸ Add to Home Screen**, and Quill gets its own icon,
opens full screen and works offline. Documents are kept on your device only.

- Formatting: title, heading, bold, italic, underline, lists, alignment
- Opens Word (.docx) and text files from the Files app
- Shares or saves copies as Word (.docx) or plain text
- Proofreader: checks each sentence as you finish it and underlines possible mistakes (solid) and style suggestions (dotted). Tap a mark for a fix. Runs fully offline on the device.

Uses [Harper](https://github.com/automattic/harper) (Apache-2.0) for the proofreader, [JSZip](https://stuk.github.io/jszip/) (MIT) and [Mammoth](https://github.com/mwilliamson/mammoth.js) (BSD-2-Clause); licences in `vendor/`.

## Mac version

A separate Mac version of Quill lives in [`mac/Quill.app`](mac/Quill.app). It is a small native word processor written in Python with the Cocoa bridge (PyObjC), and it is not part of the web app above.

To use it, download this repository, copy `mac/Quill.app` into your Applications folder, then Control-click it and choose **Open** the first time, because the app isn't signed. It opens Word, RTF, ODT, Markdown and text files.

Note: the launcher (`mac/Quill.app/Contents/MacOS/Quill`) runs `/usr/bin/python`, which Apple removed in macOS 12.3. As it stands, the app only starts on Macs that still have it.

## Windows version

Quill for Windows 10 and 11 lives in [`windows/`](windows/). It has the same features as the Mac version, with a proofreader (Grammarly's GECToR) that runs on the computer, and optional smoother-sentence ideas from Gemini. GitHub builds and tests it on Windows; see [`windows/README.md`](windows/README.md) for where to download the installer.
