#!/bin/bash
# P2: opened by LaunchServices (as the Finder opens it) from /Applications, with no stand-in browser: which arguments it
# gets, whether the default browser opens the Studio and the Studio reaches the App, and what a second launch does.
source "$(dirname "$0")/lib.sh"
echo "default browser handler:"; plutil -p ~/Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure.plist 2>/dev/null | grep -B1 -A3 '"https"' | head -8
bounded 20 open --stdout "$RUNNER_TEMP/ls1.out" --stderr "$RUNNER_TEMP/ls1.err" "$APP_DIR"
if wait_health 60; then check ls-health PASS; else check ls-health FAIL; fi
pid1=$(pgrep -f "^$APP")
echo "pid1=$pid1"; ps -o pid=,ppid=,args= -p "$pid1"
case "$(ps -o args= -p "$pid1")" in *-psn_*) check ls-psn-argument present;; *) check ls-psn-argument absent;; esac
lines=$(cat "$RUNNER_TEMP/ls1.err" "$RUNNER_TEMP/ls1.out" | wc -l)
sleep 25
echo "--- foreground processes"; osa -e 'tell application "System Events" to get name of every process whose background only is false' 2>&1
shot p2-launched
echo "--- the App's log (the Studio's own calls are /capabilities and /chatgpt; this script never makes them)"
cat "$RUNNER_TEMP/ls1.out" "$RUNNER_TEMP/ls1.err"
if grep -qE '"GET /capabilities|"GET /chatgpt ' "$RUNNER_TEMP/ls1.out" "$RUNNER_TEMP/ls1.err"; then check ls-studio-reached-app PASS; else check ls-studio-reached-app "FAIL (no /capabilities or /chatgpt request in the log)"; fi
echo "--- Safari's front document"; osa -e 'tell application "Safari" to get URL of front document' 2>&1
echo "--- window UI"; ui "$pid1"

echo "=== open the same App again"
bounded 20 open "$APP_DIR"; sleep 5
check ls-second-open-same-path "processes: $(app_pids)"
echo "=== open the copy in the mounted .dmg"
bounded 20 open --stderr "$RUNNER_TEMP/dmgcopy.err" "/Volumes/Knowsis App/Knowsis App.app"; sleep 10
check ls-open-dmg-copy "processes: $(app_pids)"
ps -o pid=,args= -p "$(app_pids | tr ' ' ',' | sed 's/,$//')"
shot p2-dmg-copy
dmgpid=$(pgrep -f "^/Volumes/Knowsis App/Knowsis App.app/Contents/MacOS/Knowsis App")
if [ -n "$dmgpid" ]; then ui "$dmgpid"; cat "$RUNNER_TEMP/dmgcopy.err"; close_button "$dmgpid"; wait_gone "$dmgpid" 20 && check dmg-copy-closed PASS || check dmg-copy-closed FAIL; fi
echo "=== a forced second instance (open -n)"
bounded 20 open -n --stderr "$RUNNER_TEMP/ls2.err" "$APP_DIR"; sleep 10
pid2=$(pgrep -f "^$APP" | grep -vx "$pid1" | head -1)
check ls-forced-second "pid2=$pid2 processes: $(app_pids)"
shot p2-second-instance
if [ -n "$pid2" ]; then
  ui "$pid2"
  echo "--- its log"; cat "$RUNNER_TEMP/ls2.err"
  close_button "$pid2"; wait_gone "$pid2" 20 && check second-closed PASS || check second-closed FAIL
fi
health | grep -q 'Knowsis App' && check first-still-serves PASS || check first-still-serves FAIL
echo "=== Quit the first"
quit_menu "$pid1"
wait_gone "$pid1" 30 && check ls-quit-ends PASS || check ls-quit-ends FAIL
wait_free 10 && check ls-port-free PASS || { check ls-port-free FAIL; listening; }
orphans
echo "--- the App's log at the end"; tail -8 "$RUNNER_TEMP/ls1.err"
true
