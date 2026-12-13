# voice-qa on ios-v9c 06a93ba (13 Dec, 11:59)

ci.sh passed: 204 tests. The UI is English because the simulator's device language is English. There was no hard freeze: sentences later in the run still got through.

Timing: each "-mid" shot is taken about 0.8 s after the sentence ends, and each final shot about 3.8 s after (2.8 s after "हाँ").

| Step | Verdict | Seconds to card | What I saw |
|---|---|---|---|
| credit-full | none | - | only a "Ramesh" chip and option row at 06, about 9 s later; no card |
| say-haan | none | - | |
| pause-name | none | ~3 | "Ramesh Patil, How much?" in the top half (08) |
| pause-rest | wrong | ~4 | "दो सौ उधार" switched it to "Imran Shaikh, How much?"; ₹200 never landed (09) |
| correction | none | - | stuck on "Imran Shaikh, How much?" |
| haan-2 | none | - | |
| payment | wrong | ~4 | "इमरान ने पाँच सौ दिए" became "Gave credit · Imran Shaikh · ₹5" (should be Paid ₹500) (15) |
| haan-3 | wrong (saved) | ~10 | "Added ₹5 credit for Imran Shaikh. Balance now ₹400." with Undo (20): the wrong entry was saved |
| missing-who | none | - | |
| fill-who | none | - | |
| cancel | none | - | nothing was open |
| english | right | ~3 | Meena Deshmukh ₹200 Gave credit (25) |
| question | none | - | no answer while the Meena card waited (27) |
| silence-check | right | - | nothing phantom |
| ob-shop | right | ~4 | moved on to "What is your name?" (33) |
| ob-name | none | - | "सुनील" was ignored |
| ob-later | none | - | "बाद में" did not skip |

Also: shot 07 shows a cross-fade where the home summary ("₹45 credit, ₹200 paid") ghosts over the Ramesh chips.
