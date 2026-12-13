// v7 continuous listening (voice.js startContinuous + stt.js continuousSession): the session hears sentence after
// sentence until paused. The recognizer restarts silently on end / error and keeps the words; a sentence ends only at an
// energy endpoint (adaptive noise floor), an end word, or (with no meter) a pause in the words; short noise is dropped; the
// spoken reply pauses capture; pause and a hidden page let go of the mic; on iPhone Safari the AI path alone gives the
// preview and the sentence. Fakes of SpeechRecognition, MediaRecorder, AudioContext, getUserMedia, speechSynthesis and
// fetch; the timings are scaled down.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const g = globalThis;
g.window = g;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, ms = 2000, what = 'condition') {
  const end = Date.now() + ms;
  while (!cond()) { if (Date.now() > end) throw new Error('timed out waiting for ' + what); await sleep(3); }
}

// ---------- fakes ----------
const docListeners = {}, winListeners = {};
g.document = { visibilityState: 'visible', addEventListener: (ev, f) => (docListeners[ev] ||= []).push(f) };
g.addEventListener = (ev, f) => (winListeners[ev] ||= []).push(f);
const fireDoc = (ev) => (docListeners[ev] || []).forEach((f) => f({}));

class FakeSR {
  constructor() { FakeSR.made.push(this); this.phrases = []; }
  start() { this.started = true; FakeSR.live = this; }
  stop() { this.end(); }
  abort() { this.aborted = true; this.onerror?.({ error: 'aborted' }); this.end(); }
  end() { if (this.ended) return; this.ended = true; if (FakeSR.live === this) FakeSR.live = null; this.onend?.(); }
  say(text, isFinal = false) { this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal })] }); }
  fail(error) { this.onerror?.({ error }); this.end(); }
}
const LOUD = 0.2, QUIET = 0.001;
const audio = { level: QUIET, burst: 0, state: 'running' };
class FakeAC {
  constructor() { this.state = audio.state; }
  createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
  createAnalyser() { return { fftSize: 2048, getFloatTimeDomainData: (b) => b.fill(audio.burst > 0 ? (audio.burst--, LOUD) : audio.level) }; }
  resume() { if (audio.state === 'running') this.state = 'running'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
}
const HEAD = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(40, 7)]);
class FakeMR {
  static isTypeSupported(t) { return ['audio/webm;codecs=opus', 'audio/webm'].includes(t); }
  constructor(stream, opts) { this.mimeType = opts?.mimeType || ''; this.state = 'inactive'; FakeMR.made.push(this); }
  start(slice) { this.state = 'recording'; this.slice = slice; this.n = 0; this.timer = setInterval(() => this.emit(), Math.min(slice, 20)); }
  emit() { this.ondataavailable?.({ data: new Blob([this.n++ === 0 ? HEAD : Buffer.alloc(50, this.n)], { type: this.mimeType }) }); }
  stop() { if (this.state === 'inactive') return; this.state = 'inactive'; clearInterval(this.timer); setTimeout(() => { this.emit(); this.onstop?.(); }, 1); }
}
const mic = { gets: 0, deny: null, tracks: [] };
const liveTracks = () => mic.tracks.filter((t) => !t.stopped);
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1';
function stub({ ua = DESKTOP, sr = true, gum = true } = {}) {
  FakeSR.made = []; FakeSR.live = null; FakeMR.made = [];
  mic.gets = 0; mic.deny = null; mic.tracks = [];
  audio.level = QUIET; audio.burst = 0; audio.state = 'running';
  if (sr) g.SpeechRecognition = FakeSR; else delete g.SpeechRecognition;
  g.AudioContext = FakeAC; g.MediaRecorder = FakeMR;
  const getUserMedia = async () => {
    if (mic.deny) throw Object.assign(new Error('no'), { name: mic.deny });
    mic.gets++;
    const t = { enabled: true, stopped: false, stop() { this.stopped = true; }, addEventListener() {}, removeEventListener() {} };
    mic.tracks.push(t);
    return { getTracks: () => [t] };
  };
  Object.defineProperty(g, 'navigator', { value: { onLine: true, userAgent: ua, maxTouchPoints: ua === IPHONE ? 5 : 0, mediaDevices: gum ? { getUserMedia } : undefined },
    configurable: true, writable: true });
}

