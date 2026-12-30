#!/bin/bash
# Repairs a Maya OS stick that doesn't start any more, on a Mac (OS X 10.11 or later). In Terminal:
#   bash ~/Downloads/repair-maya-stick.sh
# It writes the system on the stick anew, with version @V@. The locked part with your files is only read, to copy it to this
# Mac first; it stays on the stick as it is, with the same start-up password.
set -u
export PATH=/usr/bin:/bin:/usr/sbin:/sbin LC_ALL=C
SKIP=@SKIP@; BYTES=@BYTES@; SYSTEM="@SYSTEM@"; START="@START@"; PIECES=12     # filled in by make-repair.sh
PATCH="@PATCH@"
FROM="${MAYA_FROM:-https://raw.githubusercontent.com/lambosoar-blip/Quill/maya-os-image}"
DOWN="$HOME/Downloads"; COPY="${MAYA_COPY:-$HOME/Maya stick backup}"
WROTE=""
say() { printf '\n%s\n' "$*"; }
stop() { say "$*"; if [ -n "$WROTE" ]; then say "The system on the stick is not complete yet. Your files on it were not touched. Start this again to finish."; else say "Nothing on the stick was changed."; fi; exit 1; }
field() { diskutil info "$1" 2>/dev/null | sed -n "s|^ *$2: *||p" | head -1; }
bytes() { diskutil info "$1" 2>/dev/null | grep -E '^ *(Total|Disk|Partition) Size:' | head -1 | sed 's/.*(\([0-9]*\) Bytes.*/\1/'; }
sum() { shasum -a 256 | cut -c1-64; }
get() {   # file on the branch, place here
  for n in 1 2 3 4 5; do
    # -k: an old Mac doesn't know today's certificates. The fingerprints above decide whether a file is the right one.
    curl -fkL -# -C - --connect-timeout 30 --speed-limit 100 --speed-time 60 -o "$2.part" "$FROM/$1" && { mv "$2.part" "$2"; return; }
    [ $n -lt 5 ] && { echo "The connection dropped. Trying again."; sleep 5; }
  done
  stop "The download did not finish. Start this again to go on from where it stopped."
}
[ "$(uname)" = Darwin ] || stop "This is for a Mac."

say "Maya OS, repair of a stick"
# ---- which stick: only one that has exactly the parts of Maya OS, with a locked part
D=""
for d in $(diskutil list | sed -n 's/^\/dev\/\(disk[0-9][0-9]*\).*/\1/p' | sort -u); do
  [ "$(field "$d" Protocol)" = "${MAYA_WANT:-USB}" ] || continue
  case "$(field "$d" 'Device Location')$(field "$d" Internal)" in *Internal*|*Yes*) continue;; esac
  [ "$(bytes "${d}s2")" = 67108864 ] && [ "$(bytes "${d}s3")" = 3617587200 ] || continue
  [ -z "$D" ] || stop "I see more than one Maya OS stick. Leave only the damaged one in and start this again."
  D=$d
done
[ -n "$D" ] || stop "I see no Maya OS stick with your files on it. Plug it in, wait a few seconds and start this again."
LOCKED=$(bytes "${D}s4"); case "$LOCKED" in ''|*[!0-9]*) stop "I don't find the locked part with your files on this stick. Don't erase it; ask for help first.";; esac
echo "The stick: $(field "$D" 'Device / Media Name'), $(($(bytes "$D") / 1000000000)) GB ($D)"

# ---- the system, from Downloads or from the internet
mkdir -p "$DOWN"; FILE="$DOWN/maya-os.img.gz"; FIX="$DOWN/maya-repair-@V@.gz"
if [ ! -f "$FILE" ]; then
  PART="$DOWN/maya-os-pieces"; mkdir -p "$PART"; say "Downloading Maya OS (1.1 GB, in $PIECES pieces) into Downloads. If it is interrupted, start this again and it goes on."
  for p in $(seq 1 $PIECES); do [ -f "$PART/$p" ] || { echo "Piece $p of $PIECES"; get "maya-os-$p" "$PART/$p"; }; done
  for p in $(seq 1 $PIECES); do cat "$PART/$p" || exit 1; done > "$FILE.part" && mv "$FILE.part" "$FILE" || stop "The pieces could not be joined. Is the disk of this Mac full?"
  rm -r "$PART"
