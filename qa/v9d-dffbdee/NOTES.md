# voice-qa on ios-v9d dffbdee (13 Dec, 12:03)

ci.sh passed: 204 tests. The UI is English, from the simulator's device language. Shots 37-39 are extras I took by hand afterwards: I relaunched the demo, said "Meena two hundred credit" twice (the first try only ever showed the skeleton ticket), then tapped the card to save it.

Timing: each "-mid" shot is about 0.8 s after the sentence ends, each final shot about 3.8 s after.

| Step | Verdict | Seconds to card | What I saw |
|---|---|---|---|
| credit-full | none | - | the top half shows only a shimmering skeleton ticket; the bottom half is blank (02-05) |
| say-haan | none | - | |
| pause-name | none | - | a Ramesh chip and options (06) |
| pause-rest | wrong | ~4 | ticket "Sunita ← Credit [₹]", "Sunita Jadhav, How much?": wrong customer, no amount (09) |
| correction | none | - | stuck on Sunita |
| haan-2 | none | - | |
| payment | wrong | ~4 | "Sunita Jadhav ← ₹500 · ₹500, sure?" as credit; should be Imran paid. The amount is right now (15) |
| haan-3 | none | - | not saved |
| missing-who | wrong | ~4 | the card was rewritten to Sunita ₹120 instead of asking who (19) |
| fill-who | none | - | "मीना" did not change the customer |
| cancel | none | - | "नहीं" did not clear the Sunita card |
| english | right | ~3 | Meena Deshmukh ← ₹200; the Sunita ₹120 card moved to the waiting strip (25) |
| question | right-ish | ~6 | "The book does not show total sales" in English, spoken aloud (27) |
| silence-check | right | - | nothing phantom |
| ob-shop | wrong | ~8 | "Shop name: However" appeared late and was accepted (34) |
| ob-name | none | - | |
| ob-later | none | - | "बाद में" did not skip |

The four views asked for: ticket building 09 (skeleton 02), card ready 37, after save 38 ("Saved · Gave credit", "Now due ₹525", Undo, counter 2→3), idle 39 (the top half still shows "Added ₹200 credit…").
