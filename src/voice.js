// Speech in and out. One microphone loop for every source (mic, AI, Wispr, the demo's scripted sentences), and a
// speaker that pauses the microphone while the phone talks, so the app never hears its own voice.
//
// Talking back. A robotic voice is worse than none, so a reply is spoken by the AI voice (Sarvam, through our
// server's POST api/tts), or by a natural device voice, or only written on screen. Voice modes (st.settings.voice):
//   'auto'    default. AI voice when online and api/config says ai; else a natural device voice for the language
//             (ondevice.js goodVoice); else text only. An AI failure, or no audio within 4 s, falls back the same way.
//   'ai'      AI voice or text only, never a device voice.
//   'device'  the device's speech engine only (the best voice it has, even a basic one); never the network.
//   'text'    never speaks.
// st.settings.speak === false still silences everything.
//
// API for app.js (existing exports keep their behaviour):
//   initVoice(hooks)            hooks, all optional:
//       onInterim(text, meta?)             live words while listening. meta (AI listening only, else undefined):
//                                          { lang, prob, source: 'browser' | 'ai-partial' }. 'ai-partial' = the AI's
//                                          transcript of the recording so far (about every 1.5 s once 1.2 s of speech is
//                                          in; lang = the language it heard, prob its confidence). 'browser' = the live
//                                          recognizer's words (lang = the language it listens in, prob null). The text is
//                                          already chosen: the recognizer's while it writes and agrees with the AI on the
//                                          language, else the AI's. Fill the ticket from text either way.
//       onFinal(text, via, heard?)         via 'voice' | 'stream'; heard (AI listening only, else undefined):
//                                          { text, lang, aiLang, prob, english, source: 'ai' | 'browser' | 'ai-partial' }
//                                          lang = our code of the language that was spoken (null if unknown or
//                                          source 'browser'): switch the UI language from it; english = the same
//                                          sentence in English (null when unavailable).
//       onState('live' | 'idle', providerId)
//       onError(code)                      'nomic' | 'nokey' | 'nolocal' | 'not-allowed' | 'audio-capture' | other
//       onSpeak(text)                      a reply is being said (written on screen by the caller)
//       onWorking(bool)                    new: true while a finished recording is with the AI (about 1-2 s)
//       onVoiceStatus(status)              new: voiceStatus() changed (voices loaded, online/offline, AI fell back)
//       onLangHeard({ lang, prob, ms, probabilities, source, sure })   which language the sentence is in, while it is
//                                          still being said. source 'probe': POST api/lang (Gemini Decisions, when
//                                          api/config says gemini) on the first ~1.2 s of speech, then ~2.5 s and ~4 s while
//                                          not sure; probabilities = { code: p } over the 11 languages. source 'partial':
//                                          the language of a partial transcript (when api/config says ai); probabilities =
//                                          { lang: prob }. ms = speech in the sample. sure = true when this answer is at
//                                          >= 0.85, or it and the answer before agree at >= 0.7: switch the app now (and
//                                          call restartIn(lang)) even though ms may be under 2 s. Only while the AI provider
//                                          listens and this hook is set. Never called after restartIn() or that sentence's
//                                          onFinal.
//   listen(force?) / stopListening() / toggleMic() / stream(text, { wordMs }) / isListening() / isSpeaking() /
//   providerId() ('ai' | 'local' | 'browser' | 'wispr' | 'script' | null) / local() / refreshCaps() / caps() /
//   setLocalState(s) / spokenLog / LOCALES                                            unchanged
//   speak(text, lang?, { quiet }) -> Promise   resolves when said (or at once when text only); a newer speak()
//                                              cancels the one playing
//   stopSpeaking()                             stops whatever is being said now
//   setVoiceMode('auto' | 'ai' | 'device' | 'text') -> the mode now in force; writes st.settings.voice (caller saves)
//   voiceMode() -> mode
//   voiceStatus(lang?) -> { mode, effective: 'ai' | 'device' | 'text', deviceVoice: name | null, ai: bool,
//                           last: 'ai' | 'device' | 'text' | null }   effective = what the next reply in lang would use;
//                           ai = the AI voice can be used right now; last = what the previous reply actually used
//   prefetchSpeech(text, lang?) -> Promise<bool>   warms the AI voice for a likely next reply (e.g. "कितने रुपये?"
//                                                  while a ticket has no amount); no-op unless it would be AI
//   unlockAudio()                              call from a tap if needed; done automatically on the first tap
//   chooseVoice({...}) -> 'ai' | 'device' | 'text'   the pure decision, exported for tests
//   restartIn(lang) -> bool   v6: restarts the live recognizer in another language (our code) mid-sentence and keeps
//                             listening. The words heard so far stay in front; the AI recording is not interrupted, so
//                             the final AI transcript covers the whole sentence. false when not listening or the
//                             source cannot switch (the demo's scripted sentences).
// The AI voice needs api/config tts (Sarvam); servers that predate it are read by ai.
import { st } from './store.js';
import * as STT from './stt.js';
import { LANG, LANG_LIST, isLang } from './langs.js';
import { localSpeech, goodVoice, anyVoice } from './ondevice.js';

