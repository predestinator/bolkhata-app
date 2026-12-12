// Live suggestions while the owner speaks: people, things to do, amounts and items to tap. Runs on every interim
// transcript, so it is rules only, pure and deterministic (same input, same output), and fast: what does not change
// between calls (customer name keys, entry statistics, the menu index) is cached by content.
//
// suggest('Ram', ctx) -> { people: [{ id, name, nameDev, no, score, why: 'name' }...], actions: [...], amounts: [...], items: [] }
// ctx = { customers, entries, menu, business: 'kirana' | 'restaurant', lang, hints, now }
// A tapped chip comes back as ctx.hints ({ customerId, kind, amount, items: [{ id, qty }] }) and stays first in its group.
import { tokenize, detectLang, parseUtterance, nameForms, nativeStem } from './parser.js';
import { looseKey, nameKey, indicScript } from './translit.js';
import { lookupNumberWord, combine } from './numbers.js';
import { W, findNumberRef } from './commands.js';
import { cues } from './deal.js';
import { readOrder, menuIndex, itemName } from './menu.js';
import { byNumber, MAX_NO } from './ledger.js';
import { isLang } from './langs.js';
import * as L from './lexicon.js';

const ks = (arr) => new Set(arr.map(looseKey));
const STOPK = ks(L.STOP), CREDK = ks(L.CREDIT_WORDS), CURK = ks(L.CURRENCY_STRICT), VERB_DO = ks(L.VERBS_BEFORE_DO);
const UNIT_OF = new Map(); for (const [u, ws] of Object.entries(L.UNITS)) ws.forEach((w) => UNIT_OF.set(looseKey(w), u));
const ITEM_OF = new Map(); for (const [k, v] of Object.entries(L.ITEMS)) v.w.forEach((w) => ITEM_OF.set(looseKey(w), k));
// Words that are never part of a name: deal words, command words, numbers' companions, goods, honorifics.
let NOT_NAME = null;
const notName = () => NOT_NAME || (NOT_NAME = new Set([
  ...Object.values(W).flatMap((s) => [...s]),
  ...[L.STOP, L.HONORIFICS, L.CREDIT_WORDS, L.PAYMENT_WORDS, L.GAVE_WORDS, L.QUERY_WORDS, L.CURRENCY, L.CONFIRM_WORDS, L.CANCEL_WORDS, L.TODAY_WORDS].flat().map(looseKey),
  ...UNIT_OF.keys(), ...ITEM_OF.keys(),
]));
const ACTION_ORDER = ['order', 'credit', 'payment', 'balance', 'remind', 'register', 'close'];
const HINT_KINDS = new Set(ACTION_ORDER);
const r2 = (n) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------- caches (by content, so JSON copies hit too)

function fnv() {
  let h = 0x811c9dc5;
  return { mix(s) { s = String(s ?? ''); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } h ^= 0x1f; }, get: () => h >>> 0 };
}
/** cache[slot]: array object -> { sig, value } (same array, same length, same last element: hit), else by content hash. */
function cached(store, arr, sigOf, build) {
  const last = arr[arr.length - 1];
  const w = store.byRef.get(arr);
  if (w && w.n === arr.length && w.last === last) return w.value;
  const sig = sigOf(arr);
  let value = store.bySig.get(sig);
  if (value === undefined) { if (store.bySig.size > 4) store.bySig.clear(); value = build(arr); store.bySig.set(sig, value); }
  store.byRef.set(arr, { n: arr.length, last, value });
  return value;
}
const CUST = { byRef: new WeakMap(), bySig: new Map() };
const STATS = { byRef: new WeakMap(), bySig: new Map() };

/** Name keys per customer: every word of name, native name and aliases, script-neutral; the first word marked. */
function customerIndex(customers) {
  return cached(CUST, customers, (cs) => {
    const h = fnv();
    for (const c of cs) { h.mix(c?.id); h.mix(c?.no); h.mix(c?.name); h.mix(c?.nameDev); for (const a of c?.aliases || []) h.mix(a); }
    return h.get() + ':' + cs.length;
  }, (cs) => cs.filter((c) => c && c.id != null).map((c) => {
    const words = new Map();
    for (const part of [c.name, c.nameDev, ...(Array.isArray(c.aliases) ? c.aliases : [])]) {
      if (typeof part !== 'string') continue;
      part.split(/\s+/).filter(Boolean).forEach((w, i) => {
        const k = nameKey(w);
        if (k.length < 2) return;
        if (!words.has(k) || i === 0) words.set(k, words.get(k) === true || i === 0);
      });
    }
    return { c, words: [...words].map(([k, first]) => ({ k, first })) };
  }));
}

