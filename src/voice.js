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
//
// v7 continuous listening (docs/CONTRACTS-v7.md). Hooks added to initVoice:
//       onUtterance(text, meta)            one finished sentence, after an endpoint (stt.js VAD: ~1.2 s of quiet after
//                                          speech, or an end word). meta { lang, prob, english, source, ms, aiLang, endWord }
//                                          source 'ai' | 'browser' | 'ai-partial' | 'stream'; lang/english as heard above
//                                          (lang null for 'browser' and 'stream'); ms = how long the speech lasted. Act on
//                                          this. onFinal still fires with it (via 'voice' | 'stream') for older callers: act on
//                                          one of the two, never both.
//       onListening(state, reason)         'on' | 'paused' (reason 'user' | 'hidden' | 'speaking' | 'script') | 'off'
//                                          (reason 'not-allowed' | 'nomic' | 'language-not-supported' | 'stopped')
//       onSentence(phase, info)            'start' { id, cause: 'voice' | 'words' | 'ai' | 'stream' } when speech begins a
//                                          sentence; 'end' { id, dropped, why } when it is over (reset per-sentence state here)
//   startContinuous() -> Promise<state>    listen sentence after sentence until paused; the mic stream stays open, the
//                                          recognizer restarts silently on end / error / no-speech and keeps the words
//   pauseContinuous() / resumeContinuous() -> Promise<state>   pause lets go of the mic; resume takes it again
//   stopContinuous()                       ends the session (pause is what a tap wants)
//   listeningState() -> 'on' | 'paused' | 'off'
//   endSentence() -> bool                  ends the sentence being said now (a tap on the live ticket)
//   VAD, END_WORDS, endWordIn              timings and the end-word list (stt.js), exported for tests
// v8 (docs/CONTRACTS-v8.md): setEndHint('incomplete' | 'reply' | 'complete' | null) adapts the endpoint to what the app read
// so far; onUtterance meta gains device (the on-device words, for a disagreement check); hooks.onBargeIn() when the owner
// talks over a reply, which then stops (the session listens on its meter only while the reply plays).
// While a session runs: speak() pauses capture and resumes VAD.resumeMs after the audio ends; a hidden page lets go of the
// mic and takes it again when visible; stream(text) holds the mic and plays the sentence through onInterim, then
// onUtterance (source 'stream') and onFinal; listen() resumes, stopListening() pauses, toggleMic() flips;
// isListening() is true while the session is 'on'.
import { st } from './store.js';
import * as STT from './stt.js';
import { LANG, LANG_LIST, isLang } from './langs.js';
import { localSpeech, goodVoice, anyVoice } from './ondevice.js';

export { VAD, END_WORDS, endWordIn, CONTINUE_WORDS, continueWordIn, endSilenceFor } from './stt.js';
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

let hooks = { onInterim() {}, onFinal() {}, onUtterance() {}, onListening() {}, onSentence() {}, onState() {}, onError() {}, onSpeak() {}, onWorking() {},
  onVoiceStatus() {}, onLangHeard: null, onBargeIn() {} };
let provider = null, listening = false, userStopped = false, speaking = false, resumeAfterSpeech = false, nextProvider = null;
let localState = 'unsupported', cfg = { wispr: false, server: false, ai: false };
let aiBlockedUntil = 0, lastVoice = null, speechSeq = 0, current = null, stopAudio = null, wired = false;
let session = null, sessionStarting = null, resumeT = 0, capsLoaded = false, endHint = null;

export const spokenLog = (globalThis.__spoken = []);
const scripted = () => listening && provider?.id === 'script';
export const isListening = () => listening || session?.state() === 'on';
export const isSpeaking = () => speaking;
export const providerId = () => (listening ? provider?.id || null : session?.engine() || provider?.id || null);
export const local = () => localState;
const safe = (f, ...a) => { try { return f?.(...a); } catch (e) { console.warn('voice hook', e); return undefined; } };

