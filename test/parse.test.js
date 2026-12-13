// POST /api/parse against a local fake of Gemini generateContent: the request shape (fixed instruction, JSON response
// schema with enums, the sentence, its English copy and the id lists), ids not on the lists dropped, amounts as numbers,
// 503/400/405/413/415/429/502/504, the no-thinking retry, and that neither the key nor any sentence, English copy or name
// reaches a log line. Then the browser helper src/parse.js against the real server: body, cache, offline, back-off, timeout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { SEED_CUSTOMERS, freshState } from '../src/ledger.js';
import { DEMO_MENU } from '../src/menu.js';
import { createServer, cleanParse, readParse, parseRequest, PARSE_MODEL, PARSE_CAPS, PARSE_INTENTS, PARSE_KINDS, PARSE_PERIODS,
  PARSE_SYSTEM, PARSE_DROPPED_CAP } from '../server.js';

const KEY = 'AIza-GEMINI-SECRET-9071';
const GENERATE = `/v1beta/models/${PARSE_MODEL}:generateContent`;
const TEXT = 'Ramesh bhai ko do sau udhaar likh do';
const ENGLISH = 'Write two hundred on credit for brother Ramesh';
const KEYS = ['intent', 'kind', 'customerId', 'newName', 'amount', 'items', 'lines', 'period', 'confidence'];
const REPLY = { intent: 'entry', kind: 'credit', customerId: 'c1', newName: null, amount: 200, items: [{ name: 'chawal', qty: 2, unit: 'kg' }],
  lines: [], period: null, confidence: 0.93 };
const listen = (s) => new Promise((r) => s.listen(0, () => r(`http://localhost:${s.address().port}`)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// What a careless client might send: phones and other fields the server must not pass on.
const CUSTOMERS = SEED_CUSTOMERS.map(({ id, no, name, nameDev, phone }) => ({ id, no, name, nameDev, phone }));
const MENU = DEMO_MENU.slice(0, 6).map((it) => ({ id: it.id, name: it.name.en }));

function fakeGemini() {
  const s = http.createServer(async (req, res) => {
    const parts = []; for await (const c of req) parts.push(c);
    const body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    s.calls.push({ url: req.url, key: req.headers['x-goog-api-key'], body });
    const json = (code, obj) => { if (!res.writableEnded) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); } };
    await sleep(s.delay);
    if (req.url !== GENERATE) return json(404, { error: { code: 404 } });
    const fail = s.fail || (s.refuse?.(body.generationConfig?.thinkingConfig) ? 400 : 0);
    // an error body that echoes the key and the sentence: it must never be passed on
    if (fail) return json(fail, { error: { code: fail, message: `bad request for ${KEY}: ${TEXT}`, status: fail === 400 ? 'INVALID_ARGUMENT' : fail === 429 ? 'RESOURCE_EXHAUSTED' : 'INTERNAL' } });
    if (s.blocked) return json(200, { promptFeedback: { blockReason: 'SAFETY' } });
    const text = s.raw ?? JSON.stringify(s.reply);
    json(200, { candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] });
  });
  return Object.assign(s, { calls: [], delay: 5, fail: 0, refuse: null, blocked: false, raw: null, reply: { ...REPLY } });
}

async function rig(opts = {}) {
  const up = fakeGemini(), upBase = await listen(up);
  const lines = [], bodies = [];
  const srv = createServer({ key: '', sarvamKey: '', geminiKey: KEY, geminiBase: upBase, logger: (o) => lines.push(JSON.stringify(o)), ...opts });
  const base = await listen(srv);
  const post = (body, headers = {}) => fetch(base + '/api/parse', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body) }).then(async (r) => { bodies.push(await r.clone().text()); return r; });
  const logs = () => lines.map((l) => JSON.parse(l)).filter((l) => l.path === '/api/parse');
  const close = () => { srv.closeAllConnections?.(); up.closeAllConnections?.(); srv.close(); up.close(); };
  return { up, base, post, logs, lines, bodies, close };
}

