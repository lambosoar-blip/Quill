# Quill for Windows

Quill for Windows 10 and 11: the same simple word processor as the Mac version, with the AI proofreader.

## Getting it

Each change to this folder is built and tested on a Windows computer at GitHub. To download it:

1. Open the repository's **Actions** tab and choose the latest green run of **Quill for Windows**.
2. Under **Artifacts**, download **Quill-Setup** (about 115 MB) and unzip it. You need to be signed in to GitHub to see the download.
3. Run **Quill-Setup-1.0.0.exe** to install Quill, with Start menu and desktop shortcuts. Or download **Quill-Portable** instead to run Quill without installing it.

The app isn't signed, so Windows may show "Windows protected your PC" the first time. Click **More info**, then **Run anyway**.

## What it does

- Rich text: Normal, Title and Heading styles, fonts and sizes, text and highlight colors, bold, italic, underline, strikethrough, alignment including justify, bulleted and numbered lists, pictures (paste or drag in).
- Page view at A4, A5, US Letter or US Legal, or no pages (View menu). Paragraphs move to the next page instead of running into the margin.
- Zoom from 50% to 300%.
- A toolbar that appears when the pointer touches the top of the window (or always: View ▸ Always Show Toolbar).
- Opens Word (.docx, and the text of old .doc files), RTF, OpenDocument (.odt), plain text, Markdown and HTML. Saves Word, RTF, OpenDocument, plain text and Markdown. Saving as plain text asks first, because it drops the formatting.
- Prints at the chosen page size.
- File ▸ Open Google Doc opens a Google Doc shared by link.
- Find and replace (Ctrl+F, Ctrl+H, F3).
- Windows' own spell checker, in the languages set up in Windows. Right-click a word for suggestions.
- The AI proofreader: Edit ▸ AI Proofreader, the ✦ button on the toolbar, or the ✦ pill at the bottom right. It sends finished sentences to Google's free Gemini AI with your own key (aistudio.google.com/apikey) and underlines possible mistakes in violet. Click one for the suggestion. F7 proofreads the whole document, F8 goes to the next suggestion. When one Gemini model is busy, Quill tries the next one.

The key is kept on your computer, encrypted with your Windows account.

## For developers

Built with Electron. `npm install`, then `npm start` to run it, `npm test` to run the automatic checks (`xvfb-run -a npm test` on Linux), and `npm run dist` on Windows to build the installer.

- `main.js`: windows, menus, files, Google Docs. `gemini.js`: the AI requests. `preload.js`: the bridge to the page.
- `src/`: the page (bundled into `app/renderer.js`): `index.js` editor, `proof.js` AI proofreader, `model.js`, `docx.js`, `odt.js`, `rtf.js`, `formats.js` file formats.
- `test/`: Playwright checks run against the real app, with a pretend Gemini server.
