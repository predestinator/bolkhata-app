// askContext (src/context.js): the shop's numbers sent with a question to the AI. Totals for today, the week and the
// month match the ledger; the 10 biggest dues; customers named in the question (any script, or by number) with their
// last 10 entries; today's orders and the menu for a restaurant. Never a phone number, a UPI ID, a photo, the owner's
// details or a raw transcript. Under 6 KB however big the book. And it runs in a bare JavaScript context, as the iOS
// engine bundle runs it in JavaScriptCore.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { askContext, namedCustomers, scrub, utf8Bytes, ASK_CONTEXT } from '../src/context.js';
import { freshState, totals, periodRange, dues, balanceOf } from '../src/ledger.js';
import { DEMO_MENU, itemName } from '../src/menu.js';

const NOW = new Date('2026-12-13T14:05:00'); // a Sunday
const seed = () => freshState(NOW.getTime());
const J = (x) => JSON.stringify(x);

test('context: shop, business, clock, book size, and today / week / month totals as the ledger counts them', () => {
  const st = seed();
  const c = askContext(st, { now: NOW, question: 'aaj kitna aaya?', lang: 'hi' });
  assert.equal(c.shop, 'Shree Ganesh Kirana');
  assert.equal(c.business, 'kirana');
  assert.equal(c.now, '2026-12-13 14:05 Sunday');
  assert.deepEqual(c.book, { customers: st.customers.length, entries: st.entries.length, since: '2026-11-17' });
  for (const k of ['today', 'week', 'month']) {
    const { from, to } = periodRange(k, NOW);
    const t = totals(st.entries, from, to);
    const credits = st.entries.filter((e) => e.type === 'credit' && new Date(e.at) >= from && new Date(e.at) < to).length;
    assert.deepEqual(c[k], { credit: { amount: t.credit, count: credits }, payments: { amount: t.payment, count: t.count - credits } }, k);
  }
  assert.ok(!('sales' in c.today) && !('orders' in c) && !('menu' in c), 'a kirana has no sales, orders or menu');
  assert.equal(c.customers, undefined, 'nobody named');
  // now as ms or an ISO string reads the same
  assert.deepEqual(askContext(st, { now: NOW.getTime(), question: 'x' }), askContext(st, { now: NOW.toISOString(), question: 'x' }));
});

test('context: the 10 biggest dues, biggest first, with the total and how many owe', () => {
  const st = seed();
  for (let i = 0; i < 12; i++) {
    st.customers.push({ id: `x${i}`, no: 20 + i, name: `Extra ${i}`, nameDev: null, lang: 'hi', phone: '' });
    st.entries.push({ id: `xe${i}`, customerId: `x${i}`, type: 'credit', amount: 50 * (i + 1), items: [], note: '', raw: '', at: NOW.toISOString(), cat: 'other' });
  }
  const c = askContext(st, { now: NOW, question: '', lang: 'en' });
  const all = dues(st.customers, st.entries);
  assert.equal(c.dues.count, all.length);
  assert.equal(c.dues.total, Math.round(all.reduce((s, x) => s + x.bal, 0) * 100) / 100);
  assert.equal(c.dues.top.length, ASK_CONTEXT.dues);
  assert.deepEqual(c.dues.top.map((d) => d.no), all.slice(0, 10).map((x) => x.c.no));
  assert.deepEqual(Object.keys(c.dues.top[0]).sort(), ['due', 'name', 'no']);
  for (let i = 1; i < c.dues.top.length; i++) assert.ok(c.dues.top[i - 1].due >= c.dues.top[i].due);
  // names in the asked language's script where the book has them
  assert.equal(askContext(seed(), { now: NOW, lang: 'hi' }).dues.top[0].name, 'गणेश कुलकर्णी');
  assert.equal(askContext(seed(), { now: NOW, lang: 'en' }).dues.top[0].name, 'Ganesh Kulkarni');
});

