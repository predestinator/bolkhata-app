// Live suggestions while speaking, and the hints a tapped suggestion gives the final reading.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggest } from '../src/suggest.js';
import { interpret } from '../src/commands.js';
import { senseDeal } from '../src/deal.js';
import { SEED_CUSTOMERS as C, seedEntries } from '../src/ledger.js';
import { DEMO_MENU } from '../src/menu.js';
import { demoState } from '../src/demo.js';

const NOW = new Date(2026, 11, 12, 18).getTime();
const E = seedEntries(NOW);
const K = { customers: C, entries: E, menu: [], business: 'kirana', lang: 'hi', now: NOW };
const R = demoState('restaurant', NOW);
const RC = { customers: R.customers, entries: R.entries, menu: R.menu, business: 'restaurant', lang: 'hi', now: NOW };
const ids = (s) => s.people.map((p) => p.id);
const kinds = (s) => s.actions.map((a) => a.kind);

test('the shape: at most 3 people, 3 actions, 3 amounts, 5 items; scores 0..1; why from the contract', () => {
  for (const [t, ctx] of [['', K], ['Ra', K], ['Imran ne 500 jama', K], ['kuch meetha', RC], ['do masala dosa aur ek filter coffee', RC], ['Arjun ke khate mein do chai', RC]]) {
    const s = suggest(t, ctx);
    assert.deepEqual(Object.keys(s), ['people', 'actions', 'amounts', 'items']);
    assert.ok(s.people.length <= 3 && s.actions.length <= 3 && s.amounts.length <= 3 && s.items.length <= 5, t);
    for (const p of s.people) { assert.deepEqual(Object.keys(p), ['id', 'name', 'nameDev', 'no', 'score', 'why']); assert.ok(p.score >= 0 && p.score <= 1); assert.ok(['name', 'number', 'recent', 'due'].includes(p.why)); }
    for (const a of s.actions) { assert.ok(['credit', 'payment', 'balance', 'remind', 'order', 'register', 'close'].includes(a.kind)); assert.ok(a.score >= 0 && a.score <= 1); }
    for (const a of s.amounts) { assert.ok(a.value > 0); assert.ok(['heard', 'price', 'usual'].includes(a.why)); }
    for (const i of s.items) { assert.deepEqual(Object.keys(i), ['id', 'name', 'price', 'qty', 'score']); assert.ok(i.score >= 0 && i.score <= 1); }
  }
  assert.deepEqual(suggest('', {}), { people: [], actions: [{ kind: 'credit', score: 0.3 }, { kind: 'payment', score: 0.25 }, { kind: 'balance', score: 0.2 }], amounts: [], items: [] });
});

test('people by name in Latin, Devanagari and other scripts, with case endings, and by customer number', () => {
  for (const t of ['Ramesh', 'रमेश', 'रमेशला', 'Rameshko', 'রমেশকে', 'ரமேஷ்', 'రమేష్', 'ਰਮੇਸ਼', 'Ramesh Patil ko']) {
    const s = suggest(t, K);
    assert.equal(s.people[0].id, 'c1', t); assert.equal(s.people[0].why, 'name', t); assert.ok(s.people[0].score >= 0.9, t);
  }
  assert.deepEqual(suggest('7 number', K).people[0], { id: 'c7', name: 'Lakshmi Naik', nameDev: 'लक्ष्मी नाईक', no: 7, score: 1, why: 'number' });
  assert.equal(suggest('saat number wale ko', K).people[0].id, 'c7');
  assert.equal(suggest('Ganesh kul', K).people[0].id, 'c4', 'surname prefix');
  assert.equal(suggest('Imran ne', K).people[0].id, 'c3');
  assert.equal(suggest('Karthik', RC).people[0].id, 'r3');
  assert.equal(suggest('கார்த்திக்', RC).people[0].id, 'r3', 'a Tamil name heard in Tamil');
});

