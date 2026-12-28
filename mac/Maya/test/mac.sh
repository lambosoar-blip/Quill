#!/bin/bash
# Runs the real app on a Mac against the pretend Google, and takes pictures. ./test/mac.sh <Maya.app built with -DMAYA_TEST> <folder for pictures>
set -u
APP="$1"; OUT="$2"; HERE="$(cd "$(dirname "$0")" && pwd)"; mkdir -p "$OUT"
FAILED=0
export MAYA_HOME="$(mktemp -d)"
ask() { # runs JavaScript in the window and prints the answer
  rm -f "$MAYA_HOME/did.txt"; printf '%s' "$1" > "$MAYA_HOME/do.tmp"; mv "$MAYA_HOME/do.tmp" "$MAYA_HOME/do.js"
  for i in $(seq 60); do [ -f "$MAYA_HOME/did.txt" ] && { cat "$MAYA_HOME/did.txt"; return; }; sleep 0.25; done; echo "(no answer)"
}
expect() { # name, JavaScript, text that must appear within 30 seconds
  for i in $(seq 30); do GOT="$(ask "$2")"; case "$GOT" in *"$3"*) echo "ok   $1"; return;; esac; sleep 1; done
  echo "FAIL $1: $GOT"; FAILED=1
}
picture() { sleep 1; screencapture -x "$OUT/$1.png" || echo "no picture of $1"; }
type_in() { ask "var b=document.getElementById('$1');b.value='$2';b.oninput&&b.oninput();0" >/dev/null; }
click() { ask "document.querySelector('$1').click();0" >/dev/null; }
quit() { kill "$PID" 2>/dev/null; wait "$PID" 2>/dev/null; }
text() { echo "document.getElementById('$1').innerText"; }

echo "== The real Google, with a false key"
export MAYA_OWN_ROOTS=1  # only the list that comes with the app
"$APP/Contents/MacOS/Maya" & PID=$!
expect "the window opens" "$(text setup)" "Hello"
type_in key "not-a-real-key"; click '#key-go'
expect "Google is reached and refuses the key" "$(text key-problem)" "did not accept"
picture 1-setup; quit

unset MAYA_OWN_ROOTS
echo "== The pretend Google"
node "$HERE/google.js" 8777 & SERVER=$!
node "$HERE/iphone.js" serve 8778 & SERVICE=$!
export MAYA_SYNC=http://127.0.0.1:8778
export MAYA_API=http://127.0.0.1:8777/ MAYA_MUSIC=http://127.0.0.1:8777/music
"$APP/Contents/MacOS/Maya" & PID=$!
expect "the window opens again" "$(text setup)" "Hello"
type_in key "test"; click '#key-go'; expect "the key is accepted" "$(text setup-who)" "Who shall I be"
click '#who-go'
expect "her first jazz search" "$(text talk)" "First Light"
type_in say "Good morning"; click '#send'; expect "she answers" "$(text talk)" "burnt the rice"
type_in say "Every morning at eight, the weather"; click '#send'; expect "a task from conversation" "$(text talk)" "Every morning at eight, starting"
ask "Maya.films(true);0" >/dev/null  # the test Macs have Reduce Motion on
expect "her films play" "[].map.call(document.querySelectorAll('video'),function(v){return v.readyState+' '+v.error+(v.currentTime>0)}).join()" "4 nulltrue,4 null"
picture 2-talk
click '#nav [data-view=settings]'
expect "voices are listed" "'n'+(document.getElementById('s-voice').options.length>3)" "ntrue"
click '#s-try'; expect "she speaks" "$(text status)" "Speaking"
for i in $(seq 20); do [ "$(ask "$(text status)")" != "Speaking" ] && break; sleep 1; done
[ "$(ask "$(text status)")" != "Speaking" ] && echo "ok   and stops" || { echo "FAIL she never stops speaking"; FAILED=1; }
picture 3-settings
click '#nav [data-view=days]'; expect "her diary" "$(text diary)" "line of dialogue"; picture 4-days
click '#nav [data-view=tasks]'; expect "tasks" "$(text tasks)" "Morning weather"; picture 5-tasks
click '#nav [data-view=usage]'; expect "the meter" "$(text u-numbers)" "tokens"; picture 6-usage
click '#nav [data-view=settings]'; click '#y-start'; expect "a sync code" "$(text y-last)" "In step"
SEEN="$(node "$HERE/iphone.js" join $MAYA_SYNC "$(ask "$(text y-show)")")"
case "$SEEN" in *"burnt the rice"*) echo "ok   the iPhone can read the Mac's talk";; *) echo "FAIL the iPhone reads: $SEEN"; FAILED=1;; esac
ask "document.getElementById('s-sync').scrollIntoView();0" >/dev/null; picture 6-sync
click '#y-now'; click '#nav [data-view=talk]'; expect "the Mac can read the iPhone's" "$(text talk)" "with é and 🎷"
ps -o rss=,pcpu= -p "$PID" | sed 's/^/memory in KB, processor %: /'
quit; kill $SERVER $SERVICE

echo "== After opening it again"
"$APP/Contents/MacOS/Maya" & PID=$!
expect "she remembers" "$(text talk)" "burnt the rice"
expect "the diary is a readable file" "'x'" "x"; head -3 "$MAYA_HOME/diary.md"
quit
echo "== When the page does not open as a file"
export MAYA_FALLBACK=1
"$APP/Contents/MacOS/Maya" & PID=$!
expect "the second way works" "$(text talk)" "burnt the rice"
picture 7-second-way
quit
[ -f "$MAYA_HOME/problems.txt" ] && { echo "== problems.txt"; cat "$MAYA_HOME/problems.txt"; grep -q "brain.js\|window:" "$MAYA_HOME/problems.txt" && FAILED=1; }
echo "== Pictures"  # small copies in the log, for a reader who cannot download the files
for f in "$OUT"/*.png; do sips -s format jpeg -s formatOptions 45 -Z 1100 "$f" --out /tmp/small.jpg >/dev/null 2>&1 && echo "PICTURE $(basename "$f" .png) $(base64 < /tmp/small.jpg | tr -d '\n')"; done
exit $FAILED
