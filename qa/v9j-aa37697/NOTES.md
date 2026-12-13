# voice-qa on ios-v9j aa37697 (13 Dec, 12:40). The same build is installed on Sahil's iPhone.

ci.sh passed: 259 tests.

| Step | Verdict | s | What I saw |
|---|---|---|---|
| credit-full | none | - | the app opened as "Paused. Tap here to listen." (02); nothing came from the first sentence |
| say-haan | none | - | |
| pause-name | right | ~4 | "Ramesh Patil, How much?" (08) |
| pause-rest | right (late) | ~8 | the amount arrived together with the correction |
| correction | right | ~4 | Ramesh Patil ← ₹250 (11) |
| haan-2 | wrong | - | not saved (13) |
| payment | wrong | ~4 | Imran Shaikh ₹500 with the red credit arrow; it should be paid (15) |
| haan-3 | wrong | - | not saved |
| missing-who | wrong | ~4 | the open Imran card was rewritten to ₹120 (19) |
| fill-who | none | - | |
| cancel | right | ~4 | "नहीं" cleared the Imran card and Ramesh ₹250 came back (23) |
| english | none | - | "Meena two hundred credit" was ignored (25) |
| question | right-ish | ~6 | "The book does not show total sales." (27) |
| silence-check | right | - | |
| ob-shop / ob-name | none | - | listening, but no echo and no progress |
| ob-later | right | ~4 | moved on to the language picker (36) |
