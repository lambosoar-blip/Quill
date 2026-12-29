#!/bin/bash
# Packs the finished image for handing over:  ./pack.sh <maya-os.img> <new folder>
# The pieces go on the branch maya-os-image, where the script fetches them; GitHub takes at most 100 MB a file.
set -eu; I=$1; O=$2; HERE=$(cd "$(dirname "$0")" && pwd); mkdir "$O"
pigz -9 -p "$(nproc)" -c "$I" | split -b 95000000 -d -a 2 - "$O/x"
n=0; for f in "$O"/x*; do n=$((n + 1)); mv "$f" "$O/maya-os-$n"; done
S=$(sha256sum "$I" | cut -c1-64)
sed "s/@SUM@/$S/; s/@BYTES@/$(stat -c %s "$I")/; s/@PIECES@/$n/" "$HERE/make-stick.sh" > "$O/make-maya-stick.sh"
[ "$(for p in $(seq 1 $n); do cat "$O/maya-os-$p"; done | gunzip -c | sha256sum | cut -c1-64)" = "$S" ] && ls -l "$O"
