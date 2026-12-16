// The voice surface: a Decisions call picks a screen, the words supply names and amounts, the spec is what both
// clients draw. Flash-Lite is only the fallback when Decisions is refused. Logs carry token counts, never the words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer, DECISION_MODEL } from '../server.js';
import { compose, extractFacts, screenRequest, readScreen, readFallback, fallbackRequest, cleanScreen, applyBook, bookEntry, UI_FALLBACK_MODEL, UI_FALLBACK_TOKENS } from '../src/screen.js';
import { wordsRequest, readWords } from '../src/blocks.js';
import { freshState, balanceOf } from '../src/ledger.js';

const listen = (s) => new Promise((r) => s.listen(0, () => r(`http://127.0.0.1:${s.address().port}`)));

test('a bill prices 2 kg sugar and 1 litre oil from the rate card', () => {
  const spec = compose({ text: 'make a bill for 2 kg sugar and 1 litre oil', lang: 'en' });
  assert.equal(spec.screen, 'bill');
  assert.equal(spec.rows[0].name, 'Sugar');
  assert.equal(spec.rows[0].amount, 88);
  assert.equal(spec.rows[1].name, 'Oil');
  assert.equal(spec.rows[1].amount, 162);
  assert.equal(spec.total, 250);
});

test('Marathi goods land on a bill in Marathi', () => {
  const spec = compose({ text: 'दोन किलो साखर आणि एक लिटर तेल', lang: 'mr' });
  assert.equal(spec.screen, 'bill');
  assert.equal(spec.lang, 'mr');
  assert.equal(spec.rows[0].name, 'साखर');
  assert.equal(spec.total, 250);
});

test('an udhaar list keeps the names and the amounts that were said', () => {
  const spec = compose({ text: 'आज का उधार रमेश 200 सीता 450', lang: 'hi' });
  assert.equal(spec.screen, 'udhaar');
  assert.deepEqual(spec.rows.map((r) => [r.name, r.amount]), [['रमेश', 200], ['सीता', 450]]);
  assert.equal(spec.total, 650);
  const named = compose({ text: "show me today's udhaar list for Ramesh and Sita", lang: 'en' });
  assert.equal(named.screen, 'udhaar');
  assert.deepEqual(named.rows.map((r) => r.name), ['Ramesh', 'Sita']);
  assert.equal(named.total, null);
});

test('stock marks only the row that was called low, and a chart sums the days', () => {
  const stock = compose({ text: 'stock sugar 12 kg oil 3 litre rice low 2 kg', lang: 'en' });
  assert.equal(stock.screen, 'stock');
  assert.deepEqual(stock.rows.map((r) => r.low), [false, false, true]);
  assert.equal(stock.rows[0].amount, null);
  const chart = compose({ text: 'sales chart monday 1200 tuesday 800 wednesday 1500', lang: 'en' });
  assert.equal(chart.screen, 'chart');
  assert.equal(chart.points.length, 3);
  assert.equal(chart.total, 3500);
});

test('a follow-up adds a line instead of replacing the bill', () => {
  const first = compose({ text: 'bill 2 kg sugar', lang: 'en' });
  const next = compose({ text: 'add 1 litre oil', lang: 'en', prior: first, decision: { screen: 'bill', screenProb: 0.9, tone: 'paper', chart: 'none', period: null, refine: 0.9 } });
  assert.deepEqual(next.rows.map((r) => r.name), ['Sugar', 'Oil']);
  assert.equal(next.total, 88 + 162);
});

test('a said price wins over the rate card', () => {
  const facts = extractFacts('2 kg sugar 100 rupees', 'en');
  assert.equal(facts.lines[0].amount, 100);
});

test('the words pick the language, ahead of the page default', () => {
  const spec = compose({ text: 'आजची विक्री दाखव', lang: 'hi' });
  assert.equal(spec.lang, 'mr');
  assert.equal(spec.labels.total, 'एकूण');
  assert.equal(spec.screen, 'totals');
});

