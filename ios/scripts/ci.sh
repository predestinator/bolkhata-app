#!/usr/bin/env bash
# The iOS checks, run on a Mac instead of hosted CI: engine bundle, project generation, simulator build, unit tests,
# and (with --screenshots) every screen in every language. Then install on the iPhone with ios/install.sh.
#
#   bash ios/scripts/ci.sh                 build + unit tests (about 5 minutes)
#   bash ios/scripts/ci.sh --screenshots   ... plus simulator screenshots into ios/build/screenshots
set -euo pipefail

fail() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }
say() { printf '\033[1m==>\033[0m %s\n' "$*"; }

IOS="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(dirname "$IOS")"
OUT="$IOS/build/ci"
SHOTS=0; [[ "${1:-}" == "--screenshots" ]] && SHOTS=1
[[ "$(uname -s)" == "Darwin" ]] || fail "run this on a Mac."
command -v xcodebuild >/dev/null || fail "Xcode is not installed."
command -v node >/dev/null || fail "Node.js is needed for the engine bundle."
command -v xcodegen >/dev/null || fail "XcodeGen is missing: brew install xcodegen"
mkdir -p "$OUT"

say "Engine bundle"
node "$ROOT/scripts/bundle-engine.mjs" --check || fail "ios/BolKhata/Resources/engine.js is stale: run node scripts/bundle-engine.mjs"

say "App icon and project"
node "$IOS/scripts/make-icon.mjs"
(cd "$IOS" && xcodegen generate --quiet)

say "Build for the iOS Simulator"
xcodebuild build -project "$IOS/BolKhata.xcodeproj" -scheme BolKhata -configuration Debug \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$OUT/dd" CODE_SIGNING_ALLOWED=NO \
  > "$OUT/build.log" 2>&1 || true
grep -E 'error:|warning:' "$OUT/build.log" | head -40 || true
grep -q 'BUILD SUCCEEDED' "$OUT/build.log" || fail "build failed; full log: $OUT/build.log"

say "Pick a simulator"
UDID="${SIM_UDID:-}"
[[ -n "$UDID" ]] || UDID="$(xcrun simctl list devices available -j | node -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const all = JSON.parse(s).devices;
    const ver = (k) => (k.split("iOS-")[1] || "0").split("-").map(Number);
    const cmp = (a, b) => { const x = ver(a), y = ver(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0); } return 0; };
    const rts = Object.keys(all).filter((k) => k.includes("SimRuntime.iOS")).sort(cmp);
    const isPhone = (x) => x.isAvailable && (/iPhone/.test(x.deviceTypeIdentifier || "") || /^iPhone/.test(x.name));
    for (const pick of [(x) => isPhone(x) && /BolKhata/i.test(x.name), isPhone]) {
      for (const rt of rts) { const d = all[rt].find(pick); if (d) { console.error(`${d.name} on ${rt}`); console.log(d.udid); return; } }
    }
    process.exit(1);
  });')" || fail "no iPhone simulator available (Xcode > Settings > Components)."

say "Unit tests"
xcodebuild test -project "$IOS/BolKhata.xcodeproj" -scheme BolKhata -configuration Debug \
  -destination "id=$UDID" -derivedDataPath "$OUT/dd" CODE_SIGNING_ALLOWED=NO > "$OUT/test.log" 2>&1 || true
grep -E 'error:|✘|Test run with|TEST (SUCCEEDED|FAILED)' "$OUT/test.log" | tail -20 || true
grep -q 'TEST SUCCEEDED' "$OUT/test.log" || fail "unit tests failed; full log: $OUT/test.log"

if [[ "$SHOTS" == 1 ]]; then
  say "Screenshots"
  bash "$IOS/scripts/screenshots.sh" "$OUT/dd/Build/Products/Debug-iphonesimulator/BolKhata.app" "$IOS/build/screenshots"
  say "Screenshots in $IOS/build/screenshots"
fi
say "iOS checks passed. Install with: DEVICE=<udid> bash ios/install.sh"
