// What a customer usually does, from the book: the priors the deal session and Gemini's context use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priorsFor, suggestFor, PRIORS } from '../src/priors.js';

const DAY = 864e5;
const NOW = new Date(2026, 11, 13, 10, 0, 0).getTime(); // local 10:00, so hours read the same in any time zone
let n = 0;
const E = (customerId, daysAgo, type, amount, extra = {}) => ({
  id: 'e' + ++n, customerId, type, amount, items: [], note: '', at: new Date(NOW - daysAgo * DAY).toISOString(), ...extra,
});
const milk = [{ name: 'दूध', qty: 1, unit: 'L' }];

test('no entries, or an unknown customer: neutral priors, never a throw', () => {
  const empty = priorsFor('c1', []);
  assert.deepEqual(empty, {
    count: 0, lastAt: null, typicalHour: null, usualKind: null, usualAmount: null, usualItems: [],
    byKind: { credit: { n: 0, usual: null, median: null, max: null }, payment: { n: 0, usual: null, median: null, max: null } },
    usualDeal: null,
  });
  assert.deepEqual(priorsFor('nobody', [E('c1', 1, 'credit', 50)], NOW), empty);
  assert.deepEqual(priorsFor(null, null), empty);
  assert.equal(suggestFor('c1', [], NOW), null);
});

test('usual kind, usual amount (said twice wins, else the median), the usual deal and its goods', () => {
  const es = [
    E('c1', 9, 'credit', 60, { items: milk }), E('c1', 6, 'credit', 60, { items: milk }), E('c1', 4, 'credit', 240),
    E('c1', 3, 'payment', 300), E('c1', 1, 'credit', 60, { items: milk }), E('c2', 1, 'payment', 500),
  ];
  const p = priorsFor('c1', es, NOW);
  assert.equal(p.count, 5);
  assert.equal(p.usualKind, 'credit');
  assert.equal(p.usualAmount, 60, '60 said three times');
  assert.deepEqual(p.byKind.credit, { n: 4, usual: 60, median: 60, max: 240 });
  assert.deepEqual(p.byKind.payment, { n: 1, usual: 300, median: 300, max: 300 }, 'said once: the median');
  assert.deepEqual(p.usualDeal, { kind: 'credit', amount: 60, items: milk, note: null, n: 3, lastAt: NOW - DAY });
  assert.deepEqual(p.usualItems, milk);
  assert.equal(p.typicalHour, 10);
  assert.equal(p.lastAt, NOW - DAY);
  assert.equal(priorsFor('c2', es, NOW).usualKind, 'payment');
});

test('a tie in kinds goes to the latest; a deal without goods repeats by its note; goods bought twice without a usual deal', () => {
  const tie = [E('c1', 3, 'credit', 100), E('c1', 2, 'payment', 100)];
  assert.equal(priorsFor('c1', tie, NOW).usualKind, 'payment');
  const notes = [E('c1', 5, 'credit', 95, { note: '1 packet चहा' }), E('c1', 2, 'credit', 95, { note: '1 packet चहा' })];
  assert.deepEqual(priorsFor('c1', notes, NOW).usualDeal, { kind: 'credit', amount: 95, items: [], note: '1 packet चहा', n: 2, lastAt: NOW - 2 * DAY });
  const goods = [E('c1', 5, 'credit', 70, { items: milk }), E('c1', 2, 'credit', 90, { items: [{ name: 'दूध', qty: 2, unit: 'L' }] })];
  const p = priorsFor('c1', goods, NOW);
  assert.equal(p.usualDeal, null);
  assert.deepEqual(p.usualItems, [{ name: 'दूध', qty: 2, unit: 'L' }], 'the latest quantity of goods bought twice');
});

test('entries after now are left out, and only credit and payment with a positive amount count', () => {
  const es = [E('c1', 5, 'credit', 60), E('c1', -1, 'payment', 999), E('c1', 2, 'order', 50), E('c1', 2, 'credit', 0), { customerId: 'c1', type: 'credit', amount: 10, at: 'never' }];
  const p = priorsFor('c1', es, NOW);
  assert.equal(p.count, 1);
  assert.equal(p.usualKind, 'credit');
  assert.equal(priorsFor('c1', es, NOW + 2 * DAY).count, 2, 'later, the future entry is in');
});

test('only the last PRIORS.window entries shape the usual', () => {
  const es = [];
  for (let i = 0; i < 40; i++) es.push(E('c1', 80 - i, 'payment', 500));
  for (let i = 0; i < PRIORS.window; i++) es.push(E('c1', 30 - i * 0.5, 'credit', 75));
  const p = priorsFor('c1', es, NOW);
  assert.equal(p.count, 40 + PRIORS.window);
  assert.equal(p.usualKind, 'credit');
  assert.equal(p.byKind.payment.n, 0);
});

test('suggestFor: a repeated, recent deal is offered again; once, or stale, it is not', () => {
  const es = [E('c1', 9, 'credit', 60, { items: milk }), E('c1', 2, 'credit', 60, { items: milk })];
  const s = suggestFor('c1', es, NOW);
  assert.deepEqual(s, { customerId: 'c1', kind: 'credit', amount: 60, items: milk, note: null, n: 2, score: 0.8 });
  assert.equal(suggestFor('c1', [es[0]], NOW), null, 'said once is not a habit');
  assert.equal(suggestFor('c1', es, NOW + PRIORS.staleDays * DAY), null, 'not done for two months');
  const night = new Date(2026, 11, 13, 22, 0, 0).getTime();
  assert.equal(suggestFor('c1', es, night).score, 0.7, 'away from the usual hour: less sure');
  const many = Array.from({ length: 6 }, (_, i) => E('c1', 10 - i, 'credit', 60, { items: milk }));
  assert.equal(suggestFor('c1', many, NOW).score, 1);
});

test('cached by content: a JSON copy and an array grown in place both read right; callers get copies', () => {
  const es = [E('c1', 3, 'credit', 60, { items: milk }), E('c1', 1, 'credit', 60, { items: milk })];
  const a = priorsFor('c1', es, NOW);
  assert.deepEqual(priorsFor('c1', JSON.parse(JSON.stringify(es)), NOW), a);
  es.push(E('c1', 0.5, 'payment', 500));
  assert.equal(priorsFor('c1', es, NOW).count, 3, 'a push is seen');
  a.usualItems.push({ name: 'x' }); a.byKind.credit.n = 99;
  assert.equal(priorsFor('c1', es, NOW).byKind.credit.n, 2, 'changing a result does not change the cache');
});

test('fast: 3000 entries, 300 customers', () => {
  const es = Array.from({ length: 3000 }, (_, i) => E('p' + (i * 7 % 300), (i % 60) + 0.1, i % 5 ? 'credit' : 'payment', 20 + (i * 37 % 400)));
  priorsFor('p1', es, NOW);
  const times = [];
  for (let i = 0; i < 300; i++) { const t0 = performance.now(); priorsFor('p' + i, es, NOW); suggestFor('p' + i, es, NOW); times.push(performance.now() - t0); }
  times.sort((x, y) => x - y);
  assert.ok(times[150] < 1, `median ${times[150].toFixed(3)} ms`);
  const copy = JSON.parse(JSON.stringify(es));
  const t0 = performance.now(); priorsFor('p1', copy, NOW);
  assert.ok(performance.now() - t0 < 50, 'a fresh copy is indexed once');
});
