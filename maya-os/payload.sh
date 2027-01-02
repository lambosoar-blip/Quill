#!/bin/bash
# Makes the part of Maya OS that updates replace: ./payload.sh <work folder>. Result: <work folder>/payload
# LAST=<unpacked payload of the last update>: when nothing but shell/, apps/, mac/Maya, apply.py and the services changed since then, everything else is taken
# from there as it is, Quill's program included. That needs no image, no packages and no internet, and gives the same file everywhere.
set -euo pipefail; umask 022
SRC=$(cd "$(dirname "$0")" && pwd); REPO=$(dirname "$SRC"); W=$1; P=$W/payload; T=$P/tree; M=$P/maya
LAST=${LAST:+$(cd "$LAST" && pwd)}; if [ -n "$LAST" ]; then
  rm -rf "$P"; mkdir -p "$W/node/node_modules/marked" "$W/node/node_modules/.bin"; cp -a "$LAST" "$P"; rm -rf "$M"; mkdir -p "$M"
  printf '#!/bin/bash\n# Quill as it was in the last update\nfor a; do case $a in --outfile=*) cp "%s" "${a#*=}";; esac; done\n' "$LAST/maya/web/quill/renderer.js" > "$W/node/node_modules/.bin/esbuild"; chmod 755 "$W/node/node_modules/.bin/esbuild"
else
rm -rf "$P"; mkdir -p "$M" "$T"/{etc/{systemd/system,polkit-1/rules.d,firefox/policies,sudoers.d},usr/{bin,lib,share/{hunspell,doc/maya-os}}}
fi
[ -d "$W/node/node_modules/marked" ] || { mkdir -p "$W/node"; (cd "$W/node" && npm i --silent esbuild@0.28.2 marked@18.4.2 jszip@3.10.2); }
python3 "$SRC/shell/patch.py" "$REPO" "$M/web" "$W/node/node_modules/.bin/esbuild"
cp "$SRC"/shell/{maya,gate,disk,keyboards,voice,updates,hands,media,edge,drive,github,mail,studio,screen,size,bluetooth,ear,pictures,power,power-key,terminal,drawing,papers,sheet,step,box,desk,mend,keeper,rescue,arrivals,backup,move,pointer}.py "$SRC"/shell/{new-password,update,web-browser,spotify,bluetooth-switch,speak,session,admin,show,terminal.bashrc,openbox.xml,update.pub} "$M/"; cp -r "$SRC/shell/terminal-bin" "$M/"; cp "$SRC/VERSION" "$M/version"; cp "$SRC/logo/signature.png" "$M/logo.png"
chmod 755 "$M"/{maya,gate,screen,terminal,drawing,sheet,box,power-key,keeper,rescue,arrivals,move}.py "$M"/{new-password,update,web-browser,spotify,bluetooth-switch,speak,session,admin,show,terminal-bin/sudo}
# 1.7.6: when the computer is switched off, nothing that hangs holds it up for long
mkdir -p "$T"/etc/systemd/system/user@.service.d "$T"/etc/systemd/{system,user}.conf.d
printf '[Service]\nTimeoutStopSec=12\n' > "$T/etc/systemd/system/user@.service.d/maya.conf"
for s in system user; do printf '[Manager]\nDefaultTimeoutStopSec=15s\n' > "$T/etc/systemd/$s.conf.d/maya.conf"; done
# end 1.7.6
# 1.8: moving to another stick is one thing more that may run with full rights; it asks for the start-up password itself
mkdir -p "$T/etc/sudoers.d"; echo 'maya ALL=(root) NOPASSWD: /usr/lib/maya/new-password "", /usr/lib/maya/update "", /usr/lib/maya/bluetooth-switch, /usr/lib/maya/admin, /usr/lib/maya/move.py ""' > "$T/etc/sudoers.d/maya"
mkdir -p "$T/etc/firefox/policies"; cp "$SRC/system/firefox-policies.json" "$T/etc/firefox/policies/policies.json"
if [ -n "$LAST" ]; then   # the system's own small files of this folder may have changed; from here on: what didn't
  cp "$LAST/maya/face.png" "$M/"; cp "$SRC/system/apply.py" "$P/"; cp "$SRC"/system/maya-*.service "$T/etc/systemd/system/"; install -m 755 "$SRC/system/maya-guard" "$T/usr/lib/maya-guard"; exit; fi