test('a reminder keeps the task, the person and tomorrow at 9', () => {
  const decision = { screen: 'note', screenProb: 0.92, tone: 'paper', chart: 'none', period: null, refine: 0.1 };
  const spec = compose({ text: 'remind me to call the milk supplier tomorrow at 9', lang: 'en', decision });
  assert.equal(spec.screen, 'remind');
  assert.match(spec.note, /milk supplier/i);
  assert.match(spec.remind.who, /milk supplier/i);
  assert.equal(spec.remind.when, 'Tomorrow 9:00');
  assert.equal(spec.remind.amount, null);
  const hi = compose({ text: 'रमेश को कल 9 बजे याद दिलाओ', lang: 'en' });
  assert.equal(hi.lang, 'hi');
  assert.equal(hi.screen, 'remind');
  assert.match(hi.remind.who, /रमेश/);
  assert.equal(hi.remind.when, 'कल 9:00');
  const mr = compose({ text: 'उद्या सकाळी 9 वाजता दूधवाल्याला फोन करायची आठवण', lang: 'hi' });
  assert.equal(mr.lang, 'mr');
  assert.equal(mr.screen, 'remind');
  assert.match(mr.remind.when, /उद्या 9:00/);
  assert.match(mr.note, /दूध/);
});

test('udhaar and sales read the book on the client', () => {
  const when = new Date(2026, 11, 16, 0, 30, 0);
  const book = freshState(when.getTime());
  book.customers.push({ id: 'c8', no: 8, name: 'Sita More', nameDev: 'सीता मोरे', lang: 'mr', phone: '' });
  book.entries.push({ id: 'seed-sita', customerId: 'c8', type: 'credit', amount: 450, items: [], note: '', raw: '', at: '2026-12-14T11:00:00.000Z', cat: 'other' });
  const spec = applyBook(compose({ text: 'Ramesh aur Sita ka udhaar dikhao', lang: 'hi' }), book, when);
  assert.equal(spec.screen, 'udhaar');
  const byName = Object.fromEntries(spec.rows.map((r) => [r.name, r.amount]));
  assert.equal(byName.Ramesh, balanceOf(book.entries, 'c1'));
  assert.equal(byName.Sita, 450);
  const sales = applyBook(compose({ text: 'aaj ki bikri dikhao', lang: 'hi' }), book, when);
  assert.equal(sales.screen, 'totals');
  assert.equal(sales.rows[0].amount, 45);
  assert.ok(sales.rows.every((r) => typeof r.amount === 'number'));
  const otherDay = applyBook(compose({ text: 'aaj ki bikri dikhao', lang: 'hi' }), book, new Date(2030, 0, 2, 0, 30, 0));
  assert.equal(otherDay.rows[0].amount, 0);
});

test('a new udhaar keeps the amount written and records the balance after', () => {
  const when = new Date(2026, 11, 16, 15, 0, 0);
  const book = freshState(when.getTime());
  const before = balanceOf(book.entries, 'c1');
  const spec = applyBook(compose({ text: 'रमेश को 200 रुपये उधार लिखो', lang: 'hi' }), book, when);
  assert.equal(spec.screen, 'udhaar');
  assert.equal(spec.entry.type, 'credit');
  assert.equal(spec.entry.amount, 200);
  assert.equal(spec.entry.before, before);
  assert.equal(spec.entry.after, before + 200);
  assert.equal(spec.rows[0].amount, 200);
  assert.equal(spec.rows[0].meta, `₹${before} → ₹${before + 200}`);
  assert.equal(spec.total, before + 200);
  const wrote = bookEntry(book, spec);
  assert.equal(wrote.person, null);
  assert.equal(wrote.entry.customerId, 'c1');
  assert.equal(wrote.entry.type, 'credit');
  assert.equal(wrote.entry.amount, 200);
  book.entries.push(wrote.entry);
  assert.equal(balanceOf(book.entries, 'c1'), before + 200);
  assert.equal(bookEntry(book, spec), null);
  const shown = applyBook(compose({ text: 'Ramesh ka udhaar dikhao', lang: 'hi' }), book, when);
  assert.equal(shown.entry, undefined);
  assert.equal(shown.rows[0].amount, before + 200);
});

