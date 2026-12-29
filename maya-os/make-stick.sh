#!/bin/bash
# Makes a Maya OS stick on a Mac (OS X 10.11 or later). In Terminal:  bash ~/Downloads/make-maya-stick.sh
# It writes only to a USB disk outside the Mac, after you have typed its name. Your Gemini key goes from here to the
# stick and nowhere else.
set -u
export PATH=/usr/bin:/bin:/usr/sbin:/sbin LC_ALL=C
SUM="@SUM@"; BYTES=@BYTES@     # filled in when the image is made
FROM="${MAYA_FROM:-https://raw.githubusercontent.com/lambosoar-blip/Quill/maya-os-image}"; PIECES=@PIECES@
HERE=$(cd "$(dirname "$0")" && pwd)
say() { printf '\n%s\n' "$*"; }
stop() { say "$*"; say "Nothing more was done."; exit 1; }
field() { diskutil info "$1" | sed -n "s|^ *$2: *||p" | head -1; }

[ "$(uname)" = Darwin ] || stop "This is for a Mac."
FILE=""
for f in "$HERE/maya-os.img.gz" "$HOME/Downloads/maya-os.img.gz"; do [ -f "$f" ] && { FILE=$f; break; }; done
image() { gunzip -c "$FILE"; }

say "Maya OS stick"
if [ -z "$FILE" ]; then
  FILE="$HOME/Downloads/maya-os.img.gz"; PART="$HOME/Downloads/maya-os-pieces"; mkdir -p "$PART"
  echo "Downloading Maya OS (1.1 GB, in $PIECES pieces) into Downloads."
  echo "If it is interrupted, start this again and it goes on from there."
  # -k: an old Mac doesn't know today's certificates. The fingerprint above decides whether the file is the right one.
  for p in $(seq 1 "$PIECES"); do
    [ -f "$PART/$p" ] && continue
    echo "Piece $p of $PIECES"
    for n in 1 2 3 4 5; do
      curl -fkL -# -C - --connect-timeout 30 --speed-limit 100 --speed-time 60 -o "$PART/$p.part" "$FROM/maya-os-$p" && { mv "$PART/$p.part" "$PART/$p"; break; }
      [ $n -lt 5 ] && { echo "The connection dropped. Trying again."; sleep 5; }
    done
    [ -f "$PART/$p" ] || stop "The download did not finish. Start this again to go on from where it stopped."
  done
  for p in $(seq 1 "$PIECES"); do cat "$PART/$p" || exit 1; done > "$FILE.part" && mv "$FILE.part" "$FILE" || stop "The pieces could not be joined. Is the disk full?"
  rm -r "$PART"
fi
echo "Checking the download. This takes a minute or two."
[ "$(image | shasum -a 256 | cut -c1-64)" = "$SUM" ] || stop "The download is damaged. Move the maya-os files in Downloads to the Trash and start this again."
echo "The download is complete."

