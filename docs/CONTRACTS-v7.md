# v7 contracts: hands-free voice, split screen, answers to any question

13 Dec 2026, competition day. Owner's words: "The voice breaks, it doesn't listen in full, I have to do taps and touches, it processes information already without assimilating. I wanted a two split screen, vertical split wherein upper part matches and provides options and lower is the exact one that one can tap and go ahead. It not only does data in and out, also answers any questions, it should be seamless, non jittery, non tappy."

## The flow (web and iOS alike)

1. The app listens all the time while the home screen is open (no tap to start). A tap anywhere on the top half pauses or resumes; a quiet mic icon shows the state.
2. While the owner speaks, nothing is committed. The top half shows what is being understood and the options; the bottom half shows the one proposed action.
3. A sentence ends only at an endpoint: about 1.2 s of silence after speech (energy-based voice activity on the audio, not the recognizer's own stop) or a spoken end word. The recognizer restarting, dropping out or timing out never ends a sentence; the session silently restarts and keeps the words heard so far.
4. At the endpoint the sentence is read once (interpret with hints). Three outcomes:
   - an entry, order or command that is complete and firm (kind, customer, amount for entries; lines for orders): the bottom card shows it with a 3-second countdown ring, then saves by itself. Saying "nahi / no / cancel" or tapping the card's cancel stops it; saying "haan / yes / theek hai" or tapping the card saves at once. After saving, "undo / galat / wapas" undoes the last one.
   - incomplete (who or how much is missing): the card shows the gap and the app asks one short question (spoken in the AI voice and written); the next sentence fills it.
   - a question ("Ramesh ne is mahine kitna diya?", "aaj kitni bikri hui?", "sabse zyada baaki kiska hai?", "kya mujhe kal doodh mangwana chahiye?"): rules answer what they can (balance, period totals, dues); anything else goes to `ask()`. The answer appears in the top half (big, plain) and is spoken. No card.
5. Then it listens again. No tap needed anywhere in the loop.

## Layout (home, phone portrait; desktop: same two halves side by side is NOT wanted, keep top/bottom)

| Half | Content | Rules |
|---|---|---|
| Top (about 55%) | While speaking: the understanding (kind icon and word, faces matched, amount as notes, dishes), then option chips under it: other customers that match, other amounts heard, other kinds, menu matches. After a question: the answer text, large. Idle: today's totals line and the rotating greeting, small | Fixed height; content changes by opacity/transform only; never shows the raw transcript; chips are optional taps that pin hints (they never stop listening) |
| Bottom (about 45%) | The exact action card: the ticket (stub with kind colour, face, name, number, amount with notes, items), its countdown ring, and two big targets: save (the card itself) and cancel (a smaller x). Idle: a calm "speak" cue | Fixed height; one card at a time; ≥ 64 px targets; saved card prints out (the existing ticket print), then the half returns to idle |

Dock (customers, day end, calendar/menu) stays below. Settings, language button and keyboard stay in the header. Typing: the keyboard opens a text field whose sentences take the same path.

## Voice engine API (src/voice.js; iOS mirrors it)

```js
initVoice(hooks)        // hooks as today, plus:
//   onUtterance(text, meta)  the sentence after an endpoint: { lang, prob, english, source, ms }  (replaces acting on onFinal)
//   onInterim(text, meta)    preview only; never commit from it
//   onListening(state)       'on' | 'paused' | 'off' (no mic / denied)
startContinuous()       // listen until paused; restarts the recognizer on end/error/no-speech silently, keeps words
pauseContinuous() / resumeContinuous()
VAD = { endSilenceMs: 1200, minSpeechMs: 300, ... }   // exported for tests
```
- Mic stays open across sentences where the platform allows; the TTS reply pauses capture and resumes after.
- AI listening (partials every 1.5 s, final on endpoint) keeps working; on iPhone Safari the AI path is primary.

## Answers (server + client)

`POST /api/ask` JSON `{ question, lang, context }` → `{ answer, lang }` (plain text, at most about 60 words, in the asked language; numbers only from `context`). `context` is built on the phone by `src/context.js` `askContext(state, { now, question })`: shop name and business type, today / this week / this month totals (credit, payments, sales, order count), top 10 dues (name, number, balance), the customers whose names occur in the question with their last 10 entries, today's orders summary, the menu (names, prices) for a restaurant. No phone numbers, no UPI ID, no photos. Gemini `gemini-flash-latest` generateContent with a system instruction: answer only from the context for anything about the shop; general questions (e.g. how to price, what to stock) may use general knowledge but must say so; never invent numbers. 503 without `GEMINI_API_KEY`, 400 bad input, per-IP rate limit, no question or answer text in logs. Client `src/ask.js` `ask(question, { lang })` → `{ answer } | null` (12 s timeout, offline → null, then the app says it cannot answer offline).

Rules first: `interpret()` gains intent `question` for sentences that are questions but no known command (question words in all 11 languages, a trailing "?", "kya/kitna/kaun/kab/kaise/kyun"...), carrying the text.

## Ownership today

| Worker | Files |
|---|---|
| Voice | src/voice.js, src/stt.js, src/ondevice.js, test/voice-*.test.js |
| Split screen | src/app.js, src/live.js, src/stage.js, src/views.js, src/ui.js, styles.css, index.html, src/i18n.js, test/e2e.mjs, test/ui-*.test.js |
| Answers | server.js (/api/ask only), src/ask.js, src/context.js, src/commands.js (question intent), src/lexicon.js, test/ask*.test.js |
| iOS | ios/ only (not ios/BolKhata/Resources/engine.js) |
