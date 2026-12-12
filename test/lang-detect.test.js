// Language confirmation while the owner speaks: voice.js + the 'ai' provider post the first ~1.2 s of the recording to
// api/lang, again at ~2.5 s and ~4 s while unsure, and hand each answer to onLangHeard with the sure rule (one answer at
// >= 0.85, or two agreeing at >= 0.7); partial transcripts count as evidence too. restartIn() moves the live recognizer
// to the new language mid-sentence while the recording runs on. Fakes of MediaRecorder, getUserMedia, SpeechRecognition,
// AudioContext and fetch; the probe timings are shortened.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis;
g.window = g;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, ms = 2000, what = 'condition') {
  const end = Date.now() + ms;
  while (!cond()) { if (Date.now() > end) throw new Error('timed out waiting for ' + what); await sleep(5); }
}

const HEAD = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(40, 7)]);
class FakeMR {
  static isTypeSupported(t) { return ['audio/webm;codecs=opus', 'audio/webm'].includes(t); }
  constructor(stream, opts) { this.mimeType = opts?.mimeType || ''; this.state = 'inactive'; this.bytes = 0; FakeMR.made.push(this); }
  start(slice) { this.state = 'recording'; this.slice = slice; this.n = 0; this.timer = setInterval(() => this.emit(), Math.min(slice, 30)); }
  emit() {
    const data = this.n++ === 0 ? HEAD : Buffer.alloc(100, this.n);
    this.bytes += data.length;
    this.ondataavailable?.({ data: new Blob([data], { type: this.mimeType }) });
  }
  stop() { if (this.state === 'inactive') return; this.state = 'inactive'; clearInterval(this.timer); setTimeout(() => { this.emit(); this.onstop?.(); }, 1); }
}
function fakeSR() {
  const made = [];
  class SR {
    constructor() { made.push(this); this.phrases = []; }
    start() { this.started = true; }
    stop() { const f = this.onend; this.onend = null; f?.(); }
    abort() { this.aborted = true; this.onerror?.({ error: 'aborted' }); const f = this.onend; this.onend = null; f?.(); }
    emit(text, isFinal = false) { this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal })] }); }
  }
  SR.made = made;
  return SR;
}
/** A level meter that hears speech only while loud.on is true. */
const loud = { on: true };
class FakeAC {
  constructor() { this.state = 'running'; }
  createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
  createAnalyser() { return { fftSize: 1024, getFloatTimeDomainData: (b) => b.fill(loud.on ? 0.2 : 0) }; }
  resume() { return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
}

const net = { calls: [], lang: [], config: {}, listen: { text: 'ரமேஷுக்கு 200', lang: 'ta', aiLang: 'ta-IN', prob: 0.96, english: 'Ramesh 200' } };
g.fetch = async (url, init = {}) => {
  url = String(url);
  if (url === 'api/config') return Response.json(net.config);
  net.calls.push({ url, init, at: Date.now() });
  if (url === 'api/lang') {
    const next = net.lang.shift() ?? { status: 500 };
    return next.status ? Response.json({ error: 'x' }, { status: next.status }) : Response.json(next);
  }
  if (url === 'api/listen') return Response.json(net.listen);
  return new Response('nope', { status: 404 });
};
const langCalls = () => net.calls.filter((c) => c.url === 'api/lang');
const listenCalls = () => net.calls.filter((c) => c.url === 'api/listen');

function stub({ vad = false } = {}) {
  FakeMR.made = []; g.MediaRecorder = FakeMR;
  g.SpeechRecognition = fakeSR();
  if (vad) g.AudioContext = FakeAC; else delete g.AudioContext;
  const getUserMedia = async () => ({ getTracks: () => [{ stop() {} }] });
  Object.defineProperty(g, 'navigator', { value: { onLine: true, mediaDevices: { getUserMedia } }, configurable: true, writable: true });
}

const STT = await import('../src/stt.js');
const V = await import('../src/voice.js');
const { st } = await import('../src/store.js');
const PROBE_DEFAULTS = { ...STT.LANG_PROBE };
Object.assign(STT.LANG_PROBE, { firstMs: 60, secondMs: 150, thirdMs: 240, sliceMs: 15 });

const probs = (code, p) => ({ hi: code === 'hi' ? p : 0.05, mr: code === 'mr' ? p : 0.05, ta: code === 'ta' ? p : 0.05 });
const GEMINI = { server: true, wispr: false, ai: true, gemini: true, tts: false };

/** Starts one sentence on the AI provider with the given config and api/lang replies; returns what the hooks saw. */
async function sentence({ config = GEMINI, replies = [], hook = true, onLang } = {}) {
  net.config = config; net.lang = replies.slice(); net.calls = [];
  STT._resetConfig(); STT._resetAiListen();
  await V.refreshCaps();
  const got = { heard: [], finals: [], interim: [], states: [] };
  got.idle = new Promise((resolve) => {
    V.initVoice({
      onLangHeard: hook ? (x) => { got.heard.push(x); onLang?.(x); } : null,
      onFinal: (t, via, h) => got.finals.push([t, h]), onInterim: (t) => got.interim.push(t), onError() {},
      onState: (s) => { got.states.push(s); if (s === 'idle') resolve(); },
    });
  });
  assert.equal(V.listen(STT.aiProvider()), true);
  await until(() => FakeMR.made[0]?.state === 'recording', 1000, 'the recorder');
  return got;
}

// Partial transcripts (on with api/config ai) are tested in ai-partial.test.js; here they stay out of the way unless asked.
beforeEach(() => { stub(); STT._resetLangProbe(); STT.AI_PARTIAL.firstMs = 1e9; loud.on = true; st.settings.lang = 'hi'; st.settings.handsFree = false; });

test('probe: the first ~1.2 s go to api/lang; unsure -> the first ~2.5 s; each answer reaches onLangHeard', async () => {
  const got = await sentence({ replies: [{ lang: 'mr', prob: 0.6, probabilities: probs('mr', 0.6) }, { lang: 'mr', prob: 0.9, probabilities: probs('mr', 0.9) }] });
  assert.equal(FakeMR.made[0].slice, 15, 'fine slices while probing');
  await until(() => got.heard.length === 2, 2000, 'two answers');
  assert.deepEqual(got.heard.map((h) => [h.lang, h.prob, h.source, h.sure]), [['mr', 0.6, 'probe', false], ['mr', 0.9, 'probe', true]]);
  assert.ok(got.heard[0].ms >= 60 && got.heard[0].ms < 350, `first sample ${got.heard[0].ms} ms`);
  assert.ok(got.heard[1].ms >= 150, `second sample ${got.heard[1].ms} ms`);
  assert.deepEqual(got.heard[1].probabilities, probs('mr', 0.9));
  const [a, b] = langCalls();
  for (const c of [a, b]) {
    assert.equal(c.init.method, 'POST');
    assert.equal(c.init.body.get('current'), 'hi', 'the app\'s language goes along');
    assert.equal(c.init.body.get('audio').name, 'speech.webm'); assert.equal(c.init.body.get('audio').type, 'audio/webm;codecs=opus');
  }
  assert.ok(b.init.body.get('audio').size > a.init.body.get('audio').size, 'the second sample is longer');
  await sleep(200);
  assert.equal(langCalls().length, 2, 'never a third');
  g.SpeechRecognition.made[0].stop();
  await got.idle;
  assert.equal(listenCalls().length, 1);
  assert.equal(got.finals[0][0], net.listen.text);
  assert.equal(got.heard.length, 2);
});

test('probe: a sure first answer is the only one', async () => {
  const got = await sentence({ replies: [{ lang: 'ta', prob: 0.92, probabilities: probs('ta', 0.92) }] });
  await until(() => got.heard.length === 1, 2000, 'an answer');
  await sleep(250);
  assert.equal(langCalls().length, 1);
  assert.equal(got.heard[0].lang, 'ta');
  g.SpeechRecognition.made[0].stop();
  await got.idle;
});

test('probe: the clock starts with the first speech when a level meter works', async () => {
  stub({ vad: true }); loud.on = false;
  const got = await sentence({ replies: [{ lang: 'hi', prob: 0.95, probabilities: probs('hi', 0.95) }] });
  await sleep(180); // well past firstMs, but silent
  assert.equal(langCalls().length, 0, 'silence is not speech');
  const spoke = Date.now(); loud.on = true;
  await until(() => got.heard.length === 1, 2000, 'an answer');
  assert.ok(langCalls()[0].at - spoke >= 60 - 5, 'sent after ~firstMs of speech');
  assert.ok(got.heard[0].ms >= 60 && got.heard[0].ms < 350);
  g.SpeechRecognition.made[0].stop();
  await got.idle;
});

test('restartIn: the live recognizer moves to the new language mid-sentence, the recording runs on and the AI gets all of it', async () => {
  let restarted = null;
  const got = await sentence({ replies: [{ lang: 'ta', prob: 0.95, probabilities: probs('ta', 0.95) }], onLang: (h) => { restarted = V.restartIn(h.lang); } });
  const first = g.SpeechRecognition.made[0];
  assert.equal(first.lang, 'hi-IN');
  first.emit('रमेश को');
  await until(() => got.heard.length === 1, 2000, 'an answer');
  assert.equal(restarted, true);
  assert.equal(first.aborted, true, 'the old recognizer is aborted');
  assert.equal(g.SpeechRecognition.made.length, 2);
  const next = g.SpeechRecognition.made[1];
  assert.equal(next.lang, 'ta-IN'); assert.equal(next.started, true);
  assert.equal(FakeMR.made.length, 1); assert.equal(FakeMR.made[0].state, 'recording', 'the same recording continues');
  assert.deepEqual(got.states, ['live'], 'the sentence did not end');
  assert.equal(V.isListening(), true);
  next.emit('இருநூறு கடன்', true);
  assert.equal(got.interim.at(-1), 'रमेश को இருநூறு கடன்', 'the words heard so far stay in front');
  await sleep(220);
  assert.equal(langCalls().length, 1, 'no more probes once the language is settled');
  next.stop();
  await got.idle;
  const calls = listenCalls();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.body.get('audio').size, FakeMR.made[0].bytes, 'every recorded byte goes to the AI');
  assert.deepEqual(got.finals.map((f) => f[0]), [net.listen.text]);
});

