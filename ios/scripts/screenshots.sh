#!/usr/bin/env bash
# Visual QA on the iOS Simulator, for CI (.github/workflows/ios.yml) or a Mac:
#   bash ios/scripts/screenshots.sh <path to BolKhata.app> [out dir]
# Boots an iPhone the size of the owner's iPhone 15, installs the app and, with the -BK launch arguments
# (ios/BolKhata/App/LaunchOptions.swift), saves a screenshot of every screen in every language of LANGS, the
# largest standard text size for a few, and bursts of six screenshots 150 ms apart to catch jitter.
# Never fails the build: a screen that cannot be shot is reported as a warning.
set -uo pipefail

APP="${1:?usage: screenshots.sh <BolKhata.app> [out dir]}"
OUT="${2:-screenshots}"
BUNDLE="com.sahilbhalerao.bolkhata"
LANGS="${LANGS:-hi ta ml bn en mr te kn gu pa or}"
SCREENS="${SCREENS:-onboarding home live check customer settings dayend live-rail order menu home-r}"
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT/burst"

# An iPhone 15-sized simulator (6.1", 393 x 852 points) when there is one: the 16 or 17, else the 18, else any iPhone.
UDID="${SIM_UDID:-}"
if [ -z "$UDID" ]; then
  UDID="$(xcrun simctl list devices available -j | node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const all = JSON.parse(s).devices;
      const ver = (k) => (k.split("iOS-")[1] || "0").split("-").map(Number);
      const newer = (a, b) => { const x = ver(a), y = ver(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0); } return 0; };
      const runtimes = Object.keys(all).filter((k) => k.includes("SimRuntime.iOS")).sort(newer);
      const want = ["iPhone 17", "iPhone 16", "iPhone 18", "iPhone 17 Pro", "iPhone 16 Pro", "iPhone 18 Pro", "iPhone 16e", "iPhone 17e"];
      for (const name of want) for (const rt of runtimes) {
        const d = all[rt].find((x) => x.isAvailable && x.name === name);
        if (d) { console.error(`screenshots on ${d.name}, ${rt}`); console.log(d.udid); return; }
      }
      for (const rt of runtimes) {
        const d = all[rt].find((x) => x.isAvailable && /^iPhone/.test(x.name));
        if (d) { console.error(`screenshots on ${d.name}, ${rt} (no 6.1-inch iPhone)`); console.log(d.udid); return; }
      }
      process.exit(1);
    });')" || { echo "::warning::no iPhone simulator for screenshots"; exit 0; }
fi

xcrun simctl boot "$UDID" >/dev/null 2>&1 || true
xcrun simctl bootstatus "$UDID" -b >/dev/null 2>&1 || true
xcrun simctl ui "$UDID" appearance light >/dev/null 2>&1 || true
xcrun simctl ui "$UDID" content_size large >/dev/null 2>&1 || true
xcrun simctl status_bar "$UDID" override --time "9:41" --batteryState charged --batteryLevel 100 --cellularMode active --cellularBars 4 --wifiBars 3 >/dev/null 2>&1 || true
xcrun simctl install "$UDID" "$APP" || { echo "::warning::could not install $APP"; exit 0; }
xcrun simctl list devices | grep "$UDID" || true

launch() { # args...
  xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
  xcrun simctl launch "$UDID" "$BUNDLE" "$@" >/dev/null
}

snap() { # file
  xcrun simctl io "$UDID" screenshot --type=png "$1" >/dev/null 2>&1 || echo "::warning::screenshot failed: $1"
}

shot() { # name, seconds to settle, launch args...
  local name="$1" wait="$2"; shift 2
  if launch "$@"; then sleep "$wait"; snap "$OUT/$name.png"; else echo "::warning::launch failed: $name"; fi
}

args_for() { # screen lang
  case "$1" in
    onboarding) echo "-BKReset 1 -BKLang $2 -BKScreen onboarding" ;;
    onboarding-shop) echo "-BKReset 1 -BKLang $2 -BKScreen onboarding -BKStep shop" ;;
    onboarding-done) echo "-BKReset 1 -BKLang $2 -BKScreen onboarding -BKStep done" ;;
    reply) echo "-BKReset 1 -BKDemo kirana -BKLang $2 -BKScreen home -BKReply 1" ;;
    settings-connect) echo "-BKReset 1 -BKDemo kirana -BKLang $2 -BKScreen settings -BKScroll connect" ;;
    ticket) echo "-BKReset 1 -BKDemo kirana -BKLang $2 -BKScreen home -BKTicket 1" ;;
    # restaurant mode: today's orders on home, a spoken order on the live stage, its ticket with a vague-ask card, the menu
    home-r) echo "-BKReset 1 -BKDemo restaurant -BKLang $2 -BKScreen home" ;;
    live-order|order|menu) echo "-BKReset 1 -BKDemo restaurant -BKLang $2 -BKScreen $1" ;;
    *) echo "-BKReset 1 -BKDemo kirana -BKLang $2 -BKScreen $1" ;;
  esac
}

