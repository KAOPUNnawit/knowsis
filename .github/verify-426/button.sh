#!/bin/bash
# P4: started from /Applications (a path with spaces) with a -psn_ argument, as an older Finder may add; opens the
# Studio once; the Open Knowsis Studio button opens it again; the close button ends it.
source "$(dirname "$0")/lib.sh"
rm -f "$RUNNER_TEMP/opened.txt"
export BROWSER="$RUNNER_TEMP/opened.sh"
(cd / && exec "$APP" -psn_0_424242) > "$RUNNER_TEMP/button.log" 2>&1 &
pid=$!
if wait_health 60; then check psn-health PASS; else check psn-health FAIL; fi
sleep 3
echo "--- opened so far"; cat "$RUNNER_TEMP/opened.txt" 2>&1
test "$(cat "$RUNNER_TEMP/opened.txt" 2>/dev/null)" = https://knowsis.vercel.app && check opened-once PASS || check opened-once FAIL
ui "$pid"
geo=$(geometry "$pid"); echo "window position and size: $geo"
IFS=', ' read -r px py sx sy <<< "$geo"
osa -e "tell application \"System Events\" to tell (first process whose unix id is $pid) to click button \"Open Knowsis Studio\" of window 1" 2>&1 ||
  osa -e "tell application \"System Events\" to tell (first process whose unix id is $pid) to click at {$((px + sx - 106)), $((py + sy - 33))}" 2>&1
sleep 3
echo "--- opened after the button"; cat "$RUNNER_TEMP/opened.txt" 2>&1
test "$(wc -l < "$RUNNER_TEMP/opened.txt")" -eq 2 && check button-opens-studio PASS || check button-opens-studio "FAIL or not clickable"
shot p4-window
echo "--- About Knowsis App, from its menu"
osa -e "tell application \"System Events\" to tell (first process whose unix id is $pid) to click (first menu item of menu 1 of menu bar item 2 of menu bar 1 whose name starts with \"About\")" 2>&1
sleep 2; shot p4-about
osa -e "tell application \"System Events\" to tell (first process whose unix id is $pid) to get name of every window" 2>&1
osa -e "tell application \"System Events\" to tell (first process whose unix id is $pid) to get value of every static text of (first window whose name is not \"Knowsis App\")" 2>&1
osa -e "tell application \"System Events\" to tell (first process whose unix id is $pid) to click (first button of (first window whose name is not \"Knowsis App\") whose subrole is \"AXCloseButton\")" 2>&1
echo "--- the App's menus"
osa -e "tell application \"System Events\" to tell (first process whose unix id is $pid) to get name of every menu item of menu 1 of menu bar item 3 of menu bar 1" 2>&1
close_button "$pid"
wait_child "$pid" 30 && check psn-close-status-0 PASS || check psn-close-status-0 FAIL
wait_free 10 && check psn-port-free PASS || check psn-port-free FAIL
cat "$RUNNER_TEMP/button.log"
true