const FINAL = { text: 'रमेश को दो सौ उधार', lang: 'hi', aiLang: 'hi-IN', prob: 0.95, english: 'Ramesh 200 on credit' };
const PARTIAL = { text: 'रमेश को', lang: 'hi', aiLang: 'hi-IN', prob: 0.8 };
const net = { calls: [], finalMs: 5, final: FINAL, partial: PARTIAL, config: {}, lang: { lang: 'ta', prob: 0.95, probabilities: { ta: 0.95, hi: 0.05 } } };
g.fetch = async (url, init = {}) => {
  url = String(url);
  if (url === 'api/config') return Response.json(net.config);
  const partial = init.body?.get?.('partial') === '1';
  net.calls.push({ url, partial, at: Date.now() });
  if (url === 'api/lang') return Response.json(net.lang);
  if (url !== 'api/listen') return new Response('nope', { status: 404 });
  const wait = partial ? 5 : net.finalMs;
  await new Promise((resolve, reject) => {
    const t = setTimeout(resolve, wait);
    init.signal?.addEventListener?.('abort', () => { clearTimeout(t); reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); });
  });
  return Response.json(partial ? net.partial : net.final);
};
const finals = () => net.calls.filter((c) => c.url === 'api/listen' && !c.partial);
const partials = () => net.calls.filter((c) => c.partial);

const synth = { voices: [{ name: 'Google हिन्दी', lang: 'hi-IN', localService: false, voiceURI: 'Google हिन्दी' }], ms: 80,
  getVoices() { return this.voices; }, speak(u) { setTimeout(() => u.onend?.(), this.ms); }, cancel() {}, addEventListener() {} };
g.speechSynthesis = synth;
g.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };

const STT = await import('../src/stt.js');
const V = await import('../src/voice.js');
const { st } = await import('../src/store.js');
const VAD0 = { ...STT.VAD }, PROBE0 = { ...STT.LANG_PROBE };
const SCALE = { frameMs: 10, minSpeechMs: 60, endSilenceMs: 200, gapMs: 30, wordQuietMs: 40, endWordMs: 50, noiseMs: 600, meterDeadMs: 250,
  lookbackMs: 300, aiQuietMs: 300, blindMs: 4000, aiWaitMs: 300, armMs: 400, restartMs: 15, backoffMs: [80, 160, 320], rapidMs: 1, resumeMs: 40 };

function rig(extra = {}) {
  const got = { interim: [], utter: [], finals: [], listening: [], sentences: [], working: [], states: [] };
  V.initVoice({
    onInterim: (t, m) => got.interim.push([t, m]), onUtterance: (t, m) => got.utter.push([t, m]), onFinal: (t, via, h) => got.finals.push([t, via, h]),
    onListening: (s, why) => got.listening.push([s, why]), onSentence: (p, i) => got.sentences.push([p, i]), onWorking: (w) => got.working.push(w),
    onState: (s) => got.states.push(s), onError() {}, onSpeak() {}, onLangHeard: null, ...extra,
  });
  return got;
}
/** Voice energy long enough for the endpointer to call it speech. */
async function speakUp() { audio.level = LOUD; await sleep(STT.VAD.minSpeechMs + 40); }

beforeEach(() => {
  stub(); Object.assign(STT.VAD, VAD0, SCALE);
  Object.assign(STT.AI_PARTIAL, { firstMs: 60, everyMs: 100, maxMs: 28000 }); Object.assign(STT.LANG_PROBE, PROBE0, { sliceMs: 10 });
  STT._resetAiListen(); STT._resetLangProbe(); net.calls = []; net.finalMs = 5; net.final = FINAL; net.partial = PARTIAL;
  V._resetVoice({ ai: false });
  st.settings.lang = 'hi'; st.settings.stt = 'auto'; st.settings.speak = false; st.settings.voice = 'auto';
  g.document.visibilityState = 'visible';
});
afterEach(() => V.stopContinuous());

test('VAD defaults (v8): 300 ms of speech starts a sentence, 1.8 s of quiet ends it (3 s unfinished, 0.9 s a reply); restarts at 150 ms, back-off 1 s, 2 s, 5 s', () => {
  assert.deepEqual([VAD0.minSpeechMs, VAD0.endSilenceMs, VAD0.incompleteMs, VAD0.replyMs, VAD0.restartMs, VAD0.aiWaitMs, VAD0.resumeMs], [300, 1800, 3000, 900, 150, 4000, 250]);
  assert.deepEqual(VAD0.backoffMs, [1000, 2000, 5000]);
  assert.equal(V.VAD, STT.VAD, 'voice.js exports the same VAD');
});

