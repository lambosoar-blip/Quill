#!/bin/bash
# @NAME@: opens @URL@ in a Firefox window of its own, without tabs or address
# bar. It has its own profile, so it stays apart from normal browsing.
# On El Capitan and other old systems it uses Momiji, a Firefox build for them.

NAME="@NAME@"
URL="@URL@"
PROFILE="$HOME/Library/Application Support/$NAME Launcher/profile"

major=$(sw_vers -productVersion | cut -d. -f1)
minor=$(sw_vers -productVersion | cut -d. -f2)
old=0
[ "$major" -eq 10 ] && [ "$minor" -lt 15 ] && old=1

find_app() { # $1: start of the app's name
  local app
  for app in "/Applications/$1".app "$HOME/Applications/$1".app "/Applications/$1"*.app "$HOME/Applications/$1"*.app; do
    [ -d "$app" ] && { printf '%s' "$app"; return; }
  done
}

if [ "$old" -eq 1 ]; then
  BROWSER=$(find_app Momiji)
  NEEDS="Momiji, a Firefox build that runs on this Mac"
  DOWNLOAD="https://lowendmac.com/2026/momiji-v156-a-cutting-edge-firefox-for-10-7-10-14/"
else
  BROWSER=$(find_app Firefox)
  [ -z "$BROWSER" ] && BROWSER=$(find_app Momiji)
  NEEDS="Firefox"
  DOWNLOAD="https://www.mozilla.org/firefox/new/"
fi

if [ -z "$BROWSER" ]; then
  BTN=$(osascript -e "button returned of (display dialog \"$NAME needs $NEEDS. Put it in Applications, then open $NAME again.\" buttons {\"Cancel\", \"Open download page\"} default button 2 with title \"$NAME\" with icon caution)" 2>/dev/null)
  [ "$BTN" = "Open download page" ] && open "$DOWNLOAD"
  exit 0
fi

# Written on every start, so that a newer version of this app takes effect.
mkdir -p "$PROFILE/chrome"
cat > "$PROFILE/user.js" <<PREFS
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);
user_pref("browser.tabs.inTitlebar", 0);
user_pref("browser.startup.homepage", "$URL");
user_pref("browser.startup.page", 1);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.aboutwelcome.enabled", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("trailhead.firstrun.didSeeAboutWelcome", true);
user_pref("datareporting.policy.dataSubmissionPolicyBypassNotification", true);
user_pref("browser.tabs.warnOnClose", false);
user_pref("browser.sessionstore.resume_from_crash", false);
user_pref("browser.download.autohideButton", true);
user_pref("sidebar.revamp", false);
user_pref("sidebar.verticalTabs", false);
PREFS
cat > "$PROFILE/chrome/userChrome.css" <<'CSS'
@CSS@
CSS

# This app's own copy of the browser, if it is running.
PID=$(ps -axo pid=,command= | grep -F "$BROWSER/Contents/MacOS/" | grep -F -- "$PROFILE" \
  | grep -v -e plugin-container -e crashhelper -e crashreporter -e pingsender -e grep | awk '{print $1}' | head -n 1)

if [ -n "$PID" ]; then
  # On a Mac the browser keeps running after its window is closed, so look
  # whether there is still a window to bring forward.
  WINDOWS=$(osascript -l JavaScript - "$PID" 2>/dev/null <<'JXA'
ObjC.import('AppKit');
ObjC.import('CoreGraphics');
function run(argv) {
  var pid = Number(argv[0]);
  function count(option) {
    return ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(option, 0))).filter(function (w) {
      return w.kCGWindowOwnerPID === pid && w.kCGWindowLayer === 0 &&
        w.kCGWindowBounds.Width > 300 && w.kCGWindowBounds.Height > 200;
    }).length;
  }
  // The browser always keeps one invisible window, so a minimised or hidden
  // one shows as a second in the full list (0); list 1 is what is on screen.
  var any = count(1) > 0 || count(0) > 1;
  $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid).activateWithOptions(3);
  return any ? "yes" : "no";
}
JXA
)
  if [ "$WINDOWS" = "no" ]; then
    EXE="$BROWSER/Contents/MacOS/$(defaults read "$BROWSER/Contents/Info" CFBundleExecutable)"
    exec "$EXE" --profile "$PROFILE" --new-window "$URL"
  fi
  exit 0
fi

exec open -n -a "$BROWSER" --args --new-instance --profile "$PROFILE" "$URL"
