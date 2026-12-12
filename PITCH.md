# BolKhata: 90-second pitch

Run it locally with `node server.js`, open http://localhost:8080 in Chrome. Before going on stage: Settings, check "On-device speech" says Ready
(tap Download once on shop Wi-Fi if it doesn't), turn off "Keep listening without tapping", leave "Speak replies aloud" on.
If the hall is noisy or the mic is unreliable, use Settings, "Play demo": it plays the same story by itself and restores the data after.

| Time | Say or do | What the room sees |
|---|---|---|
| 0:00 | "Sixty million small shops keep credit in a notebook. Many owners don't read well. Apps ask them to type." | The counter: today's credit in red, payments in green, total due drawn as real notes. Faces with red rings. |
| 0:10 | Tap the mic: "रमेश भाऊ, दो किलो चावल, एक सौ बीस, उधार में लिख दो" | While speaking: Ramesh's face, a rice picture moving from the shop to him, red. ₹120 appears as a ₹100 and a ₹20 note. Solid red at "उधार". |
| 0:25 | "हाँ" | Saved, his ledger opens, the app says the new balance. |
| 0:35 | "इमरान ने पाँच सौ जमा किए" | Turns green at "ने", before the amount. A ₹500 note moves to the shop. "हाँ". |
| 0:45 | Tap the notes pad: ₹100, ₹20, ₹20, take one ₹20 back | No typing, no reading: the amount is built the way cash is counted. |
| 0:55 | "रमेश को याद दिलाओ" | Reminder in Ramesh's own language with a UPI link; WhatsApp or the phone's share sheet. |
| 1:05 | Turn on airplane mode, reload | It still opens and works. Speech runs on the phone; nothing went to a server. |
| 1:15 | "No account, no key, no typing. Hindi, Marathi, English. Open it and speak." | Settings: on-device speech Ready, on-device AI status, backup. |

Questions you will get

| Question | Answer |
|---|---|
| What if it hears wrong? | Nothing is saved until the owner says "हाँ" or taps the tick. The card shows face, goods and notes, so a wrong customer or amount is visible without reading. |
| Does it need internet? | No. On Chrome with the on-device model, recognition is on the phone. Without it, the browser's own recognizer is the fallback. |
| Where is the data? | On the phone (localStorage and IndexedDB). Backup is a file the owner keeps. |
| What about hard sentences? | The rule parser handles shop speech; when it can't, the phone's built-in model rewrites the sentence into a plain command, and the owner still confirms it. |
