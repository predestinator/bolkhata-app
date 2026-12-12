#!/usr/bin/env bash
# Builds BolKhata and installs it on the iPhone connected to this Mac.
#
#   ios/install.sh                       uses DEVELOPMENT_TEAM from the environment, or finds/asks for it
#   DEVELOPMENT_TEAM=ABCDE12345 ios/install.sh
#   DEVICE="Sahil's iPhone" ios/install.sh   pick a device by name or UDID when several are connected
#
# Needs: Xcode (a version that supports the iPhone's iOS), signed in to an Apple ID in Xcode > Settings > Accounts,
# the iPhone unlocked, trusted, and in Developer Mode. Installs XcodeGen with Homebrew if it is missing.
set -euo pipefail

say()  { printf '\033[1m==> %s\033[0m\n' "$*"; }
fail() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IOS="$ROOT/ios"
BUILD="$IOS/build"
BUNDLE_ID="com.sahilbhalerao.bolkhata"
CONFIG="${CONFIGURATION:-Release}"

[[ "$(uname -s)" == "Darwin" ]] || fail "run this on a Mac."
command -v xcodebuild >/dev/null || fail "Xcode is not installed. Install it from the App Store or developer.apple.com, open it once, then run this again."
xcode-select -p >/dev/null 2>&1 || fail "no Xcode selected. Run: sudo xcode-select -s /Applications/Xcode.app"
say "$(xcodebuild -version | tr '\n' ' ')"

# --- tools -----------------------------------------------------------------------------------------------------
if ! command -v xcodegen >/dev/null; then
  command -v brew >/dev/null || fail "XcodeGen is missing and Homebrew is not installed. Install Homebrew from https://brew.sh, then run this again."
  say "Installing XcodeGen"
  brew install xcodegen
fi

# --- engine and icon --------------------------------------------------------------------------------------------
if command -v node >/dev/null; then
  say "Bundling the language engine from src/"
  node "$ROOT/scripts/bundle-engine.mjs"
  node "$IOS/scripts/make-icon.mjs"
else
  printf 'note: Node.js not found; using the committed ios/BolKhata/Resources/engine.js (brew install node to rebuild it).\n'
  [[ -f "$IOS/BolKhata/Resources/engine.js" ]] || fail "ios/BolKhata/Resources/engine.js is missing and Node.js is not installed to build it."
fi

say "Generating the Xcode project"
(cd "$IOS" && xcodegen generate --quiet)

# --- device -----------------------------------------------------------------------------------------------------
say "Looking for a connected iPhone"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
DEVJSON="$TMP/devices.json"
xcrun devicectl list devices --quiet --json-output "$DEVJSON" >/dev/null 2>&1 || fail "could not list devices with devicectl (needs Xcode 15 or newer)."

field() { plutil -extract "result.devices.$1.$2" raw -o - "$DEVJSON" 2>/dev/null || true; }
UDID="" NAME="" OSV=""
i=0
while :; do
  id="$(field "$i" identifier)"
  [[ -n "$id" ]] || break
  udid="$(field "$i" hardwareProperties.udid)"
  platform="$(field "$i" hardwareProperties.platform)"
  reality="$(field "$i" hardwareProperties.reality)"
  name="$(field "$i" deviceProperties.name)"
  osv="$(field "$i" deviceProperties.osVersionNumber)"
  tunnel="$(field "$i" connectionProperties.tunnelState)"
  pairing="$(field "$i" connectionProperties.pairingState)"
  i=$((i + 1))
  [[ "$platform" == "iOS" ]] || continue
  [[ -z "$reality" || "$reality" == "physical" ]] || continue   # simulators also report platform iOS
  if [[ -n "${DEVICE:-}" ]]; then
    [[ "$DEVICE" == "$name" || "$DEVICE" == "$udid" || "$DEVICE" == "$id" ]] || continue
  else
    [[ "$pairing" == "paired" && "$tunnel" != "unavailable" ]] || continue
  fi
  UDID="$udid" NAME="$name" OSV="$osv"
  [[ "$tunnel" == "connected" ]] && break
done

if [[ -z "$UDID" ]]; then
  fail "no iPhone found${DEVICE:+ matching \"$DEVICE\"}.
  1. Connect the iPhone with a cable and unlock it.
  2. Tap Trust on the iPhone if it asks.
  3. Turn on Developer Mode: iPhone Settings > Privacy & Security > Developer Mode (it restarts).
  4. Open Xcode > Window > Devices and Simulators once so Xcode prepares the iPhone.
  Then run this again. To see what this Mac can see: xcrun devicectl list devices"