export const LOCALES = Object.fromEntries(LANG_LIST.map((l) => [l.code, l.bcp47]));
export const VOICE_MODES = ['auto', 'ai', 'device', 'text'];
/** Timings and limits of the AI voice (adjustable in tests). */
export const AI_VOICE = { waitMs: 4000, fetchMs: 15000, backoffMs: 30000, noAiBackoffMs: 600000, maxChars: 1000, cacheEntries: 60, cacheBytes: 6e6 };

const code = (l) => (isLang(l) ? l : 'hi');
const lang = () => code(st.settings.lang || 'hi');
const tagOf = (l) => LOCALES[code(l)];
const online = () => globalThis.navigator?.onLine !== false;
const hasSynth = () => !!globalThis.speechSynthesis && typeof globalThis.SpeechSynthesisUtterance === 'function';
const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

let hooks = { onInterim() {}, onFinal() {}, onState() {}, onError() {}, onSpeak() {}, onWorking() {}, onVoiceStatus() {}, onLangHeard: null };
let provider = null, listening = false, userStopped = false, speaking = false, resumeAfterSpeech = false, nextProvider = null;
let localState = 'unsupported', cfg = { wispr: false, server: false, ai: false };
let aiBlockedUntil = 0, lastVoice = null, speechSeq = 0, current = null, stopAudio = null, wired = false;

export const spokenLog = (globalThis.__spoken = []);
export const isListening = () => listening;
export const isSpeaking = () => speaking;
export const providerId = () => provider?.id || null;
export const local = () => localState;

export function initVoice(h) {
  hooks = { ...hooks, ...h };
  if (wired) return;
  wired = true;
  const g = globalThis;
  g.speechSynthesis?.addEventListener?.('voiceschanged', emitStatus);
  g.addEventListener?.('online', emitStatus);
  g.addEventListener?.('offline', emitStatus);
  for (const ev of ['pointerup', 'keydown']) g.document?.addEventListener?.(ev, () => { if (ttsOn()) unlockAudio(); }, { capture: true, passive: true });
}

/** The server can speak with the AI voice (Sarvam). Older servers had only 'ai', which then meant the same. */
const ttsOn = () => !!(cfg.tts ?? cfg.ai);

function emitStatus() { try { hooks.onVoiceStatus(voiceStatus()); } catch (e) { console.warn('voice status', e); } }

/** Re-checks what the device can do: server keys (Wispr, AI), on-device speech for the current language. */
export async function refreshCaps() {
  cfg = { ai: false, ...(await STT.serverConfig()) };
  localState = await localSpeech(tagOf(lang()));
  emitStatus();
  return { cfg, localState };
}
export const caps = () => ({ cfg, localState });
export function setLocalState(s) { localState = s; }

function state(s) { hooks.onState(s, provider?.id); }

