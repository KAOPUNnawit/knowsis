#!/bin/bash
# P10: the window's button pressed with a real mouse click, and the menus Tk adds on its own (File: Source…, Run Widget
# Demo, Close, Close All). What does a person get from each?
source "$(dirname "$0")/lib.sh"
mouse() { # a real click at screen point $1,$2 (Quartz events)
  python3 - "$1" "$2" <<'EOF'
import ctypes, sys, time
q = ctypes.CDLL("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices")
class P(ctypes.Structure):
    _fields_ = [("x", ctypes.c_double), ("y", ctypes.c_double)]
q.CGEventCreateMouseEvent.restype = ctypes.c_void_p
q.CGEventCreateMouseEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint32, P, ctypes.c_uint32]
q.CGEventPost.argtypes = [ctypes.c_uint32, ctypes.c_void_p]
pt = P(float(sys.argv[1]), float(sys.argv[2]))
for kind in (5, 1, 2):  # moved, left down, left up
    q.CGEventPost(0, q.CGEventCreateMouseEvent(None, kind, pt, 0)); time.sleep(0.15)
EOF
}
start() {
  rm -f "$RUNNER_TEMP/opened.txt"
  export BROWSER="$RUNNER_TEMP/opened.sh"
  (cd / && exec "$APP") > "$RUNNER_TEMP/menu-$1.log" 2>&1 &
  pid=$!
  wait_health 60 || check "menu-$1-health" FAIL
  sleep 3
  osa -e "tell application \"System Events\" to set frontmost of (first process whose unix id is $pid) to true" > /dev/null 2>&1
  sleep 1
}
file_item() { osa -e "tell application \"System Events\" to tell (first process whose unix id is $pid) to click menu item \"$1\" of menu 1 of menu bar item 3 of menu bar 1" 2>&1; }
alive() { kill -0 "$pid" 2>/dev/null && echo "alive" || echo "ended"; }

echo "=== the Open Knowsis Studio button, clicked with the mouse"
start button
geo=$(geometry "$pid"); echo "window: $geo"
IFS=', ' read -r px py sx sy <<< "$geo"
mouse $((px + sx - 106)) $((py + sy - 33))
sleep 3
echo "opened: $(tr '\n' ' ' < "$RUNNER_TEMP/opened.txt")"
test "$(wc -l < "$RUNNER_TEMP/opened.txt")" -eq 2 && check button-opens-studio PASS || check button-opens-studio "FAIL ($(wc -l < "$RUNNER_TEMP/opened.txt") opens)"
shot p10-button
close_button "$pid"; wait_child "$pid" 30

echo "=== File > Run Widget Demo"
start demo
file_item "Run Widget Demo"
sleep 5
shot p10-widget-demo
check menu-widget-demo "the App is $(alive); windows: $(osa -e "tell application \"System Events\" to tell (first process whose unix id is $pid) to get name of every window" 2>&1)"
health | grep -q 'Knowsis App' && check menu-widget-demo-still-serves PASS || check menu-widget-demo-still-serves FAIL
osa -e "tell application \"System Events\" to tell (first process whose unix id is $pid) to get value of every static text of window 1" 2>&1 | head -3
tail -5 "$RUNNER_TEMP/menu-demo.log"
if kill -0 "$pid" 2>/dev/null; then quit_menu "$pid"; wait_child "$pid" 30; fi
wait_free 10

echo "=== File > Source…"
start source
file_item "Source…"
sleep 4
shot p10-source
check menu-source "the App is $(alive); windows: $(osa -e "tell application \"System Events\" to tell (first process whose unix id is $pid) to get name of every window" 2>&1)"
osa -e 'tell application "System Events" to key code 53' 2>&1
sleep 2
if kill -0 "$pid" 2>/dev/null; then quit_menu "$pid"; wait_child "$pid" 30; fi
wait_free 10

echo "=== File > Close"
start close
file_item "Close"
sleep 1
wait_child "$pid" 30 && check menu-close-ends-app "PASS (status 0)" || check menu-close-ends-app "FAIL or nonzero"
wait_free 10 && check menu-close-port-free PASS || check menu-close-port-free FAIL
tail -4 "$RUNNER_TEMP/menu-close.log"
true