fi
say "Using $NAME (iOS ${OSV:-?}, $UDID)"

# --- signing team -----------------------------------------------------------------------------------------------
TEAM="${DEVELOPMENT_TEAM:-}"
if [[ -z "$TEAM" ]]; then
  TEAMS="$(defaults read com.apple.dt.Xcode IDEProvisioningTeamByIdentifier 2>/dev/null | grep -Eo 'teamID = [A-Z0-9]{10}' | awk '{print $3}' | sort -u || true)"
  [[ -n "$TEAMS" ]] || TEAMS="$(defaults read com.apple.dt.Xcode IDEProvisioningTeams 2>/dev/null | grep -Eo 'teamID = [A-Z0-9]{10}' | awk '{print $3}' | sort -u || true)"
  COUNT="$(printf '%s' "$TEAMS" | grep -c . || true)"
  if [[ "$COUNT" == "1" ]]; then
    TEAM="$TEAMS"
  elif [[ -t 0 ]]; then
    [[ -n "$TEAMS" ]] && printf 'Teams signed in to Xcode:\n%s\n' "$TEAMS"
    read -r -p "Apple Developer Team ID (10 characters, Xcode > Settings > Accounts > your team): " TEAM
  fi
fi
[[ "$TEAM" =~ ^[A-Z0-9]{10}$ ]] || fail "no signing team. Sign in to Xcode > Settings > Accounts with your Apple ID, then run:
  DEVELOPMENT_TEAM=<your 10-character Team ID> ios/install.sh
  The Team ID is shown in Xcode > Settings > Accounts, or at developer.apple.com/account under Membership."
say "Signing with team $TEAM"

# --- build, install, launch -------------------------------------------------------------------------------------
say "Building ($CONFIG) for $NAME"
mkdir -p "$BUILD"; LOG="$BUILD/last-build.log"
filter() { if command -v xcbeautify >/dev/null; then xcbeautify; else grep -E 'error:|BUILD (SUCCEEDED|FAILED)|Signing Identity|Provisioning Profile' || true; fi; }
if ! xcodebuild \
  -project "$IOS/BolKhata.xcodeproj" \
  -scheme BolKhata \
  -configuration "$CONFIG" \
  -destination "id=$UDID" \
  -derivedDataPath "$BUILD" \
  -allowProvisioningUpdates \
  -allowProvisioningDeviceRegistration \
  DEVELOPMENT_TEAM="$TEAM" \
  CODE_SIGN_STYLE=Automatic \
  build 2>&1 | tee "$LOG" | filter; then
  if grep -q 'No Accounts' "$LOG"; then
    fail "Xcode has no Apple ID signed in. Open Xcode > Settings > Accounts, press +, sign in with your Apple ID, then run this again."
  fi
  if grep -qi 'device support\|Developer Disk Image\|is not supported by this' "$LOG"; then
    fail "Xcode needs support files for iOS ${OSV:-on this iPhone}. Open Xcode > Window > Devices and Simulators with the iPhone unlocked and let it finish preparing, then run this again."
  fi
  fail "build failed (errors above). Full log: $LOG. Or open ios/BolKhata.xcodeproj in Xcode and press Run."
fi

APP="$BUILD/Build/Products/$CONFIG-iphoneos/BolKhata.app"
[[ -d "$APP" ]] || fail "built app not found at $APP"

say "Installing on $NAME"
ILOG="$IOS/build/last-install.log"
rc=0
xcrun devicectl device install app --device "$UDID" "$APP" 2>&1 | tee "$ILOG" || rc=$?
if grep -q 'maximum number of installed apps' "$ILOG"; then
  others="$(grep -o '[A-Z0-9]\{10\}\.[A-Za-z0-9.-]*' "$ILOG" | sort -u | sed 's/^/    /')"
  fail "a free Apple ID can keep only 3 of its own apps on an iPhone, and this one is full:
$others
Delete one of them from the iPhone (press and hold its icon > Remove App), or sign with a paid Apple Developer team, then run this again."
fi
[[ $rc -eq 0 ]] || fail "install failed (full log: $ILOG). If the iPhone says the developer is not trusted: Settings > General > VPN & Device Management > trust your Apple ID, then run this again."

say "Launching BolKhata"
xcrun devicectl device process launch --device "$UDID" --terminate-existing "$BUNDLE_ID" >/dev/null \
  || printf 'note: installed, but could not launch it from here. Open BolKhata on the iPhone (unlock it first).\n'
say "Done. BolKhata is on $NAME."
