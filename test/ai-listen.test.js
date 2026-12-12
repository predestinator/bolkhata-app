// AI listening: POST /api/listen on the server (Sarvam STT, auto language detection, English translation) against a
// local fake Sarvam, and the app's 'ai' provider against fakes of MediaRecorder, getUserMedia and SpeechRecognition.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer, sniffAudio, cleanKeyterms } from '../server.js';

const KEY = 'sk-sarvam-LISTEN-SECRET-77';
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(60, 7)]);
const TA = 'ரமேஷுக்கு 200 கடன்';
const listen = (s) => new Promise((r) => s.listen(0, () => r(`http://localhost:${s.address().port}`)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeSarvam() {
  const s = http.createServer(async (req, res) => {
    const parts = []; for await (const c of req) parts.push(c);
    const form = await new Request('http://x/', { method: 'POST', headers: { 'content-type': req.headers['content-type'] }, body: Buffer.concat(parts) }).formData();
    const file = form.get('file');
    const call = { url: req.url, key: req.headers['api-subscription-key'], model: form.get('model'), mode: form.get('mode'), language_code: form.get('language_code'),
      keyterms: form.get('keyterms'), file: { type: file.type, name: file.name, size: file.size } };
    s.calls.push(call);
    s.active++; s.maxActive = Math.max(s.maxActive, s.active);
    await sleep(s.delay);
    s.active--;
    const fail = s.fail[call.mode];
    if (fail) { res.writeHead(fail, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'no ' + KEY, code: 'rate_limit_exceeded_error' } })); }
    const lang = call.language_code === 'unknown' ? s.detect : call.language_code;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(call.mode === 'translate'
      ? { request_id: 't', transcript: ' Give Ramesh 200 on credit ', language_code: lang }
      : { request_id: 's', transcript: s.say, language_code: lang, language_probability: call.language_code === 'unknown' ? 0.93 : null }));
  });
  Object.assign(s, { calls: [], fail: {}, delay: 30, active: 0, maxActive: 0, detect: 'ta-IN', say: ` ${TA} ` });
  return s;
}

async function rig(opts = {}) {
  const up = fakeSarvam(), upBase = await listen(up);
  const lines = [];
  const srv = createServer({ key: '', geminiKey: '', sarvamKey: KEY, sarvamBase: upBase, logger: (o) => lines.push(JSON.stringify(o)), ...opts });
  const base = await listen(srv);
  const post = (fields = {}, { audio = WEBM, type = 'audio/webm', name = 'speech.webm', headers = {} } = {}) => {
    const fd = new FormData();
    if (audio) fd.append('audio', new Blob([audio], { type }), name);
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    return fetch(base + '/api/listen', { method: 'POST', body: fd, headers });
  };
  return { up, srv, base, lines, post, close: () => { srv.close(); up.close(); } };
}

test('listen: auto-detects the language, translates to English in parallel, passes customer names, logs no content', async () => {
  const r = await rig();
  try {
    const res = await r.post({ lang: 'auto', keyterms: JSON.stringify(['Ramesh Patil', 'रमेश पाटील', 'Ramesh Patil', 7]), english: '1' });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), { text: TA, lang: 'ta', aiLang: 'ta-IN', prob: 0.93, english: 'Give Ramesh 200 on credit' });
    assert.equal(r.up.calls.length, 2);
    assert.deepEqual(r.up.calls.map((c) => c.mode).sort(), ['transcribe', 'translate']);
    assert.equal(r.up.maxActive, 2, 'transcription and translation run at the same time');
    for (const c of r.up.calls) {
      assert.equal(c.url, '/speech-to-text'); assert.equal(c.key, KEY); assert.equal(c.model, 'saaras:v4');
      assert.equal(c.language_code, 'unknown'); assert.deepEqual(JSON.parse(c.keyterms), ['Ramesh Patil', 'रमेश पाटील']);
      assert.deepEqual(c.file, { type: 'audio/webm', name: 'audio.webm', size: WEBM.length });
    }
    for (const l of r.lines) {
      assert.doesNotMatch(l, /SECRET/, 'no key in logs');
      assert.doesNotMatch(l, /ரமேஷ|Ramesh|रमेश/, 'no transcript, translation or names in logs');
    }
    const log = JSON.parse(r.lines.find((l) => l.includes('/api/listen')));
    assert.equal(log.status, 200); assert.equal(log.audioBytes, WEBM.length); assert.equal(log.heardLang, 'ta-IN');
    assert.equal(log.textChars, TA.length); assert.equal(log.keyterms, 2); assert.equal(log.english, true);
  } finally { r.close(); }
});