test('a prefix of two letters finds people; ties go to recent activity, then dues', () => {
  const people = [{ id: 'a', no: 1, name: 'Rajesh Kumar' }, { id: 'b', no: 2, name: 'Ramesh Patil' }, { id: 'c', no: 3, name: 'Suresh Rao' }];
  const e = (customerId, daysAgo, amount = 100) => ({ id: customerId + daysAgo, customerId, type: 'credit', amount, at: new Date(NOW - daysAgo * 864e5).toISOString() });
  const s1 = suggest('Ra', { customers: people, entries: [e('a', 1), e('b', 5)] });
  assert.deepEqual(ids(s1), ['a', 'b']); assert.equal(s1.people[0].score, s1.people[1].score, 'same prefix, same score');
  assert.deepEqual(ids(suggest('Ra', { customers: people, entries: [e('a', 5), e('b', 1)] })), ['b', 'a'], 'the more recent first');
  assert.deepEqual(ids(suggest('Ra', { customers: people, entries: [e('a', 2, 50), e('b', 2, 900)] })), ['b', 'a'], 'same day: the bigger due first');
  assert.deepEqual(ids(suggest('Ra', { customers: people, entries: [] })), ['a', 'b'], 'no history: by number');
  assert.equal(suggest('Rames', K).people[0].id, 'c1');
});

test('nobody named: recent people when nothing is said, people who owe most for a payment', () => {
  assert.deepEqual(suggest('', K).people.map((p) => p.why), ['recent', 'recent', 'recent']);
  const pay = suggest('jama', K);
  assert.ok(pay.people.every((p) => p.why === 'due'));
  const due = (id) => E.filter((x) => x.customerId === id).reduce((a, x) => a + (x.type === 'credit' ? x.amount : -x.amount), 0);
  assert.ok(due(pay.people[0].id) >= due(pay.people[1].id));
  assert.deepEqual(suggest('do masala dosa', RC).people, [], 'a table order names nobody');
});

test('actions from the deal words; order for a restaurant; something to do always offered', () => {
  assert.equal(kinds(suggest('Ramesh ko 200 udhaar', K))[0], 'credit');
  assert.equal(kinds(suggest('Imran ne 500 jama kiye', K))[0], 'payment');
  assert.equal(kinds(suggest('Imran ne', K))[0], 'payment', '"ne" after a name leans to payment');
  assert.equal(kinds(suggest('Babulal ka kitna', K))[0], 'balance');
  assert.equal(kinds(suggest('Ramesh ko yaad dilao', K))[0], 'remind');
  assert.equal(kinds(suggest('naya grahak', K))[0], 'register');
  assert.equal(kinds(suggest('aaj ka hisaab band karo', K))[0], 'close');
  assert.equal(kinds(suggest('do masala dosa', RC))[0], 'order');
  assert.equal(kinds(suggest('kuch meetha', RC))[0], 'order');
  assert.deepEqual(kinds(suggest('Ramesh', K)), ['credit', 'payment', 'balance']);
  assert.deepEqual(kinds(suggest('', RC)), ['order', 'payment', 'balance']);
});

test('amounts: heard, price × qty of dishes, and the customer\'s usual (the due for a payment)', () => {
  assert.deepEqual(suggest('Imran ne 500', K).amounts[0], { value: 500, why: 'heard' });
  assert.deepEqual(suggest('Ramesh ko 2 kilo', K).amounts.filter((a) => a.why === 'heard'), [], 'a quantity is not an amount');
  assert.deepEqual(suggest('do masala dosa aur ek filter coffee', RC).amounts[0], { value: 190, why: 'price' });
  const due = E.filter((x) => x.customerId === 'c3').reduce((a, x) => a + (x.type === 'credit' ? x.amount : -x.amount), 0);
  assert.deepEqual(suggest('Imran ne', K).amounts[0], { value: due, why: 'usual' });
  const usual = suggest('Ramesh', K).amounts;
  assert.ok(usual.length && usual.every((a) => a.why === 'usual' && E.some((x) => x.customerId === 'c1' && x.type === 'credit' && x.amount === a.value)));
  assert.deepEqual(suggest('table 4 do chai 50 rupaye', RC).amounts, [{ value: 50, why: 'heard' }, { value: 40, why: 'price' }], 'the table number is not an amount');
});

