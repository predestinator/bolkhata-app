// Commands, customer numbers, categories, calendar and Wispr audio encoding. No DOM, no network, no keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpret, findNumberRef } from '../src/commands.js';
import { tokenize } from '../src/parser.js';
import * as K from '../src/ledger.js';
import { categorize, CATEGORIES, CAT } from '../src/categories.js';
import { ICONS } from '../src/icons.js';
import { monthGrid, weekDays, groupByDay } from '../src/calendar.js';
import { encodeWav, downmixResample, wisprBody, toBase64, WISPR_REST } from '../src/stt.js';
import { EXAMPLES } from '../src/i18n.js';

const C = K.SEED_CUSTOMERS;
const I = (s, lang = 'hi') => interpret(s, C, { uiLang: lang });

test('customers get the lowest free number 1-999', () => {
  assert.equal(K.nextNumber([]), 1);
  assert.equal(K.nextNumber(C), 8);
  assert.equal(K.nextNumber([{ no: 1 }, { no: 3 }]), 2);
  const full = Array.from({ length: 999 }, (_, i) => ({ no: i + 1 }));
  assert.equal(K.nextNumber(full), null);
  assert.throws(() => K.makeCustomer({ name: 'X' }, full), /full/);
  const c = K.makeCustomer({ name: 'Suresh', phone: '+91 98765-43210' }, C);
  assert.equal(c.no, 8); assert.equal(c.phone, '9876543210');
});

test('v1 data migrates: every customer gets a number, entries get a category', () => {
  const m = K.migrate({ customers: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], entries: [{ id: 'e', customerId: 'a', type: 'credit', amount: 5, note: '1 L दूध' }] });
  assert.deepEqual(m.customers.map((c) => c.no), [1, 2]); assert.equal(m.entries[0].cat, 'dairy'); assert.equal(m.v, 2);
});

test('customer by number: "7 ko 200 udhaar", "customer 7 balance", Hindi number words', () => {
  let r = I('7 ko 200 udhaar'); assert.equal(r.intent, 'entry'); assert.equal(r.customer.no, 7); assert.equal(r.amount, 200); assert.equal(r.type, 'credit');
  r = I('customer 7 balance'); assert.equal(r.intent, 'balance'); assert.equal(r.customer.no, 7);
  r = I('grahak number 3 ka kitna baaki'); assert.equal(r.intent, 'balance'); assert.equal(r.customer.no, 3);
  r = I('saat number wale ko 50 rupaye udhaar'); assert.equal(r.customer.no, 7); assert.equal(r.amount, 50);
  r = I('तीन को दो सौ उधार'); assert.equal(r.customer.no, 3); assert.equal(r.amount, 200);
  r = I('4 नंबर ने 300 जमा किए'); assert.equal(r.customer.no, 4); assert.equal(r.type, 'payment'); assert.equal(r.amount, 300);
  assert.deepEqual(I('42 ko 200 udhaar'), { raw: '42 ko 200 udhaar', lang: 'hi', intent: 'notfound', no: 42 });
  assert.equal(I('7').intent, 'open'); assert.equal(I('7').customer.no, 7);
  assert.equal(findNumberRef(tokenize('500 ka recharge Babulal ko')), null, 'an amount is not a customer number');
  assert.equal(I('500 ka recharge Babulal ko').customer.no, 6);
});

test('registration by voice', () => {
  let r = I('naya grahak Suresh Pawar phone 98765 43210');
  assert.equal(r.intent, 'register'); assert.equal(r.name, 'Suresh Pawar'); assert.equal(r.phone, '9876543210');
  r = I('नया ग्राहक सुरेश पवार फोन 9876543210'); assert.equal(r.nameDev, 'सुरेश पवार'); assert.equal(r.phone, '9876543210');
  r = I('नवीन ग्राहक अनिता'); assert.equal(r.intent, 'register'); assert.equal(r.nameDev, 'अनिता');
  r = I('new customer Anita', 'en'); assert.equal(r.name, 'Anita');
  r = I('naya grahak Raju 300 udhaar'); assert.equal(r.name, 'Raju'); assert.equal(r.entry.amount, 300);
});

test('commands: open, remind, undo, periods, dues, help', () => {
  assert.equal(I('Ramesh ka khata kholo').intent, 'open');
  assert.equal(I('Ramesh ka khata kholo').customer.no, 1);
  const u = I('Suresh ka khata kholo'); assert.equal(u.intent, 'open'); assert.equal(u.customer, null); assert.equal(u.guessName, 'Suresh');
  assert.equal(I('Ramesh ko yaad dilao').intent, 'remind'); assert.equal(I('reminder bhejo 4 number ko').customer.no, 4);
  assert.equal(I('रमेशला आठवण करा').intent, 'remind');
  for (const s of ['undo', 'pichli entry hatao', 'मागची नोंद पुसा', 'अनडू']) assert.equal(I(s).intent, 'undo', s);
  assert.equal(I('is hafte ka hisaab').period, 'week'); assert.equal(I('या आठवड्याचा हिशोब').period, 'week'); assert.equal(I('this week', 'en').period, 'week');
  assert.equal(I('is mahine ka hisaab').period, 'month'); assert.equal(I('aaj ka hisaab').period, 'today'); assert.equal(I('aaj kitna udhaar gaya').period, 'today');
  assert.equal(I('calendar dikhao').intent, 'calendar');
  assert.equal(I('sabka kitna baaki hai').intent, 'dues'); assert.equal(I('total baaki').intent, 'dues');
  assert.equal(I('help').intent, 'help');
  assert.equal(I('haan').intent, 'confirm'); assert.equal(I('nahi').intent, 'cancel');
});

