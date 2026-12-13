# v9: one deal at a time, the top prompts, the bottom is final

13 Dec 2026. Agreed with Sahil: voice first and visual first for everyone in India, text later; "zap zap zoom, tak tak tak": speed, accuracy and reliability of actions above everything.

## The model

A deal has four slots: **who** (customer, or a new name), **kind** (credit, payment; order for restaurants), **amount**, **items** (optional). One deal is open at a time. Everything the owner says is applied to the open deal until it is saved or dropped.

```
Idle --speech--> Hearing        top fills slots live; the next missing slot pulses
Hearing --pause, complete--> Ready      bottom shows the final card; top asks "haan?"
Hearing --pause, missing---> Asking     top asks for the one missing slot (spoken once after >= 1.5 s quiet)
Asking  --words--> Hearing             the words fill that slot
Ready   --"haan"/tap--> Saved --> Idle   saved locally at once; ticket prints; undo stays available
Ready   --correction--> Ready           "nahi, dhai sau" replaces amount; "Imran nahi, Ramesh" replaces who
Ready   --"nahi"/"cancel" alone--> Idle
any     --question--> Answer --> Idle    top shows and speaks the answer
```

## Speed budget

| Moment | Target |
|---|---|
| First picture on top after the first word | < 300 ms (on-device words, rules engine < 5 ms) |
| A slot locks | the word that fills it, plus a tick ("tak") and a light haptic |
| End of turn when the deal is complete and the last word is a deal word or number | 0.7 s of quiet |
| End of turn when something is missing | no end: wait, and ask after 1.5 s of quiet |
| Final card after the end of turn (rules complete) | < 300 ms |
| Final card when the AI is needed (AI listener final, then parse) | < 2.5 s, the top shows "thinking" meanwhile |
| Save | instant, local, no network in the path |

## Reliability

- Save is local first, idempotent, always undoable ("undo / galat / wapas" and a visible undo for 10 s).
- The same deal twice within 10 s asks "do baar?" before saving.
- An amount more than 3 times this customer's usual, or above ₹10,000, always waits for an explicit "haan", even with auto-save on.
- Network only for understanding (AI listener, parse, answers); offline falls back to rules with the same flow.

## Accuracy

Three layers: on-device words for speed; the AI listener's final sentence (with customer names as key terms) as the source of truth when online; the rules engine, then Gemini parse when the rules are not sure. Names match by sound across scripts. Context priors per customer (usual items, usual amount, usual kind, time of day) fill suggestions: "Ramesh, doodh ₹60 phir se?" answered by "haan".

## One brain for web and iOS

The deal state machine lives in the shared engine (`src/session.js`, bundled into iOS): `createSession(ctx)` with `hear(interimText)`, `heard(finalText, meta)`, `tap(slot, value)`, `reply(text)`, and a state snapshot `{ state, slots: { who, kind, amount, items }, missing, prompt, corrections, ready, question, answerNeeded, endHint }`. The apps only render the snapshot and play ticks; they do not decide.
