#!/bin/bash
# Helpers for the verify-426 probes. Each probe prints "CHECK <name>: <result>" lines and never stops on a failure.
APP_DIR="/Applications/Knowsis App.app"
APP="$APP_DIR/Contents/MacOS/Knowsis App"
SHOTS="$RUNNER_TEMP/shots"
mkdir -p "$SHOTS"
printf '#!/bin/sh\necho "$1" >> "%s/opened.txt"\n' "$RUNNER_TEMP" > "$RUNNER_TEMP/opened.sh"
chmod +x "$RUNNER_TEMP/opened.sh"

check() { echo "CHECK $1: $2"; }
# Runs a command for at most $1 seconds.
bounded() {
  local t=$1; shift
  "$@" & local p=$!
  ( sleep "$t"; kill -9 "$p" 2>/dev/null && echo "(timed out after ${t}s: $1)" ) & local d=$!
  wait "$p"; local s=$?
  kill "$d" 2>/dev/null
  return $s
}
osa() { bounded 25 osascript "$@"; }
health() { curl --silent --max-time 2 http://127.0.0.1:8780/health; }
wait_health() { for _ in $(seq "${1:-60}"); do health | grep -q '"runMode":"Knowsis App"' && return 0; sleep 1; done; return 1; }
listening() { lsof -nP -iTCP:8780 -sTCP:LISTEN; }
wait_free() { for _ in $(seq "${1:-20}"); do test -z "$(listening)" && return 0; sleep 1; done; return 1; }
wait_gone() { local pid=$1 n=$(( ${2:-30} * 2 )); for _ in $(seq $n); do kill -0 "$pid" 2>/dev/null || return 0; sleep 0.5; done; return 1; }
shot() { screencapture -x "$SHOTS/$1.png" 2>/dev/null || true; }
ui() { osa -e "tell application \"System Events\" to tell (first process whose unix id is $1) to get entire contents of window 1" 2>&1; }
geometry() { osa -e "tell application \"System Events\" to tell (first process whose unix id is $1) to get {position, size} of window 1" 2>&1; }
quit_menu() { osa -e "tell application \"System Events\" to tell (first process whose unix id is $1) to click (first menu item of menu 1 of menu bar item 2 of menu bar 1 whose name starts with \"Quit\")" 2>&1; }
close_button() { osa -e "tell application \"System Events\" to tell (first process whose unix id is $1) to click (first button of window \"Knowsis App\" whose subrole is \"AXCloseButton\")" 2>&1; }
app_pids() { pgrep -f "Knowsis App.app/Contents/MacOS/Knowsis App" | tr '\n' ' '; }
orphans() {
  echo "processes whose command names the Knowsis App:"; pgrep -fl "Knowsis App" || echo "(none)"
  echo "resource trackers:"; pgrep -fl resource_tracker || echo "(none)"
}
temps() { find "${TMPDIR:-/tmp}" /private/tmp -maxdepth 1 -name 'knowsis-*' 2>/dev/null | while read -r d; do du -sh "$d"; ls -la "$d"; done; }
# Waits for a child to end, killing it after a limit; prints its status and how long it took.
wait_child() {
  local pid=$1 limit=${2:-60} start=$SECONDS
  ( sleep "$limit"; if kill -0 "$pid" 2>/dev/null; then echo "STILL RUNNING after ${limit}s, killing $pid"; kill -9 "$pid"; fi ) &
  local dog=$!
  wait "$pid"; local status=$?
  kill "$dog" 2>/dev/null
  echo "ended with status $status after $((SECONDS - start))s"
  return $status
}
