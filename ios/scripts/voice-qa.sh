#!/usr/bin/env bash
# Spoken QA in the iOS Simulator, the same script every iteration (about 5 minutes): the Mac speaks sentences with its
# own voices into the simulator's microphone and screenshots each step.
#
#   bash ios/scripts/voice-qa.sh                # uses the app built by ios/scripts/ci.sh
#   bash ios/scripts/voice-qa.sh path/to/BolKhata.app
#
# Output: ios/build/voice-qa/<time>/NN-step.png and steps.txt. The Mac's speakers must be on and audible to its mic.
set -euo pipefail

IOS="$(cd "$(dirname "$0")/.." && pwd)"
APP="${1:-$IOS/build/ci/dd/Build/Products/Debug-iphonesimulator/BolKhata.app}"
BUNDLE="com.sahilbhalerao.bolkhata"
OUT="$IOS/build/voice-qa/$(date +%H%M%S)"
mkdir -p "$OUT"
[[ -d "$APP" ]] || { echo "error: no app at $APP (run bash ios/scripts/ci.sh first)" >&2; exit 1; }

# SIM_UDID picks the simulator; otherwise one named like "BolKhata", then any iPhone (never another project's by accident).
UDID="${SIM_UDID:-}"
[[ -n "$UDID" ]] || UDID="$(xcrun simctl list devices available -j | node -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const all = JSON.parse(s).devices;
    const rts = Object.keys(all).filter((k) => k.includes("SimRuntime.iOS")).sort().reverse();
    const isPhone = (x) => x.isAvailable && (/iPhone/.test(x.deviceTypeIdentifier || "") || /^iPhone/.test(x.name));
    for (const pick of [(x) => isPhone(x) && /BolKhata/i.test(x.name), isPhone]) {
      for (const rt of rts) { const d = all[rt].find(pick); if (d) { console.log(d.udid); return; } }
    }
    process.exit(1);
  });')"
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b >/dev/null
xcrun simctl privacy "$UDID" grant microphone "$BUNDLE" 2>/dev/null || true
xcrun simctl privacy "$UDID" grant speech-recognition "$BUNDLE" 2>/dev/null || true
xcrun simctl install "$UDID" "$APP"

n=0
shot() { n=$((n + 1)); local f; f="$(printf '%s/%02d-%s.png' "$OUT" "$n" "$1")"; xcrun simctl io "$UDID" screenshot "$f" >/dev/null 2>&1; echo "$(printf '%02d' "$n") $1: $2" >> "$OUT/steps.txt"; }
# HOLD=1 (default): each line is said while the talk button is held (Darwin notifications, Debug builds: App/TestHooks.swift).
HOLD="${HOLD:-1}"
press() { [[ "$HOLD" == 1 ]] && xcrun simctl spawn "$UDID" notifyutil -p "com.sahilbhalerao.bolkhata.hold.$1" >/dev/null 2>&1; true; }
# INJECT=1 (default): the line is synthesised to a 16 kHz WAV and played straight into the app's stream as a held
# sentence (Debug builds, App/TestHooks.swift), so the room around the Mac is not heard. INJECT=0: spoken aloud.
INJECT="${INJECT:-1}"
inject() { # voice text
  local tmp; tmp="$(mktemp -d)"
  say -v "$1" -o "$tmp/l.aiff" "$2" && afconvert -f WAVE -d LEI16@16000 -c 1 "$tmp/l.aiff" "$tmp/l.wav" >/dev/null 2>&1
  local docs; docs="$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)/Documents"
  mkdir -p "$docs" && cp "$tmp/l.wav" "$docs/inject.wav"
  local secs; secs=$(( $(stat -f%z "$tmp/l.wav") / 32000 + 3 ))
  xcrun simctl spawn "$UDID" notifyutil -p com.sahilbhalerao.bolkhata.inject >/dev/null 2>&1
  sleep "$secs"; rm -rf "$tmp"
}
hi() { if [[ "$INJECT" == 1 && "$HOLD" == 1 ]]; then inject Lekha "$1"; else press start; sleep 0.3; say -v Lekha "$1"; sleep 0.4; press end; fi; }
en() { if [[ "$INJECT" == 1 && "$HOLD" == 1 ]]; then inject Samantha "$1"; else press start; sleep 0.3; say -v Samantha "$1"; sleep 0.4; press end; fi; }
step() { local name="$1" lang="$2" text="$3" wait="${4:-3}"; if [[ "$lang" == hi ]]; then hi "$text"; else en "$text"; fi; sleep 0.8; shot "$name-mid" "$text"; sleep "$wait"; shot "$name" "$text"; }

xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
sleep 1  # let the old process exit, so the launch arguments reach a fresh app
xcrun simctl launch "$UDID" "$BUNDLE" -BKReset 1 -BKDemo kirana >/dev/null
sleep 4; shot launch "demo book, home"

step credit-full   hi "रमेश को दो किलो चावल एक सौ बीस उधार"
step say-haan      hi "हाँ" 2
step pause-name    hi "रमेश को" 0.5
step pause-rest    hi "दो सौ उधार" 3
step correction    hi "नहीं, ढाई सौ" 3
step haan-2        hi "हाँ" 2
step payment       hi "इमरान ने पाँच सौ दिए" 3
step haan-3        hi "हाँ" 2
step missing-who   hi "एक सौ बीस उधार" 3
step fill-who      hi "मीना" 3
step cancel        hi "नहीं" 2
step english       en "Meena two hundred credit" 3
step question      hi "आज कितनी बिक्री हुई?" 6
step silence-check hi "" 6

xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
sleep 1  # let the old process exit, so the launch arguments reach a fresh app
xcrun simctl launch "$UDID" "$BUNDLE" -BKReset 1 >/dev/null
HOLD=0  # onboarding asks and listens hands-free
sleep 4; shot onboarding "fresh start"
step ob-shop  hi "श्री गणेश किराना" 4
step ob-name  hi "सुनील" 4
step ob-later hi "बाद में" 4

echo "voice QA: $n screenshots in $OUT"
