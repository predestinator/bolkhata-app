# BolKhata (बोलखाता)

The shop's khata, spoken. An iPhone app for Indian shopkeepers: say "रमेश को दो सौ उधार" and the entry builds on screen while
you speak; "हाँ" or a tap saves it. Built for Scaler × Wispr, India Runs on Voice, 13 December 2026, by Sahil Bhalerao.

| Link | |
|---|---|
| Submission page | https://bolkhata-in.fly.dev |
| Deck (web) | https://bolkhata-in.fly.dev/deck |
| Deck (PowerPoint) | https://bolkhata-in.fly.dev/deck/BolKhata.pptx |
| Web build of the app | https://bolkhata-in.fly.dev/app |
| iPhone app | [`ios/`](ios/README.md), install steps below |

| The board and the card | Asks who | Saved, with receipt | A question, answered |
|---|---|---|---|
| ![](deck/img/hi-board-card.png) | ![](deck/img/hi-asks-who.png) | ![](deck/img/hi-saved.png) | ![](deck/img/hi-answer.png) |

## Problem and user

The owner of a small kirana shop runs the counter with one or two helpers and gives credit (udhaar) to regulars dozens of
times a day. The paper bahi-khata is written while serving, dues get forgotten or disputed, and the apps that exist need typing
into forms, often in English. Hands are busy and many owners read little. India has about 1.2 to 1.3 crore kirana stores (a
widely cited industry estimate) within 6.3 crore MSMEs (NSS 73rd round).

## How it works

| Step | What happens | Built on |
|---|---|---|
| Hear | Live streaming speech-to-text in 11 Indian languages, language detected, customer names sent as key terms. Holding the button marks the words as primary; the whole held clip (with 0.6 s before the press) is transcribed again in the language actually heard | Sarvam saaras:v4 realtime + REST |
| Read | Each sentence becomes structure: intent, who, credit or payment, amount, items, corrections | Gemini 3.5 Flash-Lite (structured output), with the Gemini Decisions API settling the closed choices (yes/no, credit/paid) in parallel |
| Decide | The app's own deal rules build the card: context carries ("usko 1000 udhaar" knows who), corrections by voice ("Ramesh nahi, Ganesh"), unclear words get "say that again", large amounts and doubles need a spoken "haan" | [`src/session.js`](src/session.js), the same file on iPhone (JavaScriptCore) and web |
| Show | Top half: the app thinking out loud, as faces, credit/paid buttons and amounts you can tap. Bottom half: the final card, which waits for "haan" or a tap | SwiftUI, Core Haptics (a 3D hold button) |
| Follow up | Questions answered as pictures (dues, today's totals); WhatsApp reminders and receipts with a UPI pay link | WhatsApp Cloud API, UPI deep links |

The principle: **AI proposes. The shopkeeper decides. The book remembers.** Nothing saves without "haan" or a tap.

## What we built on top of the APIs

- One deal rules engine for every surface, deterministic and tested ([`src/session.js`](src/session.js), [`test/session.test.js`](test/session.test.js)).
- A live voice server ([`server.js`](server.js)): WebSocket stream to Sarvam, readings for settled partials and every final, press-and-hold segments, a silence gate, a model fallback chain, device logs ([`devlog.js`](devlog.js)).
- The iPhone app ([`ios/BolKhata`](ios/BolKhata)): hands-free listening with hold-to-talk, the board and the card, voice corrections, context, WhatsApp and UPI, offline voice notes.
- A phone-free "brain check" that runs the spoken test script through live Gemini and the rules ([`scripts/brain-check.mjs`](scripts/brain-check.mjs)), and a simulator voice test that feeds spoken lines straight into the app ([`ios/scripts/voice-qa.sh`](ios/scripts/voice-qa.sh)).
- Tests: 485 server and rules tests (`npm test`), 335 iOS tests (`bash ios/scripts/ci.sh` on a Mac).

## Risks and fallbacks

| Risk | Fallback |
|---|---|
| API cost (Sarvam about ₹0.49 a minute plus one Flash-Lite call a sentence, roughly ₹0.10 an entry, estimate) | Hold-to-talk sends only meant speech; on-device Apple speech for short replies |
| Accuracy at a noisy counter | Nothing saves without "haan" or a tap; it asks again when unsure; tap options on the board; voice corrections |
| Consent and privacy (the mic is on) | No audio stored (held clips live in memory only); the ledger lives on the phone; WhatsApp STOP opt-out |
| The voice or AI service fails | On-device recognizer, typing, voice notes queued offline and read later, model fallback chain |
| Vendor dependency | Sarvam and Gemini sit behind one server and can be swapped |
| Not known yet | Retention in real shops, willingness to pay, accuracy across all 11 languages at scale |

## Install it on your test iPhone

1. Clone this repository on a Mac with Xcode 26.
2. `brew install xcodegen && cd ios && xcodegen generate && open BolKhata.xcodeproj`
3. Sign in under Xcode › Settings › Accounts (a free Apple ID works) and pick your team under Signing & Capabilities for the BolKhata target.
4. Plug in the iPhone with Developer Mode on (Settings › Privacy & Security › Developer Mode) and press Run.
5. On the iPhone, trust the developer under Settings › General › VPN & Device Management.

Or in one command: `DEVELOPMENT_TEAM=<Team ID> bash ios/install.sh`. Free-team installs last 7 days. Without a Mac, try the web
build at https://bolkhata-in.fly.dev/app in Safari or Chrome.

## Run the server

```
npm install
SARVAM_API_KEY=… GEMINI_API_KEY=… node server.js   # http://localhost:8080
npm test
```

Keys live in fly.io secrets, never in the repository. Deploys: `fly deploy --remote-only --app bolkhata-in`.

## Layout

| Path | What |
|---|---|
| `ios/` | The iPhone app (SwiftUI, Swift 6, XcodeGen) |
| `src/` | The shared engine (deal rules, languages, ledger) and the web build |
| `server.js`, `devlog.js` | The voice server and device logs |
| `deck/`, `site/` | The deck (web + PowerPoint) and the submission page |
| `docs/` | Contracts, project notes, operations |