test('listen: a chosen language goes to Sarvam as its tag (Odia od-IN), one call without english; Safari m4a is fine', async () => {
  const r = await rig();
  try {
    r.up.say = 'ରମେଶଙ୍କୁ 200';
    const res = await r.post({ lang: 'or' });
    assert.equal(res.status, 200);
    const j = await res.json();
    assert.deepEqual(j, { text: 'ରମେଶଙ୍କୁ 200', lang: 'or', aiLang: 'od-IN', prob: null });
    assert.equal('english' in j, false);
    assert.equal(r.up.calls.length, 1); assert.equal(r.up.calls[0].language_code, 'od-IN'); assert.equal(r.up.calls[0].keyterms, null);
    const m4a = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypM4A '), Buffer.alloc(40)]);
    const s = await r.post({}, { audio: m4a, type: 'application/octet-stream', name: 'rec.bin' });
    assert.equal(s.status, 200, 'the container is judged by its bytes'); assert.equal(r.up.calls.at(-1).file.type, 'audio/mp4');
    r.up.detect = 'xx-YY';
    assert.deepEqual(await (await r.post({ lang: 'auto' })).json(), { text: 'ରମେଶଙ୍କୁ 200', lang: null, aiLang: 'xx-YY', prob: 0.93 }, 'a language we do not speak is null');
  } finally { r.close(); }
});

