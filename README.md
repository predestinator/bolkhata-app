# BolKhata (बोलखाता)

A credit (udhaar) book for small shops that works like a bus conductor's ticket machine, made for people who may not read.
The whole screen is one button. Touch it (katta-katta), say what happened, check the ticket, touch again. That's it.

"रमेश को दो किलो चावल, एक सौ बीस, उधार" turns into a ticket while you are still speaking: Ramesh's face, a rice picture, ₹120 drawn as a
lavender ₹100 note and a green ₹20 note, in red because goods went out on credit. Then the screen splits in two: ✗ on top, ✓ below.
Touch ✓ (or say "हाँ") and the ticket is punched and torn off.

Live: **https://bolkhata-in.fly.dev** (open on a phone, then Share › Add to Home Screen). Native iOS app: [`ios/`](ios/README.md).

| First run | The button | Speaking | Check | Saved ticket | Dark | Desktop |
|---|---|---|---|---|---|---|
| ![](docs/screenshots/00-onboarding.png) | ![](docs/screenshots/01-dashboard.png) | ![](docs/screenshots/10-live-stage-credit.png) | ![](docs/screenshots/02-voice-entry.png) | ![](docs/screenshots/03-saved-ledger.png) | ![](docs/screenshots/17-dark-check.png) | ![](docs/screenshots/14-desktop-home.png) |

## How it feels

| Moment | What happens |
|---|---|
| First open | A greeting rotates through 16 languages saying the app has no language. Between sentences the letters dissolve into light and shadow, gather into one letter of another script, and become the next sentence. Touch and speak: it asks your language, shop name, your name and UPI ID by voice, and you can skip any of them. |
| Every day | One big Claude-orange button. Touch anywhere: a conductor's double punch and a tap you can feel. Speak in any of 11 languages (Hindi, Bengali, Marathi, Telugu, Tamil, Gujarati, Kannada, Odia, Malayalam, Punjabi, English) or a mix: the screens, replies and listening language follow the language you speak. |
| While speaking | The deal kind shows from the first words, before the verb: goods named, "ko", "ne" or "-ने". Red with goods moving to the customer is credit; green with notes moving to the shop is payment. Dashed while guessing, solid once "उधार" or "जमा" is heard. |
| Check | Two halves, each a full half of the screen. Tap the ticket to edit it: tap notes and coins to change the amount, faces to pick the customer. |
| Saved | A printed ticket with a stub, the day's ticket number and a torn edge. Replies are written, and spoken by an AI voice (Sarvam, when the server has its key), else by a natural phone voice, else not spoken: never a robotic voice. |

## What you can say

| You say | What happens |
|---|---|
| "रमेश को 2 किलो चावल 120 उधार", "Ramesh bhau, do kilo chawal, ek sau bees, udhaar mein likh do" | Credit ticket, then the halves |
| "इमरान ने 500 जमा किए", "रमेशने तीनशे रुपये भरले", "Imran paid 500" | Payment ticket |
| "हाँ", "हो", "yes" / "नहीं", "नाही", "no" | Save or cancel |
| "नया ग्राहक सुरेश पवार फोन 98765 43210", "new customer Anita" | New customer with the next free number |
| "7 नंबर को 200 उधार", "7 नंबर का कितना बाकी" | Entry or balance by customer number |
| "रमेश को याद दिलाओ" | Reminder in the customer's language, with a UPI link when you have a UPI ID |
| "आज का हिसाब", "इस हफ़्ते का हिसाब", "सबका कितना बाकी" | Totals, calendar, all dues, read aloud |
| "अनडू" | Removes the last entry |

## Speech, AI and newer APIs

