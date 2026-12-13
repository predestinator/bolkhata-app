// The deal session: the app's rules over Gemini readings (docs/CONTRACTS-v9.md, "One brain").
// Each test feeds what Gemini would return for each utterance and checks the business rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession, dealContext, SESSION, PROMPTS, sessionOpen, sessionApply, sessionTap, sessionConfirm, sessionContext, sessionClose } from '../src/session.js';
import { SEED_CUSTOMERS as C, makeEntry } from '../src/ledger.js';
import { DEMO_MENU } from '../src/menu.js';
import { CODES } from '../src/langs.js';

const DAY = 864e5;
const T0 = new Date(2026, 11, 13, 10, 0, 0).getTime();
function mk(extra = {}) {
  const clock = { t: T0 };
  const s = createSession({ customers: C, entries: [], lang: 'hi', now: () => clock.t, ...extra });
  return { s, clock };
}
/** A final deal reading, as Gemini returns it. */
const R = (o = {}) => ({ final: true, intent: 'deal', confidence: 0.9, kind: null, whoId: null, newName: null, amount: null, items: [], lines: [], correct: null, lang: 'hi', ...o });
const I = (o = {}) => R({ final: false, ...o });
const YES = (o = {}) => R({ intent: 'confirm', ...o });
const NO = (o = {}) => R({ intent: 'cancel', ...o });
const brief = (x) => ({ state: x.state, who: x.slots.who.id || x.slots.who.newName, kind: x.slots.kind.value, amount: x.slots.amount.value, missing: x.missing, ready: x.ready });
const rice = [{ name: 'चावल', qty: 2, unit: 'kg' }];
let eid = 0;
const E = (customerId, daysAgo, type, amount, extra = {}) => ({ id: 'x' + ++eid, customerId, type, amount, items: [], note: '', at: new Date(T0 - daysAgo * DAY).toISOString(), ...extra });

test('the snapshot shape', () => {
  const { s } = mk();
  const x = s.snapshot();
  assert.deepEqual(Object.keys(x), ['state', 'slots', 'missing', 'prompt', 'ready', 'firm', 'entry', 'saved', 'question', 'answer', 'command', 'repeat', 'options', 'endHint', 'guard', 'priorSuggestion', 'waiting', 'lang', 'events']);
  assert.deepEqual(Object.keys(x.slots), ['who', 'kind', 'amount', 'items', 'lines', 'table', 'done', 'status']);
  assert.deepEqual(Object.keys(x.slots.who), ['id', 'name', 'no', 'newName', 'guess', 'sure', 'locked']);
  assert.equal(x.state, 'idle'); assert.equal(x.prompt, null); assert.equal(x.endHint, 'incomplete'); assert.deepEqual(x.events, []);
});

// ---------------------------------------------------------------- QA must-pass

test('QA 2: a pause after the name gives ONE deal (रमेश को … दो किलो चावल एक सौ बीस उधार)', () => {
  const { s } = mk();
  let x = s.apply(R({ seq: 1, whoId: 'c1', kind: 'credit' }), { text: 'रमेश को' });
  assert.deepEqual(brief(x), { state: 'asking', who: 'c1', kind: 'credit', amount: null, missing: ['amount'], ready: false });
  assert.equal(x.prompt.slot, 'amount');
  x = s.apply(R({ seq: 2, kind: 'credit', amount: 120, items: rice }), { text: 'दो किलो चावल एक सौ बीस उधार' });
  assert.deepEqual(brief(x), { state: 'ready', who: 'c1', kind: 'credit', amount: 120, missing: [], ready: true });
  assert.deepEqual(x.slots.items, rice);
  assert.equal(x.waiting.length, 0, 'one deal, nothing waiting');
  assert.deepEqual(x.entry, { key: x.entry.key, type: 'credit', amount: 120, items: rice, raw: 'रमेश को … दो किलो चावल एक सौ बीस उधार', customerId: 'c1', newCustomer: null, lang: 'hi' });
  const e = makeEntry(x.entry, x.entry.customerId, new Date(T0));
  assert.equal(e.note, '2 kg चावल'); assert.equal(e.amount, 120);
});

test('QA 2: who missing, then "रमेश" alone fills who in the open deal (no new card)', () => {
  const { s } = mk();
  let x = s.apply(R({ seq: 1, kind: 'credit', amount: 120, items: rice }));
  assert.deepEqual(x.missing, ['who']); assert.equal(x.prompt.slot, 'who'); assert.equal(x.prompt.text, 'किसको?');
  x = s.apply(R({ seq: 2, whoId: 'c1' }), { text: 'रमेश' });
  assert.deepEqual(brief(x), { state: 'ready', who: 'c1', kind: 'credit', amount: 120, missing: [], ready: true });
  assert.equal(x.waiting.length, 0);
});

test('QA 3: "haan" in any form while ready confirms; while asking it accepts the usual deal; extra yeses pile nothing up', () => {
  for (const text of ['हाँ', 'हां', 'haan', 'ha', 'han', 'yes', 'ok', 'theek hai', 'ठीक है']) {
    const { s } = mk();
    s.apply(R({ whoId: 'c3', kind: 'payment', amount: 500 }));
    const x = s.apply(YES(), { text });
    assert.equal(x.state, 'saved', text);
    assert.ok(x.events.includes('saved'));
    assert.equal(x.saved.amount, 500); assert.equal(x.saved.customerId, 'c3');
  }
  const { s } = mk();
  s.apply(R({ whoId: 'c3', kind: 'payment', amount: 500 }));
  s.apply(YES());
  for (let i = 0; i < 3; i++) { const x = s.apply(YES()); assert.equal(x.state, 'idle'); assert.equal(x.waiting.length, 0); assert.equal(x.ready, false); }
  // with a usual deal on record: "हाँ" fills it
  const es = [E('c1', 5, 'credit', 60, { items: [{ name: 'दूध', qty: 1, unit: 'L' }] }), E('c1', 2, 'credit', 60, { items: [{ name: 'दूध', qty: 1, unit: 'L' }] })];
  const k = mk({ entries: es }).s;
  let y = k.apply(R({ whoId: 'c1' }));
  assert.equal(y.prompt.slot, 'suggestion');
  assert.equal(y.priorSuggestion.text, 'रमेश पाटील, 1 L दूध ₹60 उधार फिर से?');
  y = k.apply(YES(), { text: 'हाँ' });
  assert.deepEqual(brief(y), { state: 'ready', who: 'c1', kind: 'credit', amount: 60, missing: [], ready: true });
  assert.ok(y.events.includes('accepted'));
  assert.equal(k.apply(YES()).state, 'saved');
});

