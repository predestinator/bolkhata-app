// Live deal sensing: the kind of deal must show while the sentence is still being spoken.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { senseDeal, settle, cues, FIRM } from '../src/deal.js';
import { SEED_CUSTOMERS as C } from '../src/ledger.js';

const S = (t, lang = 'hi') => senseDeal(t, C, { uiLang: lang });
/** Kinds seen as the words arrive one by one. */
const stream = (sentence, lang) => sentence.split(' ').map((_, i, w) => S(w.slice(0, i + 1).join(' '), lang));

test('empty input senses nothing', () => {
  const d = S('');
  assert.equal(d.kind, null); assert.equal(d.sure, 0); assert.equal(d.firm, false);
});

test('credit: goods named before the verb already read as credit; "udhaar" makes it firm', () => {
  const s = stream('Ramesh bhau do kilo chawal ek sau bees udhaar mein likh do');
  assert.equal(s[0].kind, 'open'); assert.equal(s[0].customer.no, 1, 'the face shows from the first word');
  const firstCredit = s.findIndex((d) => d.kind === 'credit');
  assert.equal(firstCredit, 3, 'credit from "do kilo", five words before "udhaar"');
  assert.equal(s[3].firm, false);
  assert.equal(s[7].amount, 120); assert.equal(s[7].items[0].key, 'rice');
  const firm = s.findIndex((d) => d.firm && d.kind === 'credit');
  assert.equal(firm, 8, 'firm at "udhaar"');
  assert.ok(s.slice(firm).every((d) => d.kind === 'credit' && d.sure >= FIRM));
});

test('payment: "ne" after a name reads as payment before the amount', () => {
  const s = stream('Imran ne paanch sau jama kiye');
  assert.equal(s[1].kind, 'payment'); assert.equal(s[1].firm, false); assert.equal(s[1].customer.no, 3);
  assert.equal(s[3].amount, 500); assert.equal(s[3].kind, 'payment');
  assert.equal(s[4].firm, true);
});

test('Marathi: "रमेशने" (suffix) is payment, "भरले" makes it firm', () => {
  const s = stream('रमेशने तीनशे रुपये भरले');
  assert.equal(s[0].kind, 'payment'); assert.equal(s[0].customer.no, 1);
  assert.equal(s[1].amount, 300);
  assert.equal(s[3].kind, 'payment'); assert.equal(s[3].firm, true);
  assert.equal(S('सुनीताला दोन किलो साखर').kind, 'credit');
});

test('by number, English, and the other kinds', () => {
  const n = stream('7 number ko 200 udhaar');
  assert.equal(n[0].customer.no, 7); assert.equal(n[2].kind, 'credit'); assert.equal(n[4].firm, true);
  assert.equal(S('Meena paid', 'en').kind, 'payment'); assert.equal(S('Meena paid', 'en').firm, true);
  assert.equal(S('give Meena 2 kg sugar', 'en').kind, 'credit');
  assert.equal(S('naya').kind, 'register', 'the first word of "naya grahak" already shows a new face');
  assert.equal(S('naya grahak Suresh').kind, 'register'); assert.equal(S('naya grahak Suresh').guessName, 'Suresh');
  assert.equal(S('Sunita tai ka kitna').kind, 'balance');
  assert.equal(S('Ramesh ko yaad').kind, 'remind');
  assert.equal(S('undo').kind, 'undo');
  assert.equal(S('is hafte ka hisaab').kind, 'period');
  assert.equal(S('sabka kitna baaki').kind, 'dues');
  assert.equal(S('haan').kind, 'confirm'); assert.equal(S('nahi').kind, 'cancel');
  assert.equal(S('udhaar').kind, 'credit', 'a bare deal word is enough');
  assert.equal(S('jama').kind, 'payment');
});

test('cues are read from the words, in both scripts', () => {
  assert.deepEqual(cues('Ramesh ko'), { credit: false, payment: false, gave: false, to: true, by: false, fresh: false });
  assert.equal(cues('इमरानने').by, true);
  assert.equal(cues('सुनीताला').to, true);
  assert.equal(cues('500 jama').payment, true);
  assert.equal(cues('likh do').credit, true);
});

test('settle keeps the shown kind steady through recognizer revisions', () => {
  const a = S('Ramesh ko do kilo'); // credit 0.7
  const weak = S('Ramesh');           // open 0.4: a revision that lost words
  const held = settle(a, weak);
  assert.equal(held.kind, 'credit'); assert.equal(held.held, true);
  const firm = S('Imran ne 500 jama');
  assert.equal(settle(a, firm).kind, 'payment', 'a firm cue always wins');
  assert.equal(settle(null, a), a);
  const none = settle(a, S('')); assert.equal(none.kind, 'credit'); assert.equal(none.firm, false);
});