# The first launch also warms up the app (JavaScriptCore, SwiftData), so it settles longer.
# shellcheck disable=SC2046
shot warmup 8 $(args_for home en)
rm -f "$OUT/warmup.png"

for l in $LANGS; do
  for s in $SCREENS onboarding-shop onboarding-done reply settings-connect ticket; do
    # the live stage streams its sentence in a word at a time: give it the time to finish
    wait=4; case "$s" in live|live-rail) wait=7 ;; order) wait=5 ;; esac
    # shellcheck disable=SC2046
    shot "$s-$l" "$wait" $(args_for "$s" "$l")
  done
done

# Mid-sentence on the live stage: only what was understood so far (or a calm waveform), never the words themselves.
for l in hi ta; do
  # shellcheck disable=SC2046
  shot "live-mid-$l" 3.6 $(args_for live "$l")
done

# The language probe unsure (Bengali at 0.6) while Hindi is spoken: the language being confirmed shows, quietly.
for l in hi en; do
  # shellcheck disable=SC2046
  shot "live-lang-$l" 8 $(args_for live-lang "$l")
done

# v7/v8, the counter's two halves (docs/CONTRACTS-v8.md): idle (totals and the greeting on top, the speak cue below),
# mid-sentence (the understanding and chips on top, only a quiet "listening" below), the card waiting for "haan" or a
# tap (nothing is saved), the card with a second deal put aside above it, and the answer to a question in the top half.
for l in hi ta en; do
  for s in home mid card waiting answer; do
    wait=4; [ "$s" = mid ] && wait=5
    # shellcheck disable=SC2046
    shot "split-$s-$l" "$wait" $(args_for "$s" "$l")
  done
done

# A spoken order on the live stage (restaurant demo): dishes on the rail and the ticket.
for l in hi ta ml en; do
  # shellcheck disable=SC2046
  shot "live-order-$l" 7 $(args_for live-order "$l")
done

# The largest standard text size (the last stop of the slider in Settings > Display & Brightness > Text Size).
xcrun simctl ui "$UDID" content_size extra-extra-extra-large >/dev/null 2>&1 || true
for l in hi ta; do
  for s in home check onboarding live-rail order mid card answer; do
    wait=4; [ "$s" = live-rail ] && wait=7; [ "$s" = mid ] && wait=5
    # shellcheck disable=SC2046
    shot "xxxl-$s-$l" "$wait" $(args_for "$s" "$l")
  done
done
xcrun simctl ui "$UDID" content_size large >/dev/null 2>&1 || true

# Bursts: six screenshots 150 ms apart. Apart from the animated greeting (and, on the live stage, the words coming
# in and the goods travelling), nothing should move between them.
burst() { # name, seconds before the first, launch args...
  local name="$1" wait="$2"; shift 2
  launch "$@" || { echo "::warning::launch failed: $name"; return; }
  sleep "$wait"
  for i in 1 2 3 4 5 6; do
    snap "$OUT/burst/$name-$i.png" &
    sleep 0.15
  done
  wait
}
# shellcheck disable=SC2046
burst home-hi 4 $(args_for home hi)
# shellcheck disable=SC2046
burst onboarding-hi 4 $(args_for onboarding hi)
# shellcheck disable=SC2046
burst onboarding-ta 4 $(args_for onboarding ta)
# shellcheck disable=SC2046
burst live-ta 3 $(args_for live ta)
# shellcheck disable=SC2046
burst check-ml 4 $(args_for check ml)
# The rail and the ticket while the last words come in: chips may fade in, nothing may jump.
# shellcheck disable=SC2046
burst live-rail-hi 4 $(args_for live-rail hi)
# shellcheck disable=SC2046
burst live-order-ta 4 $(args_for live-order ta)
# The two halves while the sentence comes in, and the card with its ring: nothing may jump between frames.
# shellcheck disable=SC2046
burst split-mid-hi 3 $(args_for mid hi)
# shellcheck disable=SC2046
burst split-card-ta 4 $(args_for card ta)

xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1 || true

# Where consecutive burst frames differ, in points (ios/scripts/shotdiff.swift).
if xcrun swiftc -O -o "$OUT/shotdiff" "$HERE/shotdiff.swift" >/dev/null 2>&1; then
  for name in home-hi onboarding-hi onboarding-ta live-ta check-ml live-rail-hi live-order-ta split-mid-hi split-card-ta; do
    files=()
    for i in 1 2 3 4 5 6; do [ -f "$OUT/burst/$name-$i.png" ] && files+=("$OUT/burst/$name-$i.png"); done
    [ "${#files[@]}" -ge 2 ] && { echo "== $name"; "$OUT/shotdiff" "${files[@]}"; }
  done | tee "$OUT/burst/diff.txt"
  rm -f "$OUT/shotdiff"
else
  echo "::warning::shotdiff.swift did not compile"
fi

echo "$(find "$OUT" -name '*.png' | wc -l | tr -d ' ') screenshots in $OUT"
exit 0
