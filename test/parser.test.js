import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUtterance, tokenize, detectLang } from '../src/parser.js';
import { lookupNumberWord, combine, HI, MR } from '../src/numbers.js';
import { translit, nameKey } from '../src/translit.js';
import { SEED_CUSTOMERS, seedEntries, balanceOf, upiLink, reminderText, balanceReply } from '../src/ledger.js';

const P = (s) => parseUtterance(s, SEED_CUSTOMERS);
const n = (w) => lookupNumberWord(w)?.value;
const nums = (s) => combine(tokenize(s).map(lookupNumberWord));

test('every Hindi and Marathi number word 1-100 maps to its value', () => {
  HI.forEach((w, i) => assert.equal(n(w), i + 1, `HI ${w}`));
  MR.forEach((w, i) => assert.equal(n(w), i + 1, `MR ${w}`));
});

test('romanized number spellings', () => {
  for (const [w, v] of [['ek', 1], ['do', 2], ['teen', 3], ['chaar', 4], ['paanch', 5], ['das', 10], ['dus', 10], ['bees', 20], ['vees', 20], ['pachchis', 25], ['tees', 30], ['untees', 29], ['pachaas', 50], ['pannas', 50], ['saath', 60], ['saat', 7], ['sattar', 70], ['satra', 17], ['assi', 80], ['nabbe', 90]])
    assert.equal(n(w), v, w);
});

test('compound amounts', () => {
  assert.equal(nums('ek sau bees'), 120);
  assert.equal(nums('do hazaar paanch sau'), 2500);
  assert.equal(nums('saade teen sau'), 350);
  assert.equal(nums('dedh sau'), 150);
  assert.equal(nums('dhai hazaar'), 2500);
  assert.equal(nums('sava sau'), 125);
  assert.equal(nums('paune do sau'), 175);
  assert.equal(nums('एक सौ बीस'), 120);
  assert.equal(nums('एकशे वीस'), 120);
  assert.equal(nums('दोनशे पन्नास'), 250);
  assert.equal(nums('दीडशे'), 150);
  assert.equal(nums('अडीचशे'), 250);
  assert.equal(nums('शंभर'), 100);
  assert.equal(nums('ek lakh'), 100000);
  assert.equal(nums('१२०'), 120);
});

test('tokenizer splits digits, ₹, commas and Devanagari digits', () => {
  assert.deepEqual(tokenize('₹1,240 ka'), ['₹', '1240', 'ka']);
  assert.deepEqual(tokenize('120rs'), ['120', 'rs']);
  assert.deepEqual(tokenize('२ किलो'), ['2', 'किलो']);
  assert.deepEqual(tokenize('2.5 kg'), ['2.5', 'kg']);
});

test('transliteration keys meet across scripts', () => {
  assert.equal(translit('रमेश'), 'ramesh');
  assert.equal(nameKey('रमेश'), nameKey('Ramesh'));
  assert.equal(nameKey('सुनीता'), nameKey('Sunita'));
});

test('the headline sentence (Hinglish)', () => {
  const r = P('Ramesh bhau, do kilo chawal, ek sau bees, udhaar mein likh do');
  assert.equal(r.intent, 'entry'); assert.equal(r.customer.id, 'c1'); assert.equal(r.amount, 120); assert.equal(r.type, 'credit');
  assert.deepEqual(r.items.map((i) => [i.key, i.qty, i.unit]), [['rice', 2, 'kg']]);
});

test('same sentence in Marathi Devanagari', () => {
  const r = P('रमेश भाऊ दोन किलो तांदूळ एकशे वीस रुपये उधार लिहा');
  assert.equal(r.lang, 'mr'); assert.equal(r.customer.id, 'c1'); assert.equal(r.amount, 120);
  assert.deepEqual(r.items.map((i) => [i.key, i.qty, i.unit]), [['rice', 2, 'kg']]);
});

test('Hindi Devanagari with digits (typical Chrome hi-IN output)', () => {
  const r = P('रमेश भाऊ 2 किलो चावल 120 रुपये उधार में लिख दो');
  assert.equal(r.lang, 'hi'); assert.equal(r.customer.id, 'c1'); assert.equal(r.amount, 120); assert.equal(r.items[0].qty, 2);
});

test('multiple items, fractions and modifiers', () => {
  const r = P('Ganesh ko dedh kilo cheeni aur ek packet maggi, saade teen sau');
  assert.equal(r.customer.id, 'c4'); assert.equal(r.amount, 350);
  assert.deepEqual(r.items.map((i) => [i.key, i.qty, i.unit]), [['sugar', 1.5, 'kg'], ['maggi', 1, 'packet']]);
});

test('Marathi with spoken "एक शे" and plural units', () => {
  for (const s of ['Ganesh dada la teen kilo kanda ani don packet biscuit, ek sheh sattar rupaye udhari', 'गणेश दादांना तीन किलो कांदे आणि दोन पुडे बिस्किट एक शे सत्तर रुपये उधार']) {
    const r = P(s);
    assert.equal(r.customer.id, 'c4'); assert.equal(r.amount, 170);
    assert.deepEqual(r.items.map((i) => [i.key, i.qty, i.unit]), [['onion', 3, 'kg'], ['biscuit', 2, 'packet']]);
  }
});

