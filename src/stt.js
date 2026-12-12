// Speech-to-text providers behind one interface.
//   start({ lang, hints, keyterms, onInterim, onFinal, onError, onEnd, onWorking })  ->  stop()
//   onInterim(text, meta?) meta comes from the AI provider only: { lang: our code | null, prob: 0..1 | null,
//                          source: 'browser' | 'ai-partial' }  'browser' = the live recognizer's words (lang = the language
//                          it listens in); 'ai-partial' = the AI's transcript of the recording so far (see Partials below).
//   onFinal(text, heard?)  heard is extra detail some providers add (the AI provider always does):
//                          { text, lang: our code | null, aiLang: 'ta-IN' | null, prob: 0..1 | null, english: string | null,
//                            source: 'ai' | 'browser' | 'ai-partial' }   'browser' = the AI was skipped or failed, text is the
//                          live recognizer's; 'ai-partial' = the same, with no recognizer text: the last partial transcript.
// 0. 'ai'      Sarvam or Gemini via our server (POST api/listen): records the sentence with MediaRecorder while the browser /
//              on-device recognizer keeps writing the live ticket, then sends the recording once with lang "auto" so the
//              server says which Indian language was spoken (and an English translation). Audio leaves the phone for our
//              server and the AI service (Sarvam, else Google Gemini). Used only online, when api/config says ai, and falls
//              back to the live recognizer's text.
// 1. 'local'   Web Speech API with processLocally: audio never leaves the phone and it works offline. Needs the
//              browser's on-device model for the language (ondevice.js checks and installs it).
// 2. 'wispr'   Wispr Flow REST API (https://api-docs.wisprflow.ai). Needs a key: either WISPR_API_KEY on the
//              bundled server (proxied at /api/stt, key never reaches the browser) or a key pasted in Settings
//              (kept only in this browser's localStorage, sent straight to Wispr). Without a key it reports "key not set".
// 3. 'browser' Web Speech API using the browser's own (cloud) recognizer. No key. The fallback so the app always starts.
// 4. 'script'  Plays a sentence word by word through the same callbacks. Used by the demo and the tap-to-hear examples.
//
// restartIn(tag)  providers with a live recognizer ('ai', 'local', 'browser') can switch its language mid-sentence: the
//                 words heard so far stay in front of the new recognizer's, and the AI recording keeps running, so the
//                 final AI transcript still covers the whole sentence. Wispr only changes the language of its upload.
// Partials        the 'ai' provider, started with { partials: true } (voice.js: when api/config says ai), posts the
//                 recording so far to api/listen with partial=1 once ~1.2 s of speech is in, then every ~1.5 s (one in
//                 flight; a newer one aborts the stale one), until 28 s, offline, or the sentence ends. Each transcript goes
//                 to onInterim with source 'ai-partial'. While the live recognizer writes words they are shown instead (they
//                 come faster), unless the AI hears another language than the recognizer listens in: then the AI's text.
// Language probe  the 'ai' provider, started with { langProbe: true, current, onLangHeard }, posts the first ~1.2 s of
//                 speech to api/lang (Gemini Decisions), then ~2.5 s and ~4 s while unsure. The language of each partial
//                 transcript is evidence too. onLangHeard({ lang, prob, ms, probabilities, source: 'probe' | 'partial',
//                 sure }) gets each answer; ms = speech covered by the sample; sure = see langSure(). No more probes once
//                 sure, and no reports after restartIn() or onFinal.
import { makeLocal, biasPhrases } from './ondevice.js';
import { isLang, fromAiTag } from './langs.js';

export const WISPR_BASE = 'https://platform-api.wisprflow.ai/api/v1/dash';
export const WISPR_REST = WISPR_BASE + '/api';          // API-key auth (a key pasted in this browser)
export const WISPR_CLIENT = WISPR_BASE + '/client_api'; // client-token auth (token minted by our server)

