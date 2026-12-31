#!/bin/bash
# Makes an update: ./update.sh <work folder> <new folder>. The words for the button are in WORDS, a line each; the number is in VERSION.
# Out come update.json and maya-update-N.tar.gz for the button in Maya OS, and for sticks that don't have the button yet
# maya-update-N.cpio, start.cfg, BOOTX64.EFI and maya-update.sh, which a Mac uses. All but the last go on the branch maya-os-image.
set -euo pipefail
SRC=$(cd "$(dirname "$0")" && pwd); W=$1; O=$2; V=$(cat "$SRC/VERSION"); : "${MAYA_KEY:?the private key for the seal, see README}"; mkdir "$O"
"$SRC/payload.sh" "$W"
tar -C "$W" --sort=name --owner=0 --group=0 --mtime='2026-01-01' -c payload | gzip -9n > "$O/maya-update-$V.tar.gz"
python3 - "$O" "$V" "$SRC" <<'P'
import base64, hashlib, json, os, pathlib, sys
o, v, src = pathlib.Path(sys.argv[1]), sys.argv[2], pathlib.Path(sys.argv[3]); t = o / f'maya-update-{v}.tar.gz'; d = t.read_bytes()
sys.dont_write_bytecode = True; sys.path.insert(0, str(src / 'shell')); import updates
from cryptography.hazmat.primitives.serialization import load_pem_private_key
u = {'version': v, 'words': (src / 'WORDS').read_text().strip().split('\n'), 'file': t.name, 'size': len(d), 'sha256': hashlib.sha256(d).hexdigest()}
u['seal'] = base64.b64encode(load_pem_private_key(pathlib.Path(os.environ['MAYA_KEY']).read_bytes(), None).sign(updates.sealed(u))).decode()
assert updates.genuine(u), 'the key does not fit shell/update.pub'
(o / 'update.json').write_text(json.dumps(u, indent=1) + '\n')
sys.path.insert(0, str(src / 'system/repair')); from pack import pack
order = b'/scripts/init-bottom/maya-update "$@"\n[ -e /conf/param.conf ] && . /conf/param.conf\n/scripts/init-bottom/udev "$@"\n[ -e /conf/param.conf ] && . /conf/param.conf\n'
(o / f'maya-update-{v}.cpio').write_bytes(pack([('scripts/init-bottom/ORDER', order), ('scripts/init-bottom/maya-update', (src / 'stick/maya-update').read_bytes()), ('maya-inside', (src / 'stick/maya-inside').read_bytes()), ('maya-update.tar.gz', d)]))
P
# The first program: as on every stick from image 1, except that it reads /maya/start.cfg beside it first. It knows
# only single commands (no "if"); start.cfg is read by the full one, and says what to do while there is an update.
ROOT=df64f673-312a-4730-8098-b3fb016e0c97 K=$(ls "$W/root/lib/modules" | tail -1)
cat > "$W/early2.cfg" <<G
search --no-floppy --fs-uuid --set=root $ROOT
search --no-floppy --file --set=start /maya/start.cfg
set prefix=(\$root)/boot/grub
export start
configfile (\$start)/maya/start.cfg
configfile \$prefix/grub.cfg
G
cat > "$O/start.cfg" <<G
if [ -f (\$start)/maya/update.cpio ]; then
  terminal_output console
  echo 'Maya OS: an update'
  linux /boot/vmlinuz-$K root=UUID=$ROOT ro rootwait quiet loglevel=3 systemd.show_status=false vt.global_cursor_default=0
  initrd /boot/initrd.img-$K (\$start)/maya/update.cpio
  boot
fi
configfile \$prefix/grub.cfg
G
grub-mkimage -O x86_64-efi -c "$W/early2.cfg" -p /boot/grub -o "$O/BOOTX64.EFI" part_gpt ext2 fat normal linux search search_fs_file search_fs_uuid configfile echo test sleep all_video efi_gop efi_uga video gfxterm gzio
s() { sha256sum "$1" | cut -c1-64; }
sed "s/@V@/$V/; s/@ROOT@/$ROOT/; s/@SUM@/$(s "$O/maya-update-$V.cpio")/; s/@BOOT@/$(s "$O/BOOTX64.EFI")/; s/@START@/$(s "$O/start.cfg")/" "$SRC/update-stick.sh" > "$O/maya-update.sh"
ls -l "$O"
