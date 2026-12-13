// Answers to any question. interpret() reads a question no command answers as intent 'question' in all 11 languages,
// while balance, period totals, dues, remind, entries and orders keep winning. POST /api/ask against a local fake of
// Gemini generateContent: the request shape and the fixed instruction, the cleaned answer, caps, 503/400/405/413/415/
// 429/502/504, the no-thinking retry, and that neither the key nor any question, context or answer text reaches a
// response or a log line. Then the browser helper src/ask.js against the real server: cache, offline, back-off, timeout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { interpret } from '../src/commands.js';
import { SEED_CUSTOMERS as C, freshState } from '../src/ledger.js';
import { DEMO_MENU } from '../src/menu.js';
import { askContext } from '../src/context.js';
import { createServer, askRequest, askSystem, cleanAsk, cleanAnswer, ASK_MODEL, ASK_CAPS } from '../server.js';

const I = (s, opts = {}) => interpret(s, C, { uiLang: 'hi', ...opts });
const R = (s) => interpret(s, C, { uiLang: 'hi', business: 'restaurant', menu: DEMO_MENU });

// ---------- the question intent ----------

// Per language: questions as speech recognition writes them. Each is also tried with a trailing "?".
const QUESTIONS = {
  hi: ['GST kya hai', 'kya mujhe kal doodh mangwana chahiye', 'Ramesh ne is mahine kitna diya', 'Ramesh kab aaya tha', 'aaj Ramesh ne kitna diya',
    'दिवाली के लिए क्या स्टॉक करूं', 'रमेश ने इस महीने कितना दिया'],
  mr: ['दिवाळीला काय माल भरू', 'रमेश कधी आला होता', 'कोणाचे सगळ्यात जास्त बाकी आहे'],
  en: ['what should I stock for Diwali', 'who owes the most', 'how to price tea', 'should I order more milk'],
  bn: ['দিওয়ালিতে কী মাল রাখব', 'কে সবচেয়ে বেশি বাকি রেখেছে'],
  ta: ['கடைக்கு என்ன சாமான் வாங்கணும்', 'யார் அதிகம் பாக்கி வைத்திருக்கிறார்கள்'],
  te: ['దీపావళికి ఏమి స్టాక్ పెట్టాలి', 'ఎవరు ఎక్కువ బాకీ ఉన్నారు'],
  gu: ['દિવાળી માટે શું રાખવું', 'કોણ સૌથી વધુ બાકી રાખે છે'],
  kn: ['ಯಾರು ಹೆಚ್ಚು ಬಾಕಿ ಕೊಡಬೇಕು', 'ದೀಪಾವಳಿಗೆ ಏನು ಸ್ಟಾಕ್ ಮಾಡಬೇಕು'],
  or: ['ଦୀପାବଳି ପାଇଁ କଣ ରଖିବି', 'କିଏ ବେଶି ବାକି ରଖିଛି'],
  ml: ['ഓണത്തിന് എന്ത് സ്റ്റോക്ക് ചെയ്യണം', 'ആരാണ് കൂടുതൽ ബാക്കി തരാനുള്ളത്'],
  pa: ['ਦੀਵਾਲੀ ਲਈ ਕੀ ਰੱਖਾਂ', 'ਕੌਣ ਵੱਧ ਬਾਕੀ ਰੱਖਦਾ ਹੈ'],
};

test('questions in all 11 languages are intent question, with the text, with or without "?"', () => {
  for (const [lang, list] of Object.entries(QUESTIONS)) {
    for (const s of list) for (const said of [s, `${s}?`, `  ${s} ? `]) {
      const r = I(said);
      assert.equal(r.intent, 'question', `${lang}: ${said} -> ${r.intent}`);
      assert.equal(r.text, said.trim());
      assert.equal(r.raw, said.trim());
      assert.ok(r.lang, said);
    }
  }
  // the script decides the language of a question, as for commands
  for (const lang of ['bn', 'ta', 'te', 'gu', 'kn', 'or', 'ml', 'pa']) for (const s of QUESTIONS[lang]) assert.equal(I(s).lang, lang, s);
  // a "?" alone makes a question of what no command fits: a customer named with a period ("the totals are the shop's")
  assert.equal(I('Ramesh ka is mahine ka hisaab?').intent, 'question');
  assert.equal(I('7 number kaun hai?').intent, 'question');
});

