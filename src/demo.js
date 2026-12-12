// Demo books: a kirana (today's seed) and a restaurant (the demo menu, regulars on khata, today's orders). Pure; the
// caller decides which of the owner's own settings (language, voice, onboarding) to keep.
import { freshState, DEFAULT_SETTINGS } from './ledger.js';
import { DEMO_MENU, itemName, orderTotal } from './menu.js';
import { categorize } from './categories.js';

// Office staff, a teacher and a shop owner nearby who eat here and settle at the end of the week or month.
export const DEMO_REGULARS = [
  { id: 'r1', no: 1, name: 'Arjun Mehta', nameDev: 'अर्जुन मेहता', lang: 'hi', phone: '9810000001' },
  { id: 'r2', no: 2, name: 'Priya Nair', nameDev: 'പ്രിയ നായർ', lang: 'ml', phone: '9810000002' },
  { id: 'r3', no: 3, name: 'Karthik Iyer', nameDev: 'கார்த்திக் ஐயர்', lang: 'ta', phone: '9810000003' },
  { id: 'r4', no: 4, name: 'Sneha Kulkarni', nameDev: 'स्नेहा कुलकर्णी', lang: 'mr', phone: '9810000004' },
  { id: 'r5', no: 5, name: 'Rohit Verma', nameDev: 'रोहित वर्मा', lang: 'hi', phone: '9810000005' },
  { id: 'r6', no: 6, name: 'Ananya Das', nameDev: 'অনন্যা দাস', lang: 'bn', phone: '9810000006' },
  { id: 'r7', no: 7, name: 'Farhan Qureshi', nameDev: 'फरहान कुरैशी', lang: 'hi', phone: '9810000007' },
];
// Earlier khata orders: [customerId, daysAgo, hour, minute, [[itemId, qty], ...]]
const PAST_KHATA = [
  ['r1', 19, 13, 10, [['veg_thali', 1], ['chaas', 1]]], ['r1', 12, 9, 0, [['poha', 1], ['masala_chai', 2]]], ['r1', 5, 13, 30, [['dal_makhani', 1], ['butter_naan', 2]]],
  ['r2', 17, 8, 40, [['dosa_masala', 1], ['filter_coffee', 1]]], ['r2', 9, 13, 5, [['curd_rice', 1], ['nimbu_pani', 1]]], ['r2', 3, 8, 45, [['idli', 1], ['medu_vada', 1], ['filter_coffee', 1]]],
  ['r3', 15, 13, 20, [['veg_thali', 1]]], ['r3', 8, 20, 15, [['biryani_veg', 1], ['lassi', 1]]], ['r3', 2, 13, 15, [['veg_thali', 1], ['chaas', 1]]],
  ['r4', 14, 9, 15, [['poha', 1], ['masala_chai', 1]]], ['r4', 6, 13, 40, [['paneer_butter_masala', 1], ['chapati', 3]]],
  ['r5', 20, 20, 30, [['butter_chicken', 1], ['butter_naan', 2], ['cold_drink', 1]]], ['r5', 11, 13, 25, [['chicken_curry', 1], ['steamed_rice', 1]]], ['r5', 4, 20, 10, [['biryani_chicken', 1]]],
  ['r6', 16, 17, 30, [['samosa', 2], ['masala_chai', 2]]], ['r6', 7, 13, 0, [['veg_thali', 1], ['rasmalai', 1]]],
  ['r7', 13, 21, 0, [['chicken_tikka', 1], ['butter_naan', 2]]], ['r7', 6, 20, 45, [['biryani_chicken', 1], ['cold_drink', 1]]], ['r7', 1, 13, 35, [['kadai_paneer', 1], ['tandoori_roti', 4]]],
];
// Payments against the khata: [customerId, daysAgo, hour, amount]
const PAST_PAID = [['r1', 8, 18, 300], ['r2', 6, 19, 210], ['r3', 10, 18, 200], ['r4', 2, 18, 200], ['r5', 7, 21, 500], ['r6', 3, 18, 150], ['r7', 4, 22, 300]];
// Today: [hour, minute, table, status, customerId, [[itemId, qty], ...]]; times later than now are pulled back before it.
const TODAY = [
  [8, 20, 2, 'paid', null, [['dosa_masala', 2], ['filter_coffee', 2]]],
  [8, 45, 5, 'paid', null, [['idli', 1], ['medu_vada', 1], ['masala_chai', 2]]],
  [9, 30, null, 'khata', 'r1', [['poha', 1], ['masala_chai', 1]]],
  [12, 50, 1, 'paid', null, [['butter_chicken', 1], ['butter_naan', 3], ['jeera_rice', 1]]],
  [13, 10, null, 'khata', 'r3', [['veg_thali', 1], ['chaas', 1]]],
  [13, 25, 3, 'paid', null, [['biryani_chicken', 1], ['cold_drink', 1]]],
  [13, 40, null, 'khata', 'r5', [['paneer_butter_masala', 1], ['tandoori_roti', 3], ['lassi', 1]]],
  [99, 0, 4, 'open', null, [['masala_chai', 2], ['samosa', 2]]], // still at the table: a few minutes ago
];

