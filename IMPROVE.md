# Improvement backlog

The owner asked for BolKhata to keep improving live through 12 and 13 December 2026. Each improvement pass takes the top open item
that fits in about 45 minutes, ships it with tests, and moves it to Done with the date. Highest value first.

## Open

| # | Item | Why | Blocked on |
|---|---|---|---|
| 3 | Keys: `SARVAM_API_KEY` (AI voice, AI listening) and `WISPR_API_KEY` as fly secrets; then hear every language's AI voice and check detection with real audio | The AI voice is off until the key is set | Grok Bot or the owner (brief in docs/GROK.md) |
| 4 | Reinstall the iPhone app before 20 Dec 2026 (free team 6NX2882U2L, 7-day profile; cable is the reliable route), or switch to the paid team and TestFlight once Apple activates the membership | The app stops opening after 7 days | Apple membership activation (#12) |
| 5 | iPhone Safari pass on the PWA: audio unlock, switch haptic, mic permission prompt, safe areas, home-screen install | Real-device behaviour differs from headless Chrome | |
| 8 | Native speaker check of the 8 new languages: UI strings, replies, reminders, parser words and number words (flagged lines are in the 12 Dec commit notes and docs/GROK.md lane 1), and the 16 greetings | Wrong wording in someone's own language breaks trust | A reviewer (Grok Bot does a first pass) |
| 9 | Morph greeting performance on a low-end Android phone (target 45 fps or drop to crossfade) | Most shop phones are cheap | |
| 16 | iOS: clear the face cache on backup restore and on erase | A restored book can show stale faces | |
| 17 | A switch to keep audio on the phone (no AI listening) for owners who want it; today only the disclosure in Settings and the mic permission text | Privacy choice | Owner's call |
| 18 | Android device voices rarely pass the natural-voice check, so Android without the AI key writes replies only; test Google TTS voices on a real phone and widen the check if they sound fine | Speech on cheap Android phones offline | |
| 19 | Urdu (Sarvam listens to it but has no Urdu voice yet), Assamese and other languages Sarvam hears | More shops | |
| 20 | WhatsApp opt-outs on a fly volume (mount + WHATSAPP_OPTOUT_FILE) | Opt-outs must survive deploys | Grok creates the volume (#13) |
| 21 | iOS: WhatsApp send with consent, pay link, day-end button | Parity with web | |

## Done

| Date | Item |
|---|---|
| 13 Dec 2026 | Calm and accurate (v8): options from the first word, the card only when the sentence is final and it waits for haan (no auto-save by default), adaptive pauses, Gemini parse when unsure (live: right customer and amount from misspelt speech), barge-in, voice-first onboarding. Web live (bolkhata-LN38TmBGKeHm; 401 unit tests, 29 e2e groups); iOS installed on the iPhone (146 Swift tests) |
| 13 Dec 2026 | Competition build: split-screen home (understanding and options on top, the action card below), hands-free voice with endpointing and silent restarts, auto-save with a 3-second ring and undo, answers to any question (rules, then Gemini). Web live (bolkhata-DnXSr48ckbbD; 382 unit tests, 28 e2e groups); iOS installed on the iPhone (110 Swift tests) |
| 12 Dec 2026 | iOS v6 on the owner's iPhone 15 (build 08de99e, bundle com.sahilbhalerao.bolkhata, free team, over Wi-Fi): suggestions while speaking, menu and orders, early language switch with live AI listening, no transcript on screen, big keyboard key |
| 12 Dec 2026 | WhatsApp Cloud API (3 utility templates, signed webhook, opt-outs, consent per customer, wa.me fallback); reminders link to a tappable https UPI pay page with QR; day-end receipt button on home (321 unit tests, 27-group e2e) |
| 12 Dec 2026 | Personal accounts only: repo predestinator/bolkhata-app, fly app bolkhata-in, bundle ID com.sahilbhalerao.bolkhata, commits as predestinator; iOS polish merged (simulator screenshots on CI, no overlapping text); TestFlight lane |
| 12 Dec 2026 | BolKhata 0.3.0 installed and launched on the owner's iPhone 15 (iOS 27.3) over Wi-Fi from 625fc58; FeedForward removed to free a slot |
| 12 Dec 2026 | 11 languages (hi bn mr te ta gu kn or ml pa en) on web and iOS; the app follows the language you speak; AI voice / natural phone voice / text-only talk-back; AI listening with language detection and an English fallback (217 unit tests, 20-group e2e, iOS 48 Swift tests) |
| 12 Dec 2026 | Xcode signing works with the owner's Apple ID; the iPhone is reachable over Wi-Fi; install.sh explains the free-account 3-app limit |
| 12 Dec 2026 | iOS day-end receipt (voice: "aaj ka hisaab band karo"), customer photo saved through the model with cache refresh, shop phone in profile, Settings, onboarding and backups (iOS CI: BUILD SUCCEEDED, 22 Swift tests) |
| 12 Dec 2026 | Reminders signed by the owner: last line "— name, 98765 43210" on web and iOS (105 unit tests, e2e checks sheet and WhatsApp text) |
| 12 Dec 2026 | Day-end ticket: "aaj ka hisaab band karo" / "dukaan band" / "close the day" prints and speaks today's receipt (100 unit tests, 19-group e2e) |
| 12 Dec 2026 | README and PITCH for v4; GitHub Actions on Node 24 versions (checkout, setup-node, upload-artifact v5) |
| 12 Dec 2026 | Live at https://bolkhata-in.fly.dev (Singapore; Mumbai takes no new machines). `FLY_API_TOKEN` in the repo: pushes to main deploy after tests |
| 12 Dec 2026 | iOS CI green on the first build: Xcode 27.2, Swift 6.4.2, BUILD SUCCEEDED, 17 Swift tests passed on the simulator |
| 12 Dec 2026 | Ticket-machine web UX, letter-morph greeting, voice onboarding, punch sounds and haptics, warm palette (88 unit tests, 18-group e2e) |
| 12 Dec 2026 | Wispr client-token minting on the server; speech client talks to Wispr directly with short-lived tokens |
| 12 Dec 2026 | Native iOS app written (SwiftUI, SpeechAnalyzer, Foundation Models, Core Haptics, shared JS engine); private repo `predestinator/bolkhata-app`; web CI green |