test('QA 4: a 10-digit number is a phone, never an amount; ₹1,00,000 and up is large and never firm', () => {
  const { s } = mk();
  let x = s.apply(R({ whoId: 'c1', kind: 'credit', amount: 9876543210 }));
  assert.equal(x.slots.amount.value, null); assert.equal(x.guard, 'phone'); assert.equal(x.ready, false);
  assert.equal(x.prompt.slot, 'amount'); assert.equal(x.prompt.text, 'यह फ़ोन नंबर लगता है। कितना?');
  x = s.apply(R({ amount: '98765 43210' }));
  assert.equal(x.slots.amount.value, null, 'spaced digits too');
  x = s.apply(R({ amount: 300 }));
  assert.equal(x.guard, null); assert.equal(x.ready, true); assert.equal(x.slots.amount.value, 300);
  const n = mk().s;
  x = n.apply(R({ intent: 'register', newName: 'Suresh Pawar', amount: 9876543210 }));
  assert.equal(x.command.intent, 'register'); assert.equal(x.command.phone, '9876543210', 'a new customer\'s phone, kept as the phone');
  for (const amount of [100000, 250000, 12000]) {
    const l = mk().s.apply(R({ whoId: 'c1', kind: 'credit', amount }));
    assert.equal(l.guard, 'large', String(amount)); assert.equal(l.ready, true); assert.equal(l.firm, false);
    assert.equal(l.prompt.slot, 'large');
  }
  const big = mk().s;
  big.apply(R({ whoId: 'c1', kind: 'credit', amount: 150000 }));
  assert.equal(big.apply(YES()).state, 'saved', 'an explicit yes still saves it');
});

test('QA 5: noise never makes a card: a one-letter name, a weak name, a name without a deal word, a weak reading', () => {
  let x = mk().s.apply(R({ newName: 'G', amount: 6264 }));
  assert.equal(x.ready, false); assert.equal(x.state, 'asking'); assert.deepEqual(x.missing, ['who', 'kind']);
  assert.equal(x.slots.who.guess, 'G'); assert.equal(x.slots.who.newName, null);
  x = mk().s.apply(R({ newName: 'Suresh', kind: 'credit', amount: 300, confidence: 0.6 }));
  assert.equal(x.ready, false); assert.deepEqual(x.missing, ['who']);
  x = mk().s.apply(R({ newName: 'Suresh', amount: 300 }));
  assert.equal(x.slots.who.newName, null, 'a name with no deal word is not a new customer');
  x = mk().s.apply(R({ newName: 'Suresh', kind: 'credit', amount: 300 }));
  assert.equal(x.ready, true); assert.equal(x.firm, false, 'a new name never saves by itself');
  assert.deepEqual(x.entry.newCustomer, { name: 'Suresh', phone: null }); assert.equal(x.entry.customerId, null);
  x = mk().s.apply(R({ whoId: 'c1', kind: 'credit', amount: 300, confidence: 0.3 }));
  assert.equal(x.state, 'idle', 'below SESSION.minConfidence nothing changes');
  x = mk().s.apply(R({ intent: 'none' }));
  assert.equal(x.state, 'idle');
  x = mk().s.apply(R({ newName: 'Gx' }));
  assert.equal(x.state, 'idle', 'a guessed name alone opens nothing');
});

test('QA 6: "इमरान ने पाँच सौ दिए" is ready: Imran Shaikh, payment, ₹500', () => {
  const x = mk().s.apply(R({ whoId: 'c3', kind: 'payment', amount: 500, confidence: 0.92 }), { text: 'इमरान ने पाँच सौ दिए' });
  assert.deepEqual(brief(x), { state: 'ready', who: 'c3', kind: 'payment', amount: 500, missing: [], ready: true });
  assert.equal(x.slots.who.name, 'इमरान शेख'); assert.equal(x.firm, true);
  assert.equal(x.entry.type, 'payment'); assert.equal(x.entry.customerId, 'c3');
});

test('QA 7: results out of order: an older or repeated final is ignored; so are stale interims', () => {
  const { s } = mk();
  s.apply(R({ seq: 5, whoId: 'c1', kind: 'credit', amount: 200 }));
  let x = s.apply(R({ seq: 4, whoId: 'c3', kind: 'payment', amount: 900 }));
  assert.deepEqual(x.events, ['stale']); assert.equal(x.slots.who.id, 'c1'); assert.equal(x.waiting.length, 0);
  x = s.apply(R({ seq: 5, amount: 999 }));
  assert.equal(x.slots.amount.value, 200, 'a repeat of the same seq is ignored (idempotent)');
  x = s.apply(I({ seq: 5, amount: 1 }));
  assert.deepEqual(x.events, ['stale']); assert.equal(x.state, 'ready');
  s.apply(I({ seq: 7, amount: 250 }));
  x = s.apply(I({ seq: 6, amount: 260 }));
  assert.deepEqual(x.events, ['stale']); assert.equal(x.slots.amount.value, 250, 'the newer interim stays');
  x = s.apply(R({ seq: 6, amount: 270 }));
  assert.equal(x.slots.amount.value, 270, 'a final newer than the last final applies');
});