| Where | Speech | When the rules can't read a sentence | Feel |
|---|---|---|---|
| Web (Chrome, Android, iPhone Safari) | AI listening (Sarvam saaras:v4 through the server's `/api/listen`: detects which of 23 Indian languages was spoken and adds an English copy) alongside on-device Web Speech for the live ticket; on-device Web Speech alone offline (`processLocally`, customer names as `SpeechRecognitionPhrase`), Wispr Flow with short-lived client tokens minted by the server, or the browser's recognizer | The browser's built-in model (Prompt API) rewrites it into a plain command, which the same parser reads and you still confirm | Web Audio punch sounds; vibration on Android, the switch haptic on iOS 18+ Safari |
| iOS app | Apple `SpeechAnalyzer` + `SpeechTranscriber` on device (`SFSpeechRecognizer` where it lacks a language), plus the same AI listening when online | Apple Intelligence (Foundation Models, `@Generable`) | Core Haptics, generated sounds, AI voice with an on-disk cache, else a premium or enhanced `AVSpeechSynthesizer` voice |

The language engine (deal sensing, commands, numbers and words in all 11 languages, any Indic script to Latin for names, notes and coins, replies) is the same code on both: the iOS app runs `src/` bundled into `ios/BolKhata/Resources/engine.js` with JavaScriptCore (`node scripts/bundle-engine.mjs`, which checks 2,336 results match).

## Run it

```bash
node server.js                    # http://localhost:8080, no dependencies, no keys needed
npm run ship                      # tests, e2e, then fly deploy to bolkhata-in (Singapore) and a live check; no hosted CI
fly secrets set SARVAM_API_KEY=... # optional; AI voice and AI listening in 11 languages (server-side only)
fly secrets set WISPR_API_KEY=... # optional; the key stays on the server, browsers get 1-hour tokens
fly secrets set WHATSAPP_TOKEN=... WHATSAPP_PHONE_NUMBER_ID=... # optional; reminders and receipts sent as Meta-approved WhatsApp templates (docs/OPS.md), else wa.me links
bash ios/install.sh               # on a Mac with Xcode signed in and an iPhone connected
```

## Data and privacy

Everything stays on the phone: the ledger in `localStorage` (web) or SwiftData (iOS), face photos in IndexedDB. Backups are a JSON file you keep;
restore checks the file and refuses anything that isn't a BolKhata backup. The server serves files, mints Wispr tokens (rate-limited per client)
and proxies Wispr as a fallback. Strict CSP, ETags, JSON access logs with request ids.

## Tests

| Suite | Command | Covers |
|---|---|---|
| Unit | `npm test` | Parser, numbers, commands, live deal sensing word by word, all 11 languages (every string, every command type), notes, sounds, morph, onboarding, on-device speech and model adapters, Wispr tokens, server headers, backups, demo lines |
| End to end | `CHROME=<path> npm run e2e` | The real app in headless Chrome with a fake microphone and model: onboarding, the button, live ticket, halves, notes pad, photos, typing, register, undo, AI fallback, hands-free, calendar, reminder, backup, demo, offline, 320/390/1280 px, light and dark |
| iOS | GitHub Actions on the Xcode 27 runner | Build plus Swift Testing: engine in JavaScriptCore, backup, onboarding, AI command form |

## Layout

```
index.html, styles.css, sw.js, manifest.webmanifest, icon.svg, icons/
server.js            static server, Wispr token mint and proxy, health
src/app.js           screens, the one text pipeline, halves, tickets, onboarding loop, demo
src/deal.js          live deal sensing              src/stage.js    the live ticket
src/sound.js         punch, tick, chime, haptics    src/morph.js    the language-morph greeting
src/onboard.js       voice onboarding               src/voice.js    mic loop, speaking
src/stt.js           speech providers               src/ai.js       on-device model fallback
src/cash.js          notes and coins                src/photos.js   face photos
src/commands.js, parser.js, numbers.js, lexicon.js, translit.js, ledger.js, categories.js, calendar.js
ios/                 native SwiftUI app             test/           unit and e2e
```

MIT licence. Icons from [Lucide](https://lucide.dev) (ISC, see `LICENSE-lucide.txt`).