test('endpointer: speech after minSpeechMs above an adaptive floor, the end after endSilenceMs; blips and a noisy shop are not speech', () => {
  const o = { ...VAD0, endSilenceMs: 1200 }; // the endpointer's own mechanics, at the v7 pause
  let ep = STT.createEndpointer(o), t = 0;
  const feed = (lvl, ms) => { const evs = []; for (const end = t + ms; t < end;) { t += 50; const e = ep.push(lvl, t); if (e) evs.push([e, t]); } return evs; };
  assert.deepEqual(feed(0.002, 1000), [], 'a quiet room');
  assert.ok(ep.floor < 0.003, `floor ${ep.floor}`);
  assert.deepEqual(feed(0.2, 200), [], 'a 200 ms knock');
  assert.deepEqual(feed(0.002, 400), []);
  const t0 = t;
  const s = feed(0.2, 1000);
  assert.equal(s.length, 1); assert.equal(s[0][0], 'start'); assert.equal(s[0][1] - t0, 300, 'after 300 ms of voice');
  assert.equal(ep.startedAt, t0, 'starting at its first frame');
  const t1 = t;
  const e = feed(0.002, 2000);
  assert.deepEqual(e, [['end', t1 + 1200]], 'after 1.2 s of quiet');

  ep = STT.createEndpointer(o); t = 0;
  assert.deepEqual(feed(0.2, 400), [['start', 300]], 'someone already talking when listening starts is heard');

  ep = STT.createEndpointer(o); t = 0;
  feed(0.002, 3000);
  const evs = feed(0.05, 5000);
  assert.equal(evs[0][0], 'start', 'a fan switched on looks like speech at first ...');
  assert.equal(evs[1][0], 'end'); assert.ok(evs[1][1] - 3000 <= 2000 + 1200 + 50, `... until the window has heard it (${evs[1][1] - 3000} ms)`);
  assert.equal(evs.length, 2, 'then the fan is the floor');
  assert.ok(Math.abs(ep.floor - 0.05) < 1e-9);
  assert.equal(feed(0.3, 800)[0]?.[0], 'start', 'a voice above the noise');
  const t2 = t;
  assert.deepEqual(feed(0.05, 2000), [['end', t2 + 1200]], 'back to the noise ends the sentence');
  const v = feed(0.3, 400), t3 = t;
  assert.deepEqual(v.map((x) => x[0]), ['start']);
  for (let i = 0; i < 20; i++) feed(i % 4 === 3 ? 0.05 : 0.3, 50); // speech goes on for a second, with the gaps between words
  assert.equal(ep.state, 'speech', 'the floor stays at the noise while someone talks');
  assert.ok(t > t3);

  ep = STT.createEndpointer(o); t = 0;
  feed(0.002, 3000);
  assert.equal(feed(0.05, 600)[0]?.[0], 'start');
  ep.absorb();
  assert.deepEqual(feed(0.05, 2000), [], 'absorbed at once: the fan is the floor');
});

test('end words: the last thing said, in every language; not mid-sentence', () => {
  assert.equal(STT.endWordIn('Ramesh ko do sau bas'), 'bas');
  assert.equal(STT.endWordIn('रमेश को दो सौ, बस।'), 'बस');
  assert.equal(STT.endWordIn("Two dosa and a coffee, that's all."), "that's all");
  assert.equal(STT.endWordIn('ek chai aur kuch nahi'), 'aur kuch nahi');
  assert.equal(STT.endWordIn('ரமேஷ் 200 போதும்'), 'போதும்');
  assert.equal(STT.endWordIn('రమేష్ 200 అంతే'), 'అంతే');
  assert.equal(STT.endWordIn('ਰਮੇਸ਼ 200 ਬਸ'), 'ਬਸ');
  assert.equal(STT.endWordIn('bas do kilo chawal'), null, 'only at the end');
  assert.equal(STT.endWordIn('basmati chawal'), null, 'whole words only');
  assert.equal(STT.endWordIn(''), null);
  assert.deepEqual(Object.keys(STT.END_WORDS).sort(), ['bn', 'en', 'gu', 'hi', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], 'all 11 languages');
});

test('restart after end and error keeps the words; the recognizer\'s own final never ends the sentence; 1.2 s (scaled) of quiet does', async () => {
  const got = rig();
  assert.equal(await V.startContinuous(), 'on');
  assert.deepEqual(got.listening, [['on', null]]);
  assert.equal(V.isListening(), true); assert.equal(V.providerId(), 'browser');
  assert.equal(liveTracks().length, 1, 'one mic stream for the session (the level meter)');
  const r1 = FakeSR.live;
  assert.equal(r1.continuous, true); assert.equal(r1.interimResults, true); assert.equal(r1.lang, 'hi-IN');
  await speakUp();
  r1.say('रमेश को'); r1.say('रमेश को दो सौ', true); // the recognizer's own final, mid-sentence ...
  const endAt = Date.now(); r1.end();             // ... and it stops by itself
  await until(() => FakeSR.live && FakeSR.live !== r1, 1000, 'a new recognizer');
  assert.ok(Date.now() - endAt < 150, `restarted in ${Date.now() - endAt} ms`);
  const r2 = FakeSR.live;
  r2.fail('network');
  await until(() => FakeSR.live && FakeSR.live !== r2, 1000, 'another recognizer');
  const r3 = FakeSR.live;
  r3.say('रुपये उधार');
  assert.deepEqual(got.interim.at(-1), ['रमेश को दो सौ रुपये उधार', { lang: 'hi', prob: null, source: 'browser' }], 'the words before the restarts stay in front');
  await sleep(100);
  assert.equal(got.utter.length, 0, 'still speaking: no sentence yet');
  audio.level = QUIET; const quietAt = Date.now();
  await until(() => got.utter.length === 1, 2000, 'the sentence');
  const waited = Date.now() - quietAt;
  assert.ok(waited >= STT.VAD.endSilenceMs - 30 && waited < STT.VAD.endSilenceMs + 250, `endpoint after ${waited} ms of quiet (one meter frame of slack)`);
  const [text, meta] = got.utter[0];
  assert.equal(text, 'रमेश को दो सौ रुपये उधार');
  assert.deepEqual({ ...meta, ms: 0 }, { lang: null, prob: null, english: null, source: 'browser', ms: 0, aiLang: null, endWord: null, device: text }, 'device: the on-device words');
  assert.ok(meta.ms >= 100, `ms is the speech time (${meta.ms})`);
  assert.deepEqual(got.finals.map((f) => f.slice(0, 2)), [[text, 'voice']], 'onFinal fires with it, once');
  assert.equal(got.sentences.filter(([p]) => p === 'start').length, 1);
  assert.deepEqual(got.sentences.at(-1), ['end', { id: 1, dropped: false, why: 'silence' }]);

  await speakUp();
  FakeSR.live.say('सुनीता ने पाँच सौ दिए');
  audio.level = QUIET;
  await until(() => got.utter.length === 2, 2000, 'the next sentence');
  assert.equal(got.utter[1][0], 'सुनीता ने पाँच सौ दिए', 'the next sentence starts clean');
  assert.equal(mic.gets, 1, 'the same stream all along');
});

