#!/bin/bash
# Makes the repair of a stick whose system part is damaged: ./make-repair.sh <maya-os.img of image 1.0> <folder of update.sh> <new folder>
# Out come maya-repair-N.gz (the whole start-up part, with update N waiting in it) for the branch maya-os-image, and
# repair-maya-stick.sh for the user's Mac. The system part is written from image 1.0's own pieces, with one file more in it,
# /var/lib/maya/ready: without that file the first screen would ask for a new password and make a new, empty locked part.
set -euo pipefail
SRC=$(cd "$(dirname "$0")" && pwd); I=$1; U=$2; O=$3; V=$(cat "$SRC/VERSION"); mkdir "$O"; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
first() { sgdisk -i "$1" "$I" | awk '/First sector/{print $3}'; }
A=$(first 2); B=$(first 3); SIZE=$(($(stat -c %s "$I") / 512))
# the system part: only the bytes that differ travel in the script
dd if="$I" of="$T/head" bs=1M iflag=skip_bytes skip=$((B * 512)) count=8 status=none; N=$(dumpe2fs -h "$T/head" 2>/dev/null | awk '/^Block count/{print $3}' || true)
dd if="$I" of="$T/old" bs=1M iflag=skip_bytes,count_bytes skip=$((B * 512)) count=$((N * 4096)) status=none
cp "$T/old" "$T/new"; debugfs -w -R "write /dev/null /var/lib/maya/ready" "$T/new" 2>/dev/null >&2; e2fsck -fn "$T/new" >/dev/null 2>&1
python3 - "$T" <<'P'
import mmap, sys
T = sys.argv[1]; a, b = open(T + '/old', 'rb'), open(T + '/new', 'rb'); at = 0; out = []
while x := a.read(1 << 20):
    y = b.read(1 << 20)
    if x != y:
        i = 0
        while i < len(x):
            if x[i] != y[i]:
                j = i
                while j < len(x) and x[j:j + 8] != y[j:j + 8]: j += 1
                out.append(f'{at + i}:{y[i:j].hex()}'); i = j
            else: i += 1
    at += len(x)
open(T + '/patch', 'w').write(' '.join(out)); print(len(out), 'places,', sum(len(o) for o in out), 'characters')
P
# the start-up part
dd if="$I" of="$T/p2" bs=512 skip="$A" count=131072 status=none
python3 - "$U" "$SRC" "$V" "$T" <<'P'
import pathlib, stat, sys
u, src, v, t = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), sys.argv[3], pathlib.Path(sys.argv[4]); out, n = bytearray(), 1
def add(name, data=b'', mode=stat.S_IFREG | 0o755):   # as in update.sh
    global n
    b = name.encode() + b'\0'; f = [n, mode, 0, 0, 1, 0, len(data), 0, 0, 0, 0, len(b), 0]; n += 1
    out.extend(b'070701' + b''.join(b'%08X' % x for x in f) + b); out.extend(bytes(-len(out) % 4)); out.extend(data); out.extend(bytes(-len(out) % 4))
add('scripts/init-bottom/ORDER', b'/scripts/init-bottom/maya-update "$@"\n[ -e /conf/param.conf ] && . /conf/param.conf\n/scripts/init-bottom/udev "$@"\n[ -e /conf/param.conf ] && . /conf/param.conf\n')
add('scripts/init-bottom/maya-update', (src / 'stick/maya-update').read_bytes()); add('maya-inside', (src / 'stick/maya-again').read_bytes())
add('maya-update.tar.gz', (u / f'maya-update-{v}.tar.gz').read_bytes()); add('TRAILER!!!', mode=0); out.extend(bytes(-len(out) % 512)); (t / 'update.cpio').write_bytes(out)
P
mmd -i "$T/p2" ::/maya; mcopy -o -i "$T/p2" "$U/BOOTX64.EFI" ::/EFI/BOOT/; mcopy -i "$T/p2" "$U/start.cfg" "$T/update.cpio" ::/maya/; fsck.vfat -n "$T/p2" >/dev/null
gzip -9nc "$T/p2" > "$O/maya-repair-$V.gz"
s() { sha256sum "$1" | cut -c1-64; }
python3 - "$SRC/repair.sh" "$O/repair-maya-stick.sh" "V=$V" "SKIP=$((B * 512))" "BYTES=$(stat -c %s "$T/new")" "SYSTEM=$(s "$T/new")" "START=$(s "$T/p2")" "PATCH=$(cat "$T/patch")" <<'P'
import sys
t = open(sys.argv[1]).read()
for a in sys.argv[3:]: k, v = a.split('=', 1); t = t.replace(f'@{k}@', v)
open(sys.argv[2], 'w').write(t)
P
ls -l "$O"