test('no probe without Gemini or without the hook; a 503 backs off for the next sentences', async () => {
  let got = await sentence({ config: { server: true, ai: true, gemini: false, tts: true } });
  assert.equal(FakeMR.made[0].slice, STT.LANG_PROBE.sliceMs, 'fine slices for the partial transcripts (ai), not for a probe');
  await sleep(200);
  assert.equal(langCalls().length, 0, 'gemini off');
  g.SpeechRecognition.made[0].stop(); await got.idle;

  stub();
  got = await sentence({ hook: false });
  await sleep(200);
  assert.equal(langCalls().length, 0, 'nobody listening for it');
  g.SpeechRecognition.made[0].stop(); await got.idle;

  stub();
  got = await sentence({ replies: [{ status: 503 }] });
  await until(() => langCalls().length === 1, 2000, 'the probe');
  await sleep(250);
  assert.equal(langCalls().length, 1, 'no retry after a failure'); assert.equal(got.heard.length, 0);
  assert.equal(STT.langProbeReady(), false);
  g.SpeechRecognition.made[0].stop(); await got.idle;
  assert.equal(got.finals[0][0], net.listen.text, 'listening itself is unaffected');

  stub();
  got = await sentence({ replies: [{ lang: 'hi', prob: 0.9 }] });
  await sleep(200);
  assert.equal(langCalls().length, 0, 'backing off');
  g.SpeechRecognition.made[0].stop(); await got.idle;
});

