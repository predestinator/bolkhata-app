// AI voice (Sarvam TTS through POST /api/tts) on the server, and the talk-back choice in the app: AI voice, then a natural
// device voice, then text only. A local fake Sarvam and fakes of the browser's Audio and speechSynthesis. No network.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer, pickSpeaker, lruCache } from '../server.js';

const KEY = 'sk-sarvam-SECRET-4242';
const MP3 = Buffer.from('ID3-fake-mp3-audio-bytes');
const listen = (s) => new Promise((r) => s.listen(0, () => r(`http://localhost:${s.address().port}`)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeSarvam() {
  const s = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    s.calls.push({ url: req.url, key: req.headers['api-subscription-key'], body: JSON.parse(b || '{}') });
    if (s.delay) await sleep(s.delay);
    if (typeof s.mode === 'number') {
      res.writeHead(s.mode, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { message: `bad key ${KEY}`, code: 'insufficient_quota_error' } }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(s.mode === 'empty' ? { request_id: 'r0', audios: [] } : { request_id: 'r1', audios: [MP3.toString('base64')] }));
  });
  s.calls = []; s.mode = 'ok'; s.delay = 0;
  return s;
}

async function rig(opts = {}) {
  const up = fakeSarvam(), upBase = await listen(up);
  const lines = [];
  const srv = createServer({ key: '', geminiKey: '', sarvamKey: KEY, sarvamBase: upBase, logger: (o) => lines.push(JSON.stringify(o)), ...opts });
  const base = await listen(srv);
  const tts = (body, headers = {}) => fetch(base + '/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { up, srv, base, lines, tts, close: () => { srv.close(); up.close(); } };
}

test('tts: speaks through Sarvam with the server key, caches, revalidates by ETag, coalesces, and logs no content', async () => {
  const r = await rig();
  try {
    const a = await r.tts({ text: '  कितने   रुपये? ', lang: 'hi' });
    assert.equal(a.status, 200);
    assert.equal(a.headers.get('content-type'), 'audio/mpeg');
    assert.equal(a.headers.get('cache-control'), 'private, max-age=604800');
    assert.equal(a.headers.get('x-cache'), 'miss');
    const tag = a.headers.get('etag'); assert.match(tag, /^"[\w-]{32}"$/, 'strong ETag');
    assert.deepEqual(Buffer.from(await a.arrayBuffer()), MP3);
    assert.equal(r.up.calls.length, 1);
    const c = r.up.calls[0];
    assert.equal(c.url, '/text-to-speech'); assert.equal(c.key, KEY);
    assert.deepEqual(c.body, { text: 'कितने रुपये?', language_code: 'hi-IN', model: 'bulbul:v3', speaker: 'ishita', speech_sample_rate: 22050, output_audio_codec: 'mp3' });

    const b = await r.tts({ text: 'कितने रुपये?', lang: 'hi' });
    assert.equal(b.status, 200); assert.equal(b.headers.get('x-cache'), 'hit'); assert.equal(b.headers.get('etag'), tag);
    assert.deepEqual(Buffer.from(await b.arrayBuffer()), MP3);
    assert.equal(r.up.calls.length, 1, 'a repeated phrase costs nothing');

    const n = await r.tts({ text: 'कितने रुपये?', lang: 'hi' }, { 'If-None-Match': `W/"other", ${tag}` });
    assert.equal(n.status, 304); assert.equal(await n.text(), ''); assert.equal(n.headers.get('etag'), tag);
    assert.equal(r.up.calls.length, 1);

    const o = await r.tts({ text: 'କେତେ ଟଙ୍କା?', lang: 'or' });
    assert.equal(o.status, 200); assert.equal(r.up.calls.at(-1).body.language_code, 'od-IN', 'Odia uses Sarvam\'s od-IN');
    assert.notEqual(o.headers.get('etag'), tag);

    r.up.delay = 60; const before = r.up.calls.length;
    const both = await Promise.all([r.tts({ text: 'Ramesh owes ₹120', lang: 'en' }), r.tts({ text: 'Ramesh owes ₹120', lang: 'en' })]);
    assert.deepEqual(both.map((x) => x.status), [200, 200]);
    assert.equal(r.up.calls.length, before + 1, 'a prefetch and the real request pay once');

    const cfg = await (await fetch(r.base + '/api/config')).json();
    assert.deepEqual(cfg, { server: true, wispr: false, ai: true, gemini: false, tts: true, whatsapp: false, stream: false, hold: false, cards: true });

    const ttsLogs = r.lines.filter((l) => l.includes('/api/tts'));
    assert.ok(ttsLogs.length >= 6);
    for (const l of r.lines) {
      assert.doesNotMatch(l, new RegExp(KEY), 'the key never reaches a log line');
      assert.doesNotMatch(l, /कितने|Ramesh|ଟଙ୍କା/, 'nor does the text');
    }
    const first = JSON.parse(ttsLogs[0]);
    assert.equal(first.lang, 'hi'); assert.equal(first.chars, 12); assert.equal(first.status, 200); assert.equal(first.cache, 'miss');
    assert.equal(typeof first.ms, 'number'); assert.equal(typeof first.upstreamMs, 'number');
  } finally { r.close(); }
});

test('tts: bad input is 400, wrong method 405, too big 413, not JSON 415; no key is 503 no-ai', async () => {
  const r = await rig();
  try {
    assert.equal((await fetch(r.base + '/api/tts')).status, 405);
    for (const body of [{ lang: 'hi' }, { text: '   ', lang: 'hi' }, { text: 'x'.repeat(1001), lang: 'hi' }, { text: 'hello', lang: 'xx' }, { text: 'hello' }, { text: 5, lang: 'hi' }, '{nope', '[]'])
      assert.equal((await r.tts(body)).status, 400, JSON.stringify(body).slice(0, 40));
    assert.equal((await r.tts({ text: 'x'.repeat(1000), lang: 'hi' })).status, 200, '1000 characters is allowed');
    assert.equal((await fetch(r.base + '/api/tts', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'hi' })).status, 415);
    assert.equal((await r.tts({ text: 'a', lang: 'hi', pad: 'x'.repeat(20000) })).status, 413);
  } finally { r.close(); }
  const keyless = createServer({ quiet: true, sarvamKey: '', geminiKey: '' }); const kb = await listen(keyless);
  try {
    const x = await fetch(kb + '/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'hi', lang: 'hi' }) });
    assert.equal(x.status, 503); assert.deepEqual(await x.json(), { error: 'no-ai' });
    assert.equal((await (await fetch(kb + '/api/config')).json()).ai, false);
  } finally { keyless.close(); }
});

test('tts: upstream failures become 502 / 504 and never echo the key or the upstream message', async () => {
  const r = await rig({ sarvamTimeoutMs: 150 });
  try {
    for (const code of [402, 403, 429, 500]) {
      r.up.mode = code;
      const x = await r.tts({ text: 'fail ' + code, lang: 'hi' });
      assert.equal(x.status, 502, String(code));
      const body = await x.text();
      assert.deepEqual(JSON.parse(body), { error: 'upstream' });
      assert.doesNotMatch(body, /SECRET|bad key|quota/);
    }
    r.up.mode = 'empty';
    assert.equal((await r.tts({ text: 'no audio', lang: 'hi' })).status, 502);
    r.up.mode = 'ok'; r.up.delay = 400;
    const slow = await r.tts({ text: 'slow', lang: 'hi' });
    assert.equal(slow.status, 504); assert.deepEqual(await slow.json(), { error: 'upstream-timeout' });
    r.up.delay = 0;
    const ok = await r.tts({ text: 'fail 500', lang: 'hi' });
    assert.equal(ok.status, 200, 'failures are not cached');
    const logged = r.lines.map((l) => JSON.parse(l)).filter((l) => l.status === 502);
    assert.ok(logged.some((l) => l.upstream === 402 && l.upstreamCode === 'insufficient_quota_error'), 'the log says why');
    for (const l of r.lines) assert.doesNotMatch(l, /SECRET/);
  } finally { r.close(); }
  const dead = createServer({ quiet: true, sarvamKey: KEY, sarvamBase: 'http://127.0.0.1:9' }); const db = await listen(dead);
  try {
    const x = await fetch(db + '/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'hi', lang: 'hi' }) });
    assert.equal(x.status, 502);
  } finally { dead.close(); }
});

test('tts: per-client rate limit counts only cache misses', async () => {
  const r = await rig({ ttsLimit: 2, quiet: true });
  try {
    const as = (ip) => ({ 'fly-client-ip': ip });
    assert.equal((await r.tts({ text: 'one', lang: 'hi' }, as('1.1.1.1'))).status, 200);
    assert.equal((await r.tts({ text: 'two', lang: 'hi' }, as('1.1.1.1'))).status, 200);
    const third = await r.tts({ text: 'three', lang: 'hi' }, as('1.1.1.1'));
    assert.equal(third.status, 429); assert.ok(Number(third.headers.get('retry-after')) > 0);
    assert.deepEqual(await third.json(), { error: 'rate-limited' });
    assert.equal((await r.tts({ text: 'one', lang: 'hi' }, as('1.1.1.1'))).status, 200, 'a cached phrase is still served');
    assert.equal((await r.tts({ text: 'three', lang: 'hi' }, as('2.2.2.2'))).status, 200, 'another client has its own budget');
  } finally { r.close(); }
});

test('speaker: SARVAM_SPEAKER when Sarvam knows it, else shubh; the LRU keeps the newest within its bounds', async () => {
  assert.equal(pickSpeaker(undefined), 'ishita');
  assert.equal(pickSpeaker(''), 'ishita');
  assert.equal(pickSpeaker('Kavya'), 'kavya');
  assert.equal(pickSpeaker('bogus'), 'shubh');
  const r = await rig({ ttsSpeaker: 'nobody', quiet: true });
  try { await r.tts({ text: 'hello', lang: 'en' }); assert.equal(r.up.calls[0].body.speaker, 'shubh'); } finally { r.close(); }

  const c = lruCache(2, 1000);
  c.set('a', Buffer.alloc(100)); c.set('b', Buffer.alloc(100)); c.get('a'); c.set('c', Buffer.alloc(100));
  assert.ok(c.get('a') && c.get('c')); assert.equal(c.get('b'), undefined, 'least recently used goes first');
  assert.equal(c.size, 2); assert.equal(c.bytes, 200);
  c.set('big', Buffer.alloc(600)); assert.equal(c.get('big'), undefined, 'one huge entry is not cached');
  const d = lruCache(10, 250); d.set('x', Buffer.alloc(60)); d.set('y', Buffer.alloc(60)); d.set('z', Buffer.alloc(60)); d.set('w', Buffer.alloc(60)); d.set('v', Buffer.alloc(60));
  assert.ok(d.bytes <= 250); assert.equal(d.get('x'), undefined);
});

test('CSP lets the page play audio from blob: and data: URLs and stays strict otherwise', async () => {
  const srv = createServer({ quiet: true }); const base = await listen(srv);
  try {
    const csp = (await fetch(base + '/')).headers.get('content-security-policy');
    assert.match(csp, /media-src 'self' blob: data:/);
    assert.match(csp, /default-src 'self'/); assert.match(csp, /script-src 'self';/); assert.match(csp, /object-src 'none'/);
    assert.doesNotMatch(csp, /sarvam/, 'the browser never talks to Sarvam directly');
  } finally { srv.close(); }
});

// ---------- the app's talk-back ----------
const g = globalThis;
g.window = g;
Object.defineProperty(g, 'navigator', { value: { onLine: true }, configurable: true, writable: true });

const net = { calls: [], mode: 'ok' };
const realFetch = g.fetch; // the server tests above use the real one
g.fetch = async (url, init = {}) => {
  if (/^https?:/.test(String(url))) return realFetch(url, init);
  net.calls.push({ url: String(url), init });
  if (String(url) === 'api/config') return new Response(JSON.stringify({ server: true, wispr: false, ai: true }), { headers: { 'Content-Type': 'application/json' } });
  if (String(url) !== 'api/tts') return new Response('nope', { status: 404 });
  if (net.mode === 'hang') return new Promise(() => {});
  if (typeof net.mode === 'number') return new Response(JSON.stringify({ error: 'upstream' }), { status: net.mode, headers: { 'Content-Type': 'application/json' } });
  return new Response(MP3, { headers: { 'Content-Type': 'audio/mpeg' } });
};
class FakeAudio {
  constructor() { FakeAudio.made++; }
  play() {
    FakeAudio.played.push(this.src);
    if (!String(this.src).startsWith('data:')) queueMicrotask(() => { this.onplaying?.(); if (!FakeAudio.hold) setTimeout(() => this.onended?.(), 5); });
    return Promise.resolve();
  }
  pause() { this.paused = true; }
}
FakeAudio.made = 0; FakeAudio.played = []; FakeAudio.hold = false;
g.Audio = FakeAudio;
const synth = { voices: [], spoken: [], getVoices() { return this.voices; }, speak(u) { this.spoken.push(u); setTimeout(() => u.onend?.(), 5); }, cancel() {}, addEventListener() {} };
g.speechSynthesis = synth;
g.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };

const VOICES = {
  compactHi: { name: 'Lekha', lang: 'hi-IN', localService: true, voiceURI: 'com.apple.voice.compact.hi-IN.Lekha' },
  sapiHi: { name: 'Microsoft Hemant - Hindi (India)', lang: 'hi-IN', localService: true, voiceURI: 'Microsoft Hemant - Hindi (India)' },
  googleHi: { name: 'Google हिन्दी', lang: 'hi-IN', localService: false, voiceURI: 'Google हिन्दी' },
  edgeHi: { name: 'Microsoft Swara Online (Natural) - Hindi (India)', lang: 'hi-IN', localService: false, voiceURI: 'Microsoft Swara Online (Natural) - Hindi (India)' },
  enhancedHi: { name: 'Lekha (Enhanced)', lang: 'hi_IN', localService: true, voiceURI: 'com.apple.voice.enhanced.hi-IN.Lekha' },
  espeakMr: { name: 'eSpeak Marathi', lang: 'mr', localService: true, voiceURI: 'espeak-mr' },
  googleUS: { name: 'Google US English', lang: 'en-US', localService: false, voiceURI: 'Google US English' },
  compactNet: { name: 'Compact Hindi', lang: 'hi-IN', localService: false, voiceURI: 'compact-hi' },
};

const OD = await import('../src/ondevice.js');
const V = await import('../src/voice.js');
const STT = await import('../src/stt.js');
const { st } = await import('../src/store.js');

beforeEach(() => {
  net.calls = []; net.mode = 'ok';
  synth.voices = []; synth.spoken = [];
  FakeAudio.played = []; FakeAudio.hold = false;
  g.navigator.onLine = true;
  st.settings.speak = true; st.settings.voice = 'auto'; st.settings.lang = 'hi';
  V.AI_VOICE.waitMs = 4000; V.AI_VOICE.fetchMs = 15000;
  V._resetVoice({ ai: true });
});
const ttsCalls = () => net.calls.filter((c) => c.url === 'api/tts');

test('goodVoice: natural voices only, compact and formant voices refused; anyVoice keeps the old fallbacks', () => {
  const v = VOICES;
  assert.equal(OD.goodVoice('hi', [v.compactHi, v.sapiHi]), null, 'only robotic voices: none');
  assert.equal(OD.goodVoice('hi', [v.compactHi, v.googleHi]), v.googleHi);
  assert.equal(OD.goodVoice('hi-IN', [v.sapiHi, v.edgeHi]), v.edgeHi);
  assert.equal(OD.goodVoice('hi', [v.enhancedHi, v.compactHi]), v.enhancedHi, 'Apple enhanced, Android-style hi_IN tag');
  assert.equal(OD.goodVoice('hi', [v.compactNet]), null, 'compact wins over localService: false');
  assert.equal(OD.goodVoice('mr', [v.espeakMr, v.googleHi]), null, 'no robotic Marathi, and no Hindi voice for Marathi');
  assert.equal(OD.goodVoice('en', [v.googleUS]), v.googleUS, 'another English region is fine');
  assert.equal(OD.goodVoice('ta', []), null);
  assert.equal(OD.isGoodVoice(v.googleHi), true); assert.equal(OD.isGoodVoice(v.sapiHi), false);
  assert.equal(OD.anyVoice('hi', [v.sapiHi]), v.sapiHi);
  assert.equal(OD.anyVoice('mr', [v.sapiHi]), v.sapiHi, 'Marathi may borrow a Hindi voice when asked for a device voice');
  assert.equal(OD.anyVoice('hi', [v.sapiHi, v.googleHi]), v.googleHi, 'natural first');
});

test('chooseVoice: ai, then a natural device voice, then text; the modes narrow it', () => {
  const C = V.chooseVoice;
  assert.equal(C({ mode: 'auto', ai: true, good: true, synth: true }), 'ai');
  assert.equal(C({ mode: 'auto', ai: false, good: true, synth: true }), 'device');
  assert.equal(C({ mode: 'auto', ai: false, good: false, synth: true }), 'text');
  assert.equal(C({ mode: 'auto', ai: false, good: true, synth: false }), 'text');
  assert.equal(C({ mode: 'ai', ai: false, good: true, synth: true }), 'text', 'AI or text, never robotic');
  assert.equal(C({ mode: 'ai', ai: true }), 'ai');
  assert.equal(C({ mode: 'device', ai: true, good: false, synth: true }), 'device');
  assert.equal(C({ mode: 'device', synth: false }), 'text');
  assert.equal(C({ mode: 'text', ai: true, good: true, synth: true }), 'text');
  assert.equal(C({ mode: 'auto', speakOn: false, ai: true }), 'text');
});

test('speak: the AI voice plays the server audio; repeats and prefetched phrases play from this tab', async () => {
  synth.voices = [VOICES.googleHi];
  assert.equal(V.voiceStatus().effective, 'ai');
  await V.speak('कितने   रुपये?', 'hi', { quiet: true });
  assert.equal(ttsCalls().length, 1);
  const c = ttsCalls()[0];
  assert.equal(c.init.method, 'POST'); assert.deepEqual(JSON.parse(c.init.body), { text: 'कितने रुपये?', lang: 'hi' });
  assert.equal(FakeAudio.played.length, 1); assert.match(FakeAudio.played[0], /^blob:/);
  assert.equal(synth.spoken.length, 0, 'no device voice when the AI spoke');
  assert.equal(V.voiceStatus().last, 'ai');
  assert.equal(V.spokenLog.at(-1).voice, 'ai'); assert.equal(V.spokenLog.at(-1).lang, 'hi-IN');

  await V.speak('कितने रुपये?', 'hi');
  assert.equal(ttsCalls().length, 1, 'cached in the tab'); assert.equal(FakeAudio.played.length, 2);

  assert.equal(await V.prefetchSpeech('₹500 जमा', 'hi'), true);
  assert.equal(ttsCalls().length, 2);
  await V.speak('₹500 जमा', 'hi');
  assert.equal(ttsCalls().length, 2, 'the prefetched sentence plays without asking again');

  await V.speak('வணக்கம்', 'ta');
  assert.equal(JSON.parse(ttsCalls().at(-1).init.body).lang, 'ta');
});

test('speak: an AI failure falls back to a natural device voice, then backs off the AI for a while', async () => {
  synth.voices = [VOICES.sapiHi, VOICES.googleHi];
  net.mode = 502;
  await V.speak('पहला', 'hi');
  assert.equal(ttsCalls().length, 1);
  assert.equal(synth.spoken.length, 1); assert.equal(synth.spoken[0].voice, VOICES.googleHi); assert.equal(synth.spoken[0].lang, 'hi-IN');
  assert.equal(V.voiceStatus().last, 'device');
  assert.equal(V.voiceStatus().ai, false, 'backed off');
  await V.speak('दूसरा', 'hi');
  assert.equal(ttsCalls().length, 1, 'no new AI call during the back-off'); assert.equal(synth.spoken.length, 2);
});

test('speak: no audio within the wait falls back; with only a robotic voice it stays text', async () => {
  V.AI_VOICE.waitMs = 60; V.AI_VOICE.fetchMs = 300;
  synth.voices = [VOICES.edgeHi];
  net.mode = 'hang';
  const t0 = Date.now();
  await V.speak('धीमा', 'hi');
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(synth.spoken.length, 1); assert.equal(synth.spoken[0].voice, VOICES.edgeHi);

  V._resetVoice({ ai: true });
  synth.voices = [VOICES.compactHi, VOICES.sapiHi]; synth.spoken = [];
  net.mode = 500;
  await V.speak('फिर से', 'hi');
  assert.equal(synth.spoken.length, 0, 'a robotic voice is worse than none');
  assert.equal(V.voiceStatus().last, 'text');
});

test('modes: ai never uses the device, device never the network, text never speaks; offline auto uses a natural voice', async () => {
  synth.voices = [VOICES.googleHi, VOICES.sapiHi];
  V.setVoiceMode('ai'); net.mode = 500;
  await V.speak('एक', 'hi');
  assert.equal(synth.spoken.length, 0); assert.equal(V.voiceStatus().last, 'text');

  V._resetVoice({ ai: true }); synth.voices = [VOICES.sapiHi];
  assert.equal(V.setVoiceMode('device'), 'device');
  await V.speak('दो', 'hi');
  assert.equal(ttsCalls().length, 1, 'only the earlier AI-mode call'); assert.equal(synth.spoken.length, 1);
  assert.equal(synth.spoken[0].voice, VOICES.sapiHi, 'the explicit device mode accepts a basic voice');
  assert.deepEqual(V.voiceStatus(), { mode: 'device', effective: 'device', deviceVoice: VOICES.sapiHi.name, ai: true, last: 'device' });

  V.setVoiceMode('text'); synth.spoken = [];
  const p = V.speak('तीन', 'hi'); await p;
  assert.equal(synth.spoken.length, 0); assert.equal(V.spokenLog.at(-1).voice, 'text', 'still logged and written');
  assert.equal(V.setVoiceMode('loud'), 'text', 'unknown modes are ignored'); assert.equal(st.settings.voice, 'text');

  V.setVoiceMode('auto'); synth.voices = [VOICES.googleHi]; g.navigator.onLine = false; net.calls = [];
  assert.deepEqual(V.voiceStatus(), { mode: 'auto', effective: 'device', deviceVoice: VOICES.googleHi.name, ai: false, last: 'text' });
  await V.speak('चार', 'hi');
  assert.equal(net.calls.length, 0, 'offline: no network'); assert.equal(synth.spoken.length, 1);

  st.settings.speak = false; synth.spoken = [];
  await V.speak('पांच', 'hi'); assert.equal(synth.spoken.length, 0, 'talk-back off is still off');
});

test('a newer reply cancels the one playing; refreshCaps reads ai from the server', async () => {
  FakeAudio.hold = true;
  let firstDone = false;
  const first = V.speak('बहुत लंबा जवाब', 'hi').then(() => (firstDone = true));
  await sleep(20);
  assert.equal(V.isSpeaking(), true); assert.equal(firstDone, false);
  FakeAudio.hold = false;
  const second = V.speak('नया जवाब', 'hi');
  await first; assert.equal(firstDone, true, 'the old reply resolved when it was cut off');
  await second;
  assert.equal(V.isSpeaking(), false);
  assert.equal(FakeAudio.played.length, 2);

  V._resetVoice({ ai: false }); STT._resetConfig();
  assert.equal(V.voiceStatus().ai, false);
  const caps = await V.refreshCaps();
  assert.equal(caps.cfg.ai, true); assert.equal(V.voiceStatus().ai, true);
});
