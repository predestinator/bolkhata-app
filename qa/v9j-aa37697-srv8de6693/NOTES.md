# voice-qa rerun: app aa37697 on server 8de6693 (13 Dec, 12:49)

| Step | Verdict | s | What I saw |
|---|---|---|---|
| credit-full | none | - | the app opened "Paused. Tap here to listen." (02) |
| say-haan | none | - | "Say that again?" (05) |
| pause-name | right | ~4 | "Ramesh Patil, How much?" (08) |
| pause-rest | right | ~4 | Ramesh Patil ← ₹200 (09) |
| correction | wrong | - | "Say that again?"; it stayed at ₹200 (11) |
| haan-2 | wrong | - | "Say that again?"; not saved (13) |
| payment | wrong | ~4 | Ramesh's open card became ₹500; Imran and "paid" were lost (15) |
| haan-3 | saved (wrong entry) | ~3 | "Saved · Gave credit · Ramesh Patil ₹500 · Now due ₹715" (17) |
| missing-who | right | ~4 | "₹120 · Credit · Who?" (19) |
| fill-who | right name, auto-saved | ~4 | flashed Lakshmi, then "Saved · Meena Deshmukh ₹120" without a हाँ (20-21) |
| cancel | right-ish | ~3 | "Last entry removed." It undid the saved Meena ₹120 (23) |
| english | right | ~4 | Meena Deshmukh ← ₹200 (25) |
| question | wrong | ~15 | the Meena ₹200 card vanished unsaved; later: "Your question was cut off… total dues right now are ₹3529 across 7 customers." (27-29) |
| silence-check | right | - | no phantom; the late answer to the question landed here |
| ob-shop / ob-name / ob-later | none | - | listening, but stuck on the shop question; "बाद में" did not skip (31-36) |
