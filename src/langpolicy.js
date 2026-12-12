// When to switch the app to the language the owner is speaking. Pure; the caller collects the evidence.
//
// evidence: [{ lang, prob, ms, source: 'script' | 'ai' | 'words' }], newest last.
//   script  the recognizer wrote letters of one script (Tamil, Bengali, ...): near-certain for the eight languages
//           with a script of their own; Devanagari and Latin do not tell Hindi, Marathi and English apart
//   ai      a language-ID guess from audio; counts at prob >= minProb once minMs of speech was heard
//   words   a sentence read by its words (hi / mr / en); needs two agreeing sentences in a row
// The newest decisive reading wins (a script or a confident AI guess); two newer agreeing word readings beat it.
// Nothing confident by the end of the sentence (final: true): use the fallback (settings.defaultLang, else 'en').
import { isLang } from './langs.js';

const OWN_SCRIPT = new Set(['bn', 'ta', 'te', 'gu', 'kn', 'or', 'ml', 'pa']);

/** -> { lang, confirmed, switch, reason: 'script' | 'ai' | 'words' | 'fallback' | 'waiting' } */
export function langDecision(evidence, opts = {}) {
  const minProb = Number.isFinite(opts.minProb) ? opts.minProb : 0.75;
  const minMs = Number.isFinite(opts.minMs) ? opts.minMs : 2000;
  const fallback = isLang(opts.fallback) ? opts.fallback : 'en';
  const current = isLang(opts.current) ? opts.current : fallback;
  const ev = (Array.isArray(evidence) ? evidence : []).filter((e) => e && isLang(e.lang));
  const pick = (lang, reason, confirmed = true) => ({ lang, confirmed, switch: lang !== current, reason });

  const decisive = (e) => (e.source === 'script' && OWN_SCRIPT.has(e.lang) && !(Number(e.prob) < 0.5))
    || (e.source === 'ai' && Number(e.prob) >= minProb && Number(e.ms) >= minMs);
  let d = -1;
  for (let i = ev.length - 1; i >= 0; i--) if (decisive(ev[i])) { d = i; break; }
  // Word readings: hi / mr / en from the words, and Devanagari or Latin script readings, which say no more than words do.
  const w = [];
  ev.forEach((e, i) => { if (e.source === 'words' || (e.source === 'script' && !OWN_SCRIPT.has(e.lang))) w.push(i); });
  const [a, b] = [w[w.length - 2], w[w.length - 1]];
  if (a !== undefined && a > d && ev[a].lang === ev[b].lang) return pick(ev[b].lang, 'words');
  if (d >= 0) return pick(ev[d].lang, ev[d].source === 'script' ? 'script' : 'ai');
  if (opts.final) return pick(fallback, 'fallback', false);
  return { lang: current, confirmed: false, switch: false, reason: 'waiting' };
}