export function initVoice(h) {
  hooks = { ...hooks, ...h };
  if (wired) return;
  wired = true;
  const g = globalThis;
  g.speechSynthesis?.addEventListener?.('voiceschanged', emitStatus);
  g.addEventListener?.('online', emitStatus);
  g.addEventListener?.('offline', emitStatus);
  g.addEventListener?.('online', () => session?.replan());
  g.addEventListener?.('offline', () => session?.replan());
  for (const ev of ['pointerup', 'keydown']) g.document?.addEventListener?.(ev, () => { session?.unlock(); if (ttsOn()) unlockAudio(); }, { capture: true, passive: true });
  // A hidden page lets go of the mic (and the recognizer); it takes it again when it is back on screen.
  const hidden = () => g.document?.visibilityState === 'hidden';
  g.document?.addEventListener?.('visibilitychange', () => { if (session) { if (hidden()) session.hold('hidden'); else session.release('hidden'); } });
  g.addEventListener?.('pagehide', () => session?.hold('hidden'));
  g.addEventListener?.('pageshow', () => { if (!hidden()) session?.release('hidden'); });
}

/** The server can speak with the AI voice (Sarvam). Older servers had only 'ai', which then meant the same. */
const ttsOn = () => !!(cfg.tts ?? cfg.ai);

function emitStatus() { try { hooks.onVoiceStatus(voiceStatus()); } catch (e) { console.warn('voice status', e); } }

/** Re-checks what the device can do: server keys (Wispr, AI), on-device speech for the current language. */
export async function refreshCaps() {
  cfg = { ai: false, ...(await STT.serverConfig()) };
  localState = await localSpeech(tagOf(lang()));
  capsLoaded = true;
  emitStatus();
  session?.replan();
  return { cfg, localState };
}
export const caps = () => ({ cfg, localState });
export function setLocalState(s) { localState = s; }

function state(s) { hooks.onState(s, provider?.id); }

/** Starts listening unless already listening. force: a provider to use instead of the automatic choice. */
export function listen(force) {
  if (session && !scripted()) { session.start(); return session.state() !== 'off'; }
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
    onFinal: (t, heard) => {
      const via = provider?.id === 'script' ? 'stream' : 'voice';
      safe(hooks.onUtterance, t, heard
        ? { lang: heard.lang ?? null, prob: heard.prob ?? null, english: heard.english ?? null, source: heard.source, ms: heard.ms ?? null, aiLang: heard.aiLang ?? null, endWord: null }
        : { lang: null, prob: null, english: null, source: via === 'stream' ? 'stream' : provider?.id === 'wispr' ? 'wispr' : 'browser', ms: null, aiLang: null, endWord: null });
      hooks.onFinal(t, via, heard);
    },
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
  if (session && !scripted()) return isLang(l) && session.restartIn(tagOf(l));
  if (!listening || !isLang(l) || typeof provider?.restartIn !== 'function') return false;
  return provider.restartIn(tagOf(l)) !== false;
}

/** Stops listening and the hands-free loop until the next tap or question. With a continuous session: pauses it. */
export function stopListening() {
  if (session && !scripted()) { pauseContinuous(); return; }
  userStopped = true; resumeAfterSpeech = false; provider?.stop();
}

/** The mic button: start, or stop when already listening. With a continuous session: pause or resume it. */
export function toggleMic() {
  if (session && !scripted()) { if (session.state() === 'on') { pauseContinuous(); return false; } session.start(); return true; }
  if (listening) { stopListening(); return false; }
  return listen();
}

/**
 * Plays a sentence through the same path as speech (examples, the demo, the e2e): onInterim word by word, then
 * onUtterance(text, { source: 'stream' }) and onFinal(text, 'stream'). A continuous session holds the mic meanwhile.
 * Resolves when the hooks have handled it.
 */
