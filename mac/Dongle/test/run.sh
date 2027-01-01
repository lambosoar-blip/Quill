#!/bin/bash
# run.sh <unzipped folder>: installs, checks and removes on a throwaway Mac.
set -ex
D=$1; . "$D/parts/common.sh"
[ "$(protection_state "System Integrity Protection status: enabled.")" = full ]
[ "$(protection_state "System Integrity Protection status: disabled.")" = lowered ]
[ "$(protection_state "$(printf 'System Integrity Protection status: unknown (Custom Configuration).\n\nConfiguration:\n\tApple Internal: disabled\n\tKext Signing: disabled\n\tFilesystem Protections: enabled')")" = lowered ]
[ "$(protection_state "$(printf 'status: unknown (Custom Configuration).\n\tKext Signing: enabled\n\tDebugging Restrictions: disabled')")" = full ]
csrutil status
sudo mkdir -p /Library/Extensions/RtWlanU.kext/Contents "/Library/Application Support/WLAN"
echo x | sudo tee /Library/LaunchAgents/Wlan.Software.plist
"$D/Install.command"
test -d "$KEXT"; test -d "$APP"; plutil -lint "$AGENT"
test ! -e /Library/Extensions/RtWlanU.kext; test ! -e "/Library/Application Support/WLAN"
cat "$STORE/install.txt"
if grep -iE "validating|invalid|undefined|unresolved|could not (resolve|find)" "$STORE/install.txt"; then exit 1; fi
kmutil showloaded --list-only 2>/dev/null | grep rtlwifi || echo "not loaded yet (waits for approval or a restart)"
codesign --verify --strict "$KEXT"
sleep 6; open "$APP"; sleep 4; pgrep -lf RTLWiFiBar
"$D/Report.command"; head -80 "$HOME/Desktop/Dongle report.txt"
"$D/Remove.command"
test ! -e "$KEXT"; test ! -e "$APP"; test ! -e "$AGENT"; test ! -e "$STORE"
test -d /Library/Extensions/RtWlanU.kext; test -e /Library/LaunchAgents/Wlan.Software.plist
sleep 2; if pgrep -x RTLWiFiBar; then exit 1; fi
echo ALL GOOD
