#!/bin/bash
# A fresh stick up to the first conversation screen. start.sh <image> <folder>
cd "$(dirname "$0")/.."; q() { python3 test/qmp.py $D "$@"; }; i() { python3 test/inside.py $D "$@"; }
I=$1; D=$2
# her Google is ../mac/Maya/test/google.js on this machine, port 8777
export INSIDE=$D/inside SETUP='{"key":"AIzaTESTKEY0000000000000000000000000000","sync":"","keyboard":"French","zone":"Indian/Antananarivo"}'
mkdir -p $INSIDE/etc/systemd/system/maya-session.service.d
printf '[Service]\nEnvironment=MAYA_API=http://10.0.2.2:8777/ MAYA_MUSIC=http://10.0.2.2:8777/music\nStandardOutput=append:/run/maya.log\nStandardError=append:/run/maya.log\n' > $INSIDE/etc/systemd/system/maya-session.service.d/test.conf
 rm -f $D/stick.img
setsid nohup ./test/vm.sh $I $D > $D/q.log 2>&1 & sleep 50
for n in $(seq 20); do i "pgrep -f gate.py" 5 | grep -q '<0' && break; sleep 5; done; sleep 14
q type "piano trio"; q key tab; q type "piano trio"; q key ret
for n in $(seq 20); do sleep 4; i "test -e /run/maya.log" 6 | grep -q '<0' && break; done
i "journalctl -u maya-gate --no-pager -o cat | tail -4; lsblk | tail -4; dd if=/dev/sda1 bs=64 count=1 2>/dev/null | cat -A; ls -la /home/maya/Maya; free -m | head -2" 15
