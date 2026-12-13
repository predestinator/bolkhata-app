// The shop's own numbers for a question to the AI (POST api/ask, see src/ask.js): a small JSON the phone builds from
// its book, so the answer can only use what the book shows. Pure, no DOM, no web APIs: runs in JavaScriptCore too.
//
//   askContext(state, { now, question, lang }) -> plain object, at most ASK_CONTEXT.maxBytes of JSON (UTF-8)
//     state     the ledger state (customers, entries, settings, menu, orders)
//     now       Date | ms | ISO string (default: now); the day, week (Monday to Sunday) and month it falls in
//     question  the words asked: customers named in it (by name in any script, or by number) come with their entries
//     lang      our language code: names of customers and dishes are given in its script where the book has them
//
//   {
//     shop, business: 'kirana' | 'restaurant', now: '2026-12-13 14:05 Sunday',
//     book:  { customers, entries, since },                         how big the book is; since = the first entry's day
//     today | week | month: { credit: { amount, count }, payments: { amount, count },
//                             sales?: { amount, count }, orders? }  sales = orders paid at the counter (restaurant)
//     dues:  { total, count, top: [{ no, name, due }] }             the 10 biggest dues, biggest first
//     customers?: [{ no, name, due, week, month, entries: [{ at, type, amount, note? }] }]
//                                                                    named in the question, last 10 entries newest first
//     orders?: { count, open, paid, khata: { count, amount }, tables?, items: [{ name, qty }] }   today's (restaurant)
//     menu?:   [{ name, price }]                                    (restaurant)
//   }
// Never in it: phone numbers, UPI IDs, photos, the owner's details, raw transcripts. Free text (shop name, notes) has
// anything that looks like a phone number or a UPI ID / e-mail taken out. Amounts are rupees.
import { balanceOf, byNumber, dayKey, displayName, periodRange } from './ledger.js';
import { itemName } from './menu.js';
import { tokenize, matchCustomer } from './parser.js';
import { findNumberRef, W } from './commands.js';
import { lookupNumberWord } from './numbers.js';
import { looseKey } from './translit.js';
import * as L from './lexicon.js';

export const ASK_CONTEXT = {
  maxBytes: 6000, dues: 10, customers: 3, entries: 10, menu: 120, topItems: 10,
  noteChars: 60, nameChars: 40, shopChars: 60, matchScore: 0.8,
};
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const timeOf = (x) => new Date(x).getTime();
const list = (x) => (Array.isArray(x) ? x : []);

