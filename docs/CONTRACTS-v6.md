# v6 contracts: live suggestions, restaurant menus, language confirmation, Gemini Decisions

The fixed interfaces between the parallel workers of 12 Dec 2026. Change one only by telling the bk session.

## The owner's asks (Sahil, 12 Dec 2026)

| Ask | Meaning for the build |
|---|---|
| Suggestions while speaking | While the mic is live, show tappable suggestions: people, things to do (credit, payment, balance, order...), prices/amounts, menu items. Tapping one never stops listening and never locks the result; it adds context (a hint) the final reading uses. Deterministic and fast (rules, every interim result). The live ticket at the bottom can be tapped to accept early |
| Gemini Decisions API | Closed-set decisions with probabilities (`POST https://generativelanguage.googleapis.com/v1beta/decisions`, model `gemini-decision-1`, header `x-goog-api-key`, secret `GEMINI_API_KEY`, server-side only). Use it to pick people/items/kind early from partial speech and to tell which language is spoken, instead of chat-style LLM calls |
| Restaurants and menus | A business type `restaurant`: a menu, spoken orders ("do masala dosa aur ek filter coffee"), menu suggestions for vague asks ("kuch meetha", "something spicy", "like paneer"), demo data. Hands-free order capture |
| Language confirmation | While the owner speaks, give it a moment, confirm the language, then switch the whole app. If not confident, use the default language (the owner's chosen one, else English) |
| Demo reset | A visible way to start from scratch and to load a demo (kirana or restaurant) |
| API / automation / POS | Settings section "Connect": BolKhata API, automations, connect to any POS, each marked "Coming soon" in plain text (no pill chips) |
| iOS polish | No jitter, no overlapping letters, onboarding laid out properly |

## Engine (src/, plain ESM, runs in browsers and JavaScriptCore; bundled for iOS)

```js
// src/suggest.js
suggest(text, ctx) -> {
  people:  [{ id, name, nameDev, no, score, why }],   // up to 3, score 0..1, why: 'name' | 'number' | 'recent' | 'due'
  actions: [{ kind, score }],                          // up to 3; kind: 'credit' | 'payment' | 'balance' | 'remind' | 'order' | 'register' | 'close'
  amounts: [{ value, why }],                           // up to 3; why: 'heard' | 'price' | 'usual'
  items:   [{ id, name, price, qty, score }],          // up to 5 (menu items heard or suggested; also kirana goods with a known price)
}
// ctx = { customers, entries, menu, business: 'kirana' | 'restaurant', lang, hints, now }
// Pure and fast (< 5 ms for 200 customers, 200 menu items). Same input, same output.

// Hints: what the owner tapped while speaking. Fill gaps and settle ambiguity; explicit words win.
interpret(text, customers, { uiLang, hints: { customerId?, kind?, amount?, items?: [{ id, qty }] }, menu?, business? })
senseDeal(text, customers, { uiLang, hints, menu, business })

// src/menu.js
DEMO_MENU                       // ~40 items, restaurant demo (south + north Indian + drinks + sweets)
// item: { id, name: { en, hi, ... }, aliases: [..any script..], price, course: 'starter'|'main'|'bread'|'rice'|'dessert'|'drink'|'snack', tags: ['veg'|'nonveg'|'spicy'|'sweet'|'cold'|'hot'|'jain'|'fried'|'light'...] }
parseOrder(text, menu, { lang }) -> { lines: [{ itemId, qty }], vague: [{ want, suggestions: [itemId] }], done: bool, table: number|null }
suggestFromMenu(text, menu, { lang, limit }) -> [itemId]   // "kuch meetha" -> sweets; "like paneer" -> paneer dishes
orderTotal(lines, menu) -> number

// src/langpolicy.js
langDecision(evidence, { current, fallback, minProb = 0.75, minMs = 2000 }) -> { lang, confirmed, switch, reason }
// evidence: [{ lang, prob, ms, source: 'ai' | 'script' | 'words' }], newest last. Script evidence (Tamil letters...) is near-certain;
// AI evidence counts at prob >= minProb after minMs of speech; words (hi/mr/en) need two agreeing sentences.
// Not confident by the end of the sentence -> lang = fallback (settings.defaultLang, else 'en'), switch only if it differs.

// demo builders
demoState(kind = 'kirana' | 'restaurant', now) -> full state (customers, entries, menu, orders, settings.business)
```

State additions (web localStorage and iOS SwiftData + backups, backup `v: 3`, readers accept 2 and 3):
- `settings.business`: `'kirana'` (default) or `'restaurant'`
- `settings.defaultLang`: the owner's language (onboarding sets it), fallback `'en'`
- `menu`: `[item]` (empty for kirana)
- `orders`: `[{ id, at, table, lines: [{ itemId, qty, price }], total, status: 'open' | 'paid' | 'khata', customerId }]`; an order put on a customer's khata also writes a credit entry for that customer

## Server (server.js) and client speech (src/stt.js, src/voice.js)

| Endpoint | Request | Response |
|---|---|---|
| `POST /api/lang` | multipart: `audio` (first 2-6 s of speech, ≤ 1 MB), `current` (code) | `{ lang, prob, probabilities: { code: p } }` via a Decisions `choice` over the 11 languages; 503 `{error:'no-ai'}` without `GEMINI_API_KEY` |
| `POST /api/understand` | JSON `{ text, lang, people: [{ id, name }] ≤ 100, items: [{ id, name }] ≤ 200, kinds: [..] }` | `{ kind: { choice, probabilities }, customer: { choice, prob } or null, items: { id: p } }` via Decisions (`choice` for kind and customer with a `none` option, `noul` per item); 503 without key |
| `POST /api/listen` | unchanged | unchanged; provider Sarvam when `SARVAM_API_KEY`, else Gemini (`gemini-flash-latest` generateContent transcribes the audio and gives an English copy; Decisions gives the language) when `GEMINI_API_KEY`, else 503 |
| `GET /api/config` | | `{ server, wispr, ai, gemini, tts }`: `ai` = Sarvam or Gemini can listen; `tts` = the AI voice can speak (Sarvam only). Clients use `tts ?? ai` for the voice |

Per-IP rate limits like the existing ones; no text or audio in logs; keys never in responses. CI copies GitHub secrets `GEMINI_API_KEY`, `SARVAM_API_KEY`, `WISPR_API_KEY` into fly secrets on deploy.

Client: while listening, `voice.js` records the first ~2.5 s and posts it to `/api/lang` (again at ~5 s if unsure) and calls hook `onLangHeard({ lang, prob, ms })`; app code feeds that into `langDecision` and, on a confirmed switch, switches the app and restarts the recognizer in the new locale for the rest of the sentence.

## iOS

Same engine (bundled), same endpoints. Launch arguments for screenshots on CI: `-BKScreen onboarding|home|live|check|customer|settings|dayend|menu|order`, `-BKLang <code>`, `-BKDemo kirana|restaurant`, `-BKReset 1`.
