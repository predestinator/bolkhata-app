// GET /api/stream (WebSocket) against a local fake of Sarvam's realtime STT socket and a fake Gemini HTTP server:
// the handshake and upstream parameters, audio forwarded as base64 audio_input frames (buffered until session.begin),
// partial / final relayed with seq, endHint -> config.update silence values, a Gemini reading on each final and on
// debounced partials with stale ones aborted, model fallback and id enforcement on the way, the upstream variants
// (Odia or-IN then od-IN, codemix then default) and one reconnect, stop, limits, and that logs carry no words or audio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';
import { createServer, sarvamStreamUrl, streamVariants, streamKeyterms, STREAM_SILENCE, holdLanguage, wav16k, rms16, HOLD } from '../server.js';

const SARVAM_KEY = 'sk-SARVAM-STREAM-SECRET-77';
const GEMINI_KEY = 'AIza-GEMINI-STREAM-SECRET-88';
const SAID = 'रमेश को ढाई सौ उधार';
const CUSTOMERS = [{ id: 'c1', name: 'Ramesh Patil', nameDev: 'रमेश पाटील', no: 7 }, { id: 'c2', name: 'Imran Shaikh' }];
const CONTEXT = { lang: 'hi', business: 'kirana', asked: null, open: null, customerList: CUSTOMERS };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const listen = (s) => new Promise((r) => s.listen(0, () => r(s.address().port)));
async function until(fn, ms = 3000, what = 'condition') {
  const t = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t > ms) throw new Error(`timed out waiting for ${what}`);
    await sleep(5);
  }
}
const pcm = (n, fill) => Buffer.alloc(n, fill);

/** A fake of wss://api.sarvam.ai/speech-to-text-realtime/ws. */
async function fakeSarvam() {
  const fake = { conns: [], reject: () => 0, onConnect: () => 'begin', onEnd: null, onFlush: null };
  const wss = new WebSocketServer({ port: 0, verifyClient: (info, cb) => {
    const st = fake.reject(new URL(info.req.url, 'http://x').searchParams);
    if (st) cb(false, st); else cb(true);
  } });
  await once(wss, 'listening');
  wss.on('connection', (ws, req) => {
    const c = { ws, q: new URL(req.url, 'http://x').searchParams, headers: req.headers, got: [], closed: false };
    fake.conns.push(c);
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString('utf8'));
      c.got.push(m);
      if (m.event === 'end') (fake.onEnd ?? ((x) => x.ws.close(1000)))(c);
      if (m.event === 'flush') fake.onFlush?.(c);
    });
    ws.on('close', () => { c.closed = true; });
    const plan = fake.onConnect(c);
    if (plan === 'reject') return ws.close(4000, 'invalid parameter');
    if (plan === 'begin') ws.send(JSON.stringify({ event: 'session.begin', request_id: `r${fake.conns.length}`, config: {} }));
    return undefined;
  });
  fake.base = `ws://localhost:${wss.address().port}`;
  fake.send = (c, m) => c.ws.send(JSON.stringify(m));
  fake.last = () => fake.conns[fake.conns.length - 1];
  fake.close = () => { for (const c of fake.conns) c.ws.terminate(); wss.close(); };
  return fake;
}

/** A fake Gemini: a reading made from the words it was sent; calls record whether they were aborted. */
async function fakeGemini() {
  const s = http.createServer(async (req, res) => {
    const parts = []; for await (const c of req) parts.push(c);
    if (req.url === '/speech-to-text') { // Sarvam REST STT, for held segments
      const form = await new Response(Buffer.concat(parts), { headers: { 'Content-Type': req.headers['content-type'] } }).formData();
      const file = form.get('file');
      const stt = { key: req.headers['api-subscription-key'], model: form.get('model'), mode: form.get('mode'), language: form.get('language_code'),
        keyterms: form.get('keyterms'), type: file.type, name: file.name, bytes: Buffer.from(await file.arrayBuffer()) };
      s.stt.push(stt);
      const code = s.sttFail;
      res.writeHead(code || 200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(code ? { error: { message: 'down', code: 'internal_server_error' } }
        : { request_id: 'x', transcript: s.sttText, language_code: s.sttLang ?? stt.language, language_probability: 0.77 }));
    }
    const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
    const model = /\/models\/([^:]+):generateContent$/.exec(req.url)?.[1];
    const first = body.contents[0].parts[0].text;
    const call = { model, key: req.headers['x-goog-api-key'], text: /«(.*)»/s.exec(first)?.[1], final: !/still speaking/.test(first), body, aborted: false, done: false };
    s.calls.push(call);
    res.on('close', () => { if (!res.writableEnded) call.aborted = true; });
    await sleep(s.delay(call));
    if (call.aborted) return;
    const json = (code, obj) => { call.done = true; res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const fail = s.fail(model);
    if (fail) return json(fail, { error: { code: fail, message: 'no', status: fail === 404 ? 'NOT_FOUND' : 'INTERNAL' } });
    const out = { intent: 'deal', kind: 'credit', whoId: /Ramesh|रमेश/.test(call.text) ? 'c1' : null, newName: null, amount: /250|ढाई सौ/.test(call.text) ? 250 : null,
      items: [], lines: [], correct: null, period: null, done: false, table: null, phone: null, lang: 'hi', confidence: 0.9, ...s.override(call) };
    json(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] }, finishReason: 'STOP' }] });
  });
  Object.assign(s, { calls: [], delay: () => 10, fail: () => 0, override: () => ({}), stt: [], sttText: 'रमेश को तीन सौ उधार', sttLang: null, sttFail: 0 });
  s.base = `http://localhost:${await listen(s)}`;
  return s;
}

