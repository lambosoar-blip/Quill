#!/bin/bash
# Writes "Dongle report.txt" on the Desktop. Changes nothing, sends nothing.
cd "$(dirname "$0")" || exit 1
. "$(pwd)/parts/common.sh"
R="$HOME/Desktop/Dongle report.txt"
{
  date; sw_vers; sysctl -n hw.model; csrutil status
  echo "== dongle on USB"
  ioreg -p IOUSB -l -w0 | grep -E '\+-o|"idVendor"|"idProduct"' | grep -v Root
  echo "== driver files"; ls -ld "$KEXT" "$APP" "$AGENT" "$LE"/Rt* 2>&1
  echo "== driver loaded"; kmutil showloaded --list-only 2>&1 | grep -iE 'rtlwifi|realtek|RtWlan' || echo "no"
  echo "== installer said"; cat "$STORE/install.txt" 2>&1
  echo "== reception"; ioreg -r -c RtWlanU -w0 2>&1 | grep -E 'RTWDiag(Gain|Signal|Rate|Silence|CalibThermal|CurrentChannel|RXAggregateErrors)|RtWlanDriverVersion'
  echo "== driver state"; ioreg -r -c RtWlanU -w0 2>&1 | grep -vi -E 'mac|address|pass' | head -150
  echo "== network"; networksetup -listallhardwareports | grep -v Address; ifconfig | grep -E '^en|inet |status'
  echo "== menu log"; tail -200 "$HOME/Library/Logs/RTLWiFiBar.log" 2>&1
  echo "== system log"; log show --last 15m --style compact --predicate 'eventMessage CONTAINS[c] "RtWlan" OR eventMessage CONTAINS[c] "com.rtlwifi"' 2>&1 | tail -150
} > "$R" 2>&1
echo "Done: \"Dongle report.txt\" is on your Desktop. It holds your network's name, but no password."
