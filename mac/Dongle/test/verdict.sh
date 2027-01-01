#!/bin/bash
# Each result should lead to the sentence that fits it.
. "$(dirname "$0")/../Check internet.command" --functions-only
t() { local want=$1; shift; DEV=en9 IP=192.168.1.5 VIA=en9 PROXY=no ROUTER_LOSS=0 NET=0 BIG=0 DNS=yes HTTP=000 HTTPS=000 SPEED=900; local "$@"; case "$(verdict)" in *"$want"*) ;; *) echo "FAIL $* -> $(verdict)"; exit 1;; esac; }
t "no network entry" DEV=
t "no address. Join" IP=
t "gave the Mac no address" IP=169.254.3.4
t "internet works" HTTPS=200
t "proxy" PROXY=yes
t "instead of the dongle" VIA=en0
t "nowhere" VIA=
t "names are not found" DNS=no
t "secure pages don't" HTTP=200
t "large ones get lost" BIG=100
t "beside the router" ROUTER_LOSS=80 NET=90
t "nothing beyond it" NET=100
t "Not clear"
[ "$(loss '15 packets transmitted, 12 packets received, 20.0% packet loss')" = 20 ] || exit 1
[ "$(loss 'nothing')" = 100 ] || exit 1
echo VERDICTS GOOD