test('listen: 400 bad fields, 405, 413 too big, 415 not audio or not multipart, 503 without a key', async () => {
  const r = await rig({ quiet: true });
  try {
    assert.equal((await fetch(r.base + '/api/listen')).status, 405);
    assert.equal((await r.post({ lang: 'auto' }, { audio: null })).status, 400, 'no audio');
    assert.equal((await r.post({ lang: 'xx' })).status, 400, 'unknown language');
    assert.equal((await r.post({ keyterms: 'Ramesh' })).status, 400, 'keyterms not JSON');
    assert.equal((await r.post({ keyterms: '{"a":1}' })).status, 400, 'keyterms not an array');
    assert.equal((await r.post({}, { audio: Buffer.from('hello, this is not audio at all'), type: 'audio/webm' })).status, 415);
    assert.equal((await fetch(r.base + '/api/listen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 415);
    const big = Buffer.concat([WEBM, Buffer.alloc(2 * 1024 * 1024)]);
    assert.equal((await r.post({}, { audio: big })).status, 413);
    const huge = Buffer.concat([WEBM, Buffer.alloc(3 * 1024 * 1024)]);
    assert.equal((await r.post({}, { audio: huge })).status, 413);
    assert.equal(r.up.calls.length, 0, 'nothing reached Sarvam');
  } finally { r.close(); }
  const keyless = createServer({ quiet: true, sarvamKey: '', geminiKey: '' }); const kb = await listen(keyless);
  try {
    const fd = new FormData(); fd.append('audio', new Blob([WEBM]), 'a.webm');
    const x = await fetch(kb + '/api/listen', { method: 'POST', body: fd });
    assert.equal(x.status, 503); assert.deepEqual(await x.json(), { error: 'no-ai' });
  } finally { keyless.close(); }
});

test('listen: upstream failure 502, slow 504, a failed translation still returns the transcript, rate limit 429', async () => {
  const r = await rig({ sarvamTimeoutMs: 200, listenLimit: 4 });
  try {
    r.up.fail = { transcribe: 500 };
    const bad = await r.post({ english: '1' });
    assert.equal(bad.status, 502); const body = await bad.text();
    assert.deepEqual(JSON.parse(body), { error: 'upstream' }); assert.doesNotMatch(body, /SECRET|rate_limit/);
    r.up.fail = { translate: 429 };
    const half = await r.post({ english: '1' });
    assert.equal(half.status, 200); assert.deepEqual(await half.json(), { text: TA, lang: 'ta', aiLang: 'ta-IN', prob: 0.93, english: null });
    r.up.fail = {}; r.up.delay = 500;
    const slow = await r.post({});
    assert.equal(slow.status, 504); assert.deepEqual(await slow.json(), { error: 'upstream-timeout' });
    r.up.delay = 0;
    assert.equal((await r.post({})).status, 200);
    const limited = await r.post({});
    assert.equal(limited.status, 429); assert.ok(Number(limited.headers.get('retry-after')) > 0);
    for (const l of r.lines) assert.doesNotMatch(l, /SECRET/);
    assert.ok(r.lines.map((l) => JSON.parse(l)).some((l) => l.status === 502 && l.upstream === 500));
  } finally { r.close(); }
});

test('sniffing and keyterm cleaning', () => {
  assert.equal(sniffAudio(WEBM).type, 'audio/webm');
  assert.equal(sniffAudio(Buffer.from('OggS\0\x02aaaaaaaaaa')).type, 'audio/ogg');
  assert.equal(sniffAudio(Buffer.from('RIFF\0\0\0\0WAVEfmt ')).type, 'audio/wav');
  assert.equal(sniffAudio(Buffer.from('ID3\x04\0\0\0\0\0\0\0\0')).type, 'audio/mpeg');
  assert.equal(sniffAudio(Buffer.from([0xff, 0xf1, 0x50, 0x80, 0, 0, 0, 0, 0, 0, 0, 0])).type, 'audio/aac');
  assert.equal(sniffAudio(Buffer.from([0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0, 0, 0, 0, 0])).type, 'audio/mpeg');
  assert.equal(sniffAudio(Buffer.from('<html><body>hi</body>')), null);
  assert.equal(sniffAudio(Buffer.from('%PDF-1.7 aaaaaa')), null);
  const many = Array.from({ length: 60 }, (_, i) => `Customer ${i}`);
  assert.equal(cleanKeyterms(many).length, 50);
  assert.equal(cleanKeyterms(['x'.repeat(80)])[0].length, 64);
  assert.deepEqual(cleanKeyterms([' Ramesh  Patil ', 'ramesh patil', '', null, 3]), ['Ramesh Patil']);
  assert.equal(cleanKeyterms('Ramesh'), null);
});

// ---------- the app's 'ai' provider ----------
const g = globalThis;
g.window = g;
const STT = await import('../src/stt.js');
const V = await import('../src/voice.js');

class Phrase { constructor(p, b) { this.phrase = p; this.boost = b; } }
function fakeSR() {
  const made = [];
  class SR {
    constructor() { made.push(this); this.processLocally = false; this.phrases = []; }
    start() { this.started = true; }
    stop() { const f = this.onend; this.onend = null; f?.(); }
    emit(text, isFinal = false) { this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal })] }); }
  }
  SR.made = made;
  return SR;
}
class FakeMR {
  static isTypeSupported(t) { return FakeMR.types.includes(t); }
  constructor(stream, opts) { this.stream = stream; this.mimeType = opts?.mimeType || ''; this.state = 'inactive'; FakeMR.last = this; }
  start(slice) { this.state = 'recording'; this.slice = slice; }
  stop() {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    setTimeout(() => { if (FakeMR.bytes) this.ondataavailable?.({ data: new Blob([FakeMR.bytes], { type: this.mimeType || 'audio/webm' }) }); this.onstop?.(); }, 1);
  }
}
const tracks = [];
function stubBrowser({ online = true, recorder = true, mic = true } = {}) {
  tracks.length = 0;
  FakeMR.types = ['audio/webm;codecs=opus', 'audio/webm']; FakeMR.bytes = WEBM; FakeMR.last = null;
  g.MediaRecorder = recorder ? FakeMR : undefined;
  const getUserMedia = async () => {
    if (!mic) throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    const t = { stopped: false, stop() { this.stopped = true; } }; tracks.push(t);
    return { getTracks: () => [t] };
  };
  Object.defineProperty(g, 'navigator', { value: { onLine: online, mediaDevices: { getUserMedia } }, configurable: true, writable: true });
  g.SpeechRecognition = fakeSR(); g.SpeechRecognitionPhrase = Phrase;
  delete g.AudioContext;
}
const heardReply = { text: TA, lang: 'ta', aiLang: 'ta-IN', prob: 0.93, english: 'Give Ramesh 200 on credit' };
function fakeFetch(reply = heardReply, status = 200) {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, init }); if (status === 'throw') throw new TypeError('offline'); return new Response(JSON.stringify(reply), { status, headers: { 'Content-Type': 'application/json' } }); };
  f.calls = calls;
  return f;
}
function run(p, opts = {}) {
  const got = { interim: [], finals: [], errors: [], working: [] };
  got.ended = new Promise((resolve) => p.start({ lang: 'hi-IN', hints: ['Ramesh Patil'], keyterms: ['Ramesh Patil', 'रमेश पाटील'], ...opts,
    onInterim: (t) => got.interim.push(t), onFinal: (t, h) => got.finals.push([t, h]), onError: (e) => got.errors.push(e),
    onWorking: (w) => got.working.push(w), onEnd: resolve }));
  return got;
}
const tick = () => sleep(5);