test('QA 1: the prompt language does not flip on replies or short utterances; switches need sure, full readings', () => {
  let { s } = mk();
  s.apply(R({ whoId: 'c1', kind: 'credit' }));
  let x = s.apply(NO({ lang: 'mr', confidence: 0.99 }), { text: 'नहीं' });
  assert.equal(x.lang, 'hi', 'a reply never switches');
  x = s.apply(R({ whoId: 'c5', kind: 'credit', amount: 200, lang: 'en', confidence: 0.95 }), { text: 'Meena two hundred credit' });
  assert.equal(x.lang, 'hi', 'one English sentence is normal code-mixing');
  assert.match(x.prompt.text, /, ₹200 उधार\?$/, 'the read-back names the amount and the kind');
  x = s.apply(R({ whoId: 'c5', amount: 250, lang: 'en', confidence: 0.95 }), { text: 'no make it two fifty' });
  assert.equal(x.lang, 'en', 'two full English sentences in a row at 0.85+'); assert.ok(x.events.includes('lang:en'));
  assert.match(x.prompt.text, /, ₹250 credit\?$/);
  // Marathi: two in a row; a Hindi one between resets; short ones and weak ones do not count
  ({ s } = mk());
  s.apply(R({ whoId: 'c1', kind: 'credit', amount: 50, lang: 'mr' }), { text: 'रमेशला पन्नास रुपये लिहा' });
  s.apply(R({ amount: 60, lang: 'hi' }), { text: 'नहीं साठ रुपये लिखो' });
  x = s.apply(R({ amount: 70, lang: 'mr' }), { text: 'सत्तर रुपये लिहा भाऊ' });
  assert.equal(x.lang, 'hi');
  x = s.apply(R({ amount: 80, lang: 'mr' }), { text: 'ऐंशी झाले' });
  assert.equal(x.lang, 'hi', 'two words: too short to count');
  x = s.apply(R({ amount: 90, lang: 'mr', confidence: 0.8 }), { text: 'नव्वद रुपये लिहा भाऊ' });
  assert.equal(x.lang, 'hi', 'below SESSION.switchAt');
  x = s.apply(R({ amount: 95, lang: 'mr' }), { words: 4 });
  assert.equal(x.lang, 'mr'); assert.equal(x.prompt.text, 'रमेश पाटील, ₹95 उधार?');
  // a language with its own script also needs two full, sure readings in a row (clean Hindi once came back as Telugu)
  for (const [lang, ok] of [['ta', 'Ramesh Patil, ₹60 கடன்?'], ['bn', 'Ramesh Patil, ₹60 ধার?']]) {
    const t = mk().s;
    x = t.apply(R({ whoId: 'c1', kind: 'credit', amount: 50, lang }), { words: 3 });
    assert.equal(x.lang, 'hi', 'one reading never flips the app');
    x = t.apply(R({ amount: 60, lang }), { words: 3 });
    assert.equal(x.lang, lang); assert.equal(x.prompt.text, ok);
  }
  // the app's own choice wins, and answers carry the language prompts are in
  x = s.setContext({ lang: 'hi' });
  assert.equal(x.lang, 'hi');
  x = s.apply(R({ intent: 'balance', whoId: 'c1', lang: 'mr' }), { text: 'रमेशचे किती बाकी' });
  assert.equal(x.answer.lang, 'hi');
});

// ---------------------------------------------------------------- slots, locks, prompts, endHint

test('interim readings fill the top half live and never commit; a slot ticks once per value', () => {
  const { s } = mk();
  let x = s.apply(I({ seq: 1, whoId: 'c1' }));
  assert.equal(x.state, 'hearing'); assert.equal(x.slots.who.id, 'c1'); assert.deepEqual(x.events, ['lock:who']);
  x = s.apply(I({ seq: 2, whoId: 'c1', kind: 'credit' }));
  assert.deepEqual(x.events, ['lock:kind'], 'who already ticked');
  x = s.apply(I({ seq: 3, whoId: 'c1', kind: 'credit', amount: 120 }));
  assert.deepEqual(x.events, ['lock:amount']); assert.equal(x.ready, false, 'interim is never ready');
  x = s.apply(I({ seq: 4, whoId: 'c1', kind: 'credit', amount: 150 }));
  assert.deepEqual(x.events, ['lock:amount'], 'a new amount ticks again');
  x = s.apply(I({ seq: 5, whoId: 'c1', kind: 'credit', amount: 150, confidence: 0.5 }));
  assert.deepEqual(x.events, []);
  x = s.apply(R({ seq: 6, intent: 'none' }));
  assert.equal(x.state, 'idle', 'the interim was never committed');
  assert.equal(x.slots.who.id, null);
  const k = mk().s;
  k.apply(I({ seq: 1, whoId: 'c3', kind: 'payment', amount: 500 }));
  x = k.apply(R({ seq: 1, whoId: 'c3', kind: 'payment', amount: 500 }));
  assert.deepEqual(x.events, ['ready', 'ask:confirm'], 'the final does not tick again what the interim ticked');
  const w = mk().s.apply(I({ whoId: 'c1', confidence: 0.6 }));
  assert.equal(w.slots.who.locked, false); assert.deepEqual(w.events, [], 'a weak reading fills but does not lock');
});

test('missing slots are asked who -> amount -> kind, in the prompt language; kind defaults to the customer\'s usual', () => {
  let x = mk().s.apply(R({ amount: 100 }));
  assert.deepEqual(x.missing, ['who', 'kind']); assert.equal(x.prompt.slot, 'who');
  x = mk().s.apply(R({ kind: 'payment', amount: 100 }));
  assert.equal(x.prompt.text, 'किसने?', 'who paid');
  x = mk().s.apply(R({ whoId: 'c4' }));
  assert.equal(x.prompt.slot, 'amount'); assert.equal(x.prompt.text, 'गणेश कुलकर्णी, कितना?');
  assert.deepEqual(x.prompt.say, { hi: 'गणेश कुलकर्णी, कितना?', en: 'Ganesh Kulkarni, How much?' });
  x = mk().s.apply(R({ whoId: 'c4', amount: 60 }));
  assert.equal(x.prompt.slot, 'kind'); assert.equal(x.prompt.text, 'गणेश कुलकर्णी, उधार या जमा?');
  const usual = mk({ entries: [E('c4', 4, 'credit', 140), E('c4', 2, 'credit', 60)] }).s;
  x = usual.apply(R({ whoId: 'c4', amount: 75 }));
  assert.equal(x.ready, true, 'the usual kind fills it, nothing asked');
  assert.deepEqual(x.slots.kind, { value: 'credit', sure: 0.5, locked: false, src: 'prior' });
  assert.equal(x.firm, false, 'a guessed kind never saves by itself');
  for (const lang of ['mr', 'en', 'ta', 'bn']) {
    const t = mk({ lang }).s.apply(R({ amount: 100 }));
    assert.equal(t.prompt.lang, lang); assert.equal(t.prompt.text, PROMPTS.who[lang]); assert.ok(lang in t.prompt.say);
  }
  for (const key of ['who', 'whoPaid', 'amount', 'kind', 'confirm', 'double', 'sure', 'phone', 'more', 'items', 'again', 'credit', 'payment'])
    for (const l of CODES) assert.ok(PROMPTS[key][l], `${key} in ${l}`);
});