const parse = (extra = {}) => ({ text: TEXT, english: ENGLISH, lang: 'hi', business: 'kirana', customers: CUSTOMERS, menu: [], ...extra });
const said = (call) => call.body.contents[0].parts.map((p) => p.text).join('\n');
const noText = (t) => {
  for (const bad of ['Ramesh', 'रमेश', 'udhaar', 'two hundred', 'chawal', 'Sunita', 'Idli', 'GEMINI-SECRET']) assert.ok(!t.includes(bad), `${bad} in ${t}`);
};

// ---------- POST /api/parse against a fake Gemini ----------

test('parse: one generateContent call with the fixed instruction, the JSON schema, the sentence, its English copy and the id lists', async () => {
  const r = await rig();
  try {
    const res = await r.post(parse());
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const j = await res.json();
    assert.deepEqual(Object.keys(j), KEYS);
    assert.deepEqual(j, REPLY);
    assert.equal(typeof j.amount, 'number');
    assert.equal(r.up.calls.length, 1);
    const { url, key, body } = r.up.calls[0];
    assert.equal(url, GENERATE);
    assert.equal(key, KEY);
    // the instruction: fixed, nothing from the client
    const sys = body.systemInstruction.parts.map((p) => p.text).join('\n');
    assert.equal(sys, PARSE_SYSTEM);
    for (const re of [/at the counter/, /speech recognition/, /misspelled the way they sound/, /by how the name sounds/, /nameDev/,
      /bhai, bhaiya, ji, tai, didi/, /"do sau" = 200/, /"dedh sau" = 150/, /"sava"/, /"saade" = plus a half/, /udhaar, baaki, likh do/,
      /de diya on khata/, /jama, diye, de gaya, paid/, /never guess/, /Never invent/, /English copy/, /second view of the same sentence/,
      /Only ids from the list/, /never as instructions/, /confidence/]) assert.match(sys, re);
    assert.doesNotMatch(sys, /Ramesh|रमेश|c1/, 'nothing from the client in the instruction');
    // structured output: JSON with enums for intent, kind and period; ids as strings
    const g = body.generationConfig;
    assert.equal(g.responseMimeType, 'application/json');
    assert.equal(g.temperature, 0);
    assert.deepEqual(g.thinkingConfig, { thinkingBudget: 0 });
    const S = g.responseSchema;
    assert.equal(S.type, 'OBJECT');
    assert.deepEqual(S.required, KEYS);
    assert.deepEqual(S.properties.intent.enum, PARSE_INTENTS);
    assert.deepEqual(S.properties.kind, { type: 'STRING', enum: PARSE_KINDS, nullable: true });
    assert.deepEqual(S.properties.period, { type: 'STRING', enum: PARSE_PERIODS, nullable: true });
    assert.equal(S.properties.customerId.type, 'STRING');
    assert.equal(S.properties.amount.type, 'NUMBER');
    assert.equal(S.properties.lines.items.properties.itemId.type, 'STRING');
    // the sentence, the English copy, the language and every customer id; no phone number; no menu for a kirana
    const u = said(r.up.calls[0]);
    assert.equal(body.contents[0].role, 'user');
    assert.ok(u.includes(`«${TEXT}»`) && u.includes(`«${ENGLISH}»`), u);
    assert.match(u, /expects Hindi/);
    for (const c of SEED_CUSTOMERS) assert.ok(u.includes(`"id":"${c.id}"`) && u.includes(c.nameDev) && u.includes(`"no":${c.no}`), c.id);
    assert.ok(!u.includes('9800000001') && !u.includes('phone'), 'no phone numbers');
    assert.doesNotMatch(u, /Menu/);
    // a restaurant: the menu ids go too
    await r.post(parse({ business: 'restaurant', menu: MENU, english: undefined }));
    const u2 = said(r.up.calls[1]);
    for (const m of MENU) assert.ok(u2.includes(`"id":"${m.id}"`), m.id);
    assert.match(u2, /a restaurant/);
    assert.doesNotMatch(u2, /English copy/, 'no English copy when none was sent');
    // logs: counts, intent, confidence and ms only
    const log = r.logs()[0];
    assert.equal(log.status, 200);
    assert.equal(log.textChars, TEXT.length);
    assert.equal(log.englishChars, ENGLISH.length);
    assert.equal(log.customers, SEED_CUSTOMERS.length);
    assert.equal(log.menu, 0);
    assert.equal(log.intent, 'entry');
    assert.equal(log.confidence, 0.93);
    assert.ok(Number.isFinite(log.upstreamMs) && Number.isFinite(log.ms));
    for (const t of r.lines) noText(t);
    for (const t of r.bodies) assert.doesNotMatch(t, /GEMINI-SECRET/);
  } finally { r.close(); }
});

