# Maya OS

A small Linux on a USB stick that starts straight into Maya. Made for a mid-2007 iMac (Core 2 Duo, 3 GB) running OS X 10.11, whose own disk is never touched. 2.6 GB on the stick, which must hold 8 GB or more.

- `build.sh <work folder> [base wifi voice fit image]`: makes `maya-os.img` on an Ubuntu 24.04 machine, as root. `pack.sh` cuts it into pieces for the branch `maya-os-image` and fills in the Terminal script.
- `make-stick.sh`: what the user runs on the Mac. It offers only USB disks outside the Mac, downloads the image, checks it and the finished stick, and puts the Gemini key on it.
- `shell/`: what replaces `mac/Maya/app/main.m` here. `patch.py` fits Maya's own window and mind (`mac/Maya/web`, `brain.js`) at build time; those files stay the Mac's.
- `system/`: Ubuntu's side: packages, start-up, menu.
- `apps/`, `shell/apps.js`: the apps beside Maya. Quill is `windows/`'s page with its own bridge and colours. A new app in Maya's window is one `OS.app({...})`.
- `shell/hands.js`, `hands.py`: what Maya can do on the computer from the chat. The tools and their rules are in `hands.js`; `radio.js`, `screen.py`, `pictures.py`, `power.py` (battery and stick) and `bluetooth.py` do what their names say. A new ability is one entry in `TOOLS` and one in `DO`.
- `shell/easel.js` with `apps/easel/`: Easel, the design studio, beside Maya. `apps/easel/easel.js` is the studio's page; it has no text box and no key. `shell/studio.py` streams the drawing and fetches the letters (fonts).
- `shell/drive.py`, `drive.js`: Google Drive, as a place in Documents and as Maya's tool `drive`.
- `shell/media.py`: the folder Media. `shell/edge.py`: the corner and the dock over other programs.
- `shell/dock.js`: the dock. `shell/files.js`: Documents, with the menu, dragging and the search.
- `logo/`: the logo, as a drawing and as a picture; the picture is on the password screen (`gate.py`), the M is the Home button (`os.js`).
- `payload.sh`: puts together everything that updates replace (`/usr/lib/maya` and single system files); `system/apply.py` puts it in place, on the stick and in the image alike.
- `update.sh <work folder> <new folder>`: makes an update from it. See below.
- `shell/tester.js`: Maya's rules on a stick made for testers, which has the file `/usr/share/maya-os/tester`. Maya OS is for people of 18 and over; the rules are there in case someone younger uses it anyway. On every other stick nothing changes. `test/rules.test.js` checks that the right rules go to the model in both cases; run it after every change to `patch.py` or a name in `OS`.
- `test/`: a pretend old Mac (QEMU). `start.sh` goes from a fresh stick to Maya's first screen. `ai.js` is a pretend Gemini and Claude, `google.js` a pretend Google Drive.

## Good to know

