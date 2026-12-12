# Operations: who does what

Sahil's rule (12 Dec 2026): Grok Bot runs operations (access, logins, accounts, keys, devices, vendors, monitoring). Claude (the bk session) does code, UX, design and the technical side. This file is the handshake between them.

## Ownership

| Area | Grok Bot | Claude |
|---|---|---|
| Accounts and signups (Sarvam, Wispr, Google AI Studio, Apple Developer, POS vendors) | Creates and holds them with Sahil's logins | Says which service and why, in an `ops` issue |
| API keys and tokens | Puts them into GitHub Actions secrets (below); rotates them | Reads only the secret names; wires the code |
| Billing and plans | Decides with Sahil; never adds a payment method without his OK | Estimates cost in the issue |
| fly.io app `bolkhata-in` (account dev@sahilbhalerao.com; the repository variable `FLY_APP` names it) | Watches health, billing, region, scaling in the dashboard | Code, Dockerfile, fly.toml, CI deploy |
| iPhone installs | Runs or asks the Mac session to run `ios/install.sh`; renews the free profile every 7 days (next: before 19 Dec 2026) or sets up a paid Apple Developer team and TestFlight | install.sh, the app, signing settings in project.yml |
| GitHub repo `predestinator/bolkhata-app` | Issues, labels, access for collaborators | Code on `main`; reviews and merges `grok/*` pull requests |
| Monitoring and incidents | Uptime check on `https://bolkhata-in.fly.dev/healthz`, alerts to Sahil, first response | Fixes code faults the incident points to |
| Language review, live testing | Files findings as issues or `grok/*` pull requests (docs/GROK.md lanes) | Fixes, merges |
| Design, UX, architecture, tests | Feedback only | Owns |

## Handing over a secret

1. `gh secret set NAME -R predestinator/bolkhata-app` and paste the value at the prompt (or pipe it from a file). Never in chat, an issue, a commit or a file in the repo.
2. Push anything to `main`, or re-run the latest "web" workflow: the deploy job copies these into fly secrets and redeploys.
3. Check `curl -s https://bolkhata-in.fly.dev/api/config`.

| Secret | Turns on | Status (12 Dec 2026) |
|---|---|---|
| `GEMINI_API_KEY` | Gemini Decisions (pick people, menu items and the spoken language fast), Gemini transcription when Sarvam is absent | Set (shared key) |
| `SARVAM_API_KEY` | AI voice in 11 languages, AI listening | Set (Sarvam free plan on dev@sahilbhalerao.com) |
| `WISPR_API_KEY` | Wispr Flow speech-to-text | Not set |
| `FLY_API_TOKEN` | CI deploys to `bolkhata-in` | Set |

## Asking each other for work

GitHub issues on `predestinator/bolkhata-app`:

| Label | Meaning | Who picks it up |
|---|---|---|
| `ops` | Operational work: an account, a key, a device, a vendor, billing, monitoring | Grok Bot |
| `dev` | Code, UX, design, a bug | Claude |
| `blocked-sahil` | Needs Sahil himself (a password, a payment, a legal yes) | Sahil |

Close an issue with one line saying what was done (secret names, not values). Claude checks the `dev` queue at the start of every improvement pass.
