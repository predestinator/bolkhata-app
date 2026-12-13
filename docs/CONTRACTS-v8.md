# v8: calm and accurate (changes on top of v7)

13 Dec 2026, after Sahil used the competition build on his iPhone: "it doesn't get things clearly or accurately, the top screen should run with options as soon as I speak, the bottom screen should wait for the final things to become, I feel am hasted and rushed to operate the app, understand human, also the onboarding is sus I had to constantly type and tap and figure my way out."

## Pacing (web and iOS)

| Rule | Before (v7) | Now |
|---|---|---|
| Top half | Options mostly after the sentence | Options from the first words: every interim result (on-device words at once, AI partials every 1.5 s) updates the understanding and the chips; they settle, never flicker (an option stays at least 600 ms unless replaced by a better match of the same kind) |
| Bottom half | Draft card while speaking, 3-second auto-save ring | Empty and calm while the owner speaks (a quiet "listening" cue only). The card appears only after the sentence is final and read. **No auto-save by default**: the card waits. Saving: say "haan / save / theek hai / ho gaya / likh do" (all 11 languages), or tap the card. "nahi / cancel / galat" or the x clears it. A new deal spoken while a card waits: the waiting card is kept above as "waiting" and the new one becomes active; nothing is lost silently. Settings has "Save by itself after a pause" (off) for owners who want it |
| End of sentence | 1.2 s of silence | Adaptive: 1.8 s of silence by default; 3.0 s while the sentence so far is incomplete (a name without an amount, an amount without a name, "aur" / "and" / "phir" at the end); 0.9 s for a one-word reply to a question (haan, nahi, a number, a name) |
| Questions the app asks | Spoken right away | Spoken once, short, after a 400 ms beat; never talk over the owner (if speech starts, the app stops speaking) |

## Accuracy

1. Transcript: when online, the AI listener's final text (Sarvam saaras:v4, whole sentence) is the source of truth; on-device words are only for the live preview.
2. Reading: the rule engine reads it first. If the result is not complete and firm, or the AI and on-device texts disagree on names or numbers, ask the server: `POST /api/parse` → structured reading, and use it when its confidence is higher.

`POST /api/parse` JSON `{ text, english?, lang, business: 'kirana'|'restaurant', customers: [{ id, name, nameDev?, no }] (≤ 300), menu: [{ id, name }] (≤ 200) }` → `{ intent: 'entry'|'order'|'balance'|'period'|'dues'|'register'|'remind'|'undo'|'confirm'|'cancel'|'question'|'unknown', kind: 'credit'|'payment'|null, customerId: string|null, newName: string|null, amount: number|null, items: [{ name, qty, unit }], lines: [{ itemId, qty }], period: 'today'|'week'|'month'|null, confidence: 0..1 }`. Gemini `gemini-flash-latest` with a JSON response schema; the model may only pick customer and item ids from the lists given; amounts only from the words. Per-IP rate limit, 6 s timeout, no text in logs, 503 without the key. Client (web) `src/parse.js` `parseAI(text, { english, lang, state })` → reading or null (offline / timeout).

## Onboarding (voice first, no typing needed)

- The app speaks each question and then **listens by itself** (no tap). The owner just answers.
- Language: the first thing the owner says picks the language (any language; no language question unless unsure).
- Questions: shop name, then the owner's name; UPI or phone is optional and offered as "later" by default. At most 3 questions.
- After each answer the app reads it back in one short line and moves on; "nahi / galat" redoes that one; "baad mein / skip" skips it. Silence for 8 s repeats the question once, then moves on with a sensible default.
- Typing is a fallback only: the big keyboard button stays, nothing requires it.
- One screen, large text, the same calm two-half look as home (question on top, the heard answer as a card below).

## Ownership

| Worker | Files |
|---|---|
| Server parse | server.js (/api/parse only), src/parse.js, test/parse.test.js |
| Web | src/app.js, src/live.js, src/split.js, src/stage.js, src/views.js, src/onboard.js, src/voice.js, src/stt.js, styles.css, index.html, src/i18n.js, test/e2e.mjs, test/ui-*.test.js, test/voice-*.test.js |
| iOS | ios/ only |