let minted = null; // { token, until }
/** A Wispr client token from our server (POST api/wispr-token), cached until a minute before it expires. */
export async function wisprToken(fetchImpl = globalThis.fetch, now = Date.now()) {
  if (minted && minted.until - 60000 > now) return minted.token;
  try {
    const r = await fetchImpl('api/wispr-token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j?.access_token) return null;
    minted = { token: j.access_token, until: now + (Number(j.expires_in) || 3600) * 1000 };
    return minted.token;
  } catch { return null; }
}
export function _resetToken() { minted = null; }
const LS_KEY = 'bolkhata.wisprKey';

// ---------- audio helpers (pure, unit-tested) ----------
export function downmixResample(channels, fromRate, toRate = 16000) {
  const n = channels[0].length, mono = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) mono[i] += ch[i] / channels.length;
  if (fromRate === toRate) return mono;
  const ratio = fromRate / toRate, out = new Float32Array(Math.floor(n / ratio));
  for (let i = 0; i < out.length; i++) { // box-filter average, good enough for speech
    const a = Math.floor(i * ratio), b = Math.min(n, Math.floor((i + 1) * ratio));
    let s = 0; for (let j = a; j < b; j++) s += mono[j]; out[i] = s / Math.max(1, b - a);
  }
  return out;
}
export function encodeWav(samples, rate = 16000) {
  const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) { const x = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
  return new Uint8Array(buf);
}
export function toBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
/** Request body per Wispr docs: base64 16 kHz WAV, ISO-639-1 language list, context with names for spelling. */
export function wisprBody(b64, lang, hints = []) {
  return { audio: b64, language: [lang.slice(0, 2)], context: { app: { name: 'BolKhata', type: 'other' }, dictionary_context: hints.slice(0, 200) } };
}

// ---------- key / config ----------
export const browserKey = () => { try { return localStorage.getItem(LS_KEY) || ''; } catch { return ''; } };
export const setBrowserKey = (k) => (k ? localStorage.setItem(LS_KEY, k.trim()) : localStorage.removeItem(LS_KEY));
let serverCfg = null;
const NO_SERVER = () => ({ wispr: false, server: false, ai: false, gemini: false });
/** { server, wispr, ai, gemini, tts? } from api/config, asked once per session (again after an offline start). */
export async function serverConfig() {
  if (serverCfg) return serverCfg;
  if (globalThis.navigator?.onLine === false) return NO_SERVER(); // offline: ask again next time
  try { const r = await fetch('api/config', { cache: 'no-store' }); serverCfg = r.ok ? { ...NO_SERVER(), ...(await r.json()) } : NO_SERVER(); }
  catch { serverCfg = NO_SERVER(); }
  return serverCfg;
}
export function _resetConfig() { serverCfg = null; }
export function wisprReady(cfg) { return !!(cfg?.wispr || browserKey()); }

// ---------- providers ----------
export function browserSupported() { return typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition); }

let phrasesRefused = false; // the recognizer said 'phrases-not-supported' once: stop sending them this session
const join = (a, b) => [a, b].filter(Boolean).join(' ');

/**
 * Web Speech. local: true asks for on-device recognition; hints are boosted as phrases where supported.
 * restartIn(tag, { carry }?) aborts the recognizer and opens a new one in tag; the words heard so far are kept in front,
 * or carry instead when given (the AI provider passes the AI's text when the old recognizer heard the wrong language).
 */
export function browserProvider({ local = false } = {}) {
  let rec = null, stopped = false, restart = null, restartCarry = null;
  const p = {
    id: local ? 'local' : 'browser',
    local: false, phrases: 0,
    start({ lang, hints = [], onInterim, onFinal, onError, onEnd }) {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { onError?.('unsupported'); onEnd?.(); return; }
      let carry = ''; // words heard before a restartIn()
      const open = (tag) => {
        let finalText = '', shown = '', retry = false;
        const r = rec = new SR(); r.lang = tag; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
        p.local = local && makeLocal(r);
        p.phrases = phrasesRefused ? 0 : biasPhrases(r, hints);
        r.onresult = (e) => {
          let interim = ''; finalText = '';
          for (const x of e.results) (x.isFinal ? (finalText += x[0].transcript + ' ') : (interim += x[0].transcript));
          shown = (finalText + interim).trim();
          onInterim?.(join(carry, shown));
        };
        r.onerror = (e) => {
          if (restart) return; // the abort restartIn() asked for
          if (e.error === 'phrases-not-supported' && p.phrases) { phrasesRefused = true; retry = true; return; }
          if (e.error !== 'aborted' && e.error !== 'no-speech') onError?.(e.error);
        };
        r.onend = () => {
          if (rec === r) rec = null;
          const next = restart, keep = restartCarry; restart = null; restartCarry = null;
          if (next && !stopped) { carry = keep ?? join(carry, shown); return open(next); }
          if (retry && !stopped) return open(tag);
          const t = join(carry, finalText.trim());
          if (t) onFinal?.(t);
          onEnd?.();
        };
        try { r.start(); } catch (e) { if (rec === r) rec = null; onError?.(String(e.message || e)); onEnd?.(); }
      };
      open(lang);
    },
    stop() { stopped = true; restart = null; try { rec?.stop(); } catch {} },
    restartIn(tag, { carry } = {}) {
      if (!rec || stopped || !tag) return false;
      restart = tag; restartCarry = typeof carry === 'string' ? carry.trim() : null;
      try { if (typeof rec.abort === 'function') rec.abort(); else rec.stop(); } catch { restart = null; restartCarry = null; return false; }
      return true;
    },
  };
  return p;
}

