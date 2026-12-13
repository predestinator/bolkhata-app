# voice-qa on ios-v9h 3e13e01 (13 Dec, 12:28), hold via notifyutil

ci.sh passed: 246 tests. Cards do appear in the bottom half while the hold runs (04, 24).

| Step | Verdict | s | What I saw |
|---|---|---|---|
| credit-full | right | ~6 | Ramesh Patil ← ₹120, rice notes (04) |
| say-haan | right | ~3 | "Added ₹120 credit for Ramesh Patil. Balance now ₹335." with Undo (05) |
| pause-name | right | ~4 | "Ramesh Patil, How much?" (08) |
| pause-rest | none | - | ₹200 not applied; stuck on How much? (09-23) |
| correction | none | - | |
| haan-2 | none | - | |
| payment | none | - | ignored |
| haan-3 | none | - | |
| missing-who | none | - | |
| fill-who | none | - | |
| cancel | none | - | |
| english | wrong | ~1 | ₹200 went onto Ramesh's open card; Meena was ignored (24) |
| question | wrong | - | the card drifted to ₹268, then ₹260; no answer (25-27) |
| silence-check | right | - | nothing new |
| ob-shop / ob-name / ob-later | none | - | the mic never started: "Tap and say the answer" stays idle (31-36) |
