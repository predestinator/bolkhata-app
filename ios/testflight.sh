#!/usr/bin/env bash
# Archive BolKhata and upload it to TestFlight with an App Store Connect API key. Used by
# .github/workflows/testflight.yml and runnable on a Mac:
#
#   APPLE_TEAM_ID=ABCDE12345 ASC_KEY_ID=XXXXXXXXXX ASC_ISSUER_ID=uuid ASC_KEY_PATH=~/AuthKey_XXXXXXXXXX.p8 \
#   BUILD_NUMBER=42 bash ios/testflight.sh
#
# On a Mac whose Xcode is signed in to the paid team, the API key is optional: APPLE_TEAM_ID=ABCDE12345 bash ios/testflight.sh
# signs and uploads with Xcode's account.
#
# Needs: Xcode, XcodeGen, Node (for the engine bundle), the paid Apple Developer team, an App Store Connect
# app record for com.sahilbhalerao.bolkhata, and an API key with the App Manager role (docs/OPS.md).
set -euo pipefail

fail() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }
say() { printf '\033[1m==>\033[0m %s\n' "$*"; }

IOS="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$IOS")"
BUILD="$IOS/build/testflight"

[[ -n "${APPLE_TEAM_ID:-}" ]] || fail "APPLE_TEAM_ID is not set (see the header of this script and docs/OPS.md)."
if [[ -n "${ASC_KEY_ID:-}${ASC_ISSUER_ID:-}${ASC_KEY_PATH:-}" ]]; then
  for v in ASC_KEY_ID ASC_ISSUER_ID ASC_KEY_PATH; do [[ -n "${!v:-}" ]] || fail "$v is not set (all three API key values or none)."; done
  [[ -f "$ASC_KEY_PATH" ]] || fail "API key file not found: $ASC_KEY_PATH"
  USE_KEY=1
else
  [[ "$(uname -s)" == "Darwin" ]] || fail "without an App Store Connect API key this must run on a Mac with Xcode signed in to the team."
  USE_KEY=0
fi
[[ "$APPLE_TEAM_ID" =~ ^[A-Z0-9]{10}$ ]] || fail "APPLE_TEAM_ID must be the 10-character team ID."
BUILD_NUMBER="${BUILD_NUMBER:-$(date -u +%Y%m%d%H%M)}"
[[ "$BUILD_NUMBER" =~ ^[0-9]+$ ]] || fail "BUILD_NUMBER must be digits."

if [[ "$USE_KEY" == 1 ]]; then
  AUTH=(-allowProvisioningUpdates -authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
else
  AUTH=(-allowProvisioningUpdates) # Xcode > Settings > Accounts signs and uploads
fi

say "Bundling the language engine"
node "$ROOT/scripts/bundle-engine.mjs"

say "Generating the Xcode project"
command -v xcodegen >/dev/null || fail "XcodeGen is missing: brew install xcodegen"
(cd "$IOS" && xcodegen generate --quiet)

rm -rf "$BUILD" && mkdir -p "$BUILD"
say "Archiving build $BUILD_NUMBER for team $APPLE_TEAM_ID"
xcodebuild -project "$IOS/BolKhata.xcodeproj" -scheme BolKhata -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$BUILD/BolKhata.xcarchive" \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID" CODE_SIGN_STYLE=Automatic CURRENT_PROJECT_VERSION="$BUILD_NUMBER" \
  "${AUTH[@]}" archive 2>&1 | tee "$BUILD/archive.log" | grep -E 'error:|warning: .*sign|ARCHIVE (SUCCEEDED|FAILED)' || true
grep -q 'ARCHIVE SUCCEEDED' "$BUILD/archive.log" || fail "archive failed; full log: $BUILD/archive.log"

say "Exporting and uploading to App Store Connect"
xcodebuild -exportArchive -archivePath "$BUILD/BolKhata.xcarchive" -exportPath "$BUILD/export" \
  -exportOptionsPlist "$IOS/ExportOptions-testflight.plist" "${AUTH[@]}" 2>&1 | tee "$BUILD/export.log" \
  | grep -E 'error:|Upload succeeded|EXPORT (SUCCEEDED|FAILED)|Uploaded' || true
if ! grep -qE 'EXPORT SUCCEEDED|Upload succeeded' "$BUILD/export.log"; then
  grep -q "No suitable application records" "$BUILD/export.log" && fail "App Store Connect has no app for com.sahilbhalerao.bolkhata yet: create it (Apps > New app, that bundle ID), then run this again."
  fail "export/upload failed; full log: $BUILD/export.log"
fi

say "Uploaded build $BUILD_NUMBER. It appears in App Store Connect > TestFlight after processing (usually 5-30 minutes)."
