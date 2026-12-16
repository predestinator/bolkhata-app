// Cards (docs/CARDS.md): buildCard and the offline rules in src/cards.js, and POST /api/card and POST /api/find against a
// local fake of generativelanguage.googleapis.com (Decisions for the kind, Flash-Lite for the slots, both in parallel).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { KINDS, CATEGORY, ICONS, SLOT_KEYS, buildCard, mergePrior, localUnderstand, findFolder } from '../src/cards.js';
import { createServer, CARD_MODEL, CARD_SCHEMA, cleanCard } from '../server.js';

const NOW = Date.UTC(2026, 11, 17, 10, 0, 0);
const TRAIN_HI = 'हरियाणा से मध्य प्रदेश रेलवे टिकट';
const listen = (s) => new Promise((r) => s.listen(0, () => r(`http://localhost:${s.address().port}`)));
const labels = (card) => card.fields.map((f) => f.label);

function assertCardShape(card) {
  assert.ok(KINDS.includes(card.kind));
  assert.equal(card.category, CATEGORY[card.kind]);
  assert.ok(ICONS.includes(card.icon));
  assert.match(card.id, /^c[0-9a-z]+$/);
  assert.ok(card.fields.length <= 6 && card.options.length <= 4);
  for (const f of card.fields) assert.ok(typeof f.label === 'string' && typeof f.value === 'string' && f.value);
  if (card.session) assert.equal(card.session.steps.at(-1).done, true);
}

test('train card: From and To as said, 3 demo trains, semantic fields, never one row per word', () => {
  const card = buildCard('train', { from: 'हरियाणा', to: 'मध्य प्रदेश' }, { text: TRAIN_HI, lang: 'hi', now: NOW });
  assertCardShape(card);
  assert.equal(card.kind, 'train');
  assert.equal(card.category, 'travel');
  assert.equal(card.icon, 'train');
  assert.deepEqual(card.fields.slice(0, 2), [{ label: 'कहाँ से', value: 'हरियाणा' }, { label: 'कहाँ तक', value: 'मध्य प्रदेश' }]);
  assert.equal(card.options.length, 3);
  for (const o of card.options) { assert.match(o.title, /^\d{5} \D+/); assert.ok(o.price > 0); assert.match(o.detail, /SL ₹.*3A ₹.*2A ₹/); }
  assert.equal(card.subtitle, 'हरियाणा → मध्य प्रदेश');
  assert.match(card.title, /डेमो/);
  // Never one row per word: no field holds a single word of the sentence by itself under a word-ish label.
  const said = TRAIN_HI.split(' ');
  assert.ok(card.fields.length < said.length);
  assert.equal(card.fields.some((f) => f.value === 'रेलवे' || f.value === 'टिकट' || f.value === 'से'), false);
  assert.equal(card.session.steps.at(-1).done, true);
  assert.match(card.session.steps[2].text, /PNR \d{10}/);
  // Deterministic: the same slots give the same trains.
  assert.deepEqual(buildCard('train', { from: 'हरियाणा', to: 'मध्य प्रदेश' }, { text: TRAIN_HI, lang: 'hi', now: NOW }), card);
});

test('ride card: Auto, Mini and Sedan with fares, a session that ends done, and Demo on the money', () => {
  const card = buildCard('ride', { to: 'ghar' }, { text: 'ghar ke liye taxi bulao', lang: 'en', now: NOW });
  assertCardShape(card);
  assert.deepEqual(card.options.map((o) => o.title), ['Auto', 'Mini', 'Sedan']);
  assert.ok(card.options.every((o) => o.price > 0 && /min/.test(o.detail)));
  assert.deepEqual(labels(card), ['From', 'To', 'Type', 'Pickup in', 'Fare']);
  assert.equal(card.total, card.options[card.pick].price);
  assert.deepEqual(card.action, { label: 'Book cab · Demo', confirm: 'slide' });
  const steps = card.session.steps;
  assert.equal(steps[0].text, 'Finding a driver');
  assert.match(steps[1].text, /^Driver \w+, KA0\d·\d{4}, \d+ min away$/);
  assert.deepEqual(steps.at(-1), { text: 'Trip done', ms: 0, done: true });
  assert.equal(buildCard('ride', { what: 'sedan' }, { text: 'make it a sedan', lang: 'en', now: NOW }).pick, 2);
});

