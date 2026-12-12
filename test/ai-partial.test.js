// Partial AI transcripts while the owner talks: the 'ai' provider posts the recording so far to api/listen with
// partial=1 once ~1.2 s of speech is in, then every ~1.5 s, one in flight with the stale one aborted, and shows the text
// through onInterim (source 'ai-partial'). The live recognizer's words win while it agrees with the AI on the language.
// Cost guards: off unless asked (voice.js: api/config ai), none after 28 s, offline or after a failure. Fakes of
// MediaRecorder (emits a chunk every timeslice), getUserMedia, SpeechRecognition and fetch (honours abort); the timings
// are shortened.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis;
g.window = g;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, ms = 3000, what = 'condition') {
  const end = Date.now() + ms;
  while (!cond()) { if (Date.now() > end) throw new Error('timed out waiting for ' + what); await sleep(3); }
}

const HEAD = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(40, 7)]);
class FakeMR {
  static isTypeSupported(t) { return ['audio/webm;codecs=opus', 'audio/webm'].includes(t); }
  constructor(stream, opts) { this.mimeType = opts?.mimeType || ''; this.state = 'inactive'; FakeMR.made.push(this); }
  start(slice) { this.state = 'recording'; this.slice = slice; this.n = 0; this.timer = setInterval(() => this.emit(), slice); }
  emit() { this.ondataavailable?.({ data: new Blob([this.n++ === 0 ? HEAD : Buffer.alloc(50, this.n)], { type: this.mimeType }) }); }
  stop() { if (this.state === 'inactive') return; this.state = 'inactive'; clearInterval(this.timer); setTimeout(() => { this.emit(); this.onstop?.(); }, 1); }
}
function fakeSR({ fail = null } = {}) {
  const made = [];
  class SR {
    constructor() { made.push(this); this.phrases = []; }
    start() { this.started = true; if (fail) setTimeout(() => { this.onerror?.({ error: fail }); const f = this.onend; this.onend = null; f?.(); }, 1); }
    stop() { const f = this.onend; this.onend = null; f?.(); }
    abort() { this.aborted = true; this.onerror?.({ error: 'aborted' }); const f = this.onend; this.onend = null; f?.(); }
    emit(text, isFinal = false) { this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal })] }); }
  }
  SR.made = made;
  return SR;
}
function stub({ sr = true, srFail = null } = {}) {
  FakeMR.made = []; g.MediaRecorder = FakeMR;
  if (sr) g.SpeechRecognition = fakeSR({ fail: srFail }); else delete g.SpeechRecognition;
  delete g.AudioContext; // no level meter: speech is timed from the start of the recording
  const getUserMedia = async () => ({ getTracks: () => [{ stop() {} }] });
  Object.defineProperty(g, 'navigator', { value: { onLine: true, mediaDevices: { getUserMedia } }, configurable: true, writable: true });
}

const FINAL = { text: 'रमेश को 200 उधार', lang: 'hi', aiLang: 'hi-IN', prob: 0.95, english: 'Ramesh 200 on credit' };
const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
/** api/listen: partials answer after partialMs (or never, until aborted) with the head of `replies`; finals with FINAL. */
function fakeNet() {
  const n = { calls: [], partialMs: 5, replies: [{ text: 'रमेश को', lang: 'hi', aiLang: 'hi-IN', prob: 0.8 }], partialStatus: 200, finalStatus: 200 };
  n.fetch = async (url, init = {}) => {
    const fd = init.body, partial = fd?.get?.('partial') === '1';
    const c = { url, partial, english: fd?.get?.('english') ?? null, lang: fd?.get?.('lang') ?? null, size: fd?.get?.('audio')?.size ?? 0, at: Date.now(), abortedAt: null, settled: false };
    n.calls.push(c);
    if (url !== 'api/listen') return new Response('nope', { status: 404 });
    if (!partial) return n.finalStatus === 200 ? Response.json(FINAL) : Response.json({ error: 'x' }, { status: n.finalStatus });
    try {
      await new Promise((resolve, reject) => {
        const t = setTimeout(resolve, n.partialMs);
        const abort = () => { clearTimeout(t); c.abortedAt = Date.now(); reject(abortError()); };
        if (init.signal?.aborted) abort(); else init.signal?.addEventListener('abort', abort);
      });
    } finally { c.settled = true; }
    if (n.partialStatus !== 200) return Response.json({ error: 'x' }, { status: n.partialStatus, headers: { 'Retry-After': '30' } });
    return Response.json(n.replies.length > 1 ? n.replies.shift() : n.replies[0]);
  };
  n.partials = () => n.calls.filter((c) => c.partial);
  n.finals = () => n.calls.filter((c) => c.url === 'api/listen' && !c.partial);
  return n;
}

