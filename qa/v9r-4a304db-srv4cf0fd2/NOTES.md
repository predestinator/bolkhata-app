# voice-qa rerun: app v9r 4a304db, server 4cf0fd2, inject, no deploy during the run (13 Dec, 13:36)

12 of 15 steps right, the best so far. The silence auto-save is fixed. The run started from an EMPTY book in English ("Today ₹0 credit, ₹0 paid", ticket counter 0), so -BKDemo kirana did not load and every customer was "New customer".

| Step | Verdict | s | What I saw |
|---|---|---|---|
| credit-full | partial | ~4 | "Credit · 120 chawal · Who?": the amount was folded into the item and the name was lost (04) |
| say-haan | none | - | correctly waits |
| pause-name | right | ~1 | Ramesh filled in (06) |
| pause-rest | right | ~4 | Ramesh ← ₹200 (09); phantom items "Dosa" and "soda" flashed at 08 |
| correction | right | ~1 | ₹250 (10-11) |
| haan-2 | right | ~1 | "Saved · Gave credit · Ramesh ₹250" plus a "Receipt?" button (12) |
| payment | right | ~4 | Imran → ₹500, Paid, green (15) |
| haan-3 | right | ~1 | "Saved · Got paid · Imran ₹500 · Now due ₹-500" (17) |
| missing-who | right | ~4 | "₹120 · Credit · Who?" (19) |
| fill-who | wrong | ~4 | "मीना" was taken as the shop name: "Shop: Meena" (21); the ₹120 card went back to Who? (22) |
| cancel | right | ~4 | cleared (23) |
| english | right-ish | ~4 | "Mina ← ₹200", created as a new customer (25) |
| question | right | ~6 | visual answer "Today ₹250 / ₹500 · 2 entries" (27) |
| silence-check | right | - | nothing saved; the counter stayed at 2 |
| fresh start | none | - | skeleton only (31-36) |

Good deck shots: 12 (saved, gave credit, receipt), 17 (saved, got paid), 15 (paid card), 27 (visual answer).