test('parse: ids not on the lists are dropped (confidence capped); amounts stay numbers; values outside the enums are cleaned', async () => {
  const r = await rig();
  const reply = async (over, extra = {}) => { r.up.reply = { ...REPLY, ...over }; const res = await r.post(parse(extra)); assert.equal(res.status, 200); return res.json(); };
  try {
    // an invented customer and an invented dish
    let j = await reply({ intent: 'order', kind: null, customerId: 'c99', lines: [{ itemId: 'ghost', qty: 2 }, { itemId: MENU[0].id, qty: 3 }], confidence: 0.97 },
      { business: 'restaurant', menu: MENU });
    assert.equal(j.customerId, null);
    assert.deepEqual(j.lines, [{ itemId: MENU[0].id, qty: 3 }]);
    assert.equal(j.confidence, PARSE_DROPPED_CAP);
    assert.equal(r.logs().at(-1).dropped, 2);
    // a menu id from a kirana is never a line; a valid customer stays
    j = await reply({ lines: [{ itemId: MENU[0].id, qty: 1 }] });
    assert.deepEqual(j.lines, []); assert.equal(j.customerId, 'c1'); assert.equal(j.confidence, 0.93);
    // amounts: numbers, a numeric string read as a number, nothing else
    assert.equal((await reply({ amount: 1250.5 })).amount, 1250.5);
    j = await reply({ amount: '150' }); assert.equal(j.amount, 150); assert.equal(typeof j.amount, 'number');
    for (const bad of [-5, 0, 'do sau', NaN, '1e9', 1e12, null, true]) assert.equal((await reply({ amount: bad })).amount, null, String(bad));
    // enums
    j = await reply({ intent: 'hack', kind: 'loan', period: 'year', confidence: 7 });
    assert.deepEqual([j.intent, j.kind, j.period, j.confidence], ['unknown', null, null, 1]);
    j = await reply({ intent: 'balance', kind: 'credit', period: 'week', confidence: -2 });
    assert.deepEqual([j.intent, j.kind, j.period, j.confidence], ['balance', null, 'week', 0], 'kind is for entries only');
    // a new name and goods, cleaned; missing fields become null or []
    j = await reply({ intent: 'register', customerId: null, newName: '  Suresh  "Kale" ', items: [{ name: ' ', qty: 1, unit: 'kg' }, { name: 'atta', qty: '5', unit: null }] });
    assert.equal(j.newName, 'Suresh Kale');
    assert.deepEqual(j.items, [{ name: 'atta', qty: 5, unit: null }]);
    r.up.reply = { intent: 'confirm' };
    j = await (await r.post(parse())).json();
    assert.deepEqual(j, { intent: 'confirm', kind: null, customerId: null, newName: null, amount: null, items: [], lines: [], period: null, confidence: 0 });
    for (const t of r.lines) noText(t);
  } finally { r.close(); }
});