test('items: dishes heard and dishes for a vague ask; kirana goods heard with a known price', () => {
  const s = suggest('do masala dosa aur ek filter coffee', RC);
  assert.deepEqual(s.items.map((i) => [i.id, i.qty, i.price, i.score]), [['dosa_masala', 2, 80, 1], ['filter_coffee', 1, 30, 1]]);
  assert.equal(s.items[0].name, 'मसाला डोसा', 'named in the app language');
  assert.equal(suggest('do masala dosa', { ...RC, lang: 'ta' }).items[0].name, 'மசாலா தோசை');
  assert.deepEqual(suggest('kuch meetha', RC).items.map((i) => i.id).slice(0, 4), ['gulab_jamun', 'rasmalai', 'kheer', 'ice_cream']);
  assert.deepEqual(suggest('ek biryani', RC).items.map((i) => i.id), ['biryani_veg', 'biryani_chicken']);
  // Sunita bought 5 kg atta for 450 (seed): 90 a kilo
  const k = suggest('Sunita ko 2 kilo atta', K);
  assert.deepEqual(k.items, [{ id: 'atta', name: 'आटा', price: 90, qty: 2, score: 0.9 }]);
  assert.ok(k.amounts.some((a) => a.value === 180 && a.why === 'price'));
  assert.deepEqual(suggest('Sunita ko 2 kilo chawal', K).items, [], 'no price known for rice: no item');
});

test('a tapped hint stays first in its group', () => {
  const s = suggest('Ramesh', { ...K, hints: { customerId: 'c3', kind: 'payment', amount: 300 } });
  assert.equal(s.people[0].id, 'c3'); assert.equal(s.people[0].score, 1); assert.equal(s.people[1].id, 'c1');
  assert.deepEqual(s.actions[0], { kind: 'payment', score: 1 });
  assert.equal(s.amounts[0].value, 300);
  const r = suggest('do chai', { ...RC, hints: { items: [{ id: 'samosa', qty: 2 }] } });
  assert.deepEqual(r.items.map((i) => [i.id, i.qty]), [['samosa', 2], ['masala_chai', 2]]);
});

test('same input, same output (also for JSON copies of the context), and fast at 200 customers and 200 dishes', () => {
  const FIRST = ['Ramesh', 'Suresh', 'Mahesh', 'Ganesh', 'Rajesh', 'Sunita', 'Anita', 'Kavita', 'Meena', 'Imran', 'Farhan', 'Arjun', 'Karan', 'Rohit', 'Priya', 'Neha', 'Lakshmi', 'Karthik', 'Ananya', 'Gopal'];
  const LAST = ['Patil', 'Jadhav', 'Shaikh', 'Kulkarni', 'Yadav', 'Naik', 'Mehta', 'Nair', 'Iyer', 'Verma', 'Das'];
  const customers = Array.from({ length: 200 }, (_, i) => ({ id: 'p' + i, no: i + 1, name: FIRST[i % FIRST.length] + ' ' + LAST[(i * 7) % LAST.length] }));
  const entries = Array.from({ length: 1000 }, (_, i) => ({ id: 'e' + i, customerId: 'p' + (i * 13 % 200), type: i % 4 ? 'credit' : 'payment', amount: 20 + (i * 37 % 500), items: [], note: '', at: new Date(NOW - (i % 40) * 864e5).toISOString() }));
  const menu = [...DEMO_MENU];
  for (let i = 0; menu.length < 200; i++) { const b = DEMO_MENU[i % DEMO_MENU.length]; menu.push({ ...b, id: `${b.id}_${i}`, name: { en: `${b.name.en} Special ${i}` }, aliases: [] }); }
  const ctx = { customers, entries, menu, business: 'restaurant', lang: 'hi', now: NOW };
  const texts = ['', 'Ra', 'Ramesh ko do kilo', 'Imran ne 500 jama', '7 number ko 200 udhaar', 'Karthik ke khate mein do masala dosa aur ek filter coffee', 'kuch meetha', 'table 4 teen samose bas'];
  const a = texts.map((t) => suggest(t, ctx));
  assert.deepEqual(texts.map((t) => suggest(t, JSON.parse(JSON.stringify(ctx)))), a);
  for (const fresh of [false, true]) {
    const times = [];
    for (let r = 0; r < 10; r++) for (const t of texts) { const c = fresh ? JSON.parse(JSON.stringify(ctx)) : ctx; const t0 = performance.now(); suggest(t, c); times.push(performance.now() - t0); }
    times.sort((x, y) => x - y);
    assert.ok(times[Math.floor(times.length / 2)] < 5, `median ${times[Math.floor(times.length / 2)].toFixed(2)} ms`);
  }
});