/**
 * From the entries: per customer the last activity, the balance and how often each amount was given / paid; and for
 * kirana goods the latest price per unit (an entry with one item and its quantity, from its items or its note).
 */
function entryStats(entries) {
  return cached(STATS, entries, (es) => {
    const h = fnv();
    for (const e of es) { h.mix(e?.id); h.mix(e?.customerId); h.mix(e?.type); h.mix(e?.amount); h.mix(e?.at); }
    return h.get() + ':' + es.length;
  }, (es) => {
    const per = new Map(), prices = new Map();
    for (const e of es) {
      if (!e || e.customerId == null) continue;
      const t = Date.parse(e.at) || 0, amt = Number(e.amount) || 0;
      let p = per.get(e.customerId);
      if (!p) per.set(e.customerId, (p = { lastAt: 0, due: 0, credit: new Map(), payment: new Map() }));
      p.lastAt = Math.max(p.lastAt, t);
      p.due += e.type === 'credit' ? amt : -amt;
      const m = e.type === 'payment' ? p.payment : p.credit;
      const f = m.get(amt) || { n: 0, last: 0 };
      f.n++; f.last = Math.max(f.last, t); m.set(amt, f);
      if (e.type === 'credit' && amt > 0) {
        const one = unitPrice(e);
        if (one) { const old = prices.get(one.key); if (!old || t >= old.at) prices.set(one.key, { ...one, at: t }); }
      }
    }
    for (const p of per.values()) p.due = r2(p.due);
    return { per, prices };
  });
}
/** { key, unit, price } when the entry is one kind of goods with a quantity: "2 kg chawal" for 120 -> rice 60 per kg. */
function unitPrice(e) {
  let it = null;
  const items = Array.isArray(e.items) ? e.items.filter((i) => i && i.key && i.key !== 'saman') : [];
  if (items.length === 1 && Number(items[0].qty) > 0) it = { key: items[0].key, qty: Number(items[0].qty), unit: items[0].unit || null };
  else if (!items.length && typeof e.note === 'string' && e.note && !/[,،]/.test(e.note)) {
    const toks = tokenize(e.note);
    const goods = toks.map((t) => ITEM_OF.get(looseKey(t))).filter(Boolean);
    const nums = toks.map((t) => lookupNumberWord(t)).filter((n) => n && n.kind === 'num');
    if (new Set(goods).size === 1 && nums.length === 1) {
      const unit = toks.map((t) => UNIT_OF.get(looseKey(t))).find(Boolean) || null;
      it = { key: goods[0], qty: nums[0].value, unit };
    }
  }
  return it && it.qty > 0 ? { key: it.key, unit: it.unit, price: r2(Number(e.amount) / it.qty) } : null;
}

// ---------------------------------------------------------------- matching names

const ROW_A = new Uint16Array(64), ROW_B = new Uint16Array(64);
/** Levenshtein similarity (1 - distance / longer length), two rows, no allocation; same values as translit.similarity. */
function sim(a, b) {
  if (a === b) return 1;
  const m = a.length, n = b.length;
  if (!m || !n) return 0;
  if (n >= 64) return 0;
  let prev = ROW_A, cur = ROW_B;
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const del = prev[j] + 1, ins = cur[j - 1] + 1, sub = prev[j - 1] + (ca === b.charCodeAt(j - 1) ? 0 : 1);
      cur[j] = del < ins ? (del < sub ? del : sub) : (ins < sub ? ins : sub);
    }
    const t = prev; prev = cur; cur = t;
  }
  return 1 - prev[n] / Math.max(m, n);
}
/** How well one spoken word fits one name word: exact 1 (surname 0.9), a prefix ~0.7 (2+ letters of a first name as it is
 * being said, else 3+), a near miss ~0.75. */
function wordScore(nks, w, last) {
  let best = 0;
  for (const nk of nks) {
    let s = 0;
    if (nk === w.k) s = w.first ? 1 : 0.9;
    else if (nk.length >= (last && w.first ? 2 : 3) && nk.length < w.k.length && w.k.startsWith(nk)) s = (w.first ? 0.62 : 0.57) + 0.03 * Math.min(nk.length, 6);
    else if (nk.length >= 3 && Math.abs(nk.length - w.k.length) <= 2) { const x = sim(nk, w.k); if (x >= 0.72) s = x * (w.first ? 0.95 : 0.88); }
    if (s > best) best = s;
  }
  return best;
}

