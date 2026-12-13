// What a customer usually does, read from the book: for the deal session (src/session.js), its "phir se?" suggestion and
// the context Gemini reads with each utterance. Pure: no DOM, no network, no clock of its own (now is passed in).
// The per-customer index is cached by content, so the session can ask on every reading of every utterance.
//
//   priorsFor(customerId, entries, now) -> {
//     count        entries of this customer up to now
//     lastAt       ms of the latest one, or null
//     typicalHour  median local hour (0-23) of the recent ones, or null
//     usualKind    'credit' | 'payment' | null: the kind most of the recent entries have (a tie: the latest one's)
//     usualAmount  the usual amount for usualKind, or null
//     usualItems   [{ name, qty, unit }]: the goods of the usual deal, else goods bought at least twice
//     byKind       { credit: { n, usual, median, max }, payment: { ... } }: usual = an amount said at least twice
//                  (a tie: the latest), else the median
//     usualDeal    { kind, amount, items, note, n, lastAt } | null: the same kind, amount and goods at least twice
//   }
//   suggestFor(customerId, entries, now) -> { customerId, kind, amount, items, note, n, score } | null
//     the usual deal offered again ("Ramesh, doodh ₹60 phir se?") when it repeated and is recent enough.
//
// "Recent" is the customer's last PRIORS.window entries. Amounts are rupees; times are ISO strings in entry.at.

export const PRIORS = Object.freeze({
  window: 30,       // the latest entries per customer that make the priors
  repeatMin: 2,     // a deal said this many times is the usual one
  staleDays: 60,    // a usual deal older than this is not offered again
  hourNear: 2,      // within this many hours of the typical hour the suggestion is surer
});

const KINDS = ['credit', 'payment'];
const r2 = (n) => Math.round(n * 100) / 100;
const timeOf = (e) => { const t = Date.parse(e?.at); return Number.isFinite(t) ? t : null; };

// ---------------------------------------------------------------- the index, cached by content

function fnv() {
  let h = 0x811c9dc5;
  return {
    mix(s) { s = String(s ?? ''); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } h ^= 0x1f; },
    get: () => h >>> 0,
  };
}
const byRef = new WeakMap(); // the same array, same length, same last element: the same index
const bySig = new Map();     // a JSON copy of the same entries: the same index
function indexOf(entries) {
  const last = entries[entries.length - 1];
  const w = byRef.get(entries);
  if (w && w.n === entries.length && w.last === last) return w.index;
  const h = fnv();
  for (const e of entries) { h.mix(e?.id); h.mix(e?.customerId); h.mix(e?.type); h.mix(e?.amount); h.mix(e?.at); h.mix(Array.isArray(e?.items) ? e.items.length : 0); }
  const sig = h.get() + ':' + entries.length;
  let index = bySig.get(sig);
  if (!index) { if (bySig.size > 4) bySig.clear(); index = build(entries); bySig.set(sig, index); }
  byRef.set(entries, { n: entries.length, last, index });
  return index;
}

const cleanItems = (items) => (Array.isArray(items) ? items : [])
  .filter((i) => i && typeof i.name === 'string' && i.name.trim())
  .map((i) => ({ name: i.name.trim(), qty: Number(i.qty) > 0 ? Number(i.qty) : null, unit: typeof i.unit === 'string' && i.unit ? i.unit : null }));
const itemsSig = (items) => items.map((i) => `${i.qty ?? ''} ${i.unit ?? ''} ${i.name.toLowerCase()}`).sort().join('|');

/** customerId -> rows sorted by time, oldest first. Only credit and payment entries with a positive amount. */
function build(entries) {
  const per = new Map();
  for (const e of entries) {
    if (!e || e.customerId == null || !KINDS.includes(e.type)) continue;
    const amount = Number(e.amount), t = timeOf(e);
    if (!(amount > 0) || t == null) continue;
    const items = cleanItems(e.items);
    const note = !items.length && typeof e.note === 'string' ? e.note.trim() : '';
    const row = { t, type: e.type, amount: r2(amount), items, note, hour: new Date(t).getHours() };
    row.sig = `${row.type}|${row.amount}|${items.length ? itemsSig(items) : 'n:' + note.toLowerCase()}`;
    let list = per.get(e.customerId);
    if (!list) per.set(e.customerId, (list = []));
    list.push(row);
  }
  for (const list of per.values()) list.sort((a, b) => a.t - b.t);
  return { per, memo: new Map() };
}

// ---------------------------------------------------------------- priors