test('context: customers named in the question, in any script or by number, with their last 10 entries newest first', () => {
  const st = seed();
  for (let d = 1; d <= 14; d++) st.entries.push({ id: `r${d}`, customerId: 'c1', type: d % 3 ? 'credit' : 'payment', amount: 10 * d, items: [{ name: 'rice', qty: 2, unit: 'kg' }], note: '', raw: '', at: new Date(NOW.getTime() - d * 36e5).toISOString(), cat: 'other' });
  const c = askContext(st, { now: NOW, question: 'Ramesh ne is mahine kitna diya?', lang: 'en' });
  assert.equal(c.customers.length, 1);
  const r = c.customers[0];
  assert.equal(r.no, 1); assert.equal(r.name, 'Ramesh Patil');
  assert.equal(r.due, balanceOf(st.entries, 'c1'));
  assert.equal(r.entries.length, ASK_CONTEXT.entries);
  assert.deepEqual(r.entries[0], { at: '2026-12-13 13:05', type: 'credit', amount: 10, note: '2 kg rice' });
  for (let i = 1; i < r.entries.length; i++) assert.ok(r.entries[i - 1].at >= r.entries[i].at);
  const { from, to } = periodRange('month', NOW);
  const mine = st.entries.filter((e) => e.customerId === 'c1');
  assert.deepEqual(r.month, { credit: totals(mine, from, to).credit, payments: totals(mine, from, to).payment });
  assert.ok(r.week && typeof r.week.credit === 'number');
  // other scripts, a number, two names, nobody
  const names = (q) => namedCustomers(q, st.customers).map((x) => x.id);
  assert.deepEqual(names('रमेश ने कितना दिया'), ['c1']);
  assert.deepEqual(names('রমেশ এই মাসে কত দিয়েছে?'), ['c1']);
  assert.deepEqual(names('சுனிதா எவ்வளவு கொடுத்தாங்க'), ['c2']);
  assert.deepEqual(names('7 number ka hisaab kya hai?'), ['c7']);
  assert.deepEqual(names('Sunita aur Imran mein kiska baaki zyada hai').sort(), ['c2', 'c3']);
  assert.deepEqual(names('GST kya hai?'), []);
  assert.deepEqual(names('kya mujhe kal doodh mangwana chahiye'), []);
  assert.equal(askContext(st, { now: NOW, question: 'Diwali par kya stock karun?' }).customers, undefined);
});

test('context: no phone numbers, UPI IDs, photos, owner details or raw transcripts, even in notes', () => {
  const st = seed();
  st.settings = { ...st.settings, owner: 'Owner Sahu', phone: '9876543210', vpa: 'shreeganesh@upi', shop: 'Ganesh Kirana 98765 43210' };
  st.photos = { c1: 'data:image/png;base64,iVBORw0KGgo' };
  st.customers[0].photo = 'data:image/jpeg;base64,/9j/4AAQ';
  st.entries.push({ id: 'p1', customerId: 'c1', type: 'payment', amount: 120, items: [], note: 'paid to ramesh@okaxis, call +91 98000 11111', raw: 'RAW-TRANSCRIPT Ramesh ne 120 diye', at: NOW.toISOString(), cat: 'other' });
  const c = askContext(st, { now: NOW, question: 'Ramesh ka hisaab kya hai', lang: 'en' });
  const s = J(c);
  for (const bad of ['98000000', '9876543210', '98765', '98000 11111', '@upi', '@okaxis', 'shreeganesh', 'data:image', 'base64', 'Owner Sahu', 'RAW-TRANSCRIPT', '"phone"', '"vpa"', '"photo"'])
    assert.ok(!s.includes(bad), `leaked ${bad}`);
  assert.equal(c.shop, 'Ganesh Kirana');
  assert.equal(c.customers[0].entries[0].note, 'paid to , call');
  // dates and amounts are not mistaken for phone numbers
  assert.equal(scrub('2026-12-13 14:05'), '2026-12-13 14:05');
  assert.equal(scrub('1200 + 300 = 1500'), '1200 + 300 = 1500');
  assert.equal(scrub('9800000001'), '');
  assert.equal(utf8Bytes('a₹र😀'), 1 + 3 + 3 + 4);
});

test('context: a restaurant gets today\'s orders, sales and order counts, and the menu with prices in the asked language', () => {
  const st = { ...seed(), settings: { ...seed().settings, business: 'restaurant', shop: 'Udupi Cafe' }, menu: DEMO_MENU };
  const at = (h) => new Date(`2026-12-13T${h}:00:00`).toISOString();
  st.orders = [
    { id: 'o1', at: at('09'), table: 2, lines: [{ itemId: 'dosa_masala', qty: 2, price: 80 }, { itemId: 'masala_chai', qty: 2, price: 20 }], total: 200, status: 'paid', paidBy: 'cash', customerId: null },
    { id: 'o2', at: at('10'), table: 5, lines: [{ itemId: 'idli', qty: 3, price: 40 }], total: 120, status: 'open', customerId: null },
    { id: 'o3', at: at('11'), table: null, lines: [{ itemId: 'dosa_masala', qty: 1, price: 80 }], total: 80, status: 'khata', customerId: 'c1' },
    { id: 'o4', at: at('12'), table: 1, lines: [], total: 0, status: 'open', customerId: null }, // empty: not an order yet
    { id: 'o5', at: new Date('2026-12-12T20:00:00').toISOString(), table: 3, lines: [{ itemId: 'samosa', qty: 4, price: 20 }], total: 80, status: 'paid', customerId: null },
  ];
  const c = askContext(st, { now: NOW, question: 'aaj kitni bikri hui?', lang: 'hi' });
  assert.equal(c.business, 'restaurant');
  assert.deepEqual(c.today.sales, { amount: 200, count: 1 });
  assert.equal(c.today.orders, 3);
  assert.deepEqual(c.week.sales, { amount: 280, count: 2 }); // Saturday's order is in this week (Monday to Sunday)
  assert.equal(c.week.orders, 4);
  assert.equal(c.orders.count, 3);
  assert.deepEqual(c.orders.paid, { count: 1, amount: 200 });
  assert.deepEqual(c.orders.open, { count: 1, amount: 120 });
  assert.deepEqual(c.orders.khata, { count: 1, amount: 80 });
  assert.deepEqual(c.orders.tables, [5]);
  assert.deepEqual(c.orders.items[0], { name: 'मसाला डोसा', qty: 3 });
  assert.equal(c.menu.length, DEMO_MENU.length);
  assert.deepEqual(c.menu[0], { name: itemName(DEMO_MENU[0], 'hi'), price: DEMO_MENU[0].price });
  assert.equal(askContext(st, { now: NOW, lang: 'ta' }).menu[0].name, itemName(DEMO_MENU[0], 'ta'));
  assert.ok(utf8Bytes(J(c)) <= ASK_CONTEXT.maxBytes);
});

