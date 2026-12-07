#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IOS_DIR="$ROOT_DIR/ios/App"
ARCHIVE_PATH="$ROOT_DIR/build/ios/Partads.xcarchive"
EXPORT_DIR="$ROOT_DIR/build/ios/export"
EXPORT_OPTIONS_PATH="${EXPORT_OPTIONS_PATH:-$ROOT_DIR/ios/exportOptions.plist}"

SCHEME="${IOS_SCHEME:-App}"
CONFIGURATION="${IOS_CONFIGURATION:-Release}"
WORKSPACE_PATH="$IOS_DIR/App.xcworkspace"
IOS_TEAM_ID="${IOS_TEAM_ID:-}"
ALLOW_PROVISIONING_UPDATES="${IOS_ALLOW_PROVISIONING_UPDATES:-1}"

if [[ ! -d "$IOS_DIR" ]]; then
  echo "Folder iOS belum ada. Jalankan: npm run ios:add"
  exit 1
fi

if [[ ! -d "$WORKSPACE_PATH" ]]; then
  echo "Workspace iOS tidak ditemukan: $WORKSPACE_PATH"
  exit 1
fi

if [[ ! -f "$EXPORT_OPTIONS_PATH" ]]; then
  cat <<EOF
Export options belum ada: $EXPORT_OPTIONS_PATH
Buat dulu file export options, atau salin dari template:
  cp ios/exportOptions.example.plist ios/exportOptions.plist
EOF
  exit 1
fi

if grep -q "GANTI_TEAM_ID_ANDA" "$EXPORT_OPTIONS_PATH" && [[ -z "$IOS_TEAM_ID" ]]; then
  cat <<EOF
teamID pada export options masih placeholder.
Silakan lakukan salah satu:
1) Edit $EXPORT_OPTIONS_PATH lalu ganti teamID, atau
2) Jalankan dengan env var IOS_TEAM_ID, contoh:
   IOS_TEAM_ID=ABCDE12345 npm run ios:build-ipa
EOF
  exit 1
fi

if [[ -n "$IOS_TEAM_ID" ]]; then
  tmp_export_options="$ROOT_DIR/build/ios/exportOptions.effective.plist"
  mkdir -p "$ROOT_DIR/build/ios"
  sed "s/GANTI_TEAM_ID_ANDA/$IOS_TEAM_ID/g" "$EXPORT_OPTIONS_PATH" > "$tmp_export_options"
  EXPORT_OPTIONS_PATH="$tmp_export_options"
fi

mkdir -p "$ROOT_DIR/build/ios"
rm -rf "$ARCHIVE_PATH" "$EXPORT_DIR"

echo "[1/3] Sinkronisasi aset web ke iOS..."
npm --prefix "$ROOT_DIR" run -s ios:sync

echo "[2/3] Archive aplikasi iOS..."
xcode_archive_cmd=(
  xcodebuild
  -workspace "$WORKSPACE_PATH"
  -scheme "$SCHEME"
  -configuration "$CONFIGURATION"
  -archivePath "$ARCHIVE_PATH"
  -destination 'generic/platform=iOS'
  archive
)

if [[ -n "$IOS_TEAM_ID" ]]; then
  xcode_archive_cmd+=(DEVELOPMENT_TEAM="$IOS_TEAM_ID")
fi

if [[ "$ALLOW_PROVISIONING_UPDATES" == "1" ]]; then
  xcode_archive_cmd+=(-allowProvisioningUpdates)
fi

"${xcode_archive_cmd[@]}"

echo "[3/3] Export ke IPA..."
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE_PATH" \
  -exportPath "$EXPORT_DIR" \
  -exportOptionsPlist "$EXPORT_OPTIONS_PATH"

echo "Selesai. File IPA ada di: $EXPORT_DIR"
