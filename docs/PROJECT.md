# BolKhata: everything about the project in one place

Written 13 Dec 2026 for Sahil. No secret values here; only where each one lives.

## What it is

A voice ledger and order book for small Indian shops and restaurants, for owners who may not read. They speak a deal ("Ramesh ko 200 udhaar", "do masala dosa"), the app understands it in any of 11 languages, shows it as a ticket with faces and notes, answers questions, and sends WhatsApp reminders and receipts.

| Surface | Where | State |
|---|---|---|
| Web app (PWA) | https://bolkhata-in.fly.dev | Live; installable on any phone; works offline after the first visit |
| iOS app | Sahil's iPhone 15, bundle `com.sahilbhalerao.bolkhata` | Installed directly from the Mac (free team); expires about 19 Dec 2026 |
| Pay page | https://bolkhata-in.fly.dev/pay | Customer-facing UPI page that reminders link to |

## Tech stack

| Layer | Technology |
|---|---|
| Web front end | Vanilla ES modules, no build step, no framework; Web Speech API, MediaRecorder, Web Audio, Wake Lock, service worker (offline, cache named by content hash), localStorage + IndexedDB (photos) |
| Language engine | Rule-based parser in `src/` (11 languages, number words, scripts, transliteration), shared by web and iOS: iOS runs the same JS in JavaScriptCore (`scripts/bundle-engine.mjs` → `ios/BolKhata/Resources/engine.js`, 2,336 parity checks) |
| Server | Node 26, zero dependencies (`server.js`): static files, AI proxies (keys stay on the server), WhatsApp Cloud API, pay page, structured JSON logs, rate limits, `/healthz` |
| iOS | SwiftUI, Swift 6, iOS 26; SpeechAnalyzer / SpeechTranscriber (SFSpeechRecognizer fallback), AVFoundation, Core Haptics, SwiftData, XcodeGen |
| Tests | 338+ Node unit tests, a Playwright end-to-end run in Chrome (27+ groups, every language at 320/390/1280 px), 55+ Swift tests |

## AI and outside services

| Service | Used for | Account | Plan and cost |
|---|---|---|---|
| Sarvam AI | AI voice (bulbul:v3) in 11 languages; AI listening (saaras:v4) with language detection | the owner's personal account | Free plan, ₹100 credit; then TTS about ₹3 per 1,000 characters, STT about ₹0.49 per minute |
| Google Gemini API | Decisions API (gemini-decision-1: language from audio, early picks of customer and items); gemini-flash-latest for transcription fallback and answers to questions | Shared Gemini key (Google AI Studio) | Pay per token; Decisions $0.10 per million input tokens |
| Meta WhatsApp Cloud API | Order confirmation, bill receipt, payment reminder templates (hi, mr, en) | Personal Meta app (Grok Bot set up) | About ₹0.115 per utility message; templates need Meta approval |
| Wispr Flow | Not used (API is invite-only); code path exists if a key arrives | none | none |
| fly.io | Hosting, app `bolkhata-in`, Singapore, one shared-cpu-1x 256 MB machine | the owner's personal account | Pay as you go; one small machine is a few dollars a month (check the fly dashboard) |
| Apple Developer Program | TestFlight and year-long installs | the owner's Apple ID | $99 a year; enrolled, not active yet |
| GitHub | Private repo `predestinator/bolkhata-app` | predestinator | Free plan; Actions not used (stopped on billing 12 Dec; releases run locally) |

## Logins and where each credential lives

| What | Where it lives | Who uses it |
|---|---|---|
| GitHub predestinator | Windows Credential Manager on Claude's PC; repo-local gh config `C:\Agentic\BK\.git\gh` | Claude (git push, issues) |
| fly.io (personal) | Repo-local flyctl config `C:\Agentic\BK\.git\fly` (sign-in pending as of 13 Dec) | Claude (`npm run ship`) |
| App secrets: `GEMINI_API_KEY`, `SARVAM_API_KEY`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WABA_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` | fly secrets on `bolkhata-in` | The server only; set by Grok Bot with `fly secrets set` |
| Apple ID | Xcode on Sahil's Mac | Mac Claude session (builds, installs, TestFlight) |
| Sarvam, Google AI Studio, Meta developer | Sahil's browser sign-ins | Grok Bot (ops) |

## Who does what

| Role | Owns |
|---|---|
| Claude (this PC) | Code, UX, design, tests, releases of the web app |
| Mac Claude session | iOS builds (`bash ios/scripts/ci.sh`), installs (`ios/install.sh`), TestFlight (`ios/testflight.sh`) |
| Grok Bot (Mac app) | Accounts, keys, billing, Meta and Apple setup, monitoring (GitHub issues labelled `ops`) |
| Sahil | Decisions, payments, passwords, testing on the phone |

## How a change goes live

| Part | Command | Where |
|---|---|---|
| Every push | pre-push hook runs the unit tests and the engine check | any clone |
| Web + server | `npm run ship`: tests, e2e, `fly deploy --remote-only`, live check | Claude's PC |
| iOS | `bash ios/scripts/ci.sh` then `DEVICE=<udid> bash ios/install.sh` | the Mac |

## Map of the code

| Path | What |
|---|---|
| `src/app.js`, `src/live.js`, `src/stage.js`, `src/views.js`, `styles.css`, `index.html` | Web screens and the live listening session |
| `src/voice.js`, `src/stt.js`, `src/ondevice.js` | Microphone, recognizers, AI listening, AI voice |
| `src/commands.js`, `src/parser.js`, `src/deal.js`, `src/numbers.js`, `src/lexicon.js`, `src/translit.js`, `src/langs.js` | The language engine |
| `src/ledger.js`, `src/orders.js`, `src/menu.js`, `src/suggest.js`, `src/langpolicy.js`, `src/demo.js`, `src/upi.js` | Books, orders, menus, suggestions, language rules, demos, UPI links |
| `server.js` | The server |
| `ios/BolKhata/` | The iOS app; `ios/scripts/` build, screenshot and install scripts |
| `docs/OPS.md`, `docs/GROK.md`, `docs/CONTRACTS-v6.md`, `docs/CONTRACTS-v7.md`, `IMPROVE.md` | Operations, Grok's brief, interface contracts, backlog |

## Open items

| Item | Waiting on | By |
|---|---|---|
| Reinstall the iPhone app (free team) | Mac session | 19 Dec 2026 |
| Paid Apple team active, then TestFlight | Apple / Sahil | when Apple activates |
| fly sign-in on Claude's PC for `npm run ship` | Sahil (one browser approval) | now |
| WhatsApp templates approved; fly volume for opt-outs | Grok Bot / Meta (#13) | |
| Native review of the 8 newer languages | a native speaker | |