/** Starts listening unless already listening. force: a provider to use instead of the automatic choice. */
export function listen(force) {
  if (listening) return false;
  userStopped = false;
  provider = force || nextProvider || STT.pickProvider(st.settings.stt || 'auto', cfg, localState);
  nextProvider = null;
  if (['browser', 'local'].includes(provider.id) && !STT.browserSupported()) { hooks.onError('nomic'); return false; }
  stopSpeaking();
  listening = true; state('live');
  const hints = st.customers.flatMap((c) => [c.name, c.nameDev, c.name.split(' ')[0]].filter(Boolean));
  provider.start({
    lang: tagOf(lang()), hints, keyterms: STT.keytermsFrom(st.customers),
    onInterim: (t, meta) => hooks.onInterim(t || '', meta),
    onFinal: (t, heard) => hooks.onFinal(t, provider?.id === 'script' ? 'stream' : 'voice', heard),
    onWorking: (on) => hooks.onWorking(!!on),
    partials: !!cfg.ai,
    langProbe: !!cfg.gemini && typeof hooks.onLangHeard === 'function', current: lang(),
    onLangHeard: (heard) => { try { hooks.onLangHeard?.(heard); } catch (e) { console.warn('lang heard', e); } },
    onError: (e) => {
      if (e === 'key not set') { nextProvider = STT.browserProvider(); return hooks.onError('nokey'); }
      if (provider?.id === 'local' && ['language-not-supported', 'service-not-allowed', 'not-allowed-local'].includes(e)) { localState = 'unavailable'; nextProvider = STT.browserProvider(); return hooks.onError('nolocal'); }
      if (e === 'not-allowed' || e === 'audio-capture') userStopped = true;
      hooks.onError(e);
    },
    onEnd: () => {
      listening = false; state('idle');
      if (nextProvider && !userStopped) return setTimeout(() => listen(), 60);
      if (!userStopped && !speaking && st.settings.handsFree && provider?.id !== 'script') setTimeout(() => { if (!listening && !speaking && !userStopped) listen(); }, 350);
    },
  });
  return true;
}

/**
 * Restarts the live recognizer in another language (our code) without ending the sentence: the app switches language
 * and keeps listening. The AI recording keeps running. Returns false when not listening or the source cannot switch.
 */
export function restartIn(l) {
  if (!listening || !isLang(l) || typeof provider?.restartIn !== 'function') return false;
  return provider.restartIn(tagOf(l)) !== false;
}

/** Stops listening and the hands-free loop until the next tap or question. */
export function stopListening() { userStopped = true; resumeAfterSpeech = false; provider?.stop(); }

/** The mic button: start, or stop when already listening. */
export function toggleMic() { if (listening) { stopListening(); return false; } return listen(); }

/** Plays a sentence through the same path as the mic (used by examples and the demo). Resolves when handled. */
export function stream(text, { wordMs = 320 } = {}) {
  if (listening) stopListening();
  return new Promise((resolve) => {
    const p = STT.scriptProvider(text, { wordMs });
    let handled = Promise.resolve();
    const prevFinal = hooks.onFinal;
    provider = p; listening = true; state('live');
    p.start({
      onInterim: (t) => hooks.onInterim(t),
      onFinal: (t) => { handled = Promise.resolve(prevFinal(t, 'stream')); },
      onEnd: () => { listening = false; state('idle'); handled.then(resolve, resolve); },
    });
  });
}

// ---------- choosing a voice ----------
/**
 * The voice for one reply. mode: a VOICE_MODES value; speakOn: talk-back is on; ai: the AI voice can say this text now;
 * good: a natural device voice exists for the language; synth: the device has a speech engine.
 */
export function chooseVoice({ mode = 'auto', speakOn = true, ai = false, good = false, synth = false } = {}) {
  if (!speakOn || mode === 'text') return 'text';
  if (mode === 'ai') return ai ? 'ai' : 'text';
  if (mode === 'device') return synth ? 'device' : 'text';
  return ai ? 'ai' : good && synth ? 'device' : 'text';
}

export const voiceMode = () => (VOICE_MODES.includes(st.settings.voice) ? st.settings.voice : 'auto');

/** Sets the talk-back mode (kept in st.settings.voice; the caller saves). Unknown modes are ignored. */
export function setVoiceMode(m) {
  if (!VOICE_MODES.includes(m)) return voiceMode();
  st.settings.voice = m;
  if (m === 'text') stopSpeaking();
  emitStatus();
  return m;
}

const aiUsable = () => ttsOn() && online() && Date.now() >= aiBlockedUntil && typeof globalThis.fetch === 'function'
  && typeof globalThis.Audio === 'function' && typeof globalThis.URL?.createObjectURL === 'function';

function plan(c, say = '') {
  return chooseVoice({ mode: voiceMode(), speakOn: !!st.settings.speak, ai: aiUsable() && !!LANG[c]?.ai && say.length <= AI_VOICE.maxChars,
    good: !!goodVoice(c), synth: hasSynth() });
}