beforeEach(() => { stubBrowser(); STT._resetAiListen(); STT.AI_LISTEN.maxMs = 28000; });

test('ai provider: live words from the recognizer, then the recording goes to api/listen and the AI text wins', async () => {
  const f = fakeFetch();
  const p = STT.aiProvider({ local: true, fetchImpl: f });
  const got = run(p);
  await tick();
  const rec = g.SpeechRecognition.made[0];
  assert.ok(rec?.started, 'the live recognizer runs alongside the recording'); assert.equal(rec.processLocally, true, 'on-device when local');
  assert.equal(FakeMR.last.state, 'recording'); assert.equal(FakeMR.last.mimeType, 'audio/webm;codecs=opus');
  rec.emit('रमेश को'); rec.emit('रमेश को 200 उधार', true);
  assert.deepEqual(got.interim, ['रमेश को', 'रमेश को 200 उधार']);
  rec.stop(); // the recognizer heard the end of the sentence
  await got.ended;
  assert.equal(FakeMR.last.state, 'inactive'); assert.ok(tracks.every((t) => t.stopped), 'the mic is released');
  assert.equal(f.calls.length, 1);
  const { url, init } = f.calls[0];
  assert.equal(url, 'api/listen'); assert.equal(init.method, 'POST');
  const fd = init.body;
  assert.equal(fd.get('lang'), 'auto'); assert.equal(fd.get('english'), '1');
  assert.deepEqual(JSON.parse(fd.get('keyterms')), ['Ramesh Patil', 'रमेश पाटील']);
  assert.equal(fd.get('audio').name, 'speech.webm'); assert.equal(fd.get('audio').type, 'audio/webm;codecs=opus'); assert.equal(fd.get('audio').size, WEBM.length);
  assert.deepEqual(got.finals, [[TA, { ...heardReply, source: 'ai' }]]);
  assert.deepEqual(got.working, [true, false]);
  assert.deepEqual(got.errors, []);
});

test('ai provider: on any AI failure the live recognizer\'s text is the result, and AI listening backs off', async () => {
  for (const status of [502, 'throw']) {
    STT._resetAiListen(); stubBrowser();
    const p = STT.aiProvider({ fetchImpl: fakeFetch(heardReply, status) });
    const got = run(p);
    await tick();
    const rec = g.SpeechRecognition.made[0];
    rec.emit('रमेश को 200 उधार', true); rec.stop();
    await got.ended;
    assert.deepEqual(got.finals, [['रमेश को 200 उधार', { text: 'रमेश को 200 उधार', lang: null, aiLang: null, prob: null, english: null, source: 'browser' }]], String(status));
    assert.equal(STT.aiListenReady({ ai: true }), false, 'the next minute uses the recognizer alone');
  }
  STT._resetAiListen();
  assert.equal(STT.aiListenReady({ ai: true }), true);
  stubBrowser();
  const empty = run(STT.aiProvider({ fetchImpl: fakeFetch({ text: '  ', lang: null }) }));
  await tick(); g.SpeechRecognition.made[0].emit('रमेश', true); g.SpeechRecognition.made[0].stop();
  await empty.ended;
  assert.equal(empty.finals[0][0], 'रमेश', 'an empty AI transcript keeps the live text');
  assert.equal(STT.aiListenReady({ ai: true }), true, 'an empty answer is not a failure');
});