/** Speaks a sentence into the app without a microphone: interim text grows word by word, then the final text. */
export function scriptProvider(text, { wordMs = 320, holdMs = 450 } = {}) {
  const timers = [];
  let cancelled = false, endCb = null;
  return {
    id: 'script',
    start({ onInterim, onFinal, onEnd }) {
      endCb = onEnd;
      const words = String(text).trim().split(/\s+/).filter(Boolean);
      words.forEach((_, i) => timers.push(setTimeout(() => !cancelled && onInterim?.(words.slice(0, i + 1).join(' ')), wordMs * (i + 1))));
      timers.push(setTimeout(() => { if (cancelled) return; cancelled = true; onFinal?.(words.join(' ')); onEnd?.(); }, wordMs * words.length + holdMs));
    },
    stop() { if (cancelled) return; cancelled = true; timers.forEach(clearTimeout); endCb?.(); },
  };
}

export function wisprProvider() {
  let stopFn = null, curLang = null; // restartIn() changes the language of the upload
  return {
    id: 'wispr',
    async start({ lang, hints = [], onInterim, onFinal, onError, onEnd }) {
      const cfg = await serverConfig();
      const key = browserKey();
      curLang = lang;
      if (!cfg.wispr && !key) { onError?.('key not set'); onEnd?.(); return; }
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); }
      catch (e) { onError?.('mic: ' + (e.name || e.message)); onEnd?.(); return; }
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const src = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      const chunks = []; let heard = false, quietSince = performance.now(), done = false;
      const t0 = performance.now();
      proc.onaudioprocess = (ev) => {
        const d = new Float32Array(ev.inputBuffer.getChannelData(0)); chunks.push(d);
        let rms = 0; for (const x of d) rms += x * x; rms = Math.sqrt(rms / d.length);
        const now = performance.now();
        if (rms > 0.02) { heard = true; quietSince = now; }
        onInterim?.(heard ? '🎙 …' : '');
        if ((heard && now - quietSince > 1300) || now - t0 > 15000 || (!heard && now - t0 > 6000)) finish();
      };
      src.connect(proc); proc.connect(ctx.destination);
      const finish = async () => {
        if (done) return; done = true;
        proc.disconnect(); src.disconnect(); stream.getTracks().forEach((t) => t.stop());
        const rate = ctx.sampleRate; ctx.close();
        if (!heard) { onEnd?.(); return; }
        const all = new Float32Array(chunks.reduce((s, c) => s + c.length, 0)); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
        const body = wisprBody(toBase64(encodeWav(downmixResample([all], rate))), curLang || lang, hints);
        onInterim?.('…');
        try {
          const json = JSON.stringify(body);
          const post = (url, auth) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: 'Bearer ' + auth } : {}) }, body: json });
          let r = null;
          if (cfg.wispr) {
            // Straight to Wispr with a short-lived token (lower latency); our proxy if that is refused or blocked.
            const t = await wisprToken();
            if (t) r = await post(WISPR_CLIENT, t).catch(() => null);
            if (!r || r.status === 401 || r.status === 403) { if (r?.status === 401) _resetToken(); r = await post('api/stt'); }
          } else r = await post(WISPR_REST, key);
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.detail || 'HTTP ' + r.status);
          if (j.text?.trim()) onFinal?.(j.text.trim());
        } catch (e) { onError?.('Wispr: ' + e.message); }
        onEnd?.();
      };
      stopFn = finish;
    },
    stop() { stopFn?.(); },
    restartIn(tag) { if (!stopFn || !tag) return false; curLang = tag; return true; },
  };
}

