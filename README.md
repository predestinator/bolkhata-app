# BolKhata (बोलखाता)

A credit (udhaar) book for kirana and other small shops that you run by talking to it, built for people who may not read.
Say "रमेश को दो किलो चावल, एक सौ बीस, उधार" and, while you are still speaking, the screen turns red, Ramesh's face appears,
a rice picture moves from the shop to him, and ₹120 shows up as a lavender ₹100 note and a green ₹20 note. Say "हाँ" and it is saved.

Hindi, Marathi, English and mixes of them. It works offline, needs no account and no API key, and keeps everything on the phone.

| Counter | Speaking: credit | Speaking: payment | Deal card | Notes pad | Ledger | Dark | Desktop |
|---|---|---|---|---|---|---|---|
| ![](docs/screenshots/01-dashboard.png) | ![](docs/screenshots/10-live-stage-credit.png) | ![](docs/screenshots/11-live-stage-payment.png) | ![](docs/screenshots/02-voice-entry.png) | ![](docs/screenshots/12-notes-pad.png) | ![](docs/screenshots/03-saved-ledger.png) | ![](docs/screenshots/13-dark-home.png) | ![](docs/screenshots/14-desktop-home.png) |

## Quick start

```bash
node server.js               # Node 18+, no dependencies, http://localhost:8080
docker compose up            # same, in a container
```

Open it in Chrome (Android or desktop), tap the marigold mic and allow the microphone. `localhost` and HTTPS both count as secure.
To show it without a microphone, open Settings and tap "Play demo": it speaks ten sentences into the app word by word on a copy of the data,
then puts your ledger back exactly as it was.

## Made for people who don't read

| What they need | How the app gives it |
|---|---|
| Know what kind of deal it is | The deal kind is sensed from the first words: goods named, "ko", "ne", "-ने", "udhaar", "jama". Red with goods moving to the customer means credit; green with notes moving to the shop means payment. Dashed while it is a guess, solid once a deal word is heard. |
| Find a customer without reading names | Every customer has a face (camera photo or their first letter on their own colour) and a number 1–999. A red ring around the face grows with how much they owe. |
| Read amounts without reading numbers | Every amount is also drawn as the notes and coins that make it up, in RBI colours and real relative sizes. |
| Enter an amount without typing | Tap notes and coins to add them; tap a note in the tray to take it back. The running total is read aloud. |
| Confirm without reading | Say "हाँ" / "हो" / "yes", or tap the big tick. Every button and row says what it is when touched (Settings: read aloud on touch). |
| Use it hands-free at the counter | Settings: keep listening without tapping. The mic pauses while the phone talks, so it never hears itself. |

## What you can say

| You say | What happens |
|---|---|
| "रमेश को 2 किलो चावल 120 उधार", "Ramesh bhau, do kilo chawal, ek sau bees, udhaar mein likh do" | Deal card with face, goods, amount as notes, then "सही है?" |
| "हाँ", "हो", "yes" / "नहीं", "नाही", "cancel" | Saves or cancels |
| "इमरान ने 500 जमा किए", "रमेशने तीनशे रुपये भरले", "Imran paid 500" | Payment |
| "नया ग्राहक सुरेश पवार फोन 98765 43210", "new customer Anita" | New customer with the next free number |
| "7 नंबर को 200 उधार", "तीन को दो सौ उधार", "7 नंबर का कितना बाकी" | Entry or balance by customer number |
| "रमेश को याद दिलाओ", "रमेशला आठवण करा" | Reminder in the customer's language with a `upi://pay` link; WhatsApp, share sheet, SMS, copy, play |
| "आज का हिसाब", "इस हफ़्ते का हिसाब", "इस महीने का हिसाब", "सबका कितना बाकी" | Totals, week and month calendar, all dues, read aloud |
| "अनडू", "मागची नोंद पुसा" | Removes the last entry or registration |
| "मोहन को 30 उधार" (unknown name) / "सुनीता को दो किलो आटा उधार" (no amount) | Offers to add Mohan / asks "कितने रुपये?" and takes a bare "90" |

