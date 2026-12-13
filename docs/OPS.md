# Operations: who does what

Sahil's rule (12 Dec 2026): Grok Bot runs operations (access, logins, accounts, keys, devices, vendors, monitoring). Claude (the bk session) does code, UX, design and the technical side. This file is the handshake between them.

## Ownership

| Area | Grok Bot | Claude |
|---|---|---|
| Accounts and signups (Sarvam, Wispr, Google AI Studio, Apple Developer, POS vendors) | Creates and holds them with Sahil's logins | Says which service and why, in an `ops` issue |
| API keys and tokens | Puts them into GitHub Actions secrets (below); rotates them | Reads only the secret names; wires the code |
| Billing and plans | Decides with Sahil; never adds a payment method without his OK | Estimates cost in the issue |
| fly.io app `bolkhata-in` (account the owner's personal account; the repository variable `FLY_APP` names it) | Watches health, billing, region, scaling in the dashboard | Code, Dockerfile, fly.toml, CI deploy |
| iPhone installs | Runs or asks the Mac session to run `ios/install.sh`; renews the free profile every 7 days (next: before 19 Dec 2026) or sets up a paid Apple Developer team and TestFlight | install.sh, the app, signing settings in project.yml |
| GitHub repo `predestinator/bolkhata-app` | Issues, labels, access for collaborators | Code on `main`; reviews and merges `grok/*` pull requests |
| Monitoring and incidents | Uptime check on `https://bolkhata-in.fly.dev/healthz`, alerts to Sahil, first response | Fixes code faults the incident points to |
| Language review, live testing | Files findings as issues or `grok/*` pull requests (docs/GROK.md lanes) | Fixes, merges |
| Design, UX, architecture, tests | Feedback only | Owns |

## Releases (no GitHub Actions)

Sahil, 12 Dec 2026: "use something else but not github actions". Since then:

| What | How | Who |
|---|---|---|
| Web app and server | `npm run ship` on Claude's PC: unit tests, engine bundle check, e2e in Chrome, `fly deploy --remote-only` (Fly builds the image), then a live check of /healthz, /api/config and the offline cache name | Claude |
| Web deploy from the Mac | `fly deploy --remote-only --app bolkhata-in` from a separate worktree of main (flyctl on the Mac is signed in to the BolKhata fly account since 13 Dec) | Mac session, when Claude's PC has no fly login |
| Every push | A git pre-push hook (`.githooks/pre-push`) runs the unit tests and the bundle check | automatic |
| iOS app | `bash ios/scripts/ci.sh` (build, unit tests, `--screenshots` for every screen in every language) then `ios/install.sh` on the Mac | Mac session, on request |
| TestFlight | `APPLE_TEAM_ID=... bash ios/testflight.sh` on the Mac once the paid Apple team is active | Mac session |

The GitHub workflows stay in the repo as manual fallbacks only (Actions > Run workflow); nothing runs on push.

## Handing over a secret

1. `fly secrets set NAME=value -a bolkhata-in` with the BolKhata fly login (the owner's personal account). Never in chat, an issue, a commit or a file in the repo. Setting a secret restarts the app.
2. Check `curl -s https://bolkhata-in.fly.dev/api/config`.
3. Tell Claude the secret name if it turns something new on.

| Secret | Turns on | Status (12 Dec 2026) |
|---|---|---|
| `GEMINI_API_KEY` | Gemini Decisions (pick people, menu items and the spoken language fast), Gemini transcription when Sarvam is absent | Set (shared key) |
| `SARVAM_API_KEY` | AI voice in 11 languages, AI listening | Set (Sarvam free plan on the owner's personal account) |
| `WISPR_API_KEY` | Wispr Flow speech-to-text | Not set |
| `WHATSAPP_TOKEN` | WhatsApp sends from the server (permanent system-user token with `whatsapp_business_messaging`); needs `WHATSAPP_PHONE_NUMBER_ID` too | Not set |
| `WHATSAPP_PHONE_NUMBER_ID` | Which WhatsApp number sends (WhatsApp > API setup > Phone number ID; digits) | Not set |
| `WHATSAPP_WABA_ID` | WhatsApp Business Account ID; synced for template management, not read by the app yet | Not set |
| `WHATSAPP_VERIFY_TOKEN` | Meta webhook verification: any long random string, also typed into the webhook settings | Not set |
| `WHATSAPP_APP_SECRET` | Checks Meta's webhook signatures (App settings > Basic > App secret) and keys the STOP opt-out hashes; rotating it forgets the opt-outs | Not set |
| `FLY_API_TOKEN` (GitHub) | Only the manual fallback workflow | Set; not used by `npm run ship` |

## WhatsApp templates (Meta WhatsApp Cloud API, direct)

Submit each template under this exact name, category **Utility**, in Hindi (`hi`), Marathi (`mr`) and English (`en`), body only: no header, footer or buttons. The body text must be word for word as below (`server.js` checks the variable count, `src/whatsapp.js` renders the same words for the wa.me fallback, and a test compares this file with it). Variables are positional, in this order.

| Template | Variables, in order | Sample values for Meta |
|---|---|---|
| `order_confirmation` | {{1}} customer name, {{2}} shop name (with its phone when set), {{3}} the dishes or goods, {{4}} total | Ramesh Patil · Shree Ganesh Kirana (98765 43210) · 2 Masala Dosa, 1 Chai · ₹140 |
| `bill_receipt` | {{1}} customer name, {{2}} shop name, {{3}} the entry, {{4}} balance due now | Ramesh Patil · Shree Ganesh Kirana (98765 43210) · ₹120 credit (2 kg rice), 12 December · ₹1,250 |
| `payment_reminder` | {{1}} customer name, {{2}} shop name, {{3}} amount due, {{4}} how to pay | Ramesh Patil · Shree Ganesh Kirana (98765 43210) · ₹1,250 · by UPI to shreeganesh@upi |

| Template | Language | Body |
|---|---|---|
| `order_confirmation` | `hi` | नमस्ते {{1}} जी, {{2}} ने आपका ऑर्डर पक्का किया: {{3}}। कुल {{4}}। धन्यवाद। |
| `order_confirmation` | `mr` | नमस्कार {{1}}, {{2}} यांनी तुमची ऑर्डर नक्की केली: {{3}}. एकूण {{4}}. धन्यवाद. |
| `order_confirmation` | `en` | Hello {{1}}, {{2}} has confirmed your order: {{3}}. Total {{4}}. Thank you. |
| `bill_receipt` | `hi` | नमस्ते {{1}} जी, {{2}} ने आपके खाते में लिखा: {{3}}। अब बाकी {{4}}। धन्यवाद। |
| `bill_receipt` | `mr` | नमस्कार {{1}}, {{2}} यांनी तुमच्या खात्यात नोंद केली: {{3}}. आता बाकी {{4}}. धन्यवाद. |
| `bill_receipt` | `en` | Hello {{1}}, {{2}} has recorded this in your account: {{3}}. Balance due now {{4}}. Thank you. |
| `payment_reminder` | `hi` | नमस्ते {{1}} जी, {{2}} की ओर से भुगतान की याद। आपका {{3}} उधार बाकी है। आप {{4}} भुगतान कर सकते हैं। धन्यवाद। |
| `payment_reminder` | `mr` | नमस्कार {{1}}, {{2}} कडून पैसे भरण्याची आठवण. तुमचे {{3}} उधार बाकी आहे. तुम्ही {{4}} पैसे भरू शकता. धन्यवाद. |
| `payment_reminder` | `en` | Hello {{1}}, this is a payment reminder from {{2}}. Your pending balance is {{3}}. You can pay {{4}}. Thank you. |

Hindi and Marathi sample values: the same, with the name in Devanagari (रमेश पाटील) and {{4}} of `payment_reminder` as `UPI से shreeganesh@upi पर` (hi) or `UPI ने shreeganesh@upi वर` (mr).

| Setting in the Meta app | Value |
|---|---|
| Webhook callback URL | `https://bolkhata-in.fly.dev/api/whatsapp/webhook` |
| Verify token | the value of `WHATSAPP_VERIFY_TOKEN` |
| Webhook fields | `messages` (delivery statuses and replies; a reply of STOP, रोको, थांबवा or unsubscribe opts that number out) |
| Check | `curl -s https://bolkhata-in.fly.dev/api/config` shows `"whatsapp":true`; `/api/whatsapp/status` shows counts and today's sends against the cap |

Optional fly env (not secrets): `WHATSAPP_DAILY_CAP` (default 200 sends a day, reset at midnight IST; 0 stops sending), `WHATSAPP_OPTOUT_FILE` (keeps opt-outs across deploys; needs a fly volume, otherwise a redeploy forgets who said STOP).

## Asking each other for work

GitHub issues on `predestinator/bolkhata-app`:

| Label | Meaning | Who picks it up |
|---|---|---|
| `ops` | Operational work: an account, a key, a device, a vendor, billing, monitoring | Grok Bot |
| `dev` | Code, UX, design, a bug | Claude |
| `blocked-sahil` | Needs Sahil himself (a password, a payment, a legal yes) | Sahil |

Close an issue with one line saying what was done (secret names, not values). Claude checks the `dev` queue at the start of every improvement pass.
