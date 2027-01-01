#!/bin/bash
# Puts the dongle's driver and its menu on this Mac. Remove.command takes them away again.
# Needs no internet. It never changes the Mac's protection itself: it only checks it.
cd "$(dirname "$0")" || exit 1
HERE=$(pwd)
. "$HERE/parts/common.sh"

[ "$(uname -m)" = x86_64 ] || { echo "This only works on a Mac with an Intel processor."; exit 1; }
MAJOR=$(sw_vers -productVersion | cut -d. -f1)
[ "$MAJOR" -ge 11 ] || { echo "This needs macOS Big Sur or later."; exit 1; }
for f in macOS-RTL-WIFI.kext RTLWiFiBar.app; do
  [ -d "$HERE/parts/$f" ] || { echo "The folder is not complete. Please unzip it again and keep everything together."; exit 1; }
done
if [ "$(protection_state "$(csrutil status 2>/dev/null)")" = full ]; then
  say_box "Not yet: the Mac still blocks this kind of driver."
  echo "Nothing was changed. Do step 2 of \"Read me first\" and then open Install again."
  exit 1
fi

if [ "$(id -u)" != 0 ]; then
  echo "Your Mac password is needed. It stays invisible while you type."
  exec sudo /bin/bash "$HERE/Install.command"
fi

stop_app
for t in "${OLD_THINGS[@]}"; do
  [ -e "$t" ] || continue
  mkdir -p "$OLD$(dirname "$t")"
  rm -rf "$OLD$t"
  mv "$t" "$OLD$t" && echo "Set aside the old driver part: $t"
done
[ -d "$OLD" ] && pkill -x StatusBarApp 2>/dev/null

rm -rf "$KEXT" "$APP"
ditto "$HERE/parts/macOS-RTL-WIFI.kext" "$KEXT" && ditto "$HERE/parts/RTLWiFiBar.app" "$APP" || { echo "Copying failed. Nothing is active."; rm -rf "$KEXT" "$APP"; exit 1; }
xattr -cr "$KEXT" "$APP"
chown -R root:wheel "$KEXT" "$APP"
chmod -R u=rwX,go=rX "$KEXT" "$APP"

cat > "$AGENT" <<'P'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>quill.dongle</string>
<key>Program</key><string>/Applications/RTLWiFiBar.app/Contents/MacOS/RTLWiFiBar</string>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ThrottleInterval</key><integer>15</integer>
</dict></plist>
P
chown root:wheel "$AGENT"; chmod 644 "$AGENT"

touch "$LE"
mkdir -p "$STORE"
echo "Asking macOS to accept the driver. This can take a minute..."
kmutil load -p "$KEXT" > "$STORE/install.txt" 2>&1 || true

say_box "Copied. Two things are left."
echo "1. If macOS says something was blocked: Apple menu, System Preferences,"
echo "   Security & Privacy, General. Click the lock, then Allow."
echo "2. Restart the Mac with the dongle plugged in. Then click the new Wi-Fi sign"
echo "   at the top right and choose your network."
