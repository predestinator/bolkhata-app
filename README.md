# VUI

A voice surface for a shop. The screen is empty until someone speaks. What they say becomes a screen: a bill, an udhaar
list, stock, a chart, a reminder, a form. The words are heard by the same voice pipeline as before. A small Decisions
call only picks which screen; the layout, the type and the sums are drawn by the app.

Built for Scaler × Wispr, India Runs on Voice, by Sahil Bhalerao.

| Link | |
|---|---|
| The voice surface | https://vui.fly.dev |
| Deck (web) | https://vui.fly.dev/deck |
| Deck (PowerPoint) | https://vui.fly.dev/deck/VUI.pptx |
| iPhone app | [`ios/`](ios/README.md), install steps below |

The PowerPoint file is `deck/VUI.pptx`. Slide text says VUI. The install command still opens `BolKhata.xcodeproj`, and the GitHub link is still `predestinator/bolkhata-app`.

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
| Hear | Tap the talk button. Live speech-to-text in the Indian languages the app already hears, language detected as you speak. Typing is there when the mic is refused. | The existing voice pipeline (Sarvam, with the on-device recognizer behind it) |
| Choose | One Gemini Decisions call (`gemini-decision-1`) picks a screen from a fixed list: bill, udhaar, stock, chart, form, reminder, totals, list, note, confirm. It returns no text. Output tokens are 0. | `POST /api/ui` |
| Count | Names, quantities and amounts are read from the words in code. A line with no price uses the shop rate card (2 kg sugar is ₹44 × 2). A follow-up adds to the open screen. | [`src/screen.js`](src/screen.js) |
| Show | The whole display is that screen. Bills, lists, stock, charts and forms are drawn by the app, not by a model. On iPhone the same spec is SwiftUI. | [`src/render.js`](src/render.js), [`ios/BolKhata/UI/StudioView.swift`](ios/BolKhata/UI/StudioView.swift) |

Flash-Lite (`gemini-3.5-flash-lite`) runs only when Decisions answers 429, 404 or 503, and only to pick the same screen fields, with output capped at 64 tokens. The earlier ledger is still at `/khata`.

## What we built on top of the APIs

- One deal rules engine for every surface, deterministic and tested ([`src/session.js`](src/session.js), [`test/session.test.js`](test/session.test.js)).
- A live voice server ([`server.js`](server.js)): WebSocket stream to Sarvam, readings for settled partials and every final, press-and-hold segments, a silence gate, a model fallback chain, device logs ([`devlog.js`](devlog.js)).
- The iPhone app ([`ios/BolKhata`](ios/BolKhata)): the same full-screen surface, hold to talk, SwiftUI for every screen the spec names.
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
3. Sign in under Xcode › Settings › Accounts (a free Apple ID works) and pick your team under Signing & Capabilities for the VUI app.
4. Plug in the iPhone with Developer Mode on (Settings › Privacy & Security › Developer Mode) and press Run.
5. On the iPhone, trust the developer under Settings › General › VPN & Device Management.

Or in one command: `DEVELOPMENT_TEAM=<Team ID> bash ios/install.sh`. Free-team installs last 7 days. Without a Mac, open
https://vui.fly.dev in Safari or Chrome.

## Run the server

```
npm install
SARVAM_API_KEY=… GEMINI_API_KEY=… node server.js   # http://localhost:8080
npm test
```

Keys live in fly.io secrets, never in the repository. Deploys: `fly deploy --remote-only --app vui`.

## Layout

| Path | What |
|---|---|
| `ios/` | The iPhone app (SwiftUI, Swift 6, XcodeGen) |
| `src/` | The shared engine, and the voice surface (`studio.html`, `src/screen.js`, `src/render.js`) |
| `server.js`, `devlog.js` | The voice server and device logs |
| `deck/`, `site/` | The deck (web + PowerPoint) and the submission page |
| `docs/` | Contracts, project notes, operations |