// ---------- AI listening (Sarvam or Gemini through api/listen) ----------
export const AI_LISTEN = {
  maxMs: 28000,        // Sarvam's REST limit is 30 s
  silenceMs: 1300,     // without a live recognizer: this much quiet after speech ends the sentence
  noSpeechMs: 6000,    // ... and this long with no speech gives up
  uploadMs: 12000,     // waiting for api/listen
  innerGraceMs: 600,   // waiting for the live recognizer's last words after the recording stops
  maxBytes: 2 * 1024 * 1024,
  backoffMs: 60000,    // after a failed upload, the next minute uses the live recognizer alone
  vadLevel: 0.015,     // RMS above this counts as speech
};
/** Partial transcripts while the owner talks (api/listen with partial=1). */
export const AI_PARTIAL = {
  firstMs: 1200,       // speech in the recording before the first partial
  everyMs: 1500,       // then one every this often; a reply still out when the next is due is aborted as stale
  maxMs: 28000,        // none after this much recording (cost guard)
  timeoutMs: 8000,
  backoffMs: 60000,    // after a failed partial (not a stale abort), the next minute has none
  maxSlowdown: 3,      // each stale abort in a row stretches the gap by everyMs (at most x3), so a slow network gets replies
  slowAfterMs: 6000,   // cost guard: each partial resends the whole recording, so after 6 s of speech the gap doubles
  slowEveryMs: 3000,
  maxCount: 6,         // and a sentence gets at most this many partials (the final request still covers all of it)
};
let aiListenDownUntil = 0, partialDownUntil = 0;
export function _resetAiListen() { aiListenDownUntil = 0; partialDownUntil = 0; }
export const partialsReady = (now = Date.now()) => globalThis.navigator?.onLine !== false && now >= partialDownUntil;
function notePartialFailure(e, now = Date.now()) {
  if (e?.name === 'AbortError') return; // stale, timed out, or the sentence ended: not the server's fault
  if ([400, 413, 415].includes(e?.status)) return;
  partialDownUntil = now + (e?.status === 429 ? Math.min(600, e.retryAfter || 60) * 1000 : AI_PARTIAL.backoffMs);
}

/** True when AI listening can run: online, the server has the AI key, and the browser can record. */
export function aiListenReady(cfg, now = Date.now()) {
  const g = globalThis;
  return !!cfg?.ai && g.navigator?.onLine !== false && now >= aiListenDownUntil
    && typeof g.MediaRecorder === 'function' && typeof g.navigator?.mediaDevices?.getUserMedia === 'function';
}

/** The recording format: Opus in WebM (Chrome, Firefox), else AAC in MP4 (Safari). '' = the browser's default. */
export function recorderType(MR = globalThis.MediaRecorder) {
  if (!MR) return null;
  if (typeof MR.isTypeSupported !== 'function') return '';
  return ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find((t) => MR.isTypeSupported(t)) ?? '';
}
const extFor = (type) => (/mp4|m4a|aac/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : /wav/.test(type) ? 'wav' : 'webm');

/** Customer names for the AI recognizer: full names, then their Devanagari spellings; unique, <= 64 chars, at most 50. */
export function keytermsFrom(customers = [], max = 50) {
  const out = [], seen = new Set();
  const add = (s) => {
    s = String(s || '').replace(/\s+/g, ' ').trim().slice(0, 64);
    if (s && !seen.has(s.toLowerCase()) && out.length < max) { seen.add(s.toLowerCase()); out.push(s); }
  };
  customers.forEach((c) => add(c?.name)); customers.forEach((c) => add(c?.nameDev));
  return out;
}

/**
 * Sends one recording to api/listen (lang auto). Final (default): English too. partial: true sends partial=1 (transcript
 * and language only, faster). Resolves the heard detail; throws { status, retryAfter } on failure, AbortError when
 * aborted through signal or timed out.
 */
export async function postListen(blob, { keyterms = [], fetchImpl = globalThis.fetch, timeoutMs = AI_LISTEN.uploadMs, partial = false, signal } = {}) {
  const fd = new FormData();
  fd.append('audio', blob, 'speech.' + extFor(blob.type || ''));
  fd.append('lang', 'auto');
  if (keyterms.length) fd.append('keyterms', JSON.stringify(keyterms.slice(0, 50)));
  fd.append(partial ? 'partial' : 'english', '1');
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), timeoutMs);
  const cancel = () => ctrl.abort();
  if (signal?.aborted) ctrl.abort(); else signal?.addEventListener?.('abort', cancel);
  try {
    const r = await fetchImpl('api/listen', { method: 'POST', body: fd, signal: ctrl.signal });
    if (!r.ok) throw Object.assign(new Error('listen ' + r.status), { status: r.status, retryAfter: Number(r.headers?.get?.('retry-after')) || 0 });
    const j = await r.json();
    return { text: String(j?.text || '').trim(), lang: isLang(j?.lang) ? j.lang : null, aiLang: typeof j?.aiLang === 'string' ? j.aiLang : null,
      prob: typeof j?.prob === 'number' ? j.prob : null, english: typeof j?.english === 'string' ? j.english : null, source: partial ? 'ai-partial' : 'ai' };
  } finally { clearTimeout(t); signal?.removeEventListener?.('abort', cancel); }
}