test('ai provider: caps the recording, stops on stop(), works without a recognizer, reports a refused mic', async () => {
  STT.AI_LISTEN.maxMs = 150;
  const f = fakeFetch();
  const capped = run(STT.aiProvider({ fetchImpl: f }));
  await capped.ended; // the recognizer never ended on its own
  assert.equal(f.calls.length, 1); assert.equal(capped.finals[0][0], TA);

  STT.AI_LISTEN.maxMs = 28000;
  delete g.SpeechRecognition;
  const f2 = fakeFetch();
  const p = STT.aiProvider({ fetchImpl: f2 });
  const alone = run(p);
  await tick();
  assert.equal(FakeMR.last.state, 'recording');
  p.stop();
  await alone.ended;
  assert.equal(f2.calls.length, 1); assert.equal(alone.finals[0][1].lang, 'ta');

  stubBrowser({ mic: false });
  const refused = run(STT.aiProvider({ fetchImpl: fakeFetch() }));
  await refused.ended;
  assert.deepEqual(refused.errors, ['not-allowed']); assert.equal(refused.finals.length, 0);

  stubBrowser(); FakeMR.bytes = null;
  const f3 = fakeFetch();
  const silent = run(STT.aiProvider({ fetchImpl: f3 }));
  await tick(); g.SpeechRecognition.made[0].stop();
  await silent.ended;
  assert.equal(f3.calls.length, 0, 'nothing recorded, nothing sent'); assert.equal(silent.finals.length, 0);
});

test('pickProvider: auto and ai prefer the AI when online with the key and a recorder; otherwise the old order', () => {
  assert.equal(STT.pickProvider('auto', { ai: true }, 'available').id, 'ai');
  assert.equal(STT.pickProvider('auto', { ai: true, wispr: true }, 'unsupported').id, 'ai');
  assert.equal(STT.pickProvider('ai', { ai: true }).id, 'ai');
  assert.equal(STT.pickProvider('browser', { ai: true }).id, 'browser');
  assert.equal(STT.pickProvider('local', { ai: true }).id, 'local');
  assert.equal(STT.pickProvider('wispr', { ai: true }).id, 'wispr');
  assert.equal(STT.pickProvider('auto', { ai: false }, 'available').id, 'local');
  assert.equal(STT.pickProvider('ai', { ai: false }, 'unsupported').id, 'browser');
  stubBrowser({ online: false });
  assert.equal(STT.pickProvider('auto', { ai: true }, 'available').id, 'local', 'offline');
  stubBrowser({ recorder: false });
  assert.equal(STT.pickProvider('auto', { ai: true }, 'unsupported').id, 'browser', 'no MediaRecorder');
  FakeMR.types = []; g.MediaRecorder = FakeMR; assert.equal(STT.recorderType(), '');
  FakeMR.types = ['audio/mp4']; assert.equal(STT.recorderType(), 'audio/mp4');
});

test('keyterms: full names, then Devanagari spellings; unique, trimmed, at most 50', () => {
  const C = [{ name: 'Ramesh Patil', nameDev: 'रमेश पाटील' }, { name: 'ramesh patil' }, { name: 'Sunita  Jadhav', nameDev: null }];
  assert.deepEqual(STT.keytermsFrom(C), ['Ramesh Patil', 'Sunita Jadhav', 'रमेश पाटील']);
  assert.equal(STT.keytermsFrom(Array.from({ length: 80 }, (_, i) => ({ name: 'C' + i }))).length, 50);
  assert.equal(STT.keytermsFrom([{ name: 'x'.repeat(90) }])[0].length, 64);
});

test('voice.js hands the heard language to the app with the final text', async () => {
  const finals = [];
  V.initVoice({ onFinal: (text, via, heard) => finals.push({ text, via, heard }), onState() {}, onInterim() {}, onError() {} });
  const f = fakeFetch();
  let ended;
  const done = new Promise((r) => { ended = r; });
  V.initVoice({ onState: (s) => { if (s === 'idle') ended(); } });
  assert.equal(V.listen(STT.aiProvider({ fetchImpl: f })), true);
  assert.equal(V.providerId(), 'ai');
  await tick();
  g.SpeechRecognition.made[0].emit('रमेश को 200', true); g.SpeechRecognition.made[0].stop();
  await done;
  assert.deepEqual(finals, [{ text: TA, via: 'voice', heard: { ...heardReply, source: 'ai' } }]);
  const sent = JSON.parse(f.calls[0].init.body.get('keyterms'));
  assert.ok(sent.includes('Ramesh Patil') && sent.length <= 50, 'the shop\'s customer names go along');
});

