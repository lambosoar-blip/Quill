# MahAi for Windows

The same page as the iPhone (`mahai/`), in a small Windows app that adds what a page can't do: staying by the clock, Windows notifications, starting with Windows, and the installed Office programs.

- `scripts/page.mjs` copies the page into the app. Change the page in `mahai/`, never the copy.
- `src-tauri/src/main.rs`: window, icon by the clock, notifications, one copy at a time.
- `src-tauri/src/office.rs`, `com.rs`: Excel, Word, PowerPoint and classic Outlook, through the automation they offer themselves. The new Outlook offers none.
- `src-tauri/src/web.rs`: the one request a plugin may make, to the server it is for: encrypted, or inside the house.
- `../src/office.js`: what she may ask of Office, and the cards the user says yes to. Changes to documents and the calendar only happen after a yes; a copy goes to Documents, MahAi copies. There is no code that sends or deletes mail.
- `../src/audit.js`: the fixed rules of the Excel check. `../src/ooxml.js` reads Office files joined to a message.

`.github/workflows/mahai-windows.yml` builds the installer, installs it, and tries it against `test/PretendOffice.cs`, a stand-in, because GitHub's machines have no Office. `../test/pc.test.mjs` tries the page alone, anywhere. The installer is not signed, so Windows warns the first time.