test('endHint: complete when every slot is filled and it ended on a deal word or number; reply while a prompt is open', () => {
  const { s } = mk();
  assert.equal(s.apply(I({ whoId: 'c1' })).endHint, 'incomplete');
  assert.equal(s.apply(I({ whoId: 'c1', kind: 'credit', amount: 120 })).endHint, 'complete');
  assert.equal(s.apply(I({ whoId: 'c1', kind: 'credit', amount: 120, tail: 'other' })).endHint, 'incomplete');
  s.apply(R({ whoId: 'c1', kind: 'credit' }));
  assert.equal(s.snapshot().endHint, 'reply', 'asking: the next words are a reply');
  assert.equal(s.apply(I({ amount: 120 })).endHint, 'reply');
  assert.equal(s.apply(I({ intent: 'confirm' })).endHint, 'reply');
  assert.equal(s.apply(I({ whoId: 'c3', kind: 'payment', amount: 500 })).endHint, 'complete', 'a whole new deal for someone else');
  assert.equal(mk().s.apply(I({ intent: 'question' })).endHint, 'complete');
});

// ---------------------------------------------------------------- corrections, cancel, waiting

test('corrections while ready or asking replace the slot: amount, who, kind; a bare "nahi" cancels', () => {
  const { s } = mk();
  s.apply(R({ whoId: 'c3', kind: 'credit', amount: 200 }));
  let x = s.apply(R({ intent: 'correct', correct: { slot: 'amount', value: 250 } }), { text: 'nahi, dhai sau' });
  assert.equal(x.state, 'ready'); assert.equal(x.slots.amount.value, 250); assert.deepEqual(x.events, ['corrected:amount']);
  x = s.apply(R({ intent: 'correct', amount: 300 }), { text: '250 nahi 300' });
  assert.equal(x.slots.amount.value, 300, 'the slot read from the fields when correct is not given');
  x = s.apply(R({ intent: 'correct', correct: { slot: 'who', value: 'c1' } }), { text: 'Imran nahi, Ramesh' });
  assert.equal(x.slots.who.id, 'c1'); assert.ok(x.events.includes('corrected:who'));
  x = s.apply(R({ intent: 'correct', correct: { slot: 'kind', value: 'payment' } }), { text: 'jama, udhaar nahi' });
  assert.equal(x.slots.kind.value, 'payment');
  x = s.apply(R({ intent: 'correct', correct: { slot: 'amount', value: null } }), { text: '300 nahi' });
  assert.equal(x.state, 'asking'); assert.equal(x.prompt.slot, 'amount');
  x = s.apply(R({ amount: 320 }));
  assert.equal(x.state, 'ready');
  x = s.apply(NO(), { text: 'rehne do' });
  assert.equal(x.state, 'idle'); assert.ok(x.events.includes('cancelled'));
  x = mk().s.apply(R({ intent: 'correct', amount: 10 }));
  assert.deepEqual(x.events, ['ignored'], 'nothing open: nothing to correct');
  const r = mk().s;
  r.apply(R({ whoId: 'c1', kind: 'credit', amount: 100 }));
  x = r.apply(R({ whoId: 'c1', amount: 150 }));
  assert.equal(x.slots.amount.value, 150, 'the same customer again: the newest amount'); assert.ok(x.events.includes('corrected:amount'));
});

test('another customer while a deal is ready: the ready one waits and comes back after save or cancel', () => {
  const { s } = mk();
  s.apply(R({ whoId: 'c1', kind: 'credit', amount: 120 }));
  let x = s.apply(R({ whoId: 'c3', kind: 'payment', amount: 500 }));
  assert.equal(x.slots.who.id, 'c3'); assert.equal(x.waiting.length, 1); assert.ok(x.events.includes('waiting'));
  assert.deepEqual(x.waiting[0], { id: 1, who: { id: 'c1', name: 'रमेश पाटील', newName: null }, kind: 'credit', amount: 120, ready: true });
  x = s.apply(YES());
  assert.equal(x.saved.customerId, 'c3'); assert.ok(x.events.includes('resumed'));
  assert.equal(x.state, 'ready'); assert.equal(x.slots.who.id, 'c1'); assert.equal(x.waiting.length, 0);
  s.apply(R({ whoId: 'c5', kind: 'credit', amount: 75 }));
  x = s.cancel();
  assert.equal(x.slots.who.id, 'c1', 'cancel brings the waiting one back');
  s.apply(R({ whoId: 'c5', kind: 'credit', amount: 75 }));
  x = s.tap('waiting', 1);
  assert.equal(x.slots.who.id, 'c1'); assert.equal(x.waiting[0].who.id, 'c5', 'a tap swaps them');
  const o = mk().s;
  o.apply(R({ whoId: 'c1' }));
  x = o.apply(R({ whoId: 'c3', kind: 'payment', amount: 500 }));
  assert.equal(x.waiting.length, 0, 'a deal with only a name is replaced, not kept');
});

test('questions answer on top and keep the open deal; commands are handed to the app', () => {
  const { s } = mk();
  s.apply(R({ whoId: 'c1', kind: 'credit', amount: 120 }));
  let x = s.apply(R({ intent: 'question', lang: 'hi' }), { text: 'GST kya hai?' });
  assert.equal(x.state, 'answer'); assert.equal(x.question, 'GST kya hai?'); assert.equal(x.prompt, null);
  assert.equal(x.ready, true, 'the deal is still there'); assert.equal(x.endHint, 'complete');
  x = s.apply(YES());
  assert.equal(x.state, 'saved');
  for (const intent of ['balance', 'period', 'dues']) assert.equal(mk().s.apply(R({ intent, whoId: 'c1' })).state, 'answer');
  assert.deepEqual(mk().s.apply(R({ intent: 'remind', whoId: 'c1' })).command, { intent: 'remind', whoId: 'c1' });
  assert.deepEqual(mk().s.apply(R({ intent: 'register', newName: 'Suresh Pawar' })).command, { intent: 'register', name: 'Suresh Pawar', phone: null });
  x = mk().s.apply(R({ intent: 'register', newName: 'Raju', kind: 'credit', amount: 300 }));
  assert.equal(x.ready, true); assert.equal(x.entry.newCustomer.name, 'Raju');
});