test('hard errors in a row back off (scaled 1 s, 2 s, 5 s); soft ones restart at once; a refused mic turns the session off', async () => {
  const got = rig();
  await V.startContinuous();
  const gap = async (error) => { const r = FakeSR.live, t = Date.now(); r.fail(error); await until(() => FakeSR.live && FakeSR.live !== r, 3000, 'restart'); return Date.now() - t; };
  const hard = [await gap('network'), await gap('network'), await gap('audio-capture'), await gap('network'), await gap('network')];
  assert.ok(hard[0] < 70, `1st at once (${hard[0]})`);
  assert.ok(hard[1] >= 75 && hard[2] >= 155 && hard[3] >= 315 && hard[4] >= 315, `then back-off: ${hard}`);
  const soft = [await gap('no-speech'), await gap('aborted')];
  assert.ok(soft.every((x) => x < 70), `soft errors restart at once: ${soft}`);
  FakeSR.live.say('हाँ');
  assert.ok(await gap('network') < 70, 'words reset the count');
  assert.deepEqual(got.listening, [['on', null]], 'none of it was reported');
  FakeSR.live.fail('not-allowed');
  assert.deepEqual(got.listening.at(-1), ['off', 'not-allowed']);
  assert.equal(V.listeningState(), 'off'); assert.equal(liveTracks().length, 0, 'the mic is let go');
  await sleep(60);
  assert.equal(FakeSR.live, null, 'no more restarts');
});

test('an end word ends the sentence after a short quiet; "bas" mid-sentence does not', async () => {
  const got = rig();
  await V.startContinuous();
  await speakUp();
  FakeSR.live.say('bas do kilo chawal');
  audio.level = QUIET;
  await sleep(STT.VAD.endWordMs + 60);
  assert.equal(got.utter.length, 0, 'bas at the start is not an end');
  await until(() => got.utter.length === 1, 2000, 'the silence endpoint');
  await speakUp();
  FakeSR.live.say('रमेश को दो सौ बस');
  audio.level = QUIET; const quietAt = Date.now();
  await until(() => got.utter.length === 2, 2000, 'the end word');
  const waited = Date.now() - quietAt;
  assert.ok(waited < STT.VAD.endSilenceMs, `ended by the word after ${waited} ms, before the silence would`);
  assert.equal(got.utter[1][0], 'रमेश को दो सौ बस', 'the words are kept whole (the app reads "bas" too)');
  assert.equal(got.utter[1][1].endWord, 'बस');
  assert.deepEqual(got.sentences.at(-1), ['end', { id: 2, dropped: false, why: 'word' }]);
});

test('short noise is dropped: a knock, a cough with no words, a stray word with no voice', async () => {
  const got = rig();
  await V.startContinuous();
  audio.burst = 1; // one loud frame
  await sleep(150);
  assert.equal(got.sentences.length, 0, 'a knock opens nothing');
  await speakUp(); audio.level = QUIET; // voice, but the recognizer wrote nothing
  await until(() => got.sentences.some(([p, i]) => p === 'end' && i.dropped), 2000, 'the dropped cough');
  assert.equal(got.sentences.at(-1)[1].why, 'empty');
  FakeSR.live.say('हम्म'); // words with no voice under them (a radio far away), the meter has proven it hears
  await until(() => got.sentences.filter(([p]) => p === 'end').length === 2, 2000, 'the stray word');
  assert.deepEqual(got.sentences.at(-1)[1], { id: 2, dropped: true, why: 'short' });
  assert.equal(got.utter.length, 0); assert.equal(got.finals.length, 0);
});

