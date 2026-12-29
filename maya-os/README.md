# Maya OS

A small Linux on a USB stick that starts straight into Maya. Made for a mid-2007 iMac (Core 2 Duo, 3 GB) running OS X 10.11, whose own disk is never touched. 2.6 GB on the stick, which must hold 8 GB or more.

- `build.sh <work folder> [base wifi voice fit image]`: makes `maya-os.img` on an Ubuntu 24.04 machine, as root. `pack.sh` cuts it into pieces for the branch `maya-os-image` and fills in the Terminal script.
- `make-stick.sh`: what the user runs on the Mac. It offers only USB disks outside the Mac, downloads the image, checks it and the finished stick, and puts the Gemini key on it.
- `shell/`: what replaces `mac/Maya/app/main.m` here. `patch.py` fits Maya's own window and mind (`mac/Maya/web`, `brain.js`) at build time; those files stay the Mac's.
- `system/`: Ubuntu's side: packages, start-up, menu.
- `test/`: a pretend old Mac (QEMU). `start.sh` goes from a fresh stick to Maya's first screen.

## Good to know

- The first start asks for a password and makes an encrypted home (LUKS2) on the stick. The Gemini key moves in there and is wiped from the open part. A forgotten password cannot be recovered.
- The kernel is held at 6.8, because Broadcom's driver for this iMac's Wi-Fi is built for it.
- The Core 2 Duo has no SSE4. WebKit's DFG compiler uses it regardless and crashes, so `shell/session` switches that compiler off.
- The boot files are written once. Updates never touch the Mac's firmware.
- The second menu entry, "simple picture", is for a dark screen.
- `test/qmp.py` types by key position: on the French layout "piano" arrives as "piqno".