const median = (xs) => {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : r2((s[m - 1] + s[m]) / 2);
};
/** The most frequent value said at least min times (a tie: the one said last), else null. rows oldest first. */
function mode(rows, keyOf, min) {
  const seen = new Map();
  rows.forEach((r, i) => { const k = keyOf(r); const s = seen.get(k) || { n: 0, last: -1, row: r }; s.n++; s.last = i; s.row = r; seen.set(k, s); });
  let best = null;
  for (const s of seen.values()) if (s.n >= min && (!best || s.n > best.n || (s.n === best.n && s.last > best.last))) best = s;
  return best;
}

const EMPTY = Object.freeze({
  count: 0, lastAt: null, typicalHour: null, usualKind: null, usualAmount: null, usualItems: [],
  byKind: { credit: { n: 0, usual: null, median: null, max: null }, payment: { n: 0, usual: null, median: null, max: null } },
  usualDeal: null,
});
const emptyPriors = () => JSON.parse(JSON.stringify(EMPTY));

function compute(rows) {
  if (!rows.length) return emptyPriors();
  const recent = rows.slice(-PRIORS.window);
  const byKind = {};
  for (const k of KINDS) {
    const rs = recent.filter((r) => r.type === k), amounts = rs.map((r) => r.amount);
    const m = mode(rs, (r) => r.amount, PRIORS.repeatMin);
    byKind[k] = { n: rs.length, usual: m ? m.row.amount : median(amounts), median: median(amounts), max: amounts.length ? Math.max(...amounts) : null };
  }
  const nc = byKind.credit.n, np = byKind.payment.n;
  const usualKind = nc === np ? recent[recent.length - 1].type : nc > np ? 'credit' : 'payment';
  const deal = mode(recent, (r) => r.sig, PRIORS.repeatMin);
  const usualDeal = deal ? {
    kind: deal.row.type, amount: deal.row.amount, items: deal.row.items.map((i) => ({ ...i })), note: deal.row.note || null,
    n: deal.n, lastAt: deal.row.t,
  } : null;
  let usualItems = usualDeal ? usualDeal.items.map((i) => ({ ...i })) : [];
  if (!usualItems.length) {
    const goods = new Map(); // name -> { n, last item }
    recent.forEach((r, i) => r.items.forEach((it) => { const k = it.name.toLowerCase(); const g = goods.get(k) || { n: 0, at: -1, it }; g.n++; g.at = i; g.it = it; goods.set(k, g); }));
    usualItems = [...goods.values()].filter((g) => g.n >= PRIORS.repeatMin).sort((a, b) => b.n - a.n || b.at - a.at).slice(0, 3).map((g) => ({ ...g.it }));
  }
  return {
    count: rows.length, lastAt: rows[rows.length - 1].t, typicalHour: Math.round(median(recent.map((r) => r.hour))),
    usualKind, usualAmount: byKind[usualKind].usual, usualItems, byKind, usualDeal,
  };
}

/** The customer's priors as of now (entries after now are left out). See the header for the shape. */
export function priorsFor(customerId, entries, now = Date.now()) {
  if (customerId == null || !Array.isArray(entries) || !entries.length) return emptyPriors();
  const idx = indexOf(entries);
  const rows = idx.per.get(customerId);
  if (!rows) return emptyPriors();
  const t = Number(now instanceof Date ? now.getTime() : now);
  const upTo = Number.isFinite(t) && t < rows[rows.length - 1].t ? rows.filter((r) => r.t <= t) : rows;
  if (upTo !== rows) return compute(upTo);
  let p = idx.memo.get(customerId);
  if (!p) { p = compute(rows); idx.memo.set(customerId, p); }
  return JSON.parse(JSON.stringify(p)); // callers may change what they get; the memo stays as built
}

/**
 * The usual deal to offer again, or null: it repeated (PRIORS.repeatMin times in the recent entries) and was last done
 * within PRIORS.staleDays. score 0..1 grows with the repeats, and near the customer's typical hour of day.
 */
export function suggestFor(customerId, entries, now = Date.now()) {
  const t = Number(now instanceof Date ? now.getTime() : now);
  const p = priorsFor(customerId, entries, t);
  const d = p.usualDeal;
  if (!d || !Number.isFinite(t) || t - d.lastAt > PRIORS.staleDays * 864e5) return null;
  const hour = new Date(t).getHours();
  const near = p.typicalHour != null && Math.min(Math.abs(hour - p.typicalHour), 24 - Math.abs(hour - p.typicalHour)) <= PRIORS.hourNear;
  const score = r2(Math.min(1, 0.4 + 0.15 * d.n + (near ? 0.1 : 0)));
  return { customerId, kind: d.kind, amount: d.amount, items: d.items.map((i) => ({ ...i })), note: d.note, n: d.n, score };
}