async function rig(opts = {}) {
  const sarvam = await fakeSarvam(), gemini = await fakeGemini();
  const lines = [];
  const srv = createServer({ key: '', readDecisions: false, sarvamKey: SARVAM_KEY, geminiKey: GEMINI_KEY, sarvamWsBase: sarvam.base, geminiBase: gemini.base, sarvamBase: gemini.base,
    readDebounceMs: 60, readMaxWaitMs: 200, logger: (o) => lines.push(JSON.stringify(o)), ...opts });
  const port = await listen(srv);
  const base = `ws://localhost:${port}`;
  const clients = [];
  /** A client socket that collects every message. */
  const open = async ({ headers = {}, origin } = {}) => {
    const ws = new WebSocket(`${base}/api/stream`, { headers, ...(origin ? { origin } : {}) });
    const c = { ws, msgs: [], closeCode: null };
    ws.on('message', (d, bin) => { if (!bin) c.msgs.push(JSON.parse(d.toString('utf8'))); });
    c.closed = new Promise((r) => ws.on('close', (code) => { c.closeCode = code; r(code); }));
    c.send = (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m));
    c.audio = (b) => ws.send(b, { binary: true });
    c.wait = (pred, ms, what) => until(() => c.msgs.find(pred), ms, what);
    c.of = (type) => c.msgs.filter((m) => m.type === type);
    clients.push(c);
    await once(ws, 'open');
    return c;
  };
  /** The HTTP status an upgrade was refused with. */
  const refused = ({ headers = {}, origin, path = '/api/stream' } = {}) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`${base}${path}`, { headers, ...(origin ? { origin } : {}) });
    ws.on('unexpected-response', (req, res) => { let b = ''; res.on('data', (x) => { b += x; }); res.on('end', () => resolve({ status: res.statusCode, retry: res.headers['retry-after'], body: b ? JSON.parse(b) : null })); });
    ws.on('open', () => { ws.close(); reject(new Error('upgrade accepted')); });
    ws.on('error', () => {});
  });
  /** start -> ready. */
  const started = async (start = {}, o2 = {}) => {
    const c = await open(o2);
    c.send({ type: 'start', lang: 'auto', keyterms: ['Ramesh Patil', 'रमेश'], context: CONTEXT, ...start });
    await c.wait((m) => m.type === 'ready', 3000, 'ready');
    return c;
  };
  const close = () => { for (const c of clients) c.ws.terminate(); srv.close(); sarvam.close(); gemini.close(); };
  return { srv, port, sarvam, gemini, lines, open, refused, started, close, httpBase: `http://localhost:${port}` };
}

test('handshake: upstream parameters and key, ready after session.begin, /api/config says stream', async () => {
  const r = await rig();
  try {
    const c = await r.started();
    const up = r.sarvam.conns[0];
    assert.equal(up.headers['api-subscription-key'], SARVAM_KEY);
    assert.equal(up.q.get('model'), 'saaras:v4');
    assert.equal(up.q.get('language_code'), 'auto');
    assert.equal(up.q.get('stream_type'), 'fast');
    assert.equal(up.q.get('mode'), 'codemix');
    assert.equal(up.q.get('endpointing'), 'vad');
    assert.equal(up.q.get('silence_duration_ms'), '1000');
    assert.equal(up.q.get('encoding'), 'linear16');
    assert.equal(up.q.get('sample_rate'), '16000');
    assert.deepEqual(JSON.parse(up.q.get('keyterms')), ['Ramesh Patil', 'रमेश']);
    assert.equal(c.of('ready').length, 1);
    const cfg = await (await fetch(`${r.httpBase}/api/config`)).json();
    assert.equal(cfg.stream, true);
  } finally { r.close(); }
  const half = await rig({ geminiKey: '' });
  try {
    assert.equal((await (await fetch(`${half.httpBase}/api/config`)).json()).stream, false);
    assert.equal((await half.refused()).status, 503);
  } finally { half.close(); }
});

test('start options: a language code, Odia as or-IN, endHint at start sets the first silence', async () => {
  const r = await rig();
  try {
    await r.started({ lang: 'mr', endHint: 'reply' });
    assert.equal(r.sarvam.last().q.get('language_code'), 'mr-IN');
    assert.equal(r.sarvam.last().q.get('silence_duration_ms'), String(STREAM_SILENCE.reply));
    await r.started({ lang: 'or', keyterms: [] });
    assert.equal(r.sarvam.last().q.get('language_code'), 'or-IN');
    assert.equal(r.sarvam.last().q.get('keyterms'), null);
  } finally { r.close(); }
});

