// Newer browser APIs, each feature-detected so the app runs the same with or without them.
//   On-device speech    SpeechRecognition.available()/install() + processLocally (Web Speech, Chrome 139+);
//                       older origin-trial names availableOnDevice()/installOnDevice()/mode='ondevice-only' too.
//   Phrase biasing      SpeechRecognitionPhrase: customer names are boosted so "Imran" is not heard as "I ran".
//   Screen wake lock    the counter screen stays on while the shop is open.
//   Vibration           a tap you can feel when an entry is saved (Android).
//   Web Share           reminders go through the phone's own share sheet.
//   Persistent storage  asks the browser not to evict the ledger under storage pressure.
//   Device voices       goodVoice() picks a natural-sounding speechSynthesis voice, or none when only a robotic one exists.
import { LANG } from './langs.js';

const g = globalThis;
const SR = () => g.SpeechRecognition || g.webkitSpeechRecognition || null;

// ---------- device voices ----------
// Names and voice URIs that mark a neural or enhanced voice: Chrome's "Google हिन्दी", Edge's "… Online (Natural)",
// Apple's "(Enhanced)" / "(Premium)" and com.apple.voice.enhanced/premium URIs. Compact, eSpeak and other formant voices
// are refused. Chrome's network voices also report localService: false.
const GOOD = /google|natural|neural|enhanced|premium|wavenet|studio|\bonline\b/i;
const BASIC = /compact|e-?speak|\bbasic\b|eloquence|novelty|robot|festival|pico/i;
const norm = (t) => String(t || '').replace(/_/g, '-').toLowerCase();
const tagOf = (lang) => norm(String(lang || '').includes('-') ? lang : LANG[lang]?.bcp47 || 'hi-IN');
const synthVoices = () => { try { return g.speechSynthesis?.getVoices?.() || []; } catch { return []; } };

/** True for a voice that sounds natural enough to speak to a shopkeeper. */
export function isGoodVoice(v) {
  const id = `${v?.name || ''} ${v?.voiceURI || ''}`;
  if (!v || BASIC.test(id)) return false;
  return GOOD.test(id) || v.localService === false;
}

/** The best natural voice for a language (our code or a BCP-47 tag), or null when the device only has robotic ones. */
export function goodVoice(lang, voices = synthVoices()) {
  const tag = tagOf(lang), base = tag.split('-')[0];
  const score = (v) => (norm(v.lang) === tag ? 4 : 0) + (GOOD.test(`${v.name} ${v.voiceURI}`) ? 2 : 0) + (v.localService === false ? 1 : 0);
  const fit = voices.filter((v) => isGoodVoice(v) && norm(v.lang).split('-')[0] === base);
  return fit.sort((a, b) => score(b) - score(a))[0] || null;
}

/** Any voice for the language, natural ones first (Marathi falls back to a Hindi voice). For the explicit 'device' mode. */
export function anyVoice(lang, voices = synthVoices()) {
  const tag = tagOf(lang), base = tag.split('-')[0];
  return goodVoice(lang, voices) || voices.find((v) => norm(v.lang) === tag) || voices.find((v) => norm(v.lang).split('-')[0] === base)
    || (base === 'mr' ? voices.find((v) => norm(v.lang) === 'hi-in') : null) || null;
}

/** 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unsupported' */
export async function localSpeech(lang) {
  const R = SR();
  if (!R) return 'unsupported';
  try {
    if (typeof R.available === 'function') return String(await R.available({ langs: [lang], processLocally: true }));
    if (typeof R.availableOnDevice === 'function') return String(await R.availableOnDevice(lang));
  } catch { return 'unavailable'; }
  return 'unsupported';
}

/** Downloads the on-device speech model for lang. Call from a tap: browsers may require user activation. */
export async function installLocalSpeech(lang) {
  const R = SR();
  try {
    if (typeof R?.install === 'function') return !!(await R.install({ langs: [lang], processLocally: true }));
    if (typeof R?.installOnDevice === 'function') return !!(await R.installOnDevice(lang));
  } catch { /* reported as false */ }
  return false;
}

/** Switches a recognizer instance to on-device only. Returns false when the browser has no such switch. */
export function makeLocal(rec) {
  if ('processLocally' in rec) { rec.processLocally = true; return true; }
  if ('mode' in rec) { rec.mode = 'ondevice-only'; return true; }
  return false;
}

/** Boosts the given phrases (customer names). Returns how many were set, 0 when unsupported. */
export function biasPhrases(rec, phrases, boost = 3) {
  const P = g.SpeechRecognitionPhrase;
  const list = [...new Set(phrases.filter(Boolean))].slice(0, 120);
  if (!P || !('phrases' in rec) || !list.length) return 0;
  try { rec.phrases = list.map((p) => new P(p, boost)); return list.length; } catch { return 0; }
}

let lock = null, wantAwake = false, awakeWired = false;
/** Keeps the screen on (true) or lets it sleep (false). Re-acquires after the tab comes back. */
export async function keepAwake(on = true) {
  wantAwake = on;
  if (!awakeWired && g.document) {
    awakeWired = true;
    g.document.addEventListener('visibilitychange', () => { if (wantAwake && !lock && g.document.visibilityState === 'visible') keepAwake(true); });
  }
  if (!on) { try { await lock?.release(); } catch {} lock = null; return false; }
  if (lock) return true;
  if (!g.navigator?.wakeLock || g.document?.visibilityState !== 'visible') return false;
  try { lock = await g.navigator.wakeLock.request('screen'); lock.addEventListener?.('release', () => { lock = null; }); return true; }
  catch { return false; }
}
export const awake = () => !!lock;

/** Short vibration patterns. Silently does nothing where unsupported. */
export const BUZZ = { saved: [30, 50, 30], cancel: [90], sensed: [12] };
export function buzz(pattern) { try { return !!g.navigator?.vibrate?.(pattern); } catch { return false; } }

/** 'shared' | 'cancelled' | 'unsupported' */
export async function shareText(data) {
  if (!g.navigator?.share || (g.navigator.canShare && !g.navigator.canShare(data))) return 'unsupported';
  try { await g.navigator.share(data); return 'shared'; } catch (e) { return e?.name === 'AbortError' ? 'cancelled' : 'unsupported'; }
}

export async function persistStorage() {
  try { return (await g.navigator?.storage?.persisted?.()) || !!(await g.navigator?.storage?.persist?.()); } catch { return false; }
}

export const reducedMotion = () => !!g.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
