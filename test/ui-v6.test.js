// v6 UI logic without a browser: restaurant orders (orders.js), the hints a tapped chip pins and the language
// confirmation the listening session runs (live.js), and the new labels in all 11 languages. No DOM, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as O from '../src/orders.js';
import * as K from '../src/ledger.js';
import { DEMO_MENU } from '../src/menu.js';
import { st } from '../src/store.js';
import * as LIVE from '../src/live.js';
import { t } from '../src/i18n.js';
import { LANG_LIST } from '../src/langs.js';

const freshBook = () => ({ customers: K.SEED_CUSTOMERS.map((c) => ({ ...c })), entries: [], menu: structuredClone(DEMO_MENU), orders: [] });
const price = (id) => DEMO_MENU.find((m) => m.id === id).price;

test('an order fills line by line: the same dish adds up, unknown dishes are skipped, the total follows', () => {
  const s = freshBook();
  const o = O.newOrder(s, { now: new Date('2026-12-12T12:00:00') });
  assert.equal(o.status, 'open'); assert.equal(s.orders.length, 1);
  O.addLines(o, [{ itemId: 'dosa_masala', qty: 2 }, { itemId: 'filter_coffee', qty: 1 }, { itemId: 'no_such_dish', qty: 3 }], s.menu);
  O.addLines(o, [{ itemId: 'dosa_masala', qty: 1 }], s.menu);
  assert.deepEqual(o.lines.map((l) => [l.itemId, l.qty]), [['dosa_masala', 3], ['filter_coffee', 1]]);
  assert.equal(o.total, 3 * price('dosa_masala') + price('filter_coffee'));
  O.setQty(o, 'filter_coffee', 0, s.menu);
  assert.deepEqual(o.lines.map((l) => l.itemId), ['dosa_masala']);
  assert.equal(o.total, 3 * price('dosa_masala'));
});

test('a line keeps the price it was ordered at when the menu price changes later', () => {
  const s = freshBook();
  const o = O.addLines(O.newOrder(s), [{ itemId: 'idli', qty: 2 }], s.menu);
  s.menu.find((m) => m.id === 'idli').price = 999;
  O.setQty(o, 'idli', 3, s.menu);
  assert.equal(o.total, 3 * price('idli'));
});

test('paid in cash or UPI; an empty order cannot be paid; a paid order cannot change', () => {
  const s = freshBook();
  const empty = O.newOrder(s);
  assert.equal(O.payOrder(empty, 'cash'), false);
  const o = O.addLines(O.newOrder(s), [{ itemId: 'masala_chai', qty: 2 }], s.menu);
  assert.equal(O.payOrder(o, 'upi'), true);
  assert.equal(o.status, 'paid'); assert.equal(o.paidBy, 'upi');
  O.addLines(o, [{ itemId: 'masala_chai', qty: 5 }], s.menu);
  assert.equal(o.lines[0].qty, 2, 'paid orders stay as they were');
  assert.equal(O.dropOrder(s, o), false, 'a paid order is a record, not dropped');
  assert.equal(O.dropOrder(s, empty), true);
  assert.equal(s.orders.length, 1);
});

test('on khata: the order is marked and one credit entry for its total is written for that customer', () => {
  const s = freshBook();
  const o = O.addLines(O.newOrder(s), [{ itemId: 'dosa_masala', qty: 2 }, { itemId: 'filter_coffee', qty: 1 }], s.menu);
  assert.equal(O.khataOrder(s, o, 'nobody'), null, 'unknown customer refused');
  const e = O.khataOrder(s, o, 'c1', { lang: 'hi' });
  assert.ok(e);
  assert.equal(o.status, 'khata'); assert.equal(o.customerId, 'c1'); assert.equal(o.entryId, e.id);
  assert.equal(e.type, 'credit'); assert.equal(e.amount, o.total); assert.equal(e.customerId, 'c1'); assert.equal(e.orderId, o.id);
  assert.match(e.note, /^2 मसाला डोसा, 1 /);
  assert.equal(s.entries.length, 1);
  assert.equal(K.balanceOf(s.entries, 'c1'), o.total);
  assert.equal(O.khataOrder(s, o, 'c1'), null, 'not twice');
});

test('order numbers count per day, and today lists only today', () => {
  const s = freshBook();
  const y = O.newOrder(s, { now: new Date('2026-12-11T20:00:00') });
  const a = O.newOrder(s, { now: new Date('2026-12-12T09:00:00') });
  const b = O.newOrder(s, { now: new Date('2026-12-12T10:00:00') });
  assert.equal(O.orderNo(s, y), 1); assert.equal(O.orderNo(s, a), 1); assert.equal(O.orderNo(s, b), 2);
  assert.deepEqual(O.ordersOn(s, new Date('2026-12-12T18:00:00')).map((o) => o.id), [b.id, a.id]);
  O.setTable(b, 4); assert.equal(b.table, 4); O.setTable(b, 'x'); assert.equal(b.table, null);
});

