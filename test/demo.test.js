// Demo books: kirana and restaurant.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoState, DEMO_REGULARS } from '../src/demo.js';
import { freshState, dayEnd, dayEndReply, balanceOf } from '../src/ledger.js';
import { DEMO_MENU, orderTotal } from '../src/menu.js';
import { parseBackup } from '../src/store.js';

const NOW = new Date(2026, 11, 12, 21, 30).getTime();

test('kirana demo: today\'s seed, state v3, no menu, no orders, business kirana', () => {
  const d = demoState('kirana', NOW), f = freshState(NOW);
  assert.equal(d.v, 3);
  assert.deepEqual(d.customers, f.customers); assert.deepEqual(d.entries, f.entries);
  assert.deepEqual(d.menu, []); assert.deepEqual(d.orders, []);
  assert.equal(d.settings.business, 'kirana');
  assert.deepEqual(demoState(undefined, NOW), d, 'kirana is the default');
});

test('restaurant demo: the demo menu, 6-8 regulars, orders today paid, on khata and open', () => {
  const d = demoState('restaurant', NOW);
  assert.equal(d.v, 3); assert.equal(d.settings.business, 'restaurant'); assert.ok(d.settings.shop);
  assert.deepEqual(d.menu.map((m) => m.id), DEMO_MENU.map((m) => m.id));
  assert.notEqual(d.menu[0], DEMO_MENU[0], 'a copy: editing the demo menu leaves DEMO_MENU alone');
  assert.ok(d.customers.length >= 6 && d.customers.length <= 8); assert.deepEqual(d.customers.map((c) => c.id), DEMO_REGULARS.map((c) => c.id));
  const day0 = new Date(NOW); day0.setHours(0, 0, 0, 0);
  const today = d.orders.filter((o) => Date.parse(o.at) >= day0.getTime());
  for (const st of ['paid', 'khata', 'open']) assert.ok(today.some((o) => o.status === st), `an order today that is ${st}`);
  const ids = new Set(DEMO_MENU.map((m) => m.id)), cs = new Set(d.customers.map((c) => c.id));
  for (const o of d.orders) {
    assert.ok(o.lines.length && o.lines.every((l) => ids.has(l.itemId) && l.qty > 0 && l.price === DEMO_MENU.find((m) => m.id === l.itemId).price), o.id);
    assert.equal(o.total, orderTotal(o.lines)); assert.ok(Date.parse(o.at) <= NOW, `${o.id} is not in the future`);
    if (o.status === 'khata') assert.ok(cs.has(o.customerId));
  }
});

test('every khata order has exactly one credit entry of its total; dues come from those and the payments', () => {
  const d = demoState('restaurant', NOW);
  for (const o of d.orders.filter((x) => x.status === 'khata')) {
    const es = d.entries.filter((e) => e.orderId === o.id);
    assert.equal(es.length, 1, o.id);
    assert.deepEqual([es[0].customerId, es[0].type, es[0].amount, es[0].at, es[0].cat], [o.customerId, 'credit', o.total, o.at, 'meal']);
  }
  assert.equal(d.entries.filter((e) => e.orderId).length, d.orders.filter((o) => o.status === 'khata').length);
  assert.ok(d.customers.every((c) => balanceOf(d.entries, c.id) > 0), 'every regular owes something');
});

test('the day end counts the orders paid today as sales', () => {
  const d = demoState('restaurant', NOW);
  const s = dayEnd(d.customers, d.entries, new Date(NOW), d.orders);
  const day0 = new Date(NOW); day0.setHours(0, 0, 0, 0);
  const paid = d.orders.filter((o) => o.status === 'paid' && Date.parse(o.at) >= day0.getTime());
  assert.deepEqual(s.sales, { total: paid.reduce((a, o) => a + o.total, 0), count: paid.length });
  assert.ok(s.credit.count >= 3, 'the khata orders of the day are credit');
  assert.match(dayEndReply(s, 'en'), new RegExp(`^Sales ₹[\\d,]+ from ${paid.length} paid orders\\. Today: `));
});

test('early in the day nothing lands in the future, and the order of the day is kept', () => {
  for (const at of [new Date(2026, 11, 12, 0, 5), new Date(2026, 11, 12, 7, 0), new Date(2026, 11, 12, 13, 0)]) {
    const d = demoState('restaurant', at.getTime());
    assert.ok(d.orders.every((o) => Date.parse(o.at) <= at.getTime()), String(at));
    assert.ok(d.entries.every((e) => Date.parse(e.at) <= at.getTime()), String(at));
    const day0 = new Date(at); day0.setHours(0, 0, 0, 0);
    const today = d.orders.filter((o) => Date.parse(o.at) >= day0.getTime());
    assert.equal(today.length, 8);
    assert.deepEqual(today.map((o) => o.at), today.map((o) => o.at).slice().sort());
  }
});

test('same time, same demo; a backup of it restores as v3 with menu and orders', () => {
  assert.deepEqual(demoState('restaurant', NOW), demoState('restaurant', NOW));
  const d = demoState('restaurant', NOW);
  const { state } = parseBackup(JSON.parse(JSON.stringify({ ...d, app: 'bolkhata' })));
  assert.equal(state.v, 3);
  assert.deepEqual(state.menu, d.menu); assert.deepEqual(state.orders, d.orders);
  assert.deepEqual(state.entries.filter((e) => e.orderId).length, d.entries.filter((e) => e.orderId).length);
  assert.equal(state.customers.find((c) => c.id === 'r3').lang, 'ta', 'every app language is kept for a customer');
  const v2 = parseBackup(JSON.parse(JSON.stringify({ ...freshState(NOW), v: 2, menu: undefined, orders: undefined })));
  assert.deepEqual([v2.state.v, v2.state.menu, v2.state.orders], [3, [], []], 'a v2 backup reads as v3');
  assert.throws(() => parseBackup({ ...d, v: 4 }), /newer/);
  assert.throws(() => parseBackup({ ...d, orders: [{ ...d.orders[0], status: 'gone' }] }), /bad status/);
  assert.throws(() => parseBackup({ ...d, menu: [{ id: 'x', name: {}, price: 5 }] }), /no name/);
});
