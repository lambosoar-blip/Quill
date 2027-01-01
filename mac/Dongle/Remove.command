#!/bin/bash
# Takes everything away that Install.command added.
cd "$(dirname "$0")" || exit 1
HERE=$(pwd)
. "$HERE/parts/common.sh"
if [ "$(id -u)" != 0 ]; then
  echo "Your Mac password is needed. It stays invisible while you type."
  exec sudo /bin/bash "$HERE/Remove.command"
fi
stop_app
rm -rf "$KEXT" "$APP" "$AGENT"
for t in "${OLD_THINGS[@]}"; do
  [ -e "$OLD$t" ] && [ ! -e "$t" ] && mv "$OLD$t" "$t" && echo "Put back: $t"
done
rm -rf "$STORE"
touch "$LE"
say_box "Removed. Unplug the dongle and restart."
echo "To give the Mac its full protection back: restart holding Command and R,"
echo "Utilities, Terminal, type:  csrutil enable   and restart."