export function voiceStatus(l = lang()) {
  const c = code(l), mode = voiceMode();
  const dv = mode === 'device' ? anyVoice(c) : goodVoice(c);
  return { mode, effective: plan(c), deviceVoice: dv?.name || null, ai: aiUsable(), last: lastVoice };
}

// ---------- the AI voice ----------
const clientCache = new Map(); // `${lang}\n${text}` -> Blob, so a repeated phrase plays at once
let clientBytes = 0;
const pendingTts = new Map();

function remember(key, blob) {
  if (clientCache.has(key)) clientBytes -= clientCache.get(key).size;
  clientCache.set(key, blob); clientBytes += blob.size;
  while (clientCache.size > AI_VOICE.cacheEntries || clientBytes > AI_VOICE.cacheBytes) {
    const [k, b] = clientCache.entries().next().value; clientCache.delete(k); clientBytes -= b.size;
  }
}

/** The spoken sentence as audio: from this tab's cache, an identical request in flight, or POST api/tts. */
function ttsBlob(text, c) {
  const key = `${c}\n${text}`;
  const hit = clientCache.get(key);
  if (hit) { clientCache.delete(key); clientCache.set(key, hit); return Promise.resolve(hit); }
  if (pendingTts.has(key)) return pendingTts.get(key);
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), AI_VOICE.fetchMs);
  const p = fetch('api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, lang: c }), signal: ctrl.signal })
    .then(async (r) => {
      if (!r.ok) throw Object.assign(new Error('tts ' + r.status), { status: r.status, retryAfter: Number(r.headers?.get?.('retry-after')) || 0 });
      const b = await r.blob();
      if (!b.size) throw new Error('tts empty');
      remember(key, b);
      return b;
    })
    .finally(() => { clearTimeout(t); pendingTts.delete(key); });
  p.catch(() => {}); // a speak() that stopped waiting must not leave an unhandled rejection
  pendingTts.set(key, p);
  return p;
}

function noteAiFailure(e) {
  if (e?.status === 400 || e?.name === 'NotAllowedError') return; // this text was refused, or autoplay: not the AI's fault
  if (e?.status === 503) aiBlockedUntil = Date.now() + AI_VOICE.noAiBackoffMs;
  else if (e?.status === 429) aiBlockedUntil = Date.now() + Math.min(600, e.retryAfter || 60) * 1000;
  else aiBlockedUntil = Date.now() + AI_VOICE.backoffMs;
}

let audioEl = null, unlocked = false;
const audio = () => (audioEl ??= typeof globalThis.Audio === 'function' ? new globalThis.Audio() : null);
let silent = null;
const silentClip = () => (silent ??= 'data:audio/wav;base64,' + STT.toBase64(STT.encodeWav(new Float32Array(800), 8000)));

/** Lets later replies play without a tap on browsers that need one (iOS): plays a short silence from a user gesture. */
export function unlockAudio() {
  const el = audio();
  if (!el || unlocked || stopAudio) return;
  unlocked = true;
  try { el.src = silentClip(); el.play()?.catch?.(() => { unlocked = false; }); } catch { unlocked = false; }
}

const slowError = () => Object.assign(new Error('no audio in time'), { name: 'AbortError', slow: true });

/** Plays a blob on the shared audio element. Rejects when it has not started within startWithin ms. */
function playBlob(blob, startWithin, chars) {
  const el = audio();
  if (!el) return Promise.reject(new Error('no audio element'));
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    let started = false, settled = false, safety = 0;
    const end = (err) => {
      if (settled) return; settled = true;
      clearTimeout(startT); clearTimeout(safety);
      el.onplaying = el.onended = el.onerror = null;
      if (stopAudio === stop) stopAudio = null;
      try { URL.revokeObjectURL(url); } catch { /* already revoked */ }
      if (err) reject(err); else resolve();
    };
    const stop = () => { try { el.pause(); } catch { /* not playing */ } end(); };
    stopAudio = stop;
    const startT = setTimeout(() => { if (!started) { try { el.pause(); } catch {} end(slowError()); } }, startWithin);
    el.onplaying = () => { if (started) return; started = true; clearTimeout(startT); safety = setTimeout(stop, Math.min(60000, 4000 + chars * 150)); };
    el.onended = () => end();
    el.onerror = () => end(started ? null : new Error('audio error'));
    try { el.src = url; const pr = el.play(); pr?.catch?.((e) => end(started ? null : e)); } catch (e) { end(e); }
  });
}