## Speech and newer browser APIs

All of these are feature-detected; the app behaves the same without them.

| Capability | API | Used for |
|---|---|---|
| On-device speech | Web Speech `SpeechRecognition.available()` / `install()` and `processLocally` (older names `availableOnDevice` / `installOnDevice` / `mode` too) | Audio stays on the phone and works offline. Settings shows the state per language and downloads the model on a tap. |
| Name biasing | `SpeechRecognitionPhrase` | Customer names are boosted so they are heard right; dropped automatically if the recognizer refuses phrases. |
| On-device model | Prompt API `LanguageModel` with a JSON `responseConstraint` | Only for sentences the rule parser can't read. The model rewrites the sentence into the app's plain command form, which then goes through the same parser and the same "is this right?" card. It never writes to the ledger. |
| Wispr Flow | REST, key on the server (`WISPR_API_KEY`) or in the browser | Optional. Customer names go in as dictionary context. |
| Browser speech | Web Speech (cloud) | The fallback so the app always starts. |
| Screen wake lock, vibration, Web Share, persistent storage, View Transitions | | Screen stays on at the counter; a tap you feel on save; reminders through the phone's share sheet; ledger not evicted; smooth screen changes. |

Auto mode picks on-device speech when its model is installed for the language, then Wispr when a key is set, then browser speech.

## Offline and data

Installable PWA; after the first load it runs with no network. The ledger is in `localStorage`, face photos in IndexedDB (about 10 KB each).
Settings has backup download (JSON with photos) and restore, which validates the file and refuses anything that isn't a BolKhata backup.
The bundled server only serves files and, if you set a key, forwards audio to Wispr. It sends a strict CSP, ETags, and JSON access logs with request ids.

## Tests

```bash
npm test                          # 56 unit tests
CHROME=<path to chrome> npm run e2e   # headless Chrome against the real app; starts its own server
```

Unit tests cover the parser, numbers, commands, live deal sensing word by word in Hindi, Marathi and English, notes and coins,
the on-device speech and model adapters against fakes of their API shapes, the Wispr audio encoding and proxy, server headers and caching,
backup validation, and every line of the demo in all three languages.

The e2e run replaces the microphone and the on-device model with fakes of the same browser APIs, so the real mic path runs:
on-device flag and phrases, the live stage turning red and firm, a spoken entry, a streamed payment, the notes pad, a camera photo kept
across reloads, the face picker, typing, registration and numbers, quick registration and undo, the AI fallback, the hands-free loop,
calendar, reminder, dues, Marathi and English, settings statuses, backup out and back in, the demo leaving data untouched, offline reload,
and no sideways scroll at 320, 390 and 1280 px in light and dark. It fails on any page or console error.

## Layout

```
index.html, styles.css, manifest.webmanifest, sw.js, icon.svg, icons/
server.js          static server, strict headers, optional Wispr proxy (/api/config, /api/stt, /healthz)
src/app.js         routing, screens, the one text pipeline, commits, sheets, demo
src/deal.js        live deal sensing from partial sentences          src/stage.js   the live picture
src/voice.js       mic loop, hands-free, speaking                     src/stt.js     speech providers
src/ondevice.js    on-device speech, wake lock, vibration, share      src/ai.js      on-device model fallback
src/cash.js        amounts as notes and coins                          src/photos.js  face photos (IndexedDB)
src/views.js       screens                                             src/ui.js      faces, rows, shared pieces
src/store.js       state, save, backup                                 src/ledger.js  customers, balances, replies, UPI
src/commands.js, parser.js, numbers.js, lexicon.js, translit.js        language understanding (rules, no network)
src/categories.js, icons.js, calendar.js, i18n.js
test/              unit tests and headless e2e
```

MIT licence. Icons from [Lucide](https://lucide.dev) (ISC, see `LICENSE-lucide.txt`).