test('udhaar card: who, amount and the khata line; no session; the ledger entry for the shop book', () => {
  const card = buildCard('udhaar', { who: 'Ramesh', amount: '200' }, { text: 'Ramesh ko 200 udhaar', lang: 'hi', now: NOW });
  assertCardShape(card);
  assert.equal(card.category, 'udhaar');
  assert.equal(card.total, 200);
  assert.deepEqual(card.fields, [{ label: 'किसका', value: 'Ramesh' }, { label: 'रकम', value: '₹200' }, { label: 'खाते की लाइन', value: 'Ramesh · ₹200 · उधार' }]);
  assert.equal(card.session, null);
  assert.deepEqual(card.ledger, { who: 'Ramesh', amount: 200, kind: 'credit' });
});

test('every kind builds a card; question and note are not money; an unknown kind is a note', () => {
  for (const kind of KINDS) {
    const card = buildCard(kind, { what: 'x', amount: '100', who: 'Asha' }, { text: 'something said', lang: 'mr', now: NOW });
    assertCardShape(card);
  }
  const q = buildCard('question', { title: 'What is GST?' }, { text: 'What is GST?', lang: 'en', now: NOW });
  assert.equal(q.title, 'What is GST?');
  assert.deepEqual(q.fields, [{ label: 'Answer', value: 'Answer coming from the live model' }]);
  assert.equal(buildCard('nope', {}, { text: 'hello', now: NOW }).kind, 'note');
});

test('mergePrior keeps the prior slots for a follow-up of the same kind only', () => {
  const prior = { kind: 'train', slots: { from: 'Haryana', to: 'Delhi' } };
  assert.equal(mergePrior(prior, 'train', { to: 'Bhopal' }).from, 'Haryana');
  assert.equal(mergePrior(prior, 'train', { to: 'Bhopal' }).to, 'Bhopal');
  assert.equal(mergePrior(prior, 'ride', { to: 'Bhopal' }).from, null);
  assert.deepEqual(Object.keys(mergePrior(null, 'note', {})), SLOT_KEYS);
});

test('localUnderstand (offline fallback): Hindi, Marathi and English', () => {
  const cases = [
    ['railway ticket from Haryana to Madhya Pradesh', 'train', { from: 'Haryana', to: 'Madhya Pradesh' }],
    ['हरियाणा से मध्य प्रदेश की रेलवे टिकट', 'train', { from: 'हरियाणा', to: 'मध्य प्रदेश', lang: 'hi' }],
    ['ghar ke liye taxi bulao', 'ride', { to: 'ghar' }],
    ['Ramesh ko 200 udhaar', 'udhaar', { who: 'Ramesh', amount: '200' }],
    ['kal subah 9 baje doctor ka appointment', 'appointment', { when: 'kal subah 9 baje', what: 'doctor', amount: null }],
    ['pizza order karo', 'food', { what: 'pizza' }],
    ['रमेशला 500 उधार', 'udhaar', { who: 'रमेश', amount: '500', lang: 'mr' }],
  ];
  for (const [text, kind, want] of cases) {
    const got = localUnderstand(text);
    assert.equal(got.kind, kind, text);
    for (const [k, v] of Object.entries(want)) assert.equal(got.slots[k], v, `${text}: ${k}`);
  }
});

test('findFolder: the folder a search points to, and its words', () => {
  assert.deepEqual(findFolder('Ramesh udhaar'), { category: 'udhaar', words: ['ramesh', 'udhaar'] });
  assert.equal(findFolder('train tickets').category, 'travel');
  assert.equal(findFolder('pizza').category, 'food');
  assert.equal(findFolder('zzz').category, null);
});

// ---------- the routes ----------

const SLOTS = { kind: 'ride', title: 'रेलवे टिकट', from: 'हरियाणा', to: 'मध्य प्रदेश', when: 'कल', who: null, what: null, qty: null, amount: null, place: null, note: null, lang: 'hi' };