python3 -c "
from PIL import Image, ImageDraw
i = Image.open('$REPO/mac/Maya/web/face/portrait.jpg').convert('RGB'); s = 640; x, y = int(i.width * .47 - s / 2), 30
i = i.crop((x, y, x + s, y + s)).resize((200, 200), Image.LANCZOS); m = Image.new('L', (800, 800)); ImageDraw.Draw(m).ellipse((4, 4, 796, 796), fill=255)
i.putalpha(m.resize((200, 200), Image.LANCZOS)); i.save('$M/face.png')"
cp "$SRC"/system/maya-*.service "$T/etc/systemd/system/"; cp "$SRC/system/maya.rules" "$T/etc/polkit-1/rules.d/50-maya.rules"; cp "$SRC/system/firefox-policies.json" "$T/etc/firefox/policies/policies.json"
mkdir -p "$T/usr/share/themes/Maya/openbox-3" "$T/etc/gtk-3.0"; cp "$SRC/system/themerc" "$T/usr/share/themes/Maya/openbox-3/"; printf '[Settings]\ngtk-theme-name = Adwaita\ngtk-icon-theme-name = Adwaita\ngtk-application-prefer-dark-theme = 1\n' > "$T/etc/gtk-3.0/settings.ini"
# 1.7.3: other programs show and open files in Maya's own files; a click on a message does what it says
mkdir -p "$T"/etc/xdg/dunst "$T/usr/share/applications"; cp "$SRC/system/mimeapps.list" "$T/etc/xdg/"; cp "$SRC/system/maya-files.desktop" "$T/usr/share/applications/"; cp "$SRC/system/dunstrc" "$T/etc/xdg/dunst/"
# end 1.7.3
install -m 755 "$SRC/system/maya-guard" "$T/usr/lib/maya-guard"
# spelling, English and French; and Pulse, from its own package
mkdir -p "$W/debs"; ls "$W"/debs/hunspell-* >/dev/null 2>&1 || (cd "$W/debs" && apt-get download -qq hunspell-en-gb hunspell-fr-classical)
ls "$W"/debs/Pulse*.deb >/dev/null || { echo "Put Pulse-Linux.deb in $W/debs (it is in the project's files, pulse-linux/)"; exit 1; }
for d in "$W"/debs/*.deb; do rm -rf "$W/x"; dpkg-deb -x "$d" "$W/x"; n=$(dpkg-deb -f "$d" Package)
  case $n in pulse-monitor) cp -r "$W/x/usr/." "$T/usr/";;
    *) for l in en_GB fr_FR; do [ ! -e "$W/x/usr/share/hunspell/$l.dic" ] || cp -L "$W/x/usr/share/hunspell/$l".{aff,dic} "$T/usr/share/hunspell/"; done; cp "$W/x/usr/share/doc/$n/copyright" "$T/usr/share/doc/maya-os/$n.copyright";; esac; done
# Bluetooth, off at every start (shell/bluetooth-switch says why), the lamp of the screen, and parts of Ubuntu that image 1 lacks
mkdir -p "$T"/etc/{systemd/system/bluetooth.service.d,udev/rules.d,wireplumber/bluetooth.lua.d}
printf '[Unit]\nConditionPathExists=/run/maya/bluetooth-on\n' > "$T/etc/systemd/system/bluetooth.service.d/maya.conf"
echo '# Maya OS: nothing switches the Bluetooth chip by itself, see /usr/lib/maya/bluetooth-switch' > "$T/etc/udev/rules.d/97-hid2hci.rules"
echo 'SUBSYSTEM=="backlight", ACTION=="add", RUN+="/bin/chgrp video /sys/class/backlight/%k/brightness", RUN+="/bin/chmod g+w /sys/class/backlight/%k/brightness"' > "$T/etc/udev/rules.d/90-maya-screen.rules"
echo 'bluez_monitor.properties["with-logind"] = false' > "$T/etc/wireplumber/bluetooth.lua.d/51-maya.lua"
# What Bluetooth chips by Qualcomm and MediaTek, common in laptops, need before they find anything; image 1 left it out
FW=20261224; F=$W/firmware-$FW; if [ ! -d "$F" ]; then rm -rf "$F.part"
  for f in $(cat "$SRC/system/firmware"); do curl -sSf --retry 3 --create-dirs -o "$F.part/$f" "https://gitlab.com/kernel-firmware/linux-firmware/-/raw/$FW/$f"; done; mv "$F.part" "$F"; fi
for d in qca mediatek; do mkdir -p "$T/usr/lib/firmware/$d"; for f in "$F/$d"/*; do zstd -q -19 -f "$f" -o "$T/usr/lib/firmware/$d/$(basename "$f").zst"; done; done; cp "$F"/LICENSES/* "$T/usr/share/doc/maya-os/"
# Closed to other computers; a tap on a touchpad; the password before sleep; Ubuntu's fixes soon after the start, because
# a stick is rarely on for the twelve hours in which Ubuntu picks a moment
cp "$SRC/system/firewall.nft" "$T/etc/maya-firewall.nft"
d() { mkdir -p "$T/etc/systemd/system/$1.d"; printf "$2" > "$T/etc/systemd/system/$1.d/maya.conf"; }
mkdir -p "$T/etc/X11/xorg.conf.d"; cp "$SRC/system/touchpad.conf" "$T/etc/X11/xorg.conf.d/50-maya-touchpad.conf"
d NetworkManager.service '[Unit]\nWants=maya-firewall.service\nAfter=maya-firewall.service\n'
for s in systemd-suspend systemd-suspend-then-hibernate; do d $s.service '[Unit]\nRequires=maya-lock.service\nAfter=maya-lock.service\n'; done
d apt-daily.timer '[Timer]\nOnCalendar=\nPersistent=false\nRandomizedDelaySec=2min\nOnBootSec=8min\nOnUnitActiveSec=12h\n'
d apt-daily-upgrade.timer '[Timer]\nOnCalendar=\nPersistent=false\nRandomizedDelaySec=2min\nOnBootSec=15min\nOnUnitActiveSec=12h\n'
for s in apt-daily apt-daily-upgrade; do d $s.service '[Service]\nNice=15\nIOSchedulingClass=idle\n'; done
mkdir -p "$W/parts"; ls "$W"/parts/bluez_* "$W"/parts/nftables_* "$W"/parts/gir1.2-vte* "$W"/parts/heif* "$W"/parts/python3-xlrd* >/dev/null 2>&1 || (cd "$W/parts" && apt-get download -qq $(cat "$SRC/system/parts"))
cp -r "$W/parts" "$P/parts"; cp "$SRC/system/apply.py" "$P/"
# checks the stick's own part at each start; from the unpacked system of the image, so that it fits every stick
mkdir -p "$P/boot"; python3 "$SRC/system/repair/pack.py" "$W/root" "$P/boot/maya-repair.cpio"
