// Early reading of a sentence that is still being said: POST api/understand (Gemini Decisions on the server) picks the
// action, the customer and the menu items from what has been heard so far, with probabilities. Advisory only: the rule
// engine (suggest / interpret) still decides; this helps it settle ambiguity sooner.
//
//   understand(text, { lang, people, items, kinds }) -> Promise<reply | null>
//     text    the live words so far (interim results are fine; at most 500 characters are sent)
//     lang    our language code, optional
//     people  [{ id, name }]  most relevant first; the first 100 are sent
//     items   [{ id, name }]  menu items or goods; the first 200 are sent
//     kinds   subset of KINDS to choose between (all when omitted)
//     reply   { kind: { choice: kind | 'none', probabilities: { kind: p } },
//               customer: { choice: id, prob } | null,      the caller's own id; null when nobody from the list is meant
//               items: { id: p } }                          per item, how likely it is meant (0..1)
//   Debounced (UNDERSTAND.debounceMs): a newer call settles the pending one with null and aborts a request in flight,
//   so only the latest words reach the server. Answers are cached by text and context.
//   Resolves null at once when offline, when api/config has no gemini, during a back-off after a failure, or for
//   text too short to read. Never rejects.
//
//   cancelUnderstand()   settles any pending call with null and aborts its request (e.g. when listening stops)
import { serverConfig } from './stt.js';
import { isLang } from './langs.js';

export const KINDS = ['credit', 'payment', 'balance', 'remind', 'order', 'register', 'close'];
export const UNDERSTAND = {
  debounceMs: 250,
  timeoutMs: 3000,       // the server gives Gemini 2.5 s
  minChars: 3,
  maxChars: 500,
  maxPeople: 100,
  maxItems: 200,
  nameChars: 64,
  cacheEntries: 100,
  backoffMs: 30000,      // after a failure (network, 5xx)
  noAiBackoffMs: 600000, // after a 503: the server has no Gemini key
};

const cache = new Map(); // key -> reply (LRU by insertion order)
let pending = null;      // { resolve, timer, ctrl }
let downUntil = 0;

const norm = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function remember(key, value) {
  cache.delete(key); cache.set(key, value);
  while (cache.size > UNDERSTAND.cacheEntries) cache.delete(cache.keys().next().value);
}

/** Settles the pending call (if any) with null and aborts its request. */
export function cancelUnderstand() {
  const p = pending; pending = null;
  if (!p) return;
  clearTimeout(p.timer); p.ctrl?.abort(); p.resolve(null);
}

const list = (v, max) => (Array.isArray(v) ? v : [])
  .filter((x) => x && (typeof x.id === 'string' || Number.isSafeInteger(x.id)) && String(x.id).length <= 64 && norm(x.name, UNDERSTAND.nameChars))
  .slice(0, max).map((x) => ({ id: x.id, name: norm(x.name, UNDERSTAND.nameChars) }));

/** A reply from the server, checked: anything malformed is null. */
function checked(j) {
  if (!j || typeof j !== 'object' || typeof j.kind?.choice !== 'string') return null;
  const c = j.customer;
  return {
    kind: { choice: j.kind.choice, probabilities: j.kind.probabilities && typeof j.kind.probabilities === 'object' ? j.kind.probabilities : {} },
    customer: c && (typeof c.choice === 'string' || typeof c.choice === 'number') && typeof c.prob === 'number' ? { choice: c.choice, prob: c.prob } : null,
    items: j.items && typeof j.items === 'object' ? j.items : {},
  };
}

/** See the top of this file. */
export async function understand(text, { lang = null, people = [], items = [], kinds = null } = {}) {
  const said = norm(text, UNDERSTAND.maxChars);
  if (said.length < UNDERSTAND.minChars || Date.now() < downUntil || globalThis.navigator?.onLine === false) { cancelUnderstand(); return null; }
  const body = { text: said, ...(isLang(lang) ? { lang } : {}), people: list(people, UNDERSTAND.maxPeople), items: list(items, UNDERSTAND.maxItems),
    ...(Array.isArray(kinds) ? { kinds: kinds.filter((k) => KINDS.includes(k)) } : {}) };
  const key = JSON.stringify([said.toLowerCase(), body.lang || '', body.kinds || '', body.people.map((p) => p.id), body.items.map((i) => i.id)]);
  if (cache.has(key)) { cancelUnderstand(); const hit = cache.get(key); remember(key, hit); return hit; }
  cancelUnderstand();
  return new Promise((resolve) => {
    const me = { resolve, timer: 0, ctrl: null };
    pending = me;
    const settle = (v) => { if (pending === me) pending = null; resolve(v); };
    me.timer = setTimeout(async () => {
      if (pending !== me) return;
      const cfg = await serverConfig().catch(() => null);
      if (pending !== me) return;
      if (!cfg?.gemini) return settle(null);
      me.ctrl = new AbortController();
      const t = setTimeout(() => me.ctrl.abort(), UNDERSTAND.timeoutMs);
      try {
        const r = await fetch('api/understand', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: me.ctrl.signal });
        if (!r.ok) {
          if (r.status === 503) downUntil = Date.now() + UNDERSTAND.noAiBackoffMs;
          else if (r.status === 429) downUntil = Date.now() + Math.min(600, Number(r.headers?.get?.('retry-after')) || 60) * 1000;
          else if (r.status >= 500) downUntil = Date.now() + UNDERSTAND.backoffMs;
          return settle(null);
        }
        const reply = checked(await r.json());
        if (reply) remember(key, reply);
        settle(reply); // a call superseded meanwhile was already settled with null
      } catch (e) {
        if (e?.name !== 'AbortError' || pending === me) downUntil = Date.now() + UNDERSTAND.backoffMs; // a timeout, not a newer call
        settle(null);
      } finally { clearTimeout(t); }
    }, UNDERSTAND.debounceMs);
  });
}

/** Test hook: forget the cache, the back-off and any pending call. */
export function _resetUnderstand() { cancelUnderstand(); cache.clear(); downUntil = 0; }