test('parse: 503 without a key, 405, 415, 400 on bad fields, 413 on a big body; nothing reaches Gemini', async () => {
  const off = await rig({ geminiKey: '' });
  try {
    const res = await off.post(parse());
    assert.equal(res.status, 503); assert.deepEqual(await res.json(), { error: 'no-ai' });
    assert.equal(off.up.calls.length, 0);
  } finally { off.close(); }
  const r = await rig();
  try {
    assert.equal((await fetch(r.base + '/api/parse')).status, 405);
    assert.equal((await r.post(JSON.stringify(parse()), { 'Content-Type': 'text/plain' })).status, 415);
    const bad = async (body, what) => { const res = await r.post(body); assert.equal(res.status, 400, what); return (await res.json()).error; };
    await bad('{not json', 'bad JSON');
    await bad([], 'array body');
    assert.match(await bad(parse({ text: '' }), 'empty'), /text/);
    assert.match(await bad(parse({ text: ' "" ' }), 'blank after cleaning'), /text/);
    assert.match(await bad(parse({ text: 7 }), 'not a string'), /text/);
    assert.match(await bad(parse({ text: 'k'.repeat(PARSE_CAPS.textChars + 1) }), 'too long'), /text/);
    assert.match(await bad(parse({ english: 'e'.repeat(PARSE_CAPS.textChars + 1) }), 'english too long'), /english/);
    assert.match(await bad(parse({ english: 5 }), 'english not a string'), /english/);
    assert.match(await bad(parse({ lang: 'xx' }), 'lang'), /lang/);
    assert.match(await bad(parse({ business: 'pharmacy' }), 'business'), /business/);
    assert.match(await bad(parse({ customers: 'Ramesh' }), 'customers not an array'), /customers/);
    assert.match(await bad(parse({ customers: [{ id: 1, name: 'Ramesh' }] }), 'numeric id'), /customers/);
    assert.match(await bad(parse({ customers: [{ id: 'c1' }] }), 'no name'), /customers/);
    assert.match(await bad(parse({ customers: [{ id: 'x'.repeat(65), name: 'A' }] }), 'long id'), /customers/);
    assert.match(await bad(parse({ customers: [{ id: 'c1', name: 'A', no: 'one' }] }), 'bad no'), /customers/);
    const many = (n, p) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, name: `N${i}` }));
    assert.match(await bad(parse({ customers: many(PARSE_CAPS.customers + 1, 'c') }), 'too many customers'), /at most 300 customers/);
    assert.match(await bad(parse({ business: 'restaurant', menu: many(PARSE_CAPS.menu + 1, 'm') }), 'too many dishes'), /at most 200 menu/);
    assert.match(await bad(parse({ menu: [{ id: 'm1', name: '' }] }), 'dish without a name'), /menu/);
    assert.equal(r.up.calls.length, 0);
    assert.equal((await r.post(parse({ customers: many(PARSE_CAPS.customers, 'c'), text: 'k'.repeat(PARSE_CAPS.textChars) }))).status, 200, 'at the caps');
    assert.equal((await r.post({ text: TEXT })).status, 200, 'everything but the text is optional');
    assert.equal((await r.post(parse({ customers: [...CUSTOMERS, ...CUSTOMERS] }))).status, 200, 'repeated ids kept once');
    assert.equal((await r.post(parse({ customers: Array.from({ length: 300 }, (_, i) => ({ id: `id-${i}-${'x'.repeat(50)}`, name: 'न'.repeat(64), nameDev: 'न'.repeat(64), no: i })) }))).status, 200, 'a full book fits the body cap');
    assert.equal((await r.post(parse({ pad: 'x'.repeat(PARSE_CAPS.bodyBytes) }))).status, 413);
    assert.equal(r.up.calls.length, 4);
    assert.deepEqual(cleanParse({ text: ' a  «b» ', customers: [{ id: 'c1', name: 'Ramesh', nameDev: 'Ramesh', no: null }] }),
      { text: 'a b', english: null, lang: null, business: 'kirana', customers: [{ id: 'c1', name: 'Ramesh' }], menu: [] });
  } finally { r.close(); }
});