test('an order, a bill and a supplier payment become a demo the app can walk', () => {
  const order = compose({ text: 'order 2 kg sugar and oil and pay', lang: 'en' });
  assert.equal(order.demo, true);
  assert.equal(order.act.kind, 'order');
  assert.equal(order.act.hold, 2);
  assert.equal(order.total, 250);
  assert.deepEqual(order.blocks.map((b) => b.k), ['steps', 'items', 'sum', 'address', 'pay', 'receipt']);
  const book = freshState(new Date(2026, 11, 16, 15, 0, 0).getTime());
  const bill = applyBook(compose({ text: 'bill Ramesh and send it on WhatsApp', lang: 'en' }), book, new Date(2026, 11, 16, 15, 0, 0));
  assert.equal(bill.act.kind, 'bill');
  assert.equal(bill.customer, 'Ramesh');
  assert.equal(bill.total, balanceOf(book.entries, 'c1'));
  const pay = compose({ text: 'pay the milk supplier 500', lang: 'en' });
  assert.equal(pay.act.kind, 'pay');
  assert.equal(pay.act.amount, 500);
  assert.equal(pay.act.who, 'Milk supplier');
});

test('follow-ups edit the open screen', () => {
  let spec = compose({ text: 'make a bill for 2 kg sugar and 1 litre oil', lang: 'en' });
  spec = compose({ text: 'ek aur cheeni', lang: 'hi', prior: spec });
  assert.equal(spec.rows.find((r) => r.key === 'sugar').qty, 3);
  spec = compose({ text: 'remove oil', lang: 'en', prior: spec });
  assert.equal(spec.rows.some((r) => r.key === 'oil'), false);
  spec = compose({ text: 'change to 3 kg', lang: 'en', prior: spec });
  assert.equal(spec.rows[0].qty, 3);
  assert.equal(spec.rows[0].amount, 132);
  spec = compose({ text: 'Sita ke naam pe likho', lang: 'hi', prior: spec });
  assert.equal(spec.customer, 'Sita');
  assert.equal(compose({ text: 'cancel', lang: 'en', prior: spec }).screen, 'confirm');
});

test('open requests become blocks, and a words call stays under 150 tokens', () => {
  const party = compose({ text: 'a menu for a party', lang: 'en' });
  assert.equal(party.open, false);
  assert.equal(party.rows.length, 3);
  assert.equal(party.total, 700);
  const loan = compose({ text: 'loan calculator 50000 at 12 percent', lang: 'en' });
  assert.equal(loan.screen, 'form');
  assert.equal(loan.total, 4442.44);
  const cmp = compose({ text: 'compare sugar and jaggery', lang: 'en' });
  assert.equal(cmp.subtitle, 'Cheaper: Sugar');
  const req = wordsRequest({ text: 'plan three evening snacks', lang: 'en' });
  assert.equal(req.generationConfig.maxOutputTokens, 120);
  assert.ok(req.generationConfig.maxOutputTokens < 150);
  const words = readWords('{"title":"Snacks","items":[{"name":"Bhaji","qty":2,"amount":40},{"name":"<b>no</b>"}]}');
  assert.equal(words.items.length, 1);
  assert.equal(words.items[0].name, 'Bhaji');
});

test('the Decisions rubric stays small and the fallback cannot write a design', () => {
  const req = screenRequest('make a bill for 2 kg sugar', 'bill');
  assert.equal(req.model, 'gemini-decision-1');
  assert.ok(JSON.stringify(req).length < 1600, JSON.stringify(req).length);
  const fb = fallbackRequest({ text: 'stock', lang: 'hi', priorScreen: null });
  assert.equal(fb.generationConfig.maxOutputTokens, UI_FALLBACK_TOKENS);
  assert.equal(UI_FALLBACK_TOKENS <= 64, true);
  assert.match(fb.systemInstruction.parts[0].text, /Do not write labels or prices/);
  const read = readScreen({
    screen: { type: 'choice', choice: 'stock', probabilities: { stock: 0.8 }, confidence: 0.8 },
    tone: { type: 'choice', choice: 'alert', confidence: 0.7 },
    chart: { type: 'choice', choice: 'none', confidence: 0.9 },
    period: { type: 'choice', choice: 'none', confidence: 0.9 },
    refine: { type: 'noul', noul: 0.2 },
  });
  assert.equal(read.screen, 'stock');
  assert.equal(readFallback('{"screen":"remind","tone":"due","chart":"none","period":"today","refine":false}').screen, 'remind');
});

