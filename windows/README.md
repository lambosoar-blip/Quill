# Quill for Windows

Quill for Windows 10 and 11: the same simple word processor as the Mac version, with a proofreader that runs on your computer.

## Getting it

Each change to this folder is built and tested on a Windows computer at GitHub. To download it:

1. Open the repository's **Actions** tab and choose the latest green run of **Quill for Windows**.
2. Under **Artifacts**, download **Quill-Setup** and unzip it. You need to be signed in to GitHub to see the download.
3. Run **Quill_1.0.0_x64-setup.exe** to install Quill for your Windows account (no administrator needed). Or download **Quill-Portable** instead, unzip it, and run **Quill.exe** from the folder without installing it. Keep the `gector` folder next to Quill.exe: it is the proofreader.

The app isn't signed, so Windows may show "Windows protected your PC" the first time. Click **More info**, then **Run anyway**. Quill uses Microsoft Edge WebView2, which Windows 10 and 11 already have; if a computer doesn't, the installer downloads it.

## What it does

- Rich text: Normal, Title and Heading styles, fonts and sizes, text and highlight colors, bold, italic, underline, strikethrough, alignment including justify, bulleted and numbered lists, pictures (paste or drag in).
- Page view at A4, A5, US Letter or US Legal, or no pages (View menu). Paragraphs move to the next page instead of running into the margin.
- Zoom from 50% to 300%.
- A toolbar that appears when the pointer touches the top of the window (or always: View ▸ Always Show Toolbar).
- Opens Word (.docx, and the text of old .doc files), RTF, OpenDocument (.odt), plain text, Markdown and HTML. Saves Word, RTF, OpenDocument, plain text and Markdown. Saving as plain text asks first, because it drops the formatting.
- Prints at the chosen page size.
- File ▸ Open Google Doc opens a Google Doc shared by link.
- Find and replace (Ctrl+F, Ctrl+H, F3).
- Windows' own spell checker, in the languages set up in Windows.

### The proofreader

- **Mistakes, on your computer.** Quill has GECToR built in, Grammarly's open grammar-correction model (Apache-2.0). It checks each finished sentence on your computer, with no account, key or internet, and underlines possible mistakes in violet. Click one for the fix. F7 checks the whole document, F8 goes to the next suggestion. Turn it on or off with Edit ▸ Proofreader or the ✦ button.
- **It respects your writing.** Quill never suggests a change that adds or removes a quotation mark, swaps British and American spelling (colour/color, grey/gray, realise/realize), or capitalises the word after dialogue ("Wait," she said).
- **Smoother sentences (optional).** GECToR fixes words; it can't rephrase. To have clunky sentences flagged with one or two smoother versions, turn on Edit ▸ Suggest Smoother Sentences and paste a free Google Gemini key (aistudio.google.com/apikey). Those sentences go to Google; nothing else does. The ideas get the same checks, so they keep your quotation marks and spelling. They show with a dotted underline; click to pick one.

The Gemini key is kept in Quill's settings file in your Windows user folder.

## For developers

Built with Tauri 2 (Rust and WebView2). The page is plain JavaScript in `src/`, bundled by esbuild into `app/`.

- `src-tauri/`: the Windows app: windows, menus, files, settings, Google Docs (`src/main.rs`).
- `src/bridge-tauri.js`: the page's bridge to the app (`window.quill`).
- `src/index.js` editor, `src/proof.js` proofreader, `src/guards.js` the three rules on suggestions, `src/gemini.js` smoother sentences, `src/gector/` GECToR (tokenizer, tagging and edits ported from gotutiyan/gector, run in a worker with onnxruntime-web), file formats in `docx.js`, `odt.js`, `rtf.js`, `doc.js`, `formats.js`.
- `tools/gector/convert.py` turns Grammarly's published weights into the 8-bit ONNX model and reference answers; `tools/gector/check.mjs` checks Quill's JavaScript against them. GitHub runs both on every build.
- `devshell/`: a small Electron copy of the bridge, only for running the page and its checks on Linux or macOS (`npm start`, `xvfb-run -a npm test`, with `QUILL_GECTOR_DIR` pointing at a converted model).
- `test/`: Playwright checks. On Windows they drive the installed app through WebView2's debugging port (`QUILL_SHELL=tauri QUILL_EXE=...`).

To build on Windows: put the converted model in `src-tauri/resources/gector/`, then `npm ci` and `npm run build`.

## Licences

GECToR's code and weights are © Grammarly, Inc., under the Apache License 2.0; the converted model ships with its licence and notice files in the `gector` folder. Parts of the tagging and edit logic are ported from gotutiyan/gector's code (its downloadable models, which are for non-commercial use only, are not used). onnxruntime-web is © Microsoft, MIT.
