#!/bin/bash
# Makes the part of Maya OS that updates replace: ./payload.sh <work folder>. Result: <work folder>/payload
set -euo pipefail
SRC=$(cd "$(dirname "$0")" && pwd); REPO=$(dirname "$SRC"); W=$1; P=$W/payload; T=$P/tree; M=$P/maya
rm -rf "$P"; mkdir -p "$M" "$T"/{etc/{systemd/system,polkit-1/rules.d,firefox/policies,sudoers.d},usr/{bin,lib,share/{hunspell,doc/maya-os}}}
[ -d "$W/node/node_modules/marked" ] || { mkdir -p "$W/node"; (cd "$W/node" && npm i --silent esbuild@0.28.2 marked@18.4.2 jszip@3.10.2); }
python3 "$SRC/shell/patch.py" "$REPO" "$M/web" "$W/node/node_modules/.bin/esbuild"
cp "$SRC"/shell/{maya,gate,disk,keyboards,voice,updates}.py "$SRC"/shell/{new-password,update,web-browser,speak,session,openbox.xml} "$M/"; cp "$SRC/VERSION" "$M/version"
chmod 755 "$M"/{maya,gate}.py "$M"/{new-password,update,web-browser,speak,session}
python3 -c "
from PIL import Image, ImageDraw
i = Image.open('$REPO/mac/Maya/web/face/portrait.jpg').convert('RGB'); s = 640; x, y = int(i.width * .47 - s / 2), 30
i = i.crop((x, y, x + s, y + s)).resize((200, 200), Image.LANCZOS); m = Image.new('L', (800, 800)); ImageDraw.Draw(m).ellipse((4, 4, 796, 796), fill=255)
i.putalpha(m.resize((200, 200), Image.LANCZOS)); i.save('$M/face.png')"
cp "$SRC"/system/maya-*.service "$T/etc/systemd/system/"; cp "$SRC/system/maya.rules" "$T/etc/polkit-1/rules.d/50-maya.rules"; cp "$SRC/system/firefox-policies.json" "$T/etc/firefox/policies/policies.json"
echo 'maya ALL=(root) NOPASSWD: /usr/lib/maya/new-password "", /usr/lib/maya/update ""' > "$T/etc/sudoers.d/maya"
mkdir -p "$T/usr/share/themes/Maya/openbox-3" "$T/etc/gtk-3.0"; cp "$SRC/system/themerc" "$T/usr/share/themes/Maya/openbox-3/"; printf '[Settings]\ngtk-theme-name = Adwaita\ngtk-icon-theme-name = Adwaita\ngtk-application-prefer-dark-theme = 1\n' > "$T/etc/gtk-3.0/settings.ini"
install -m 755 "$SRC/system/maya-guard" "$T/usr/lib/maya-guard"
# spelling, English and French; and Pulse, from its own package
mkdir -p "$W/debs"; ls "$W"/debs/hunspell-* >/dev/null 2>&1 || (cd "$W/debs" && apt-get download -qq hunspell-en-gb hunspell-fr-classical)
ls "$W"/debs/Pulse*.deb >/dev/null || { echo "Put Pulse-Linux.deb in $W/debs (it is in the project's files, pulse-linux/)"; exit 1; }
for d in "$W"/debs/*.deb; do rm -rf "$W/x"; dpkg-deb -x "$d" "$W/x"; n=$(dpkg-deb -f "$d" Package)
  case $n in pulse-monitor) cp -r "$W/x/usr/." "$T/usr/";;
    *) for l in en_GB fr_FR; do [ ! -e "$W/x/usr/share/hunspell/$l.dic" ] || cp -L "$W/x/usr/share/hunspell/$l".{aff,dic} "$T/usr/share/hunspell/"; done; cp "$W/x/usr/share/doc/$n/copyright" "$T/usr/share/doc/maya-os/$n.copyright";; esac; done
cp "$SRC/system/apply.py" "$P/"