test('cleanScreen drops a prior that is not a screen and rejects a long utterance', () => {
  assert.equal(cleanScreen({ text: '' }).error.includes('text'), true);
  assert.equal(cleanScreen({ text: 'x'.repeat(501) }).error.includes('500'), true);
  assert.equal(cleanScreen({ text: 'bill', lang: 'zz' }).error, 'unsupported lang');
  const ok = cleanScreen({ text: 'bill sugar', lang: 'hi', prior: { screen: 'bill', rows: [{ name: 'Sugar', qty: 2, unit: 'kg', rate: 44, amount: 88 }] } });
  assert.equal(ok.prior.rows[0].name, 'Sugar');
  assert.equal(cleanScreen({ text: 'hi', prior: { screen: 'nope' } }).prior, null);
});

function fakeGemini() {
  const s = http.createServer(async (req, res) => {
    const parts = []; for await (const c of req) parts.push(c);
    const body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    s.calls.push({ url: req.url, body, key: req.headers['x-goog-api-key'] });
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (s.fail && req.url === '/v1beta/decisions') return json(s.fail, { error: { code: s.fail, status: 'RESOURCE_EXHAUSTED' } });
    if (req.url === '/v1beta/decisions') {
      const ids = Object.keys(body.questions.screen.criteria);
      return json(200, { answers: {
        screen: { type: 'choice', choice: s.screen, probabilities: Object.fromEntries(ids.map((k) => [k, k === s.screen ? 0.91 : 0.01])), confidence: 0.91 },
        tone: { type: 'choice', choice: 'paper', probabilities: { paper: 0.8 }, confidence: 0.8 },
        chart: { type: 'choice', choice: 'bar', probabilities: { bar: 0.7 }, confidence: 0.7 },
        period: { type: 'choice', choice: 'today', probabilities: { today: 0.8 }, confidence: 0.8 },
        refine: { type: 'noul', noul: 0.1, confidence: 0.8 },
      }, usage: { total_input_tokens: 188, total_output_tokens: 0 } });
    }
    if (String(req.url).includes('generateContent')) {
      if (body.generationConfig?.maxOutputTokens === 120) {
        return json(200, { candidates: [{ content: { parts: [{ text: '{"title":"Snacks","items":[{"name":"Bhaji","qty":2,"amount":40}]}' }] }, finishReason: 'STOP' }],
          usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 36 } });
      }
      return json(200, { candidates: [{ content: { parts: [{ text: '{"screen":"stock","tone":"alert","chart":"none","period":"none","refine":false}' }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 18 } });
    }
    json(404, {});
  });
  s.calls = []; s.screen = 'bill'; s.fail = 0;
  return s;
}

async function rig(geminiKey) {
  const up = fakeGemini();
  const upBase = await listen(up);
  const lines = [];
  const srv = createServer({ key: '', sarvamKey: '', geminiKey, geminiBase: upBase, logger: (o) => lines.push(JSON.stringify(o)) });
  const base = await listen(srv);
  return { up, base, lines, close: () => { srv.close(); up.close(); } };
}

test('POST /api/ui with no key still returns a spec and logs no words', async () => {
  const r = await rig('');
  try {
    const phrase = 'make a bill for 2 kg sugar SECRET-PHRASE';
    const res = await fetch(r.base + '/api/ui', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: phrase, lang: 'en' }) });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.source, 'local');
    assert.equal(body.tokens.out, 0);
    assert.equal(body.spec.screen, 'bill');
    assert.equal(r.up.calls.length, 0);
    assert.equal(r.lines.some((l) => l.includes('SECRET-PHRASE')), false);
    assert.equal(JSON.stringify(body).includes('AIza'), false);
  } finally { r.close(); }
});

