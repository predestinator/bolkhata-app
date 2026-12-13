# voice-qa: app v9s f7ffdf8, server 70c5813 (Decisions yes/no + credit/paid), inject (13 Dec, 13:59)

The b5cc750 deploy started around 14:02, so the fresh-start shots (30-36) are not judged. The core run gets 13 of 14 right, the best so far.

| Step | Verdict | s | What I saw |
|---|---|---|---|
| credit-full | none | - | the app opened "Paused. Tap here to listen." (02) |
| say-haan | none | - | |
| pause-name | right | ~1 | "Ramesh Patil, How much?" (an odd "₹210" chip) (06) |
| pause-rest | right | ~4 | Ramesh Patil ← ₹200 (09) |
| correction | right | ~4 | ₹250 (11) |
| haan-2 | right | ~3 | "Saved · Gave credit · ₹250 · Now due ₹715" plus Receipt? (13) |
| payment | right | ~4 | Imran Shaikh → ₹500, Paid (15) |
| haan-3 | right | ~1 | "Saved · Got paid · Imran ₹500 · Now due ₹-605" (16) |
| missing-who | right | ~4 | "₹120 · Who?" (19) |
| fill-who | right | ~1 | Meena Deshmukh ← ₹120. No shop-name hijack: the v9s fix holds (20) |
| cancel | right | ~4 | cleared (23) |
| english | right | ~4 | Meena ₹200 (25) |
| question | right | ~6 | "Today ₹545 / ₹1,200 · 6 entries" (27) |
| silence-check | right | - | no save |