// ---------- partial transcripts (partial=1) ----------
test('listen partial=1: one Sarvam call (transcribe, language auto), never a translation, same limits, no content in logs', async () => {
  const r = await rig();
  try {
    const res = await r.post({ lang: 'auto', partial: '1', english: '1', keyterms: JSON.stringify(['Ramesh Patil']) });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const j = await res.json();
    assert.deepEqual(j, { text: TA, lang: 'ta', aiLang: 'ta-IN', prob: 0.93 }, 'no english, even when asked');
    assert.equal(r.up.calls.length, 1, 'one upstream call');
    assert.equal(r.up.calls[0].mode, 'transcribe'); assert.equal(r.up.calls[0].language_code, 'unknown', 'the language is still detected');
    assert.deepEqual(JSON.parse(r.up.calls[0].keyterms), ['Ramesh Patil']);
    const big = Buffer.concat([WEBM, Buffer.alloc(2 * 1024 * 1024)]);
    assert.equal((await r.post({ partial: '1' }, { audio: big })).status, 413, 'same size limit');
    assert.equal((await r.post({ partial: '1' }, { audio: Buffer.from('hello, this is not audio at all') })).status, 415, 'same type check');
    assert.equal(r.up.calls.length, 1);
    const log = JSON.parse(r.lines.find((l) => l.includes('/api/listen')));
    assert.equal(log.partial, true); assert.equal(log.english, false); assert.equal(log.status, 200); assert.equal(log.textChars, TA.length);
    for (const l of r.lines) { assert.doesNotMatch(l, /SECRET/); assert.doesNotMatch(l, /ரமேஷ|Ramesh/, 'no text or names in logs'); }
  } finally { r.close(); }
});

test('listen partial=1 has its own, larger per-IP bucket: partials never spend the final requests', async () => {
  const r = await rig({ quiet: true, listenLimit: 1, listenPartialLimit: 3 });
  try {
    for (let i = 0; i < 3; i++) assert.equal((await r.post({ partial: '1' })).status, 200, `partial ${i + 1}`);
    const limited = await r.post({ partial: '1' });
    assert.equal(limited.status, 429); assert.ok(Number(limited.headers.get('retry-after')) > 0);
    assert.equal((await r.post({ english: '1' })).status, 200, 'the final request still goes through');
    assert.equal((await r.post({ english: '1' })).status, 429, 'the final bucket is its own');
    assert.equal(r.up.calls.length, 3 + 2, 'three partials, then one final (transcribe + translate)');
  } finally { r.close(); }
});

test('listen partial=1 through Gemini: the transcript without English, the language check still runs', async () => {
  const calls = [];
  const up = http.createServer(async (req, res) => {
    const parts = []; for await (const c of req) parts.push(c);
    const body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    calls.push({ url: req.url, body });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url === '/v1beta/decisions') return res.end(JSON.stringify({ answers: { lang: { type: 'choice', choice: 'ta', probabilities: { ta: 0.9, hi: 0.1 } } } }));
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ transcript: TA }) }] } }] }));
  });
  const srv = createServer({ quiet: true, key: '', sarvamKey: '', geminiKey: 'g-key', geminiBase: await listen(up) });
  const base = await listen(srv);
  try {
    const fd = new FormData(); fd.append('audio', new Blob([WEBM]), 'a.webm'); fd.append('partial', '1'); fd.append('english', '1');
    const res = await fetch(base + '/api/listen', { method: 'POST', body: fd });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { text: TA, lang: 'ta', aiLang: 'ta-IN', prob: 0.9 });
    const gen = calls.find((c) => c.url.includes(':generateContent'));
    assert.deepEqual(Object.keys(gen.body.generationConfig.responseSchema.properties), ['transcript'], 'no English asked for');
    assert.doesNotMatch(gen.body.contents[0].parts[1].text, /^english:/m);
    assert.equal(calls.filter((c) => c.url === '/v1beta/decisions').length, 1, 'the language check');
  } finally { srv.close(); up.close(); }
});