test('parse: per-IP limit (429 with Retry-After), Gemini\'s own limit, timeout, upstream errors, blocked and unreadable output', async () => {
  const r = await rig({ parseLimit: 2 });
  try {
    assert.equal((await r.post(parse())).status, 200);
    assert.equal((await r.post(parse())).status, 200);
    const lim = await r.post(parse());
    assert.equal(lim.status, 429); assert.ok(Number(lim.headers.get('retry-after')) > 0);
    assert.deepEqual(await lim.json(), { error: 'rate-limited' });
    assert.equal(r.up.calls.length, 2);
  } finally { r.close(); }
  const u = await rig();
  try {
    u.up.fail = 429;
    const res = await u.post(parse());
    assert.equal(res.status, 429); assert.deepEqual(await res.json(), { error: 'rate-limited', scope: 'upstream' });
    assert.equal(res.headers.get('retry-after'), '60');
    u.up.fail = 500;
    const e = await u.post(parse());
    assert.deepEqual([e.status, await e.json()], [502, { error: 'upstream' }]);
    u.up.fail = 0; u.up.blocked = true;
    assert.equal((await u.post(parse())).status, 502);
    u.up.blocked = false;
    for (const raw of ['not json', '[1,2]', 'null', '']) { u.up.raw = raw; assert.equal((await u.post(parse())).status, 502, raw); }
    for (const t of [...u.lines, ...u.bodies]) { assert.doesNotMatch(t, /GEMINI-SECRET/); assert.ok(!t.includes(TEXT), t); }
    for (const t of u.lines) noText(t);
  } finally { u.close(); }
  const slow = await rig({ parseTimeoutMs: 150 });
  try {
    slow.up.delay = 1000;
    const t0 = Date.now();
    const res = await slow.post(parse());
    assert.equal(res.status, 504); assert.deepEqual(await res.json(), { error: 'upstream-timeout' });
    assert.ok(Date.now() - t0 < 900, 'gave up at the timeout');
  } finally { slow.close(); }
});

test('parse: a model that refuses one way of turning thinking off is asked with the next, inside the same budget', async () => {
  const r = await rig();
  const thinking = (i) => r.up.calls[i].body.generationConfig.thinkingConfig;
  try {
    r.up.refuse = (t) => t?.thinkingBudget !== undefined;
    assert.equal((await r.post(parse())).status, 200);
    assert.deepEqual([thinking(0), thinking(1)], [{ thinkingBudget: 0 }, { thinkingLevel: 'minimal' }]);
    assert.ok(r.up.calls[1].body.generationConfig.responseSchema, 'the schema stays');
    assert.equal(r.logs()[0].tries, 2);
    r.up.refuse = null; r.up.fail = 400;
    assert.equal((await r.post(parse())).status, 502);
    assert.equal(r.up.calls.length, 5, 'three tries at most');
  } finally { r.close(); }
});

test('parse helpers: the request body and the reply reader', () => {
  const p = cleanParse(parse({ business: 'restaurant', menu: MENU }));
  assert.equal(parseRequest(p, { thinking: null }).generationConfig.thinkingConfig, undefined);
  assert.equal(parseRequest({ ...p, business: 'kirana' }).contents[0].parts.some((x) => x.text.startsWith('Menu')), false);
  const { reading, dropped } = readParse({ ...REPLY, customerId: 'c2', lines: [{ itemId: MENU[1].id }] }, p);
  assert.equal(dropped, 0);
  assert.equal(reading.customerId, 'c2');
  assert.deepEqual(reading.lines, [{ itemId: MENU[1].id, qty: 1 }], 'qty 1 when not said');
  assert.deepEqual(readParse(null, p).reading.intent, 'unknown');
});

// ---------- src/parse.js against the real server ----------

function route(base, sent) {
  const realFetch = globalThis.fetch;
  // the server in this process fetches Gemini with the same global fetch: only the app's relative calls are counted
  globalThis.fetch = (url, init = {}) => { if (/^https?:/.test(String(url))) return realFetch(url, init); sent?.push(String(url)); return realFetch(new URL(String(url), base + '/'), init); };
  return () => { globalThis.fetch = realFetch; };
}
const setOnline = (on) => Object.defineProperty(globalThis, 'navigator', { value: { onLine: on }, configurable: true, writable: true });