test('audio: binary PCM goes upstream as base64 audio_input frames, in order, buffered until session.begin', async () => {
  const r = await rig();
  let release;
  const gate = new Promise((x) => { release = x; });
  r.sarvam.onConnect = (c) => { gate.then(() => r.sarvam.send(c, { event: 'session.begin', request_id: 'late' })); return 'wait'; };
  try {
    const c = await r.open();
    c.send({ type: 'start', lang: 'hi', context: CONTEXT });
    const frames = [pcm(3200, 1), pcm(3200, 2), pcm(1600, 3)];
    c.audio(frames[0]); c.audio(frames[1]);
    await until(() => r.sarvam.conns.length === 1, 2000, 'upstream connection');
    await sleep(30);
    assert.equal(r.sarvam.conns[0].got.length, 0, 'nothing before session.begin');
    release();
    await c.wait((m) => m.type === 'ready');
    c.audio(frames[2]);
    const got = await until(() => (r.sarvam.conns[0].got.length >= 3 ? r.sarvam.conns[0].got : null), 2000, 'three frames');
    assert.deepEqual(got.map((m) => m.event), ['audio_input', 'audio_input', 'audio_input']);
    assert.deepEqual(got.map((m) => Buffer.from(m.audio, 'base64')), frames);
    c.audio(pcm(16002, 4));
    c.audio(pcm(3201, 5));
    await until(() => c.of('error').length === 2, 2000, 'bad-audio errors');
    assert.deepEqual(c.of('error'), [{ type: 'error', code: 'bad-audio', fatal: false }, { type: 'error', code: 'bad-audio', fatal: false }]);
    c.audio(pcm(16000, 6));
    await until(() => r.sarvam.conns[0].got.length === 4, 2000, 'a 500 ms frame');
  } finally { r.close(); }
});

test('words: speech events, partial and final relayed with seq, lang and langConfidence', async () => {
  const r = await rig();
  try {
    const c = await r.started();
    const up = r.sarvam.conns[0];
    r.sarvam.send(up, { event: 'vad.speech_start', utterance_idx: 0, confidence: '0.9' });
    r.sarvam.send(up, { event: 'transcript.partial', utterance_idx: 0, text: 'रमेश को', language: 'hi-IN' });
    r.sarvam.send(up, { event: 'vad.speech_end', utterance_idx: 0, confidence: '0.9' });
    r.sarvam.send(up, { event: 'transcript.final', utterance_idx: 0, text: SAID, language: 'hi-IN', language_confidence: '0.93' });
    r.sarvam.send(up, { event: 'transcript.partial', utterance_idx: 1, text: 'ଓଡ଼ିଆ', language: 'or-IN' });
    r.sarvam.send(up, { event: 'transcript.final', utterance_idx: 1, text: 'x', language: 'ur-IN', language_confidence: '0.5' });
    await c.wait((m) => m.type === 'final' && m.seq === 1);
    assert.deepEqual(c.msgs.filter((m) => m.type !== 'ready' && m.type !== 'reading'), [
      { type: 'speech', state: 'start' },
      { type: 'partial', seq: 0, text: 'रमेश को', lang: 'hi' },
      { type: 'speech', state: 'end' },
      { type: 'final', seq: 0, text: SAID, lang: 'hi', langConfidence: 0.93 },
      { type: 'partial', seq: 1, text: 'ଓଡ଼ିଆ', lang: 'or' },
      { type: 'final', seq: 1, text: 'x', lang: null, langConfidence: 0.5 },
    ]);
  } finally { r.close(); }
  const g = await rig();
  try {
    const c = await g.started({ lang: 'hi' });
    g.sarvam.send(g.sarvam.conns[0], { event: 'transcript.final', utterance_idx: 0, text: '', language: 'en-IN', language_confidence: '0.2' });
    const f = await c.wait((m) => m.type === 'final');
    assert.deepEqual(f, { type: 'final', seq: 0, text: '', lang: 'hi', langConfidence: null }, 'a given language wins; no reading for empty words');
    await sleep(50);
    assert.equal(g.gemini.calls.length, 0);
  } finally { g.close(); }
});

test('endHint: config.update with silence_duration_ms 700 / 2500 / 600, once per change', async () => {
  const r = await rig();
  try {
    const c = await r.started();
    for (const v of ['complete', 'incomplete', 'incomplete', 'reply']) c.send({ type: 'endHint', value: v });
    c.send({ type: 'endHint', value: 'soon' });
    await c.wait((m) => m.type === 'error');
    const updates = await until(() => { const u = r.sarvam.conns[0].got.filter((m) => m.event === 'config.update'); return u.length === 3 ? u : null; }, 2000, 'updates');
    assert.deepEqual(updates, [{ event: 'config.update', silence_duration_ms: 700 }, { event: 'config.update', silence_duration_ms: 2500 }, { event: 'config.update', silence_duration_ms: 600 }]);
    assert.deepEqual(c.of('error'), [{ type: 'error', code: 'bad-message', fatal: false }]);
    c.send({ type: 'flush' });
    await until(() => r.sarvam.conns[0].got.some((m) => m.event === 'flush'), 2000, 'flush');
  } finally { r.close(); }
});