const STT = await import('../src/stt.js');
const V = await import('../src/voice.js');
const { st } = await import('../src/store.js');
const DEFAULTS = { ...STT.AI_PARTIAL };
const SCALE = { firstMs: 60, everyMs: 100, maxMs: 28000, maxSlowdown: 3 };

function run(p, opts = {}) {
  const got = { interim: [], finals: [], errors: [], heard: [] };
  got.t0 = Date.now();
  got.ended = new Promise((resolve) => p.start({ lang: 'hi-IN', hints: [], keyterms: ['Ramesh Patil'], partials: true, ...opts,
    onInterim: (t, m) => got.interim.push([t, m]), onFinal: (t, h) => got.finals.push([t, h]), onError: (e) => got.errors.push(e),
    onLangHeard: (h) => got.heard.push(h), onEnd: resolve }));
  return got;
}
const sources = (got) => got.interim.map(([, m]) => m?.source);

beforeEach(() => { stub(); STT._resetAiListen(); Object.assign(STT.AI_PARTIAL, SCALE); STT.LANG_PROBE.sliceMs = 10; st.settings.handsFree = false; });

test('partial defaults: the first at 1.2 s of speech, then every 1.5 s, none after 28 s; 250 ms recorder slices', () => {
  assert.deepEqual([DEFAULTS.firstMs, DEFAULTS.everyMs, DEFAULTS.maxMs], [1200, 1500, 28000]);
  assert.equal(STT.AI_LISTEN.maxMs, 28000);
});

test('partials: the first once firstMs of speech is in, then every everyMs; text and language reach onInterim; the final request is unchanged', async () => {
  stub({ sr: false }); // e.g. iPhone Safari, where the recognizer cannot share the mic: the AI's words are the live ticket
  const n = fakeNet();
  n.replies = [{ text: 'रमेश को', lang: 'hi', aiLang: 'hi-IN', prob: 0.8 }, { text: 'ரமேஷ் 200', lang: 'ta', aiLang: 'ta-IN', prob: 0.93 }];
  const p = STT.aiProvider({ fetchImpl: n.fetch });
  const got = run(p);
  await until(() => n.partials().length >= 4, 3000, 'four partials');
  p.stop();
  await got.ended;
  assert.equal(FakeMR.made[0].slice, 10, 'fine recorder slices');
  const parts = n.partials();
  const first = parts[0].at - got.t0;
  assert.ok(first >= 60 && first < 60 + 250, `first partial at ${first} ms (never early; late bound loose for slow CI timers)`);
  for (let i = 1; i < 4; i++) {
    const gap = parts[i].at - parts[i - 1].at;
    assert.ok(gap >= 85 && gap < 100 + 250, `gap ${i}: ${gap} ms (everyMs 100; never early, late bound loose for slow CI timers)`);
  }
  for (const c of parts) { assert.equal(c.lang, 'auto'); assert.equal(c.english, null, 'a partial asks for no English'); }
  assert.ok(parts[1].size > parts[0].size && parts[2].size > parts[1].size, 'each covers the recording so far');
  assert.ok(parts.slice(0, 3).every((c) => c.settled && c.abortedAt == null), 'fast replies: nothing went stale');
  assert.ok(parts.every((c) => c.settled), 'the one out when the sentence ended was aborted, not left hanging');
  assert.equal(n.finals().length, 1); assert.equal(n.finals()[0].english, '1', 'the final request still asks for English');
  assert.deepEqual(got.interim.slice(0, 2), [['रमेश को', { lang: 'hi', prob: 0.8, source: 'ai-partial' }], ['ரமேஷ் 200', { lang: 'ta', prob: 0.93, source: 'ai-partial' }]]);
  assert.deepEqual(got.heard.slice(0, 2).map((h) => [h.lang, h.prob, h.source, h.sure]), [['hi', 0.8, 'partial', false], ['ta', 0.93, 'partial', true]]);
  assert.deepEqual(got.finals, [[FINAL.text, { ...FINAL, source: 'ai' }]]);
});