const PRICE = new Map(DEMO_MENU.map((m) => [m.id, m.price]));
const linesOf = (pairs) => pairs.map(([itemId, qty]) => ({ itemId, qty, price: PRICE.get(itemId) }));
const noteOf = (lines) => lines.map((l) => `${l.qty} ${itemName(DEMO_MENU.find((m) => m.id === l.itemId), 'en')}`).join(', ');

/**
 * A full state (v3) to demo with: 'kirana' is today's kirana seed; 'restaurant' is the demo menu, seven regulars, three
 * weeks of khata orders and payments, and today's orders (paid at tables, on khata, one still open). Every khata order
 * has its credit entry (entry.orderId). Settings are the defaults plus the business and the demo shop's name and UPI.
 */
export function demoState(kind = 'kirana', now = Date.now()) {
  if (kind !== 'restaurant') {
    const s = freshState(now);
    return { ...s, v: 3, menu: [], orders: [], settings: { ...s.settings, business: 'kirana' } };
  }
  const nowMs = new Date(now).getTime();
  const day0 = new Date(nowMs); day0.setHours(0, 0, 0, 0);
  const at = (daysAgo, h, m) => { const d = new Date(day0.getTime()); d.setDate(d.getDate() - daysAgo); d.setHours(h, m, 0, 0); return d.getTime(); };
  const orders = [], entries = [];
  let n = 0;
  const addOrder = (t, table, status, customerId, pairs) => {
    const lines = linesOf(pairs), id = 'seedo' + ++n;
    const iso = new Date(t).toISOString();
    orders.push({ id, at: iso, table, lines, total: orderTotal(lines), status, customerId, ...(status === 'paid' ? { paidBy: n % 3 ? 'upi' : 'cash', paidAt: iso } : {}) });
    if (status === 'khata') {
      const e = { id: 'seedr' + n, customerId, type: 'credit', amount: orderTotal(lines), items: [], note: noteOf(lines), raw: '', at: iso, orderId: id };
      entries.push({ ...e, cat: categorize(e) });
    }
  };
  for (const [c, d, h, m, pairs] of PAST_KHATA) addOrder(at(d, h, m), null, 'khata', c, pairs);
  PAST_PAID.forEach(([customerId, d, h, amount], i) => {
    const e = { id: 'seedp' + (i + 1), customerId, type: 'payment', amount, items: [], note: '', raw: '', at: new Date(at(d, h, 0)).toISOString() };
    entries.push({ ...e, cat: categorize(e) });
  });
  // today's orders keep their order and never land in the future: a slot not reached yet moves to just before now
  const span = nowMs - day0.getTime(), tight = span < (TODAY.length + 1) * 4 * 60000; // just after midnight: spread evenly
  TODAY.forEach(([h, m, table, status, c, pairs], i) => {
    const before = nowMs - (TODAY.length - i) * 4 * 60000;
    const t = tight ? day0.getTime() + Math.floor((span * (i + 1)) / (TODAY.length + 1)) : Math.min(h > 23 ? before : at(0, h, m), before);
    addOrder(t, table, status, c, pairs);
  });
  orders.sort((a, b) => a.at.localeCompare(b.at));
  entries.sort((a, b) => a.at.localeCompare(b.at));
  return {
    v: 3,
    customers: DEMO_REGULARS.map((c) => ({ ...c })),
    entries,
    menu: DEMO_MENU.map((m) => ({ ...m, name: { ...m.name }, aliases: [...m.aliases], tags: [...m.tags] })),
    orders,
    settings: { ...DEFAULT_SETTINGS, business: 'restaurant', shop: 'Sai Krupa Restaurant', vpa: 'saikrupa@upi' },
  };
}