test('POST /api/ui asks Decisions, reports its tokens, and does not log the utterance', async () => {
  const r = await rig('AIza-GEMINI-SECRET-9137');
  try {
    const res = await fetch(r.base + '/api/ui', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'make a bill for 2 kg sugar UNIQUE-WORDS', lang: 'en' }) });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.source, 'decisions');
    assert.equal(body.model, DECISION_MODEL);
    assert.deepEqual(body.tokens, { in: 188, out: 0 });
    assert.equal(body.spec.screen, 'bill');
    assert.equal(r.up.calls.length, 1);
    assert.equal(r.up.calls[0].url, '/v1beta/decisions');
    assert.equal(r.up.calls[0].body.model, 'gemini-decision-1');
    const log = r.lines.find((l) => l.includes('/api/ui'));
    assert.match(log, /"tokensIn":188/);
    assert.match(log, /"tokensOut":0/);
    assert.equal(log.includes('UNIQUE-WORDS'), false);
    assert.equal(log.includes('GEMINI-SECRET'), false);
    assert.equal(JSON.stringify(body).includes('GEMINI-SECRET'), false);
  } finally { r.close(); }
});

test('a refused Decisions call falls back to Flash-Lite once, then the spec is still ours', async () => {
  const r = await rig('AIza-GEMINI-SECRET-9137');
  r.up.fail = 429;
  try {
    const res = await fetch(r.base + '/api/ui', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '2 kg sugar and 1 litre oil', lang: 'en' }) });
    const body = await res.json();
    assert.equal(body.source, 'flash-lite');
    assert.equal(body.model, UI_FALLBACK_MODEL);
    assert.equal(body.tokens.out, 18);
    assert.equal(body.spec.screen, 'stock');
    assert.equal(r.up.calls.filter((c) => c.url.includes('generateContent')).length, 1);
    assert.equal(r.up.calls.at(-1).body.generationConfig.maxOutputTokens, 64);
    const res2 = await fetch(r.base + '/api/ui', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'nope' });
    assert.equal(res2.status, 415);
    const res3 = await fetch(r.base + '/api/ui', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '' }) });
    assert.equal(res3.status, 400);
  } finally { r.close(); }
});

test('an open request may ask for a short item list and reports those tokens', async () => {
  const r = await rig('AIza-GEMINI-SECRET-9137');
  try {
    r.up.screen = 'note';
    const res = await fetch(r.base + '/api/ui', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'please show me this', lang: 'en' }) });
    const body = await res.json();
    assert.equal(res.status, 200);
    const words = r.up.calls.filter((c) => String(c.url).includes('generateContent'));
    assert.equal(words.length, 1);
    assert.equal(words[0].body.generationConfig.maxOutputTokens, 120);
    assert.equal(body.tokens.out, 36);
    assert.equal(body.spec.rows[0].name, 'Bhaji');
    assert.equal(body.spec.open, false);
    assert.equal(JSON.stringify(body).includes('GEMINI-SECRET'), false);
  } finally { r.close(); }
});

test('the home screen is what / and /app serve; /studio keeps the voice surface', async () => {
  const srv = createServer({ quiet: true, key: '', sarvamKey: '', geminiKey: '' });
  const base = await listen(srv);
  try {
    const home = await (await fetch(base + '/')).text();
    const app = await (await fetch(base + '/app')).text();
    assert.match(home, /src\/home\.js/);
    assert.match(app, /src\/home\.js/);
    assert.equal((await fetch(base + '/home.css')).status, 200);
    assert.match(await (await fetch(base + '/studio')).text(), /src\/studio\.js/);
    assert.equal((await fetch(base + '/studio.css')).status, 200);
    assert.match(await (await fetch(base + '/khata')).text(), /src\/app\.js/);
  } finally { srv.close(); }
});
