#!/usr/bin/env bash
# Assemble one download set from the current run's verified platform artifacts.
set -euo pipefail
[[ "$SOURCE_SHA" =~ ^[0-9a-f]{40}$ ]]
[[ "$GITHUB_RUN_ID" =~ ^[0-9]+$ && "$GITHUB_RUN_ATTEMPT" =~ ^[0-9]+$ ]]
android="$1/neu-portal-android-arm64-debug-$SOURCE_SHA"
ios="$1/neu-portal-ios-simulator-$SOURCE_SHA"
out="$2"

for platform in "$android" "$ios"; do
  (cd "$platform"; test "$(<SOURCE_SHA.txt)" = "$SOURCE_SHA"; sha256sum --check --strict SHA256SUMS.txt)
done

prefix="neuportal-${SOURCE_SHA:0:12}-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
mkdir -p "$out"
cp "$android/neu-portal-arm64-debug.apk" "$out/$prefix-android-arm64-debug.apk"
cp "$ios/neu-portal-ios-simulator.app.zip" "$out/$prefix-ios-simulator-arm64.app.zip"
cp "$ios/neu-portal-ios-unsigned.ipa" "$out/$prefix-ios-unsigned.ipa"
unzip -tq "$out/$prefix-ios-simulator-arm64.app.zip"
unzip -tq "$out/$prefix-ios-unsigned.ipa"
printf '%s\n' "$SOURCE_SHA" > "$out/$prefix-SOURCE_SHA.txt"
(
  cd "$out"
  sha256sum -- "$prefix-android-arm64-debug.apk" "$prefix-ios-simulator-arm64.app.zip" \
    "$prefix-ios-unsigned.ipa" "$prefix-SOURCE_SHA.txt" > "$prefix-SHA256SUMS.txt"
)
