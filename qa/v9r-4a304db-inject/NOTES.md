# voice-qa on ios-v9r 4a304db with INJECT=1, 13 Dec, 13:27, server e35233c. The same build is on Sahil's iPhone.

ci.sh passed: 335 tests. The UI was Hindi throughout. Best run so far: 10 of 15 steps right.

| Step | Verdict | s | What I saw |
|---|---|---|---|
| credit-full | none | - | the app opened as "रुका है। सुनने के लिए यहाँ दबाइए।" (02); skeleton only |
| say-haan | none | - | |
| pause-name | right | ~1 | "रमेश ← उधार [₹]" ticket (06) |
| pause-rest | right | ~4 | रमेश पाटील ← ₹200 (09); an odd "₹180" chip appeared at 08 |
| correction | right | ~4 | ₹250 (11) |
| haan-2 | right | ~1 | "सेव हो गया" plus a "रसीद?" receipt offer, "अब बाकी ₹465" (12) |
| payment | none | - | "इमरान ने पाँच सौ दिए" gave only the skeleton (14-17) |
| haan-3 | none | - | |
| missing-who | right | ~1 | "₹120 · उधार · किसको?" with faces (18-19) |
| fill-who | right | ~4 | मीना देशमुख ← ₹120 (21) |
| cancel | right | ~4 | cleared (23) |
| english | right | ~4 | मीना देशमुख ← ₹200 (25) |
| question | right | ~6 | visual answer "आज ₹295 / ₹200 · 3 एंट्री" (27) |
| silence-check | wrong | - | the Meena ₹200 card was saved with no हाँ: ticket 3→4, "आज ₹495 उधार" (29) |
| fresh start | none | - | banner "आपकी दुकान का नाम क्या है?"; the shop name, owner name and "बाद में" were ignored; skeleton only (30-36) |

Good deck shots: 12 (saved with the receipt offer), 19 (₹120 किसको? with faces), 21 (Meena card), 27 (visual answer).
