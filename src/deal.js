// Live deal sensing: reads a sentence while it is still being spoken and says what kind of deal it is.
// Runs on every interim transcript, so it must be cheap and pure (no DOM, no network).
//
// senseDeal('Ramesh ko do kilo', customers)  ->  { kind: 'credit', sure: 0.7, firm: false, customer, items, ... }
//
// Hindi and Marathi put the verb last ("Ramesh ko 2 kilo chawal 120 udhaar"), so the deal word often comes at the
// very end. Until it arrives the kind is a guess from earlier cues, marked firm: false:
//   goods named              -> credit (goods leave the shop)
//   "ko" / "la" after a name -> credit (given to someone)
//   "ne" / "-ने" after a name -> payment (someone paid)
// The eight other languages mark the same with case endings: Bengali -কে, Tamil -க்கு, Telugu కి, Gujarati -ને, Kannada
// -ಗೆ, Odia -କୁ, Malayalam -ന് / -ക്ക്, Punjabi ਨੂੰ (receiver); Punjabi ਨੇ, Gujarati -એ / -ે (giver).
// An explicit word (udhaar, likh, jama, bhare, paid, ধার, கடன், జమ ...) makes it firm.
import { interpret, W } from './commands.js';
import { tokenize, fusedDir } from './parser.js';
import { looseKey, hasDevanagari } from './translit.js';
import * as L from './lexicon.js';

const ks = (arr) => new Set(arr.map(looseKey));
const SOFT = new Set(L.SOFT_CREDIT);
const CREDIT = ks(L.CREDIT_WORDS.filter((w) => !SOFT.has(w)));
const PAYMENT = ks(L.PAYMENT_WORDS);
const GAVE = ks(L.GAVE_WORDS);
const TO = ks(['ko', 'को', 'la', 'ला', 'to', ...L.native('to')]);
const BY = ks(['ne', 'ने', 'नी', 'ni', 'from', ...L.native('by')]);
// Case endings count only on words before the first number: the name comes first in every one of these languages.
const beforeNumber = (toks) => { const i = toks.findIndex((t) => /^\d/.test(t)); return i < 0 ? toks : toks.slice(0, i); };

export const KINDS = ['credit', 'payment', 'register', 'balance', 'remind', 'undo', 'period', 'close', 'dues', 'open', 'confirm', 'cancel', 'order'];
// Kinds the owner can tap while speaking (opts.hints.kind). A tapped kind wins unless a firm deal word says otherwise.
const HINT_KINDS = new Set(['credit', 'payment', 'balance', 'remind', 'order', 'register', 'close']);
export const FIRM = 0.75;

const empty = (raw = '') => ({ raw, kind: null, sure: 0, firm: false, intent: 'unknown', lang: null, customer: null, guessName: null, amount: null, items: [], no: null, period: null, cmd: null });

/** Cues in the words themselves, independent of the parser's verdict. */
export function cues(text) {
  const toks = tokenize(text), keys = toks.map(looseKey);
  const any = (set) => keys.some((k) => set.has(k));
  return {
    credit: any(CREDIT),
    payment: any(PAYMENT),
    gave: any(GAVE),
    to: any(TO) || toks.some((t) => hasDevanagari(t) && t.length > 2 && t.endsWith('ला')) || beforeNumber(toks).some((t) => fusedDir(t) === 'to'),
    by: any(BY) || toks.some((t) => hasDevanagari(t) && t.length > 2 && /(ने|नी)$/.test(t) && !PAYMENT.has(looseKey(t)))
      || beforeNumber(toks).some((t) => fusedDir(t, true) === 'by' && !PAYMENT.has(looseKey(t))),
    fresh: any(W.newW) || any(W.cust),
  };
}

/**
 * opts: { uiLang, hints?, menu?, business? } as for interpret. With business 'restaurant' and a menu, menu items heard
 * read as kind 'order' (out.order = { lines, vague, done, table, total, status }).
 */