// ---------- hints in the final reading ----------
const I = (t, hints, o = {}) => interpret(t, C, { uiLang: 'hi', hints, ...o });
const S = (t, hints, o = {}) => senseDeal(t, C, { uiLang: 'hi', hints, ...o });
const REST = { business: 'restaurant', menu: DEMO_MENU };

test('hints fill what the words left out: customer, kind, amount, items', () => {
  let r = I('200 udhaar', { customerId: 'c3' });
  assert.equal(r.intent, 'entry'); assert.equal(r.customer.id, 'c3'); assert.deepEqual(r.missing, []); assert.deepEqual(r.hinted, ['customer']);
  r = I('Ramesh', { kind: 'payment' });
  assert.equal(r.intent, 'entry'); assert.equal(r.type, 'payment'); assert.equal(r.customer.id, 'c1'); assert.deepEqual(r.missing, ['amount']);
  r = I('Ramesh udhaar', { amount: 150 });
  assert.equal(r.amount, 150); assert.deepEqual(r.missing, []); assert.deepEqual(r.hinted, ['amount']);
  r = I('Ramesh', { kind: 'balance' }); assert.equal(r.intent, 'balance'); assert.equal(r.customer.id, 'c1');
  r = I('Ramesh', { kind: 'remind' }); assert.equal(r.intent, 'remind');
  r = I('Suresh Pawar', { kind: 'register' }); assert.equal(r.intent, 'register'); assert.equal(r.name, 'Suresh Pawar');
  r = I('udhaar', { customerId: 'c2', amount: 80 });
  assert.equal(r.customer.id, 'c2'); assert.equal(r.amount, 80); assert.equal(r.type, 'credit'); assert.deepEqual(r.hinted, ['customer', 'amount']);
  r = I('Sunita ko 120 udhaar', { items: [{ id: 'eggs', qty: 12 }] });
  assert.deepEqual(r.items.map((i) => [i.key, i.qty]), [['eggs', 12]]);
  r = I('Ramesh ko 300 ya 400', { amount: 300 });
  assert.equal(r.amount, 300, 'two numbers said without rupees: the tap settles which');
});

test('hints never override an explicit, unambiguous word', () => {
  let r = I('Ramesh ko 200 udhaar', { customerId: 'c3', kind: 'payment', amount: 500 });
  assert.equal(r.customer.id, 'c1'); assert.equal(r.type, 'credit'); assert.equal(r.amount, 200); assert.equal(r.hinted, undefined);
  r = I('Imran ne 500 jama kiye', { kind: 'credit' }); assert.equal(r.type, 'payment');
  r = I('7 number ko 200 udhaar', { customerId: 'c1' }); assert.equal(r.customer.id, 'c7', 'a number said is explicit');
  r = I('Ramesh ko 300 rupaye udhaar', { amount: 400 }); assert.equal(r.amount, 300, 'rupees said is explicit');
  r = I('Babulal ka kitna baaki', { kind: 'credit' }); assert.equal(r.intent, 'balance');
  r = I('naya grahak Suresh', { customerId: 'c1' }); assert.equal(r.intent, 'register'); assert.equal(r.name, 'Suresh');
  r = I('haan', { kind: 'payment', customerId: 'c1' }); assert.equal(r.intent, 'confirm');
  r = I('Ramesh 200 udhaar', { kind: 'balance' }); assert.equal(r.intent, 'entry');
  // no hints: exactly the reading without them
  for (const t of ['Ramesh ko 120 udhaar', 'Imran ne 500 jama kiye', 'रमेश को याद दिलाओ', '7']) assert.deepEqual(I(t, {}), interpret(t, C, { uiLang: 'hi' }));
});