function fakeGemini() {
  const s = http.createServer(async (req, res) => {
    const parts = []; for await (const c of req) parts.push(c);
    const body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    s.calls.push({ url: req.url, body, key: req.headers['x-goog-api-key'] });
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.url === '/v1beta/decisions') {
      if (s.failDecisions) return json(s.failDecisions, { error: { code: s.failDecisions } });
      const q = Object.keys(body.questions)[0];
      return json(200, { answers: { [q]: { type: 'choice', choice: s.choice[q], probabilities: { [s.choice[q]]: s.prob }, confidence: s.prob } },
        usage: { total_input_tokens: 450, total_output_tokens: 0 } });
    }
    if (String(req.url).includes(':generateContent')) {
      if (s.rejectThinking && body.generationConfig?.thinkingConfig) return json(400, { error: { code: 400, status: 'INVALID_ARGUMENT' } });
      return json(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(s.slots) }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 250, candidatesTokenCount: 42 } });
    }
    json(404, {});
  });
  return Object.assign(s, { calls: [], choice: { kind: 'train', category: 'travel' }, prob: 0.9, slots: SLOTS, failDecisions: 0, rejectThinking: false });
}

async function rig(geminiKey = 'AIza-CARD-SECRET-7781', opts = {}) {
  const up = fakeGemini(), upBase = await listen(up);
  const lines = [];
  const srv = createServer({ key: '', sarvamKey: '', geminiKey, geminiBase: upBase, logger: (o) => lines.push(JSON.stringify(o)), now: () => NOW, ...opts });
  const base = await listen(srv);
  const post = (path, body, headers = {}) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { up, base, lines, post, close: () => { srv.close(); up.close(); } };
}

test('POST /api/card: kind from Decisions, slots from Flash-Lite, in parallel, tokens summed, no words logged', async () => {
  const r = await rig();
  r.up.slots = { ...SLOTS, kind: 'note' }; // Flash-Lite's own kind is ignored when Decisions is sure
  try {
    const res = await r.post('/api/card', { text: TRAIN_HI, lang: 'hi' });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = await res.json();
    assert.equal(body.source, 'model');
    assert.deepEqual(body.tokens, { in: 700, out: 42 });
    assert.equal(body.card.kind, 'train');
    assert.equal(body.card.fields[0].value, 'हरियाणा');
    assert.equal(body.card.fields[1].value, 'मध्य प्रदेश');
    assert.equal(body.card.fields[2].value, 'कल');
    assert.equal(body.card.options.length, 3);
    assert.equal(r.up.calls.length, 2);
    const dec = r.up.calls.find((c) => c.url === '/v1beta/decisions');
    assert.equal(dec.body.model, 'gemini-decision-1');
    assert.deepEqual(Object.keys(dec.body.questions.kind.criteria), KINDS);
    const lite = r.up.calls.find((c) => c.url.includes(':generateContent'));
    assert.match(lite.url, new RegExp(CARD_MODEL));
    assert.equal(lite.body.generationConfig.maxOutputTokens, 80);
    assert.equal(lite.body.generationConfig.temperature, 0);
    assert.deepEqual(lite.body.generationConfig.thinkingConfig, { thinkingLevel: 'minimal' });
    assert.deepEqual(lite.body.generationConfig.responseSchema, CARD_SCHEMA);
    const log = r.lines.find((l) => l.includes('/api/card'));
    assert.match(log, /"kind":"train"/);
    assert.match(log, /"source":"model"/);
    assert.match(log, /"tokensIn":700/);
    assert.equal(log.includes('हरियाणा'), false);
    assert.equal(log.includes('CARD-SECRET'), false);
  } finally { r.close(); }
});

test('POST /api/card: an unsure Decisions answer uses Flash-Lite\'s kind; a 400 on thinking retries without it', async () => {
  const r = await rig();
  r.up.prob = 0.3; r.up.choice.kind = 'bus'; r.up.rejectThinking = true;
  try {
    const body = await (await r.post('/api/card', { text: TRAIN_HI })).json();
    assert.equal(body.card.kind, 'ride');
    const lites = r.up.calls.filter((c) => c.url.includes(':generateContent'));
    assert.deepEqual(lites.map((c) => c.body.generationConfig.thinkingConfig ?? null), [{ thinkingLevel: 'minimal' }, { thinkingBudget: 0 }, null]);
  } finally { r.close(); }
});

