#!/bin/bash
# P3: Quit (the menu item Command-Q belongs to) while a lecture sent as the Studio sends it (a file, with Knowsis's
# Origin) is being transcribed. Does the App end, how fast, with what status, and what stays in the temp folder?
source "$(dirname "$0")/lib.sh"
text=""
for i in $(seq 8); do text="$text The heart has four chambers. The left ventricle pumps blood into the aorta, and the right ventricle pumps blood into the pulmonary artery. Part $i."; done
say -o "$RUNNER_TEMP/speech.aiff" "$text"
afconvert -f WAVE -d LEI16@16000 -c 1 "$RUNNER_TEMP/speech.aiff" "$RUNNER_TEMP/speech.wav"
python3 - "$RUNNER_TEMP/speech.wav" "$RUNNER_TEMP/lecture.wav" <<'EOF'
import sys, wave
src = wave.open(sys.argv[1]); params = src.getparams(); frames = src.readframes(src.getnframes()); src.close()
out = wave.open(sys.argv[2], "wb"); out.setparams(params)
for _ in range(30):
    out.writeframes(frames)
out.close()
print("lecture.wav seconds:", round(params.nframes * 30 / params.framerate))
EOF
ls -l "$RUNNER_TEMP/lecture.wav"
echo "TMPDIR=$TMPDIR"; echo "--- knowsis temp folders before"; temps

run() { # $1: how to stop it (quit or close)
  export BROWSER="$RUNNER_TEMP/opened.sh"
  (cd / && exec "$APP") > "$RUNNER_TEMP/busy-$1.log" 2>&1 &
  local pid=$!
  wait_health 60 || check "busy-$1-health" FAIL
  local job
  job=$(curl --silent -H "Origin: https://knowsis.vercel.app" -F file=@"$RUNNER_TEMP/lecture.wav" -F model=tiny -F backend=faster-whisper-cpu -F language=en http://127.0.0.1:8780/transcribe | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
  echo "job $job"
  local state progress
  for _ in $(seq 300); do
    state=$(curl --silent -H "Origin: https://knowsis.vercel.app" "http://127.0.0.1:8780/transcribe/$job" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["status"], round(d["progress"],2), d["message"])')
    echo "$state"
    progress=$(echo "$state" | awk '{print $2}')
    case "$state" in running*) awk -v p="$progress" 'BEGIN{exit !(p >= 0.03)}' && break;; *) break;; esac
    sleep 1
  done
  case "$state" in running*) check "busy-$1-mid-transcription" "yes ($state)";; *) check "busy-$1-mid-transcription" "NO ($state)";; esac
  echo "--- knowsis temp folders while it runs"; temps
  if [ "$1" = quit ]; then quit_menu "$pid"; else close_button "$pid"; fi
  if wait_child "$pid" 90; then check "busy-$1-status-0" PASS; else check "busy-$1-status-0" FAIL; fi
  wait_free 10 && check "busy-$1-port-free" PASS || { check "busy-$1-port-free" FAIL; listening; }
  orphans
  echo "--- knowsis temp folders after"; temps
  echo "--- crash reports"; ls -la ~/Library/Logs/DiagnosticReports/ 2>/dev/null | grep -i knowsis || echo "(none)"
  echo "--- log"; tail -15 "$RUNNER_TEMP/busy-$1.log"
}
echo "=== Quit in the menu while it transcribes"; run quit
echo "=== the close button while it transcribes"; run close
true