// ---------------------------------------------------------------- numbers heard

/** Number groups in order, skipping a verb "do" ("likh do", a lone final "do") and tokens already used. */
function numberGroups(tokens, keys, skip) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    if (skip.has(i)) continue;
    const n = lookupNumberWord(tokens[i]);
    if (!n || (STOPK.has(keys[i]) && keys[i] !== 'do' && keys[i] !== looseKey('दो'))) continue;
    const parts = [], start = i;
    while (i < tokens.length && !skip.has(i)) {
      const x = lookupNumberWord(tokens[i]);
      if (!x || (STOPK.has(keys[i]) && keys[i] !== 'do' && keys[i] !== looseKey('दो'))) break;
      parts.push(x); i++;
    }
    i--;
    const isDo = start === i && (keys[i] === 'do' || keys[i] === looseKey('दो'));
    if (isDo && (i === tokens.length - 1 || VERB_DO.has(keys[i - 1]))) continue;
    const value = combine(parts);
    if (value != null) out.push({ start, end: i, value });
  }
  return out;
}

// ---------------------------------------------------------------- suggest

const nameOfGoods = (key, lang) => { const d = L.ITEMS[key]; return d ? d[lang] || d.en || d.hi : key; };

/**
 * -> { people: [{ id, name, nameDev, no, score, why }] (<= 3), actions: [{ kind, score }] (<= 3),
 *      amounts: [{ value, why }] (<= 3), items: [{ id, name, price, qty, score }] (<= 5) }
 * why: people 'name' | 'number' | 'recent' | 'due'; amounts 'heard' | 'price' | 'usual'. Scores 0..1.
 */
