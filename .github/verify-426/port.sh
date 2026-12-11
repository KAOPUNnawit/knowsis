#!/bin/bash
# P5: another program holds port 8780. What the window says, whether the Studio is opened, and that closing it ends it.
source "$(dirname "$0")/lib.sh"
python3 -m http.server 8780 --bind 127.0.0.1 > "$RUNNER_TEMP/holder.log" 2>&1 &
holder=$!
sleep 2
rm -f "$RUNNER_TEMP/opened.txt"
export BROWSER="$RUNNER_TEMP/opened.sh"
(cd / && exec "$APP") > "$RUNNER_TEMP/port.log" 2>&1 &
pid=$!
sleep 12
kill -0 "$pid" 2>/dev/null && check port-held-app-alive PASS || check port-held-app-alive "FAIL (it ended)"
ui "$pid"
shot p5-port-held
test -s "$RUNNER_TEMP/opened.txt" && check port-held-no-studio "FAIL (opened $(cat "$RUNNER_TEMP/opened.txt"))" || check port-held-no-studio PASS
close_button "$pid"
wait_child "$pid" 30 && check port-held-close-status-0 PASS || check port-held-close-status-0 FAIL
kill "$holder"
cat "$RUNNER_TEMP/port.log"
true