test('restartIn on the plain recognizer keeps the words; false when idle, for unknown codes and for scripted sentences', async () => {
  assert.equal(V.restartIn('mr'), false, 'not listening');
  net.config = { server: true, ai: false, gemini: false }; STT._resetConfig(); await V.refreshCaps();
  const finals = [];
  const idle = new Promise((resolve) => V.initVoice({ onLangHeard: null, onFinal: (t) => finals.push(t), onState: (s) => { if (s === 'idle') resolve(); } }));
  assert.equal(V.listen(STT.browserProvider()), true);
  const first = g.SpeechRecognition.made[0];
  first.emit('रमेश');
  assert.equal(V.restartIn('xx'), false, 'unknown language');
  assert.equal(V.restartIn('mr'), true);
  const next = g.SpeechRecognition.made[1];
  assert.equal(next.lang, 'mr-IN');
  next.emit('दोनशे दिले', true); next.stop();
  await idle;
  assert.deepEqual(finals, ['रमेश दोनशे दिले']);

  const streamed = V.stream('Ramesh 200', { wordMs: 5 });
  assert.equal(V.restartIn('mr'), false, 'the demo\'s sentences cannot switch');
  await streamed;
});

test('probe defaults: 1.2 s, then 2.5 s and 4 s while unsure; sure is one answer at 0.85 or the last two agreeing at 0.7', () => {
  assert.deepEqual([PROBE_DEFAULTS.firstMs, PROBE_DEFAULTS.secondMs, PROBE_DEFAULTS.thirdMs], [1200, 2500, 4000]);
  assert.deepEqual([PROBE_DEFAULTS.sureProb, PROBE_DEFAULTS.agreeProb, PROBE_DEFAULTS.sliceMs], [0.85, 0.7, 250]);
  const r = (...xs) => xs.map(([lang, prob]) => ({ lang, prob }));
  assert.equal(STT.langSure([]), false);
  assert.equal(STT.langSure(r(['ta', 0.85])), true, 'one confident answer');
  assert.equal(STT.langSure(r(['ta', 0.84])), false);
  assert.equal(STT.langSure(r(['ta', 0.7], ['ta', 0.72])), true, 'two agreeing at 0.7');
  assert.equal(STT.langSure(r(['ta', 0.69], ['ta', 0.8])), false, 'one of the two below 0.7');
  assert.equal(STT.langSure(r(['hi', 0.8], ['ta', 0.8])), false, 'they disagree');
  assert.equal(STT.langSure(r(['ta', 0.75], ['hi', 0.6], ['ta', 0.75])), false, 'only the newest two count');
  assert.equal(STT.langSure(r(['ta', 0.95], ['hi', 0.5])), false, 'the newest answer is the one that has to be sure');
  assert.equal(STT.langSure(r(['xx', 0.99])), false, 'a language we do not speak');
});

