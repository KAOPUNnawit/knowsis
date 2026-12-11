#!/bin/bash
# Copies the App from the .dmg into /Applications, as a person drags it, and mounts the .dmg (for later probes).
source "$(dirname "$0")/lib.sh"
sw_vers
hdiutil attach -nobrowse "$RUNNER_TEMP/dl/KnowsisApp-mac.dmg" 2>&1 | tail -1
ditto "/Volumes/Knowsis App/Knowsis App.app" "$APP_DIR"
ls -la "$APP_DIR/Contents/MacOS"
true