test('the spoken reply pauses capture and the VAD, then resumes ~250 ms (scaled) after the audio ends', async () => {
  st.settings.speak = true; V.setVoiceMode('device');
  const got = rig();
  await V.startContinuous();
  const r1 = FakeSR.live;
  const said = V.speak('कितने रुपये?', 'hi');
  assert.equal(r1.aborted, true, 'the recognizer stops while the app talks');
  assert.equal(V.listeningState(), 'paused'); assert.deepEqual(got.listening.at(-1), ['paused', 'speaking']);
  assert.equal(liveTracks().length, 1, 'the stream stays open'); assert.equal(liveTracks()[0].enabled, false, '... muted');
  audio.level = LOUD; await sleep(60); // the app's own voice
  assert.equal(got.sentences.length, 0, 'the VAD hears nothing meanwhile'); assert.equal(FakeSR.live, null);
  await said; const endedAt = Date.now(); audio.level = QUIET;
  await until(() => V.listeningState() === 'on', 1000, 'resumed');
  assert.ok(Date.now() - endedAt >= STT.VAD.resumeMs - 10, `resumed ${Date.now() - endedAt} ms after the audio`);
  assert.ok(FakeSR.live && FakeSR.live !== r1, 'a fresh recognizer'); assert.equal(liveTracks()[0].enabled, true);
  assert.equal(mic.gets, 1, 'no new permission prompt');
  assert.deepEqual(got.listening.at(-1), ['on', null]);

  const a = V.speak('पहला', 'hi'); await sleep(20);
  const b = V.speak('दूसरा', 'hi'); // a newer reply takes over: still paused until it ends
  await a; await sleep(STT.VAD.resumeMs + 20);
  assert.equal(V.listeningState(), 'paused', 'not resumed between two replies');
  await b; await until(() => V.listeningState() === 'on', 1000, 'resumed after the last reply');
});

test('pause and resume let go of the stream and take it again; a hidden page does the same', async () => {
  const got = rig();
  await V.startContinuous();
  assert.equal(mic.gets, 1); assert.equal(liveTracks().length, 1);
  await speakUp(); FakeSR.live.say('रमेश');
  V.pauseContinuous();
  assert.equal(liveTracks().length, 0, 'released on pause'); assert.equal(FakeSR.live, null, 'no recognizer');
  assert.deepEqual(got.listening.at(-1), ['paused', 'user']); assert.equal(V.isListening(), false);
  assert.deepEqual(got.sentences.at(-1), ['end', { id: 1, dropped: true, why: 'paused' }], 'the half sentence is dropped');
  await sleep(STT.VAD.endSilenceMs + 50);
  assert.equal(got.utter.length, 0);
  assert.equal(await V.resumeContinuous(), 'on');
  assert.equal(mic.gets, 2); assert.equal(liveTracks().length, 1, 'taken again'); assert.ok(FakeSR.live);

  g.document.visibilityState = 'hidden'; fireDoc('visibilitychange');
  assert.equal(liveTracks().length, 0, 'released when hidden'); assert.deepEqual(got.listening.at(-1), ['paused', 'hidden']);
  g.document.visibilityState = 'visible'; fireDoc('visibilitychange');
  await until(() => V.listeningState() === 'on' && liveTracks().length === 1, 1000, 'back');
  assert.equal(mic.gets, 3);

  V.toggleMic(); assert.equal(V.listeningState(), 'paused', 'toggleMic pauses');
  g.document.visibilityState = 'hidden'; fireDoc('visibilitychange');
  V.toggleMic(); assert.equal(V.listeningState(), 'paused', 'resumed by the user but still hidden');
  g.document.visibilityState = 'visible'; fireDoc('visibilitychange');
  await until(() => V.listeningState() === 'on', 1000, 'on when visible again');
});

test('iPhone Safari: no Web Speech beside the recording; the AI partials are the preview and the AI final the sentence', async () => {
  stub({ ua: IPHONE }); V._resetVoice({ ai: true });
  const got = rig();
  assert.equal(await V.startContinuous(), 'on');
  assert.equal(FakeSR.made.length, 0, 'no recognizer on iPhone with the AI');
  assert.equal(V.providerId(), 'ai'); assert.equal(FakeMR.made.length, 1, 'the open stream is recorded');
  assert.equal(FakeMR.made[0].slice, STT.LANG_PROBE.sliceMs, 'fine slices for the partials');
  audio.level = LOUD;
  await until(() => got.interim.length > 0, 2000, 'a preview');
  assert.deepEqual(got.interim[0], ['रमेश को', { lang: 'hi', prob: 0.8, source: 'ai-partial' }]);
  assert.equal(got.utter.length, 0, 'a preview is not a sentence');
  audio.level = QUIET;
  await until(() => got.utter.length === 1, 3000, 'the sentence');
  assert.deepEqual(got.utter[0], [FINAL.text, { lang: 'hi', prob: 0.95, english: FINAL.english, source: 'ai', ms: got.utter[0][1].ms, aiLang: 'hi-IN', endWord: null, device: null }]);
  assert.equal(finals().length, 1, 'one final request'); assert.ok(partials().length >= 1);
  assert.deepEqual(got.finals[0][2], { text: FINAL.text, lang: 'hi', aiLang: 'hi-IN', prob: 0.95, english: FINAL.english, source: 'ai', ms: got.utter[0][1].ms });
  assert.deepEqual(got.working, [true, false]);
  assert.equal(FakeMR.made.length, 2, 'the next sentence is already being recorded');
});

