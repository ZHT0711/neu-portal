#!/usr/bin/env bash
# Run only in a disposable macOS CI runner: create a fresh simulator per smoke.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p outputs
xcrun simctl list devices available --json > outputs/ios-devices.json
xcrun simctl list devicetypes --json > outputs/ios-device-types.json
python3 - <<'PY'
import json
from pathlib import Path
available = json.loads(Path('outputs/ios-devices.json').read_text())['devices']
types = json.loads(Path('outputs/ios-device-types.json').read_text())['devicetypes']
phones = {t['identifier'] for t in types if t.get('productFamily') == 'iPhone'}
candidates = [(runtime, device['deviceTypeIdentifier']) for runtime, devices in available.items()
              if '.iOS-' in runtime for device in devices
              if device.get('isAvailable') and device.get('deviceTypeIdentifier') in phones]
if not candidates:
    raise SystemExit('No available iPhone simulator runtime')
runtime, device_type = sorted(candidates)[-1]
Path('outputs/ios-selected-runtime').write_text(runtime)
Path('outputs/ios-selected-type').write_text(device_type)
PY
simulator=$(xcrun simctl create "NEU parity ${GITHUB_RUN_ID:-local}" "$(<outputs/ios-selected-type)" "$(<outputs/ios-selected-runtime)")
cleanup() {
  xcrun simctl shutdown "$simulator" || true
  xcrun simctl delete "$simulator" || true
}
trap cleanup EXIT
xcrun simctl boot "$simulator"
xcrun simctl bootstatus "$simulator" -b
app=$(find src-tauri/gen/apple/build -type d -name '*.app' -path '*-sim/*' -print -quit)
[[ -n "$app" ]] || { echo 'No simulator app build found' >&2; exit 1; }
bundle=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Info.plist")
[[ "$bundle" == cn.neu.portal.desktop ]] || { echo 'Unexpected bundle identifier' >&2; exit 1; }
# Check the built bundle, since a valid source plist does not prove Xcode merged it.
python3 - "$app/Info.plist" <<'PY'
import json, plistlib, sys
from pathlib import Path
with open(sys.argv[1], 'rb') as stream:
    info = plistlib.load(stream)
web_http = info.get('NSAppTransportSecurity', {}).get('NSAllowsArbitraryLoadsInWebContent')
assert web_http is True, 'Built iOS app lost legacy WebView HTTP compatibility'
usage = {key: info.get(key) for key in (
    'NSCameraUsageDescription', 'NSMicrophoneUsageDescription', 'NSLocationWhenInUseUsageDescription')}
assert all(isinstance(text, str) and text.strip() for text in usage.values()), 'Built app lost web permission usage descriptions'
result = dict(passed=True, webContentHttpAllowed=web_http, usageDescriptions=usage,
              scope='Built Info.plist metadata only; no permission grant or campus HTTP runtime assertion')
Path('outputs/ios-web-policy.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(result, ensure_ascii=False))
PY
xcrun simctl install "$simulator" "$app"
xcrun simctl launch "$simulator" "$bundle" | tee outputs/ios-first-launch.log
sleep 8
xcrun simctl io "$simulator" screenshot outputs/ios-startup.png
# Launching an already-running application returns its existing PID. A new PID
# indicates a crash/restart during the observation window, and must fail smoke.
xcrun simctl launch "$simulator" "$bundle" | tee outputs/ios-second-launch.log
python3 - "$simulator" "$bundle" <<'PY'
import hashlib, json, re, sys
from pathlib import Path
first = Path('outputs/ios-first-launch.log').read_text()
second = Path('outputs/ios-second-launch.log').read_text()
def pid(text):
    match = re.search(r': (\d+)\s*$', text)
    if not match:
        raise SystemExit('No process ID from simctl launch')
    return int(match[1])
assert pid(first) == pid(second), 'Application exited or restarted after initial launch'
result = dict(passed=True, simulator=sys.argv[1], bundle=sys.argv[2], pid=pid(first),
              observationSeconds=8, screenshotSha256=hashlib.sha256(Path('outputs/ios-startup.png').read_bytes()).hexdigest(),
              scope='Fresh simulator installation, native startup and process survival only; no school credentials or business workflow validation')
Path('outputs/ios-runtime-smoke.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result))
PY
