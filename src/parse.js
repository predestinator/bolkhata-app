// A structured reading of one sentence by the server: POST api/parse (Gemini) with the sentence, its English copy and
// the shop's customer list (and menu, for a restaurant). The app asks only when its own rule engine is unsure, and uses
// the answer when its confidence is higher (docs/CONTRACTS-v8.md, "Accuracy").
//
//   parseAI(text, { english?, lang?, state? }) -> Promise<reading | null>
//     text      the sentence as heard (at most PARSE.maxChars are sent)
//     english   the English copy of the same sentence, when the listener gave one
//     lang      our language code of the sentence
//     state     the ledger state the customers and menu come from (default: the app's live state, src/store.js)
//   reading = { intent, kind, customerId, newName, amount, items: [{ name, qty, unit }], lines: [{ itemId, qty }], period,
//   confidence } with customerId and every itemId from the lists sent. Customers go as { id, name, nameDev?, no }: never a
//   phone number, UPI ID or photo. null when offline, when the server has no AI (503: asked again only after
//   PARSE.noAiBackoffMs), on a rate limit (after Retry-After), after PARSE.timeoutMs, or on any other failure. Never
//   rejects. The same sentence against the same lists within PARSE.cacheMs is answered from memory, and a repeat while
//   the first is on its way waits for that one.
import { isLang } from './langs.js';

export const PARSE = {
  timeoutMs: 6000,
  cacheMs: 120000,
  cacheEntries: 50,
  maxChars: 400,
  maxCustomers: 300,
  maxMenu: 200,
  nameChars: 64,
  idChars: 64,
  noAiBackoffMs: 600000, // after a 503: the server has no Gemini key
  maxRetryAfterMs: 600000,
};
const INTENTS = ['entry', 'order', 'balance', 'period', 'dues', 'register', 'remind', 'undo', 'confirm', 'cancel', 'question', 'unknown'];

const cache = new Map();    // key -> { at, value } (LRU by insertion order)
const inflight = new Map(); // key -> Promise
let downUntil = 0;

/** The server's own cleaning (control characters and quotes out, spaces collapsed), so nothing sent is refused. */
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f"“”«»]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const okId = (id) => typeof id === 'string' && id.length >= 1 && id.length <= PARSE.idChars;

