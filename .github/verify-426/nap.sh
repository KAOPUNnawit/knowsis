#!/bin/bash
# P8: a person starts a transcription in the browser and the App's window sits hidden behind it. Is the hidden App
# slower (App Nap) than with its window in front? Also: doctor, as the README shows it in a Mac's Terminal.
source "$(dirname "$0")/lib.sh"
echo "=== doctor"; "$APP" doctor 2>&1; echo "status $?"
text=""
for i in $(seq 8); do text="$text The heart has four chambers. The left ventricle pumps blood into the aorta, and the right ventricle pumps blood into the pulmonary artery. Part $i."; done
say -o "$RUNNER_TEMP/speech.aiff" "$text"
afconvert -f WAVE -d LEI16@16000 -c 1 "$RUNNER_TEMP/speech.aiff" "$RUNNER_TEMP/speech.wav"
python3 - "$RUNNER_TEMP/speech.wav" "$RUNNER_TEMP/nap.wav" <<'EOF'
import sys, wave
src = wave.open(sys.argv[1]); params = src.getparams(); frames = src.readframes(src.getnframes()); src.close()
out = wave.open(sys.argv[2], "wb"); out.setparams(params)
for _ in range(2):
    out.writeframes(frames)
out.close()
print("nap.wav seconds:", round(params.nframes * 2 / params.framerate))
EOF
echo "--- the command line, no window (downloads the model first)"
"$APP" transcribe "$RUNNER_TEMP/nap.wav" --model tiny --backend faster-whisper-cpu --language en --out "$RUNNER_TEMP/cli-warm" > /dev/null 2>&1
start=$SECONDS; "$APP" transcribe "$RUNNER_TEMP/nap.wav" --model tiny --backend faster-whisper-cpu --language en --out "$RUNNER_TEMP/cli" > /dev/null 2>&1
check nap-cli "done $((SECONDS - start))"
export BROWSER="$RUNNER_TEMP/opened.sh"
(cd / && exec "$APP") > "$RUNNER_TEMP/nap.log" 2>&1 &
pid=$!
wait_health 60 || check nap-health FAIL
O="Origin: https://knowsis.vercel.app"
transcribe() { # prints seconds taken
  local job start=$SECONDS state
  job=$(curl --silent -H "$O" -F file=@"$RUNNER_TEMP/nap.wav" -F model=tiny -F backend=faster-whisper-cpu -F language=en http://127.0.0.1:8780/transcribe | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
  for _ in $(seq 600); do
    state=$(curl --silent -H "$O" "http://127.0.0.1:8780/transcribe/$job" | python3 -c 'import json,sys; print(json.load(sys.stdin)["status"])')
    [ "$state" = running ] || break
    sleep 1
  done
  echo "$state $((SECONDS - start))"
}
latency() { python3 - <<'EOF'
import time, urllib.request
t = []
for _ in range(20):
    s = time.perf_counter(); urllib.request.urlopen("http://127.0.0.1:8780/health").read(); t.append(time.perf_counter() - s); time.sleep(0.25)
print(f"health ms: median {sorted(t)[10]*1000:.1f} max {max(t)*1000:.1f}")
EOF
}
osa -e "tell application \"System Events\" to set frontmost of (first process whose unix id is $pid) to true" 2>&1
sleep 3
echo "--- window in front"; latency; check nap-front "$(transcribe)"
osa -e "tell application \"System Events\" to set visible of (first process whose unix id is $pid) to false" 2>&1
osa -e 'tell application "Finder" to activate' 2>&1
sleep 15
shot p8-hidden
echo "--- hidden"; latency; check nap-hidden "$(transcribe)"
osa -e "tell application \"System Events\" to set frontmost of (first process whose unix id is $pid) to true" 2>&1
sleep 3
echo "--- in front again"; check nap-front-2 "$(transcribe)"
echo "--- Info.plist keys about App Nap"; plutil -p "$APP_DIR/Contents/Info.plist" | grep -iE 'sleep|nap|background' || echo "(none)"
quit_menu "$pid"; wait_child "$pid" 30
true
