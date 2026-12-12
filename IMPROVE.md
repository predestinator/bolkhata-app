# Improvement backlog

The owner asked for BolKhata to keep improving live through 12 and 13 December 2026. Each improvement pass takes the top open item
that fits in about 45 minutes, ships it with tests, and moves it to Done with the date. Highest value first.

## Open

| # | Item | Why | Blocked on |
|---|---|---|---|
| 2 | Deploy to fly.io (`bolkhata.fly.dev`, Mumbai), add `FLY_API_TOKEN` to the repo so pushes to main deploy | The owner's phone needs an HTTPS URL | Owner's fly.io sign-in |
| 3 | Wispr Flow: set `WISPR_API_KEY` as a fly secret; check `hi` and `mr` with real audio; try `client_ws` streaming for long sentences | Better accuracy on final words | Owner's Wispr key |
| 4 | Install the native app on the owner's iPhone (`bash ios/install.sh` on the Mac, or TestFlight) | The owner tests on device | The Mac with the iPhone plugged in |
| 5 | iPhone Safari pass on the PWA: audio unlock, switch haptic, mic permission prompt, safe areas, home-screen install | Real-device behaviour differs from headless Chrome | Item 2 |
| 6 | README and PITCH for v4 (one-button counter, halves, tickets, onboarding, iOS app), new screenshots | The docs still describe v3 | |
| 7 | GitHub Actions: move to `actions/checkout@v5` and `setup-node@v5` (Node 20 deprecation warning) | Keep CI clean | |
| 8 | Native speaker check of the 16 greetings (Tamil, Telugu, Kannada, Odia, Malayalam, Bengali, Punjabi, Urdu flagged) | Wrong wording in someone's own language breaks trust | A reviewer |
| 9 | Morph greeting performance on a low-end Android phone (target 45 fps or drop to crossfade) | Most shop phones are cheap | |
| 10 | Onboarding: let the owner say the shop phone and use it as the WhatsApp sender name in reminders | Reminders look personal | |
| 11 | Daily close: "aaj ka hisaab band karo" prints a day-end ticket (credit given, money received, who paid) and speaks it | Fits the ticket-machine idea | |
| 12 | Customer photo from the camera in the native app; share faces between web backup and iOS backup | Faces are how illiterate owners find people | |

## Done

| Date | Item |
|---|---|
| 12 Dec 2026 | iOS CI green on the first build: Xcode 27.2, Swift 6.4.2, BUILD SUCCEEDED, 17 Swift tests passed on the simulator |
| 12 Dec 2026 | Ticket-machine web UX, letter-morph greeting, voice onboarding, punch sounds and haptics, warm palette (88 unit tests, 18-group e2e) |
| 12 Dec 2026 | Wispr client-token minting on the server; speech client talks to Wispr directly with short-lived tokens |
| 12 Dec 2026 | Native iOS app written (SwiftUI, SpeechAnalyzer, Foundation Models, Core Haptics, shared JS engine); private repo `Mayaverse-dev/bolkhata-app`; web CI green |
