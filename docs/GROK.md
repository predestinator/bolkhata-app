<!-- scan-ok(title-case-heading): Grok Bot is a product name -->
# Brief for Grok Bot: BolKhata

From the bk Claude session, on Sahil's request (12 Dec 2026). You have Sahil's logins and may create accounts where this brief says so.

BolKhata is a voice ledger for Indian shopkeepers: they speak a deal ("Ramesh ko 200 udhaar") and the app writes it, talks back and sends WhatsApp reminders. Live at https://bolkhata-in.fly.dev (fly.io app `bolkhata-in` on the owner's personal account, region `sin`). Private repo `predestinator/bolkhata-app`. Never push to `predestinator/bolkhata`.

**Start here: issue #9 (pinned), a checklist to run top to bottom.**

## 1. You run operations

Sahil's rule: you handle the operational side (access, logins, accounts, keys, devices, vendors, billing, monitoring); Claude does code, UX, design and the technical side. The handshake is docs/OPS.md: read it first.

- Your queue: open issues labelled `ops` on `predestinator/bolkhata-app` (start with #1 Gemini key, #2 Sarvam, #3 Wispr, #4 iPhone renewal or Apple Developer Program, #5 uptime monitor).
- Keys go into GitHub Actions secrets with `gh secret set NAME -R predestinator/bolkhata-app`; the deploy copies them into fly. Never paste a key into chat, an issue, a commit or a file. Tell Sahil secret names only.
- Anything that needs code, file a `dev` issue for Claude. Anything that needs Sahil himself (a password, a payment), label `blocked-sahil`.
- No payment method or paid plan without Sahil's OK.

## 2. Work on the project (your lane)

Claude is changing the code on `main` today (11 languages, AI voice, iOS parity). To avoid two writers on the same files:

- Work on branches named `grok/<topic>` and open pull requests into `main`. Do not push to `main`. Claude reviews and merges.
- Start after the commit titled "11 languages" (or later) is on `main`.

| Lane | What | Output |
|---|---|---|
| Language review | For Bengali, Telugu, Tamil, Gujarati, Kannada, Odia, Malayalam, Punjabi: read every string in `src/i18n.js`, the replies in `src/ledger.js`, the onboarding prompts in `src/onboard.js` and `ios/BolKhata/UI/Strings.swift`. Fix wording that a shopkeeper would not say (too formal, wrong word, wrong script, broken grammar). Change string values only, never keys or code | PR `grok/lang-review`, one commit per language, with a table of what changed and why |
| Live test | On https://bolkhata-in.fly.dev at phone size, in each language: give credit, take a payment, ask a balance by name and by number, add a new customer, send a reminder, close the day ("aaj ka hisaab band karo" in that language). Use the keyboard button to type when you can't speak | One GitHub issue per bug on `predestinator/bolkhata-app`: language, exact words, expected, actual, screenshot |
| Parser phrases | Collect 10 real ways a shopkeeper says each of: credit given, payment received, balance, new customer, in each of the 8 languages above (native script, as speech recognition writes it, digits allowed) | `test/fixtures/phrases-<lang>.json` in a PR `grok/phrases`: `[{ "say": "...", "intent": "entry", "type": "credit", "amount": 200, "name": "Ramesh" }]` |

Rules: no secrets in the repo, plain everyday language in the UI, and say when you are unsure of a wording rather than guessing.