test('POST /api/card: a follow-up keeps the prior card\'s slots; the prior kind reaches Decisions', async () => {
  const r = await rig();
  r.up.choice.kind = 'ride';
  r.up.slots = { kind: 'ride', what: 'Sedan' };
  try {
    const body = await (await r.post('/api/card', { text: 'make it a sedan', prior: { kind: 'ride', slots: { from: 'Station', to: 'Airport' } } })).json();
    assert.equal(body.card.kind, 'ride');
    assert.equal(body.card.slots.to, 'Airport');
    assert.equal(body.card.options[body.card.pick].title, 'Sedan');
    assert.match(r.up.calls.find((c) => c.url === '/v1beta/decisions').body.input.text, /ride card/);
  } finally { r.close(); }
});

test('POST /api/card without a key: the local rules, source local, zero tokens, no upstream call', async () => {
  const r = await rig('');
  try {
    const body = await (await r.post('/api/card', { text: 'railway ticket from Haryana to Madhya Pradesh', lang: 'en' })).json();
    assert.equal(body.source, 'local');
    assert.deepEqual(body.tokens, { in: 0, out: 0 });
    assert.equal(body.card.kind, 'train');
    assert.deepEqual(body.card.fields.slice(0, 2), [{ label: 'From', value: 'Haryana' }, { label: 'To', value: 'Madhya Pradesh' }]);
    assert.equal(r.up.calls.length, 0);
    const followUp = await (await r.post('/api/card', { text: 'make it a sedan', prior: { kind: 'ride', slots: { to: 'ghar' } } })).json();
    assert.equal(followUp.card.kind, 'ride');
    assert.equal(followUp.card.options[followUp.card.pick].title, 'Sedan');
  } finally { r.close(); }
});

test('POST /api/card: a refused upstream still gives a local card', async () => {
  const r = await rig();
  r.up.failDecisions = 429; r.up.slots = null;
  try {
    const body = await (await r.post('/api/card', { text: 'Ramesh ko 200 udhaar' })).json();
    assert.equal(body.card.kind, 'udhaar');
    assert.equal(body.card.total, 200);
  } finally { r.close(); }
});

test('POST /api/card validation: text, lang, prior size, content type, method, rate limit', async () => {
  assert.equal(cleanCard({ text: '' }).status, 400);
  assert.equal(cleanCard({ text: 'x'.repeat(501) }).status, 400);
  assert.equal(cleanCard({ text: 'hi', lang: 'xx' }).status, 400);
  assert.equal(cleanCard({ text: 'hi', prior: { kind: 'ride', slots: { note: 'x'.repeat(5000) } } }).status, 413);
  assert.equal(cleanCard({ text: 'hi', prior: { kind: 'spaceship', slots: {} } }).status, 400);
  const r = await rig('', { cardLimit: 2 });
  try {
    assert.equal((await r.post('/api/card', 'nope', { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await fetch(r.base + '/api/card')).status, 405);
    assert.equal((await r.post('/api/card', { text: '' })).status, 400);
    assert.equal((await r.post('/api/card', { text: 'a' })).status, 200);
    assert.equal((await r.post('/api/card', { text: 'b' })).status, 200);
    const limited = await r.post('/api/card', { text: 'c' });
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('retry-after')) > 0);
    assert.equal((await (await fetch(r.base + '/api/config')).json()).cards, true);
  } finally { r.close(); }
});

test('POST /api/find: Decisions picks the folder; local words; local fallback without a key', async () => {
  const r = await rig();
  r.up.choice.category = 'udhaar';
  try {
    const body = await (await r.post('/api/find', { q: 'Ramesh ka hisaab' })).json();
    assert.deepEqual(body, { category: 'udhaar', words: ['ramesh', 'ka', 'hisaab'] });
    assert.ok(r.up.calls[0].body.questions.category.criteria.none);
    r.up.choice.category = 'none';
    assert.equal((await (await r.post('/api/find', { q: 'anything' })).json()).category, null);
    assert.equal((await r.post('/api/find', { q: '' })).status, 400);
  } finally { r.close(); }
  const l = await rig('');
  try {
    assert.deepEqual(await (await l.post('/api/find', { q: 'train tickets' })).json(), { category: 'travel', words: ['train', 'tickets'] });
    assert.equal(l.up.calls.length, 0);
  } finally { l.close(); }
});