# only whole disks that are on USB, outside the Mac, and hold 7 to 260 GB
STICKS=()
for d in $(diskutil list | sed -n 's/^\/dev\/\(disk[0-9][0-9]*\).*/\1/p' | sort -u); do
  [ "$(field "$d" Protocol)" = "${MAYA_WANT:-USB}" ] || continue
  case "$(field "$d" 'Device Location')$(field "$d" Internal)" in *Internal*|*Yes*) continue;; esac
  [ "$(field "$d" 'Read-Only Media' | cut -c1-3)" = Yes ] && continue
  size=$(diskutil info "$d" | grep -E '^ *(Total|Disk) Size:' | head -1 | sed 's/.*(\([0-9]*\) Bytes.*/\1/')
  case "$size" in ''|*[!0-9]*) continue;; esac
  [ "$size" -ge 7000000000 ] && [ "$size" -le 260000000000 ] || continue
  STICKS+=("$d"); [ ${#STICKS[@]} -eq 1 ] && say "USB sticks I found:"
  printf '  %-7s %4s GB   %s\n' "$d" "$((size / 1000000000))" "$(field "$d" 'Device / Media Name')"
  diskutil list "$d" | awk 'NR>2' | sed 's/^/            /'
done
[ ${#STICKS[@]} -gt 0 ] || stop "I see no USB stick of 8 GB or more. Plug one in and start again."
say "Everything on the stick you choose will be erased, for good."
printf 'To go on, type the short name at the start of its line, such as %s. To stop, just press Return: ' "${STICKS[0]}"
read -r D
OK=""; for d in "${STICKS[@]}"; do [ "$D" = "$d" ] && OK=1; done
[ -n "$OK" ] || stop "That is not one of the short names in the list, so no stick was chosen."

say "Paste your Gemini key and press Return. (To enter it later, just press Return.)"
while :; do
  printf 'Key: '; read -r KEY; KEY=$(printf %s "$KEY" | tr -d '[:space:]')
  [ -z "$KEY" ] && { echo "No key for now. Maya will ask for it."; break; }
  case "$KEY" in *[!A-Za-z0-9._-]*) echo "That has characters a key never has. Please copy it once more."; continue;; esac
  [ ${#KEY} -ge 30 ] && { echo "Good: ${#KEY} characters, ending in ...${KEY: -4}."; break; }
  echo "That looks too short. Please copy it once more."
done
say "If you sync Maya with your iPhone or this Mac, paste the sync code too. (Otherwise just press Return.)"
printf 'Sync code: '; read -r SYNC; SYNC=$(printf %s "$SYNC" | tr -cd 'A-Za-z0-9 -')
KEYS=$(defaults read com.apple.HIToolbox AppleSelectedInputSources 2>/dev/null | sed -n 's/.*"KeyboardLayout Name" = "\{0,1\}\([^";]*\).*/\1/p' | head -1 | tr -cd 'A-Za-z0-9 .-')
ZONE=$(readlink /etc/localtime | sed 's/.*zoneinfo\///' | tr -cd 'A-Za-z0-9_/+-')

say "Now this Mac asks for your own Mac password, because writing a whole stick needs it. Nothing shows while you type."
sudo -v || stop "Without the password I can't write the stick."
( while sleep 50; do sudo -n -v 2>/dev/null || exit; done ) & ALIVE=$!
trap 'kill $ALIVE 2>/dev/null' EXIT
diskutil unmountDisk "$D" >/dev/null || stop "The stick is in use. Close its windows and start again."
say "Copying. This takes 5 to 15 minutes; leave the stick in. Checking it afterwards takes about as long again."
image | sudo dd of="/dev/r$D" ibs=64k obs=1m 2>/dev/null   # whole pieces: the raw disk refuses odd ones
[ "${PIPESTATUS[1]}" = 0 ] || stop "The copy stopped before the end. Try again, or try another stick."
diskutil unmountDisk "$D" >/dev/null 2>&1
echo "Checking the stick."
[ "$(sudo dd if="/dev/r$D" bs=1m count=$((BYTES / 1048576)) 2>/dev/null | shasum -a 256 | cut -c1-64)" = "$SUM" ] || stop "The stick does not hold what was written to it. It may be worn out; please try another one."
{ printf 'MAYA1\n{"key":"%s","sync":"%s","keyboard":"%s","zone":"%s"}' "$KEY" "$SYNC" "$KEYS" "$ZONE"; head -c 65536 /dev/zero; } | head -c 65536 | sudo dd of="/dev/r$D" ibs=4k obs=64k seek=16 2>/dev/null
[ "${PIPESTATUS[2]}" = 0 ] || stop "The stick is ready, but the key could not be put on it. Maya will ask for it."
sync; diskutil eject "$D" >/dev/null 2>&1
say "Your Maya OS stick is ready."
echo "Leave it in, restart the Mac, and hold the Option key from the chime until you see the disks. Choose the one called EFI Boot."
echo "If macOS says that it can't read the disk, choose Ignore or Eject, never Initialize."