test('reading on a final: in the latest context, ids enforced, model fallback on the way', async () => {
  const r = await rig();
  r.gemini.fail = (model) => (model === 'gemini-3.5-flash-lite' ? 404 : 0);
  try {
    const c = await r.started();
    const up = r.sarvam.conns[0];
    r.sarvam.send(up, { event: 'transcript.final', utterance_idx: 0, text: SAID, language: 'hi-IN', language_confidence: '0.9' });
    const first = await c.wait((m) => m.type === 'reading');
    assert.equal(first.seq, 0);
    assert.equal(first.final, true);
    assert.equal(first.reading.whoId, 'c1');
    assert.equal(first.reading.amount, 250);
    assert.equal(first.reading.lang, 'hi');
    assert.deepEqual(r.gemini.calls.map((x) => x.model), ['gemini-3.5-flash-lite', 'gemini-flash-latest']);
    assert.equal(r.gemini.calls[1].key, GEMINI_KEY);
    assert.match(JSON.stringify(r.gemini.calls[1].body), /Ramesh Patil/);
    c.send({ type: 'context', context: { ...CONTEXT, asked: { slot: 'who', text: 'कौन?' }, customerList: [{ id: 'c7', name: 'Suresh Rao' }] } });
    c.send({ type: 'context', context: { customerList: 'nope' } });
    await c.wait((m) => m.type === 'error' && m.code === 'bad-context');
    r.gemini.override = () => ({ whoId: 'c1', confidence: 0.95 });
    r.sarvam.send(up, { event: 'transcript.final', utterance_idx: 1, text: 'Suresh', language: 'hi-IN', language_confidence: '0.9' });
    const second = await c.wait((m) => m.type === 'reading' && m.seq === 1);
    assert.equal(r.gemini.calls[2].model, 'gemini-flash-latest', 'the working model is kept');
    const sent = r.gemini.calls[2].body.contents[0].parts.map((x) => x.text).join('\n');
    assert.match(sent, /Suresh Rao/);
    assert.match(sent, /"asked":\{"slot":"who"/);
    assert.equal(second.reading.whoId, null, 'c1 is not on the new list');
    assert.equal(second.reading.confidence, 0.5);
  } finally { r.close(); }
});

test('partials: debounced, only changed text read, the newest in flight, stale ones aborted, none after the final', async () => {
  const r = await rig({ readDebounceMs: 60, readMaxWaitMs: 200 });
  r.gemini.delay = (call) => (call.final ? 10 : 250);
  try {
    const c = await r.started();
    const up = r.sarvam.conns[0];
    const partial = (text) => r.sarvam.send(up, { event: 'transcript.partial', utterance_idx: 0, text, language: 'hi-IN' });
    partial('रमेश'); await sleep(15); partial('रमेश को');
    await until(() => r.gemini.calls.length === 1, 2000, 'one debounced reading');
    assert.equal(r.gemini.calls[0].text, 'रमेश को');
    assert.equal(r.gemini.calls[0].final, false);
    partial('रमेश को!'); // same words: not read again
    await sleep(120);
    assert.equal(r.gemini.calls.length, 1);
    partial('रमेश को ढाई');
    await until(() => r.gemini.calls.length === 2, 2000, 'a second partial reading');
    await until(() => r.gemini.calls[0].aborted, 2000, 'the stale reading aborted');
    const fresh = await c.wait((m) => m.type === 'reading' && m.final === false, 2000, 'the newest partial reading');
    assert.equal(fresh.seq, 0);
    assert.equal(c.of('reading').length, 1, 'only the newest partial reading arrived');
    partial('रमेश को ढाई सौ');
    await until(() => r.gemini.calls.length === 3, 2000, 'a third partial reading');
    r.sarvam.send(up, { event: 'transcript.final', utterance_idx: 0, text: SAID, language: 'hi-IN', language_confidence: '0.9' });
    const fin = await c.wait((m) => m.type === 'reading' && m.final === true, 2000, 'the final reading');
    assert.equal(fin.seq, 0);
    await until(() => r.gemini.calls[2].aborted, 2000, 'the partial in flight aborted by the final');
    await sleep(300);
    const readings = c.of('reading');
    assert.deepEqual(readings.map((m) => m.final), [false, true], 'no partial reading after the final');
  } finally { r.close(); }
});

test('partials: a steady stream is still read at least every maxWait; defaults debounce 450 ms', async () => {
  const r = await rig({ readDebounceMs: 100, readMaxWaitMs: 180 });
  try {
    await r.started();
    const up = r.sarvam.conns[0];
    const words = ['रमेश', 'रमेश को', 'रमेश को दो', 'रमेश को दो सौ', 'रमेश को दो सौ उधार', 'रमेश को दो सौ उधार दो'];
    for (const w of words) { r.sarvam.send(up, { event: 'transcript.partial', utterance_idx: 0, text: w, language: 'hi-IN' }); await sleep(50); }
    assert.ok(r.gemini.calls.length >= 1, 'read while the words kept coming');
  } finally { r.close(); }
  const d = await rig({ readDebounceMs: undefined, readMaxWaitMs: undefined });
  try {
    await d.started();
    d.sarvam.send(d.sarvam.conns[0], { event: 'transcript.partial', utterance_idx: 0, text: 'रमेश को', language: 'hi-IN' });
    await sleep(300);
    assert.equal(d.gemini.calls.length, 0, 'not before 450 ms');
    await until(() => d.gemini.calls.length === 1, 1000, 'read after the debounce');
  } finally { d.close(); }
});

test('reading errors on a final are reported with seq and are not fatal', async () => {
  const r = await rig();
  r.gemini.fail = () => 500;
  try {
    const c = await r.started();
    r.sarvam.send(r.sarvam.conns[0], { event: 'transcript.final', utterance_idx: 0, text: SAID, language: 'hi-IN', language_confidence: '0.9' });
    assert.deepEqual(await c.wait((m) => m.type === 'error'), { type: 'error', code: 'reading-failed', fatal: false, seq: 0 });
    assert.equal(c.ws.readyState, WebSocket.OPEN);
  } finally { r.close(); }
});

test('stop: end goes upstream, the last final and its reading arrive, then close 1000', async () => {
  const r = await rig();
  r.sarvam.onEnd = (u) => { r.sarvam.send(u, { event: 'transcript.final', utterance_idx: 0, text: SAID, language: 'hi-IN', language_confidence: '0.9' }); setTimeout(() => u.ws.close(1000), 20); };
  r.gemini.delay = () => 120;
  try {
    const c = await r.started();
    c.audio(pcm(3200, 1));
    c.send({ type: 'stop' });
    assert.equal(await c.closed, 1000);
    assert.ok(r.sarvam.conns[0].got.some((m) => m.event === 'end'));
    assert.deepEqual(c.msgs.map((m) => m.type), ['ready', 'final', 'reading']);
  } finally { r.close(); }
});

test('upstream drop: one reconnect, audio continues on the new socket; a second drop is fatal', async () => {
  const r = await rig();
  try {
    const c = await r.started();
    r.sarvam.conns[0].ws.close(1011, 'server error');
    await until(() => r.sarvam.conns.length === 2 && r.sarvam.conns[1].got !== undefined, 2000, 'reconnect');
    await sleep(30);
    c.audio(pcm(3200, 9));
    await until(() => r.sarvam.conns[1].got.some((m) => m.event === 'audio_input'), 2000, 'audio on the new socket');
    assert.equal(c.of('ready').length, 1, 'ready only once');
    r.sarvam.conns[1].ws.close(1011, 'server error');
    assert.equal(await c.closed, 1011);
    assert.deepEqual(c.of('error'), [{ type: 'error', code: 'upstream', fatal: true }]);
    assert.equal(r.sarvam.conns.length, 2);
  } finally { r.close(); }
});

test('upstream fatal: quota (1003), bad key (HTTP 403) and inactivity (1008) are not retried', async () => {
  const r = await rig();
  try {
    let c = await r.started();
    r.sarvam.send(r.sarvam.conns[0], { event: 'error', code: 'rate_limited', is_fatal: true, message: 'quota' });
    r.sarvam.conns[0].ws.close(1003, 'quota');
    assert.equal(await c.closed, 1011);
    assert.deepEqual(c.of('error'), [{ type: 'error', code: 'upstream-limit', fatal: true }]);
    c = await r.started();
    r.sarvam.last().ws.close(1008, 'idle');
    assert.equal(await c.closed, 4002);
    assert.deepEqual(c.of('error'), [{ type: 'error', code: 'idle', fatal: true }]);
    r.sarvam.reject = () => 403;
    const n = r.sarvam.conns.length;
    c = await r.open();
    c.send({ type: 'start', lang: 'hi' });
    assert.equal(await c.closed, 1011);
    assert.deepEqual(c.of('error'), [{ type: 'error', code: 'upstream-auth', fatal: true }]);
    assert.equal(r.sarvam.conns.length, n);
  } finally { r.close(); }
});

test('variants: Odia or-IN rejected -> od-IN, codemix rejected -> default mode, the working variant is kept', async () => {
  const r = await rig();
  r.sarvam.onConnect = (c) => (c.q.get('language_code') === 'or-IN' ? 'reject' : 'begin');
  try {
    await r.started({ lang: 'or' });
    assert.deepEqual(r.sarvam.conns.map((c) => c.q.get('language_code')), ['or-IN', 'od-IN']);
    await r.started({ lang: 'or' });
    assert.equal(r.sarvam.last().q.get('language_code'), 'od-IN', 'kept per language');
    assert.equal(r.sarvam.conns.length, 3);
    r.sarvam.reject = (q) => (q.get('mode') === 'codemix' ? 400 : 0);
    await r.started({ lang: 'ta' });
    assert.deepEqual(r.sarvam.conns.slice(3).map((c) => [c.q.get('language_code'), c.q.get('mode')]), [['ta-IN', null]]);
  } finally { r.close(); }
  assert.deepEqual(streamVariants('or'), [{ tag: 'or-IN', mode: 'codemix' }, { tag: 'od-IN', mode: 'codemix' }, { tag: 'or-IN', mode: null }]);
  assert.deepEqual(streamVariants('auto'), [{ tag: 'auto', mode: 'codemix' }, { tag: 'auto', mode: null }]);
});

test('limits: 4 sockets per IP, 30 per window, 10-minute sessions, other origins refused', async () => {
  const r = await rig({ streamConcurrent: 2, streamLimit: 3 });
  try {
    const ip = { 'fly-client-ip': '203.0.113.5' };
    const a = await r.open({ headers: ip }), b = await r.open({ headers: ip });
    const over = await r.refused({ headers: ip });
    assert.equal(over.status, 429);
    assert.deepEqual(over.body, { error: 'rate-limited', scope: 'concurrent' });
    a.ws.close(); await a.closed;
    await sleep(30);
    const c = await r.open({ headers: ip });
    b.ws.close(); c.ws.close(); await b.closed; await c.closed;
    await sleep(30);
    const win = await r.refused({ headers: ip });
    assert.equal(win.status, 429);
    assert.equal(win.body.scope, 'ip');
    assert.ok(Number(win.retry) > 0);
    assert.equal((await r.refused({ headers: { 'fly-client-ip': '198.51.100.9' }, origin: 'https://evil.example' })).status, 403);
    const same = await r.open({ headers: { 'fly-client-ip': '198.51.100.9' }, origin: `http://localhost:${r.port}` });
    same.ws.close();
    assert.equal((await r.refused({ path: '/api/nope' })).status, 404);
  } finally { r.close(); }
  const t = await rig({ streamMaxMs: 250 });
  try {
    const c = await t.started();
    assert.equal(await c.closed, 4001);
    assert.deepEqual(c.of('error'), [{ type: 'error', code: 'max-duration', fatal: true }]);
  } finally { t.close(); }
});

test('protocol: audio or messages before start are fatal, bad JSON and unknown types are not, bad start is fatal', async () => {
  const r = await rig();
  try {
    let c = await r.open();
    c.audio(pcm(3200, 1));
    assert.equal(await c.closed, 4000);
    assert.deepEqual(c.of('error'), [{ type: 'error', code: 'not-started', fatal: true }]);
    c = await r.open();
    c.send({ type: 'start', lang: 'xx' });
    assert.equal(await c.closed, 4000);
    assert.deepEqual(c.of('error'), [{ type: 'error', code: 'bad-start', fatal: true }]);
    c = await r.open();
    c.send({ type: 'start', keyterms: Array.from({ length: 51 }, (_, i) => `n${i}`) });
    assert.equal(await c.closed, 4000);
    c = await r.started();
    c.send('{nope'); c.send({ type: 'dance' }); c.send({ type: 'start', lang: 'hi' });
    await until(() => c.of('error').length === 3, 2000, 'three errors');
    assert.ok(c.of('error').every((e) => e.code === 'bad-message' && e.fatal === false));
    assert.equal(c.ws.readyState, WebSocket.OPEN);
  } finally { r.close(); }
});

test('server close ends live sessions with 1001', async () => {
  const r = await rig();
  try {
    const c = await r.started();
    r.srv.close();
    assert.equal(await c.closed, 1001);
    assert.deepEqual(c.of('error'), [{ type: 'error', code: 'server-closing', fatal: true }]);
  } finally { r.close(); }
});

test('logs: one line per session with counts; never words, audio or keys', async () => {
  const r = await rig();
  r.sarvam.onEnd = (u) => { r.sarvam.send(u, { event: 'transcript.final', utterance_idx: 0, text: SAID, language: 'hi-IN', language_confidence: '0.9' }); setTimeout(() => u.ws.close(1000), 20); };
  try {
    const c = await r.started();
    const frame = pcm(3200, 0x41);
    c.audio(frame);
    r.sarvam.send(r.sarvam.conns[0], { event: 'transcript.partial', utterance_idx: 0, text: 'रमेश को', language: 'hi-IN' });
    await c.wait((m) => m.type === 'partial');
    c.send({ type: 'stop' });
    await c.closed;
    await until(() => r.lines.some((l) => /"path":"\/api\/stream"/.test(l)), 2000, 'the session line');
    const line = JSON.parse(r.lines.find((l) => /"path":"\/api\/stream"/.test(l)));
    assert.equal(line.status, 101);
    assert.equal(line.close, 1000);
    assert.equal(line.frames, 1);
    assert.equal(line.audioBytes, 3200);
    assert.equal(line.partials, 1);
    assert.equal(line.finals, 1);
    assert.equal(line.keyterms, 2);
    const b64 = frame.toString('base64');
    for (const l of r.lines) {
      assert.doesNotMatch(l, /SECRET/);
      assert.doesNotMatch(l, /रमेश|Ramesh|ढाई/);
      assert.ok(!l.includes(b64.slice(0, 40)), 'no audio');
    }
  } finally { r.close(); }
});

test('helpers: the upstream URL and keyterms that fit a URL', () => {
  const u = new URL(sarvamStreamUrl('wss://api.sarvam.ai', { tag: 'hi-IN', mode: 'codemix', silenceMs: 700, keyterms: ['Ramesh'] }));
  assert.equal(u.origin + u.pathname, 'wss://api.sarvam.ai/speech-to-text-realtime/ws');
  assert.equal(u.searchParams.get('silence_duration_ms'), '700');
  const long = streamKeyterms(Array.from({ length: 50 }, (_, i) => `रमेश पाटील ${'क'.repeat(40)} ${i}`));
  assert.ok(long.length < 50 && long.length > 0);
  assert.ok(encodeURIComponent(JSON.stringify(long)).length <= 6000);
  assert.deepEqual(streamKeyterms(undefined), []);
  assert.equal(streamKeyterms('x'), null);
});

// ---------- press and hold ----------
const frames = (n, from, size = 3200) => Array.from({ length: n }, (_, i) => pcm(size, (from + i) % 256));
async function sendAll(c, list) { for (const f of list) c.audio(f); }

test('hold: 0.6 s pre-roll + the held audio, re-transcribed whole in the most confident language, read with held: true', async () => {
  const r = await rig();
  try {
    const c = await r.started();
    const up = r.sarvam.conns[0];
    const before = frames(30, 0), during = frames(5, 100);
    await sendAll(c, before);
    await until(() => up.got.filter((m) => m.event === 'audio_input').length === 30, 2000, 'pre-roll frames upstream');
    c.send({ type: 'hold', state: 'start' });
    await sendAll(c, during);
    await until(() => up.got.filter((m) => m.event === 'audio_input').length === 35, 2000, 'held frames upstream');
    r.sarvam.send(up, { event: 'transcript.partial', utterance_idx: 0, text: 'रमेश', language: 'mr-IN' });
    r.sarvam.send(up, { event: 'transcript.final', utterance_idx: 0, text: 'रमेश को', language: 'hi-IN', language_confidence: '0.61' });
    r.sarvam.send(up, { event: 'transcript.final', utterance_idx: 1, text: 'तीनशे उधार', language: 'mr-IN', language_confidence: '0.92' });
    await until(() => c.of('reading').length === 2, 2000, 'readings of the finals in the hold');
    c.send({ type: 'hold', state: 'end' });
    const held = await c.wait((m) => m.type === 'held', 3000, 'held');
    assert.ok(up.got.some((m) => m.event === 'flush'), 'Sarvam flushed on release');
    assert.equal(r.gemini.stt.length, 1);
    const stt = r.gemini.stt[0];
    assert.equal(stt.key, SARVAM_KEY);
    assert.equal(stt.model, 'saaras:v4');
    assert.equal(stt.mode, 'transcribe');
    assert.equal(stt.language, 'mr-IN', 'the most confident language of the finals');
    assert.equal(stt.type, 'audio/wav');
    assert.equal(stt.bytes.toString('latin1', 0, 4), 'RIFF');
    assert.equal(stt.bytes.readUInt32LE(24), 16000);
    assert.equal(stt.bytes.readUInt16LE(22), 1);
    assert.deepEqual(stt.bytes.subarray(44), Buffer.concat([...before.slice(24), ...during]), 'the last 0.6 s before the press, then the hold');
    assert.deepEqual(JSON.parse(stt.keyterms), ['Ramesh Patil', 'रमेश']);
    assert.equal(held.seq, 1, 'the last final in the hold');
    assert.equal(held.text, 'रमेश को तीन सौ उधार');
    assert.equal(held.lang, 'mr');
    assert.equal(held.langConfidence, 0.92);
    assert.equal(held.reading.whoId, 'c1');
    assert.equal(held.fallback, undefined);
    const call = r.gemini.calls.find((x) => x.text === 'रमेश को तीन सौ उधार');
    const sent = call.body.contents[0].parts.map((x) => x.text).join('\n');
    assert.match(sent, /pressed and held/);
    assert.match(sent, /"held":true/);
    assert.ok(c.of('reading').every((m) => m.inHold === true), 'readings of finals inside the hold are marked');
    r.sarvam.send(up, { event: 'transcript.final', utterance_idx: 2, text: 'इमरान', language: 'hi-IN', language_confidence: '0.9' });
    const after = await c.wait((m) => m.type === 'reading' && m.seq === 2);
    assert.equal(after.inHold, undefined, 'ambient readings go on unmarked');
  } finally { r.close(); }
});

test('hold: release waits for the final of words still open (flush), and that final counts', async () => {
  const r = await rig();
  r.sarvam.onFlush = (u) => setTimeout(() => r.sarvam.send(u, { event: 'transcript.final', utterance_idx: 0, text: 'ইমরান', language: 'bn-IN', language_confidence: '0.88' }), 60);
  try {
    const c = await r.started();
    c.send({ type: 'hold', state: 'start' });
    await sendAll(c, frames(3, 1));
    r.sarvam.send(r.sarvam.conns[0], { event: 'transcript.partial', utterance_idx: 0, text: 'ইম', language: 'bn-IN' });
    await c.wait((m) => m.type === 'partial');
    c.send({ type: 'hold', state: 'end' });
    const held = await c.wait((m) => m.type === 'held', 3000, 'held');
    assert.equal(r.gemini.stt[0].language, 'bn-IN');
    assert.equal(held.lang, 'bn');
    assert.equal(held.seq, 0);
    assert.equal((await c.wait((m) => m.type === 'reading' && m.final)).inHold, true);
  } finally { r.close(); }
});

test('hold: no language heard -> the session language; REST failure -> the finals joined, fallback: true', async () => {
  const r = await rig();
  r.gemini.sttFail = 500;
  try {
    const c = await r.started({ lang: 'ta' });
    c.send({ type: 'hold', state: 'start' });
    await sendAll(c, frames(4, 7));
    const up = r.sarvam.conns[0];
    r.sarvam.send(up, { event: 'transcript.final', utterance_idx: 0, text: 'Ramesh', language_confidence: null });
    r.sarvam.send(up, { event: 'transcript.final', utterance_idx: 1, text: '250 kadan', language_confidence: null });
    await until(() => c.of('final').length === 2, 2000, 'finals');
    c.send({ type: 'hold', state: 'end' });
    const held = await c.wait((m) => m.type === 'held', 3000, 'held');
    assert.equal(r.gemini.stt[0].language, 'ta-IN', 'the session language');
    assert.equal(held.fallback, true);
    assert.equal(held.text, 'Ramesh 250 kadan');
    assert.equal(held.lang, 'ta');
    assert.equal(held.reading.whoId, 'c1');
    assert.equal(held.reading.amount, 250);
  } finally { r.close(); }
  const a = await rig();
  try {
    const c = await a.started({ context: { ...CONTEXT, lang: 'gu' } });
    c.send({ type: 'hold', state: 'start' });
    await sendAll(c, frames(2, 3));
    c.send({ type: 'hold', state: 'end' });
    await c.wait((m) => m.type === 'held', 3000, 'held');
    assert.equal(a.gemini.stt[0].language, 'gu-IN', 'auto with no confident language: an Indian app language is the prior (never English)');
  } finally { a.close(); }
});

test('hold: capped at the limit (memory only), capped: true; empty holds and bad hold messages', async () => {
  const r = await rig({ holdMaxMs: 500 });
  try {
    const c = await r.started();
    c.send({ type: 'hold', state: 'end' });
    await c.wait((m) => m.type === 'error' && m.code === 'bad-message');
    c.send({ type: 'hold', state: 'start' });
    c.send({ type: 'hold', state: 'start' });
    c.send({ type: 'hold', state: 'sideways' });
    await until(() => c.of('error').length === 3, 2000, 'bad hold messages');
    await sendAll(c, frames(10, 50));
    await until(() => r.sarvam.conns[0].got.filter((m) => m.event === 'audio_input').length === 10, 2000, 'frames upstream');
    c.send({ type: 'hold', state: 'end' });
    const held = await c.wait((m) => m.type === 'held', 3000, 'held');
    assert.equal(held.capped, true);
    assert.equal(r.gemini.stt[0].bytes.length - 44, 16000, '500 ms of PCM kept, no more');
    assert.deepEqual(r.gemini.stt[0].bytes.subarray(44), Buffer.concat(frames(5, 50)));
  } finally { r.close(); }
  const e = await rig();
  try {
    const c = await e.started();
    c.send({ type: 'hold', state: 'start' });
    c.send({ type: 'hold', state: 'end' });
    const held = await c.wait((m) => m.type === 'held', 3000, 'held');
    assert.deepEqual(held, { type: 'held', seq: 0, text: '', lang: 'hi', langConfidence: null, reading: null, fallback: true });
    assert.equal(e.gemini.stt.length, 0, 'no audio: no REST call');
    const cfg = await (await fetch(e.httpBase + '/api/config')).json();
    assert.equal(cfg.hold, true);
  } finally { e.close(); }
});

test('hold: stop during a hold ends it; held arrives before the close; logs carry counts only', async () => {
  const r = await rig();
  try {
    const c = await r.started();
    c.send({ type: 'hold', state: 'start' });
    const f = frames(3, 0x41);
    await sendAll(c, f);
    await until(() => r.sarvam.conns[0].got.filter((m) => m.event === 'audio_input').length === 3, 2000, 'frames');
    c.send({ type: 'stop' });
    assert.equal(await c.closed, 1000);
    assert.equal(c.of('held').length, 1);
    const line = await until(() => r.lines.find((l) => /"path":"\/api\/stream"/.test(l)), 2000, 'session line');
    const o = JSON.parse(line);
    assert.equal(o.holds, 1);
    assert.equal(o.holdBytes, 9600);
    const b64 = Buffer.concat(f).toString('base64');
    for (const l of r.lines) { assert.ok(!l.includes(b64.slice(0, 40))); assert.doesNotMatch(l, /रमेश|SECRET/); }
  } finally { r.close(); }
});

test('holdLanguage and wav16k', () => {
  assert.deepEqual(holdLanguage([{ lang: 'hi', conf: 0.6 }, { lang: 'mr', conf: 0.9 }, { lang: 'hi', conf: null }], 'en'), { lang: 'mr', conf: 0.9 });
  assert.deepEqual(holdLanguage([{ lang: 'ta', conf: null }, { lang: 'ta', conf: null }, { lang: 'te', conf: null }], 'en'), { lang: 'ta', conf: null });
  assert.deepEqual(holdLanguage([{ lang: null, conf: 0.9 }], 'kn'), { lang: 'kn', conf: null });
  assert.deepEqual(holdLanguage([], null), { lang: null, conf: null });
  const w = wav16k(Buffer.alloc(320, 1));
  assert.equal(w.length, 364);
  assert.equal(w.toString('latin1', 8, 12), 'WAVE');
  assert.equal(w.readUInt32LE(40), 320);
  assert.equal(w.readUInt32LE(28), 32000);
});

test('rms16: silence is quiet, a voice-like signal is not', () => {
  assert.equal(rms16(Buffer.alloc(3200)), 0);
  const tone = Buffer.alloc(3200);
  for (let i = 0; i < 1600; i++) tone.writeInt16LE(Math.round(3000 * Math.sin(i / 5)), i * 2);
  assert.ok(rms16(tone) > HOLD.silenceRms);
});