test('entries still parse through the command layer', () => {
  const r = I('Ramesh bhau, do kilo chawal, ek sau bees, udhaar mein likh do');
  assert.equal(r.intent, 'entry'); assert.equal(r.customer.no, 1); assert.equal(r.amount, 120);
  assert.equal(I('Imran ne 500 jama kiye').type, 'payment');
  const n = I('Suresh ko 50 rupaye udhaar'); assert.equal(n.customer, null); assert.equal(n.guessName, 'Suresh'); assert.equal(n.amount, 50);
});

test('every on-screen example command does what it says', () => {
  const want = ['entry', 'balance', 'register', 'entry', 'period', 'remind', 'undo', 'close'];
  for (const lang of ['hi', 'mr', 'en']) EXAMPLES[lang].forEach((s, i) => assert.equal(I(s, lang).intent, want[i], `${lang}: ${s}`));
});

test('category + icon auto-match across languages', () => {
  const cat = (note, type = 'credit') => categorize({ note, type });
  assert.equal(categorize({ items: [{ key: 'rice' }] }), 'staples');
  for (const [n, c] of [['1 L दूध', 'dairy'], ['2 kg chawal', 'staples'], ['डाळ', 'staples'], ['jio recharge', 'recharge'], ['दवाई', 'medicine'], ['crocin goli', 'medicine'],
    ['2 बल्ब', 'electric'], ['1 bag खाद', 'farm'], ['urea', 'farm'], ['sabun', 'home'], ['shampoo', 'care'], ['मसाला, हळद', 'spices'], ['केळी', 'fruit'],
    ['tamatar', 'veg'], ['maggi', 'snacks'], ['chai patti', 'drinks'], ['cement', 'hardware'], ['beedi', 'tobacco'], ['ghasleet', 'fuel'], ['12 अंडी', 'eggs'], ['tel', 'oil']]) assert.equal(cat(n), c, n);
  assert.equal(cat('', 'payment'), 'payment'); assert.equal(cat('zzz'), 'other');
  for (const c of CATEGORIES) { assert.ok(ICONS[c.icon], `icon ${c.icon} bundled`); assert.ok(c.label.hi && c.label.mr && c.label.en); }
  assert.ok(CAT.other);
});

test('calendar grid, week and day grouping', () => {
  const g = monthGrid(new Date(2026, 10, 15));
  assert.equal(g.length, 42); assert.equal(g[0].getDay(), 1); assert.equal(g[0].getDate(), 26); // Mon 26 Oct
  const w = weekDays(new Date(2026, 10, 28)); assert.equal(w[0].getDate(), 23); assert.equal(w[6].getDate(), 29);
  const es = K.seedEntries(new Date(2026, 10, 28, 12).getTime());
  const by = groupByDay(es); const today = by.get('2026-11-28');
  assert.equal(today.credit, 45); assert.equal(today.payment, 200);
  const wk = K.periodRange('week', new Date(2026, 10, 28, 12)); assert.equal(wk.from.getDate(), 23);
  const t = K.totals(es, wk.from, wk.to); assert.equal(t.credit, 95 + 120 + 60 + 210 + 180 + 45 + 110); assert.equal(t.payment, 500 + 250 + 200);
});

test('Wispr audio: 16 kHz mono int16 WAV, base64, request body per public docs', () => {
  const s = new Float32Array(48000).map((_, i) => Math.sin(i / 10));
  const mono = downmixResample([s, s], 48000, 16000); assert.equal(mono.length, 16000);
  const wav = encodeWav(mono, 16000);
  const v = new DataView(wav.buffer);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF'); assert.equal(String.fromCharCode(...wav.slice(8, 12)), 'WAVE');
  assert.equal(v.getUint16(22, true), 1); assert.equal(v.getUint32(24, true), 16000); assert.equal(v.getUint16(34, true), 16); assert.equal(wav.length, 44 + 32000);
  const b = wisprBody(toBase64(wav), 'mr-IN', ['Ramesh Patil']);
  assert.deepEqual(b.language, ['mr']); assert.equal(b.context.dictionary_context[0], 'Ramesh Patil'); assert.match(b.audio, /^UklGR/);
  assert.equal(WISPR_REST, 'https://platform-api.wisprflow.ai/api/v1/dash/api');
});
