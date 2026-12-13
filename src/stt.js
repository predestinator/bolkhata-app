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
 * What the live ticket shows: the live recognizer's words (fastest) while it writes and agrees with the AI on the
 * language; the AI's partial transcript when the recognizer writes nothing or hears another language.
 */
export function pickInterim({ recText = '', recLang = null, recLive = false, ai = null } = {}) {
  const wrong = !!(ai?.lang && recLang && ai.lang !== recLang);
  if (ai?.text && (!recLive || wrong)) return { text: ai.text, meta: { lang: ai.lang, prob: ai.prob, source: 'ai-partial' } };
  return { text: recText, meta: { lang: recLang, prob: null, source: 'browser' } };
}

/**
 * The AI's extras while one sentence is recorded: partial transcripts (api/listen partial=1, see AI_PARTIAL) and the
 * language probe (api/lang, see LANG_PROBE). Shared by the single-sentence 'ai' provider and the continuous session.
 *   chunks         the recording so far (the caller pushes to it); mime() its type
 *   speechSince()  when speech began (null: not yet); t0() when the recording began (the partials' 28 s cap)
 *   onPartial(ai)  a partial transcript with text arrived: { text, lang, prob } (also kept as lastAi)
 * tick() after each recorder chunk; finish() when recording stops; final() once the final text is out (no more language
 * reports); settle() when the app settled the language (restartIn); close() aborts a probe still out.
 */