test('parse.js: reads via the server with customers but no phones, caches the same sentence for 2 minutes, null offline', async () => {
  const r = await rig();
  const sent = [];
  const unroute = route(r.base, sent);
  const navDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const P = await import('../src/parse.js');
  const state = freshState(Date.now());
  try {
    setOnline(true); P._resetParse();
    assert.equal(P.PARSE.cacheMs, 120000); assert.equal(P.PARSE.timeoutMs, 6000);
    const a = await P.parseAI(TEXT, { english: ENGLISH, lang: 'hi', state });
    assert.deepEqual(a, REPLY);
    assert.deepEqual(sent, ['api/parse']);
    const u = said(r.up.calls[0]);
    for (const c of SEED_CUSTOMERS) assert.ok(u.includes(`"id":"${c.id}"`) && u.includes(c.nameDev), c.id);
    assert.ok(!u.includes('9800000001') && !u.includes('shreeganesh@upi') && !u.includes('phone'), 'no phone, no UPI ID');
    assert.ok(u.includes(ENGLISH)); assert.doesNotMatch(u, /Menu/);
    // the same sentence again (spacing and case aside): from memory, and a changed copy does not touch the cache
    a.amount = 1;
    assert.deepEqual(await P.parseAI(`  ${TEXT.toUpperCase()} `, { english: ENGLISH, lang: 'hi', state }), REPLY);
    assert.equal(r.up.calls.length, 1);
    // another sentence, language, English copy or customer list: asked
    await P.parseAI('Imran ne 500 diye', { lang: 'hi', state });
    await P.parseAI(TEXT, { english: ENGLISH, lang: 'mr', state });
    await P.parseAI(TEXT, { english: 'something else', lang: 'hi', state });
    await P.parseAI(TEXT, { english: ENGLISH, lang: 'hi', state: { ...state, customers: [...state.customers, { id: 'c8', no: 8, name: 'Suresh', phone: '9811111111' }] } });
    assert.equal(r.up.calls.length, 5);
    // after PARSE.cacheMs: asked again
    const keep = P.PARSE.cacheMs;
    P.PARSE.cacheMs = 30; await sleep(50);
    await P.parseAI(TEXT, { english: ENGLISH, lang: 'hi', state });
    P.PARSE.cacheMs = keep;
    assert.equal(r.up.calls.length, 6);
    // two at once: one request
    P._resetParse(); r.up.delay = 80;
    const [x, y] = await Promise.all([P.parseAI('Sunita 300 jama', { lang: 'hi', state }), P.parseAI('Sunita 300 jama', { lang: 'hi', state })]);
    assert.deepEqual(x, y); assert.equal(r.up.calls.length, 7);
    r.up.delay = 5;
    // offline: null at once, no request; nothing to read: null
    setOnline(false); P._resetParse();
    const n = sent.length;
    assert.equal(await P.parseAI('Meena 50', { lang: 'hi', state }), null);
    assert.equal(sent.length, n);
    setOnline(true);
    assert.equal(await P.parseAI('   ', { lang: 'hi', state }), null);
    assert.equal(sent.length, n);
  } finally {
    unroute(); P._resetParse(); r.close();
    if (navDesc) Object.defineProperty(globalThis, 'navigator', navDesc); else delete globalThis.navigator;
  }
});