test('a hint settles a close call between two customers', () => {
  const twins = [{ id: 'a', no: 1, name: 'Ramesh Patil' }, { id: 'b', no: 2, name: 'Ramesh Pawar' }];
  const plain = interpret('Ramesh ko 200 udhaar', twins, { uiLang: 'hi' });
  assert.equal(plain.customer.id, 'a');
  const r = interpret('Ramesh ko 200 udhaar', twins, { uiLang: 'hi', hints: { customerId: 'b' } });
  assert.equal(r.customer.id, 'b'); assert.deepEqual(r.hinted, ['customer']);
  assert.equal(interpret('Ramesh Patil ko 200 udhaar', twins, { uiLang: 'hi', hints: { customerId: 'b' } }).customer.id, 'a', 'the full name is not a close call');
});

test('restaurant orders in interpret, with hints for items, khata and the customer', () => {
  let r = I('do masala dosa aur ek filter coffee', undefined, REST);
  assert.equal(r.intent, 'order'); assert.equal(r.total, 190); assert.equal(r.status, 'open');
  assert.deepEqual(r.lines, [{ itemId: 'dosa_masala', qty: 2, price: 80 }, { itemId: 'filter_coffee', qty: 1, price: 30 }]);
  r = I('Ramesh ke khate mein do chai', undefined, REST);
  assert.equal(r.customer.id, 'c1'); assert.equal(r.status, 'khata'); assert.equal(r.total, 40);
  r = I('table 4 teen samose bas', undefined, REST);
  assert.equal(r.table, 4); assert.equal(r.done, true); assert.equal(r.customer, null, '"4" is the table, not customer 4');
  assert.equal(I('Ramesh ko 200 udhaar', undefined, REST).intent, 'entry', 'no dish: a plain entry');
  assert.equal(I('Ramesh ka kitna baaki', undefined, REST).intent, 'balance');
  assert.equal(I('do masala dosa', undefined).intent, 'entry', 'a kirana reads no menu');
  r = I('do chai', { items: [{ id: 'samosa', qty: 2 }, { id: 'masala_chai', qty: 5 }] }, REST);
  assert.deepEqual(r.lines.map((l) => [l.itemId, l.qty]), [['masala_chai', 2], ['samosa', 2]], 'a said count stays; a tapped dish is added');
  r = I('chai', { items: [{ id: 'masala_chai', qty: 3 }] }, REST);
  assert.deepEqual(r.lines.map((l) => [l.itemId, l.qty]), [['masala_chai', 3]], 'a tapped count fills a count nobody said');
  r = I('do chai', { kind: 'credit', customerId: 'c1' }, REST);
  assert.equal(r.status, 'khata'); assert.equal(r.customer.id, 'c1'); assert.deepEqual(r.hinted, ['kind', 'customer']);
  r = I('do chai jama', { kind: 'credit' }, REST); assert.equal(r.status, 'paid', 'paid said beats a khata tap');
  r = I('Ramesh', { kind: 'order', items: [{ id: 'idli', qty: 1 }] }, REST);
  assert.equal(r.intent, 'order'); assert.deepEqual(r.lines, [{ itemId: 'idli', qty: 1, price: 40 }]); assert.equal(r.customer.id, 'c1');
});

test('senseDeal: a tapped kind shows while speaking, unless a firm word says otherwise; orders sense as order', () => {
  let d = S('Ramesh', { kind: 'payment' });
  assert.equal(d.kind, 'payment'); assert.equal(d.firm, true); assert.equal(d.hinted, true);
  d = S('Ramesh ko', { kind: 'payment' }); assert.equal(d.kind, 'payment', '"ko" alone is only a lean');
  d = S('Ramesh udhaar', { kind: 'payment' }); assert.equal(d.kind, 'credit'); assert.equal(d.hinted, undefined);
  d = S('Ramesh 200', { kind: 'balance' }); assert.equal(d.kind, 'credit', 'an amount said is not a balance question');
  d = S('200 udhaar', { customerId: 'c3' }); assert.equal(d.customer.id, 'c3');
  d = S('do masala dosa', undefined, REST);
  assert.equal(d.kind, 'order'); assert.equal(d.amount, 160); assert.deepEqual(d.order.lines, [{ itemId: 'dosa_masala', qty: 2, price: 80 }]);
  d = S('do chai', { kind: 'credit' }, REST); assert.equal(d.kind, 'order'); assert.equal(d.order.status, 'khata');
  assert.deepEqual(S('Ramesh ko 120 udhaar', undefined), senseDeal('Ramesh ko 120 udhaar', C, { uiLang: 'hi' }));
});