function aiExtras({ chunks, mime, post, keyterms = [], partials = false, langProbe = false, current = null, onLangHeard, speechSince, t0, onPartial }) {
  let finished = false, settled = false, finalSent = false;
  const readings = [];
  const x = { lastAi: null, partialReplies: 0 };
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

  // Partials: the recording so far to api/listen (partial=1), one in flight, the stale one aborted.
  const part = { on: !!partials && partialsReady(), ctrl: null, n: 0, sentAt: 0, stale: 0 };
  const stopPartials = () => { part.on = false; part.ctrl?.abort(); part.ctrl = null; };
  const maybePartial = () => {
    if (!part.on || finished) return;
    const now = Date.now();
    if (globalThis.navigator?.onLine === false || now - t0() >= AI_PARTIAL.maxMs) return stopPartials();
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
      part.ctrl = null; part.stale = 0; x.partialReplies++;
      if (!r.text) return;
      x.lastAi = { text: r.text, lang: r.lang, prob: r.prob };
      onPartial?.(x.lastAi);
      heardLang(r.lang && r.prob != null ? { lang: r.lang, prob: r.prob } : null, 'partial', ms);
    }, (e) => {
      if (part.ctrl === ctrl) part.ctrl = null;
      if (e?.name === 'AbortError') return;
      notePartialFailure(e); stopPartials();
    });
  };

  return Object.assign(x, {
    /** true when the recorder should cut fine slices (a probe or partials will be sent). */
    fine: probe.on || part.on,
    partialsOn: () => part.on,
    tick() { maybeProbe(); maybePartial(); },
    finish() { finished = true; stopPartials(); },
    final() { finalSent = true; },
    settle() { probe.done = true; settled = true; },
    close() { probe.ctrl.abort(); },
  });
}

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
      let t0 = Date.now();
      const speechSince = () => (vad?.ok() ? vad.heardAt : t0); // with no working level meter, from the start of the recording

      // What the ticket shows: the live recognizer's words (fastest) unless the AI hears another language than the
      // recognizer listens in, or the recognizer writes nothing (failed, not started, restarted and silent so far).
      let recText = '', recTag = lang, recFresh = false, aiShown = false, lastOut = null;
      const emit = (text, meta) => {
        const key = meta.source + '\n' + text;
        if (key === lastOut) return;
        lastOut = key; onInterim?.(text, meta);
      };
      const showInterim = () => {
        const pick = pickInterim({ recText, recLang: fromAiTag(recTag), recLive: innerOn && !innerFailed && recFresh && !!recText, ai: ext.lastAi });
        aiShown = pick.meta.source === 'ai-partial';
        emit(pick.text, pick.meta);
      };
      // Partial transcripts and the language probe (shared with the continuous session).
      const ext = aiExtras({ chunks, mime, post: () => fetchImpl || g.fetch, keyterms, partials, langProbe, current, onLangHeard,
        speechSince, t0: () => t0, onPartial: () => showInterim() });

      let finished = false; // set before any work: stopping the recognizer can call finish() again synchronously
      const finish = () => { if (!finished) { finished = true; finishing = wrapUp(); } return finishing; };
      const final = (text, heard) => { ext.final(); onFinal?.(text, heard); };
      const wrapUp = async () => {
        clearInterval(tick);
        ext.finish();
        try { if (rec.state !== 'inactive') rec.stop(); } catch { /* already stopped */ }
        if (innerOn) inner?.stop();
        await within(recStopped, 1500);
        release();
        const voiced = vad ? vad.heard || !vad.ok() : true;
        vad?.stop();
        await within(innerDone, AI_LISTEN.innerGraceMs);
        const lastAi = ext.lastAi;
        const fallback = () => {
          if (browserText) final(browserText, { text: browserText, lang: null, aiLang: null, prob: null, english: null, source: 'browser' });
          else if (lastAi?.text) final(lastAi.text, { text: lastAi.text, lang: lastAi.lang, aiLang: null, prob: lastAi.prob, english: null, source: 'ai-partial' });
        };
        const done = () => { ext.close(); onEnd?.(); };
        const blob = chunks.length ? new Blob(chunks, { type: mime() }) : null;
        if (!blob?.size || !voiced || blob.size > AI_LISTEN.maxBytes) { fallback(); return done(); }
        onWorking?.(true);
        try {
          const heard = await postListen(blob, { keyterms, fetchImpl: fetchImpl || g.fetch });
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
        ext.settle(); // the app has settled the language for this sentence
        // The old recognizer heard the wrong language and the AI's text was on the ticket: the new one continues from that.
        const lastAi = ext.lastAi;
        const carry = aiShown && lastAi?.text && lastAi.lang === fromAiTag(tag) ? lastAi.text : null;
        recTag = tag; recFresh = false;
        if (carry) recText = carry;
        if (innerOn && inner?.restartIn) inner.restartIn(tag, carry ? { carry } : undefined);
        return true;
      };
      rec.ondataavailable = (e) => {
        if (e.data?.size) { chunks.push(e.data); bytes += e.data.size; if (bytes > AI_LISTEN.maxBytes) return finish(); }
        ext.tick();
      };
      try { rec.start(ext.fine ? LANG_PROBE.sliceMs : 1000); } catch { release(); vad?.stop(); onError?.('audio-capture'); onEnd?.(); return; }
      t0 = Date.now();
      if (browserSupported()) {
        innerOn = true;
        inner = browserProvider({ local });
        inner.start({ lang, hints,
          onInterim: (t) => { recText = t; recFresh = true; showInterim(); },
          onFinal: (t) => { browserText = t; },
          onError: () => { innerFailed = true; if (ext.lastAi?.text) showInterim(); }, // e.g. the recognizer cannot share the mic: the AI carries on alone
          onEnd: () => { innerOn = false; innerEnded(); if (!innerFailed) finish(); } });
        p.local = inner.local;
      } else innerEnded();
      if (!finished) tick = setInterval(() => {
        const ms = Date.now() - t0;
        if (ms >= AI_LISTEN.maxMs) return finish();
        if (innerOn || !vad?.ok()) return; // the live recognizer decides when the sentence is over
        if (shown !== vad.heard) { shown = vad.heard; if (!ext.lastAi?.text) onInterim?.(vad.heard ? '…' : ''); }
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

// ---------- continuous listening (v7) ----------
// One session hears sentence after sentence until it is paused (voice.js startContinuous). A sentence ends only at an
// endpoint, never because the recognizer stopped, dropped out or timed out:
//   energy    an RMS meter on the open mic stream with an adaptive noise floor (createEndpointer): speech starts after
//             minSpeechMs above the floor; the sentence ends after endSilenceMs below it (and wordQuietMs without new words).
//   words     no usable meter (no stream of ours, the AudioContext not running, or the meter hearing nothing while the
//             recognizer writes): endSilenceMs without new words.
//   end word  "bas", "that's all", "ho gaya" ... (END_WORDS) as the last thing said, then endWordMs of quiet.
//   AI alone  (iPhone Safari before its meter runs): aiQuietMs without a new partial transcript.
// The Web Speech recognizer is restarted within restartMs when it ends or errs (no-speech, network, aborted, audio-capture);
// the words heard so far stay with the sentence; hard errors in a row back off (backoffMs). With the AI (api/config ai) the
// open stream is recorded (MediaRecorder, re-armed after armMs of quiet so a recording starts near its first word); each
// sentence gets the partials and the language probe of the single-sentence provider, and at the endpoint its recording
// goes to api/listen: that text is the sentence's when it comes within aiWaitMs, else the recognizer's (or the last
// partial). iPhone Safari cannot run Web Speech beside a recording: there the AI path alone writes preview and sentence.

/** Endpointing, restart and AI timings of the continuous session (adjustable in tests). */
export const VAD = {
  frameMs: 50,            // the meter is read this often
  minSpeechMs: 300,       // this much voice above the floor starts a sentence; a sentence with less voice is dropped
  endSilenceMs: 1800,     // this much below the floor (or without new words, when going by words) ends it (v8; was 1.2 s)
  incompleteMs: 3000,     // ... while the sentence so far is unfinished: a name without an amount, a trailing "aur" (endSilenceFor)
  replyMs: 900,           // ... for a one- or two-word reply to a question the app is waiting on (haan, nahi, a number, a name)
  gapMs: 150,             // a dip this short inside minSpeechMs does not reset it
  wordQuietMs: 500,       // no endpoint while the recognizer is still writing new words
  endWordMs: 400,         // an end word as the last thing said ends the sentence after this much quiet
  onRatio: 3,             // speech starts above floor x onRatio (and above minLevel) ...
  offRatio: 2,            // ... and goes on while above floor x offRatio
  minLevel: 0.01,         // RMS: anything quieter is never speech
  floorMin: 0.0005,
  floorWindowMs: 2000,    // the noise floor is the quietest frame of the last 2 s (speech always has gaps; a fan does not)
  noiseMs: 4000,          // voice energy this long with no words at all (and the recognizer or the AI listening) is noise
  meterDeadMs: 1500,      // words for this long with no voice energy: the meter is not hearing, go by the words
  lookbackMs: 2000,       // the recognizer writes after the sound: voice this recent belongs to the words that open a sentence
  aiQuietMs: 3500,        // AI alone with no meter: this long without a new partial transcript ends the sentence
  blindMs: 8000,          // nothing to go by at all: a sentence is cut after this long (and a blind recording re-armed)
  maxSentenceMs: 27000,   // the AI's 30 s limit
  aiWaitMs: 4000,         // the AI's final text is taken when it comes within this long of the endpoint (v8: online it is the truth)
  armMs: 3000,            // with no sentence, the AI recording is restarted after this much quiet
  restartMs: 150,         // the recognizer is restarted this soon after it ends or errs
  backoffMs: [1000, 2000, 5000], // ... but the 2nd, 3rd, 4th+ hard error in a row wait this long
  giveUpAfter: 4,         // with the AI recording, the recognizer is dropped after this many hard errors in a row
  rapidMs: 300,           // a recognizer that ends this quickly without a word, three times in a row, backs off too
  resumeMs: 250,          // capture resumes this long after a spoken reply ends (voice.js)
  bargeWarmMs: 400,       // barge-in: the first this-long of a spoken reply teaches the meter how loud the app's own voice comes back
  bargeRatio: 3,          // ... a voice this many times louder than that (and than minLevel) ...
  bargeMs: 350,           // ... for this long stops the reply: the app never talks over the owner
};

/** Words that end a sentence at once when they are the last thing said, per language. The one list for the voice engine. */
export const END_WORDS = {
  hi: ['bas', 'bass', 'बस', 'बस्स', 'ho gaya', 'हो गया', 'itna hi', 'इतना ही', 'bas itna', 'बस इतना', 'aur kuch nahi', 'और कुछ नहीं'],
  en: ["that's all", 'thats all', 'that is all', "that's it", 'thats it', 'that is it', 'nothing else', 'done', 'over'],
  mr: ['बस', 'झालं', 'झाले', 'zala', 'jhala', 'पुरे', 'इतकंच', 'एवढंच', 'itkach', 'evdhach'],
  bn: ['ব্যস', 'বাস', 'হয়ে গেছে', 'এইটুকুই', 'আর কিছু না'],
  te: ['అంతే', 'చాలు', 'అయిపోయింది'],
  ta: ['போதும்', 'அவ்வளவுதான்', 'அவ்வளவு தான்', 'முடிஞ்சது'],
  gu: ['બસ', 'આટલું જ', 'થઈ ગયું'],
  kn: ['ಸಾಕು', 'ಅಷ್ಟೇ', 'ಆಯ್ತು'],
  or: ['ବାସ୍', 'ବସ୍', 'ଏତିକି', 'ହେଇଗଲା'],
  ml: ['മതി', 'അത്രയേ ഉള്ളൂ', 'കഴിഞ്ഞു'],
  pa: ['ਬਸ', 'ਬੱਸ', 'ਇੰਨਾ ਹੀ', 'ਹੋ ਗਿਆ'],
};
const tokens = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[’`]/g, "'").replace(/[^\p{L}\p{M}\p{N}'\s]/gu, ' ').split(/\s+/).filter(Boolean);
const END_LIST = [...new Set(Object.values(END_WORDS).flat())].map(tokens).filter((t) => t.length).sort((a, b) => b.length - a.length);
/** The end word (or phrase) the text ends with, or null. Only the last words count: "bas do kilo" is not an end. */
export function endWordIn(text) {
  const t = tokens(text);
  for (const w of END_LIST) if (w.length <= t.length && w.every((x, i) => t[t.length - w.length + i] === x)) return w.join(' ');
  return null;
}

/**
 * Words that say the sentence goes on ("Ramesh ko pachaas aur ..."): as the last thing said, the endpoint waits longer.
 * Per language, the plain joining words a shop owner pauses on.
 */
export const CONTINUE_WORDS = {
  hi: ['aur', 'और', 'phir', 'fir', 'फिर', 'saath', 'साथ', 'tatha', 'तथा', 'evam', 'एवं'],
  en: ['and', 'then', 'also', 'plus', 'with'],
  mr: ['ani', 'aani', 'आणि', 'मग', 'mag', 'शिवाय', 'तसेच'],
  bn: ['আর', 'এবং', 'তারপর', 'সাথে'],
  te: ['మరియు', 'ఇంకా', 'తర్వాత'],
  ta: ['மற்றும்', 'அப்புறம்', 'பிறகு'],
  gu: ['અને', 'પછી', 'સાથે'],
  kn: ['ಮತ್ತು', 'ಆಮೇಲೆ', 'ನಂತರ'],
  or: ['ଏବଂ', 'ଆଉ', 'ତାପରେ'],
  ml: ['പിന്നെ', 'കൂടാതെ', 'പിന്നീട്'],
  pa: ['ਅਤੇ', 'ਫਿਰ', 'ਹੋਰ', 'ਨਾਲ'],
};
const CONT_SET = new Set(Object.values(CONTINUE_WORDS).flat().map((w) => tokens(w).join(' ')));
/** True when the text ends on a joining word ("... aur", "... and"): the owner is not done. */
export const continueWordIn = (text) => { const t = tokens(text); return t.length > 0 && CONT_SET.has(t.at(-1)); };
/**
 * How long a pause ends this sentence (v8, docs/CONTRACTS-v8.md). text: the words so far; hint: what the app read from them
 * (voice.js setEndHint): 'incomplete' (a name without an amount, an amount without a name), 'reply' (the app waits on a
 * short answer), 'complete' or null. A trailing joining word always waits the longest; a reply counts only while it is one
 * or two words, so a whole new sentence is never cut short.
 */
export function endSilenceFor(text = '', hint = null, o = VAD) {
  if (continueWordIn(text)) return o.incompleteMs;
  const n = tokens(text).length;
  if (hint === 'reply' && n > 0 && n <= 2) return o.replyMs;
  if (hint === 'incomplete') return o.incompleteMs;
  return o.endSilenceMs;
}

/**
 * Barge-in (pure; times in ms). While the app speaks, its own voice comes back through the mic (much less with the echo
 * canceller). The first bargeWarmMs of the reply teach the detector that level; a voice clearly louder (bargeRatio times,
 * and above minLevel times bargeRatio) for bargeMs means the owner is talking: push() returns true, once.
 */
export function createBargeIn(o = VAD) {
  const warm = [];
  let t0 = null, loudFrom = null, fired = false, echo = 0;
  return {
    push(rms, t) {
      if (fired) return false;
      t0 ??= t;
      if (t - t0 < o.bargeWarmMs) { warm.push(rms); return false; }
      if (warm.length) { const w = warm.sort((a, b) => a - b); echo = w[Math.floor((w.length - 1) * 0.9)]; warm.length = 0; }
      if (rms <= Math.max(o.minLevel * o.bargeRatio, echo * o.bargeRatio)) { loudFrom = null; return false; }
      loudFrom ??= t;
      if (t - loudFrom < o.bargeMs) return false;
      fired = true;
      return true;
    },
  };
}

/**
 * Energy endpointing over RMS frames with an adaptive noise floor (pure; times in ms). The floor is the quietest frame of
 * the last floorWindowMs (minimum statistics): the gaps between words keep it at the room's noise while someone talks, and
 * a fan or a TV that starts becomes the floor within that window. Until the window has heard the room, the floor is capped
 * so that a voice is never missed. push(rms, t) returns 'start' once minSpeechMs of voice is in (startedAt = its first
 * frame), 'end' after endSilenceMs below the floor, else null. burstFrom/burstTo: the latest run of loud frames (for words
 * that arrive after their sound). absorb(): what is heard now is noise, make it the floor.
 */
export function createEndpointer(o = VAD) {
  let floor = null, state = 'quiet', lastT = null, t0 = null, level = 0, loud = false;
  let maybeFrom = 0, loudMs = 0, dipMs = 0, startedAt = null, lastLoudAt = null, burstFrom = null, burstTo = null;
  const win = []; // [t, rms] over the last floorWindowMs
  return {
    get state() { return state; }, get floor() { return floor; }, get level() { return level; }, get loud() { return loud; },
    get startedAt() { return startedAt; }, get lastLoudAt() { return lastLoudAt; }, get burstFrom() { return burstFrom; }, get burstTo() { return burstTo; },
    push(rms, t) {
      const dt = lastT == null ? o.frameMs : Math.max(0, Math.min(t - lastT, o.frameMs * 4));
      lastT = t; level = rms; t0 ??= t;
      win.push([t, rms]);
      while (win.length > 1 && t - win[0][0] > o.floorWindowMs) win.shift();
      let m = Infinity;
      for (const w of win) if (w[1] < m) m = w[1];
      if (t - t0 < o.floorWindowMs) m = Math.min(m, o.minLevel / o.onRatio); // still learning the room
      floor = Math.max(o.floorMin, m);
      const on = Math.max(o.minLevel, floor * o.onRatio), off = Math.max(o.minLevel * 0.7, floor * o.offRatio);
      loud = rms > (state === 'speech' ? off : on);
      if (loud) { if (burstTo == null || t - burstTo > o.gapMs * 2) burstFrom = t - dt; burstTo = t; }
      if (state === 'quiet') {
        if (!loud) return null;
        state = 'maybe'; maybeFrom = t - dt; loudMs = 0; dipMs = 0;
      }
      if (state === 'maybe') {
        if (loud) { loudMs += dt; dipMs = 0; } else if ((dipMs += dt) > o.gapMs) { state = 'quiet'; return null; }
        if (loudMs < o.minSpeechMs) return null;
        state = 'speech'; startedAt = maybeFrom; lastLoudAt = t;
        return 'start';
      }
      if (loud) { lastLoudAt = t; return null; }
      if (t - lastLoudAt < o.endSilenceMs) return null;
      state = 'quiet';
      return 'end';
    },
    reset() { state = 'quiet'; loudMs = 0; dipMs = 0; },
    absorb() { win.length = 0; if (lastT != null) { win.push([lastT, level]); t0 = lastT - o.floorWindowMs; } floor = Math.max(o.floorMin, level); state = 'quiet'; loudMs = 0; dipMs = 0; },
  };
}

/** An RMS meter on a mic stream (AnalyserNode). read(): the RMS now, or null while the AudioContext is not running. */
export function createMeter(stream) {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  try {
    const ctx = new AC(), src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
    an.fftSize = 2048; src.connect(an);
    const buf = new Float32Array(an.fftSize);
    const resume = () => { try { ctx.resume?.()?.catch?.(() => {}); } catch { /* needs a gesture first */ } };
    resume();
    return {
      ok: () => ctx.state === 'running',
      read() {
        if (ctx.state !== 'running') return null;
        an.getFloatTimeDomainData(buf);
        let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
        return Math.sqrt(s / buf.length);
      },
      resume,
      stop() { try { src.disconnect(); } catch { /* gone */ } try { ctx.close?.()?.catch?.(() => {}); } catch { /* closed */ } },
    };
  } catch { return null; }
}

/** iPhone or iPad (every browser there is WebKit): Web Speech cannot share the mic with a recording. */
export function appleTouch(nav = globalThis.navigator) {
  const ua = String(nav?.userAgent || '');
  return /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && (nav?.maxTouchPoints || 0) > 1);
}
const android = () => /Android/i.test(String(globalThis.navigator?.userAgent || ''));
const srClass = () => globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition || null;
const HARD_HOLDS = new Set(['user', 'hidden']); // these let go of the mic; 'speaking' and 'script' only mute it
const HOLD_ORDER = ['user', 'hidden', 'speaking', 'script'];

/**
 * The continuous session. Options (values or getters, read when needed):
 *   lang() recognizer tag ('hi-IN'); hints() names to boost; keyterms() names for the AI; local() ask for on-device Web Speech;
 *   ai() the AI path may be used now (voice.js: api/config ai and aiListenReady); partials(); langProbe(); current() app language;
 *   appleTouch (default: detected); fetchImpl.
 * Hooks: onInterim(text, meta) preview only, meta { lang, prob, source: 'browser' | 'ai-partial' };
 *   onUtterance(text, meta) once per sentence, meta { lang, prob, english, source: 'ai' | 'browser' | 'ai-partial', ms, aiLang, endWord };
 *   onListening(state, reason) 'on' | 'paused' (reason 'user' | 'hidden' | 'speaking' | 'script') | 'off' (reason 'not-allowed' |
 *   'nomic' | 'language-not-supported' | 'stopped'); onSentence('start' | 'end', { id, cause | dropped, why }); onWorking(bool);
 *   onLangHeard(h) as the provider's; onNotice('nolocal') when on-device speech was refused and the cloud recognizer took over;
 *   onBargeIn() the owner spoke over the app's reply (after bargeArm()). meta.device: the on-device recognizer's words for the
 *   sentence (null without it), so the app can tell when they disagree with the AI's text.
 * Returns { start() -> Promise<state>, pause(), resume(), stop(), hold(reason), release(reason), restartIn(tag), endNow(), setEndHint(h), bargeArm(),
 *   unlock(), replan(), state(), engine(), debug() }.
 */
export function continuousSession(o = {}) {
  const g = globalThis;
  const get = (v, d) => (typeof v === 'function' ? v : () => (v === undefined ? d : v));
  const tagNow = get(o.lang, 'hi-IN'), hintsNow = get(o.hints, []), keytermsNow = get(o.keyterms, []), localNow = get(o.local, false);
  const aiNow = get(o.ai, false), partialsNow = get(o.partials, false), probeNow = get(o.langProbe, false), currentNow = get(o.current, null);
  const apple = o.appleTouch ?? appleTouch();
  const noop = () => {};
  const cb = { onInterim: noop, onUtterance: noop, onListening: noop, onSentence: noop, onWorking: noop, onLangHeard: noop, onNotice: noop, onBargeIn: noop };
  for (const k of Object.keys(cb)) if (typeof o[k] === 'function') cb[k] = o[k];
  const post = () => o.fetchImpl || g.fetch;
  const safe = (f, ...a) => { try { return f(...a); } catch (e) { console.warn('voice hook', e); return undefined; } };

  const holds = new Set();
  let started = false, offReason = null, reported = '', mode = null, wakeSeq = 0, waking = null;
  let stream = null, meter = null, streamError = null, meterOff = false, meterProven = false, localOff = false, recorderBroken = false;
  const ep = createEndpointer(VAD);
  let frameT = 0, replanAt = 0;
  let rec = null, recResults = [], recBase = 0, carry = '', recStartedAt = 0, recWrote = false, restartT = 0;
  let srFails = 0, rapid = 0, srOff = false, tagOverride = null, tailInterim = false;
  let take = null, s = null, seq = 0, chain = Promise.resolve(), lastInterim = '', lastEndAt = 0;
  let endHint = null, barge = null; // what the app read from the words so far (endSilenceFor); the barge-in clock while it speaks

  // ----- state -----
  const state = () => (offReason || !started ? 'off' : holds.size ? 'paused' : 'on');
  const reason = () => offReason || (!started ? 'stopped' : HOLD_ORDER.find((h) => holds.has(h)) || [...holds][0] || null);
  const wanted = () => started && !offReason && holds.size === 0;
  function report() {
    const st = state(), why = st === 'on' ? null : reason();
    if (st + ':' + why === reported) return;
    reported = st + ':' + why;
    safe(cb.onListening, st, why);
  }
  /** What can run now: the AI recording, the Web Speech recognizer, and a meter on our own stream. */
  function plan() {
    const gum = typeof g.navigator?.mediaDevices?.getUserMedia === 'function';
    const ai = !!aiNow() && typeof g.MediaRecorder === 'function' && gum && !streamError && !recorderBroken;
    const sr = !!srClass() && !srOff && (!ai || !apple);
    return { ai, sr, meter: gum && !streamError && (ai || (sr && !apple && !meterOff)) };
  }

  // ----- the mic stream -----
  const stopTracks = (st) => st?.getTracks?.().forEach((t) => { try { t.stop(); } catch { /* stopped */ } });
  const setTracks = (on) => stream?.getTracks?.().forEach((t) => { try { t.enabled = on; } catch { /* gone */ } });
  async function acquire() {
    try {
      const st = await g.navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (stream) { stopTracks(st); return true; }
      stream = st;
      for (const t of st.getTracks?.() || []) t.addEventListener?.('ended', trackEnded);
      return true;
    } catch (e) {
      streamError = ['NotAllowedError', 'SecurityError'].includes(e?.name) ? 'not-allowed' : 'nomic';
      return false;
    }
  }
  function releaseStream() {
    meter?.stop(); meter = null;
    const st = stream; stream = null;
    if (!st) return;
    for (const t of st.getTracks?.() || []) t.removeEventListener?.('ended', trackEnded);
    stopTracks(st);
  }
  function trackEnded() { // the system took the mic (a call, another app): let go, and take it again shortly
    if (!stream) return;
    const was = !!mode;
    sleep(true);
    if (was) setTimeout(() => { if (wanted() && !mode) wake(); }, VAD.backoffMs[0]);
  }

  // ----- awake / asleep -----
  function wake() {
    if (!wanted() || mode) return Promise.resolve();
    if (waking) return waking;
    const my = ++wakeSeq;
    const run = (async () => {
      let p = plan();
      if ((p.ai || p.meter) && !stream) {
        await acquire();
        if (my !== wakeSeq || !wanted()) { if (!started || offReason || [...holds].some((h) => HARD_HOLDS.has(h))) releaseStream(); return; }
        p = plan();
      }
      if (!p.sr && !p.ai) { goOff(streamError || 'nomic'); return; }
      if (!p.ai && !p.meter && stream) releaseStream(); // the recognizer alone needs no stream of ours
      mode = p;
      setTracks(true);
      if (p.meter && stream && !meter) meter = createMeter(stream);
      ep.reset(); carry = ''; tagOverride = null;
      frameT = setInterval(frame, VAD.frameMs);
      if (p.sr) startRec();
      if (p.ai) arm();
      report();
    })().catch((e) => { console.warn('voice session', e); });
    waking = run;
    run.finally(() => { if (waking === run) waking = null; });
    return run;
  }
  function sleep(hard) {
    wakeSeq++; waking = null;
    if (s) dropSentence('paused');
    clearInterval(frameT); frameT = 0;
    closeRec(); carry = '';
    const t = take; take = null;
    if (t) { t.ext?.finish(); t.ext?.close(); stopTake(t); }
    mode = null;
    if (hard) releaseStream(); else setTracks(false);
  }
  function goOff(why) { offReason = why; sleep(true); report(); }
  function hold(why) {
    if (holds.has(why)) return;
    holds.add(why);
    if (HARD_HOLDS.has(why) || why === 'script') stopBarge();
    if (mode || waking) sleep(HARD_HOLDS.has(why)); else if (HARD_HOLDS.has(why)) releaseStream();
    report();
  }
  function release(why) {
    if (why === 'speaking') stopBarge();
    if (!holds.delete(why)) return Promise.resolve();
    if (wanted()) return wake();
    report();
    return Promise.resolve();
  }
  async function start() {
    started = true; offReason = null; streamError = null; srOff = false; srFails = 0; rapid = 0; meterOff = false; recorderBroken = false;
    holds.delete('user');
    if (wanted()) await wake(); else report();
    return state();
  }
  function stop() { started = false; stopBarge(); holds.clear(); sleep(true); report(); }
  /**
   * The app's reply has started playing (voice.js): listen on the open stream for the owner talking over it. Only the meter
   * runs (no recognizer, no recording), so the app never transcribes itself; onBargeIn() fires once when the owner speaks.
   */
  function bargeArm() {
    if (barge || !holds.has('speaking') || [...holds].some((h) => h !== 'speaking') || !stream || !meter || !started || offReason) return false;
    const det = createBargeIn(VAD);
    setTracks(true);
    barge = setInterval(() => {
      const lvl = meter?.read();
      if (lvl == null) return;
      if (det.push(lvl, Date.now())) { stopBarge(); safe(cb.onBargeIn); }
    }, VAD.frameMs);
    return true;
  }
  function stopBarge() { if (!barge) return; clearInterval(barge); barge = null; if (!mode) setTracks(false); }
  function replan() {
    if (!mode || s) return;
    const p = plan();
    if (p.ai === mode.ai && p.sr === mode.sr && p.meter === mode.meter) return;
    sleep(false); wake();
  }

  // ----- the meter clock -----
  function frame() {
    if (!mode) return;
    const now = Date.now();
    const lvl = mode.meter && meter ? meter.read() : null;
    if (lvl != null && ep.push(lvl, now) === 'start') { meterProven = true; if (!s) openSentence(now, ep.startedAt, 'voice'); }
    if (s) {
      if (lvl != null) {
        if (ep.loud) { s.voiceFrom ??= now - VAD.frameMs; s.voiceTo = now; }
        if (ep.state === 'speech') { s.voiced = true; s.lastVoiceAt = ep.lastLoudAt; }
      }
      checkEnd(now, lvl);
      return;
    }
    if (take && ep.state === 'quiet' && now - take.at > (take.blind ? VAD.blindMs : VAD.armMs)) rearm();
    if (now >= replanAt) { replanAt = now + 1000; replan(); }
  }

  // ----- the sentence -----
  function openSentence(now, at, cause) {
    const sen = s = { id: ++seq, at: at ?? now, cause, words: '', firstWordAt: null, lastWordAt: null, lastAiText: '', lastAiAt: null,
      endWord: null, endWordFinal: false, voiced: false, lastVoiceAt: null, voiceFrom: null, voiceTo: null, meterDead: false,
      recFresh: false, aiShown: false, take: null };
    if (ep.state === 'speech') { sen.voiced = true; sen.lastVoiceAt = ep.lastLoudAt; }
    if (cause === 'voice') { sen.voiceFrom = ep.startedAt; sen.voiceTo = ep.lastLoudAt; }
    else if (ep.burstTo != null && ep.burstTo > lastEndAt && now - ep.burstTo <= VAD.lookbackMs) { // never the voice of the sentence before
      sen.voiceFrom = Math.max(ep.burstFrom, lastEndAt); sen.voiceTo = ep.burstTo; sen.at = Math.min(sen.at, sen.voiceFrom);
    }
    lastInterim = '';
    if (take) { sen.take = take; take.sen = sen; take.speechAt = sen.at; take.ext ??= extFor(take); }
    safe(cb.onSentence, 'start', { id: sen.id, cause });
    return sen;
  }
  function checkEnd(now, lvl) {
    const sen = s;
    if (now - sen.at >= VAD.maxSentenceMs) return endSentence('max');
    if (lvl != null && !sen.voiced && sen.firstWordAt != null && now - sen.firstWordAt >= VAD.meterDeadMs) sen.meterDead = true;
    const byVoice = lvl != null && !sen.meterDead && sen.voiced;
    const wordsQuiet = sen.lastWordAt == null ? Infinity : now - sen.lastWordAt;
    const voiceQuiet = byVoice ? now - sen.lastVoiceAt : Infinity;
    if (sen.endWord && (sen.endWordFinal || wordsQuiet >= VAD.endWordMs) && voiceQuiet >= VAD.endWordMs) return endSentence('word');
    const endMs = endSilenceFor(sen.words || sen.lastAiText, endHint); // adaptive: longer while unfinished, short for a reply
    if (byVoice) {
      if (voiceQuiet >= endMs && wordsQuiet >= VAD.wordQuietMs) return endSentence('silence');
      const evidence = mode.ai ? (sen.take?.ext?.partialReplies || 0) >= 2 : mode.sr && !srOff; // the AI heard nothing twice, or the recognizer nothing at all
      if (!sen.words && !sen.take?.ext?.lastAi?.text && evidence && now - sen.at >= VAD.noiseMs) { ep.absorb(); return dropSentence('noise'); }
      return undefined;
    }
    if (sen.words) return wordsQuiet >= endMs ? endSentence('silence') : undefined;
    if (sen.lastAiAt != null) return now - sen.lastAiAt >= VAD.aiQuietMs ? endSentence('silence') : undefined;
    return now - sen.at >= VAD.blindMs ? endSentence('silence') : undefined;
  }
  /** The sentence is over: the next one starts now; its text is settled (the AI's or the recognizer's) and emitted in order. */
  function endSentence(why) {
    const sen = s;
    if (!sen) return;
    s = null;
    const now = lastEndAt = Date.now();
    if (ep.state !== 'quiet') ep.reset();
    carry = ''; recBase = recResults.length; tagOverride = null;
    if (tailInterim && rec) cycleRec(); // a word still being written would land in the next sentence
    const t = sen.take;
    if (t) { t.sen = null; t.ext?.finish(); if (take === t) { take = null; arm(); } }
    const blob = t ? stopTake(t) : Promise.resolve(null);
    const span = sen.voiceFrom != null ? sen.voiceTo - sen.voiceFrom + VAD.frameMs : null;
    const ms = span ?? (sen.firstWordAt != null ? sen.lastWordAt - sen.firstWordAt : 0);
    const judged = meterProven && !!meter?.ok() && !!mode?.meter && !sen.meterDead;
    const short = judged && (span == null || span < VAD.minSpeechMs);
    chain = chain.then(() => settle(sen, blob, { why, ms, short, endedAt: now })).catch((e) => console.warn('voice sentence', e));
  }
  function dropSentence(why) {
    const sen = s;
    if (!sen) return;
    s = null; lastEndAt = Date.now();
    carry = ''; recBase = recResults.length; tagOverride = null;
    const t = sen.take;
    if (t) {
      t.sen = null; t.ext?.finish(); t.ext?.final(); t.ext?.close();
      if (take === t) { take = null; stopTake(t); if (mode?.ai && why !== 'paused') arm(); }
    }
    safe(cb.onSentence, 'end', { id: sen.id, dropped: true, why });
  }
  async function settle(sen, blobP, { why, ms, short, endedAt }) {
    const ext = sen.take?.ext;
    let out = null;
    try { if (!short) out = await bestText(sen, blobP, ext, endedAt); } finally { ext?.final(); ext?.close(); }
    if (!out?.text) { safe(cb.onSentence, 'end', { id: sen.id, dropped: true, why: short ? 'short' : 'empty' }); return; }
    safe(cb.onUtterance, out.text, { lang: out.lang ?? null, prob: out.prob ?? null, english: out.english ?? null, source: out.source,
      ms: Math.max(0, Math.round(ms)), aiLang: out.aiLang ?? null, endWord: sen.endWord || null, device: sen.words || null });
    safe(cb.onSentence, 'end', { id: sen.id, dropped: false, why });
  }
  async function bestText(sen, blobP, ext, endedAt) {
    const words = sen.words, ai = ext?.lastAi;
    const fallback = () => (words ? { text: words, lang: null, aiLang: null, prob: null, english: null, source: 'browser' }
      : ai?.text ? { text: ai.text, lang: ai.lang, aiLang: null, prob: ai.prob, english: null, source: 'ai-partial' } : null);
    if (!sen.take || g.navigator?.onLine === false || Date.now() < aiListenDownUntil) return fallback();
    const blob = await blobP;
    if (!blob?.size || blob.size > AI_LISTEN.maxBytes) return fallback();
    const left = (fallback() ? VAD.aiWaitMs : AI_LISTEN.uploadMs) - (Date.now() - endedAt);
    if (left <= 0) return fallback();
    const ctrl = new AbortController();
    safe(cb.onWorking, true);
    try {
      const req = postListen(blob, { keyterms: keytermsNow(), fetchImpl: post(), signal: ctrl.signal });
      req.catch(() => {}); // aborted below when it comes too late
      const heard = await within(req, left);
      if (heard?.text) return heard;
      if (!heard) ctrl.abort(); // too slow: the recognizer's words now
      return fallback();
    } catch (e) {
      if (e?.name !== 'AbortError' && ![400, 413, 415].includes(e?.status)) aiListenDownUntil = Date.now() + AI_LISTEN.backoffMs;
      return fallback();
    } finally { safe(cb.onWorking, false); }
  }
  function showInterim() {
    const sen = s;
    if (!sen) return;
    const pick = pickInterim({ recText: sen.words, recLang: fromAiTag(tagOverride || tagNow()), recLive: !!(mode?.sr && sen.recFresh && sen.words), ai: sen.take?.ext?.lastAi });
    sen.aiShown = pick.meta.source === 'ai-partial';
    const key = pick.meta.source + '\n' + pick.text;
    if (!pick.text || key === lastInterim) return;
    lastInterim = key;
    safe(cb.onInterim, pick.text, pick.meta);
  }

  // ----- the Web Speech recognizer -----
  const recText = () => recResults.slice(recBase).map((x) => x.t).join(' ').replace(/\s+/g, ' ').trim();
  const wordsNow = () => join(carry, recText());
  function startRec() {
    clearTimeout(restartT); restartT = 0;
    if (!mode?.sr || rec) return;
    const SR = srClass();
    let r;
    try { r = new SR(); } catch { recEnded('start-failed', 0); return; }
    r.lang = tagOverride || tagNow(); r.interimResults = true; r.maxAlternatives = 1;
    r.continuous = !android(); // Android's recognizer repeats itself in continuous mode: one phrase per run there, restarted at once
    if (localNow() && !localOff) makeLocal(r);
    if (!phrasesRefused) biasPhrases(r, hintsNow());
    rec = r; recResults = []; recBase = 0; recStartedAt = Date.now(); recWrote = false; tailInterim = false;
    let err = null;
    r.onresult = (e) => {
      if (rec !== r) return;
      recResults = Array.from(e.results || [], (x) => ({ t: String(x?.[0]?.transcript || ''), f: !!x?.isFinal }));
      recWrote = true; srFails = 0; rapid = 0;
      wordsChanged();
    };
    r.onerror = (e) => { if (rec === r) err = e?.error || 'error'; };
    r.onend = () => { if (rec !== r) return; rec = null; recEnded(err, Date.now() - recStartedAt); };
    try { r.start(); } catch { if (rec === r) { rec = null; recEnded('start-failed', 0); } }
  }
  function wordsChanged() {
    if (!mode) return;
    const now = Date.now(), text = wordsNow(), last = recResults.at(-1);
    tailInterim = !!last && !last.f;
    if (!text) return;
    const sen = s || openSentence(now, null, 'words');
    if (text !== sen.words) { sen.words = text; sen.firstWordAt ??= now; sen.lastWordAt = now; }
    sen.recFresh = true;
    sen.endWord = endWordIn(text); sen.endWordFinal = !!(sen.endWord && last?.f);
    showInterim();
  }
  const backoff = (i) => VAD.backoffMs[Math.min(Math.max(0, i), VAD.backoffMs.length - 1)];
  function later(ms) { clearTimeout(restartT); restartT = setTimeout(startRec, ms); }
  function dropRecognizer() { srOff = true; if (mode) mode.sr = false; if (s) { s.recFresh = false; showInterim(); } }
  /** The recognizer ended or failed: restart it, keeping the sentence's words; back off only on hard errors in a row. */
  function recEnded(err, lived) {
    if (!mode?.sr) return;
    carry = s ? wordsNow() : '';
    recResults = []; recBase = 0; tailInterim = false;
    if (err === 'not-allowed' || err === 'service-not-allowed' || err === 'language-not-supported') {
      if (localNow() && !localOff && err !== 'not-allowed') { localOff = true; safe(cb.onNotice, 'nolocal'); return later(VAD.restartMs); }
      if (mode.ai) return dropRecognizer(); // the AI recording carries on alone
      return goOff(err === 'language-not-supported' ? err : 'not-allowed');
    }
    if (err === 'phrases-not-supported') { phrasesRefused = true; return later(0); }
    if (!err || err === 'no-speech' || err === 'aborted') {
      rapid = !recWrote && lived < VAD.rapidMs ? rapid + 1 : 0;
      return later(rapid >= 3 ? backoff(rapid - 3) : VAD.restartMs);
    }
    srFails++;
    if (err === 'audio-capture' && !mode.ai && mode.meter && srFails >= 2) { meterOff = true; mode.meter = false; releaseStream(); } // our stream and the recognizer fight over the mic: the recognizer wins
    if (mode.ai && srFails >= VAD.giveUpAfter) return dropRecognizer();
    return later(srFails <= 1 ? VAD.restartMs : backoff(srFails - 2));
  }
  function closeRec() {
    clearTimeout(restartT); restartT = 0;
    const r = rec; rec = null;
    if (r) { try { if (typeof r.abort === 'function') r.abort(); else r.stop(); } catch { /* already ended */ } }
    recResults = []; recBase = 0; tailInterim = false;
  }
  function cycleRec() { if (!mode?.sr) return; closeRec(); startRec(); }
  /** The recognizer continues in another language mid-sentence; the sentence keeps its words (or the AI's, when they were shown). */
  function restartIn(tag) {
    if (!mode || !tag) return false;
    const sen = s, ai = sen?.take?.ext?.lastAi;
    sen?.take?.ext?.settle();
    tagOverride = tag;
    if (mode.sr) {
      const keep = sen && sen.aiShown && ai?.text && ai.lang === fromAiTag(tag) ? ai.text : null;
      carry = sen ? keep ?? wordsNow() : '';
      if (sen) { sen.recFresh = false; if (keep) sen.words = keep; }
      cycleRec();
    }
    return !!(mode.sr || mode.ai);
  }

  // ----- the AI recording -----
  function extFor(t) {
    return aiExtras({ chunks: t.chunks, mime: t.mime, post, keyterms: keytermsNow(), partials: partialsNow(), langProbe: probeNow(), current: currentNow(),
      onLangHeard: (h) => safe(cb.onLangHeard, h), speechSince: () => t.speechAt ?? null, t0: () => t.speechAt ?? t.at, onPartial: (ai) => partialHeard(t, ai) });
  }
  function partialHeard(t, ai) {
    if (!mode) return;
    let sen = t.sen;
    if (!sen) { if (s || t !== take) return; sen = openSentence(Date.now(), t.speechAt ?? t.at, 'ai'); }
    if (sen !== s) return;
    if (ai.text !== sen.lastAiText) { sen.lastAiText = ai.text; sen.lastAiAt = Date.now(); }
    showInterim();
  }
  function arm() {
    if (!mode?.ai || !stream || take) return;
    const type = recorderType(g.MediaRecorder);
    let mr;
    try { mr = new g.MediaRecorder(stream, type ? { mimeType: type } : undefined); } catch { recorderBroken = true; mode.ai = false; return; }
    const t = { mr, chunks: [], bytes: 0, at: Date.now(), sen: null, speechAt: null, ext: null, blind: false };
    t.mime = () => mr.mimeType || type || 'audio/webm';
    t.stopped = new Promise((r) => { mr.onstop = r; });
    mr.ondataavailable = (e) => {
      if (e.data?.size) { t.chunks.push(e.data); t.bytes += e.data.size; }
      if (t !== take) return;
      if (t.sen && t.sen === s && t.bytes > AI_LISTEN.maxBytes) { endSentence('max'); return; }
      t.ext?.tick();
    };
    // AI alone with no meter running (an iPhone before its audio is unlocked): the partial transcripts find the speech.
    t.blind = !mode.sr && !meter?.ok();
    if (t.blind) { t.speechAt = t.at; t.ext = extFor(t); }
    const fine = t.ext ? t.ext.fine : (partialsNow() && partialsReady()) || (probeNow() && langProbeReady());
    try { mr.start(fine ? LANG_PROBE.sliceMs : 1000); } catch { recorderBroken = true; mode.ai = false; return; }
    take = t;
  }
  function stopTake(t) {
    try { if (t.mr.state !== 'inactive') t.mr.stop(); } catch { /* already stopped */ }
    return within(t.stopped, 1500).then(() => (t.chunks.length ? new Blob(t.chunks, { type: t.mime() }) : null));
  }
  function rearm() {
    const t = take; take = null;
    if (t) { t.ext?.finish(); t.ext?.close(); stopTake(t); }
    arm();
  }

  return {
    start, stop, pause: () => hold('user'), resume: start, hold, release, restartIn, replan, state,
    /** Ends the sentence being said now (a tap on the live ticket). false when nothing is being said. */
    endNow() { if (!s) return false; endSentence('manual'); return true; },
    /** What the app read from the words so far: 'incomplete' | 'reply' | 'complete' | null (endSilenceFor). */
    setEndHint(h) { endHint = ['incomplete', 'reply', 'complete'].includes(h) ? h : null; },
    endHint: () => endHint,
    bargeArm,
    unlock() { meter?.resume(); },
    engine: () => (!mode ? null : mode.ai ? 'ai' : localNow() && !localOff ? 'local' : 'browser'),
    debug: () => ({ mode: mode && { ...mode }, stream: !!stream, meter: !!meter, rec: !!rec, take: !!take, holds: [...holds],
      sentence: s && { words: s.words, voiced: s.voiced, cause: s.cause }, floor: ep.floor, carry }),
  };
}