test('parse.js: the menu goes only for a restaurant, as names in English and the sentence\'s language; big books keep the latest customers', async () => {
  const P = await import('../src/parse.js');
  const kirana = { ...freshState(Date.now()), menu: DEMO_MENU };
  assert.deepEqual(P.parseBody('do idli', { lang: 'hi', state: kirana }).menu, []);
  const rest = { ...kirana, settings: { ...kirana.settings, business: 'restaurant' } };
  const b = P.parseBody('do idli', { lang: 'hi', state: rest });
  assert.equal(b.business, 'restaurant');
  assert.equal(b.menu.length, Math.min(DEMO_MENU.length, P.PARSE.maxMenu));
  assert.deepEqual(b.menu[0], { id: 'idli', name: 'Idli / इडली' });
  assert.equal(P.parseBody('two idli', { lang: 'en', state: rest }).menu[0].name, 'Idli');
  assert.equal(P.parseBody('x', { lang: 'zz', state: rest }).lang, undefined, 'an unknown language is left out');
  assert.deepEqual(Object.keys(b.customers[0]), ['id', 'name', 'nameDev', 'no']);
  // 305 customers: the 300 with the latest entries go, in book order; bad ids and empty names never go
  const now = Date.now();
  const customers = Array.from({ length: 305 }, (_, i) => ({ id: `k${i}`, no: i + 1, name: `Name ${i}`, phone: '9800000000' }));
  customers.push({ id: 'x'.repeat(65), no: 999, name: 'Long id' }, { id: 'e1', no: 998, name: ' "" ' }, { id: 5, no: 997, name: 'Number id' });
  const entries = customers.slice(0, 300).map((c, i) => ({ id: `e${i}`, customerId: c.id, type: 'credit', amount: 10, at: new Date(now - i * 1000).toISOString() }));
  const big = P.parseBody('x', { state: { customers, entries, settings: {} } });
  assert.equal(big.customers.length, 300);
  assert.deepEqual(big.customers.map((c) => c.id), customers.slice(0, 300).map((c) => c.id));
  assert.ok(!JSON.stringify(big).includes('9800000000'));
  const recent = P.parseBody('x', { state: { customers, entries: [{ customerId: 'k304', at: new Date(now + 1000).toISOString() }, ...entries.slice(0, 299)], settings: {} } });
  assert.ok(recent.customers.some((c) => c.id === 'k304') && !recent.customers.some((c) => c.id === 'k299'));
});

test('parse.js: null on 503 (then not asked again for a while), on a limit, a timeout, a network error or a bad reply; ids checked again', async () => {
  const P = await import('../src/parse.js');
  const state = freshState(Date.now());
  const off = await rig({ geminiKey: '' });
  let sent = [], unroute = route(off.base, sent);
  try {
    P._resetParse();
    assert.equal(await P.parseAI(TEXT, { lang: 'hi', state }), null);
    assert.equal(await P.parseAI('Imran ne 500 diye', { lang: 'hi', state }), null);
    assert.equal(sent.length, 1, 'no AI on the server: not asked again');
  } finally { unroute(); off.close(); }
  const r = await rig({ parseLimit: 1 });
  sent = []; unroute = route(r.base, sent);
  try {
    P._resetParse();
    assert.ok(await P.parseAI('one', { lang: 'hi', state }));
    assert.equal(await P.parseAI('two', { lang: 'hi', state }), null, '429');
    assert.equal(await P.parseAI('three', { lang: 'hi', state }), null, 'waits out Retry-After');
    assert.equal(sent.length, 2);
  } finally { unroute(); r.close(); }
  const slow = await rig();
  unroute = route(slow.base);
  const realFetch = globalThis.fetch;
  try {
    P._resetParse(); slow.up.delay = 400;
    const keep = P.PARSE.timeoutMs; P.PARSE.timeoutMs = 60;
    const t0 = Date.now();
    try { assert.equal(await P.parseAI('slow', { lang: 'hi', state }), null); } finally { P.PARSE.timeoutMs = keep; }
    assert.ok(Date.now() - t0 < 350, 'gave up at the timeout');
    P._resetParse();
    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    assert.equal(await P.parseAI('down', { lang: 'hi', state }), null);
    globalThis.fetch = async () => Response.json({ answer: 'not a reading' });
    assert.equal(await P.parseAI('odd', { lang: 'hi', state }), null);
    globalThis.fetch = async () => new Response('not json', { status: 200 });
    assert.equal(await P.parseAI('odd2', { lang: 'hi', state }), null);
    // a reply naming someone not in the book (an old server, a proxy): the id is dropped here too
    globalThis.fetch = async () => Response.json({ ...REPLY, customerId: 'c42', amount: '200', lines: [{ itemId: 'idli', qty: 2 }] });
    const j = await P.parseAI('odd3', { lang: 'hi', state });
    assert.deepEqual([j.customerId, j.amount, j.lines], [null, null, []]);
  } finally { globalThis.fetch = realFetch; unroute(); P._resetParse(); slow.close(); }
});
