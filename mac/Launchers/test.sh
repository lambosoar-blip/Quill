#!/bin/bash
# Tries the built apps on a Mac with Firefox: test.sh <folder with the apps> <folder for pictures>
APPS="$1"; SHOTS="$2"; mkdir -p "$SHOTS"; FAILED=0
pid() { ps -axo pid=,command= | grep -F "Firefox.app/Contents/MacOS/" | grep -F "$1 Launcher/profile" | grep -v -e plugin-container -e crash -e grep | awk '{print $1}'; }
windows() { osascript -l JavaScript -e "ObjC.import('CoreGraphics'); ObjC.deepUnwrap(ObjC.castRefToObject(\$.CGWindowListCopyWindowInfo(1,0))).filter(w=>w.kCGWindowOwnerPID===$1&&w.kCGWindowLayer===0&&w.kCGWindowBounds.Width>300&&w.kCGWindowBounds.Height>200).length"; }
front() { osascript -l JavaScript -e "ObjC.import('AppKit'); \$.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier"; }
is() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got '$2', want '$3'"; FAILED=1; fi; }
shot() { # also into the log, small
  screencapture -x "$SHOTS/$1.png"; sips -Z 900 -s format jpeg -s formatOptions 45 "$SHOTS/$1.png" --out "$SHOTS/$1.jpg" >/dev/null
  echo "SHOT $1 $(base64 < "$SHOTS/$1.jpg" | tr -d '\n')"
}
waitwin() { for _ in $(seq 20); do P=$(pid "$1"); [ -n "$P" ] && [ "$(windows "$P")" -ge 1 ] && break; sleep 1; done; sleep 4; }

open "$APPS/Duet.app"; waitwin Duet; D=$(pid Duet); shot 1-duet
is "Duet opens one window" "$(windows "$D")" 1
open "$APPS/Claude.app"; waitwin Claude; C=$(pid Claude); shot 2-claude
is "Claude opens one window" "$(windows "$C")" 1
is "Claude is in front" "$(front)" "$C"
open "$APPS/Duet.app"; sleep 4
is "Duet comes forward again" "$(front)" "$D"
is "no second copy of Duet" "$(pid Duet)" "$D"
is "no second Duet window" "$(windows "$D")" 1
osascript -e 'tell application "System Events" to keystroke "w" using {command down, shift down}'; sleep 3
is "Duet window closed, still running" "$(windows "$D")/$(pid Duet)" "0/$D"
open "$APPS/Duet.app"; sleep 6
is "Duet gets a window again" "$(windows "$D")/$(pid Duet)" "1/$D"
osascript -e 'tell application "System Events" to keystroke "m" using command down'; sleep 3
is "Duet minimised" "$(windows "$D")" 0
open "$APPS/Duet.app"; sleep 6
is "Duet gets a window when minimised" "$(windows "$D")" 1
osascript -l JavaScript -e "ObjC.import('AppKit'); \$.NSRunningApplication.runningApplicationWithProcessIdentifier($D).hide" >/dev/null; sleep 2
is "Duet hidden" "$(windows "$D")" 0
open "$APPS/Duet.app"; sleep 5
is "Duet comes back from hidden, no extra window" "$(windows "$D")" 1
perl -e 'alarm 15; exec @ARGV' /Applications/Firefox.app/Contents/MacOS/firefox --profile "$HOME/Library/Application Support/Duet Launcher/profile" --new-tab "https://example.com/"
sleep 4; shot 3-second-tab
kill "$C" "$D"
exit $FAILED