export function senseDeal(text, customers = [], opts = {}) {
  const raw = String(text || '').trim();
  if (!raw) return empty();
  const out = judge(raw, customers, opts);
  // A tapped kind shows when the reading took it (interpret's rules: it fills or settles, explicit words win) or agrees.
  // An order stays an order: "credit" / "payment" taps set its status (khata / paid) instead.
  const hk = opts.hints && HINT_KINDS.has(opts.hints.kind) ? opts.hints.kind : null;
  const took = !!out.cmd?.hinted?.includes('kind');
  if (hk && (took || out.kind === hk) && !(out.kind === 'order' && hk !== 'order') && (out.kind !== hk || out.sure < 0.9))
    Object.assign(out, { kind: hk, sure: 0.9, firm: true, hinted: true });
  return out;
}

function judge(raw, customers, opts) {
  const cmd = interpret(raw, customers, opts);
  const c = cues(raw);
  // When the parser read the case ending on a known customer's name, that settles receiver vs giver
  // (Gujarati ઇમરાને "Imran gave" vs ઇમરાનને "to Imran" end alike).
  if (cmd.dir) Object.assign(c, { to: cmd.dir === 'to', by: cmd.dir === 'by' });
  const out = {
    ...empty(raw), cmd, intent: cmd.intent, lang: cmd.lang,
    customer: cmd.customer || null,
    guessName: cmd.guessName || cmd.name || null,
    amount: cmd.amount ?? cmd.entry?.amount ?? null,
    items: cmd.items || cmd.entry?.items || [],
    no: cmd.no ?? null, period: cmd.period ?? null,
  };
  const set = (kind, sure) => Object.assign(out, { kind, sure, firm: sure >= FIRM });
  switch (cmd.intent) {
    case 'confirm': case 'cancel': return set(cmd.intent, 0.9);
    case 'register': return set('register', 0.9);
    case 'remind': return set('remind', 0.9);
    case 'undo': return set('undo', 0.9);
    case 'dues': return set('dues', 0.85);
    case 'balance': return set('balance', 0.85);
    case 'period': return set('period', 0.85);
    case 'close': return set('close', 0.85);
    case 'question': return set('question', 0.8); // asked, not a deal: the answer goes to the top half, no card
    case 'calendar': return set('period', 0.7);
    case 'order':
      out.order = { lines: cmd.lines, vague: cmd.vague, done: cmd.done, table: cmd.table, total: cmd.total, status: cmd.status };
      out.amount = cmd.lines.length ? cmd.total : null;
      return set('order', cmd.lines.length ? (cmd.done ? 0.95 : 0.85) : cmd.done || cmd.vague.length ? 0.6 : 0.5);
    case 'entry': {
      const items = out.items.length > 0;
      if (c.payment && cmd.type === 'payment') return set('payment', 0.95);
      if (c.credit) return set('credit', 0.95);
      if (c.payment) return set('payment', 0.9);
      if (c.gave) return cmd.type === 'payment' ? set('payment', 0.7) : set('credit', 0.7);
      if (items) return set('credit', 0.7);
      if (c.by) return set('payment', 0.6);
      if (c.to) return set('credit', 0.6);
      return set('credit', 0.4);
    }
    case 'open': case 'notfound':
      if (c.by) return set('payment', 0.45);
      if (c.to) return set('credit', 0.45);
      return set('open', cmd.intent === 'open' ? 0.4 : 0.3);
    default:
      if (c.payment) return set('payment', 0.5);
      if (c.credit) return set('credit', 0.5);
      if (c.fresh) return Object.assign(set('register', 0.5), { guessName: null });
      return out;
  }
}

/** Collapses a stream of senses into what the screen should show: the kind only moves on a stronger or newer firm cue. */
export function settle(prev, next) {
  if (!prev?.kind) return next;
  if (!next.kind) return { ...next, kind: prev.kind, sure: prev.sure * 0.9, firm: false, held: true };
  if (next.kind === prev.kind || next.firm || next.sure >= prev.sure) return next;
  return { ...next, kind: prev.kind, sure: prev.sure, firm: prev.firm, held: true };
}
