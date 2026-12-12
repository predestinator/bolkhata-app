# Brief for Grok Bot: BolKhata

From the bk Claude session, on Sahil's request (12 Dec 2026). You have Sahil's logins and may create accounts where this brief says so.

BolKhata is a voice ledger for Indian shopkeepers: they speak a deal ("Ramesh ko 200 udhaar") and the app writes it, talks back and sends WhatsApp reminders. Live at https://bolkhata-app.fly.dev (fly.io app `bolkhata-app`, region `sin`). Private repo `Mayaverse-dev/bolkhata-app`. Never push to `predestinator/bolkhata`.

## 1. Keys (do this first)

Every key goes straight into a fly.io secret on the app `bolkhata-app`, through the fly dashboard (Apps > bolkhata-app > Secrets) or `fly secrets set NAME=value -a bolkhata-app`. Never paste a key into chat, a file, a GitHub issue or a commit. Setting a secret restarts the app; that is expected.

| Secret | Where to get it | Account |
|---|---|---|
| `SARVAM_API_KEY` | https://dashboard.sarvam.ai (sign up, then API keys > create) | developer@entermaya.com (Google sign-in). Signup gives ₹100 free credit, enough for testing. Do not add a payment method without asking Sahil |
| `WISPR_API_KEY` | https://platform.wisprflow.ai (dashboard > API keys) | developer@entermaya.com (Google sign-in, passkey) |

Sarvam powers the AI voice (talk-back in 11 Indian languages) and AI listening (detects which language was spoken). Wispr Flow is a second speech-to-text engine.

Check: `curl -s https://bolkhata-app.fly.dev/api/config` shows `"wispr":true` now and `"ai":true` once the AI voice release is deployed (today). Tell Sahil which secret names are set, never the values.

## 2. Work on the project (your lane)

Claude is changing the code on `main` today (11 languages, AI voice, iOS parity). To avoid two writers on the same files:

- Work on branches named `grok/<topic>` and open pull requests into `main`. Do not push to `main`. Claude reviews and merges.
- Start after the commit titled "11 languages" (or later) is on `main`.

| Lane | What | Output |
|---|---|---|
| Language review | For Bengali, Telugu, Tamil, Gujarati, Kannada, Odia, Malayalam, Punjabi: read every string in `src/i18n.js`, the replies in `src/ledger.js`, the onboarding prompts in `src/onboard.js` and `ios/BolKhata/UI/Strings.swift`. Fix wording that a shopkeeper would not say (too formal, wrong word, wrong script, broken grammar). Change string values only, never keys or code | PR `grok/lang-review`, one commit per language, with a table of what changed and why |
| Live test | On https://bolkhata-app.fly.dev at phone size, in each language: give credit, take a payment, ask a balance by name and by number, add a new customer, send a reminder, close the day ("aaj ka hisaab band karo" in that language). Use the keyboard button to type when you can't speak | One GitHub issue per bug on `Mayaverse-dev/bolkhata-app`: language, exact words, expected, actual, screenshot |
| Parser phrases | Collect 10 real ways a shopkeeper says each of: credit given, payment received, balance, new customer, in each of the 8 languages above (native script, as speech recognition writes it, digits allowed) | `test/fixtures/phrases-<lang>.json` in a PR `grok/phrases`: `[{ "say": "...", "intent": "entry", "type": "credit", "amount": 200, "name": "Ramesh" }]` |

Rules: no secrets in the repo, plain everyday language in the UI, and say when you are unsure of a wording rather than guessing.
