#!/usr/bin/env bash
set -euo pipefail
OTA_VER="${1:?Usage: ./scripts/publish-ota.sh <otaVersion> <notesAr> [notesEn]}"
NOTES_AR="${2:?Provide Arabic release notes}"
NOTES_EN="${3:-$NOTES_AR}"
LABEL="${LABEL:-v2.1.$OTA_VER}"
MIN_BIN="${MIN_BIN:-2.1.0}"
UPDATES_REPO="/home/antigravity/id-music-updates"
OUT_DIR="$UPDATES_REPO/ota"

mkdir -p "$OUT_DIR"
npx tsc --noEmit
npx react-native bundle --platform ios --dev false --entry-file index.js --bundle-output "$OUT_DIR/main.jsbundle" --assets-dest "$OUT_DIR/assets"
SHA=$(sha256sum "$OUT_DIR/main.jsbundle" | awk '{print $1}')

cat << JSON > "$OUT_DIR/ota-manifest.json"
{
  "otaVersion": $OTA_VER,
  "label": "$LABEL",
  "minBinaryVersion": "$MIN_BIN",
  "notesAr": $(python3 -c 'import json,sys; print(json.dumps(sys.argv[1], ensure_ascii=False))' "$NOTES_AR"),
  "notesEn": $(python3 -c 'import json,sys; print(json.dumps(sys.argv[1], ensure_ascii=False))' "$NOTES_EN"),
  "bundleURL": "https://raw.githubusercontent.com/daghimen2002-bit/id-music-updates/main/ota/main.jsbundle",
  "sha256": "$SHA",
  "mandatory": false
}
JSON

git -C "$UPDATES_REPO" add ota/
git -C "$UPDATES_REPO" commit -m "OTA update $LABEL: $NOTES_EN"
git -C "$UPDATES_REPO" -c credential.helper='!gh auth git-credential' push origin main
echo "Published OTA $LABEL (otaVersion=$OTA_VER, minBinaryVersion=$MIN_BIN, sha256: $SHA)"