test('hints: a tapped chip pins, a second tap unpins; one person, one kind, one amount, any dishes', () => {
  LIVE.begin();
  assert.deepEqual(LIVE.toggle('person:c3'), { customerId: 'c3' });
  assert.deepEqual(LIVE.toggle('person:c5'), { customerId: 'c5' }, 'another face replaces the first');
  LIVE.toggle('kind:payment'); LIVE.toggle('amount:200');
  assert.deepEqual(LIVE.hints(), { customerId: 'c5', kind: 'payment', amount: 200 });
  LIVE.toggle('person:c5'); LIVE.toggle('amount:200');
  assert.deepEqual(LIVE.hints(), { kind: 'payment' });
  LIVE.toggle('item:idli'); LIVE.toggle('item:filter_coffee'); LIVE.toggle('item:idli');
  assert.deepEqual(LIVE.hints().items, [{ id: 'filter_coffee', qty: 1 }]);
  LIVE.end();
  assert.deepEqual(LIVE.hints(), {}, 'spent after the sentence');
});

/** A listening session with a stand-in for the app's setLang. */
function session(lang, defaultLang) {
  st.settings.lang = lang; st.settings.defaultLang = defaultLang;
  const switched = [];
  LIVE.init({ setLang: (l) => { if (l === st.settings.lang) return false; st.settings.lang = l; switched.push(l); return true; }, restartIn: (l) => switched.push('restart:' + l), listening: () => true });
  LIVE.forget(); LIVE.begin();
  return switched;
}

test('language: a script of its own switches at once, mid-sentence, and the recognizer restarts in it', () => {
  const sw = session('hi', 'hi');
  LIVE.interim('ரமேஷ் எவ்வளவு');
  assert.deepEqual(sw, ['ta', 'restart:ta']);
});

test('language: the AI listener counts once it is sure and has heard enough', () => {
  const sw = session('hi', 'hi');
  LIVE.langHeard({ lang: 'bn', prob: 0.6, ms: 2500 });
  assert.deepEqual(sw, [], 'not sure yet');
  LIVE.langHeard({ lang: 'bn', prob: 0.9, ms: 700 });
  assert.deepEqual(sw, [], 'too little speech (under 1 s)');
  LIVE.langHeard({ lang: 'bn', prob: 0.9, ms: 1200 });
  assert.deepEqual(sw, ['bn', 'restart:bn'], 'switches from about 1 s of speech, while the owner is still talking');
});

test('language: a probe marked sure counts even at a modest probability', () => {
  const sw = session('hi', 'hi');
  LIVE.langHeard({ lang: 'ta', prob: 0.72, ms: 1300, sure: true });
  assert.deepEqual(sw, ['ta', 'restart:ta']);
});

test('language: another language heard but never confirmed gives way to the default language', () => {
  const sw = session('hi', 'en');
  LIVE.langHeard({ lang: 'ta', prob: 0.5, ms: 2600 });
  assert.equal(LIVE.finalLang('achha theek hai', { wordLang: 'hi' }), 'en');
  assert.deepEqual(sw, ['en']);
});

test('language: ordinary sentences in the app language never flip it to the default', () => {
  const sw = session('hi', 'en');
  assert.equal(LIVE.finalLang('Ramesh ko 120 udhaar', { wordLang: 'hi' }), null);
  LIVE.begin();
  assert.equal(LIVE.finalLang('haan', { wordLang: 'hi' }), null);
  assert.deepEqual(sw, []);
});

test('language: Hindi and Marathi words need two sentences in a row', () => {
  const sw = session('hi', 'hi');
  assert.equal(LIVE.finalLang('सुनीता ताईंचे किती बाकी आहे', { wordLang: 'mr' }), null);
  LIVE.begin();
  assert.equal(LIVE.finalLang('रमेशला किती बाकी आहे', { wordLang: 'mr' }), 'mr');
  assert.deepEqual(sw, ['mr']);
});

test('v6 labels exist in every language, in that language', () => {
  const keys = ['korder', 'menu', 'todayOrders', 'noOrders', 'table', 'pickTable', 'total', 'payCash', 'onKhata', 'notPaid', 'cancelOrder', 'addItem',
    'dishName', 'price', 'course', 'veg', 'nonveg', 'menuEmpty', 'cstarter', 'cmain', 'cbread', 'crice', 'cdessert', 'cdrink', 'csnack', 'bizSec', 'kirana',
    'restaurant', 'defaultLang', 'defaultLangNote', 'startFresh', 'startFreshQ', 'eraseAll', 'demoKirana', 'demoRestaurant', 'connect', 'apiDesc',
    'autoTitle', 'autoDesc', 'posTitle', 'comingSoon', 'tapHelp', 'useNow'];
  for (const k of keys) {
    for (const { code } of LANG_LIST) {
      const v = t(k, code);
      assert.ok(v && v !== k, `${k} in ${code}`);
      if (code !== 'en' && !['payUpi'].includes(k)) assert.notEqual(v, t(k, 'en'), `${k} in ${code} is not English`);
    }
  }
  assert.equal(t('comingSoon', 'en'), 'Coming soon');
});
