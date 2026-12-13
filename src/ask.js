// Answers to any question: POST api/ask (Gemini on the server) with the question and a small JSON of the shop's own
// numbers (askContext, src/context.js). The server answers in plain words, in the asked language, from those numbers.
//
//   ask(question, { lang, state? }) -> Promise<{ answer } | null>
//     question  the sentence asked (at most ASK.maxChars are sent)
//     lang      our language code for the answer (default 'hi')
//     state     the ledger state the numbers come from (default: the app's live state, src/store.js)
//   null when offline, when the server has no AI (503: asked again only after ASK.noAiBackoffMs), on a rate limit (asked
//   again after Retry-After), after ASK.timeoutMs, or on any other failure; the app then says it cannot answer. Never
//   rejects. The same question about the same numbers within ASK.cacheMs is answered from memory, and a repeat while
//   the first is on its way waits for that one.
import { askContext } from './context.js';
import { isLang } from './langs.js';

export const ASK = {
  timeoutMs: 12000,      // the server gives Gemini 15 s; the owner should not wait that long
  cacheMs: 60000,
  cacheEntries: 50,
  maxChars: 500,
  noAiBackoffMs: 600000, // after a 503: the server has no Gemini key
  maxRetryAfterMs: 600000,
};

const cache = new Map();    // key -> { at, value } (LRU by insertion order)
const inflight = new Map(); // key -> Promise
let downUntil = 0;

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, ASK.maxChars);

/** A short fingerprint of a string (two FNV-1a passes), so a cache key does not carry the whole context. */
function fingerprint(s) {
  let a = 0x811c9dc5, b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

function remember(key, value) {
  cache.delete(key); cache.set(key, { at: Date.now(), value });
  while (cache.size > ASK.cacheEntries) cache.delete(cache.keys().next().value);
}

async function request(body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ASK.timeoutMs);
  try {
    const r = await fetch('api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
    if (!r.ok) {
      if (r.status === 503) downUntil = Date.now() + ASK.noAiBackoffMs;
      else if (r.status === 429) downUntil = Date.now() + Math.min(ASK.maxRetryAfterMs, (Number(r.headers?.get?.('retry-after')) || 60) * 1000);
      return null;
    }
    const j = await r.json().catch(() => null);
    const answer = typeof j?.answer === 'string' ? j.answer.trim() : '';
    return answer ? { answer } : null;
  } catch {
    return null; // offline, refused, or aborted at the timeout
  } finally { clearTimeout(timer); }
}

/** See the top of this file. */
export async function ask(question, { lang = 'hi', state = null } = {}) {
  try {
    const q = norm(question);
    if (!q || globalThis.navigator?.onLine === false || Date.now() < downUntil) return null;
    const code = isLang(lang) ? lang : 'hi';
    const st = state || (await import('./store.js')).st;
    const context = askContext(st, { now: new Date(), question: q, lang: code });
    const { now: _, ...numbers } = context; // the clock alone does not make it a new question
    const key = `${code}\n${q.toLowerCase()}\n${fingerprint(JSON.stringify(numbers))}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ASK.cacheMs) return hit.value;
    if (hit) cache.delete(key);
    if (inflight.has(key)) return await inflight.get(key);
    const job = request({ question: q, lang: code, context }).then((v) => { if (v) remember(key, v); return v; }).finally(() => inflight.delete(key));
    inflight.set(key, job);
    return await job;
  } catch {
    return null;
  }
}

/** Test hook: forget the cache, the back-off and requests in flight. */
export function _resetAsk() { cache.clear(); inflight.clear(); downUntil = 0; }
