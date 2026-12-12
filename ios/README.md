# BolKhata for iPhone

The native iOS app: SwiftUI, Swift 6, iOS 26 or newer. The whole screen is one button: tap, say the entry, check it, tap the save half. Parsing is the web app's own engine (`src/`) running in JavaScriptCore, so a sentence means the same thing on both.

## Install on your iPhone (about 2 minutes)

| Step | Do this |
|---|---|
| 1 | On the Mac: Xcode that supports your iPhone's iOS (for a beta iOS, the matching Xcode beta). Open it once. |
| 2 | Xcode > Settings > Accounts: sign in with your Apple ID (a free account works). |
| 3 | iPhone: connect by cable, unlock, tap Trust. Settings > Privacy & Security > Developer Mode: on (it restarts). |
| 4 | In this repo: `bash ios/install.sh` |
| 5 | First time only, if iOS says the developer is untrusted: iPhone Settings > General > VPN & Device Management > your Apple ID > Trust. |

`install.sh` installs XcodeGen with Homebrew if needed, bundles the engine (`node scripts/bundle-engine.mjs`, skipped if Node is missing), generates `ios/BolKhata.xcodeproj`, builds for the connected iPhone with automatic signing, installs with `devicectl` and launches the app.

| Variable | Use |
|---|---|
| `DEVELOPMENT_TEAM=ABCDE12345` | Your 10-character Team ID. If unset, the script reads it from Xcode's signed-in accounts, or asks. |
| `DEVICE="Sahil's iPhone"` | Pick a device by name or UDID when more than one is connected. |
| `CONFIGURATION=Debug` | Build Debug instead of Release. |

To work in Xcode instead: `cd ios && xcodegen generate && open BolKhata.xcodeproj`, pick your team under Signing & Capabilities, press Run.

## What is where

| Path | What |
|---|---|
| `project.yml` | XcodeGen spec (app + unit tests). The `.xcodeproj` is generated, not committed. |
| `BolKhata/Engine/` | `Engine`: JavaScriptCore wrapper around `Resources/engine.js` with typed `Codable` results. |
| `BolKhata/Speech/` | `SpeechAnalyzer` + `SpeechTranscriber` / `DictationTranscriber` with live volatile text; `SFSpeechRecognizer` fallback; replies via `AVSpeechSynthesizer`. |
| `BolKhata/Intelligence/` | Foundation Models fallback for sentences the engine can't read; it rewrites them into command form for the engine. |
| `BolKhata/Feel/` | Core Haptics "katta-katta" punch and tick; punch, tick, chime and thud synthesized with `AVAudioEngine`. |
| `BolKhata/Data/` | SwiftData models (customers 1–999, entries, shop profile), demo seed on request, backups in the web app's JSON shape. |
| `BolKhata/UI/` | Counter, live stage, confirm halves, printed ticket, faces, ledger, calendar, settings, voice onboarding, morph greeting. |
| `BolKhataTests/` | Swift Testing: the engine in JavaScriptCore, backups, onboarding parsing, AI command form. |
| `scripts/make-icon.mjs` | Makes the 1024 px app icon from `icons/icon-512.png`. |

## CI

`.github/workflows/ios.yml` runs on GitHub's `xcode-27` image: selects the newest Xcode, bundles and verifies the engine, generates the project, builds for the iOS Simulator without signing, and runs the unit tests on the newest iPhone simulator.