test('partials: one in flight; when the next is due the stale one is aborted, and the gap stretches so a slow network gets an answer', async () => {
  const n = fakeNet(); n.partialMs = 60000; // never answers on its own
  const p = STT.aiProvider({ fetchImpl: n.fetch });
  const got = run(p);
  await until(() => n.partials().length >= 3, 3000, 'three partials');
  const [a, b, c] = n.partials();
  assert.ok(a.abortedAt != null && a.abortedAt <= b.at, 'the first was aborted when the second started');
  assert.ok(b.abortedAt != null && b.abortedAt <= c.at, 'the second was aborted when the third started');
  assert.equal(n.partials().filter((x) => x.abortedAt == null).length, 1, 'one in flight');
  assert.ok(b.at - a.at >= 85 && b.at - a.at < 350, `first gap ${b.at - a.at} ms`);
  assert.ok(c.at - b.at >= 185, `after a stale abort the gap doubles: ${c.at - b.at} ms`);
  g.SpeechRecognition.made[0].stop();
  await got.ended;
  assert.ok(n.partials().every((x) => x.abortedAt != null), 'the sentence ended: the one in flight was aborted');
  assert.equal(n.finals().length, 1);
  assert.ok(!sources(got).includes('ai-partial'), 'nothing came back, nothing shown');
  assert.equal(STT.partialsReady(), true, 'a stale abort is not a failure');
});

test('partials with the live recognizer: its words win while the languages agree; another language -> the AI\'s text; restartIn continues from it', async () => {
  const n = fakeNet();
  n.replies = [{ text: 'रमेश को दो सौ', lang: 'hi', aiLang: 'hi-IN', prob: 0.9 }];
  const p = STT.aiProvider({ fetchImpl: n.fetch });
  const got = run(p);
  await until(() => g.SpeechRecognition.made[0]?.started, 1000, 'the recognizer');
  const sr = g.SpeechRecognition.made[0];
  sr.emit('रमेश को');
  await until(() => n.partials().some((c) => c.settled), 2000, 'a partial answer'); await sleep(10);
  assert.ok(!sources(got).includes('ai-partial'), 'same language: the recognizer\'s words stay');
  assert.deepEqual(got.interim.at(-1), ['रमेश को', { lang: 'hi', prob: null, source: 'browser' }]);

  n.replies = [{ text: 'ரமேஷுக்கு 200', lang: 'ta', aiLang: 'ta-IN', prob: 0.6 }];
  await until(() => sources(got).includes('ai-partial'), 2000, 'the AI text');
  assert.deepEqual(got.interim.at(-1), ['ரமேஷுக்கு 200', { lang: 'ta', prob: 0.6, source: 'ai-partial' }], 'the recognizer hears the wrong language');
  sr.emit('रमेश को डो सौ');
  assert.equal(got.interim.at(-1)[0], 'ரமேஷுக்கு 200', 'the wrong-language words are not shown');

  assert.equal(p.restartIn('ta-IN'), true);
  const next = g.SpeechRecognition.made[1];
  assert.equal(next.lang, 'ta-IN'); assert.equal(FakeMR.made[0].state, 'recording', 'the recording runs on');
  next.emit('கடன்');
  assert.deepEqual(got.interim.at(-1), ['ரமேஷுக்கு 200 கடன்', { lang: 'ta', prob: null, source: 'browser' }], 'the AI text, then the new recognizer\'s words');
  next.emit('கடன்', true); next.stop();
  await got.ended;
  assert.equal(got.finals[0][0], FINAL.text);
  assert.ok(got.heard.every((h) => h.lang === 'hi' || h.lang === 'ta'));
});

