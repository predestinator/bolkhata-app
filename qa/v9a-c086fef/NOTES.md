# voice-qa on ios-v9a c086fef (13 Dec, 11:28)

ci.sh passed: 158 tests. Run with main's voice-qa.sh, SIM_UDID set to "iPhone BolKhata CI", demo kirana.

| Problem | Shots |
|---|---|
| Hindi speech is transcribed as English. Chips read "No Exact", "But It", "Hi Sorry", "I Think". The demo book is in English, and the language gate keeps it there, so no Hindi sentence became a deal card. | 07, 09, 11, 29 |
| No deal card ever appears in the bottom half in 36 shots. The English line "Meena two hundred credit" showed only top-half chips (Credit ₹200 Meena, then ₹2), then "Which customer?". Today stayed at "₹45 credit, ₹200 paid" for the whole run. | 21-27 |
| Onboarding stayed on "What is your shop called?" through "श्री गणेश किराना" and "सुनील". Only "बाद में" moved it, and that opened a language picker. | 30-36 |
| The idle carousel fills the top half with large blurred letter art (அ, অ, scattered dots) between steps. | 06, 12, 15, 19 |

| Earlier problem | Fixed? |
|---|---|
| Language flips | Yes, no flips. But the UI is now stuck in English for a Hindi speaker |
| Phone number leaks into the ledger | Not exercised by voice-qa |
| Phantom card with no speech | Yes, none seen, including the silence check |
| Short "हाँ" lost | Can't tell. A "✓ Yes" chip showed once, but there was never a card to save |
| Name before a pause dropped | No. "रमेश को" was read as "No Exact" |
| Permission sheet after the first answer | Yes, none appeared. voice-qa pre-grants the mic |
| -BKDemo shows onboarding | Yes, the demo opens straight to home |
