# voice-qa on ios-v9b 4fc0167 (13 Dec, 11:42)

ci.sh passed: 173 tests. Run on "iPhone BolKhata CI" with the demo kirana book. The UI stayed in Hindi throughout, and the idle art is gone.

| Step | Verdict | Shot | What I saw |
|---|---|---|---|
| credit-full | no card | 03 | "रमेश को दो किलो चावल एक सौ बीस उधार" produced nothing; the ₹120 rice never appeared |
| say-haan | no card | 05 | nothing to confirm |
| pause-name + pause-rest | card right | 10 | रमेश पाटील ₹200 उधार, one step late |
| correction | card wrong | 11-13 | "नहीं, ढाई सौ" left it at ₹200 |
| haan-2 | card wrong | 13 | not saved; the card later moved to the waiting strip |
| payment | card right | 18 | इमरान शेख ₹500 पैसे मिले, two steps late |
| haan-3 | card wrong | 17-19 | landed before the card appeared, so nothing was saved |
| missing-who | no card | 19 | screen frozen on the Imran card |
| fill-who | no card | 21 | frozen |
| cancel | card wrong | 23 | "नहीं" did not clear the Imran card |
| english | no card | 25 | frozen |
| question | no card | 27 | no answer |
| silence-check | card right | 29 | nothing new appeared, which is the correct result |
| ob-shop / ob-name / ob-later | no card | 31-36 | onboarding stayed on "आपकी दुकान का नाम क्या है?" through all three, including "बाद में" |

The top-right hint shows "मराठी..." while it is working on Hindi audio. The UI itself did not switch.