test('dal as item vs "daal do" as verb', () => {
  const a = P('Meena mavshi 2 litre tel 1 kilo dal do hazaar paanch sau');
  assert.equal(a.amount, 2500); assert.deepEqual(a.items.map((i) => i.key), ['oil', 'dal']);
  const b = P('Ramesh ka 200 udhaar mein daal do');
  assert.equal(b.amount, 200); assert.equal(b.items.length, 0);
});

test('aadha / pav before a unit', () => {
  const r = P('Sunita tai aadha kilo chai patti pachaas rupaye');
  assert.equal(r.customer.id, 'c2'); assert.equal(r.items[0].qty, 0.5); assert.equal(r.amount, 50);
});

test('payments', () => {
  assert.equal(P('Imran ne 500 jama kiye').type, 'payment');
  assert.equal(P('इमरान ने पांच सौ रुपये दिए').type, 'payment');
  assert.equal(P('रमेशने तीनशे रुपये भरले').type, 'payment');
  assert.equal(P('रमेशने तीनशे रुपये भरले').amount, 300);
  assert.equal(P('Ramesh ko 300 diye udhaar').type, 'credit');
});

test('fuzzy customer match: honorifics, suffixes, misspellings, surname', () => {
  assert.equal(P('Rameshbhau ko 50 udhaar').customer.id, 'c1');
  assert.equal(P("Imran's account mein 60 likho").customer.id, 'c3');
  assert.equal(P('Ramesh ji 50 udhaar').customer.id, 'c1');
  assert.equal(P('Rames 50 udhaar').customer.id, 'c1');
  assert.equal(P('Sunitha 70 udhaar').customer.id, 'c2');
  assert.equal(P('Kulkarni saheb 90 udhaar').customer.id, 'c4');
  assert.equal(P('रमेशला 50 रुपये उधार').customer.id, 'c1');
  assert.equal(P('Imraan bhai 40 rupaye likho').customer.id, 'c3');
});

test('new customer is flagged, not forced onto an existing one', () => {
  const r = P('Suresh ko 50 rupaye udhaar');
  assert.equal(r.customer.isNew, true); assert.equal(r.customer.name, 'Suresh'); assert.equal(r.amount, 50);
});

test('missing amount is reported', () => {
  const r = P('Ramesh ko do kilo chawal udhaar');
  assert.equal(r.intent, 'entry'); assert.ok(r.missing.includes('amount'));
});

test('balance queries in three languages', () => {
  const a = P('Ramesh ka kitna baaki hai?'); assert.equal(a.intent, 'balance'); assert.equal(a.customer.id, 'c1'); assert.equal(a.lang, 'hi');
  const b = P('सुनीता ताईंचे किती बाकी आहे'); assert.equal(b.intent, 'balance'); assert.equal(b.customer.id, 'c2'); assert.equal(b.lang, 'mr');
  const c = P('How much does Meena owe'); assert.equal(c.intent, 'balance'); assert.equal(c.customer.id, 'c5'); assert.equal(c.lang, 'en');
  const d = P('इमरान का कितना बाकी है'); assert.equal(d.customer.id, 'c3'); assert.equal(d.lang, 'hi');
  assert.equal(P('aaj kitna udhaar gaya').intent, 'today');
});

test('confirm / cancel words', () => {
  for (const w of ['haan', 'हाँ', 'हो', 'ho', 'yes', 'theek hai', 'बरोबर']) assert.equal(P(w).intent, 'confirm', w);
  for (const w of ['nahi', 'नहीं', 'नाही', 'nako', 'cancel']) assert.equal(P(w).intent, 'cancel', w);
});

test('English entry', () => {
  const r = P('Put 340 rupees on Imran account for 2 kg sugar');
  assert.equal(r.lang, 'en'); assert.equal(r.customer.id, 'c3'); assert.equal(r.amount, 340); assert.equal(r.items[0].key, 'sugar');
});

test('detectLang', () => {
  assert.equal(detectLang('Ramesh ka kitna baaki hai'), 'hi');
  assert.equal(detectLang('रमेशचे किती बाकी आहे'), 'mr');
  assert.equal(detectLang('how much does ramesh owe'), 'en');
});

test('ledger seed, balances, replies, UPI link and reminder', () => {
  const es = seedEntries(Date.parse('2026-11-28T12:00:00+05:30'));
  assert.equal(SEED_CUSTOMERS.length, 7); assert.equal(es.length, 28);
  assert.deepEqual(SEED_CUSTOMERS.map((c) => c.no), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(balanceOf(es, 'c1'), 240 + 180 - 300 + 95);
  const link = upiLink({ vpa: 'shop@upi', payee: 'Shree Ganesh Kirana', amount: 215 });
  assert.match(link, /^upi:\/\/pay\?pa=shop%40upi&pn=Shree%20Ganesh%20Kirana&am=215\.00&cu=INR&tn=/);
  assert.match(reminderText(SEED_CUSTOMERS[0], 215, 'Shree Ganesh Kirana', link),
    /रमेश पाटील.*₹215.*नं\. 1.*https:\/\/bolkhata-in\.fly\.dev\/pay\?pa=shop%40upi&pn=Shree%20Ganesh%20Kirana&am=215\.00&tn=BolKhata%20udhaar&l=mr /);
  assert.equal(balanceReply(SEED_CUSTOMERS[0], 215, 'mr'), 'रमेश पाटील यांचे ₹215 बाकी आहे.');
  assert.equal(balanceReply(SEED_CUSTOMERS[0], 215, 'hi'), 'रमेश पाटील का ₹215 बाकी है।');
});