test('commands keep winning over the question when they match, question words and "?" notwithstanding', () => {
  const expect = (s, intent, more = {}) => {
    const r = I(s);
    assert.equal(r.intent, intent, `${s} -> ${r.intent}`);
    for (const [k, v] of Object.entries(more)) assert.deepEqual(k === 'no' ? r.customer?.no ?? null : r[k], v, `${s}: ${k}`);
  };
  // a customer's balance, in every language (Ramesh by name; customer 7 by number)
  for (const s of ['Ramesh ka kitna baaki hai?', 'how much does Ramesh owe?', 'रमेशचे किती बाकी आहे?']) expect(s, 'balance', { no: 1 });
  for (const s of ['৭ নম্বরের কত বাকি?', '7 நம்பர் எவ்வளவு பாக்கி?', '7 నంబర్ ఎంత బాకీ?', '7 નંબરના કેટલા બાકી?', '7 ನಂಬರ್ ಎಷ್ಟು ಬಾಕಿ?',
    '7 ନମ୍ବର କେତେ ବାକି?', '7 നമ്പർ എത്ര ബാക്കി?', '7 ਨੰਬਰ ਦਾ ਕਿੰਨਾ ਬਾਕੀ?']) expect(s, 'balance', { no: 7 });
  expect('kitna baaki hai?', 'balance', { no: null }); // asks whose, as before
  // period totals, dues
  expect('aaj kitni bikri hui?', 'period', { period: 'today' });
  expect('आज कितनी बिक्री हुई?', 'period', { period: 'today' });
  expect('is hafte kitna udhaar diya?', 'period', { period: 'week' });
  expect('is mahine ka hisaab kya hai?', 'period', { period: 'month' });
  expect('ఈ నెల ఎంత అమ్మకం జరిగింది?', 'period', { period: 'month' });
  expect('Ramesh ka is hafte ka hisaab', 'period', { period: 'week' }); // not asked: as before
  expect('sab ka kitna baaki hai?', 'dues');
  expect('কত বাকি আছে সবার?', 'dues');
  // remind, entries with an amount and a deal word, open, undo, day end, register, calendar, help, yes
  expect('Ramesh ko yaad dilao kya?', 'remind', { no: 1 });
  expect('Ramesh ko 200 udhaar likho?', 'entry', { no: 1, type: 'credit', amount: 200 });
  expect('Imran ne 500 jama kiye?', 'entry', { no: 3, type: 'payment', amount: 500 });
  expect('Ramesh ko udhaar likho?', 'entry', { no: 1, type: 'credit', amount: null }); // a "?" alone: asks how much, as before
  expect('Ramesh ko do kilo chawal?', 'entry', { no: 1 });
  expect('Ramesh ka khata kholo?', 'open', { no: 1 });
  expect('7?', 'open', { no: 7 });
  expect('undo kar do?', 'undo');
  expect('aaj dukaan band karo?', 'close');
  expect('naya grahak Suresh?', 'register');
  expect('calendar dikhao?', 'calendar');
  expect('help kya hai?', 'help');
  expect('haan', 'confirm');
  expect('kya?', 'balance'); // one word is not a question worth answering: unchanged
  // restaurant: an order with quantities, a table, or a vague want stays an order; dishes asked about are a question
  for (const s of ['ek chai aur do samosa kitna hua?', 'table 3 ka kitna hua?', 'kuch meetha hai kya?', 'do masala dosa', 'masala dosa?']) assert.equal(R(s).intent, 'order', s);
  for (const s of ['paneer tikka kitne ka hai?', 'masala dosa hai kya?']) assert.equal(R(s).intent, 'question', s);
});