export function stream(text, { wordMs = 320 } = {}) {
  if (listening) { userStopped = true; resumeAfterSpeech = false; provider?.stop(); }
  session?.hold('script');
  return new Promise((resolve) => {
    const p = STT.scriptProvider(text, { wordMs });
    let handled = Promise.resolve(), opened = false;
    const id = `s${Date.now()}`;
    const open = () => { if (!opened) { opened = true; safe(hooks.onSentence, 'start', { id, cause: 'stream' }); } };
    provider = p; listening = true; state('live');
    p.start({
      onInterim: (t) => { open(); hooks.onInterim(t, { lang: null, prob: null, source: 'stream' }); },
      onFinal: (t) => {
        open();
        const ms = String(t).trim().split(/\s+/).filter(Boolean).length * wordMs;
        const a = safe(hooks.onUtterance, t, { lang: null, prob: null, english: null, source: 'stream', ms, aiLang: null, endWord: STT.endWordIn(t) });
        const b = safe(hooks.onFinal, t, 'stream');
        handled = Promise.all([a, b]).finally(() => safe(hooks.onSentence, 'end', { id, dropped: false, why: 'stream' }));
      },
      onEnd: () => {
        listening = false; state('idle');
        session?.release('script');
        handled.then(() => resolve(), () => resolve());
      },
    });
  });
}

// ---------- continuous listening (v7) ----------
const sttSetting = () => st.settings.stt || 'auto';
function sessionOptions() {
  return {
    lang: () => tagOf(lang()),
    hints: () => (st.customers || []).flatMap((c) => [c.name, c.nameDev, c.name?.split(' ')[0]].filter(Boolean)),
    keyterms: () => STT.keytermsFrom(st.customers || []),
    local: () => localState === 'available' && sttSetting() !== 'browser',
    ai: () => ['auto', 'ai'].includes(sttSetting()) && STT.aiListenReady(cfg),
    partials: () => !!cfg.ai,
    langProbe: () => !!cfg.gemini && typeof hooks.onLangHeard === 'function',
    current: () => lang(),
    onInterim: (t, m) => hooks.onInterim(t, m),
    onUtterance: (t, m) => {
      safe(hooks.onUtterance, t, m);
      safe(hooks.onFinal, t, 'voice', { text: t, lang: m.lang, aiLang: m.aiLang, prob: m.prob, english: m.english, source: m.source, ms: m.ms });
    },
    onListening: (s, why) => { safe(hooks.onListening, s, why); safe(hooks.onState, s === 'on' ? 'live' : 'idle', providerId()); },
    onSentence: (phase, info) => safe(hooks.onSentence, phase, info),
    onWorking: (on) => safe(hooks.onWorking, !!on),
    onLangHeard: (h) => safe(hooks.onLangHeard, h),
    onNotice: (n) => { if (n === 'nolocal') { localState = 'unavailable'; safe(hooks.onError, 'nolocal'); } },
    // The owner spoke over a reply: it stops at once and listening comes back now, not after the usual pause.
    onBargeIn: () => { stopSpeaking(); clearTimeout(resumeT); session?.release('speaking'); safe(hooks.onBargeIn); },
  };
}

/** Listens sentence after sentence until paused. Resolves the state: 'on', 'paused' (page hidden, a reply playing) or 'off'. */
export async function startContinuous() {
  if (session) return session.start();
  if (sessionStarting) return sessionStarting;
  sessionStarting = (async () => {
    if (listening && !scripted()) { userStopped = true; resumeAfterSpeech = false; provider?.stop(); }
    if (!capsLoaded) await refreshCaps().catch(() => {});
    if (!session) {
      session = STT.continuousSession(sessionOptions());
      session.setEndHint?.(endHint);
      if (scripted()) session.hold('script');
      if (speaking) session.hold('speaking');
      if (globalThis.document?.visibilityState === 'hidden') session.hold('hidden');
    }
    return session.start();
  })().finally(() => { sessionStarting = null; });
  return sessionStarting;
}
/** Pauses the session: the mic and the recognizer are let go (a sentence being said is dropped). */
export function pauseContinuous() { session?.pause(); return listeningState(); }
/** Resumes the session (starts one when there is none). */
export function resumeContinuous() { return session ? session.resume() : startContinuous(); }
/** Ends the session altogether. */
export function stopContinuous() { const s = session; session = null; clearTimeout(resumeT); s?.stop(); }
export const listeningState = () => session?.state() || 'off';
/** Ends the sentence being said now, without waiting for the silence (a tap on the live ticket). */
export const endSentence = () => !!session?.endNow();
/**
 * v8 adaptive endpointing: what the app read from the words so far. 'incomplete' (a name without an amount, an amount
 * without a name) waits VAD.incompleteMs; 'reply' (a card or a question waits on a short answer) ends a one- or two-word
 * reply after VAD.replyMs; 'complete' or null: VAD.endSilenceMs. A trailing joining word (aur, and, ani...) always waits long.
 */