- The first start asks for a password and makes an encrypted home (LUKS2) on the stick. The Gemini key moves in there and is wiped from the open part. A forgotten password cannot be recovered.
- The kernel is held at 6.8, because Broadcom's driver for this iMac's Wi-Fi is built for it.
- The Core 2 Duo has no SSE4. WebKit's DFG compiler uses it regardless and crashes, so `shell/session` switches that compiler off.
- The Command key is Ctrl (`keyboards.py`), so openbox sees Command-Tab as Control-Tab.
- Deleting, replacing and switching off always go through a button in the chat, whatever the model says. After she has read something from outside (web, file, notes), in that answer and in the next two, so do all other changes to files, new tasks and the microphone, because words in there could try to steer her.
- On a Mac, Bluetooth is off after every start, and nothing may switch the chip by itself (`shell/bluetooth-switch`). On other computers it starts as it was left. What is known about each computer is kept apart in `bluetooth.json`; the keys of paired devices lie in the locked part.
- `bluetooth.py` must hold on to its line to bluetoothd: without it GLib hangs up after every call, and each search ends a moment after it began.
- About that key press: A Bluetooth keyboard works on an old Mac because its chip passes the keyboard on like a cabled one; that must also work for the password. Switching it on asks for a key press within 30 seconds. Keyboards and mice are never paired, because that would undo their pairing with macOS.
- `system/parts` lists packages of Ubuntu that image 1.0 lacks. An update carries them, and `apply.py` installs them with apt.
- On Intel's Haswell chips (MacBook Air 2013) Firefox shows dark pages when it draws with the chip; `shell/drawing.py` decides at each start, by a policy, whether it may.
- Spotify is its web player in a second Firefox profile without bars (`shell/spotify`); its Linux app needs a newer processor.
- The voice chat (`shell/talk.js`, `shell/ear.py`): the microphone is open only while it is the user's turn, and every sound output is muted meanwhile. What was muted is kept in `Maya/muted.json` and undone at the next start, because the sound system remembers it. A recording stays in memory; Google writes it down, and the words then go the way of a typed message.
- The looks of the chat are colours in `shell/looks.css`, one line each, and a name in `shell/looks.js` and `shell/hands.js`.
- Claude Haiku (`shell/haiku.js`) can answer in Gemini's place, chosen in Settings or by asking her. `patch.py` sends every question of `brain.js` there; it translates to Anthropic's Messages API and back. With Haiku chosen nothing falls back to Google by itself. The voice chat's writing down and Quill's style advice stay with Google. History within one answer is only added to, never changed, because Anthropic checks that. The cost is counted from the numbers in each answer; prices are at the top of the file.
- Scans and photos (`shell/pictures.py`, `see` in `hands.js`): a picture is made upright and small enough, and goes to whoever answers her in a question of its own, three pages at a time; what comes back is text, and only that enters the conversation. The page never holds the picture, only a mark that `pictures.put_in` replaces on the way out. What is read this way counts as text from outside.
- The Terminal (`shell/terminal.py`) is a separate program. Maya can open it, and there is deliberately no way for her or her page to type in it. `sudo` there is `terminal-bin/sudo`, which runs `admin`: that asks for the start-up password on the terminal itself, because the accounts of Maya OS are locked. It counts for five minutes in the same shell.
- `MAYA_POWER` points to a pretend `/sys/class/power_supply` for tests. How full the start-up part is, is looked at by `gate.py` once a start, because it needs full rights.
- `MAYA_CLAUDE` points to a pretend Anthropic for tests, as `MAYA_API` does for Google.
- The apps' buttons are in a drawer (`#foot` in `shell/os.js`) that comes up when the mouse is at the bottom of her panel, so that her face has the room.
- Quill's GECToR proofreader is left out: its engine needs a newer processor. Printing makes a PDF.
- The boot files are written once. Updates never touch the Mac's firmware.
- The second menu entry, "simple picture", is for a dark screen; the third is the same for a PC, where it also asks for a finer picture.
- On a PC: `nouveau`, the driver for NVIDIA, is left out at the start (`system/grub.cfg`; `apply.py` changes the menu of older sticks), because laptops with two graphics chips can stop at it. The other chip draws at the screen's full number of dots.
- `shell/size.py` decides how large everything is drawn, for each screen by itself, and tells the page (zoom) and the other programs (`Xft.dpi`).
- Sleep: `maya-lock.service` puts `gate.py --lock` in front before the computer goes to sleep, also when a lid is closed. Without it there is no sleep. The locked part stays open in memory meanwhile. Bluetooth is switched off first, for the keyboard's sake.
- `system/firewall.nft` lets nothing in from outside. Nothing listens either.
- `test/qmp.py` types by key position: on the French layout "piano" arrives as "piqno".
- A drawing in Easel is asked from whoever answers Maya, in a question of its own (`OS.drawing`, header `X-Maya-Draw`): its rules and its answer never enter the conversation, the notebook or the diary. Its cost is counted with the rest.
- Designs are programs written by a model, so they are shut in: frames with `sandbox` and without an origin, and a content policy (`SHUT` in `apps/easel/frame.js`) that allows no address at all. WebKit gives `webkit.messageHandlers.maya` to every frame, so each question of her page carries a word that only the top page knows; `mine()` in `maya.py` refuses the rest. A program that never ends holds up the page; `beat()` notices and opens the page anew without it.
- Apps made in Easel are `Maya/app-ID.json`, what they saved is `Maya/kept-ID.json`, designs are `Maya/easel-ID.json`.
- Carnet (`shell/carnet.js`, `apps/carnet`) keeps the one list of contacts there is, in `Maya/contacts.json`, with the pictures in `contacts-photos.json`; `contacts-before.json` is the list as it was at the last start, for a damaged one. An app for mail should use `OS.contacts` and keep no list of its own. People from the Carnet that the user made in Easel come over once, each of them; that app stays. What is on a card is shown to Gemini only when the user ticked that in Carnet's settings, because with a free key people at Google may read it; Haiku may see it. It never goes into the notebook without a button.
- Apps from the user's own GitHub (`shell/github.py`, `shell/github.js`): Maya reads `apps/apps.json` on the pages of this repository, format 1, described in `apps/README.md` there. Only a press on Install fetches one page, whose size and SHA-256 must be those of the entry that was shown. It is code from outside: it gets the same closed frame as an app from Easel, with the content policy put in front once more, and is kept as `Maya/app-gh-ID.json`. Names of Maya OS's own apps are refused, and an older version never replaces a newer one. `MAYA_APPS` points to a pretend GitHub for tests (`test/github.test.py`).
- Closing leads back: whoever opens a file from a list hands `OS.openFile` a way back, and `P.close` in `shell/os.js` takes it. What Maya opens, or another program, has none, and just closes.
- Google Drive: the key is the user's own OAuth client of the type "Desktop app", in a "Personal" app at Google (console.cloud.google.com/auth/overview/personal; only the account that made it can use it, and Google asks for no verification, shows no warning and does not end it after seven days; the Drive API has to be switched on in the same project), kept with the leave in `~/.config/maya/drive.json`, in the locked part. Asked for are only `drive.readonly` and `drive.file`, so Google itself refuses any change to files that Maya did not add. New files go in her folder "From Maya", because `drive.file` may not write in others. Google's answer comes to a port of this computer that is open only meanwhile. `MAYA_GOOGLE` points to a pretend Google for tests.
- Finished music and films go from Downloads to Media (`shell/media.py`): when the size stands still, Firefox has no `.part` for it and no program has it open. Nothing is replaced; a taken name gets a number.
- The corner and the dock over other programs are Maya's own window, cut to them with the X server's Shape; so there is only one of each. With only Maya in view nothing is cut; `edge.py` then only notices the mouse and tells the page (`OS.over`). It notices also over frames such as Quill, where the page itself hears nothing of the mouse.
- Where windows are put aside, `edge.py` asks the X server whether a window is on the screen (`Cutter.seen`): a window put aside keeps its place in the list of windows and its size.
- The user's favourites in the dock are in `Maya/dock.json`.
- Changes to files go through `change` in `hands.py`, from the chat and from the mouse. `exact` is the mouse: paths are taken as they are (no search for a similar name), and a taken name gets a number. In the chat, replacing is offered with a button, or `both` keeps both. Copies are made under a hidden name first and named when they are whole.
- The search above the files looks at names only and forgets accents. The names are collected once and kept for 20 seconds, so that typing on does not read the stick again.
- A tap with two fingers is a right click (`system/touchpad.conf`). For mice without a right button there is a button with three dots at each file.
- What opens what is in one place, `shell/opens.js`; the user's own choices are in `Maya/opens.json`. Nothing that is opened is ever run.
- Web pages from the user's files open in Firefox, which gives each such page an origin of its own: it can show a picture beside it, but not read any file.
- Spreadsheets are read by `shell/sheet.py` in a process with limits for memory and time (.xls by Ubuntu's python3-xlrd), and the page only gets text. Formulas are never worked out here.
- `shell/box.py` runs scripts: bubblewrap with a file system made for it, no network unless switched on, a seccomp rule (no sockets of this computer, no ptrace, no io_uring) and limits. Only the user's own click on Run starts one; Maya's tool can write a script and show it.
- "Show as PDF" for presentations sends a copy to the user's Drive, fetches it as PDF and deletes that copy. This is the only delete that is ever asked of Google, and it names the file that Google made a moment before (`slides` in `drive.py`).
- Copies of Google documents: `~/.config/maya/drive-copies.json` knows where they are and whether the user changed them. `shifted` in `hands.py` keeps it, and Quill's `Maya/quill-recent.json`, right when files move.
- When a file was made is Linux's own birth time; saving puts a new file in the old one's place, so `keep_born` writes the first moment on it.
- `shell/desk.py` answers for the file manager on the session bus, so that Firefox's folder button shows the file in Maya. `system/mimeapps.list` and `shell/show` open files that other programs hand on.
- `python3 test/github.test.py` tries the apps from GitHub, also broken and tampered ones. `python3 test/files.test.py` tries spreadsheets, ZIP files, the closed box and the pretend Drive without a screen.
- The check at the start: Ubuntu's initrd has no fsck here, so `boot/maya-repair.cpio` is loaded behind it by the menu and brings one (`system/repair`). Both of its programs always end well: a stick that can't be repaired still starts, and one without the file starts as before. The result is in `/run/maya-repair.log`. The menu has a line without the check, and one that checks everything.

## Updates

1. Raise the number in `VERSION`, write what is new in `WORDS` (a line each, shown beside the button), run `update.sh`.
   It needs the private key for the seal: `MAYA_KEY=<file> ./update.sh …`. Without `MAYA_KEY` everything is made except the seal, and whoever holds the key adds it with `seal.py <folder> <key>`. The key is never in this repository, which is public. Its other half is `shell/update.pub`. Maya OS from 1.4 on refuses updates without the seal and versions that are not newer, so a lost key means one update by hand.
2. Put `update.json` and `maya-update-N.tar.gz` on the branch `maya-os-image`. The Update button finds them, checks the fingerprint and swaps `/usr/lib/maya` in one step. Home, password, voices and Ubuntu's packages are not touched.
3. `maya-guard` runs before the password. A version whose page did not come up in two starts makes way for the one before.

Sticks made from image 1.0 have no button. `maya-update.sh` puts `maya-update-N.cpio`, `start.cfg` and `BOOTX64.EFI` on their start-up part from the Mac; the update goes in at the next start. These three name image 1.0's own partition and kernel, so they are for sticks from that image only.

## Repair

`make-repair.sh` makes `repair-maya-stick.sh`, for a stick whose system part is damaged. On the Mac it copies the locked part (still locked) to `~/Maya stick backup`, then writes parts 3, 2 and 1 anew and never part 4. Part 3 is image 1.0 with one file more, `/var/lib/maya/ready`: without that file the first screen would ask for a new password and `disk.make` would make a new, empty locked part. `stick/maya-again` does the rest at the first start: the room, the update, the keyboard and the time zone.
