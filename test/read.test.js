// POST /api/read against a local fake of generativelanguage.googleapis.com: one Gemini reading of a typed or queued
// sentence in its deal context (the session contract, src/session.js). Model order and fallback (a rejected model id
// moves on and the working one is cached), the no-thinking fallback, ids enforced server-side, amounts never a phone
// number, correct normalized per slot, caps, limits, and that neither the key nor any text or name reaches a log line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer, cleanReadContext, readReading, readRequest, READ_MODELS, READ_SCHEMA } from '../server.js';

const KEY = 'AIza-READ-SECRET-5521';
const SAID = 'रमेश को ढाई सौ उधार';
const listen = (s) => new Promise((r) => s.listen(0, () => r(`http://localhost:${s.address().port}`)));
const CUSTOMERS = [{ id: 'c1', name: 'Ramesh Patil', nameDev: 'रमेश पाटील', no: 7 }, { id: 'c2', name: 'Imran Shaikh', no: 9 }];
const MENU = [{ id: 'm1', name: 'Masala Dosa' }, { id: 'm2', name: 'Chai' }];
const CONTEXT = { v: 1, lang: 'hi', business: 'kirana', state: 'asking', asked: { slot: 'amount', text: 'कितने?' },
  open: { who: { id: 'c1', name: 'Ramesh Patil', newName: null }, kind: 'credit', amount: null, items: [], lines: [], missing: ['amount'], ready: false },
  waiting: [], lastSaved: null, customers: [{ id: 'c1', name: 'Ramesh Patil', usualKind: 'credit', usualAmount: 60 }, { id: 'c9', name: 'Old Friend' }],
  customerList: CUSTOMERS };
const READING = { intent: 'deal', kind: 'credit', whoId: 'c1', newName: null, amount: 250, items: [{ name: 'चावल', qty: 2, unit: 'kg' }], lines: [],
  correct: null, period: null, done: false, table: null, phone: null, lang: 'hi', confidence: 0.91 };

function fakeGemini() {
  const s = http.createServer(async (req, res) => {
    const parts = []; for await (const c of req) parts.push(c);
    const body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    const model = /\/models\/([^:]+):generateContent$/.exec(req.url)?.[1] ?? null;
    s.calls.push({ model, key: req.headers['x-goog-api-key'], body });
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const fail = s.fail(model, body);
    if (fail) return json(fail, { error: { code: fail, message: `echo ${SAID} ${KEY}`, status: fail === 404 ? 'NOT_FOUND' : fail === 429 ? 'RESOURCE_EXHAUSTED' : 'INVALID_ARGUMENT' } });
    json(200, { candidates: [{ content: { role: 'model', parts: [{ text: s.text ?? JSON.stringify(s.out) }] }, finishReason: 'STOP' }] });
  });
  return Object.assign(s, { calls: [], out: READING, text: null, fail: () => 0 });
}

async function rig(opts = {}) {
  const up = fakeGemini(), upBase = await listen(up);
  const lines = [];
  const srv = createServer({ key: '', sarvamKey: '', geminiKey: KEY, geminiBase: upBase, logger: (o) => lines.push(JSON.stringify(o)), readDecisions: false, ...opts });
  const base = await listen(srv);
  const read = (body, headers = {}) => fetch(base + '/api/read', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body) });
  const close = () => { srv.close(); up.close(); };
  return { up, srv, base, read, lines, close };
}

