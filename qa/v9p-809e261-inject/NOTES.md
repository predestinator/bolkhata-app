# voice-qa on ios-v9p 809e261 with INJECT=1, 13 Dec, 13:12. The same build is on Sahil's iPhone.

ci.sh passed: 320 tests. Ticket counter stayed at 2 for the whole run, so nothing was saved.

| Step | Verdict | s | What I saw |
|---|---|---|---|
| credit-full | none | - | only a shimmering skeleton ticket (02-03) |
| say-haan | none | - | a "What is your name?" setup banner appeared (04) |
| pause-name | none | - | skeleton |
| pause-rest | none | - | skeleton plus options (08-09) |
| correction | partial | ~4 | "₹250 · Who?"; Ramesh was lost (11) |
| haan-2 | wrong | - | "Say that again?" (13) |
| payment | right | ~4 | Imran → ₹500, Paid, green (15) |
| haan-3 | wrong | - | "Say that again?"; not saved (17) |
| missing-who | wrong | ~4 | the open Imran card was overwritten to "Imran ← ₹120" credit (19) |
| fill-who | wrong-ish | ~4 | a new Meena ticket "How much?" with a "₹180" chip; ₹120 stayed on Imran (21) |
| cancel | right | ~4 | the Meena ticket was cleared (23) |
| english | right | ~4 | Meena Deshmukh ← ₹200 (25) |
| question | right | ~6 | visual answer "Today ₹45 / ₹200 · 2 entries" (27) |
| silence-check | right | - | |
| fresh start (30-36) | n/a | - | no onboarding screen; home shows a skeleton plus options; the shop name, owner name and "बाद में" were all ignored |

The "What is your name?" banner stays over the board from shot 18 onwards.
