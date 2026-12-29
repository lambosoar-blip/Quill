#!/bin/bash
# Packs the finished image for handing over:  ./pack.sh <maya-os.img> <new folder>
# Three pieces, because the project's file shelf takes at most 500 MB a file; the script joins them.
set -eu; I=$1; O=$2; HERE=$(cd "$(dirname "$0")" && pwd); mkdir "$O"
pigz -9 -p "$(nproc)" -c "$I" | split -b 400000000 -a 1 --numeric-suffixes=1 --additional-suffix=.bin - "$O/maya-os-"
[ "$(ls "$O" | wc -l)" = 3 ] || { echo "not three pieces; change the size here or the number in make-stick.sh"; exit 1; }
S=$(sha256sum "$I" | cut -c1-64)
sed "s/@SUM@/$S/; s/@BYTES@/$(stat -c %s "$I")/" "$HERE/make-stick.sh" > "$O/make-maya-stick.sh"
[ "$(cat "$O"/maya-os-[123].bin | gunzip -c | sha256sum | cut -c1-64)" = "$S" ] && ls -l "$O"