export function suggest(text, ctx = {}) {
  const customers = Array.isArray(ctx.customers) ? ctx.customers : [];
  const entries = Array.isArray(ctx.entries) ? ctx.entries : [];
  const menu = Array.isArray(ctx.menu) ? ctx.menu : [];
  const restaurant = ctx.business === 'restaurant' && menu.length > 0;
  const hints = ctx.hints && typeof ctx.hints === 'object' ? ctx.hints : {};
  const raw = String(text || '').trim();
  const tokens = tokenize(raw);
  const keys = tokens.map(looseKey);
  const lang = isLang(ctx.lang) ? ctx.lang : detectLang(raw, tokens, 'hi');
  const stats = entryStats(entries);
  const statOf = (id) => stats.per.get(id) || { lastAt: 0, due: 0, credit: new Map(), payment: new Map() };
  const forms = tokens.map((t, i) => (indicScript(t) ? [keys[i], looseKey(nativeStem(t))] : [keys[i]]));
  const said = (set) => forms.some((f) => f.some((k) => set.has(k)));

  // the order (restaurant): which words are dishes, counts and the table, so they are not names or amounts
  const order = restaurant && tokens.length ? readOrder(raw, menu, { lang }) : null;
  const used = new Set(order ? order.used : []);

  // ---- people
  const found = new Map();
  const put = (c, score, why) => { const p = found.get(c.id); if (!p || score > p.score) found.set(c.id, { c, score, why }); };
  const ref = tokens.length ? findNumberRef(tokens) : null;
  if (ref) { const c = byNumber(customers, ref.no); if (c) put(c, 1, 'number'); ref.span.forEach((i) => used.add(i)); }
  else if (!restaurant && tokens.length === 1) {
    const n = lookupNumberWord(tokens[0]);
    const c = n && n.kind === 'num' && Number.isInteger(n.value) && n.value <= MAX_NO ? byNumber(customers, n.value) : null;
    if (c) put(c, 0.7, 'number');
  }
  const NN = notName();
  const cand = [];
  tokens.forEach((t, i) => {
    if (used.has(i) || /\d/.test(t) || lookupNumberWord(t) || forms[i].some((k) => NN.has(k))) return;
    const nks = [...new Set(nameForms(t).map(nameKey).filter((k) => k.length >= 2))];
    if (nks.length) cand.push({ i, nks, last: i === tokens.length - 1 });
  });
  if (cand.length) {
    for (const { c, words } of customerIndex(customers)) {
      let first = { s: 0, i: -1 }, sur = { s: 0, i: -1 };
      for (const x of cand) for (const w of words) {
        const s = wordScore(x.nks, w, x.last);
        if (!s) continue;
        const slot = w.first ? first : sur;
        if (s > slot.s) { slot.s = s; slot.i = x.i; }
      }
      let score = Math.max(first.s, sur.s);
      if (first.s >= 0.72 && sur.s >= 0.72 && Math.abs(first.i - sur.i) === 1) score = Math.min(1, score + 0.05);
      if (score >= 0.6) put(c, score, 'name');
    }
  }
  const c0 = tokens.length ? cues(raw) : null;
  const heardGroups = numberGroups(tokens, keys, used).filter((g) => {
    const nx = keys[g.end + 1];
    return g.value > 0 && !(nx && (UNIT_OF.has(nx) || ITEM_OF.has(nx)));
  });
  if (!found.size && !(order && order.lines.length && !(c0 && (c0.credit || c0.payment)))) {
    // nobody named: offer who is likely, by what is being done
    const active = customers.filter((c) => c && statOf(c.id).lastAt > 0);
    const recent = () => active.slice().sort((a, b) => statOf(b.id).lastAt - statOf(a.id).lastAt || (a.no ?? 1e9) - (b.no ?? 1e9));
    let pick = null, why = null;
    if (!tokens.length) { pick = recent(); why = 'recent'; }
    else if (c0 && (c0.payment || c0.by) && !c0.credit) { pick = active.filter((c) => statOf(c.id).due > 0).sort((a, b) => statOf(b.id).due - statOf(a.id).due || (a.no ?? 1e9) - (b.no ?? 1e9)); why = 'due'; }
    else if (c0 && (c0.credit || c0.to || c0.gave) || said(W.query) || said(W.remind) || heardGroups.length) { pick = recent(); why = 'recent'; }
    if (pick) pick.slice(0, 3).forEach((c, k) => put(c, 0.4 - 0.05 * k, why));
  }
  const hc = hints.customerId != null ? customers.find((c) => c && c.id === hints.customerId) : null;
  let people = [...found.values()].sort((a, b) => Math.round(b.score * 50) - Math.round(a.score * 50)
    || statOf(b.c.id).lastAt - statOf(a.c.id).lastAt || statOf(b.c.id).due - statOf(a.c.id).due || (a.c.no ?? 1e9) - (b.c.no ?? 1e9));
  if (hc) people = [{ c: hc, score: 1, why: found.get(hc.id)?.why || 'name' }, ...people.filter((p) => p.c.id !== hc.id)];
  people = people.slice(0, 3);
  const who = hc || (people[0] && people[0].score >= 0.85 && (people[0].why === 'name' || people[0].why === 'number') ? people[0].c : null);

  // ---- goods heard (kirana) with a known price, and dishes (restaurant)
  const goods = [];
  if (!restaurant && tokens.length) {
    const p = parseUtterance(tokens.filter((_, i) => !used.has(i)).join(' '), [], { lang });
    for (const it of p.items || []) {
      const pr = stats.prices.get(it.key);
      if (!pr || it.key === 'saman' || goods.some((g) => g.id === it.key)) continue;
      if (it.unit && pr.unit && it.unit !== pr.unit) continue;
      goods.push({ id: it.key, name: nameOfGoods(it.key, lang), price: pr.price, qty: it.qty ?? 1, score: 0.9 });
    }
  }

  // ---- actions
  const acts = new Map();
  const add = (k, s) => { if (s > (acts.get(k) || 0)) acts.set(k, s); };
  if (c0) {
    if (c0.credit) add('credit', 0.95);
    if (c0.payment) add('payment', 0.95);
    if (c0.gave) add(c0.to ? 'credit' : 'payment', 0.6);
    if (c0.by) add('payment', 0.6);
    if (c0.to) add('credit', 0.55);
    if (keys.some((k) => CREDK.has(k)) && !c0.credit) add('credit', 0.6); // baaki / khata: credit in an entry
  }
  if (said(W.reg)) add('register', 0.95);
  else if (said(W.newW) && said(W.cust)) add('register', 0.9);
  else if (said(W.newW)) add('register', 0.5);
  if (said(W.query)) add('balance', heardGroups.length ? 0.4 : 0.85);
  if (said(W.remind)) add('remind', 0.9);
  if (said(W.close)) add('close', said(W.day) || said(W.today) || said(W.hisaab) ? 0.9 : 0.35);
  if (order) {
    if (order.lines.length) add('order', order.done ? 0.95 : 0.9);
    else if (order.vague.length || order.table != null) add('order', 0.7);
    else if (order.done) add('order', 0.6);
  }
  if (goods.length) add('credit', 0.7);
  // something to do is always on offer: what fits a person named, else what the shop mostly does
  const dflt = restaurant ? (who ? ['order', 'payment', 'credit'] : ['order', 'payment', 'balance']) : ['credit', 'payment', 'balance'];
  dflt.forEach((k, j) => add(k, (who ? 0.45 : 0.3) - 0.05 * j));
  const hk = HINT_KINDS.has(hints.kind) ? hints.kind : null;
  if (hk) acts.set(hk, 1);
  const actions = [...acts].map(([kind, score]) => ({ kind, score: r2(score) }))
    .sort((a, b) => b.score - a.score || ACTION_ORDER.indexOf(a.kind) - ACTION_ORDER.indexOf(b.kind)).slice(0, 3);

  // ---- amounts
  const amounts = [];
  const offer = (value, why) => { const v = r2(Number(value)); if (v > 0 && !amounts.some((a) => a.value === v)) amounts.push({ value: v, why }); };
  const ha = Number(hints.amount) > 0 ? r2(Number(hints.amount)) : null;
  // marked rupee amounts first ("300 rupaye"), then the others, the last said first
  const marked = (g) => (keys[g.end + 1] && CURK.has(keys[g.end + 1])) || (keys[g.start - 1] && CURK.has(keys[g.start - 1])) || tokens[g.start - 1] === '₹';
  const heard = heardGroups.slice().reverse().sort((a, b) => (marked(b) ? 1 : 0) - (marked(a) ? 1 : 0)).map((g) => g.value);
  const dishes = order ? order.lines.map((l) => ({ l, it: menuIndex(menu).items.get(l.itemId) })).filter((x) => x.it) : [];
  const priceTotal = dishes.length ? r2(dishes.reduce((s, x) => s + (Number(x.it.price) || 0) * x.l.qty, 0))
    : goods.length ? r2(goods.reduce((s, g) => s + g.price * g.qty, 0)) : null;
  const usual = [];
  if (who) {
    const st = statOf(who.id);
    const kind = hk === 'payment' || hk === 'credit' ? hk : (acts.get('payment') || 0) > (acts.get('credit') || 0) ? 'payment' : 'credit';
    if (kind === 'payment' && st.due > 0) usual.push(st.due);
    [...st[kind]].sort((a, b) => b[1].n - a[1].n || b[1].last - a[1].last || b[0] - a[0]).slice(0, 2).forEach(([v]) => usual.push(v));
  }
  if (ha != null) offer(ha, heard.includes(ha) ? 'heard' : ha === priceTotal ? 'price' : usual.includes(ha) ? 'usual' : 'heard');
  heard.forEach((v) => offer(v, 'heard'));
  if (priceTotal) offer(priceTotal, 'price');
  usual.forEach((v) => offer(v, 'usual'));

  // ---- items
  let items = [];
  const hintItems = Array.isArray(hints.items) ? hints.items.filter((x) => x && x.id != null) : [];
  if (restaurant) {
    const idx = menuIndex(menu);
    const card = (it, qty, score) => ({ id: it.id, name: itemName(it, lang), price: Number(it.price) || 0, qty, score: r2(score) });
    for (const x of hintItems) { const it = idx.items.get(x.id); if (it) items.push(card(it, Number(x.qty) > 0 ? Number(x.qty) : 1, 1)); }
    if (order) {
      for (const l of order.lines) { const it = idx.items.get(l.itemId); if (it) items.push(card(it, l.qty, l.fuzzy ? 0.85 : 1)); }
      let k = 0;
      for (const v of order.vague) for (const id of v.suggestions) { const it = idx.items.get(id); if (it) items.push(card(it, v.qty ?? 1, Math.max(0.3, 0.6 - 0.05 * k++))); }
    }
  } else {
    for (const x of hintItems) { const pr = stats.prices.get(x.id); if (L.ITEMS[x.id]) items.push({ id: x.id, name: nameOfGoods(x.id, lang), price: pr ? pr.price : null, qty: Number(x.qty) > 0 ? Number(x.qty) : 1, score: 1 }); }
    items.push(...goods);
  }
  const seen = new Set();
  items = items.filter((x) => !seen.has(x.id) && seen.add(x.id)).slice(0, 5);

  return {
    people: people.map((p) => ({ id: p.c.id, name: p.c.name, nameDev: p.c.nameDev || null, no: p.c.no ?? null, score: r2(p.score), why: p.why })),
    actions,
    amounts: amounts.slice(0, 3),
    items,
  };
}