test('partials: none unless asked; offline stops them and aborts the one out; none after maxMs', async () => {
  let n = fakeNet();
  let p = STT.aiProvider({ fetchImpl: n.fetch });
  let got = run(p, { partials: false });
  await sleep(250);
  assert.equal(n.partials().length, 0, 'not asked'); assert.equal(FakeMR.made[0].slice, 1000, 'coarse slices without partials or probe');
  p.stop(); await got.ended;

  stub(); n = fakeNet(); n.partialMs = 60000;
  p = STT.aiProvider({ fetchImpl: n.fetch });
  got = run(p);
  await until(() => n.partials().length === 1, 2000, 'a partial');
  g.navigator.onLine = false;
  await until(() => n.partials()[0].abortedAt != null, 1000, 'the abort');
  await sleep(250);
  assert.equal(n.partials().length, 1, 'offline: no more');
  p.stop(); await got.ended;

  stub(); n = fakeNet(); STT.AI_PARTIAL.maxMs = 200;
  p = STT.aiProvider({ fetchImpl: n.fetch });
  got = run(p);
  await sleep(450);
  p.stop(); await got.ended;
  assert.ok(n.partials().length >= 1, 'some before the cap');
  assert.ok(n.partials().every((c) => c.at - got.t0 < 200 + 40), 'none after maxMs');
});

test('partials: a failure (429) stops them for this sentence and backs off; listening itself is unaffected', async () => {
  let n = fakeNet(); n.partialStatus = 429;
  let p = STT.aiProvider({ fetchImpl: n.fetch });
  let got = run(p);
  await until(() => n.partials().length === 1 && n.partials()[0].settled, 2000, 'the refused partial');
  await sleep(250);
  assert.equal(n.partials().length, 1, 'no retry');
  assert.equal(STT.partialsReady(), false, 'backing off (Retry-After)');
  g.SpeechRecognition.made[0].emit('रमेश', true); g.SpeechRecognition.made[0].stop();
  await got.ended;
  assert.equal(got.finals[0][0], FINAL.text);
  assert.equal(STT.aiListenReady({ ai: true }), true, 'the final AI request is not backed off');

  stub(); n = fakeNet();
  p = STT.aiProvider({ fetchImpl: n.fetch });
  got = run(p);
  await sleep(250);
  assert.equal(n.partials().length, 0, 'the next sentence has none while backing off');
  p.stop(); await got.ended;
});

test('no recognizer words and the final request fails: the last partial transcript is the result', async () => {
  stub({ srFail: 'audio-capture' }); // the recognizer cannot share the mic
  const n = fakeNet(); n.finalStatus = 502;
  n.replies = [{ text: 'ரமேஷுக்கு 200', lang: 'ta', aiLang: 'ta-IN', prob: 0.9 }];
  const p = STT.aiProvider({ fetchImpl: n.fetch });
  const got = run(p);
  await until(() => sources(got).includes('ai-partial'), 2000, 'the AI text');
  p.stop();
  await got.ended;
  assert.deepEqual(got.finals, [['ரமேஷுக்கு 200', { text: 'ரமேஷுக்கு 200', lang: 'ta', aiLang: null, prob: 0.9, english: null, source: 'ai-partial' }]]);
});

test('voice.js: partials only when api/config says ai; onInterim gets the text with { lang, prob, source }', async () => {
  for (const ai of [false, true]) {
    stub(); STT._resetAiListen();
    V._resetVoice({ ai });
    const n = fakeNet();
    const seen = [];
    let ended;
    const idle = new Promise((r) => { ended = r; });
    V.initVoice({ onInterim: (t, m) => seen.push([t, m]), onFinal() {}, onError() {}, onLangHeard: null, onState: (s) => { if (s === 'idle') ended(); } });
    assert.equal(V.listen(STT.aiProvider({ fetchImpl: n.fetch })), true);
    await sleep(250);
    V.stopListening();
    await idle;
    if (!ai) assert.equal(n.partials().length, 0, 'api/config ai false: no partials');
    else {
      assert.ok(n.partials().length >= 1, 'api/config ai: partials');
      assert.deepEqual(seen[0], ['रमेश को', { lang: 'hi', prob: 0.8, source: 'ai-partial' }]);
    }
  }
});
