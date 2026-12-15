#!/usr/bin/env bash
# Publish unique asset names, then switch the download links as one release-body update.
set -euo pipefail
cd "$1"
tag=tauri-nightly
[[ "$SOURCE_SHA" =~ ^[0-9a-f]{40}$ ]]
manifests=(neuportal-*-SHA256SUMS.txt)
[[ "${#manifests[@]}" = 1 && -f "${manifests[0]}" ]]
prefix=${manifests[0]%-SHA256SUMS.txt}
[[ "$prefix" =~ ^neuportal-${SOURCE_SHA:0:12}-[0-9]+-[0-9]+$ ]]
[[ "$(<"$prefix-SOURCE_SHA.txt")" = "$SOURCE_SHA" ]]
sha256sum --check --strict "$prefix-SHA256SUMS.txt"
assets=("$prefix-android-arm64-debug.apk" "$prefix-ios-unsigned.ipa")
asset_pattern='^neuportal-[0-9a-f]{12}-[0-9]+-[0-9]+-(android-arm64-debug\.apk|ios-unsigned\.ipa|ios-simulator-arm64\.app\.zip|SOURCE_SHA\.txt|SHA256SUMS\.txt)$'
title='智慧东大 · Tauri 每夜版'
url="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/releases/download/$tag"
run_url="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"

if gh release view "$tag" --json isDraft > /dev/null 2>&1; then
  body=$(gh release view "$tag" --json body --jq .body)
  if [[ "$GITHUB_EVENT_NAME" = schedule && "$body" = *"<!-- source:$SOURCE_SHA -->"* ]]; then
    names=$(gh release view "$tag" --json assets --jq '.assets[].name')
    managed=()
    while IFS= read -r name; do
      if [[ "$name" =~ $asset_pattern ]]; then managed+=("$name"); fi
    done <<< "$names"
    # If a previous cleanup only partly ran, publish and reconcile again.
    if (( ${#managed[@]} == 2 )); then
      for name in "${managed[@]}"; do
        if [[ "$name" =~ ^neuportal-${SOURCE_SHA:0:12}-[0-9]+-[0-9]+-android-arm64-debug\.apk$ ]]; then
          existing_prefix=${name%-android-arm64-debug.apk}
          if [[ ${managed[0]} = "$existing_prefix-ios-unsigned.ipa" ||
                ${managed[1]} = "$existing_prefix-ios-unsigned.ipa" ]] &&
             [[ "$body" = *"($url/$existing_prefix-android-arm64-debug.apk)"* &&
                "$body" = *"($url/$existing_prefix-ios-unsigned.ipa)"* ]]; then
            echo "This source revision already has a public download set."
            exit 0
          fi
        fi
      done
    fi
  fi
else
  gh release create "$tag" --target "$SOURCE_SHA" --draft --prerelease --latest=false --title "$title" --notes ''
fi

for file in "${assets[@]}"; do
  test -s "$file"
  checksum=$(sha256sum -- "$file" | cut -d ' ' -f 1)
  remote=$(gh release view "$tag" --json assets --jq ".assets[] | select(.name == \"$file\") | .id")
  if [[ -z "$remote" ]]; then gh release upload "$tag" "$file"; fi
  # Compare the GitHub-computed digest, including during a retry of this publish job.
  digest=$(gh api "repos/$GITHUB_REPOSITORY/releases" --paginate \
    --jq ".[] | select(.tag_name == \"$tag\") | .assets[] | select(.state == \"uploaded\" and .name == \"$file\") | .digest")
  [[ "$digest" = "sha256:$checksum" ]]
done

notes="$RUNNER_TEMP/tauri-nightly-notes.md"
cat > "$notes" <<NOTES
<!-- source:$SOURCE_SHA -->
开发预览版 · $(date -u +'%Y-%m-%d %H:%M UTC')

| 下载 | 用途 |
| --- | --- |
| [Android ARM64 APK]($url/$prefix-android-arm64-debug.apk) | 调试签名，供 Android 手机测试。跨构建覆盖安装可能因签名变化而失败。 |
| [iPhone 未签名 IPA]($url/$prefix-ios-unsigned.ipa) | ARM64 真机包，使用自己的签名及描述文件后才能安装。 |

[实际源码 $SOURCE_SHA]($GITHUB_SERVER_URL/$GITHUB_REPOSITORY/commit/$SOURCE_SHA) · [构建与检查]($run_url) · [安装、签名和发布说明]($GITHUB_SERVER_URL/$GITHUB_REPOSITORY/blob/main/docs/mobile-nightly.md)
NOTES
{
  printf '\n<details><summary>SHA-256 校验</summary>\n\n```text\n'
  sha256sum -- "${assets[@]}"
  printf '```\n\n</details>\n'
} >> "$notes"
gh release edit "$tag" --title "$title" --notes-file "$notes" --draft=false --prerelease --latest=false

# Only remove assets owned by this workflow, after the new links are live.
names=$(gh release view "$tag" --json assets --jq '.assets[].name')
while IFS= read -r name; do
  if [[ "$name" =~ $asset_pattern && "$name" != "${assets[0]}" && "$name" != "${assets[1]}" ]]; then
    gh release delete-asset "$tag" "$name" --yes
  fi
done <<< "$names"
