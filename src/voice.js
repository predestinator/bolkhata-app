// Speech in and out. One microphone loop for every source (mic, Wispr, the demo's scripted sentences), and a
// speaker that pauses the microphone while the phone talks, so the app never hears its own voice.
import { st } from './store.js';
import * as STT from './stt.js';
import { STT_TAG } from './i18n.js';
import { localSpeech } from './ondevice.js';

const LOCALE = { hi: 'hi-IN', mr: 'mr-IN', en: 'en-IN' };
const lang = () => st.settings.lang || 'hi';

let hooks = { onInterim() {}, onFinal() {}, onState() {}, onError() {}, onSpeak() {} };
let provider = null, listening = false, userStopped = false, speaking = false, resumeAfterSpeech = false, nextProvider = null;
let localState = 'unsupported', cfg = { wispr: false, server: false };

export const spokenLog = (globalThis.__spoken = []);
export const isListening = () => listening;
export const isSpeaking = () => speaking;
export const providerId = () => provider?.id || null;
export const local = () => localState;

export function initVoice(h) { hooks = { ...hooks, ...h }; }

/** Re-checks what the device can do: server Wispr key, on-device speech for the current language. */
export async function refreshCaps() {
  cfg = await STT.serverConfig();
  localState = await localSpeech(STT_TAG[lang()]);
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
  if (globalThis.speechSynthesis) speechSynthesis.cancel();
  listening = true; state('live');
  const hints = st.customers.flatMap((c) => [c.name, c.nameDev, c.name.split(' ')[0]].filter(Boolean));
  provider.start({
    lang: STT_TAG[lang()], hints,
    onInterim: (t) => hooks.onInterim(t || ''),
    onFinal: (t) => hooks.onFinal(t, provider?.id === 'script' ? 'stream' : 'voice'),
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

function pickVoice(tag) {
  const vs = speechSynthesis.getVoices();
  const ok = (v) => v.lang === tag || v.lang?.replace('_', '-') === tag;
  return vs.find((v) => ok(v) && v.localService) || vs.find(ok) || vs.find((v) => v.lang?.startsWith(tag.slice(0, 2)))
    || (tag === 'mr-IN' ? vs.find((v) => v.lang === 'hi-IN') : null) || null;
}

/** Says text aloud in lang. Resolves when finished (or after a timeout if the engine never reports). */
export function speak(text, l = lang(), { quiet = false } = {}) {
  const tag = LOCALE[l] || 'hi-IN';
  spokenLog.push({ text, lang: tag });
  if (!quiet) hooks.onSpeak(text);
  return new Promise((done) => {
    if (!st.settings.speak || !globalThis.speechSynthesis) return done();
    if (listening && provider?.id !== 'script') { resumeAfterSpeech = true; userStopped = true; provider.stop(); }
    const u = new SpeechSynthesisUtterance(text.replace(/₹/g, '₹ '));
    u.lang = tag; u.rate = 0.95; u.voice = pickVoice(tag);
    let finished = false;
    const finish = () => {
      if (finished) return; finished = true; speaking = false; done();
      if (resumeAfterSpeech) { resumeAfterSpeech = false; if (st.settings.handsFree) setTimeout(() => listen(), 250); }
    };
    u.onend = u.onerror = finish;
    speaking = true;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
    setTimeout(finish, Math.min(20000, 2500 + text.length * 90));
  });
}

export const LOCALES = LOCALE;
