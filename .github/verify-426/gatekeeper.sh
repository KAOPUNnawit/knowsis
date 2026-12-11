#!/bin/bash
# P1: the .dmg as a browser downloads it (quarantined), its contents, the signature of the copy dragged to
# /Applications, what Gatekeeper says, and the bundle's facts.
source "$(dirname "$0")/lib.sh"
dmg="$RUNNER_TEMP/dl/KnowsisApp-mac.dmg"
sw_vers; uname -m
echo "--- spctl --status"; spctl --status 2>&1
ls -l "$dmg"; check dmg-size "$(du -h "$dmg" | cut -f1)"
xattr -w com.apple.quarantine "0083;$(printf %x "$(date +%s)");Safari;$(uuidgen)" "$dmg"
xattr -l "$dmg"
hdiutil attach -nobrowse "$dmg" 2>&1 | tail -2
vol="/Volumes/Knowsis App"
echo "--- the volume"; ls -la "$vol"
test "$(readlink "$vol/Applications")" = /Applications && check dmg-applications-link PASS || check dmg-applications-link FAIL
du -sh "$vol/Knowsis App.app"
echo "--- quarantine on the App inside the mounted volume"; xattr -l "$vol/Knowsis App.app" 2>&1 | head -3
ditto "$vol/Knowsis App.app" "$APP_DIR"
echo "--- quarantine on the copy in /Applications"; xattr -l "$APP_DIR" 2>&1 | head -3
echo "--- codesign -dv"; codesign -dv --verbose=4 "$APP_DIR" 2>&1 | grep -vE '^(Hash|CandidateCDHash|CDHash)'
echo "[$(date +%T)] codesign"; bounded 180 codesign --verify --deep --strict "$APP_DIR" 2>&1 && check codesign-applications-copy PASS || check codesign-applications-copy FAIL
bounded 180 codesign --verify --deep --strict "$vol/Knowsis App.app" 2>&1 && check codesign-dmg-copy PASS || check codesign-dmg-copy FAIL
echo "[$(date +%T)] --- spctl assess"; bounded 60 spctl -a -vv -t exec "$APP_DIR" 2>&1
echo "--- syspolicy_check distribution"; bounded 90 syspolicy_check distribution "$APP_DIR" > "$RUNNER_TEMP/spc.txt" 2>&1; head -20 "$RUNNER_TEMP/spc.txt"
echo "--- Info.plist"; plutil -p "$APP_DIR/Contents/Info.plist"
echo "--- newest minimum macOS among the bundle's binaries"
for f in "$APP" $(cd "$APP_DIR/Contents" && find . -type f \( -name 'libonnxruntime*' -o -name 'libavcodec*' -o -name 'libpython*' -o -name 'libtcl*' -o -name 'libtk*' -o -name 'libctranslate2*' -o -name '_rust.abi3.so' \) | sed "s|^\.|$APP_DIR/Contents|" | tr ' ' '\001'); do f=$(echo "$f" | tr '\001' ' '); echo "$(vtool -show-build "$f" 2>/dev/null | awk '/minos/{print $2; exit}') ${f#"$APP_DIR"/}"; done
echo "--- architectures"; lipo -archs "$APP"
echo "--- Tcl/Tk inside"; find "$APP_DIR/Contents" -iname '*tcl*' -maxdepth 3 | head -5

echo "[$(date +%T)] first open"
# Opened while still quarantined, as a person double-clicks it after the download.
# In run 1, `open` waited here for the person to answer macOS's message, so it runs in the background now.
open "$APP_DIR" & opener=$!
sleep 12
check gatekeeper-first-open "open still waiting: $(kill -0 $opener 2>/dev/null && echo yes || echo no); App processes: $(app_pids); health: $(health || echo none)"
shot p1-first-open
echo "--- the message macOS shows"
osa -e 'tell application "System Events" to get name of every process whose background only is false' 2>&1
for proc in CoreServicesUIAgent UserNotificationCenter; do
  echo "[$proc]"; osa -e "tell application \"System Events\" to tell process \"$proc\" to get {name, value} of every static text of window 1" 2>&1
  osa -e "tell application \"System Events\" to tell process \"$proc\" to get name of every button of window 1" 2>&1
done
osa -e 'tell application "System Events" to tell process "CoreServicesUIAgent" to click (first button of window 1 whose name is "Done" or name is "Cancel" or name is "OK")' 2>&1
sleep 3
check gatekeeper-after-done "open still waiting: $(kill -0 $opener 2>/dev/null && echo yes || echo no); App processes: $(app_pids)"
open "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension" & sleep 8
shot p1-privacy-security
echo "--- Privacy & Security: what it says about Knowsis App"
osa -e 'tell application "System Events" to tell process "System Settings" to get entire contents of window 1' 2>&1 | tr ',' '\n' | grep -iE 'knowsis|open anyway|blocked' | head -10
osa -e 'tell application "System Settings" to quit' 2>&1
kill $opener 2>/dev/null
for p in $(app_pids); do kill -9 "$p"; done
# From here on, the App is treated as allowed (as after Open Anyway). The volume is mounted again, unquarantined, for P2.
xattr -dr com.apple.quarantine "$APP_DIR"
hdiutil detach "$vol" 2>&1 | tail -1
xattr -d com.apple.quarantine "$dmg"
hdiutil attach -nobrowse "$dmg" 2>&1 | tail -1
true