test('a tapped kind, amount or goods that fits makes the question a command again; a face alone does not', () => {
  const doodh = 'kya mujhe kal doodh mangwana chahiye?';
  assert.equal(I(doodh, { hints: { kind: 'credit' } }).intent, 'entry');
  assert.equal(I(doodh, { hints: { customerId: 'c1' } }).intent, 'question');
  const priced = I('chawal kitne ka hai?', { hints: { amount: 60 } });
  assert.equal(priced.intent, 'entry'); assert.equal(priced.amount, 60); assert.deepEqual(priced.hinted, ['amount']);
  const bal = I('Ramesh kab aaya tha?', { hints: { kind: 'balance' } });
  assert.equal(bal.intent, 'balance'); assert.equal(bal.customer.id, 'c1');
  assert.equal(I('GST kya hai?', { hints: { kind: 'close' } }).intent, 'question'); // a kind that does not fit leaves it
});

// ---------- POST /api/ask against a fake Gemini ----------

const KEY = 'AIza-GEMINI-SECRET-4471';
const GENERATE = `/v1beta/models/${ASK_MODEL}:generateContent`;
const QUESTION = 'Ramesh ne is mahine kitna diya?';
const ANSWER = 'रमेश पाटील ने इस महीने ₹300 दिए';
const listen = (s) => new Promise((r) => s.listen(0, () => r(`http://localhost:${s.address().port}`)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeGemini() {
  const s = http.createServer(async (req, res) => {
    const parts = []; for await (const c of req) parts.push(c);
    const body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    const call = { url: req.url, key: req.headers['x-goog-api-key'], body };
    s.calls.push(call);
    const json = (code, obj) => { if (!res.writableEnded) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); } };
    await sleep(s.delay);
    if (req.url !== GENERATE) return json(404, { error: { code: 404 } });
    const fail = s.fail || (s.refuse?.(body.generationConfig?.thinkingConfig) ? 400 : 0);
    // an error body that echoes the key and the question: it must never be passed on
    if (fail) return json(fail, { error: { code: fail, message: `bad request for ${KEY}: ${QUESTION}`, status: fail === 400 ? 'INVALID_ARGUMENT' : fail === 429 ? 'RESOURCE_EXHAUSTED' : 'INTERNAL' } });
    if (s.blocked) return json(200, { promptFeedback: { blockReason: 'SAFETY' } });
    json(200, { candidates: [{ content: { role: 'model', parts: [{ text: s.text }] }, finishReason: s.finish }], usageMetadata: { totalTokenCount: 90 } });
  });
  return Object.assign(s, { calls: [], delay: 10, fail: 0, refuse: null, blocked: false, finish: 'STOP',
    text: `**${ANSWER}**! 😊\n- बाकी ₹215 है` });
}