// ---------- language probe (Gemini Decisions through api/lang) ----------
export const LANG_PROBE = {
  firstMs: 1200,       // speech in the first sample
  secondMs: 2500,      // ... in the second, sent only while not sure
  thirdMs: 4000,       // ... and in the third (the last)
  sureProb: 0.85,      // one answer this confident is sure
  agreeProb: 0.7,      // ... and so are the last two answers when they agree at this or more
  sliceMs: 250,        // MediaRecorder timeslice while probing or taking partials (1 s otherwise)
  timeoutMs: 4000,     // waiting for api/lang (the server gives Gemini 2.5 s)
  maxBytes: 1024 * 1024,
  backoffMs: 60000,    // after a failed probe, the next minute skips it
  noAiBackoffMs: 600000, // after a 503 (no Gemini key), ten minutes
};
/**
 * Whether the newest language reading settles the sentence's language. readings: [{ lang, prob }], newest last, from the
 * probes and the partial transcripts alike. Sure: the newest at >= sureProb, or the newest two agree at >= agreeProb.
 */
export function langSure(readings, { sureProb = LANG_PROBE.sureProb, agreeProb = LANG_PROBE.agreeProb } = {}) {
  const [a, b] = [readings?.at?.(-2), readings?.at?.(-1)];
  if (!b || !isLang(b.lang) || !(b.prob >= 0)) return false;
  return b.prob >= sureProb || (!!a && a.lang === b.lang && a.prob >= agreeProb && b.prob >= agreeProb);
}

let langDownUntil = 0;
export function _resetLangProbe() { langDownUntil = 0; }
export const langProbeReady = (now = Date.now()) => globalThis.navigator?.onLine !== false && now >= langDownUntil;
function noteLangFailure(e, now = Date.now()) {
  if (e?.name === 'AbortError' && !e?.timeout) return; // the sentence ended first: not a failure
  if ([400, 413, 415].includes(e?.status)) return;
  langDownUntil = now + (e?.status === 503 ? LANG_PROBE.noAiBackoffMs : e?.status === 429 ? Math.min(600, e.retryAfter || 60) * 1000 : LANG_PROBE.backoffMs);
}

/** Posts the start of a recording to api/lang. Resolves { lang, prob, probabilities }; throws { status } on failure. */
export async function postLang(blob, { current = null, fetchImpl = globalThis.fetch, timeoutMs = LANG_PROBE.timeoutMs, signal } = {}) {
  const fd = new FormData();
  fd.append('audio', blob, 'speech.' + extFor(blob.type || ''));
  if (isLang(current)) fd.append('current', current);
  const ctrl = new AbortController();
  let timedOut = false;
  const t = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
  const cancel = () => ctrl.abort();
  signal?.addEventListener?.('abort', cancel);
  try {
    const r = await fetchImpl('api/lang', { method: 'POST', body: fd, signal: ctrl.signal });
    if (!r.ok) throw Object.assign(new Error('lang ' + r.status), { status: r.status, retryAfter: Number(r.headers?.get?.('retry-after')) || 0 });
    const j = await r.json();
    if (!isLang(j?.lang) || typeof j?.prob !== 'number') throw new Error('lang reply');
    return { lang: j.lang, prob: j.prob, probabilities: j.probabilities && typeof j.probabilities === 'object' ? j.probabilities : {} };
  } catch (e) { if (timedOut) e.timeout = true; throw e; }
  finally { clearTimeout(t); signal?.removeEventListener?.('abort', cancel); }
}