test('iPhone before its audio is unlocked (no meter): the partial transcripts find the sentence and its end', async () => {
  stub({ ua: IPHONE }); audio.state = 'suspended'; V._resetVoice({ ai: true });
  const got = rig();
  await V.startContinuous();
  await until(() => got.interim.length > 0, 2000, 'a preview from the partials');
  assert.equal(got.sentences[0][1].cause, 'ai');
  await until(() => got.utter.length === 1, 3000, 'the sentence, once the partials stop changing');
  assert.equal(got.utter[0][0], FINAL.text); assert.equal(got.utter[0][1].source, 'ai');
});

test('desktop with the AI: its final text wins when it comes within aiWaitMs; a slow one gives way to the recognizer\'s words', async () => {
  V._resetVoice({ ai: true });
  const got = rig();
  await V.startContinuous();
  assert.equal(V.providerId(), 'ai'); assert.ok(FakeSR.live, 'the recognizer writes the preview beside the recording');
  await speakUp();
  FakeSR.live.say('रमेश को दो सौ उधार');
  audio.level = QUIET;
  await until(() => got.utter.length === 1, 2000, 'the AI sentence');
  assert.equal(got.utter[0][1].source, 'ai'); assert.equal(got.utter[0][1].english, FINAL.english);

  net.finalMs = 2000; // the AI is slow
  await speakUp();
  FakeSR.live.say('सुनीता ने पाँच सौ दिए');
  audio.level = QUIET; const quietAt = Date.now();
  await until(() => got.utter.length === 2, 3000, 'the recognizer sentence');
  assert.deepEqual(got.utter[1].slice(0, 1), ['सुनीता ने पाँच सौ दिए']);
  assert.equal(got.utter[1][1].source, 'browser');
  assert.ok(Date.now() - quietAt < STT.VAD.endSilenceMs + STT.VAD.aiWaitMs + 300, 'it did not wait for the slow AI');
  assert.equal(STT.aiListenReady({ ai: true }), true, 'a slow answer is not a failure');
});

test('without a mic stream of our own (getUserMedia refused) the words decide: endSilenceMs without new words ends the sentence', async () => {
  mic.deny = 'NotAllowedError';
  const got = rig();
  assert.equal(await V.startContinuous(), 'on', 'the recognizer alone');
  const r = FakeSR.live;
  r.say('रमेश को'); await sleep(80); r.say('रमेश को दो सौ');
  const lastWord = Date.now();
  r.end(); await until(() => FakeSR.live && FakeSR.live !== r, 1000);
  await until(() => got.utter.length === 1, 2000, 'the sentence');
  assert.ok(Date.now() - lastWord >= STT.VAD.endSilenceMs - 5, `${Date.now() - lastWord} ms after the last word`);
  assert.equal(got.utter[0][0], 'रमेश को दो सौ');

  V.stopContinuous(); stub({ sr: false, gum: false });
  const off = rig();
  assert.equal(await V.startContinuous(), 'off');
  assert.deepEqual(off.listening.at(-1), ['off', 'nomic'], 'no recognizer and no mic');
});

test('restartIn moves the recognizer to another language mid-sentence and keeps the words', async () => {
  const got = rig();
  await V.startContinuous();
  await speakUp();
  const r1 = FakeSR.live;
  r1.say('रमेश को');
  assert.equal(V.restartIn('mr'), true);
  assert.equal(r1.aborted, true);
  const r2 = FakeSR.live;
  assert.equal(r2.lang, 'mr-IN');
  r2.say('दोनशे दिले');
  assert.equal(got.interim.at(-1)[0], 'रमेश को दोनशे दिले');
  audio.level = QUIET;
  await until(() => got.utter.length === 1, 2000);
  assert.equal(got.utter[0][0], 'रमेश को दोनशे दिले');
  assert.equal(V.restartIn('xx'), false, 'unknown language');
});

test('endSentence() ends the sentence now (a tap on the live ticket)', async () => {
  const got = rig();
  await V.startContinuous();
  assert.equal(V.endSentence(), false, 'nothing being said');
  await speakUp();
  FakeSR.live.say('लक्ष्मी को चालीस रुपये');
  assert.equal(V.endSentence(), true);
  await until(() => got.utter.length === 1, 1000);
  assert.equal(got.utter[0][0], 'लक्ष्मी को चालीस रुपये');
});

