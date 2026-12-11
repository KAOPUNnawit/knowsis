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
codesign --verify --deep --strict "$APP_DIR" 2>&1 && check codesign-applications-copy PASS || check codesign-applications-copy FAIL
codesign --verify --deep --strict "$vol/Knowsis App.app" 2>&1 && check codesign-dmg-copy PASS || check codesign-dmg-copy FAIL
echo "--- spctl assess"; spctl -a -vv -t exec "$APP_DIR" 2>&1
echo "--- syspolicy_check distribution"; syspolicy_check distribution "$APP_DIR" 2>&1 | head -20
echo "--- Info.plist"; plutil -p "$APP_DIR/Contents/Info.plist"
echo "--- newest minimum macOS among the bundle's binaries"
find "$APP_DIR/Contents" -type f \( -name '*.dylib' -o -name '*.so' -o -path '*/MacOS/*' \) -print0 |
  while IFS= read -r -d '' f; do m=$(vtool -show-build "$f" 2>/dev/null | awk '/minos/{print $2; exit}'); echo "${m:-?} ${f#"$APP_DIR"/}"; done |
  sort -t. -k1,1n -k2,2n | tail -8
echo "--- architectures"; lipo -archs "$APP"
echo "--- Tcl/Tk inside"; find "$APP_DIR/Contents" -iname '*tcl*' -maxdepth 3 | head -5

# Opened while still quarantined, as a person double-clicks it after the download.
open "$APP_DIR"; sleep 10
pids=$(app_pids)
if [ -n "$pids" ]; then check gatekeeper-first-open "the App started: $pids"; else check gatekeeper-first-open "the App did not start"; fi
shot p1-first-open
echo "--- the message macOS shows"
osascript -e 'tell application "System Events" to get name of every process whose background only is false' 2>&1
osascript -e 'tell application "System Events" to tell process "CoreServicesUIAgent" to get entire contents of window 1' 2>&1 | tr ',' '\n' | grep -iE 'text|button' | head -20
open "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension"; sleep 6
shot p1-privacy-security
echo "--- Privacy & Security names Knowsis App?"
osascript -e 'tell application "System Events" to tell process "System Settings" to get entire contents of window 1' 2>&1 | tr ',' '\n' | grep -iE 'knowsis|open anyway|blocked' | head -10
osascript -e 'tell application "System Settings" to quit' 2>&1
osascript -e 'tell application "System Events" to tell process "CoreServicesUIAgent" to click (first button of window 1 whose name is "Done" or name is "Cancel" or name is "OK")' 2>&1
for p in $pids; do kill "$p"; done
# From here on, the App is treated as allowed (as after Open Anyway). The volume is mounted again, unquarantined, for P2.
xattr -dr com.apple.quarantine "$APP_DIR"
hdiutil detach "$vol" 2>&1 | tail -1
xattr -d com.apple.quarantine "$dmg"
hdiutil attach -nobrowse "$dmg" 2>&1 | tail -1
true
