#!/bin/bash
# P6: inside the frozen App, the pieces the ChatGPT sign-in uses (no sign-in starts, nothing reaches OpenAI), and whether
# its webbrowser.open, with no stand-in, makes the default browser load a page on this computer.
source "$(dirname "$0")/lib.sh"
probe="$(cd "$(dirname "$0")" && pwd)/probe.py"
mkdir -p "$RUNNER_TEMP/www" && cd "$RUNNER_TEMP/www" || exit 0
python3 -m http.server 8799 --bind 127.0.0.1 > "$RUNNER_TEMP/www.log" 2>&1 &
www=$!
sleep 2
found=""
for flags in "" "-B" "-s" "-E" "-I" "-B -s" "-s -E" "-B -E" "-B -s -E" "-B -I" "-S" "-s -S" "-B -s -S" "-I -S" "-B -I -S" "-E -s -S" "-B -E -s -S"; do
  # shellcheck disable=SC2086
  out=$(cd / && env -u BROWSER PROBE_URL=http://127.0.0.1:8799/opened-by-the-frozen-app "$APP" $flags -c "from multiprocessing.resource_tracker import main;exec(open('$probe').read())" 2>&1)
  if echo "$out" | grep -q PROBE-OK; then found="[$flags]"; echo "$out"; break; fi
done
check frozen-probe-ran "${found:-no flag set matched}"
sleep 8
echo "--- the local page's log"; cat "$RUNNER_TEMP/www.log"
grep -q 'GET /opened-by-the-frozen-app' "$RUNNER_TEMP/www.log" && check frozen-webbrowser-reached-page PASS || check frozen-webbrowser-reached-page FAIL
shot p6-browser
kill "$www"
true
