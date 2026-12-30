# Shared by the three .command files.
LE=/Library/Extensions
KEXT=$LE/macOS-RTL-WIFI.kext
APP=/Applications/RTLWiFiBar.app
AGENT=/Library/LaunchAgents/quill.dongle.plist
STORE="/Library/Application Support/Dongle"
OLD="$STORE/old-driver"

say_box() { echo; echo "--------------------------------------------------"; echo "$1"; echo "--------------------------------------------------"; }

# protection_state: reads "csrutil status" text, answers lowered | full
protection_state() {
  case "$1" in
    *"Kext Signing: disabled"*) echo lowered ;;
    *"Protection status: disabled"*) echo lowered ;;
    *) echo full ;;
  esac
}

console_uid() { stat -f %u /dev/console 2>/dev/null || echo 0; }

stop_app() {
  local u; u=$(console_uid)
  [ "$u" != 0 ] && launchctl bootout "gui/$u" "$AGENT" 2>/dev/null
  pkill -x RTLWiFiBar 2>/dev/null
  return 0
}

# What TP-Link's own (Realtek) driver leaves behind. It answers to the same name
# as the new driver, so both together would fight over the dongle.
OLD_THINGS=(
  "/Library/Extensions/RtWlanU.kext"
  "/Library/Extensions/RtWlanU1827.kext"
  "/Library/LaunchAgents/Wlan.Software.plist"
  "/Library/LaunchDaemons/Wlan.Software.plist"
  "/Library/Application Support/WLAN"
)