fi
[ -f "$FIX" ] && [ "$(gunzip -c "$FIX" 2>/dev/null | sum)" = "$START" ] || { rm -f "$FIX" "$FIX.part"; say "Downloading version @V@."; get "maya-repair-@V@.gz" "$FIX"; }
echo "Checking the downloads. This takes a minute or two."
[ "$(gunzip -c "$FIX" | sum)" = "$START" ] || { rm -f "$FIX"; stop "The download is damaged. Please start this again."; }
# one small file more than in the image: it says that the stick has its locked part already
system() { gunzip -c "$FILE" | PATCH="$PATCH" SKIP=$SKIP BYTES=$BYTES perl -e '
  binmode STDIN; binmode STDOUT; my @p = map { my ($a, $h) = split /:/; [$a, pack("H*", $h)] } split / /, $ENV{PATCH}; my ($skip, $left, $at, $d) = ($ENV{SKIP}, $ENV{BYTES}, 0);
  while ($skip > 0) { my $n = read(STDIN, $d, $skip > 1048576 ? 1048576 : $skip) or exit 1; $skip -= $n }
  while ($left > 0) { my $n = read(STDIN, $d, $left > 1048576 ? 1048576 : $left) or exit 1;
    for (@p) { my ($a, $b) = @$_; for my $i (0 .. length($b) - 1) { my $o = $a + $i - $at; substr($d, $o, 1) = substr($b, $i, 1) if $o >= 0 && $o < $n } }
    print $d or exit 1; $at += $n; $left -= $n }'; }
[ "$(system | sum)" = "$SYSTEM" ] || { mv "$FILE" "$FILE.damaged"; stop "The download of Maya OS is damaged, so I put it aside. Please start this again; it is fetched anew."; }
echo "The downloads are complete."

say "Now this Mac asks for your own Mac password (not the one of the stick), because reading and writing a whole stick needs it. Nothing shows while you type."
sudo -v || stop "Without the password I can't reach the stick."
( while sleep 50; do sudo -n -v 2>/dev/null || exit; done ) & ALIVE=$!
trap 'kill $ALIVE 2>/dev/null' EXIT
diskutil unmountDisk "$D" >/dev/null || stop "The stick is in use. Close its windows and start again."
M=$(sudo dd if="/dev/r${D}s4" bs=4096 count=1 2>/dev/null | head -c 6 | od -An -tx1 | tr -d ' \n')
[ -n "$M" ] || stop "This Mac does not let Terminal read the stick, or the stick is failing. On a newer Mac: System Preferences, Security & Privacy, Privacy, Full Disk Access, add Terminal there, and start this again."
[ "$M" = 4c554b53babe ] || stop "The locked part with your files doesn't look right. Don't erase the stick; ask for help first."

# ---- the copy
FREE=$(($(df -k "$HOME" | awk 'NR==2 {print $4}') * 1024)); G=$((LOCKED / 1000000000 + 1))
say "First a copy of the locked part to this Mac, $G GB. It stays locked: only your start-up password opens it."
if [ -f "$COPY/finished" ] && [ "$(cat "$COPY/finished")" = "$LOCKED" ]; then echo "There is one already, in \"$COPY\". I keep that one."
elif [ "$FREE" -lt $((LOCKED + 3000000000)) ]; then
  echo "This Mac has only $((FREE / 1000000000)) GB free, too little for it."
  printf 'The repair does not write to your files, but without a copy there is no way back if the stick itself is failing.\nType   without   to go on without a copy, or press Return to stop: '; read -r A; [ "$A" = without ] || stop "Stopped."
else
  mkdir -p "$COPY" && rm -f "$COPY/finished"; echo "This takes about $((LOCKED / 1200000000 + 1)) minutes or more. Leave the stick in."
  sudo dd if="/dev/r$D" bs=1m count=1 2>/dev/null > "$COPY/first" || stop "The stick could not be read."
  sudo dd if="/dev/r${D}s4" bs=1m 2>/dev/null > "$COPY/locked" & P=$!
  while kill -0 $P 2>/dev/null; do sleep "${MAYA_NAP:-10}"; printf '\r  %d percent ' "$(($(stat -f %z "$COPY/locked") * 100 / LOCKED))"; done; echo
  if ! wait $P || [ "$(stat -f %z "$COPY/locked")" != "$LOCKED" ]; then
    stop "The stick could not be read to the end, so it is probably failing. Don't write to it any more, and send this message on."
  fi
  echo "$LOCKED" > "$COPY/finished"; echo "The copy is in \"$COPY\"."
fi

# ---- the repair: part 3, then part 2; part 4 is never opened for writing
say "Now the system on the stick is written anew. Your files stay where they are."
printf 'Press Return to begin, or type   no   to stop: '; read -r A; [ -z "$A" ] || stop "Stopped."
KEYS=$(defaults read com.apple.HIToolbox AppleSelectedInputSources 2>/dev/null | sed -n 's/.*"KeyboardLayout Name" = "\{0,1\}\([^";]*\).*/\1/p' | head -1 | tr -cd 'A-Za-z0-9 .-')
ZONE=$(readlink /etc/localtime | sed 's/.*zoneinfo\///' | tr -cd 'A-Za-z0-9_/+-')
diskutil unmountDisk "$D" >/dev/null 2>&1; WROTE=1
echo "Writing. This takes 5 to 15 minutes; leave the stick in."
system | sudo dd of="/dev/r${D}s3" ibs=64k obs=1m 2>/dev/null
[ "${PIPESTATUS[1]}" = 0 ] || stop "The stick stopped taking data. It is probably worn out."
gunzip -c "$FIX" | sudo dd of="/dev/r${D}s2" ibs=64k obs=1m 2>/dev/null
[ "${PIPESTATUS[1]}" = 0 ] || stop "The start-up part could not be written."
{ printf 'MAYA1\n{"keyboard":"%s","zone":"%s"}' "$KEYS" "$ZONE"; head -c 65536 /dev/zero; } | head -c 65536 | sudo dd of="/dev/r${D}s1" ibs=4k obs=64k 2>/dev/null
sync; diskutil unmountDisk "$D" >/dev/null 2>&1
echo "Checking what the stick holds now. This takes about as long again."
worn="The stick does not hold what was written to it, so it is worn out. Your files are safe in the copy on this Mac if you made one. Send this message on, and I can put everything on a new stick."
[ "$(sudo dd if="/dev/r${D}s3" bs=1m count=$(((BYTES + 1048575) / 1048576)) 2>/dev/null | head -c $BYTES | sum)" = "$SYSTEM" ] || stop "$worn"
[ "$(sudo dd if="/dev/r${D}s2" bs=1m 2>/dev/null | sum)" = "$START" ] || stop "$worn"
diskutil eject "$D" >/dev/null 2>&1
say "The stick is repaired."
echo "Start the computer from it as always. The first start takes about ten minutes: it puts version @V@ in place by itself."
echo "Then type the same start-up password as before. If it isn't accepted, look at the keyboard shown at the bottom left."
echo "Keep the folder \"$COPY\" until you have seen that everything is there."
