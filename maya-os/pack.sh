#!/bin/bash
# Packs the finished image for handing over:  ./pack.sh <maya-os.img> <new folder>
# maya-os.img.gz goes on the repository's release page, where the script fetches it.
set -eu; I=$1; O=$2; HERE=$(cd "$(dirname "$0")" && pwd); mkdir "$O"
pigz -9 -p "$(nproc)" -c "$I" > "$O/maya-os.img.gz"
S=$(sha256sum "$I" | cut -c1-64)
sed "s/@SUM@/$S/; s/@BYTES@/$(stat -c %s "$I")/" "$HERE/make-stick.sh" > "$O/make-maya-stick.sh"
[ "$(gunzip -c "$O/maya-os.img.gz" | sha256sum | cut -c1-64)" = "$S" ] && ls -l "$O"
