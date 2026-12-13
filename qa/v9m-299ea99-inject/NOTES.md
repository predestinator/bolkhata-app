# voice-qa on ios-v9m 299ea99 with INJECT=1 (clean audio, mic shut), 13 Dec, 13:00

ci.sh passed: 272 tests. The same build is installed on Sahil's iPhone.

| Step | Verdict | s | What I saw |
|---|---|---|---|
| credit-full | wrong | ~4 | "₹30 · Credit · Who?"; it should be Ramesh ₹120 चावल (03) |
| say-haan | none | - | "Say that again?" (05) |
| pause-name | right-ish | ~1 | Ramesh was filled onto the ₹30 ticket (06) |
| pause-rest | right | ~1 | board with Ramesh selected; Ramesh Patil ← ₹200 (08) |
| correction | right | ~4 | ₹250 (11). The UI switched to Telugu from shot 10 on |
| haan-2 | wrong | - | a stray Telugu answer paragraph (12), then "మళ్ళీ చెప్పండి?"; not saved (13) |
| payment | right | ~4 | Imran Shaikh → ₹500, green arrow (paid) (15) |
| haan-3 | right | ~3 | ticket counter 2→3; the Imran card was gone, so it was saved (17) |
| missing-who | wrong | ~1 | the open Ramesh ₹250 card was overwritten to ₹120 (18) |
| fill-who | right-ish | ~4 | Meena ₹120, but Ramesh's ₹250 was lost (21) |
| cancel | right | ~1 | card cleared (22) |
| english | right | ~4 | Meena ₹200 (25) |
| question | wrong | ~6 | the answer was cut to "ఈ రోజు మొత్తం", in Telugu (27) |
| silence-check | right | - | |
| ob-shop / ob-name / ob-later | none | - | onboarding in Telugu, stuck on the shop question |