test('stream(): the demo\'s sentence goes through onInterim word by word, then onUtterance and onFinal; the mic is held meanwhile', async () => {
  const got = rig();
  await V.startContinuous();
  const order = [];
  V.initVoice({ onInterim: (t) => order.push('i:' + t), onUtterance: (t, m) => order.push(['u', t, m.source]), onFinal: (t, via) => order.push(['f', t, via]) });
  const done = V.stream('Imran ne paanch sau', { wordMs: 10 });
  assert.equal(V.listeningState(), 'paused', 'the mic is held during the script'); assert.equal(V.providerId(), 'script');
  await done;
  assert.deepEqual(order, ['i:Imran', 'i:Imran ne', 'i:Imran ne paanch', 'i:Imran ne paanch sau', ['u', 'Imran ne paanch sau', 'stream'], ['f', 'Imran ne paanch sau', 'stream']]);
  await until(() => V.listeningState() === 'on', 1000, 'listening again');
  assert.equal(got.sentences.filter(([p]) => p === 'start').at(-1)[1].cause, 'stream');

  V.stopContinuous();
  const alone = [];
  V.initVoice({ onUtterance: (t, m) => alone.push([t, m.source, m.ms]), onFinal() {} });
  await V.stream('do chai', { wordMs: 5 });
  assert.deepEqual(alone, [['do chai', 'stream', 10]], 'the same without a session');
});

test('listen()/stopListening()/toggleMic() keep working without a session, and emit onUtterance with onFinal', async () => {
  const got = rig();
  assert.equal(V.listen(STT.browserProvider()), true);
  const r = FakeSR.live;
  r.say('रमेश को सौ', true); r.stop();
  assert.deepEqual(got.finals.map((f) => f.slice(0, 2)), [['रमेश को सौ', 'voice']]);
  assert.deepEqual(got.utter, [['रमेश को सौ', { lang: null, prob: null, english: null, source: 'browser', ms: null, aiLang: null, endWord: null }]]);
  assert.equal(V.isListening(), false);
  assert.equal(V.toggleMic(), true); assert.equal(V.isListening(), true);
  V.stopListening(); assert.equal(V.isListening(), false);
});

// Last: it loads a config with gemini on (the hooks of the tests above have no onLangHeard, so no probe ran there).
test('with the AI, each sentence gets its own language probe and partials; no language report after its utterance', async () => {
  net.config = { server: true, ai: true, gemini: true, tts: false }; STT._resetConfig(); await V.refreshCaps();
  Object.assign(STT.LANG_PROBE, { firstMs: 40, secondMs: 120, thirdMs: 200 });
  net.partial = { text: 'ரமேஷ் 200', lang: 'ta', aiLang: 'ta-IN', prob: 0.9 };
  const heard = [];
  const got = rig({ onLangHeard: (h) => heard.push({ ...h, utterances: got.utter.length }) });
  await V.startContinuous();
  await speakUp();
  FakeSR.live.say('रमेश 200');
  await until(() => heard.some((h) => h.source === 'probe'), 2000, 'the probe answer');
  assert.deepEqual([heard.find((h) => h.source === 'probe').lang, heard.find((h) => h.source === 'probe').sure], ['ta', true]);
  assert.equal(net.calls.filter((c) => c.url === 'api/lang').length, 1, 'sure at once: one probe');
  audio.level = QUIET;
  await until(() => got.utter.length === 1, 3000, 'the first sentence');
  const n = heard.length;
  assert.ok(heard.every((h) => h.utterances === 0), 'every report came before the utterance');
  await speakUp();
  FakeSR.live.say('सुनीता 500');
  await until(() => net.calls.filter((c) => c.url === 'api/lang').length === 2, 2000, 'a probe for the second sentence');
  await until(() => heard.length > n, 2000, 'its report');
  audio.level = QUIET;
  await until(() => got.utter.length === 2, 3000, 'the second sentence');
  assert.equal(finals().length, 2, 'one final request per sentence');
  assert.ok(partials().length >= 2, 'partials per sentence');
  STT._resetConfig(); net.config = {};
});

