# Maya OS

A small Linux on a USB stick that starts straight into Maya. Made for a mid-2007 iMac (Core 2 Duo, 3 GB) running OS X 10.11, whose own disk is never touched. 2.6 GB on the stick, which must hold 8 GB or more.

- `build.sh <work folder> [base wifi voice fit image]`: makes `maya-os.img` on an Ubuntu 24.04 machine, as root. `pack.sh` cuts it into pieces for the branch `maya-os-image` and fills in the Terminal script.
- `make-stick.sh`: what the user runs on the Mac. It offers only USB disks outside the Mac, downloads the image, checks it and the finished stick, and puts the Gemini key on it.
- `shell/`: what replaces `mac/Maya/app/main.m` here. `patch.py` fits Maya's own window and mind (`mac/Maya/web`, `brain.js`) at build time; those files stay the Mac's.
- `system/`: Ubuntu's side: packages, start-up, menu.
- `apps/`, `shell/apps.js`: the apps beside Maya. Quill is `windows/`'s page with its own bridge and colours. A new app in Maya's window is one `OS.app({...})`.
- `shell/hands.js`, `hands.py`: what Maya can do on the computer from the chat. The tools and their rules are in `hands.js`; `radio.js`, `screen.py` and `bluetooth.py` do what their names say. A new ability is one entry in `TOOLS` and one in `DO`.
- `payload.sh`: puts together everything that updates replace (`/usr/lib/maya` and single system files); `system/apply.py` puts it in place, on the stick and in the image alike.
- `update.sh <work folder> <new folder>`: makes an update from it. See below.
- `test/`: a pretend old Mac (QEMU). `start.sh` goes from a fresh stick to Maya's first screen.

## Good to know

- The first start asks for a password and makes an encrypted home (LUKS2) on the stick. The Gemini key moves in there and is wiped from the open part. A forgotten password cannot be recovered.
- The kernel is held at 6.8, because Broadcom's driver for this iMac's Wi-Fi is built for it.
- The Core 2 Duo has no SSE4. WebKit's DFG compiler uses it regardless and crashes, so `shell/session` switches that compiler off.
- The Command key is Ctrl (`keyboards.py`), so openbox sees Command-Tab as Control-Tab.
- Deleting, replacing and switching off always go through a button in the chat, whatever the model says. After she has read something from outside (web, file, notes), so do all other changes to files, because words in there could try to steer her.
- Bluetooth is off after every start, and nothing may switch the chip by itself (`shell/bluetooth-switch`). A Bluetooth keyboard works on an old Mac because its chip passes the keyboard on like a cabled one; that must also work for the password. Switching it on asks for a key press within 30 seconds. Keyboards and mice are never paired, because that would undo their pairing with macOS.
- `system/parts` lists packages of Ubuntu that image 1.0 lacks. An update carries them, and `apply.py` installs them with apt.
- Spotify is its web player in a second Firefox profile without bars (`shell/spotify`); its Linux app needs a newer processor.
- The voice chat (`shell/talk.js`, `shell/ear.py`): the microphone is open only while it is the user's turn, and every sound output is muted meanwhile. What was muted is kept in `Maya/muted.json` and undone at the next start, because the sound system remembers it. A recording stays in memory; Google writes it down, and the words then go the way of a typed message.
- The looks of the chat are colours in `shell/looks.css`, one line each, and a name in `shell/looks.js` and `shell/hands.js`.
- Quill's GECToR proofreader is left out: its engine needs a newer processor. Printing makes a PDF.
- The boot files are written once. Updates never touch the Mac's firmware.
- The second menu entry, "simple picture", is for a dark screen.
- `test/qmp.py` types by key position: on the French layout "piano" arrives as "piqno".

## Updates

1. Raise the number in `VERSION`, write what is new in `WORDS` (a line each, shown beside the button), run `update.sh`.
2. Put `update.json` and `maya-update-N.tar.gz` on the branch `maya-os-image`. The Update button finds them, checks the fingerprint and swaps `/usr/lib/maya` in one step. Home, password, voices and Ubuntu's packages are not touched.
3. `maya-guard` runs before the password. A version whose page did not come up in two starts makes way for the one before.

Sticks made from image 1.0 have no button. `maya-update.sh` puts `maya-update-N.cpio`, `start.cfg` and `BOOTX64.EFI` on their start-up part from the Mac; the update goes in at the next start. These three name image 1.0's own partition and kernel, so they are for sticks from that image only.