test('context: a big book still fits in about 6 KB, keeping totals, dues and the customers asked about', () => {
  const st = { ...seed(), settings: { ...seed().settings, business: 'restaurant' }, customers: [], entries: [], orders: [] };
  const long = 'बहुत लंबा सामान का विवरण जो कभी खत्म ही नहीं होता '.repeat(4);
  for (let i = 1; i <= 999; i++) {
    st.customers.push({ id: `c${i}`, no: i, name: `Customer${i} Surname${i}`, nameDev: `ग्राहक${i}`, lang: 'hi', phone: String(9000000000 + i) });
    for (let k = 0; k < 20; k++) st.entries.push({ id: `e${i}-${k}`, customerId: `c${i}`, type: k % 4 ? 'credit' : 'payment', amount: 100 + k, items: [], note: long, raw: '', at: new Date(NOW.getTime() - k * 864e5 - i * 6e4).toISOString(), cat: 'other' });
  }
  st.customers[0] = { ...st.customers[0], name: 'Ramesh Patil' };
  st.customers[1] = { ...st.customers[1], name: 'Sunita Jadhav' };
  st.customers[2] = { ...st.customers[2], name: 'Imran Shaikh' };
  st.menu = Array.from({ length: 300 }, (_, i) => ({ id: `m${i}`, name: { en: `Special House Dish Number ${i} With A Long Name`, hi: `खास पकवान नंबर ${i} लंबे नाम वाला` }, price: 100 + i }));
  for (let i = 0; i < 300; i++) st.orders.push({ id: `o${i}`, at: new Date(NOW.getTime() - i * 6e4).toISOString(), table: (i % 20) + 1, lines: [{ itemId: `m${i % 300}`, qty: 1 + (i % 3), price: 100 }], total: 100, status: i % 3 ? 'paid' : 'open', customerId: null });
  const c = askContext(st, { now: NOW, question: 'Ramesh, Sunita aur Imran ka hisaab kya hai?', lang: 'hi' });
  const bytes = utf8Bytes(J(c));
  assert.ok(bytes <= ASK_CONTEXT.maxBytes, `${bytes} bytes`);
  for (const k of ['shop', 'business', 'now', 'book', 'today', 'week', 'month', 'dues', 'orders']) assert.ok(k in c, k);
  assert.equal(c.book.customers, 999);
  assert.ok(c.dues.top.length >= 3 && c.dues.top.length <= 10);
  assert.ok(c.customers?.length >= 1 && c.customers[0].no >= 1 && c.customers[0].no <= 3, 'the customers asked about stay');
  assert.ok(!J(c).includes('900000'), 'no phone numbers');
});

test('context: runs in a bare JavaScript context (no web or Node APIs) and gives the same JSON as the module', async () => {
  const { build, ENTRY } = await import('../scripts/bundle-engine.mjs');
  const warn = console.warn; console.warn = () => {};
  let code;
  try { ({ code } = build([...new Set([...ENTRY, 'context.js'])])); } finally { console.warn = warn; }
  const ctx = vm.createContext({});
  vm.runInContext(code, ctx, { filename: 'engine.js' });
  const E = ctx.BolKhataEngine;
  assert.equal(typeof E.askContext, 'function');
  const st = { ...seed(), settings: { ...seed().settings, business: 'restaurant' }, menu: DEMO_MENU.slice(0, 10),
    orders: [{ id: 'o1', at: NOW.toISOString(), table: 4, lines: [{ itemId: 'idli', qty: 2, price: 40 }], total: 80, status: 'paid', customerId: null }] };
  for (const [question, lang] of [['Ramesh ne is mahine kitna diya?', 'hi'], ['রমেশ কত দিয়েছে', 'bn'], ['7 number ka hisaab', 'en'], ['GST kya hai', 'mr']]) {
    const mine = askContext(st, { now: NOW.getTime(), question, lang });
    const theirs = JSON.parse(E.call('askContext', J([st, { now: NOW.getTime(), question, lang }])));
    assert.deepEqual(theirs, JSON.parse(J(mine)), question);
  }
});