/** A short fingerprint of a string (two FNV-1a passes), so a cache key does not carry the whole list. */
function fingerprint(s) {
  let a = 0x811c9dc5, b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

/** The customers as the server takes them. Past PARSE.maxCustomers, the ones with the latest entries are kept. */
function customersOf(st) {
  const all = (Array.isArray(st?.customers) ? st.customers : []).filter((c) => okId(c?.id) && clean(c?.name, PARSE.nameChars));
  let list = all;
  if (all.length > PARSE.maxCustomers) {
    const last = new Map();
    for (const e of Array.isArray(st?.entries) ? st.entries : []) {
      const t = Date.parse(e?.at) || 0;
      if (t > (last.get(e?.customerId) ?? -1)) last.set(e.customerId, t);
    }
    list = all.map((c, i) => ({ c, i, t: last.get(c.id) ?? -1 })).sort((x, y) => y.t - x.t || x.i - y.i)
      .slice(0, PARSE.maxCustomers).sort((x, y) => x.i - y.i).map((x) => x.c);
  }
  return list.map((c) => {
    const name = clean(c.name, PARSE.nameChars), dev = clean(c.nameDev, PARSE.nameChars);
    return { id: c.id, name, ...(dev && dev !== name ? { nameDev: dev } : {}), no: Number.isSafeInteger(c.no) && c.no >= 0 ? c.no : null };
  });
}

/** A dish's name for the model: English, and the name in lang when that differs ("Masala Dosa / मसाला डोसा"). */
function dishName(item, lang) {
  const n = item?.name;
  if (typeof n === 'string') return clean(n, PARSE.nameChars);
  if (!n || typeof n !== 'object') return '';
  const en = clean(n.en, PARSE.nameChars), own = clean(lang && n[lang], PARSE.nameChars);
  const one = en || own || clean(Object.values(n).find((v) => typeof v === 'string' && v.trim()), PARSE.nameChars);
  return own && en && own !== en ? clean(`${en} / ${own}`, PARSE.nameChars) : one;
}

/** The request body for a sentence, or null when there is nothing to read. Exported for tests. */
export function parseBody(text, { english = null, lang = null, state = null } = {}) {
  const t = clean(text, PARSE.maxChars);
  if (!t) return null;
  const code = isLang(lang) ? lang : null;
  const business = state?.settings?.business === 'restaurant' ? 'restaurant' : 'kirana';
  const menu = business === 'restaurant'
    ? (Array.isArray(state?.menu) ? state.menu : []).filter((it) => okId(it?.id)).map((it) => ({ id: it.id, name: dishName(it, code) }))
      .filter((it) => it.name).slice(0, PARSE.maxMenu)
    : [];
  const en = clean(english, PARSE.maxChars);
  return { text: t, ...(en ? { english: en } : {}), ...(code ? { lang: code } : {}), business, customers: customersOf(state), menu };
}

/** The server's reply checked again against the lists sent: a reading, or null when it is not one. */
function readingOf(j, body) {
  if (!j || typeof j !== 'object' || !INTENTS.includes(j.intent)) return null;
  const ids = new Set(body.customers.map((c) => c.id)), dishes = new Set(body.menu.map((m) => m.id));
  const pos = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
  const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const c = Number(j.confidence);
  return {
    intent: j.intent,
    kind: j.kind === 'credit' || j.kind === 'payment' ? j.kind : null,
    customerId: ids.has(j.customerId) ? j.customerId : null,
    newName: str(j.newName),
    amount: pos(j.amount),
    items: (Array.isArray(j.items) ? j.items : []).filter((x) => str(x?.name)).map((x) => ({ name: str(x.name), qty: pos(x.qty), unit: str(x.unit) })),
    lines: (Array.isArray(j.lines) ? j.lines : []).filter((x) => dishes.has(x?.itemId)).map((x) => ({ itemId: x.itemId, qty: pos(x.qty) ?? 1 })),
    period: ['today', 'week', 'month'].includes(j.period) ? j.period : null,
    confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0,
  };
}

function remember(key, value) {
  cache.delete(key); cache.set(key, { at: Date.now(), value });
  while (cache.size > PARSE.cacheEntries) cache.delete(cache.keys().next().value);
}

async function request(body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PARSE.timeoutMs);
  try {
    const r = await fetch('api/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
    if (!r.ok) {
      if (r.status === 503) downUntil = Date.now() + PARSE.noAiBackoffMs;
      else if (r.status === 429) downUntil = Date.now() + Math.min(PARSE.maxRetryAfterMs, (Number(r.headers?.get?.('retry-after')) || 60) * 1000);
      return null;
    }
    return readingOf(await r.json().catch(() => null), body);
  } catch {
    return null; // offline, refused, or aborted at the timeout
  } finally { clearTimeout(timer); }
}

/** See the top of this file. */
export async function parseAI(text, { english = null, lang = null, state = null } = {}) {
  try {
    if (globalThis.navigator?.onLine === false || Date.now() < downUntil) return null;
    const st = state || (await import('./store.js')).st;
    const body = parseBody(text, { english, lang, state: st });
    if (!body) return null;
    const key = [body.lang ?? '', body.business, body.text.toLowerCase(), (body.english ?? '').toLowerCase(),
      fingerprint(JSON.stringify([body.customers, body.menu]))].join('\n');
    const copy = (v) => (v ? structuredClone(v) : null); // the caller may change its reading; the cached one stays
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < PARSE.cacheMs) return copy(hit.value);
    if (hit) cache.delete(key);
    if (inflight.has(key)) return copy(await inflight.get(key));
    const job = request(body).then((v) => { if (v) remember(key, v); return v; }).finally(() => inflight.delete(key));
    inflight.set(key, job);
    return copy(await job);
  } catch {
    return null;
  }
}

/** Test hook: forget the cache, the back-off and requests in flight. */
export function _resetParse() { cache.clear(); inflight.clear(); downUntil = 0; }
