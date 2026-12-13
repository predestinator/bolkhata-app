# voice-qa on ios-v9g 234f6e0 (13 Dec, 12:21), against server 95dd89f

ci.sh passed: 218 tests. Timing: each final shot is about 3.8 s after the sentence ends.

| Step | Verdict | s | What I saw |
|---|---|---|---|
| credit-full | partial | ~4 | ticket "₹120 · चावल · Who?"; the name "रमेश को" was dropped (03) |
| say-haan | none | - | correctly waits for who |
| pause-name | right | ~4 | Who? filled: Ramesh Patil ← ₹120 (08) |
| pause-rest | right | ~3 | Ramesh ₹200; it replaced the ₹120 rice deal (09) |
| correction | right | ~4 | ₹250 (11) |
| haan-2 | right | ~3 | "Added ₹250 credit for Ramesh Patil. Balance now ₹465." with Undo (13) |
| payment | wrong | ~4 | "Meena Deshmukh, How much?" as credit with no amount; should be Imran paid ₹500 (15) |
| haan-3 | none | - | |
| missing-who | wrong | ~4 | ₹120 went onto the open Meena card instead of asking who (19) |
| fill-who | right | - | Meena (it was already Meena) |
| cancel | wrong | - | "नहीं" did not clear the card (23) |
| english | right | ~3 | Meena ₹200, updating the same open card (25) |
| question | right | ~6 | "Today you gave ₹295 on credit across 2 entries and received ₹200 in customer payments." (27) |
| silence-check | right | - | nothing phantom |
| ob-shop | none | - | stayed on "What is your shop called?" with no echo |
| ob-name | none | - | |
| ob-later | right | ~5 | moved to "What is your name?" (36) |

The Sunita bug is gone. The correction and "हाँ" both work.
