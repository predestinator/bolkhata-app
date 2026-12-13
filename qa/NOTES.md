# Simulator QA: iOS v8, 13 Dec 2026

The app was built by `ios/scripts/ci.sh` from ios-v8 77a0d8d, which has the same iOS code as main 4d58b5f. It ran on the "iPhone BolKhata CI" simulator (iPhone 17 Pro, iOS 27.0) and was launched with `-BKReset 1 -BKDemo kirana`. I spoke from the Mac's speakers with `say -v Lekha` (Hindi) and `say -v Samantha` (English), and the simulator heard it through the Mac's built-in mic. This was observation only, with no code changes.

Caveat: simulator speech recognition goes over the network (the log shows "No Assistant asset for language hi-IN"), and the speaker-to-mic path adds echo. Some of the latency below may be the setup, not the app. The language flips, lost confirmations and leaked numbers do not depend on timing.

## Top problems

| # | Problem | Seen in |
|---|---|---|
| 1 | The language flips while a Hindi speaker talks. Saying "नहीं" switched the whole UI to Marathi ("भाषा बदलली: मराठी"). One English sentence switched it to English ("Switched to English"). The answer to a Hindi question came back in Marathi grammar ("₹45 उधार गेले, ₹200 जमा झाले") under a "हिन्दी" label. | 12, 13, 26, 28 |
| 2 | A phone number spoken at the onboarding UPI step became a ₹98,76,54,321 credit card on the home screen, shown as "×1975308 ₹500" notes. The onboarding answer leaked into the ledger, and nothing questions an amount that large. | 08-10, 14 |
| 3 | Cards appeared that nobody spoke: "उधार दिया · G · नया ग्राहक · ₹6,264". This is likely the app hearing its own voice or the room. It also paused the real card. | 11 |
| 4 | Short confirmations get lost. I said "हाँ" 3 times and no card was saved. Cards pile up in the waiting strip ("Who? ₹120", "Ramesh Patil ₹250 Waiting +1", Meena ₹200 active). Today's totals never moved from "₹45 उधार, ₹200 जमा". | 19, 26, 28 |
| 5 | A name before a pause is dropped. "रमेश को" … "दो किलो चावल एक सौ बीस उधार" gave a card "कौन? ₹120, 2 kg चावल". Saying "रमेश" next did not fill that card. It became a separate Ramesh card later, and the ₹120 card stayed orphaned as "Who?". | 15-18, 24 |

## Other notes

| Item | What I saw |
|---|---|
| Speech permission | iOS asked for speech recognition only after the first answer had been spoken, so that answer was lost. Ask before the first listen. | 
| Onboarding read-back | The shop name and owner name were accepted without any echo of what was heard. With the demo flag, the shop then showed as "Shree Ganesh Kirana", so I couldn't check whether the answers were saved. |
| `-BKDemo kirana` | Onboarding still appears first. The demo data shows up only after onboarding. |
| Latency | It took 10–20 s from the end of speech to the card. Results arrived after the next sentence, so they were applied out of order. Meena's card pushed Ramesh's ₹250 into waiting before "हाँ" landed. |
| Correction | "दो सौ उधार" then "नहीं, ढाई सौ" correctly became ₹250 for Ramesh Patil, just late. |
| Mixed-language screens | A Hindi question ("किस ग्राहक का? नाम या नंबर बोलिए") appeared under a Marathi status line ("ऐकतोय. फक्त बोला."). |
| Status shown twice | "सुन रहा हूँ..." appears both as the status line and as a dashed chip directly under it. |
| Visual glitches | A large blurred glyph sits in the top half (24). The chip row runs off the right edge (10, 16). The onboarding question shows a faint ghost layout behind it while listening (02). |
| Imran payment | "इमरान ने पाँच सौ दिए" never showed a card within 60 s. |
| Idle carousel | The top half rotates "this app has no language" in Telugu, Urdu, Punjabi and Malayalam while a card is waiting. That's distracting when it should show the question. |

## Steps

| Shot | Said | Top half | Bottom card |
|---|---|---|---|
| 01 | (launch) | Onboarding 1/3: "आपकी दुकान का नाम क्या है?" | Mic, "दबाइए और जवाब बोलिए" |
| 02-03 | "शर्मा किराना स्टोर" | "सुन रहा हूँ..." | Speech permission sheet appears after the answer |
| 04-05 | same again | Moves to 2/3 "आपका नाम क्या है?" | Hint "बदलना हो तो नहीं…" |
| 06-07 | "सुनील शर्मा" | 3/3 "UPI आईडी या फ़ोन नंबर?" within ~1.3 s | Mic idle, then listens again by itself |
| 08-10 | "नौ आठ सात छह पाँच, चार तीन दो एक शून्य" | Home, ₹98,76,54,321, language Marathi → English | "Gave credit · Who? · ₹98,76,54,3…" |
| 11 | (nothing) | "सुन रहा हूँ…" twice | New card "G · ₹6,264", the ₹98 cr card paused |
| 12-13 | "नहीं" ×2 | "रद्द केले.", "भाषा बदलली: मराठी" | ₹6,264 gone, the ₹98 cr card returns and stays |
| 14 | (tap ✕) | Shree Ganesh Kirana, "आज ₹45 उधार, ₹200 जमा" | Empty, "हिशोब, ऑर्डर किंवा प्रश्न बोला" |
| 15-17 | "रमेश को" … "दो किलो चावल एक सौ बीस उधार" | "किस ग्राहक का? नाम या नंबर बोलिए" | "उधार दिले · कोण? · ₹120 · 2 kg चावल" |
| 18-21 | "रमेश", "हाँ", "दो सौ उधार", "नहीं, ढाई सौ" | Language-tagline carousel, nothing changes | Same ₹120 card |
| 22-24 | "Meena two hundred credit", "इमरान ने पाँच सौ दिए" | Later: "रमेश पाटील, ₹250 उधार। सही है?" | Ramesh Patil ₹250, the ₹120 card waiting |
| 25-26 | "हाँ" | "Switched to English", "Meena Deshmukh, ₹200 credit. Is that right?" | Meena ₹200, Ramesh ₹250 waiting |
| 27-28 | "आज कितनी बिक्री हुई?" | "आज ₹45 उधार गेले, ₹200 जमा झाले." under "हिन्दी" | Meena ₹200 still unsaved |

I didn't do the onboarding run with no flags separately, because onboarding already showed with the demo flags.