test('probe: unsure answers -> samples at ~1.2 s, ~2.5 s and ~4 s of speech (scaled), never a fourth', async () => {
  const got = await sentence({ replies: [{ lang: 'ta', prob: 0.5, probabilities: probs('ta', 0.5) },
    { lang: 'mr', prob: 0.6, probabilities: probs('mr', 0.6) }, { lang: 'hi', prob: 0.65, probabilities: probs('hi', 0.65) }] });
  await until(() => got.heard.length === 3, 3000, 'three answers');
  await sleep(200);
  assert.equal(langCalls().length, 3, 'never a fourth');
  const [a, b, c] = got.heard;
  assert.ok(a.ms >= 60 && a.ms < 350, `first sample ${a.ms} ms`);
  assert.ok(b.ms >= 150 && b.ms < 240, `second sample ${b.ms} ms`);
  assert.ok(c.ms >= 240, `third sample ${c.ms} ms`);
  assert.deepEqual(got.heard.map((h) => [h.lang, h.source, h.sure]), [['ta', 'probe', false], ['mr', 'probe', false], ['hi', 'probe', false]]);
  g.SpeechRecognition.made[0].stop();
  await got.idle;
});

test('probe: two agreeing answers at >= 0.7 are sure and end the probing', async () => {
  const got = await sentence({ replies: [{ lang: 'ta', prob: 0.72, probabilities: probs('ta', 0.72) }, { lang: 'ta', prob: 0.74, probabilities: probs('ta', 0.74) },
    { lang: 'ta', prob: 0.99, probabilities: probs('ta', 0.99) }] });
  await until(() => got.heard.length === 2, 3000, 'two answers');
  await sleep(200);
  assert.equal(langCalls().length, 2, 'sure after the second: no third');
  assert.deepEqual(got.heard.map((h) => h.sure), [false, true]);
  g.SpeechRecognition.made[0].stop();
  await got.idle;
});

test('a partial transcript\'s language is evidence too: source partial, sure, and no probe is needed after it', async () => {
  const keep = STT.LANG_PROBE.firstMs;
  Object.assign(STT.LANG_PROBE, { firstMs: 150 }); STT.AI_PARTIAL.firstMs = 30;
  try {
    const got = await sentence({ replies: [{ lang: 'hi', prob: 0.5, probabilities: probs('hi', 0.5) }] });
    await until(() => got.heard.length >= 1, 2000, 'evidence from the partial');
    assert.deepEqual(got.heard[0], { lang: 'ta', prob: 0.96, ms: got.heard[0].ms, probabilities: { ta: 0.96 }, source: 'partial', sure: true });
    assert.ok(got.heard[0].ms >= 30 && got.heard[0].ms < 350, `partial sample ${got.heard[0].ms} ms`);
    assert.ok(got.interim.includes(net.listen.text), 'its text reached the ticket (the recognizer had written nothing)');
    await sleep(250);
    assert.equal(langCalls().length, 0, 'sure from the partial: the probe never went');
    assert.equal(got.heard.length, 1, 'one partial so far: the next is everyMs (1.5 s) away');
    g.SpeechRecognition.made[0].stop();
    await got.idle;
    assert.equal(got.finals[0][0], net.listen.text);
    assert.equal(listenCalls().filter((c) => c.init.body.get('english') === '1').length, 1, 'one final request');
  } finally { STT.LANG_PROBE.firstMs = keep; }
});