test('a reading: the first model, minimal thinking, the schema, the words in their deal context', async () => {
  const r = await rig();
  try {
    const res = await r.read({ text: SAID, lang: 'hi', context: CONTEXT });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), READING);
    assert.equal(r.up.calls.length, 1);
    const call = r.up.calls[0];
    assert.equal(call.model, READ_MODELS[0]);
    assert.equal(call.model, 'gemini-3.5-flash-lite');
    assert.equal(call.key, KEY);
    assert.deepEqual(call.body.generationConfig.thinkingConfig, { thinkingLevel: 'minimal' });
    assert.equal(call.body.generationConfig.responseMimeType, 'application/json');
    assert.deepEqual(call.body.generationConfig.responseSchema, READ_SCHEMA);
    const sent = call.body.contents[0].parts.map((p) => p.text).join('\n');
    assert.match(sent, new RegExp(SAID));
    assert.match(sent, /recognized as Hindi/);
    assert.match(sent, /"asked":\{"slot":"amount"/, 'the last prompt goes with the words');
    assert.match(sent, /Customers \(JSON\): \[\{"id":"c1"/);
    assert.doesNotMatch(sent, /Menu \(JSON\)/, 'no menu for a kirana');
    assert.match(call.body.systemInstruction.parts[0].text, /bare name is intent deal/);
  } finally { r.close(); }
});

test('model fallback: a rejected model id (404) moves to gemini-flash-latest, which is then tried first', async () => {
  const r = await rig();
  r.up.fail = (model) => (model === 'gemini-3.5-flash-lite' ? 404 : 0);
  try {
    let res = await r.read({ text: SAID, context: CONTEXT });
    assert.equal(res.status, 200);
    assert.deepEqual(r.up.calls.map((c) => c.model), ['gemini-3.5-flash-lite', 'gemini-flash-latest']);
    res = await r.read({ text: SAID, context: CONTEXT });
    assert.equal(res.status, 200);
    assert.deepEqual(r.up.calls.map((c) => c.model), ['gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-flash-latest'], 'the working model is cached');
    assert.ok(r.lines.some((l) => /"model":"gemini-flash-latest"/.test(l) && /"tries":2/.test(l)));
  } finally { r.close(); }
});

test('no-thinking fallback: a 400 for thinkingLevel retries the same model with thinkingBudget 0, then remembers it', async () => {
  const r = await rig();
  r.up.fail = (model, body) => (body.generationConfig.thinkingConfig?.thinkingLevel ? 400 : 0);
  try {
    assert.equal((await r.read({ text: SAID, context: CONTEXT })).status, 200);
    assert.deepEqual(r.up.calls.map((c) => [c.model, c.body.generationConfig.thinkingConfig]),
      [['gemini-3.5-flash-lite', { thinkingLevel: 'minimal' }], ['gemini-3.5-flash-lite', { thinkingBudget: 0 }]]);
    assert.equal((await r.read({ text: SAID, context: CONTEXT })).status, 200);
    assert.deepEqual(r.up.calls[2].body.generationConfig.thinkingConfig, { thinkingBudget: 0 });
  } finally { r.close(); }
});

test('ids are enforced: unknown customer and dish ids are dropped and confidence is capped at 0.5', async () => {
  const r = await rig();
  r.up.out = { ...READING, whoId: 'c404', lines: [{ itemId: 'm1', qty: 2 }], confidence: 0.95 };
  try {
    const kirana = await (await r.read({ text: SAID, context: CONTEXT })).json();
    assert.equal(kirana.whoId, null);
    assert.deepEqual(kirana.lines, [], 'lines only for a restaurant');
    assert.equal(kirana.confidence, 0.5);
    r.up.out = { ...READING, kind: 'order', whoId: 'c9', lines: [{ itemId: 'm1', qty: 2 }, { itemId: 'x', qty: 1 }], done: true, table: 4, confidence: 0.9 };
    const rest = await (await r.read({ text: 'do masala dosa table 4 bas', context: { ...CONTEXT, business: 'restaurant', menu: MENU } })).json();
    assert.equal(rest.whoId, 'c9', 'a customer in play is a valid pick');
    assert.equal(rest.kind, 'order');
    assert.deepEqual(rest.lines, [{ itemId: 'm1', qty: 2 }]);
    assert.equal(rest.done, true);
    assert.equal(rest.table, 4);
    assert.equal(rest.confidence, 0.5, 'one dish id dropped');
    assert.match(r.up.calls[1].body.contents[0].parts.map((p) => p.text).join('\n'), /Menu \(JSON\): \[\{"id":"m1"/);
  } finally { r.close(); }
});

test('readReading: phone never an amount, kind rules, correct per slot, lang from the recognizer first', () => {
  const ctx = cleanReadContext({ customerList: CUSTOMERS, business: 'kirana' });
  const base = { ...READING, items: [], lang: 'mr' };
  let { reading } = readReading({ ...base, amount: 9876543210 }, { text: 'Ramesh 9876543210', context: ctx });
  assert.equal(reading.amount, null);
  ({ reading } = readReading({ ...base, amount: 98765432, phone: '9876543210' }, { text: 'Ramesh ka number 98765 43210', context: ctx }));
  assert.equal(reading.amount, null, 'part of a spoken phone number');
  assert.equal(reading.phone, '9876543210');
  ({ reading } = readReading({ ...base, kind: 'order' }, { text: 'x', context: ctx }));
  assert.equal(reading.kind, null, 'order only for a restaurant');
  ({ reading } = readReading({ ...base, intent: 'balance', kind: 'credit' }, { text: 'x', context: ctx }));
  assert.equal(reading.kind, null, 'kind only with deal or correct');
  ({ reading } = readReading({ ...base, intent: 'correct', amount: null, correct: { slot: 'amount', value: '300' } }, { text: '250 nahi 300', context: ctx }));
  assert.deepEqual(reading.correct, { slot: 'amount', value: 300 });
  assert.equal(reading.amount, 300);
  ({ reading } = readReading({ ...base, intent: 'correct', whoId: null, correct: { slot: 'who', value: 'c2' } }, { text: 'Ramesh nahi Imran', context: ctx }));
  assert.deepEqual(reading.correct, { slot: 'who', value: 'c2' });
  assert.equal(reading.whoId, 'c2');
  ({ reading } = readReading({ ...base, intent: 'correct', whoId: null, newName: null, correct: { slot: 'who', value: 'Suresh' } }, { text: 'Ramesh nahi Suresh', context: ctx }));
  assert.deepEqual(reading.correct, { slot: 'who', value: 'Suresh' });
  assert.equal(reading.newName, 'Suresh');
  ({ reading } = readReading({ ...base, intent: 'correct', kind: null, correct: { slot: 'kind', value: 'payment' } }, { text: 'udhaar nahi jama', context: ctx }));
  assert.deepEqual(reading.correct, { slot: 'kind', value: 'payment' });
  assert.equal(reading.kind, 'payment');
  ({ reading } = readReading({ ...base, intent: 'deal', correct: { slot: 'amount', value: '5' } }, { text: 'x', context: ctx }));
  assert.equal(reading.correct, null, 'correct only with intent correct');
  ({ reading } = readReading({ intent: 'bogus', lang: 'xx', confidence: 7 }, { text: 'x', lang: 'hi', context: ctx }));
  assert.equal(reading.intent, 'none');
  assert.equal(reading.lang, 'hi');
  assert.equal(reading.confidence, 1);
  ({ reading } = readReading(base, { text: 'x', lang: null, context: ctx }));
  assert.equal(reading.lang, 'mr', "Gemini's language when the recognizer gave none");
});

test('readRequest marks a partial as unfinished', () => {
  const context = cleanReadContext(CONTEXT);
  const body = readRequest({ text: 'Ramesh ko', lang: null, final: false, context });
  assert.match(body.contents[0].parts[0].text, /still speaking/);
  assert.equal(body.generationConfig.temperature, 0);
});

test('bad input: 503 without a key, 405, 415, 400 for text, lang, final and context, 413', async () => {
  const none = await rig({ geminiKey: '' });
  try { assert.equal((await none.read({ text: SAID })).status, 503); } finally { none.close(); }
  const r = await rig();
  try {
    assert.equal((await fetch(r.base + '/api/read')).status, 405);
    assert.equal((await fetch(r.base + '/api/read', { method: 'POST', body: 'x' })).status, 415);
    assert.equal((await r.read('{')).status, 400);
    assert.equal((await r.read({ text: '' })).status, 400);
    assert.equal((await r.read({ text: 'x'.repeat(401) })).status, 400);
    assert.equal((await r.read({ text: SAID, lang: 'xx' })).status, 400);
    assert.equal((await r.read({ text: SAID, final: 'yes' })).status, 400);
    assert.equal((await r.read({ text: SAID, context: [] })).status, 400);
    assert.equal((await r.read({ text: SAID, context: { customerList: [{ id: 5, name: 'A' }] } })).status, 400);
    assert.equal((await r.read({ text: SAID, context: { business: 'mall' } })).status, 400);
    assert.equal((await r.read({ text: SAID, context: { customerList: Array.from({ length: 301 }, (_, i) => ({ id: `c${i}`, name: 'A' })) } })).status, 400);
    assert.equal((await r.read({ text: SAID, context: { note: 'x'.repeat(17000) } })).status, 400, 'deal state over 16 KB');
    assert.equal((await r.read({ text: SAID, context: { note: 'x'.repeat(210000) } })).status, 413);
    assert.equal((await r.read({ text: SAID, lang: 'auto' })).status, 200, 'auto is no language');
    assert.equal(r.up.calls.length, 1);
  } finally { r.close(); }
});

test('limits: per-IP 429 with Retry-After, and upstream 429 as scope upstream; other upstream errors 502', async () => {
  const r = await rig({ readLimit: 2 });
  try {
    assert.equal((await r.read({ text: SAID })).status, 200);
    r.up.fail = () => 429;
    const up = await r.read({ text: SAID });
    assert.equal(up.status, 429);
    assert.deepEqual(await up.json(), { error: 'rate-limited', scope: 'upstream' });
    const ip = await r.read({ text: SAID });
    assert.equal(ip.status, 429);
    assert.ok(Number(ip.headers.get('retry-after')) > 0);
  } finally { r.close(); }
  const s = await rig();
  s.up.fail = () => 500;
  try { assert.equal((await s.read({ text: SAID })).status, 502); } finally { s.close(); }
  const t = await rig();
  t.up.text = 'not json';
  try { assert.equal((await t.read({ text: SAID })).status, 502); } finally { t.close(); }
});

test('logs carry counts and the intent, never the words, names or the key', async () => {
  const r = await rig();
  r.up.fail = (model) => (model === 'gemini-3.5-flash-lite' ? 404 : 0);
  try {
    await r.read({ text: SAID, lang: 'hi', context: CONTEXT });
    const line = r.lines.find((l) => /"path":"\/api\/read"/.test(l));
    assert.match(line, /"intent":"deal"/);
    assert.match(line, /"textChars":\d+/);
    for (const l of r.lines) {
      assert.doesNotMatch(l, /READ-SECRET/);
      assert.doesNotMatch(l, /रमेश|Ramesh|Imran|चावल|कितने/);
    }
  } finally { r.close(); }
});

test('Decisions settle the closed choices: a confident kind wins; a missed bare yes or no becomes confirm or cancel', async () => {
  const { settleWithDecisions, readDecisionRequest } = await import('../server.js');
  const ch = (choice, p = 0.9) => ({ type: 'choice', choice, probabilities: { [choice]: p } });
  const deal = { intent: 'deal', kind: 'credit', whoId: 'c3', newName: null, amount: 500, items: [], lines: [], correct: null, confidence: 0.9 };
  assert.equal(settleWithDecisions(deal, { act: ch('deal'), kind: ch('payment') }).kind, 'payment');
  assert.equal(settleWithDecisions(deal, { act: ch('deal'), kind: ch('payment', 0.5) }).kind, 'credit', 'unsure: the reading stands');
  assert.equal(settleWithDecisions(deal, { kind: ch('none') }).kind, 'credit');
  const none = { intent: 'none', kind: null, whoId: null, newName: null, amount: null, items: [], lines: [], correct: null, confidence: 0.3 };
  assert.equal(settleWithDecisions(none, { act: ch('confirm') }).intent, 'confirm');
  assert.equal(settleWithDecisions(none, { act: ch('cancel') }).intent, 'cancel');
  assert.equal(settleWithDecisions(none, null), none);
  const req = readDecisionRequest({ text: 'imran ne paanch sau diye', context: { state: { open: { who: 'c3' }, asked: { slot: 'amount' } } } });
  assert.equal(req.model, 'gemini-decision-1'); assert.ok(req.questions.act && req.questions.kind);
  assert.match(req.input.text, /asked about: amount/);
});
