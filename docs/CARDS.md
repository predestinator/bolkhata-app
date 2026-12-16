# Cards: whatever is said becomes a card (v10 contract)

Sahil, 17 Dec 2026: "Whatever is happening, it should create a card from it. It needs its own language understanding and
intuition, not keyword lists." The website is always listening, with mute and keyboard buttons, in a liquid-glass style. It
takes the next step (booking a taxi adds a pill on the home screen that stays until the trip is done and can be moved to the
left). Swiping left shows all active sessions and, below them, every transaction in categorised, searchable folders. A "Meme,
coming soon" area is where the app will be managed. Demo only: no real payments, bookings or messages.

## Understanding (server, POST /api/card)

Two small model calls run in parallel; the app's own code builds the card.

| Step | Model | Tokens (target) | Output |
|---|---|---|---|
| What kind of thing is this | Gemini Decisions API, `gemini-decision-1`, one `choice` question over `KINDS` | about 450 in, 0 out | `kind` |
| The details | Gemini 3.5 Flash-Lite, structured output, one flat schema of short nullable strings, `maxOutputTokens` 80, temperature 0, minimal thinking | about 250 in, under 60 out | `slots` |
| The card | `src/cards.js`, pure code, no model | 0 | `CardSpec` |

If Decisions is missing or unsure (probability under 0.5), Flash-Lite's own `kind` field is used. If both models are
unavailable (no key, offline, rate-limited), `localUnderstand(text)` in `src/cards.js` gives a best-effort kind and slots so
the demo still works; it is a fallback only, never the main path.

### Kinds (`KINDS`)

`ride` (taxi, auto, cab), `train`, `flight`, `bus`, `food` (order a meal), `grocery`, `shopping`, `recharge` (mobile, DTH),
`bill` (electricity, water, gas), `transfer` (send money), `udhaar` (credit given at the shop), `payment` (money received),
`reminder`, `appointment` (doctor, salon, meeting), `hotel`, `movie`, `question` (an answer card), `note` (anything else
worth keeping).

### Slots (one flat schema, every field a short string or null)

`title` (3-6 words, in the speaker's language), `from`, `to`, `when` (as said), `who` (a person), `what` (the item or
service), `qty`, `amount` (digits only), `place`, `note`, `lang` (hi, mr, en, …).

### Request and reply

```
POST /api/card  { text, lang?, prior?: { kind, slots } }
200 { card: CardSpec, source: 'model' | 'local', tokens: { in, out } }
400 bad text, 413, 415, 429 (Retry-After)
```

`prior` lets a follow-up ("make it a sedan", "no, to Bhopal") change the last card instead of starting over: the model sees
the prior kind and slots, and a reply that keeps the kind merges its non-null slots into the prior ones.

## CardSpec (src/cards.js, `buildCard(kind, slots, { text, lang, now })`)

```
{
  id,                 // 'c' + base36 time
  kind, category,     // category: travel | food | shopping | bills | money | udhaar | reminders | other
  lang, heard,        // heard: the words as said
  title, subtitle,    // subtitle: one line (for example "Haryana → Madhya Pradesh · Tomorrow")
  icon,               // one of ICONS (a key the client maps to an inline SVG): car, train, plane, bus, food, cart, bag,
                      // phone, bolt, send, book, coin, bell, calendar, bed, film, spark, note
  fields: [{ label, value }],            // up to 6, never one row per word
  options: [{ id, title, detail, price }],// up to 4 demo choices (trains, cab types, flights, dishes, plans); [] if none
  pick: 0,                                // the option chosen by default
  total: number | null,                   // rupees, demo
  action: { label, confirm: 'slide' | 'tap' } | null,
  session: { label, icon, steps: [{ text, ms }] } | null   // what happens after confirm, played on the client;
                                                           // the last step is the done state: { text, ms: 0, done: true }
  slots,              // the cleaned slots the card was built from: send back as prior: { kind, slots } for a follow-up
  ledger?,            // udhaar and payment only: { who, amount, kind: 'credit' | 'payment' } for st.entries
}
```

Demo data (train names and times, cab types and fares, flights, dishes, plans) is generated deterministically from the
slots (a seeded hash of from/to/what), so the same sentence gives the same card. Everything says it is a demo; nothing is
booked, paid or sent.

## Client (the home screen at `/`)

- Always listening (the existing voice pipeline, `src/voice.js`); a mute button and a keyboard button in a glass bar.
- The card appears as a liquid-glass card; options are glass rows to tap; `confirm: 'slide'` is a slide-to-confirm control.
- Confirming starts the session: a glass **pill** at the top of the home screen ("Cab · driver 4 min away") that advances
  through `session.steps`, stays until the last step, and can be dragged; let go near the left edge and it docks there.
- Finished sessions and confirmed cards without a session become **transactions** (stored locally).
- **Swipe left** (or the edge handle) opens the panel: active sessions first, then transactions grouped into folders by
  `category`, with a search box (`POST /api/find { q }` → `{ category | null, words }`: Decisions picks the folder; the
  client also matches the words locally).
- **Meme, coming soon**: a tile in the panel; the place to manage the app later.
- Udhaar and payment cards also write the shop ledger (the existing `st.entries`), so the khata keeps working.
