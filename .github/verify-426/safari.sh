#!/bin/bash
# P9: Safari, the Mac's own browser, with the App running: does the Studio load, and can its page reach the App on
# http://127.0.0.1:8780 (an https page asking a plain-http address on this computer)?
source "$(dirname "$0")/lib.sh"
sudo safaridriver --enable 2>&1
export BROWSER="$RUNNER_TEMP/opened.sh"
(cd / && exec "$APP") > "$RUNNER_TEMP/safari-app.log" 2>&1 &
pid=$!
wait_health 60 || check safari-app-health FAIL
safaridriver -p 4444 > "$RUNNER_TEMP/safaridriver.log" 2>&1 &
sd=$!
sleep 3
W=http://127.0.0.1:4444
sid=$(curl -s -X POST $W/session -H 'Content-Type: application/json' -d '{"capabilities":{"alwaysMatch":{"browserName":"safari"}}}' | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["value"].get("sessionId") or d)')
echo "session: $sid"
post() { curl -s -X POST "$W/session/$sid/$1" -H 'Content-Type: application/json' -d "$2"; echo; }
js() { post execute/sync "$(python3 -c 'import json,sys; print(json.dumps({"script": sys.argv[1], "args": []}))' "$1")"; }
jsa() { post execute/async "$(python3 -c 'import json,sys; print(json.dumps({"script": sys.argv[1], "args": []}))' "$1")"; }
snap() { curl -s "$W/session/$sid/screenshot" | python3 -c 'import json,sys,base64; open(sys.argv[1],"wb").write(base64.b64decode(json.load(sys.stdin)["value"]))' "$SHOTS/$1.png"; }
post timeouts '{"script": 20000, "pageLoad": 60000}' > /dev/null
before=$(wc -l < "$RUNNER_TEMP/safari-app.log")
echo "=== the Studio in Safari"
post url '{"url":"https://knowsis.vercel.app/"}'
sleep 20
js 'return [document.readyState, document.title, location.href, document.body.innerText.length, document.body.innerText.slice(0, 300), navigator.userAgent]'
js 'return document.body.innerHTML.slice(0, 800)'
js 'return performance.getEntriesByType("resource").map(e => e.name.slice(0, 90) + " " + Math.round(e.duration) + "ms " + e.transferSize).slice(0, 25)'
js 'return window.isSecureContext'
snap p9-studio
echo "--- requests the App got from Safari since the page loaded:"; tail -n +"$((before + 1))" "$RUNNER_TEMP/safari-app.log"
grep -qE '"GET /capabilities' "$RUNNER_TEMP/safari-app.log" && check safari-studio-found-app PASS || check safari-studio-found-app FAIL
echo "=== from the Studio's page, fetch the App as the Studio does"
before=$(wc -l < "$RUNNER_TEMP/safari-app.log")
jsa 'const cb = arguments[arguments.length - 1]; fetch("http://127.0.0.1:8780/health", {signal: AbortSignal.timeout(5000)}).then(r => r.text()).then(t => cb("ok " + t), e => cb("error " + e))'
jsa 'const cb = arguments[arguments.length - 1]; fetch("http://localhost:8780/health", {signal: AbortSignal.timeout(5000)}).then(r => r.text()).then(t => cb("ok " + t), e => cb("error " + e))'
jsa 'const cb = arguments[arguments.length - 1]; fetch("http://127.0.0.1:8780/health", {mode: "no-cors", signal: AbortSignal.timeout(5000)}).then(r => cb("no-cors resolved " + r.type), e => cb("no-cors error " + e))'
sleep 1
echo "--- requests the App got from these fetches:"; tail -n +"$((before + 1))" "$RUNNER_TEMP/safari-app.log"
echo "=== control: the same fetch from a page on http://127.0.0.1:8799 (no https)"
mkdir -p "$RUNNER_TEMP/www9" && (cd "$RUNNER_TEMP/www9" && echo '<title>local</title>' > index.html && python3 -m http.server 8799 --bind 127.0.0.1 > "$RUNNER_TEMP/www9.log" 2>&1 &)
sleep 2
before=$(wc -l < "$RUNNER_TEMP/safari-app.log")
post url '{"url":"http://127.0.0.1:8799/"}'
jsa 'const cb = arguments[arguments.length - 1]; fetch("http://127.0.0.1:8780/health", {mode: "no-cors", signal: AbortSignal.timeout(5000)}).then(r => cb("no-cors resolved " + r.type), e => cb("no-cors error " + e))'
sleep 1
echo "--- requests the App got from the http page:"; tail -n +"$((before + 1))" "$RUNNER_TEMP/safari-app.log"
curl -s -X DELETE "$W/session/$sid" > /dev/null
kill "$sd"; pkill -f "http.server 8799"
close_button "$pid"; wait_child "$pid" 30
true
