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
| `BolKhata/Speech/` | `SpeechAnalyzer` + `SpeechTranscriber` / `DictationTranscriber` with live volatile text; `SFSpeechRecognizer` fallback. When online, each sentence is also recorded (16 kHz WAV, 28 s cap) for AI listening, which can switch the app language. Replies: AI voice (cached in Caches/tts), else a premium/enhanced iPhone voice, else text only. |
| `BolKhata/Net/` | `Server`: `/api/config`, `/api/tts`, `/api/listen` on `https://bolkhata-app.fly.dev` (Info.plist `BKServerURL` overrides, https only); `NetworkMonitor`. |
| `BolKhata/Intelligence/` | Foundation Models fallback for sentences the engine can't read; it rewrites them into command form for the engine. |
| `BolKhata/Feel/` | Core Haptics "katta-katta" punch and tick; punch, tick, chime and thud synthesized with `AVAudioEngine`. |
| `BolKhata/Data/` | SwiftData models (customers 1–999, entries, shop profile), demo seed on request, backups in the web app's JSON shape. |
| `BolKhata/UI/Strings/` | Every label in 11 languages (hi bn mr te ta gu kn or ml pa en), one file each; tests check every key. |
| `BolKhata/UI/` | Counter, live stage, confirm halves, printed ticket, faces, ledger, calendar, settings, voice onboarding, morph greeting. |
| `BolKhataTests/` | Swift Testing: the engine in JavaScriptCore, backups, onboarding parsing, AI command form, languages and strings, voice choice, language switching, WAV and multipart. |
| `scripts/make-icon.mjs` | Makes the 1024 px app icon from `icons/icon-512.png`. |

## CI

`.github/workflows/ios.yml` runs on GitHub's `xcode-27` image: selects the newest Xcode, bundles and verifies the engine, generates the project, builds for the iOS Simulator without signing, and runs the unit tests on the newest iPhone simulator.

Then `ios/scripts/screenshots.sh` boots a 6.1-inch iPhone simulator (the size of an iPhone 15) and saves screenshots for review, uploaded as the `ios-screenshots` artifact: every screen in every language, the largest standard text size for Hindi and Tamil, and bursts of six frames 150 ms apart whose differences `ios/scripts/shotdiff.swift` writes to `burst/diff.txt` (only the greeting and the words coming in should move). Download them with `gh run download <run id> -n ios-screenshots -D ios/qa-shots` (ignored by git).

The app takes these launch arguments for it (`App/LaunchOptions.swift`); without them it starts as usual.

| Argument | Effect |
|---|---|
| `-BKScreen onboarding\|home\|live\|check\|customer\|settings\|dayend` | Opens on that screen. `live` streams a sample sentence onto the live stage, `check` shows it on the card waiting for "yes"; neither opens the microphone. Nothing is spoken aloud. |
| `-BKLang <code>` | The app's language and the default language (`hi`, `ta`, `od-IN` ...). |
| `-BKDemo kirana` | Replaces the book with the demo shop. |
| `-BKReset 1` | Start fresh first: book, shop details and settings erased. |
| `-BKStep shop\|owner\|upi\|done` | Set-up opens on that question. |
| `-BKReply 1` | Shows a reply as after a save. |
| `-BKTicket 1` | Prints the ticket of the sample deal (nothing is written to the book). |
| `-BKScroll connect` | Scrolls Settings down to Connect. |
