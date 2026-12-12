// The languages BolKhata speaks: one registry for the UI, speech recognition, the AI voice and script detection.
// Codes are ISO 639-1. Order is by number of speakers in India, English last.
//   name   the language's own name, shown in the picker
//   short  a 2-4 letter mark for tight places (the header button)
//   bcp47  the tag for the Web Speech API / Apple speech (xx-IN)
//   ai     the tag for the AI voice and AI listening (Sarvam), null where the AI has no voice for it
//   block  first code point of the language's Unicode script block (null for Latin)
export const LANG_LIST = [
  { code: 'hi', name: 'हिन्दी', short: 'हिं', english: 'Hindi', bcp47: 'hi-IN', ai: 'hi-IN', block: 0x0900 },
  { code: 'bn', name: 'বাংলা', short: 'বাং', english: 'Bengali', bcp47: 'bn-IN', ai: 'bn-IN', block: 0x0980 },
  { code: 'mr', name: 'मराठी', short: 'मरा', english: 'Marathi', bcp47: 'mr-IN', ai: 'mr-IN', block: 0x0900 },
  { code: 'te', name: 'తెలుగు', short: 'తె', english: 'Telugu', bcp47: 'te-IN', ai: 'te-IN', block: 0x0c00 },
  { code: 'ta', name: 'தமிழ்', short: 'த', english: 'Tamil', bcp47: 'ta-IN', ai: 'ta-IN', block: 0x0b80 },
  { code: 'gu', name: 'ગુજરાતી', short: 'ગુ', english: 'Gujarati', bcp47: 'gu-IN', ai: 'gu-IN', block: 0x0a80 },
  { code: 'kn', name: 'ಕನ್ನಡ', short: 'ಕ', english: 'Kannada', bcp47: 'kn-IN', ai: 'kn-IN', block: 0x0c80 },
  { code: 'or', name: 'ଓଡ଼ିଆ', short: 'ଓ', english: 'Odia', bcp47: 'or-IN', ai: 'od-IN', block: 0x0b00 },
  { code: 'ml', name: 'മലയാളം', short: 'മ', english: 'Malayalam', bcp47: 'ml-IN', ai: 'ml-IN', block: 0x0d00 },
  { code: 'pa', name: 'ਪੰਜਾਬੀ', short: 'ਪੰ', english: 'Punjabi', bcp47: 'pa-IN', ai: 'pa-IN', block: 0x0a00 },
  { code: 'en', name: 'English', short: 'EN', english: 'English', bcp47: 'en-IN', ai: 'en-IN', block: null },
];

export const LANG = Object.fromEntries(LANG_LIST.map((l) => [l.code, l]));
export const CODES = LANG_LIST.map((l) => l.code);
export const isLang = (code) => Object.prototype.hasOwnProperty.call(LANG, code);

/** The language for an AI (Sarvam) tag such as "od-IN" or "ta-IN", or null when BolKhata does not speak it. */
export function fromAiTag(tag) {
  const t = String(tag || '').toLowerCase();
  const hit = LANG_LIST.find((l) => l.ai && l.ai.toLowerCase() === t) || LANG_LIST.find((l) => l.bcp47.toLowerCase() === t);
  return hit ? hit.code : null;
}

const BLOCKS = LANG_LIST.filter((l) => l.block != null && l.code !== 'mr');

/**
 * The language a piece of text is written in, judged by its script: 'bn', 'ta', 'te', ... for those scripts,
 * 'hi' for Devanagari (Hindi and Marathi share it; the caller tells them apart by words), 'en' for Latin letters
 * only, null for no letters at all. The script with the most letters wins.
 */
export function scriptLang(text) {
  const counts = new Map();
  let latin = 0;
  for (const ch of String(text || '')) {
    const cp = ch.codePointAt(0);
    if ((cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a)) { latin++; continue; }
    if (cp < 0x0900 || cp > 0x0d7f) continue;
    const l = BLOCKS.find((b) => cp >= b.block && cp < b.block + 0x80);
    if (l) counts.set(l.code, (counts.get(l.code) || 0) + 1);
  }
  let best = null, n = 0;
  for (const [code, c] of counts) if (c > n) { best = code; n = c; }
  if (best) return best;
  return latin ? 'en' : null;
}
