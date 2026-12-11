#!/bin/bash
# P7: no screen. The App as a launchd job in the system domain (outside the person's window session), as over ssh:
# it should serve in the console way and say so, not end.
source "$(dirname "$0")/lib.sh"
plist=/Library/LaunchDaemons/io.verify.noscreen.plist
sudo tee "$plist" > /dev/null <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>io.verify.noscreen</string>
<key>ProgramArguments</key><array><string>$APP</string></array>
<key>UserName</key><string>$(id -un)</string>
<key>StandardOutPath</key><string>$RUNNER_TEMP/ns.out</string>
<key>StandardErrorPath</key><string>$RUNNER_TEMP/ns.err</string>
<key>RunAtLoad</key><true/>
</dict></plist>
EOF
sudo chown root:wheel "$plist"; sudo chmod 644 "$plist"
sudo launchctl bootstrap system "$plist" 2>&1
if wait_health 60; then check noscreen-health PASS; else check noscreen-health FAIL; fi
sleep 4
sudo launchctl print system/io.verify.noscreen 2>&1 | grep -E 'state|pid|last exit' | head -5
echo "--- out"; cat "$RUNNER_TEMP/ns.out"; echo "--- err"; cat "$RUNNER_TEMP/ns.err"
grep -q 'Close this window to stop it.' "$RUNNER_TEMP/ns.out" && check noscreen-console-text PASS || check noscreen-console-text FAIL
sudo launchctl bootout system/io.verify.noscreen 2>&1
sudo rm -f "$plist"
wait_free 15 && check noscreen-port-free PASS || check noscreen-port-free FAIL
true
