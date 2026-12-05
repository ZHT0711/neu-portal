#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export NEU_ANDROID_SERIAL="${NEU_ANDROID_SERIAL:-emulator-5554}"
export NEU_ADB="${NEU_ADB:-${ANDROID_HOME:?ANDROID_HOME must be set}/platform-tools/adb}"
[[ "$NEU_ANDROID_SERIAL" =~ ^emulator-[0-9]+$ ]]
mkdir -p outputs
# Preserve native crash evidence even when instrumentation dies before assertions.
capture_native_logs() {
  "$NEU_ADB" -s "$NEU_ANDROID_SERIAL" shell logcat -d -b crash > outputs/mobile-crash.log 2>&1 || true
  "$NEU_ADB" -s "$NEU_ANDROID_SERIAL" shell logcat -d -b all -v threadtime > outputs/mobile-full-logcat.log 2>&1 || true
  "$NEU_ADB" -s "$NEU_ANDROID_SERIAL" shell logcat -d -v threadtime -s NEU_BROWSER_RECOVERY:I NEU_BROWSER_PERMISSION:I AndroidRuntime:E libc:F DEBUG:F > outputs/mobile-browser-trace.log 2>&1 || true
}
trap capture_native_logs EXIT
apk=src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
sha256sum "$apk" > outputs/mobile-apk.sha256
"$NEU_ADB" -s "$NEU_ANDROID_SERIAL" install --no-streaming -r "$apk"
"$NEU_ADB" -s "$NEU_ANDROID_SERIAL" install --no-streaming -r src-tauri/gen/android/app/build/outputs/apk/androidTest/universal/debug/app-universal-debug-androidTest.apk
"$NEU_ADB" -s "$NEU_ANDROID_SERIAL" shell am instrument -w -r \
  -e class cn.neu.portal.desktop.NetworkPolicyTest \
  cn.neu.portal.desktop.test/androidx.test.runner.AndroidJUnitRunner | tee outputs/mobile-network-policy.log
grep -Eq '^OK \(1 test\)' outputs/mobile-network-policy.log
grep -Eq '^INSTRUMENTATION_CODE: -1' outputs/mobile-network-policy.log
if grep -Eq '^INSTRUMENTATION_RESULT: shortMsg=' outputs/mobile-network-policy.log; then exit 1; fi
# These tests stop the Activity themselves. AndroidX's default ActivityFinisher
# destroys Tauri's last Activity before reporting, racing native process exit.
# Let Instrumentation.finish report then terminate its isolated target process.
"$NEU_ADB" -s "$NEU_ANDROID_SERIAL" shell am instrument -w -r \
  -e waitForActivitiesToComplete false \
  -e class cn.neu.portal.desktop.BrowserRecoveryTest \
  cn.neu.portal.desktop.test/androidx.test.runner.AndroidJUnitRunner | tee outputs/mobile-browser-recovery.log
grep -Eq '^OK \(1 test\)' outputs/mobile-browser-recovery.log
grep -Eq '^INSTRUMENTATION_CODE: -1' outputs/mobile-browser-recovery.log
if grep -Eq '^INSTRUMENTATION_RESULT: shortMsg=' outputs/mobile-browser-recovery.log; then exit 1; fi
"$NEU_ADB" -s "$NEU_ANDROID_SERIAL" shell am instrument -w -r \
  -e waitForActivitiesToComplete false \
  -e class cn.neu.portal.desktop.BrowserPermissionTest \
  cn.neu.portal.desktop.test/androidx.test.runner.AndroidJUnitRunner | tee outputs/mobile-browser-permission.log
grep -Eq '^OK \(1 test\)' outputs/mobile-browser-permission.log
grep -Eq '^INSTRUMENTATION_CODE: -1' outputs/mobile-browser-permission.log
if grep -Eq '^INSTRUMENTATION_RESULT: shortMsg=' outputs/mobile-browser-permission.log; then exit 1; fi
"$NEU_ADB" -s "$NEU_ANDROID_SERIAL" shell input keyevent 82
"$NEU_ADB" -s "$NEU_ANDROID_SERIAL" shell am start -n cn.neu.portal.desktop/.MainActivity
app_pid=''
for attempt in {1..40}; do
  app_pid=$("$NEU_ADB" -s "$NEU_ANDROID_SERIAL" shell pidof cn.neu.portal.desktop | tr -d '\r' || true)
  if [[ "$app_pid" =~ ^[0-9]+$ ]]; then break; fi
  sleep 0.5
done
[[ "$app_pid" =~ ^[0-9]+$ ]]
"$NEU_ADB" -s "$NEU_ANDROID_SERIAL" forward tcp:9247 "localabstract:webview_devtools_remote_$app_pid"
for attempt in {1..40}; do
  if curl --silent --fail http://127.0.0.1:9247/json/version > outputs/mobile-webview-version.json; then break; fi
  sleep 0.5
done
node tools/smoke-mobile.cjs | tee outputs/mobile-native-smoke.log
# Separately exercise Rust's TLS client; WebView routes cannot cover it.
node tools/smoke-mobile-network.cjs | tee outputs/mobile-network-smoke.log
# Separate normal app processes from instrumentation/UiAutomator teardown logs.
# The earlier crash evidence remains intact and is uploaded even if this fails.
node tools/smoke-mobile-lifecycle.cjs | tee outputs/mobile-lifecycle-smoke.log