/** Says text with the AI voice. Rejects (so the caller falls back) on any failure or when no audio starts in time. */
async function playAI(text, c, isCurrent) {
  const deadline = Date.now() + AI_VOICE.waitMs;
  let timer;
  const blob = await Promise.race([ttsBlob(text, c), new Promise((_, no) => { timer = setTimeout(() => no(slowError()), AI_VOICE.waitMs); })])
    .finally(() => clearTimeout(timer));
  if (!isCurrent()) return;
  await playBlob(blob, Math.max(500, deadline - Date.now()), text.length);
}

/** Warms the AI voice (this tab and the server cache) for a sentence likely to be said next. */
export function prefetchSpeech(text, l = lang()) {
  const c = code(l), say = clean(text);
  if (!say || plan(c, say) !== 'ai') return Promise.resolve(false);
  return ttsBlob(say, c).then(() => true, (e) => { noteAiFailure(e); return false; });
}

// ---------- speaking ----------
function speakDevice(text, tag, voice, finish) {
  let safety = 0;
  const end = () => { clearTimeout(safety); finish(); };
  const u = new SpeechSynthesisUtterance(text.replace(/₹/g, '₹ '));
  u.lang = tag; u.rate = 0.95; u.voice = voice || null;
  u.onend = u.onerror = end;
  try { speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { return end(); }
  safety = setTimeout(end, Math.min(20000, 2500 + text.length * 90)); // engines that never report the end
}

/** Stops whatever is being said now. */
export function stopSpeaking() {
  const c = current; current = null;
  if (c) c.cancel(); else stopAudio?.();
  try { globalThis.speechSynthesis?.cancel(); } catch { /* no engine */ }
}

/** Says text aloud in lang (see the voice modes above). Resolves when finished, or at once when it is text only. */
export function speak(text, l = lang(), { quiet = false } = {}) {
  const c = code(l), tag = tagOf(c), say = clean(text);
  const via = say ? plan(c, say) : 'text';
  spokenLog.push({ text, lang: tag, voice: via });
  if (!quiet) hooks.onSpeak(text);
  return new Promise((done) => {
    if (via === 'text') { lastVoice = 'text'; return done(); }
    if (listening && provider?.id !== 'script') { resumeAfterSpeech = true; userStopped = true; provider.stop(); }
    const seq = ++speechSeq;
    const prev = current; current = null; prev?.cancel();
    let finished = false;
    const mine = () => seq === speechSeq && !finished;
    const finish = () => {
      if (finished) return; finished = true; done();
      if (seq !== speechSeq) return; // a newer reply took over: it owns `speaking` and the mic resume
      speaking = false; current = null;
      if (resumeAfterSpeech) { resumeAfterSpeech = false; if (st.settings.handsFree) setTimeout(() => listen(), 250); }
    };
    const viaDevice = (voice) => {
      lastVoice = 'device';
      current = { cancel: () => { try { speechSynthesis.cancel(); } catch {} finish(); } };
      speakDevice(say, tag, voice, finish);
    };
    speaking = true;
    if (via === 'device') return viaDevice(voiceMode() === 'device' ? anyVoice(c) : goodVoice(c));
    current = { cancel: () => { stopAudio?.(); finish(); } };
    playAI(say, c, mine).then(() => { if (mine()) lastVoice = 'ai'; finish(); }, (e) => {
      if (!mine()) return finish();
      noteAiFailure(e);
      const fallback = voiceMode() === 'auto' && hasSynth() ? goodVoice(c) : null;
      emitStatus();
      if (fallback) return viaDevice(fallback);
      lastVoice = 'text'; finish();
    });
  });
}

/** Test hook: forget caches, back-off and the server's answer. */
export function _resetVoice({ ai } = {}) {
  clientCache.clear(); clientBytes = 0; pendingTts.clear();
  aiBlockedUntil = 0; lastVoice = null; unlocked = false; audioEl = null; stopAudio = null; current = null; speaking = false;
  if (ai !== undefined) cfg = { ...cfg, ai: !!ai, tts: !!ai };
}
