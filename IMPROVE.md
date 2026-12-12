# Improvement backlog

The owner asked for BolKhata to keep improving live through 12 and 13 December 2026. Each improvement pass takes the top open item
that fits in about 45 minutes, ships it with tests, and moves it to Done with the date. Highest value first.

## Open

| # | Item | Why | Blocked on |
|---|---|---|---|
| 3 | Wispr Flow: set `WISPR_API_KEY` as a fly secret; check `hi` and `mr` with real audio; try `client_ws` streaming for long sentences | Better accuracy on final words | Owner's Wispr key |
| 4 | Install the native app on the owner's iPhone (`bash ios/install.sh` on the Mac, or TestFlight) | The owner tests on device | The Mac with the iPhone plugged in |
| 5 | iPhone Safari pass on the PWA: audio unlock, switch haptic, mic permission prompt, safe areas, home-screen install | Real-device behaviour differs from headless Chrome | |
| 8 | Native speaker check of the 16 greetings (Tamil, Telugu, Kannada, Odia, Malayalam, Bengali, Punjabi, Urdu flagged) | Wrong wording in someone's own language breaks trust | A reviewer |
| 9 | Morph greeting performance on a low-end Android phone (target 45 fps or drop to crossfade) | Most shop phones are cheap | |
| 14 | A touch way into the day end (web and iOS), for owners who do not know the phrase | Voice-only features stay hidden | |
| 15 | Reminder pays through an https link (a small pay page on fly that opens the UPI app) instead of a raw `upi://` string, which WhatsApp does not make tappable | The customer can pay in one tap | |
| 16 | iOS: clear the face cache on backup restore and on erase | A restored book can show stale faces | |

## Done

| Date | Item |
|---|---|
| 12 Dec 2026 | iOS day-end receipt (voice: "aaj ka hisaab band karo"), customer photo saved through the model with cache refresh, shop phone in profile, Settings, onboarding and backups (iOS CI: BUILD SUCCEEDED, 22 Swift tests) |
| 12 Dec 2026 | Reminders signed by the owner: last line "— name, 98765 43210" on web and iOS (105 unit tests, e2e checks sheet and WhatsApp text) |
| 12 Dec 2026 | Day-end ticket: "aaj ka hisaab band karo" / "dukaan band" / "close the day" prints and speaks today's receipt (100 unit tests, 19-group e2e) |
| 12 Dec 2026 | README and PITCH for v4; GitHub Actions on Node 24 versions (checkout, setup-node, upload-artifact v5) |
| 12 Dec 2026 | Live at https://bolkhata-app.fly.dev (Singapore; Mumbai takes no new machines). `FLY_API_TOKEN` in the repo: pushes to main deploy after tests |
| 12 Dec 2026 | iOS CI green on the first build: Xcode 27.2, Swift 6.4.2, BUILD SUCCEEDED, 17 Swift tests passed on the simulator |
| 12 Dec 2026 | Ticket-machine web UX, letter-morph greeting, voice onboarding, punch sounds and haptics, warm palette (88 unit tests, 18-group e2e) |
| 12 Dec 2026 | Wispr client-token minting on the server; speech client talks to Wispr directly with short-lived tokens |
| 12 Dec 2026 | Native iOS app written (SwiftUI, SpeechAnalyzer, Foundation Models, Core Haptics, shared JS engine); private repo `Mayaverse-dev/bolkhata-app`; web CI green |