// ---------------------------------------------------------------- guards and undo

test('double: the same customer, kind and amount saved within 10 s asks "do baar?"; never firm; an explicit yes still saves', () => {
  const { s, clock } = mk();
  s.apply(R({ whoId: 'c3', kind: 'payment', amount: 500 })); s.apply(YES());
  clock.t += 4000;
  let x = s.apply(R({ whoId: 'c3', kind: 'payment', amount: 500 }));
  assert.equal(x.guard, 'double'); assert.equal(x.firm, false); assert.equal(x.prompt.text, 'दो बार?'); assert.ok(x.events.includes('guard:double'));
  assert.equal(s.apply(YES()).state, 'saved');
  clock.t += 11000;
  x = s.apply(R({ whoId: 'c3', kind: 'payment', amount: 500 }));
  assert.equal(x.guard, null, 'after 10 s it is a new deal');
  const fromBook = mk({ entries: [E('c3', 3 / 86400, 'payment', 500)] }).s.apply(R({ whoId: 'c3', kind: 'payment', amount: 500 }));
  assert.equal(fromBook.guard, 'double', 'a save the app made (in ctx.entries) counts too');
});

test('large: over 3 times the customer\'s usual, or over ₹10,000', () => {
  const es = [E('c1', 6, 'credit', 100), E('c1', 4, 'credit', 100), E('c1', 2, 'credit', 120)];
  assert.equal(mk({ entries: es }).s.apply(R({ whoId: 'c1', kind: 'credit', amount: 301 })).guard, 'large');
  assert.equal(mk({ entries: es }).s.apply(R({ whoId: 'c1', kind: 'credit', amount: 300 })).guard, null);
  assert.equal(mk().s.apply(R({ whoId: 'c1', kind: 'credit', amount: 10000 })).guard, null);
  assert.equal(mk().s.apply(R({ whoId: 'c1', kind: 'credit', amount: 10001 })).guard, 'large');
});

test('"galat" / "nahi" (or undo) within 10 s of a save, with nothing open, asks the app to take it back', () => {
  const { s, clock } = mk();
  s.apply(R({ whoId: 'c1', kind: 'credit', amount: 120 }));
  const key = s.apply(YES()).saved.key;
  clock.t += 3000;
  let x = s.apply(NO(), { text: 'galat' });
  assert.deepEqual(x.command, { intent: 'undo', key }); assert.ok(x.events.includes('undo'));
  s.apply(R({ whoId: 'c1', kind: 'credit', amount: 130 })); s.apply(YES());
  clock.t += 11000;
  x = s.apply(NO());
  assert.equal(x.command, null, 'too late for a bare "nahi"');
  x = s.apply(R({ intent: 'undo' }));
  assert.equal(x.command.intent, 'undo', 'an explicit undo always goes to the app');
});

// ---------------------------------------------------------------- priors, taps, orders

test('only who known and a usual deal on record: it is offered; "nahi" declines it and asks the amount; a tap accepts', () => {
  const milk = [{ name: 'दूध', qty: 1, unit: 'L' }];
  const es = [E('c1', 5, 'credit', 60, { items: milk }), E('c1', 2, 'credit', 60, { items: milk })];
  const { s } = mk({ entries: es });
  let x = s.apply(R({ whoId: 'c1' }));
  assert.equal(x.priorSuggestion.amount, 60); assert.equal(x.priorSuggestion.kind, 'credit');
  assert.equal(x.priorSuggestion.say.en, 'Ramesh Patil, 1 L दूध ₹60 credit again?');
  x = s.apply(NO(), { text: 'nahi' });
  assert.equal(x.state, 'asking'); assert.equal(x.prompt.slot, 'amount'); assert.equal(x.priorSuggestion, null); assert.ok(x.events.includes('declined'));
  const t = mk({ entries: es }).s;
  t.apply(R({ whoId: 'c1' }));
  x = t.tap('suggestion');
  assert.equal(x.ready, true); assert.deepEqual(x.slots.items, milk);
  const ta = mk({ entries: es, lang: 'ta' }).s.apply(R({ whoId: 'c1', lang: 'ta' }));
  assert.equal(ta.priorSuggestion.text, 'Ramesh Patil, 1 L दूध ₹60 கடன் மீண்டும்?');
});

test('taps: a face opens and locks who; amount and kind fill; a tapped kind gives way only to a sure reading', () => {
  const { s } = mk();
  let x = s.tap('who', 'c2');
  assert.equal(x.slots.who.id, 'c2'); assert.equal(x.slots.who.locked, true); assert.ok(x.events.includes('lock:who'));
  x = s.tap('kind', 'payment');
  x = s.apply(R({ kind: 'credit', amount: 200, confidence: 0.6 }));
  assert.equal(x.slots.kind.value, 'payment', 'a weak reading does not undo a tap');
  x = s.apply(R({ kind: 'credit', confidence: 0.9 }));
  assert.equal(x.slots.kind.value, 'credit'); assert.ok(x.events.includes('corrected:kind'));
  x = s.tap('amount', 250);
  assert.equal(x.slots.amount.value, 250); assert.ok(x.events.includes('corrected:amount'));
  x = s.tap('amount', 9876543210);
  assert.equal(x.slots.amount.value, 250, 'a phone number tapped in is not an amount');
  assert.equal(s.confirm().state, 'saved');
  assert.equal(mk().s.confirm().state, 'idle', 'nothing to save');
});