/** A level meter on the mic stream. ok() is false while the AudioContext is suspended (then nothing is known). heardAt: first speech. */
export function startVad(stream, level = AI_LISTEN.vadLevel) {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  try {
    const ctx = new AC(), src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
    an.fftSize = 1024; src.connect(an);
    ctx.resume?.()?.catch?.(() => {});
    const buf = new Float32Array(an.fftSize);
    let heard = false, heardAt = null, quietSince = Date.now();
    const timer = setInterval(() => {
      if (ctx.state !== 'running') return;
      an.getFloatTimeDomainData(buf);
      let s = 0; for (const x of buf) s += x * x;
      if (Math.sqrt(s / buf.length) > level) { if (!heard) heardAt = Date.now(); heard = true; quietSince = Date.now(); }
    }, 50);
    return {
      ok: () => ctx.state === 'running', get heard() { return heard; }, get heardAt() { return heardAt; }, quietMs: () => Date.now() - quietSince,
      stop() { clearInterval(timer); try { src.disconnect(); } catch {} try { ctx.close?.()?.catch?.(() => {}); } catch {} },
    };
  } catch { return null; }
}

/** Waits for p, but no longer than ms (the timer is cleared either way). */
const within = (p, ms) => { let t; return Promise.race([p, new Promise((r) => { t = setTimeout(r, ms); })]).finally(() => clearTimeout(t)); };

/**
 * Records the sentence for the AI (Sarvam or Gemini behind api/listen) while the browser recognizer (on-device when local)
 * writes the live ticket. The sentence ends when the recognizer ends, or (no recognizer) on silence, or at 28 s, or on stop().
 * Final text: the AI transcript with its language; the live recognizer's text when the AI fails or there was no voice
 * (else the last partial transcript).
 * partials: also post the recording so far while the owner talks and show those transcripts (see AI_PARTIAL).
 * langProbe: also post the first seconds to api/lang and report each answer to onLangHeard (see LANG_PROBE).
 * restartIn(tag): the live recognizer continues in another language; the recording is untouched.
 */
