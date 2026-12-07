#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT_FILE="$ROOT_DIR/ios/App/App.xcodeproj/project.pbxproj"
PROFILE_DIR="$HOME/Library/MobileDevice/Provisioning Profiles"

if [[ ! -f "$PROJECT_FILE" ]]; then
  echo "Proyek iOS belum ada. Jalankan: npm run ios:add"
  exit 1
fi

bundle_id="$(grep -Eo 'PRODUCT_BUNDLE_IDENTIFIER = [^;]+' "$PROJECT_FILE" | head -n1 | sed 's/PRODUCT_BUNDLE_IDENTIFIER = //')"
team_in_project="$(grep -Eo 'DEVELOPMENT_TEAM = [^;]+' "$PROJECT_FILE" | head -n1 | sed 's/DEVELOPMENT_TEAM = //' || true)"

echo "Bundle ID proyek : ${bundle_id:-<tidak terbaca>}"
echo "Team di proyek   : ${team_in_project:-<belum diset>}"
echo

echo "== Code signing identities (Keychain) =="
security find-identity -v -p codesigning || true
echo

if [[ ! -d "$PROFILE_DIR" ]]; then
  echo "Folder provisioning profiles belum ada: $PROFILE_DIR"
  exit 0
fi

echo "== Provisioning profiles terpasang =="
found=0
for profile in "$PROFILE_DIR"/*.mobileprovision; do
  [[ -e "$profile" ]] || continue
  found=1
  name="$(security cms -D -i "$profile" | plutil -extract Name raw -o - - 2>/dev/null || echo '-')"
  team="$(security cms -D -i "$profile" | plutil -extract TeamIdentifier.0 raw -o - - 2>/dev/null || echo '-')"
  appid="$(security cms -D -i "$profile" | plutil -extract Entitlements.application-identifier raw -o - - 2>/dev/null || echo '-')"
  task_allow="$(security cms -D -i "$profile" | plutil -extract Entitlements.get-task-allow raw -o - - 2>/dev/null || echo '-')"
  echo "- $(basename "$profile")"
  echo "  Name     : $name"
  echo "  Team     : $team"
  echo "  App ID   : $appid"
  echo "  Dev Mode : $task_allow"

done

if [[ "$found" -eq 0 ]]; then
  echo "Tidak ada provisioning profile terpasang."
fi

echo
cat <<'EOF'
Jika build gagal dengan "No account for team" atau "No profiles found", lakukan ini:
1) Xcode -> Settings -> Accounts: login Apple ID Developer yang benar.
2) Buka ios/App/App.xcworkspace di Xcode.
3) Target App -> Signing & Capabilities:
   - pilih Team yang benar
   - pastikan Bundle Identifier unik dan valid
   - aktifkan Automatically manage signing
4) Build sekali dari Xcode agar profile dibuat otomatis.
5) Kembali ke terminal: npm run ios:build-ipa
EOF