export function setEndHint(h) { endHint = ['incomplete', 'reply', 'complete'].includes(h) ? h : null; session?.setEndHint?.(endHint); return endHint; }
export const endHintNow = () => endHint;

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
function playBlob(blob, startWithin, chars, onStart) {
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
    el.onplaying = () => { if (started) return; started = true; clearTimeout(startT); safety = setTimeout(stop, Math.min(60000, 4000 + chars * 150)); onStart?.(); };
    el.onended = () => end();
    el.onerror = () => end(started ? null : new Error('audio error'));
    try { el.src = url; const pr = el.play(); pr?.catch?.((e) => end(started ? null : e)); } catch (e) { end(e); }
  });
}

/** Says text with the AI voice. Rejects (so the caller falls back) on any failure or when no audio starts in time. */
async function playAI(text, c, isCurrent, onStart) {
  const deadline = Date.now() + AI_VOICE.waitMs;
  let timer;
  const blob = await Promise.race([ttsBlob(text, c), new Promise((_, no) => { timer = setTimeout(() => no(slowError()), AI_VOICE.waitMs); })])
    .finally(() => clearTimeout(timer));
  if (!isCurrent()) return;
  await playBlob(blob, Math.max(500, deadline - Date.now()), text.length, onStart);
}

/** Warms the AI voice (this tab and the server cache) for a sentence likely to be said next. */
export function prefetchSpeech(text, l = lang()) {
  const c = code(l), say = clean(text);
  if (!say || plan(c, say) !== 'ai') return Promise.resolve(false);
  return ttsBlob(say, c).then(() => true, (e) => { noteAiFailure(e); return false; });
}

// ---------- speaking ----------
function speakDevice(text, tag, voice, finish, onStart) {
  let safety = 0;
  const end = () => { clearTimeout(safety); finish(); };
  const u = new SpeechSynthesisUtterance(text.replace(/₹/g, '₹ '));
  u.lang = tag; u.rate = 0.95; u.voice = voice || null;
  u.onend = u.onerror = end;
  u.onstart = () => onStart?.();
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
    if (session) { clearTimeout(resumeT); session.hold('speaking'); } // the app must never hear itself
    else if (listening && provider?.id !== 'script') { resumeAfterSpeech = true; userStopped = true; provider.stop(); }
    const seq = ++speechSeq;
    const prev = current; current = null; prev?.cancel();
    let finished = false;
    const mine = () => seq === speechSeq && !finished;
    const armBarge = () => { if (mine()) session?.bargeArm?.(); }; // the reply is audible now: the owner may talk over it
    const finish = () => {
      if (finished) return; finished = true; done();
      if (seq !== speechSeq) return; // a newer reply took over: it owns `speaking` and the mic resume
      speaking = false; current = null;
      if (session) { clearTimeout(resumeT); resumeT = setTimeout(() => session?.release('speaking'), STT.VAD.resumeMs); }
      if (resumeAfterSpeech) { resumeAfterSpeech = false; if (st.settings.handsFree) setTimeout(() => listen(), 250); }
    };
    const viaDevice = (voice) => {
      lastVoice = 'device';
      current = { cancel: () => { try { speechSynthesis.cancel(); } catch {} finish(); } };
      speakDevice(say, tag, voice, finish, armBarge);
    };
    speaking = true;
    if (via === 'device') return viaDevice(voiceMode() === 'device' ? anyVoice(c) : goodVoice(c));
    current = { cancel: () => { stopAudio?.(); finish(); } };
    playAI(say, c, mine, armBarge).then(() => { if (mine()) lastVoice = 'ai'; finish(); }, (e) => {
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
  stopContinuous();
  clientCache.clear(); clientBytes = 0; pendingTts.clear();
  aiBlockedUntil = 0; lastVoice = null; unlocked = false; audioEl = null; stopAudio = null; current = null; speaking = false;
  if (ai !== undefined) { cfg = { ...cfg, ai: !!ai, tts: !!ai }; capsLoaded = true; }
}
