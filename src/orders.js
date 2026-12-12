// Restaurant orders: the ticket that fills while a customer orders. Pure functions over the state object (no DOM).
// An order is { id, at, table, lines: [{ itemId, qty, price }], total, status: 'open' | 'paid' | 'khata', customerId, paidBy? }.
// A line keeps the price it was ordered at, so a later menu price change leaves old bills as they were.
// Putting an order on a customer's khata also writes one credit entry for them (see docs/CONTRACTS-v6.md).
import * as K from './ledger.js';

const day = (iso) => K.dayKey(iso);
const round2 = (n) => Math.round(n * 100) / 100;
const nameIn = (m, lang) => (!m ? '?' : typeof m.name === 'string' ? m.name : m.name?.[lang] || m.name?.en || Object.values(m.name || {})[0] || m.id);

export const findItem = (menu, id) => (menu || []).find((m) => m.id === id) || null;
export const orderById = (state, id) => (state.orders || []).find((o) => o.id === id) || null;

/** Today's orders, newest first. */
export function ordersOn(state, now = new Date()) {
  const k = day(now);
  return (state.orders || []).filter((o) => day(o.at) === k).sort((a, b) => b.at.localeCompare(a.at));
}

/** The order's number on its day: 1 for the first order of that day, like a kitchen ticket counter. */
export function orderNo(state, o) {
  const k = day(o.at);
  return (state.orders || []).filter((x) => day(x.at) === k && x.at.localeCompare(o.at) <= 0).length;
}

/** Sum of qty × price over the lines, in rupees. */
export const linesTotal = (lines) => round2((lines || []).reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.price) || 0), 0));

/** Starts an empty open order and adds it to state.orders. */
export function newOrder(state, { now = new Date(), table = null } = {}) {
  state.orders ||= [];
  const o = { id: 'o' + now.getTime().toString(36) + Math.random().toString(36).slice(2, 6), at: now.toISOString(), table: table ?? null, lines: [], total: 0, status: 'open', customerId: null };
  state.orders.push(o);
  return o;
}

/** Adds dishes to an open order: the same dish adds to its line. Unknown dishes and quantities under 1 are skipped. */
export function addLines(o, lines, menu) {
  if (o.status !== 'open') return o;
  for (const { itemId, qty = 1 } of lines || []) {
    const m = findItem(menu, itemId), n = Math.round(Number(qty));
    if (!m || !(n >= 1)) continue;
    const line = o.lines.find((l) => l.itemId === itemId);
    if (line) line.qty += n; else o.lines.push({ itemId, qty: n, price: Number(m.price) || 0 });
  }
  o.total = linesTotal(o.lines);
  return o;
}

/** Sets one dish's quantity; 0 takes the line off. */
export function setQty(o, itemId, qty, menu) {
  if (o.status !== 'open') return o;
  const n = Math.max(0, Math.round(Number(qty) || 0));
  const line = o.lines.find((l) => l.itemId === itemId);
  if (!line) { if (n) addLines(o, [{ itemId, qty: n }], menu); return o; }
  if (n) line.qty = n; else o.lines = o.lines.filter((l) => l !== line);
  o.total = linesTotal(o.lines);
  return o;
}

export function setTable(o, table) {
  const n = Number(table);
  o.table = Number.isInteger(n) && n > 0 && n < 1000 ? n : null;
  return o;
}

/** Paid at the counter: 'cash' or 'upi'. */
export function payOrder(o, how = 'cash') {
  if (o.status !== 'open' || !o.lines.length) return false;
  o.status = 'paid'; o.paidBy = how === 'upi' ? 'upi' : 'cash'; o.paidAt = new Date().toISOString();
  return true;
}

/** "2 Masala Dosa, 1 Filter Coffee" in lang. */
export const orderSummary = (o, menu, lang = 'en') => o.lines.map((l) => `${l.qty} ${nameIn(findItem(menu, l.itemId), lang)}`).join(', ');

/**
 * Puts the order on a customer's khata: the order is marked 'khata' and one credit entry for its total is written,
 * with the dishes as its items. Returns the entry, or null when the order cannot go on khata.
 */
export function khataOrder(state, o, customerId, { lang = 'en', now = new Date() } = {}) {
  if (o.status !== 'open' || !o.lines.length || !(o.total > 0) || !state.customers.some((c) => c.id === customerId)) return null;
  const items = o.lines.map((l) => ({ name: nameIn(findItem(state.menu, l.itemId), lang), qty: l.qty, unit: 'pc' }));
  const e = K.makeEntry({ type: 'credit', amount: o.total, items, note: orderSummary(o, state.menu, lang), raw: '' }, customerId, now);
  e.cat = 'meal'; // the book's food-order category
  e.orderId = o.id;
  state.entries.push(e);
  o.status = 'khata'; o.customerId = customerId; o.entryId = e.id;
  return e;
}

/** Takes an order off the books (an open order only; a paid or khata order stays as a record). */
export function dropOrder(state, o) {
  if (o.status !== 'open') return false;
  state.orders = (state.orders || []).filter((x) => x !== o);
  return true;
}
