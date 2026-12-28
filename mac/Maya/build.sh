#!/bin/sh
# Builds Maya.app on a Mac with Xcode's command line tools: ./build.sh <folder> [-DMAYA_TEST]
# One app for OS X 10.11 and later, Intel and Apple silicon.
set -e
cd "$(dirname "$0")"
OUT="$1"; shift
APP="$OUT/Maya.app"
rm -rf "$APP"; mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
build() { # $1 processor, $2 oldest system; using anything newer without a check is an error
  clang -arch "$1" -mmacosx-version-min="$2" -fobjc-arc -Os -Wall -Werror=unguarded-availability -Werror=unguarded-availability-new "$3" app/main.m -o "$OUT/$1" \
    -framework Cocoa -framework WebKit -framework JavaScriptCore -framework Security -weak_framework UserNotifications
}
build x86_64 10.11 "${1:--DMAYA}"
build arm64 11.0 "${1:--DMAYA}"
lipo -create "$OUT/x86_64" "$OUT/arm64" -output "$APP/Contents/MacOS/Maya"; rm "$OUT/x86_64" "$OUT/arm64"
cp app/Info.plist "$APP/Contents/"
cp ../../maya/src/sync.js app/brain.js app/roots.pem app/Maya.icns "$APP/Contents/Resources/"
cp -R web "$APP/Contents/Resources/web"
# 10.11 wants the older kind of checksum too
codesign --force --sign - --digest-algorithm=sha1,sha256 "$APP"