test('restaurant orders: dishes add up across sentences; "bas" completes; the order is saved with its total', () => {
  const { s } = mk({ business: 'restaurant', menu: DEMO_MENU });
  const [a, b] = DEMO_MENU;
  let x = s.apply(R({ kind: 'order', lines: [{ itemId: a.id, qty: 2 }] }));
  assert.equal(x.slots.kind.value, 'order'); assert.equal(x.ready, false); assert.equal(x.prompt.slot, 'more'); assert.deepEqual(x.missing, []);
  x = s.apply(R({ lines: [{ itemId: b.id, qty: 1 }, { itemId: a.id, qty: 1 }, { itemId: 'nope', qty: 1 }] }));
  assert.deepEqual(x.slots.lines.map((l) => [l.itemId, l.qty]), [[a.id, 3], [b.id, 1]]);
  assert.equal(x.slots.amount.value, a.price * 3 + b.price);
  x = s.apply(YES(), { text: 'bas' });
  assert.equal(x.ready, true); assert.equal(x.slots.done, true); assert.equal(x.firm, true);
  x = s.apply(YES());
  assert.equal(x.saved.type, 'order'); assert.equal(x.saved.total, a.price * 3 + b.price); assert.equal(x.saved.status, 'open');
  const k = mk({ business: 'restaurant', menu: DEMO_MENU }).s;
  x = k.apply(R({ kind: 'credit', lines: [{ itemId: a.id, qty: 1 }], done: true }));
  assert.equal(x.slots.status, 'khata'); assert.deepEqual(x.missing, ['who'], 'on a khata the customer is needed');
  x = k.apply(R({ whoId: 'c1' }));
  assert.equal(x.ready, true);
  assert.equal(mk({ business: 'restaurant', menu: DEMO_MENU }).s.apply(R({ kind: 'order', lines: [] })).prompt.slot, 'items');
});

test('new customers in their own script: Tamil and Bengali names are names; Marathi and English prompts', () => {
  for (const [name, lang] of [['ரமேஷ்', 'ta'], ['সুরেশ', 'bn'], ['सुरेश', 'mr'], ['Suresh', 'en']]) {
    const x = mk({ lang }).s.apply(R({ newName: name, kind: 'credit', amount: 100, lang }));
    assert.equal(x.ready, true, name); assert.equal(x.slots.who.newName, name); assert.equal(x.prompt.text, `${name}, ₹100 ${PROMPTS.credit[lang]}?`);
  }
});

// ---------------------------------------------------------------- context for Gemini, the bridge, speed

test('dealContext: the open deal, the question asked, waiting deals, the language and the priors of customers in play', () => {
  const es = [E('c1', 5, 'credit', 60, { items: [{ name: 'दूध', qty: 1, unit: 'L' }] }), E('c1', 2, 'credit', 60, { items: [{ name: 'दूध', qty: 1, unit: 'L' }] })];
  const { s } = mk({ entries: es });
  s.apply(R({ whoId: 'c3', kind: 'payment', amount: 500 }));
  s.apply(R({ whoId: 'c1', kind: 'credit' }));
  const c = dealContext(s);
  assert.equal(c.lang, 'hi'); assert.equal(c.state, 'asking');
  assert.deepEqual(c.asked, { slot: 'suggestion', text: 'रमेश पाटील, 1 L दूध ₹60 उधार फिर से?' });
  assert.deepEqual(c.open.who, { id: 'c1', name: 'Ramesh Patil', newName: null }); assert.deepEqual(c.open.missing, ['amount']);
  assert.deepEqual(c.waiting, [{ who: { id: 'c3', name: 'Imran Shaikh', newName: null }, kind: 'payment', amount: 500 }]);
  assert.deepEqual(c.customers.map((x) => [x.id, x.usualKind, x.usualAmount]), [['c1', 'credit', 60], ['c3', null, null]]);
  assert.deepEqual(c.suggestion, { kind: 'credit', amount: 60, items: [{ name: 'दूध', qty: 1, unit: 'L' }], note: null });
  assert.ok(JSON.stringify(c).length < 2000);
  assert.equal(JSON.stringify(c).includes('98000'), false, 'no phone numbers');
});

test('the JSON bridge for iOS: a session under a handle, plain JSON in and out', () => {
  const id = sessionOpen(JSON.parse(JSON.stringify({ customers: C, entries: [], lang: 'hi', now: T0 })));
  let x = sessionApply(id, R({ seq: 1, whoId: 'c1', kind: 'credit' }), { text: 'रमेश को' });
  x = sessionApply(id, R({ seq: 2, amount: 120, kind: 'credit' }), null);
  assert.equal(x.ready, true);
  assert.deepEqual(JSON.parse(JSON.stringify(x)), x, 'plain JSON');
  assert.equal(sessionContext(id).open.amount, 120);
  assert.equal(sessionTap(id, 'amount', 130).slots.amount.value, 130);
  assert.equal(sessionConfirm(id).state, 'saved');
  assert.equal(sessionClose(id), true);
  assert.throws(() => sessionApply(id, R()), /no session/);
});