// ---------- v8: adaptive endpointing, barge-in (docs/CONTRACTS-v8.md, Pacing) ----------
test('v8 pauses: 1.8 s by default, 3 s while unfinished or after a joining word, 0.9 s for a one- or two-word reply', () => {
  const o = { ...VAD0 };
  assert.equal(STT.endSilenceFor('Ramesh ko do sau udhaar', null, o), 1800);
  assert.equal(STT.endSilenceFor('Ramesh ko', 'incomplete', o), 3000, 'a name without an amount');
  assert.equal(STT.endSilenceFor('Ramesh ko pachaas aur', 'complete', o), 3000, 'a trailing "aur" always waits');
  assert.equal(STT.endSilenceFor('haan', 'reply', o), 900);
  assert.equal(STT.endSilenceFor('सात नंबर', 'reply', o), 900);
  assert.equal(STT.endSilenceFor('Ramesh ko do sau rupaye', 'reply', o), 1800, 'a whole sentence is never cut short as a reply');
  assert.equal(STT.endSilenceFor('', 'reply', o), 1800, 'no words yet: the default');
  for (const [text, yes] of [['Ramesh ko 50 aur', true], ['Imran 200 and', true], ['रमेशला 50 आणि', true], ['ரமேஷ் 50 அப்புறம்', true], ['ਰਮੇਸ਼ 50 ਅਤੇ', true],
    ['aurangabad', false], ['Ramesh aur Suresh ko 50', false], ['', false]]) assert.equal(STT.continueWordIn(text), yes, text);
  assert.deepEqual(Object.keys(STT.CONTINUE_WORDS).sort(), ['bn', 'en', 'gu', 'hi', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'], 'all 11 languages');
});

test('barge-in detector: learns the reply\'s own echo, then a clearly louder voice for bargeMs fires once', () => {
  const o = { ...VAD0 };
  const d = STT.createBargeIn(o);
  let t = 0;
  const feed = (lvl, ms) => { let hit = 0; for (const end = t + ms; t < end;) { t += 50; if (d.push(lvl, t)) hit++; } return hit; };
  assert.equal(feed(0.02, 400), 0, 'warm-up: the app\'s own voice coming back');
  assert.equal(feed(0.05, 1000), 0, 'its echo going up and down is not the owner');
  assert.equal(feed(0.2, 200), 0, 'a short loud blip is not enough');
  assert.equal(feed(0.02, 100), 0);
  assert.equal(feed(0.2, 600), 1, 'the owner talking over it');
  assert.equal(feed(0.2, 600), 0, 'once');
  const quiet = STT.createBargeIn(o); t = 0;
  for (let i = 0; i < 8; i++) quiet.push(0.0005, (t += 50));
  let fired = false; for (let i = 0; i < 20; i++) fired ||= quiet.push(0.02, (t += 50));
  assert.equal(fired, false, 'never below minLevel x ratio, even after a silent warm-up');
});

test('v8 session: the end hint lengthens the pause while unfinished and shortens it for a reply', async () => {
  Object.assign(STT.VAD, { endSilenceMs: 200, incompleteMs: 600, replyMs: 80 });
  const got = rig();
  await V.startContinuous();
  V.setEndHint('incomplete');
  await speakUp();
  FakeSR.live.say('रमेश को');
  audio.level = QUIET; let quietAt = Date.now();
  await sleep(350);
  assert.equal(got.utter.length, 0, 'unfinished: still waiting after the usual pause');
  await until(() => got.utter.length === 1, 2000, 'the unfinished sentence, at last');
  assert.ok(Date.now() - quietAt >= 580, `waited ${Date.now() - quietAt} ms`);

  V.setEndHint('reply');
  await speakUp();
  FakeSR.live.say('हाँ');
  audio.level = QUIET; quietAt = Date.now();
  await until(() => got.utter.length === 2, 2000, 'the reply');
  const took = Date.now() - quietAt;
  assert.ok(took < 200, `a one-word reply ends quickly (${took} ms)`);
  assert.equal(got.utter[1][0], 'हाँ');
  V.setEndHint(null);
  assert.equal(V.endHintNow(), null);
  assert.equal(V.setEndHint('nonsense'), null, 'unknown hints are ignored');
});

test('v8 barge-in: the owner talking over a reply stops it and listening comes back at once', async () => {
  st.settings.speak = true; V.setVoiceMode('device');
  const ms0 = synth.ms, speak0 = synth.speak;
  synth.ms = 5000;
  let cancelled = 0;
  synth.speak = (u) => { setTimeout(() => u.onstart?.(), 5); synth.cur = setTimeout(() => u.onend?.(), synth.ms); };
  const cancel0 = synth.cancel; synth.cancel = () => { cancelled++; clearTimeout(synth.cur); };
  let barged = 0;
  try {
    const got = rig({ onBargeIn: () => barged++ });
    await V.startContinuous();
    const said = V.speak('रमेश का दो सौ बाकी है। और कुछ?', 'hi');
    assert.equal(V.listeningState(), 'paused');
    audio.level = 0.02; await sleep(STT.VAD.bargeWarmMs + 60); // the reply's own echo
    assert.equal(barged, 0, 'its own voice does not stop it');
    assert.equal(V.isSpeaking(), true);
    audio.level = LOUD; // the owner starts talking
    await until(() => barged === 1, 2000, 'barge-in');
    await said;
    assert.equal(V.isSpeaking(), false, 'the reply stopped');
    assert.ok(cancelled > 0, 'the speech engine was told to stop');
    await until(() => V.listeningState() === 'on', 500, 'listening again');
    assert.ok(FakeSR.live, 'the recognizer is back for what the owner says');
    assert.deepEqual(got.listening.at(-1), ['on', null]);
  } finally { synth.ms = ms0; synth.speak = speak0; synth.cancel = cancel0; }
});