/** A run of digits that is a phone number: 10 or more digits, and not a date ("2026-12-13 14:05"). */
const isPhoneRun = (m) => m.replace(/\D/g, '').length >= 10 && !/^\d{4}-\d{2}-\d{2}/.test(m);
/** Free text without phone numbers, UPI IDs / e-mails or control characters, trimmed to max. */
export function scrub(s, max = 200) {
  return String(s ?? '')
    .replace(/[\w.+-]+@[\w.-]+/g, ' ')                     // UPI ID or e-mail
    .replace(/\+?\d[\d\s().-]{7,}\d/g, (m) => (isPhoneRun(m) ? ' ' : m)) // a phone number, with or without separators
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

/** UTF-8 length of a string (no TextEncoder in JavaScriptCore). */
export function utf8Bytes(s) {
  let n = 0;
  for (const ch of String(s)) { const c = ch.codePointAt(0); n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }
  return n;
}

const nameOf = (c, lang) => scrub(displayName(c, lang), ASK_CONTEXT.nameChars) || `#${c.no}`;

/** Credit and payments (amount, count) of entries in [from, to). */
function sums(entries, from, to) {
  const lo = from.getTime(), hi = to.getTime();
  const credit = { amount: 0, count: 0 }, payments = { amount: 0, count: 0 };
  for (const e of entries) {
    const t = timeOf(e.at);
    if (!(t >= lo && t < hi)) continue;
    const side = e.type === 'credit' ? credit : payments;
    side.amount += Number(e.amount) || 0; side.count++;
  }
  credit.amount = r2(credit.amount); payments.amount = r2(payments.amount);
  return { credit, payments };
}

/** One period's totals; with orders, sales (paid at the counter) and the number of orders taken. */
function period(state, kind, now, withOrders) {
  const { from, to } = periodRange(kind, now);
  const out = sums(list(state.entries), from, to);
  if (withOrders) {
    const lo = from.getTime(), hi = to.getTime();
    const sales = { amount: 0, count: 0 };
    let orders = 0;
    for (const o of list(state.orders)) {
      const t = timeOf(o?.at);
      if (!(t >= lo && t < hi) || !list(o.lines).length) continue;
      orders++;
      if (o.status === 'paid') { sales.amount += Number(o.total) || 0; sales.count++; }
    }
    sales.amount = r2(sales.amount);
    out.sales = sales; out.orders = orders;
  }
  return out;
}

let SKIP = null; // words never taken for a name: question, command, deal and filler words
const skipWord = (t) => {
  SKIP ||= new Set([...[L.STOP, L.QUERY_WORDS, L.QUESTION_WORDS, L.QUESTION_LEAD, L.CREDIT_WORDS, L.PAYMENT_WORDS, L.GAVE_WORDS, L.TODAY_WORDS,
    L.HONORIFICS, L.CURRENCY_STRICT, L.CONFIRM_WORDS, L.CANCEL_WORDS].flat().map(looseKey),
  ...[W.week, W.month, W.today, W.all, W.remind, W.open, W.undo, W.close, W.day, W.hisaab, W.verbs, W.cust, W.numRef].flatMap((s) => [...s])]);
  return SKIP.has(looseKey(t));
};

/** Customers the question names: by number ("7 number"), then by name in any script, best match first. */
export function namedCustomers(question, customers, max = ASK_CONTEXT.customers) {
  const cs = list(customers).filter((c) => c && c.id != null);
  const tokens = tokenize(question || '');
  if (!tokens.length || !cs.length) return [];
  const score = new Map();
  const ref = findNumberRef(tokens);
  const byNo = ref ? byNumber(cs, ref.no) : null;
  if (byNo) score.set(byNo.id, 2);
  const cands = tokens.map((t, i) => ({ t, i })).filter((x) => !/\d/.test(x.t) && lookupNumberWord(x.t) == null && !skipWord(x.t));
  if (cands.length) for (const c of cs) {
    const m = matchCustomer(cands, [c]);
    if (m && m.raw >= ASK_CONTEXT.matchScore) score.set(c.id, Math.max(score.get(c.id) || 0, m.raw));
  }
  return [...score].sort((a, b) => b[1] - a[1]).slice(0, max).map(([id]) => cs.find((c) => c.id === id));
}

/** An entry's goods in words: its note, else its items ("2 kg rice, 1 oil"). */
function noteOf(e) {
  const note = scrub(e.note, ASK_CONTEXT.noteChars);
  if (note) return note;
  const items = list(e.items).map((i) => [i?.qty, i?.unit && i.unit !== 'pc' ? i.unit : '', i?.name].filter((x) => x != null && x !== '').join(' ')).filter(Boolean);
  return scrub(items.join(', '), ASK_CONTEXT.noteChars);
}

function customerCard(c, entries, now, lang, nEntries) {
  const mine = entries.filter((e) => e.customerId === c.id).sort((a, b) => timeOf(b.at) - timeOf(a.at));
  const at = (e) => { const d = new Date(e.at); return `${dayKey(d)} ${hm(d)}`; };
  const pick = (k) => { const { from, to } = periodRange(k, now); const s = sums(mine, from, to); return { credit: s.credit.amount, payments: s.payments.amount }; };
  return {
    no: c.no, name: nameOf(c, lang), due: r2(balanceOf(entries, c.id)), week: pick('week'), month: pick('month'),
    entries: mine.slice(0, nEntries).map((e) => { const note = noteOf(e); return { at: at(e), type: e.type === 'credit' ? 'credit' : 'payment', amount: r2(e.amount), ...(note ? { note } : {}) }; }),
  };
}

/** Today's orders: how many, by status, open tables, and the dishes ordered most. */
function ordersToday(state, now, lang, nItems) {
  const k = dayKey(now);
  const menu = list(state.menu);
  const todays = list(state.orders).filter((o) => o && dayKey(o.at) === k && list(o.lines).length);
  const by = { open: { count: 0, amount: 0 }, paid: { count: 0, amount: 0 }, khata: { count: 0, amount: 0 } };
  const qty = new Map(), tables = new Set();
  for (const o of todays) {
    const s = by[o.status] || by.open;
    s.count++; s.amount += Number(o.total) || 0;
    if (o.status === 'open' && Number.isInteger(o.table)) tables.add(o.table);
    for (const l of list(o.lines)) qty.set(l.itemId, (qty.get(l.itemId) || 0) + (Number(l.qty) || 0));
  }
  for (const s of Object.values(by)) s.amount = r2(s.amount);
  const items = [...qty].sort((a, b) => b[1] - a[1]).slice(0, nItems).map(([id, q]) => {
    const m = menu.find((x) => x && x.id === id);
    return { name: scrub(m ? itemName(m, lang) : id, ASK_CONTEXT.nameChars), qty: r2(q) };
  });
  return { count: todays.length, ...by, ...(tables.size ? { tables: [...tables].sort((a, b) => a - b) } : {}), items };
}

/** Everything at its largest, worked out once: totals, every due, the customers asked about, orders, menu. */
function gather(state, now, question, lang) {
  const s = state?.settings || {};
  const customers = list(state?.customers).filter((c) => c && c.id != null);
  const entries = list(state?.entries).filter((e) => e && e.customerId != null && Number.isFinite(timeOf(e.at)));
  const restaurant = s.business === 'restaurant';
  const withOrders = restaurant || list(state?.orders).length > 0;
  const bal = new Map();
  for (const e of entries) bal.set(e.customerId, (bal.get(e.customerId) || 0) + (e.type === 'credit' ? 1 : -1) * (Number(e.amount) || 0));
  const owing = customers.map((c) => ({ c, due: bal.get(c.id) || 0 })).filter((x) => x.due > 0).sort((a, b) => b.due - a.due);
  const first = entries.reduce((m, e) => Math.min(m, timeOf(e.at)), Infinity);
  return {
    head: {
      shop: scrub(s.shop, ASK_CONTEXT.shopChars), business: restaurant ? 'restaurant' : 'kirana',
      now: `${dayKey(now)} ${hm(now)} ${DAYS[now.getDay()]}`,
      book: { customers: customers.length, entries: entries.length, ...(Number.isFinite(first) ? { since: dayKey(first) } : {}) },
      today: period(state, 'today', now, withOrders), week: period(state, 'week', now, withOrders), month: period(state, 'month', now, withOrders),
    },
    dueTotal: r2(owing.reduce((a, x) => a + x.due, 0)),
    owing: owing.slice(0, ASK_CONTEXT.dues).map((x) => ({ no: x.c.no, name: nameOf(x.c, lang), due: r2(x.due) })),
    owingCount: owing.length,
    cards: namedCustomers(question, customers, ASK_CONTEXT.customers).map((c) => customerCard(c, entries, now, lang, ASK_CONTEXT.entries)),
    orders: withOrders ? ordersToday(state, now, lang, ASK_CONTEXT.topItems) : null,
    menu: restaurant ? list(state?.menu).filter((m) => m && m.id != null).slice(0, ASK_CONTEXT.menu)
      .map((m) => ({ name: scrub(itemName(m, lang), ASK_CONTEXT.nameChars), price: r2(m.price) })).filter((m) => m.name) : [],
  };
}

/** The context within the limits lim: { dues, customers, entries, menu, topItems }. */
function shape(g, lim) {
  const out = { ...g.head, dues: { total: g.dueTotal, count: g.owingCount, top: g.owing.slice(0, lim.dues) } };
  const cards = g.cards.slice(0, lim.customers);
  if (cards.length) out.customers = cards.map((c) => ({ ...c, entries: c.entries.slice(0, lim.entries) }));
  if (g.orders) out.orders = { ...g.orders, items: g.orders.items.slice(0, lim.topItems) };
  if (lim.menu && g.menu.length) out.menu = g.menu.slice(0, lim.menu);
  return out;
}

// Smaller and smaller until it fits: fewer dishes, fewer entries, fewer dues, fewer customers, then no menu.
const STEPS = [{}, { menu: 60 }, { menu: 60, entries: 5 }, { menu: 40, entries: 5, dues: 5, topItems: 5 }, { menu: 25, entries: 3, dues: 5, topItems: 5, customers: 2 },
  { menu: 0, entries: 3, dues: 5, topItems: 5, customers: 1 }, { menu: 0, entries: 2, dues: 3, topItems: 3, customers: 1 }, { menu: 0, entries: 0, dues: 3, topItems: 3, customers: 0 }];

/** See the top of this file. */
export function askContext(state, { now = new Date(), question = '', lang = 'hi' } = {}) {
  const t = now instanceof Date ? now : new Date(now ?? Date.now());
  const at = Number.isFinite(t.getTime()) ? t : new Date();
  const g = gather(state, at, String(question || ''), lang);
  const base = { dues: ASK_CONTEXT.dues, customers: ASK_CONTEXT.customers, entries: ASK_CONTEXT.entries, menu: ASK_CONTEXT.menu, topItems: ASK_CONTEXT.topItems };
  let out = null;
  for (const step of STEPS) {
    out = shape(g, { ...base, ...step });
    if (utf8Bytes(JSON.stringify(out)) <= ASK_CONTEXT.maxBytes) return out;
  }
  return out;
}