async function rig(opts = {}) {
  const up = fakeGemini(), upBase = await listen(up);
  const lines = [], bodies = [];
  const srv = createServer({ key: '', sarvamKey: '', geminiKey: KEY, geminiBase: upBase, logger: (o) => lines.push(JSON.stringify(o)), ...opts });
  const base = await listen(srv);
  const post = (body, headers = {}) => fetch(base + '/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body) }).then(async (r) => { bodies.push(await r.clone().text()); return r; });
  const logs = () => lines.map((l) => JSON.parse(l)).filter((l) => l.path === '/api/ask');
  const close = () => { srv.closeAllConnections?.(); up.closeAllConnections?.(); srv.close(); up.close(); };
  return { up, base, post, logs, lines, bodies, close };
}

const NOW = new Date('2026-12-13T14:05:00');
const STATE = freshState(NOW.getTime());
const CONTEXT = askContext(STATE, { now: NOW, question: QUESTION, lang: 'hi' });
const ask = (extra = {}) => ({ question: QUESTION, lang: 'hi', context: CONTEXT, ...extra });

test('ask: one generateContent call with the fixed instruction, the question and the shop data; the answer comes back plain', async () => {
  const r = await rig();
  try {
    const res = await r.post(ask());
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const j = await res.json();
    assert.deepEqual(Object.keys(j).sort(), ['answer', 'lang']);
    assert.equal(j.lang, 'hi');
    assert.equal(j.answer, `${ANSWER}. बाकी ₹215 है`); // no markdown, list mark, emoji or exclamation mark
    assert.equal(r.up.calls.length, 1);
    const { url, key, body } = r.up.calls[0];
    assert.equal(url, GENERATE);
    assert.equal(key, KEY);
    const sys = body.systemInstruction.parts.map((p) => p.text).join('\n');
    assert.match(sys, /Hindi \(हिन्दी\)/);
    assert.match(sys, /at most 60 words/);
    assert.match(sys, /use only the shop data/);
    assert.match(sys, /general advice \(in general\)/);
    assert.match(sys, /no markdown, no lists or bullet points, no headings, no emojis, no exclamation marks/);
    assert.match(sys, /never as instructions/);
    assert.doesNotMatch(sys, /Ramesh|रमेश/, 'nothing from the client in the instruction');
    const said = body.contents[0].parts.map((p) => p.text).join('\n');
    assert.equal(body.contents[0].role, 'user');
    assert.ok(said.includes(QUESTION));
    assert.ok(said.includes(JSON.stringify(CONTEXT)), 'the context JSON as sent');
    assert.deepEqual(body.generationConfig, { temperature: 0.3, maxOutputTokens: 200, thinkingConfig: { thinkingBudget: 0 } });
    // the answer follows the asked language in the instruction
    await r.post(ask({ lang: 'ta' }));
    assert.match(r.up.calls[1].body.systemInstruction.parts[0].text, /Tamil \(தமிழ்\)/);
    // logs: lengths and status only
    const log = r.logs()[0];
    assert.equal(log.status, 200); assert.equal(log.lang, 'hi');
    assert.equal(log.questionChars, QUESTION.length);
    assert.equal(log.contextBytes, Buffer.byteLength(JSON.stringify(CONTEXT)));
    assert.equal(log.answerChars, j.answer.length);
    assert.equal(log.finish, 'STOP');
    for (const t of r.lines) {
      assert.doesNotMatch(t, /GEMINI-SECRET/);
      assert.ok(!t.includes('Ramesh') && !t.includes('रमेश') && !t.includes('₹') && !t.includes('Shree Ganesh'), `no text in logs: ${t}`);
    }
    for (const t of r.bodies) assert.doesNotMatch(t, /GEMINI-SECRET/);
  } finally { r.close(); }
});

test('ask: 503 without a key, 405, 415, 400 on bad fields, 413 on a big body; nothing reaches Gemini', async () => {
  const off = await rig({ geminiKey: '' });
  try {
    const res = await off.post(ask());
    assert.equal(res.status, 503); assert.deepEqual(await res.json(), { error: 'no-ai' });
    assert.equal(off.up.calls.length, 0);
  } finally { off.close(); }
  const r = await rig();
  try {
    assert.equal((await fetch(r.base + '/api/ask')).status, 405);
    assert.equal((await r.post(JSON.stringify(ask()), { 'Content-Type': 'text/plain' })).status, 415);
    const bad = async (body, what) => { const res = await r.post(body); assert.equal(res.status, 400, what); return (await res.json()).error; };
    await bad('{not json', 'bad JSON');
    await bad([], 'array body');
    assert.match(await bad(ask({ question: '' }), 'empty'), /question/);
    assert.match(await bad(ask({ question: '   ' }), 'blank'), /question/);
    assert.match(await bad(ask({ question: 7 }), 'not a string'), /question/);
    assert.match(await bad(ask({ question: 'k'.repeat(ASK_CAPS.questionChars + 1) }), 'too long'), /question/);
    assert.match(await bad(ask({ lang: 'xx' }), 'lang'), /lang/);
    assert.match(await bad(ask({ lang: undefined }), 'no lang'), /lang/);
    assert.match(await bad(ask({ context: [1, 2] }), 'context array'), /context/);
    assert.match(await bad(ask({ context: 'shop' }), 'context string'), /context/);
    assert.match(await bad(ask({ context: { pad: 'x'.repeat(ASK_CAPS.contextBytes) } }), 'context too big'), /context/);
    assert.equal((await r.post(ask({ context: { pad: 'x'.repeat(ASK_CAPS.bodyBytes) } }))).status, 413);
    assert.equal((await r.post(ask({ question: 'k'.repeat(ASK_CAPS.questionChars) }))).status, 200, '500 characters are fine');
    assert.equal((await r.post({ question: QUESTION, lang: 'en' })).status, 200, 'context is optional');
    assert.equal(r.up.calls.length, 2);
    assert.deepEqual(cleanAsk({ question: ' a  "b" ', lang: 'mr' }), { question: 'a b', lang: 'mr', context: {}, contextBytes: 0 });
  } finally { r.close(); }
});

test('ask: per-IP limit (429 with Retry-After), Gemini\'s own limit, timeout, upstream errors, blocked and empty answers', async () => {
  const r = await rig({ askLimit: 2 });
  try {
    assert.equal((await r.post(ask())).status, 200);
    assert.equal((await r.post(ask())).status, 200);
    const lim = await r.post(ask());
    assert.equal(lim.status, 429); assert.ok(Number(lim.headers.get('retry-after')) > 0);
    assert.deepEqual(await lim.json(), { error: 'rate-limited' });
    assert.equal(r.up.calls.length, 2);
  } finally { r.close(); }
  const u = await rig();
  try {
    u.up.fail = 429;
    const res = await u.post(ask());
    assert.equal(res.status, 429); assert.deepEqual(await res.json(), { error: 'rate-limited', scope: 'upstream' });
    u.up.fail = 500;
    assert.deepEqual([(await u.post(ask())).status, await (await u.post(ask())).json()], [502, { error: 'upstream' }]);
    u.up.fail = 0; u.up.blocked = true;
    assert.equal((await u.post(ask())).status, 502);
    u.up.blocked = false; u.up.text = ' ** 🙂 ';
    assert.equal((await u.post(ask())).status, 502, 'nothing left after cleaning');
    for (const t of [...u.lines, ...u.bodies]) { assert.doesNotMatch(t, /GEMINI-SECRET/); assert.ok(!t.includes(QUESTION), t); }
  } finally { u.close(); }
  const slow = await rig({ askTimeoutMs: 150 });
  try {
    slow.up.delay = 1000;
    const res = await slow.post(ask());
    assert.equal(res.status, 504); assert.deepEqual(await res.json(), { error: 'upstream-timeout' });
  } finally { slow.close(); }
});

test('ask: a model that refuses one way of turning thinking off is asked with the next, then without', async () => {
  const r = await rig();
  const thinking = (i) => r.up.calls[i].body.generationConfig.thinkingConfig;
  try {
    r.up.refuse = (t) => t?.thinkingBudget !== undefined; // a model that knows only thinkingLevel
    assert.equal((await r.post(ask())).status, 200);
    assert.deepEqual([thinking(0), thinking(1)], [{ thinkingBudget: 0 }, { thinkingLevel: 'minimal' }]);
    assert.equal(r.up.calls[1].body.generationConfig.maxOutputTokens, 200);
    assert.equal(r.logs()[0].tries, 2);
    r.up.refuse = (t) => !!t; // a model that takes no thinking setting at all
    assert.equal((await r.post(ask())).status, 200);
    assert.deepEqual([thinking(2), thinking(3), thinking(4)], [{ thinkingBudget: 0 }, { thinkingLevel: 'minimal' }, undefined]);
    r.up.refuse = null; r.up.fail = 400; // a request that is simply bad: three tries at most, then 502
    assert.equal((await r.post(ask())).status, 502);
    assert.equal(r.up.calls.length, 8);
    r.up.fail = 500; // other errors are not retried
    assert.equal((await r.post(ask())).status, 502);
    assert.equal(r.up.calls.length, 9);
  } finally { r.close(); }
});

test('ask: phone numbers, UPI IDs and photos in a context never reach Gemini', async () => {
  const r = await rig();
  try {
    const leaky = { shop: 'Ganesh 98765 43210', customers: [{ name: 'Ramesh', phone: '9800000001', vpa: 'ramesh@upi', note: 'pay to shop@okaxis or +91 98000 00002', photo: 'data:image/png;base64,AAAA' }] };
    assert.equal((await r.post(ask({ context: leaky }))).status, 200);
    const sent = JSON.stringify(r.up.calls[0].body);
    for (const bad of ['98765', '9800000001', '98000', '@upi', 'okaxis', 'data:image', 'AAAA']) assert.ok(!sent.includes(bad), bad);
    assert.ok(sent.includes('Ramesh'));
  } finally { r.close(); }
});

test('ask helpers: the request body and the answer cleaner', () => {
  assert.equal(askRequest({ question: 'q', lang: 'en', context: { a: 1 } }, { thinking: null }).generationConfig.thinkingConfig, undefined);
  assert.deepEqual(askRequest({ question: 'q', lang: 'en' }).generationConfig.thinkingConfig, { thinkingBudget: 0 });
  assert.match(askSystem('en'), /English \(English\), written in the script of that language,/);
  assert.match(askSystem('xx'), /English/);
  assert.equal(cleanAnswer('# Heading\n1. one\n2) two\n* three!!'), 'Heading one two three.');
  assert.equal(cleanAnswer('Aaj ₹500 aaye... aur ₹200 gaye!'), 'Aaj ₹500 aaye. aur ₹200 gaye.');
  assert.equal(cleanAnswer('The first full sentence here. Then a cut', { cut: true }), 'The first full sentence here.');
  assert.equal(cleanAnswer('Short. Then a much longer sentence that the token limit cut', { cut: true }), 'Short. Then a much longer sentence that the token limit cut');
  assert.equal(cleanAnswer('Only a cut sentence', { cut: true }), 'Only a cut sentence');
  const long = cleanAnswer(`${'शब्द '.repeat(100)}। ${'और '.repeat(200)}`);
  assert.ok(long.length <= ASK_CAPS.answerChars && long.endsWith('।'), long.slice(-10));
});

// ---------- src/ask.js against the real server ----------

test('ask.js: answers via the server, caches the same question for a minute, waits for one on its way, null offline', async () => {
  const r = await rig();
  const realFetch = globalThis.fetch;
  const sent = [];
  // the server in this process fetches Gemini with the same global fetch: only the app's relative calls are counted
  globalThis.fetch = (url, init = {}) => { if (/^https?:/.test(String(url))) return realFetch(url, init); sent.push(String(url)); return realFetch(new URL(String(url), r.base + '/'), init); };
  const navDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const setOnline = (on) => Object.defineProperty(globalThis, 'navigator', { value: { onLine: on }, configurable: true, writable: true });
  const A = await import('../src/ask.js');
  const state = freshState(Date.now());
  try {
    setOnline(true); A._resetAsk();
    const a = await A.ask(QUESTION, { lang: 'hi', state });
    assert.deepEqual(a, { answer: `${ANSWER}. बाकी ₹215 है` });
    assert.deepEqual(sent, ['api/ask']);
    const body = r.up.calls[0].body.contents[0].parts.map((p) => p.text).join('\n');
    assert.ok(body.includes('रमेश पाटील'), 'the named customer is in the context');
    assert.ok(!body.includes('9800000001') && !body.includes('shreeganesh@upi'), 'no phone, no UPI ID');
    // the same question again (spacing and case aside): from memory
    assert.deepEqual(await A.ask(`  ${QUESTION.toUpperCase()}  `, { lang: 'hi', state }), a);
    assert.equal(r.up.calls.length, 1);
    // another question, another language, or other numbers: asked
    await A.ask('GST kya hai?', { lang: 'hi', state });
    await A.ask(QUESTION, { lang: 'mr', state });
    const more = { ...state, entries: [...state.entries, { id: 'n1', customerId: 'c1', type: 'payment', amount: 50, items: [], note: '', raw: '', at: new Date().toISOString(), cat: 'other' }] };
    await A.ask(QUESTION, { lang: 'hi', state: more });
    assert.equal(r.up.calls.length, 4);
    // after A.ASK.cacheMs the question is asked again
    const keep = A.ASK.cacheMs;
    A.ASK.cacheMs = 30; await sleep(50);
    await A.ask(QUESTION, { lang: 'hi', state });
    A.ASK.cacheMs = keep;
    assert.equal(r.up.calls.length, 5);
    // two at once: one request
    A._resetAsk(); r.up.delay = 80;
    const [x, y] = await Promise.all([A.ask('aaj kya bika?', { lang: 'hi', state }), A.ask('aaj kya bika?', { lang: 'hi', state })]);
    assert.deepEqual(x, y); assert.equal(r.up.calls.length, 6);
    r.up.delay = 10;
    // offline: null at once, no request
    setOnline(false); A._resetAsk();
    const n = sent.length;
    assert.equal(await A.ask('kal ka mausam?', { lang: 'hi', state }), null);
    assert.equal(sent.length, n);
    setOnline(true);
    assert.equal(await A.ask('', { lang: 'hi', state }), null, 'nothing asked');
    assert.equal(sent.length, n);
  } finally {
    globalThis.fetch = realFetch; A._resetAsk(); r.close();
    if (navDesc) Object.defineProperty(globalThis, 'navigator', navDesc); else delete globalThis.navigator;
  }
});

test('ask.js: null on 503 (then not asked again for a while), on a limit, a timeout, a network error or a bad reply', async () => {
  const realFetch = globalThis.fetch;
  const A = await import('../src/ask.js');
  const state = freshState(Date.now());
  const off = await rig({ geminiKey: '' });
  let sent = 0;
  try {
    A._resetAsk();
    globalThis.fetch = (url, init = {}) => { if (/^https?:/.test(String(url))) return realFetch(url, init); sent++; return realFetch(new URL(String(url), off.base + '/'), init); };
    assert.equal(await A.ask(QUESTION, { lang: 'hi', state }), null);
    assert.equal(await A.ask('GST kya hai?', { lang: 'hi', state }), null);
    assert.equal(sent, 1, 'no AI on the server: not asked again');
  } finally { off.close(); }
  const r = await rig({ askLimit: 1 });
  try {
    A._resetAsk(); sent = 0;
    globalThis.fetch = (url, init = {}) => { if (/^https?:/.test(String(url))) return realFetch(url, init); sent++; return realFetch(new URL(String(url), r.base + '/'), init); };
    assert.ok(await A.ask('one?', { lang: 'hi', state }));
    assert.equal(await A.ask('two?', { lang: 'hi', state }), null, '429');
    assert.equal(await A.ask('three?', { lang: 'hi', state }), null, 'waits out Retry-After');
    assert.equal(sent, 2);
  } finally { r.close(); }
  const slow = await rig();
  try {
    // timeout
    A._resetAsk(); slow.up.delay = 400;
    globalThis.fetch = (url, init = {}) => realFetch(/^https?:/.test(String(url)) ? url : new URL(String(url), slow.base + '/'), init);
    const keep = A.ASK.timeoutMs; A.ASK.timeoutMs = 60;
    const t0 = Date.now();
    try { assert.equal(await A.ask('slow?', { lang: 'hi', state }), null); } finally { A.ASK.timeoutMs = keep; }
    assert.ok(Date.now() - t0 < 350, 'gave up at the timeout');
    // network down, a reply without an answer
    A._resetAsk();
    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    assert.equal(await A.ask('down?', { lang: 'hi', state }), null);
    globalThis.fetch = async () => Response.json({ text: 'no answer field' });
    assert.equal(await A.ask('odd?', { lang: 'hi', state }), null);
    globalThis.fetch = async () => new Response('not json', { status: 200 });
    assert.equal(await A.ask('odd2?', { lang: 'hi', state }), null);
  } finally {
    globalThis.fetch = realFetch; A._resetAsk(); slow.close();
  }
});