export function aiProvider({ local = false, fetchImpl } = {}) {
  let endFn = null, restartFn = null, stopped = false;
  const p = {
    id: 'ai', local: false,
    async start({ lang, hints = [], keyterms = [], onInterim, onFinal, onError, onEnd, onWorking, langProbe = false, current = null, onLangHeard, partials = false }) {
      const g = globalThis;
      let stream;
      try { stream = await g.navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
      catch (e) { onError?.(['NotAllowedError', 'SecurityError'].includes(e?.name) ? 'not-allowed' : 'audio-capture'); onEnd?.(); return; }
      const release = () => stream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
      if (stopped) { release(); onEnd?.(); return; }
      const type = recorderType(g.MediaRecorder);
      let rec;
      try { rec = new g.MediaRecorder(stream, type ? { mimeType: type } : undefined); }
      catch { // cannot record here: the live recognizer alone
        release();
        const b = browserProvider({ local }); endFn = () => b.stop(); restartFn = (tag) => b.restartIn(tag);
        return b.start({ lang, hints, onInterim, onFinal, onError, onEnd });
      }
      const chunks = []; let bytes = 0, tick = 0, finishing = null, browserText = '', innerOn = false, innerFailed = false, inner = null, shown = null;
      let innerEnded; const innerDone = new Promise((r) => { innerEnded = r; });
      const recStopped = new Promise((r) => { rec.onstop = r; });
      const vad = startVad(stream);
      const mime = () => rec.mimeType || type || 'audio/webm';
      const post = () => fetchImpl || g.fetch;
      let t0 = Date.now(), finalSent = false, settled = false;
      const speechSince = () => (vad?.ok() ? vad.heardAt : t0); // with no working level meter, from the start of the recording

      // Language evidence (probes and partial transcripts) -> onLangHeard, with the sure rule over the readings so far.
      const readings = [];
      const heardLang = (r, source, ms) => {
        if (typeof onLangHeard !== 'function' || settled || finalSent || !isLang(r?.lang) || typeof r.prob !== 'number') return;
        readings.push({ lang: r.lang, prob: r.prob });
        const sure = langSure(readings);
        if (sure) probe.done = true;
        onLangHeard({ lang: r.lang, prob: r.prob, ms, probabilities: r.probabilities || { [r.lang]: r.prob }, source, sure });
      };

      // The language probe: stage = samples sent so far (at most 3); done = no more samples.
      const probe = { on: !!langProbe && typeof onLangHeard === 'function' && langProbeReady(), stage: 0, busy: false, done: false, ctrl: new AbortController() };
      const maybeProbe = () => {
        if (!probe.on || probe.done || probe.busy || finished) return;
        const since = speechSince();
        if (since == null) return;
        const at = [LANG_PROBE.firstMs, LANG_PROBE.secondMs, LANG_PROBE.thirdMs];
        if (probe.stage >= at.length) { probe.done = true; return; }
        const ms = Date.now() - since;
        if (ms < at[probe.stage]) return;
        const blob = new Blob(chunks, { type: mime() });
        if (!blob.size || blob.size > LANG_PROBE.maxBytes) { probe.done = true; return; }
        probe.stage++; probe.busy = true;
        postLang(blob, { current, fetchImpl: post(), signal: probe.ctrl.signal }).then((r) => {
          probe.busy = false;
          if (probe.stage >= at.length) probe.done = true;
          heardLang(r, 'probe', ms);
        }, (e) => { probe.busy = false; probe.done = true; noteLangFailure(e); });
      };

      // What the ticket shows: the live recognizer's words (fastest) unless the AI hears another language than the
      // recognizer listens in, or the recognizer writes nothing (failed, not started, restarted and silent so far).
      let recText = '', recTag = lang, recFresh = false, lastAi = null, aiShown = false, lastOut = null;
      const emit = (text, meta) => {
        const key = meta.source + '\n' + text;
        if (key === lastOut) return;
        lastOut = key; onInterim?.(text, meta);
      };
      const showInterim = () => {
        const rl = fromAiTag(recTag);
        const recLive = innerOn && !innerFailed && recFresh && !!recText;
        const wrong = !!(lastAi?.lang && rl && lastAi.lang !== rl);
        if (lastAi?.text && (!recLive || wrong)) { aiShown = true; return emit(lastAi.text, { lang: lastAi.lang, prob: lastAi.prob, source: 'ai-partial' }); }
        aiShown = false;
        emit(recText, { lang: rl, prob: null, source: 'browser' });
      };

      // Partials: the recording so far to api/listen (partial=1), one in flight, the stale one aborted.
      const part = { on: !!partials && partialsReady(), ctrl: null, n: 0, sentAt: 0, stale: 0 };
      const stopPartials = () => { part.on = false; part.ctrl?.abort(); part.ctrl = null; };
      const maybePartial = () => {
        if (!part.on || finished) return;
        const now = Date.now();
        if (g.navigator?.onLine === false || now - t0 >= AI_PARTIAL.maxMs) return stopPartials();
        const since = speechSince();
        if (since == null) return;
        const ms = now - since;
        if (part.n >= AI_PARTIAL.maxCount) return stopPartials();
        const gap = ms > AI_PARTIAL.slowAfterMs ? AI_PARTIAL.slowEveryMs : AI_PARTIAL.everyMs;
        if (part.n === 0 ? ms < AI_PARTIAL.firstMs : now - part.sentAt < gap * Math.min(AI_PARTIAL.maxSlowdown, 1 + part.stale)) return;
        const blob = new Blob(chunks, { type: mime() });
        if (!blob.size) return;
        if (blob.size > AI_LISTEN.maxBytes) return stopPartials();
        if (part.ctrl) { part.ctrl.abort(); part.stale++; }
        const ctrl = part.ctrl = new AbortController();
        part.n++; part.sentAt = Date.now();
        postListen(blob, { keyterms, partial: true, signal: ctrl.signal, timeoutMs: AI_PARTIAL.timeoutMs, fetchImpl: post() }).then((r) => {
          if (part.ctrl !== ctrl || finished) return; // superseded, or the sentence is over
          part.ctrl = null; part.stale = 0;
          if (!r.text) return;
          lastAi = { text: r.text, lang: r.lang, prob: r.prob };
          showInterim();
          heardLang(r.lang && r.prob != null ? { lang: r.lang, prob: r.prob } : null, 'partial', ms);
        }, (e) => {
          if (part.ctrl === ctrl) part.ctrl = null;
          if (e?.name === 'AbortError') return;
          notePartialFailure(e); stopPartials();
        });
      };

      let finished = false; // set before any work: stopping the recognizer can call finish() again synchronously
      const finish = () => { if (!finished) { finished = true; finishing = wrapUp(); } return finishing; };
      const final = (text, heard) => { finalSent = true; onFinal?.(text, heard); };
      const wrapUp = async () => {
        clearInterval(tick);
        stopPartials();
        try { if (rec.state !== 'inactive') rec.stop(); } catch { /* already stopped */ }
        if (innerOn) inner?.stop();
        await within(recStopped, 1500);
        release();
        const voiced = vad ? vad.heard || !vad.ok() : true;
        vad?.stop();
        await within(innerDone, AI_LISTEN.innerGraceMs);
        const fallback = () => {
          if (browserText) final(browserText, { text: browserText, lang: null, aiLang: null, prob: null, english: null, source: 'browser' });
          else if (lastAi?.text) final(lastAi.text, { text: lastAi.text, lang: lastAi.lang, aiLang: null, prob: lastAi.prob, english: null, source: 'ai-partial' });
        };
        const done = () => { probe.ctrl.abort(); onEnd?.(); };
        const blob = chunks.length ? new Blob(chunks, { type: mime() }) : null;
        if (!blob?.size || !voiced || blob.size > AI_LISTEN.maxBytes) { fallback(); return done(); }
        onWorking?.(true);
        try {
          const heard = await postListen(blob, { keyterms, fetchImpl: post() });
          if (heard.text) final(heard.text, heard); else fallback();
        } catch (e) {
          if (![400, 413, 415].includes(e?.status)) aiListenDownUntil = Date.now() + AI_LISTEN.backoffMs;
          fallback();
        }
        onWorking?.(false);
        done();
      };
      endFn = finish;
      restartFn = (tag) => {
        if (finished) return false;
        probe.done = true; settled = true; // the app has settled the language for this sentence
        // The old recognizer heard the wrong language and the AI's text was on the ticket: the new one continues from that.
        const carry = aiShown && lastAi?.text && lastAi.lang === fromAiTag(tag) ? lastAi.text : null;
        recTag = tag; recFresh = false;
        if (carry) recText = carry;
        if (innerOn && inner?.restartIn) inner.restartIn(tag, carry ? { carry } : undefined);
        return true;
      };
      rec.ondataavailable = (e) => {
        if (e.data?.size) { chunks.push(e.data); bytes += e.data.size; if (bytes > AI_LISTEN.maxBytes) return finish(); }
        maybeProbe();
        maybePartial();
      };
      try { rec.start(probe.on || part.on ? LANG_PROBE.sliceMs : 1000); } catch { release(); vad?.stop(); onError?.('audio-capture'); onEnd?.(); return; }
      t0 = Date.now();
      if (browserSupported()) {
        innerOn = true;
        inner = browserProvider({ local });
        inner.start({ lang, hints,
          onInterim: (t) => { recText = t; recFresh = true; showInterim(); },
          onFinal: (t) => { browserText = t; },
          onError: () => { innerFailed = true; if (lastAi?.text) showInterim(); }, // e.g. the recognizer cannot share the mic: the AI carries on alone
          onEnd: () => { innerOn = false; innerEnded(); if (!innerFailed) finish(); } });
        p.local = inner.local;
      } else innerEnded();
      if (!finished) tick = setInterval(() => {
        const ms = Date.now() - t0;
        if (ms >= AI_LISTEN.maxMs) return finish();
        if (innerOn || !vad?.ok()) return; // the live recognizer decides when the sentence is over
        if (shown !== vad.heard) { shown = vad.heard; if (!lastAi?.text) onInterim?.(vad.heard ? '…' : ''); }
        if (vad.heard ? vad.quietMs() > AI_LISTEN.silenceMs : ms > AI_LISTEN.noSpeechMs) finish();
      }, 100);
      if (stopped) finish();
    },
    stop() { stopped = true; endFn?.(); },
    restartIn(tag) { return !stopped && !!tag && !!restartFn && restartFn(tag) !== false; },
  };
  return p;
}

/**
 * setting: 'auto' | 'ai' | 'local' | 'wispr' | 'browser'.
 * Auto prefers the AI (best accuracy, hears which Indian language is spoken) when online with the server's key;
 * otherwise what keeps audio on the phone: on-device speech when its model is installed for the language,
 * then Wispr when a key is set, then the browser's own recognizer.
 */
export function pickProvider(setting, cfg, localState = 'unsupported') {
  if (setting === 'browser') return browserProvider();
  if (setting === 'local') return browserProvider({ local: true });
  if (setting === 'wispr') return wisprProvider();
  if (aiListenReady(cfg)) return aiProvider({ local: localState === 'available' }); // 'auto' and 'ai'
  if (localState === 'available') return browserProvider({ local: true });
  return wisprReady(cfg) ? wisprProvider() : browserProvider();
}