test('fast: apply() under 5 ms at 300 customers and 3000 entries (also for fresh JSON copies of the book)', () => {
  const FIRST = ['Ramesh', 'Suresh', 'Mahesh', 'Ganesh', 'Rajesh', 'Sunita', 'Anita', 'Kavita', 'Meena', 'Imran'];
  const customers = Array.from({ length: 300 }, (_, i) => ({ id: 'p' + i, no: i + 1, name: FIRST[i % 10] + ' ' + i }));
  const entries = Array.from({ length: 3000 }, (_, i) => ({ id: 'e' + i, customerId: 'p' + (i * 7 % 300), type: i % 4 ? 'credit' : 'payment', amount: 20 + (i * 37 % 400), items: [], note: '', at: new Date(T0 - (i % 60) * DAY - 3600e3).toISOString() }));
  const ctx = { customers, entries, lang: 'hi', now: () => T0 };
  const seqOf = (k) => [I({ whoId: 'p' + k }), I({ whoId: 'p' + k, kind: 'credit', amount: 120 }), R({ whoId: 'p' + k, kind: 'credit', amount: 120 }), YES()];
  const run = (fresh) => {
    const s = createSession(ctx);
    const times = [];
    for (let k = 0; k < 60; k++) for (const r of seqOf(k)) {
      const copy = fresh ? JSON.parse(JSON.stringify(entries)) : null;
      const t0 = performance.now(); if (copy) s.setContext({ entries: copy }); s.apply(r); times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    return { median: times[times.length >> 1], p95: times[Math.floor(times.length * 0.95)] };
  };
  run(false);
  const same = run(false), fresh = run(true);
  console.log(`session.apply: median ${same.median.toFixed(3)} ms, p95 ${same.p95.toFixed(3)} ms; fresh JSON copies: median ${fresh.median.toFixed(3)} ms, p95 ${fresh.p95.toFixed(3)} ms`);
  assert.ok(same.median < 5 && same.p95 < 5, JSON.stringify(same));
  assert.ok(fresh.median < 5, JSON.stringify(fresh));
});

test('entry keys stay unique across sessions and app launches; parse.js readings are understood too', () => {
  const a = mk().s, b = createSession({ customers: C, lang: 'hi', now: () => T0 + 1 });
  const ka = a.apply(R({ whoId: 'c1', kind: 'credit', amount: 10 })).entry.key, kb = b.apply(R({ whoId: 'c1', kind: 'credit', amount: 10 })).entry.key;
  assert.notEqual(ka, kb);
  assert.equal(createSession({ sessionId: 'shop1', customers: C, now: T0 }).apply(R({ whoId: 'c1', kind: 'credit', amount: 10 })).entry.key, 'shop1-1');
  const x = mk().s.apply({ intent: 'entry', kind: 'payment', customerId: 'c3', amount: 500, items: [], lines: [], confidence: 0.9 });
  assert.equal(x.ready, true); assert.equal(x.slots.who.id, 'c3');
  assert.equal(mk().s.apply({ intent: 'unknown', confidence: 0.9 }).state, 'idle');
  assert.equal(mk().s.apply(R({ whoId: 'not-a-customer', kind: 'credit', amount: 10 })).slots.who.id, null, 'an id Gemini made up is not a customer');
  assert.equal(mk().s.apply(null).state, 'idle', 'junk in, nothing changes');
});

// ---------------------------------------------------------------- v9e: press and hold

test('v9e: the read-back names who, the amount and the kind (इमरान, ₹500 जमा?)', () => {
  const { s } = mk();
  const x = s.apply(R({ newName: 'इमरान', kind: 'payment', amount: 500 }), { text: 'इमरान ने पाँच सौ दिए', held: true });
  assert.equal(x.ready, true);
  assert.equal(x.prompt.slot, 'confirm');
  assert.equal(x.prompt.text, 'इमरान, ₹500 जमा?');
});

test('v9e: a held reading locks its slots; a later reading that was not held cannot overwrite them', () => {
  const { s } = mk();
  let x = s.apply(R({ whoId: 'c1', kind: 'credit', amount: 500, confidence: 0.6 }), { held: true });
  assert.equal(x.slots.amount.locked, true, 'held: locked even at 0.6');
  assert.equal(x.slots.who.locked, true); assert.equal(x.slots.kind.locked, true);
  x = s.apply(R({ amount: 5, kind: 'payment', confidence: 0.99 }), { text: 'पाँच' });
  assert.equal(x.slots.amount.value, 500, 'ambient words never overwrite a held amount');
  assert.equal(x.slots.kind.value, 'credit');
  x = s.apply(R({ intent: 'correct', amount: 50, confidence: 0.99 }));
  assert.equal(x.slots.amount.value, 500, 'nor does an ambient correction');
  x = s.apply(R({ whoId: 'c5', amount: 70, confidence: 0.99 }));
  assert.equal(x.slots.who.id, 'c1', 'nor does another name push the held deal aside');
  assert.equal(x.waiting.length, 0);
  x = s.apply(R({ amount: 600 }), { held: true });
  assert.equal(x.slots.amount.value, 600, 'a held reading outranks a held reading before it');
});

test('v9e: a reading that was not held fills slots a held one left empty', () => {
  const { s } = mk();
  let x = s.apply(R({ whoId: 'c1', kind: 'credit' }), { held: true });
  x = s.apply(R({ amount: 120, items: rice }));
  assert.equal(x.slots.amount.value, 120); assert.equal(x.ready, true);
  x = s.apply(R({ amount: 150 }));
  assert.equal(x.slots.amount.value, 150, 'an ambient value is not held: newest wins as before');
});

test('v9e: held lines and the held table stay; ambient ones add new lines only', () => {
  const { s } = mk({ business: 'restaurant', menu: DEMO_MENU });
  const [a, b] = DEMO_MENU;
  let x = s.apply(R({ kind: 'order', table: 4, lines: [{ itemId: a.id, qty: 2 }] }), { held: true });
  x = s.apply(R({ table: 7, lines: [{ itemId: a.id, qty: 2 }, { itemId: b.id, qty: 1 }] }));
  assert.equal(x.slots.table, 4);
  assert.equal(x.slots.lines.find((l) => l.itemId === a.id).qty, 2, 'an echo of a held line is not added again');
  assert.equal(x.slots.lines.find((l) => l.itemId === b.id).qty, 1);
  assert.equal('held' in x.slots.lines[0], false, 'the hold is not part of the line');
});

test('v9e: the hold lasts until the deal is saved or dropped', () => {
  const { s } = mk();
  s.apply(R({ whoId: 'c1', kind: 'credit', amount: 500 }), { held: true });
  let x = s.cancel();
  assert.equal(x.slots.who.id, null);
  x = s.apply(R({ whoId: 'c1', kind: 'credit', amount: 300 }));
  x = s.apply(R({ amount: 350 }));
  assert.equal(x.slots.amount.value, 350, 'the next deal is not held');
});

test('unclear words meant for the app ask to repeat; ambient noise does not', async () => {
  const { createSession } = await import('../src/session.js');
  const customers = [{ id: 'c1', no: 1, name: 'Ramesh Patil', nameDev: 'रमेश पाटील' }];
  const s = createSession({ customers, entries: [], business: 'kirana', lang: 'hi' });
  const none = (seq) => ({ seq, final: true, intent: 'none', kind: null, whoId: null, newName: null, amount: null, items: [], lines: [], confidence: 0.2 });
  let snap = s.apply(none(1), { text: 'कुछ बातें', at: 1000 });
  assert.equal(snap.repeat, null, 'ambient: no deal, not held');
  snap = s.apply(none(2), { text: 'अरे वो', at: 2000, held: true });
  assert.equal(snap.repeat?.text, 'फिर से बोलिए?');
  assert.ok(snap.events.includes('repeat'));
  snap = s.apply({ seq: 3, final: true, intent: 'deal', kind: null, whoId: 'c1', newName: null, amount: null, items: [], lines: [], confidence: 0.9 }, { text: 'रमेश', at: 3000 });
  assert.equal(snap.repeat, null, 'cleared by the next input');
  snap = s.apply(none(4), { text: 'मम', at: 4000 });
  assert.equal(snap.repeat?.text, 'फिर से बोलिए?', 'a reply while the app asks the amount');
});

test('the board offers faces, kinds and amounts to tap, including x100 for a small heard amount', () => {
  const customers = [{ id: 'c1', no: 1, name: 'Ramesh Patil', nameDev: 'रमेश पाटील' }, { id: 'c2', no: 2, name: 'Rameshwar Joshi' }, { id: 'c3', no: 3, name: 'Imran Shaikh' }];
  const s = createSession({ customers, entries: [], business: 'kirana', lang: 'en' });
  let x = s.apply({ seq: 1, final: true, intent: 'deal', kind: 'payment', whoId: 'c3', newName: null, amount: 5, items: [], lines: [], confidence: 0.9 }, { text: 'imran ne paanch', at: 1000 });
  assert.deepEqual(x.options.amount.slice(0, 2), [5, 500]);
  assert.equal(x.options.who[0].id, 'c3');
  assert.deepEqual(x.options.kind, ['credit', 'payment']);
  x = s.tap('amount', 500);
  assert.equal(x.slots.amount.value, 500);
  s.cancel();
  x = s.apply({ seq: 2, final: true, intent: 'deal', kind: 'credit', whoId: null, newName: 'Ramesh', amount: 120, items: [], lines: [], confidence: 0.9 }, { text: 'ramesh 120 udhaar', at: 2000 });
  assert.ok(x.options.who.some((w) => w.id === 'c1') && x.options.who.some((w) => w.id === 'c2'), 'both Rameshes are offered');
  assert.equal(s.cancel().options, null, 'no deal, no board');
});

test('context carries: a customer just registered or talked about fills a deal said without a who (asked, never locked); a save clears it', () => {
  const customers = [{ id: 'c1', no: 1, name: 'Ramesh Patil' }, { id: 'c9', no: 9, name: 'Umesh Kankariya', nameDev: 'उमेश कंकरिया' }];
  const s = createSession({ customers, entries: [], business: 'kirana', lang: 'hi' });
  const base = { final: true, kind: null, whoId: null, newName: null, amount: null, items: [], lines: [], confidence: 0.95 };
  s.apply({ ...base, seq: 1, intent: 'register', newName: 'उमेश कंकरिया' }, { text: 'naya grahak umesh kankariya', at: 1000 });
  let x = s.apply({ ...base, seq: 2, intent: 'deal', kind: 'credit', amount: 1000 }, { text: 'usko 1000 udhaar do', at: 5000 });
  assert.equal(x.slots.who.id, 'c9', 'the registered name matched to the book');
  assert.equal(x.slots.who.locked, false, 'a context guess is never locked');
  assert.equal(x.firm, false);
  assert.ok(x.events.includes('context:who'));
  x = s.confirm();
  assert.equal(x.saved.customerId, 'c9');
  x = s.apply({ ...base, seq: 3, intent: 'deal', kind: 'credit', amount: 120 }, { text: 'ek sau bees udhaar', at: 9000 });
  assert.deepEqual(x.missing, ['who'], 'after a save the next deal asks who');
});

test('a renamed item keeps its quantity', () => {
  const customers = [{ id: 'c1', no: 1, name: 'Ramesh Patil' }];
  const s = createSession({ customers, entries: [], business: 'kirana', lang: 'hi' });
  const base = { final: true, newName: null, lines: [], confidence: 0.95 };
  s.apply({ ...base, seq: 1, intent: 'deal', kind: 'credit', whoId: 'c1', amount: 120, items: [{ name: 'चावल', qty: 2, unit: 'kg' }] }, { text: 'x', at: 1000 });
  const x = s.apply({ ...base, seq: 2, intent: 'correct', kind: null, whoId: null, amount: null, items: [], correct: { slot: 'items', value: [{ name: 'दाल', qty: null, unit: null }] } }, { text: 'chawal nahi daal', at: 2000 });
  assert.deepEqual(x.slots.items, [{ name: 'दाल', qty: 2, unit: 'kg' }]);
});

test('a different kind with its own amount on a ready card opens a new deal; a name replaces a context guess', () => {
  const customers = [{ id: 'c3', no: 3, name: 'Imran Shaikh' }, { id: 'c5', no: 5, name: 'Meena Deshmukh' }];
  const s = createSession({ customers, entries: [], business: 'kirana', lang: 'hi' });
  const base = { final: true, newName: null, items: [], lines: [], confidence: 0.95 };
  let x = s.apply({ ...base, seq: 1, intent: 'deal', kind: 'payment', whoId: 'c3', amount: 500 }, { text: 'imran ne paanch sau diye', at: 1000 });
  assert.equal(x.ready, true);
  x = s.apply({ ...base, seq: 2, intent: 'deal', kind: 'credit', whoId: null, amount: 120 }, { text: 'ek sau bees udhaar', at: 3000 });
  assert.equal(x.waiting.length, 1, "Imran's paid card waits");
  assert.equal(x.slots.amount.value, 120); assert.equal(x.slots.kind.value, 'credit');
  assert.equal(x.slots.who.id, 'c3', 'context guess: Imran, unlocked'); assert.equal(x.slots.who.locked, false);
  x = s.apply({ ...base, seq: 3, intent: 'deal', kind: null, whoId: 'c5', amount: null }, { text: 'meena', at: 5000 });
  assert.equal(x.slots.who.id, 'c5'); assert.equal(x.slots.amount.value, 120); assert.equal(x.waiting.length, 1, 'no extra card');
});
