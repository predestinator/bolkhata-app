// A customer's WhatsApp opt-in (Meta requires it before business-initiated messages) survives a backup round trip.
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { parseBackup } = await import('../src/store.js');

const base = (customers) => ({ v: 3, customers, entries: [], settings: {}, menu: [], orders: [] });

test('waOk and its time are kept for a customer who agreed', () => {
  const { state } = parseBackup(base([{ id: 'c1', no: 1, name: 'Ramesh Patil', phone: '9800000001', lang: 'hi', waOk: true, waOkAt: '2026-12-12T10:00:00.000Z' }]));
  assert.equal(state.customers[0].waOk, true);
  assert.equal(state.customers[0].waOkAt, '2026-12-12T10:00:00.000Z');
});

test('no consent unless it is exactly true; a bad time is dropped', () => {
  const { state } = parseBackup(base([
    { id: 'c1', no: 1, name: 'A', phone: '', lang: 'hi', waOk: 'yes' },
    { id: 'c2', no: 2, name: 'B', phone: '', lang: 'hi', waOk: true, waOkAt: 'not a date' },
  ]));
  assert.equal(state.customers[0].waOk, undefined);
  assert.equal(state.customers[1].waOk, true);
  assert.equal(state.customers[1].waOkAt, undefined);
});
