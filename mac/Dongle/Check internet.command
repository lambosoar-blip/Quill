#!/bin/bash
# Tests each step between this Mac and the internet, says which one fails, and saves
# "Internet check.txt" on the Desktop. Changes nothing. Needs no password.

loss() { # loss <ping output>: percentage lost, 100 if ping could not run
  local l; l=$(printf '%s\n' "$1" | sed -nE 's/.* ([0-9]+)(\.[0-9]+)?% packet loss.*/\1/p'); echo "${l:-100}"
}

# verdict: one plain sentence from the results below
verdict() {
  if [ -z "$DEV" ]; then echo "The Mac has no network entry for the dongle. Plug it in. If it is in: System Preferences, Network, + and add 802.11n NIC."
  elif [ -z "$IP" ]; then echo "The dongle has no address. Join your Wi-Fi from the dongle's own sign first."
  elif [ "${IP#169.254.}" != "$IP" ]; then echo "The router gave the Mac no address. It needs one typed in by hand."
  elif [ "$HTTPS" = 200 ]; then echo "The internet works through the dongle. Speed now: about $SPEED kilobits per second."
  elif [ "$PROXY" = yes ]; then echo "The Mac is set to go through a proxy, which probably no longer answers. System Preferences, Network, Advanced, Proxies: untick everything."
  elif [ "$VIA" != "$DEV" ]; then echo "The Mac sends its traffic to '${VIA:-nowhere}' instead of the dongle."
  elif [ "$NET" -lt 60 ] && [ "$DNS" = no ]; then echo "The internet is reached, but names are not found. System Preferences, Network, Advanced, DNS: add 1.1.1.1"
  elif [ "$HTTP" = 200 ]; then echo "Plain pages work, secure pages don't."
  elif [ "$NET" -lt 60 ] && [ "$BIG" -ge 80 ]; then echo "Small messages get through, large ones get lost. That is for Claude to repair."
  elif [ "$ROUTER_LOSS" -ge 50 ] && [ "$NET" -ge 60 ]; then echo "Most messages are lost between the Mac and the router. Try again right beside the router."
  elif [ "$NET" -ge 60 ]; then echo "The router is reached, but nothing beyond it."
  else echo "Not clear. The details in the file will tell Claude more."
  fi
}
[ "$1" = --functions-only ] && return 0 2>/dev/null

R="$HOME/Desktop/Internet check.txt"
echo "Testing. This takes about a minute..."
DEV=$(networksetup -listallhardwareports | awk '/^Hardware Port: 802.11n/{f=1;next} f&&/^Device:/{print $2;exit}')
[ -n "$1" ] && DEV=$1
[ -n "$DEV" ] && IP=$(ipconfig getifaddr "$DEV")
[ -n "$DEV" ] && ROUTER=$(ipconfig getoption "$DEV" router)
VIA=$(route -n get default 2>/dev/null | awk '/interface:/{print $2}')
[ -z "$ROUTER" ] && ROUTER=$(route -n get default 2>/dev/null | awk '/gateway:/{print $2}')
PROXY=no; scutil --proxy | grep -qE '(HTTP|HTTPS|SOCKS|ProxyAutoConfig)Enable : 1' && PROXY=yes
T=$(mktemp -d)
ping -n -c 15 -i 0.5 "${ROUTER:-0.0.0.0}" > "$T/router" 2>&1 &
ping -n -c 15 -i 0.5 1.1.1.1 > "$T/net" 2>&1 &
ping -n -c 15 -i 0.5 -s 1400 1.1.1.1 > "$T/big" 2>&1 &
wait
ROUTER_LOSS=$(loss "$(cat "$T/router")"); NET=$(loss "$(cat "$T/net")"); BIG=$(loss "$(cat "$T/big")")
DNS=no; dscacheutil -q host -a name captive.apple.com | grep -q ip_address && DNS=yes
HTTP=$(curl -s -o /dev/null -m 15 -w '%{http_code}' http://captive.apple.com/hotspot-detect.html)
HTTPS=$(curl -s -o /dev/null -m 20 -w '%{http_code}' https://www.apple.com/ 2>/dev/null)
S=$(curl -s -o /dev/null -m 20 -w '%{speed_download}' 'https://speed.cloudflare.com/__down?bytes=1000000')
SPEED=$(awk -v s="${S:-0}" 'BEGIN{printf "%d", s*8/1000}')
V=$(verdict)
{
  echo "$V"; echo; date; sw_vers -productVersion
  echo "device=$DEV ip=$IP router=$ROUTER default-via=$VIA proxy=$PROXY"
  echo "loss: router=$ROUTER_LOSS% internet=$NET% large=$BIG%   names=$DNS http=$HTTP https=$HTTPS speed=$SPEED"
  echo "== ping"; tail -n 3 "$T/router" "$T/net" "$T/big"
  echo "== secure page"; curl -sv -o /dev/null -m 15 https://www.apple.com/ 2>&1 | grep -E '^\*' | head -30
  echo "== services"; networksetup -listnetworkserviceorder
  echo "== names and proxy"; scutil --dns | head -20; scutil --proxy
  echo "== routes"; netstat -rn -f inet | head -20
  echo "== traffic"; netstat -i -n | head -20
  echo "== filters"; systemextensionsctl list 2>&1 | head; scutil --nc list
  if [ -n "$DEV" ]; then echo "== settings"; ifconfig "$DEV" | grep -v ether; ipconfig getpacket "$DEV" | grep -vi chaddr; fi
} > "$R" 2>&1
rm -rf "$T"
echo; echo "--------------------------------------------------"; echo "$V"; echo "--------------------------------------------------"
echo "Details: \"Internet check.txt\" on your Desktop."
