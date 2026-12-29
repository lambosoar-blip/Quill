#!/bin/bash
# Brings a Maya OS stick up to date from a Mac (OS X 10.11 or later). In Terminal:  bash ~/Downloads/maya-update.sh
# It changes only the small start-up part of the stick. Your files, conversation, key and password are not touched:
# the stick does the rest by itself the next time it starts.
set -u
export PATH=/usr/bin:/bin:/usr/sbin:/sbin LC_ALL=C
V="@V@"; SUM="@SUM@"; BOOT="@BOOT@"; START="@START@"     # filled in when the update is made
FROM="${MAYA_FROM:-https://raw.githubusercontent.com/lambosoar-blip/Quill/maya-os-image}"
say() { printf '\n%s\n' "$*"; }
stop() { say "$*"; say "Nothing on the stick was changed."; exit 1; }
sum() { shasum -a 256 "$1" | cut -c1-64; }
[ "$(uname)" = Darwin ] || stop "This is for a Mac."

say "Maya OS, update to version $V"
P=$(diskutil list | awk '/MAYASTART/ {print $NF}')
# some versions of macOS don't show that name; then it is the small EFI part that comes second on its disk
[ -n "$P" ] || P=$(diskutil list | awk '/EFI/ && /67\.1 MB/ && $NF ~ /s2$/ {print $NF}')
[ -n "$P" ] || stop "I see no Maya OS stick. Plug it in, wait a few seconds and start this again."
[ "$(echo "$P" | wc -l)" -eq 1 ] || stop "I see more than one Maya OS stick. Leave only one in and start this again."
T=$(mktemp -d /tmp/maya-update.XXXXXX) || exit 1
trap 'rm -rf "$T"' EXIT
echo "Downloading the update."
# -k: an old Mac doesn't know today's certificates. The fingerprints above decide whether the files are the right ones.
get() {
  for n in 1 2 3 4 5; do curl -fkL -# -C - --connect-timeout 30 --speed-limit 100 --speed-time 60 -o "$T/$2" "$FROM/$1" && break; [ $n -lt 5 ] && { echo "The connection dropped. Trying again."; sleep 5; }; done
  [ -f "$T/$2" ] && [ "$(sum "$T/$2")" = "$3" ] || stop "The download did not arrive whole. Please start this again."
}
get "maya-update-$V.cpio" update.cpio "$SUM"; get BOOTX64.EFI BOOTX64.EFI "$BOOT"; get start.cfg start.cfg "$START"

say "Now this Mac asks for your own Mac password, because the start-up part of a stick is protected. Nothing shows while you type."
sudo -v || stop "Without the password I can't open the stick."
sudo diskutil unmount "$P" >/dev/null 2>&1   # if it is open already, it is opened again at a place of our own
M="$T/stick"; mkdir "$M"; sudo mount -t msdos "/dev/$P" "$M" || stop "The stick could not be opened. Take it out, plug it in again and start this again."
trap 'sudo umount "$M" 2>/dev/null; rmdir "$M" 2>/dev/null && rm -rf "$T"' EXIT
sudo grep -q @ROOT@ "$M/EFI/BOOT/BOOTX64.EFI" 2>/dev/null || stop "This does not look like a Maya OS stick that can be updated this way."
bad() { sudo rm -f "$M/maya/new.cpio"; sync; stop "$*"; }
echo "Copying it to the stick."
sudo mkdir -p "$M/maya" && sudo cp "$T/update.cpio" "$M/maya/new.cpio" && sudo cp "$T/start.cfg" "$M/maya/start.cfg" && sync || bad "The update could not be copied."
[ "$(sudo shasum -a 256 "$M/maya/new.cpio" | cut -c1-64)" = "$SUM" ] || bad "The copy on the stick is damaged. Please try again."
# the first program: the new one is checked beside the old one before it takes its place
sudo cp "$T/BOOTX64.EFI" "$M/EFI/BOOT/NEW.EFI" && sync && [ "$(sudo shasum -a 256 "$M/EFI/BOOT/NEW.EFI" | cut -c1-64)" = "$BOOT" ] || { sudo rm -f "$M/EFI/BOOT/NEW.EFI"; bad "The update could not be copied."; }
sudo mv -f "$M/EFI/BOOT/NEW.EFI" "$M/EFI/BOOT/BOOTX64.EFI" && sudo mv -f "$M/maya/new.cpio" "$M/maya/update.cpio" || { say "The last step failed. Please start this again."; exit 1; }
sync; sudo umount "$M" && diskutil eject "${P%s*}" >/dev/null 2>&1
say "The update is on the stick."
echo "Start the iMac from the stick as always. The first time takes a few minutes longer; then type your start-up password as before."
echo "From now on, the Update button in Maya OS does this without the Mac."
