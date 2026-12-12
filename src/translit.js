// Indic scripts -> rough Latin, plus phonetic keys so "बीस", "bees" and "bis" all meet, and so a customer saved as
// "Ramesh" or "रमेश" is found when the recognizer writes "রমেশ", "ரமேஷ்", "రమేష్" or "ਰਮੇਸ਼".
//
// The Unicode Indic blocks are laid out like ISCII: most letters sit at the same offset from their block start as in
// Devanagari. So any of them is first mapped onto Devanagari by offset (toDevanagari), with the exceptions each script
// needs, and one set of Devanagari -> Latin rules does the rest.
import { LANG_LIST } from './langs.js';

const CONS = {
  'क':'k','ख':'kh','ग':'g','घ':'gh','ङ':'n','च':'ch','छ':'chh','ज':'j','झ':'jh','ञ':'n',
  'ट':'t','ठ':'th','ड':'d','ढ':'dh','ण':'n','त':'t','थ':'th','द':'d','ध':'dh','न':'n',
  'प':'p','फ':'ph','ब':'b','भ':'bh','म':'m','य':'y','र':'r','ल':'l','ळ':'l','व':'v',
  'श':'sh','ष':'sh','स':'s','ह':'h','ऱ':'r','ऩ':'n','ऴ':'zh','क़':'k','ख़':'kh','ग़':'g','ज़':'z','ड़':'r','ढ़':'rh','फ़':'f'
};
// Consonant + nukta. Gurmukhi ਸ਼ and ਲ਼ arrive here as स/ल + nukta.
const NUKTA = { 'ड':'r', 'ढ':'rh', 'ज':'z', 'फ':'f', 'क':'k', 'ख':'kh', 'ग':'g', 'स':'sh', 'ल':'l', 'य':'y', 'न':'n', 'र':'r' };
// ऎ ऒ ॆ ॊ are the short e / o of the Dravidian scripts, mapped onto Devanagari.
const VOW = { 'अ':'a','आ':'aa','इ':'i','ई':'ee','उ':'u','ऊ':'oo','ऋ':'ri','ए':'e','ऐ':'ai','ओ':'o','औ':'au','ऑ':'o','ॲ':'a','ऍ':'e','ऎ':'e','ऒ':'o' };
const MATRA = { 'ा':'aa','ि':'i','ी':'ee','ु':'u','ू':'oo','ृ':'ri','े':'e','ै':'ai','ो':'o','ौ':'au','ॉ':'o','ॅ':'e','ॆ':'e','ॊ':'o' };
const VIRAMA = '्', NUKTA_SIGN = '़';
const DEV_DIGITS = '०१२३४५६७८९';

// Script block (index (cp - 0x0900) >> 7) -> language code: 1 bn, 2 pa, 3 gu, 4 or, 5 ta, 6 te, 7 kn, 8 ml.
const BLOCK_CODE = [];
for (const l of LANG_LIST) if (l.block != null && l.block !== 0x0900) BLOCK_CODE[(l.block - 0x0900) >> 7] = l.code;
const codeOf = (cp) => (cp >= 0x0980 && cp <= 0x0D7F ? BLOCK_CODE[(cp - 0x0900) >> 7] || null : null);

export const hasDevanagari = (s) => /[\u0900-\u097F]/.test(s);
/** Any Indic letter (Devanagari, Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam). */
export const hasIndic = (s) => /[\u0900-\u0D7F]/.test(s);
/** The language code of the first non-Devanagari Indic letter in s ('bn', 'ta', ...), or null. */
export function indicScript(s) {
  const str = String(s || '');
  for (let i = 0; i < str.length; i++) { const c = codeOf(str.charCodeAt(i)); if (c) return c; }
  return null;
}

const DIGITS = /[०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯]/g;
/** Native digits of any Indic script (०-९, ০-৯, ੦-੯, ૦-૯, ୦-୯, ௦-௯, ౦-౯, ೦-೯, ൦-൯) -> ASCII. */
export function devDigitsToAscii(s) {
  return String(s).replace(DIGITS, (d) => String((d.charCodeAt(0) & 0x7F) - 0x66));
}
export const indicDigitsToAscii = devDigitsToAscii;

// Offsets (from each block's start) that do not line up with Devanagari, per script. A string is the Devanagari
// replacement ('' drops the sign).
const DROP = ''; // fractions, currency and other signs that carry no sound
const COMMON_HIGH = (from, to) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [from + i, DROP]));
const SPECIAL = {
  bn: { 0x4E: 'त्', 0x57: 'ौ', 0x70: 'र', 0x71: 'व', ...COMMON_HIGH(0x72, 0x7F) },               // ৎ ৗ ৰ ৱ
  or: { 0x5F: 'य', 0x57: 'ौ', 0x56: 'ै', 0x71: 'व', ...COMMON_HIGH(0x70, 0x70), ...COMMON_HIGH(0x72, 0x7F) }, // ୟ ୱ
  pa: { 0x70: 'ं', 0x71: DROP, 0x72: DROP, 0x73: DROP, 0x74: DROP, 0x75: DROP, 0x51: DROP, ...COMMON_HIGH(0x76, 0x7F) }, // tippi addak iri ura
  gu: { ...COMMON_HIGH(0x70, 0x7F) },
  ta: { 0x57: 'ौ', ...COMMON_HIGH(0x70, 0x7F) },
  te: { 0x55: DROP, 0x56: 'ै', 0x58: 'च', 0x59: 'ज', 0x5A: 'ऱ', ...COMMON_HIGH(0x70, 0x7F) },
  kn: { 0x55: DROP, 0x56: 'ै', 0x5E: 'ऴ', ...COMMON_HIGH(0x70, 0x7F) },
  // chillus (consonants with no vowel): ൺ ൻ ർ ൽ ൾ ൿ and ൔ ൕ ൖ; ൎ dot reph; ൗ au length mark
  ml: { 0x7A: 'ण्', 0x7B: 'न्', 0x7C: 'र्', 0x7D: 'ल्', 0x7E: 'ळ्', 0x7F: 'क्', 0x54: 'म्', 0x55: 'य्', 0x56: 'ऴ्', 0x4E: 'र्', 0x57: 'ौ', ...COMMON_HIGH(0x58, 0x5E), ...COMMON_HIGH(0x70, 0x79) },
};
const DRAVIDIAN_M = new Set(['te', 'kn', 'ml']); // anusvara said "m" at the end of a word and before p/b/m
const LABIAL = (off) => off >= 0x2A && off <= 0x2E;
const NASAL = new Set([0x19, 0x1E, 0x23, 0x28, 0x29, 0x2E]); // ங ஞ ண ந ன ம
// Tamil writes k/g, ch/s/j, t/d, p/b with one letter each; how it sounds depends on where it stands.
const TA_VOICED = { 0x15: 'ग', 0x1A: 'ज', 0x1F: 'ड', 0x24: 'द', 0x2A: 'ब' };
const TA_INTERVOCALIC = { 0x15: 'ग', 0x1A: 'स', 0x1F: 'ड', 0x24: 'त', 0x2A: 'ब' };

/** Maps a word in any Indic script onto Devanagari letters with the same sound. Devanagari and Latin pass through. */
export function toDevanagari(word) {
  const chars = [...String(word || '').normalize('NFC').replace(/\u200D/g, '')];
  let out = '';
  const offs = chars.map((ch) => { const cp = ch.codePointAt(0); return codeOf(cp) ? cp & 0x7F : -1; });
  for (let i = 0; i < chars.length; i++) {
    const cp = chars[i].codePointAt(0), code = codeOf(cp);
    if (!code) { out += chars[i] === '\u200C' ? '' : chars[i]; continue; }
    const off = offs[i];
    const sp = SPECIAL[code];
    if (sp && Object.prototype.hasOwnProperty.call(sp, off)) { out += sp[off]; continue; }
    // Bengali and Odia য / ଯ are "j"; with a nukta (য়) or after a virama (ya-phala) they are "y".
    if ((code === 'bn' || code === 'or') && off === 0x2F) {
      if (offs[i + 1] === 0x3C) { out += 'य'; i++; continue; }
      out += offs[i - 1] === 0x4D ? 'य' : 'ज'; continue;
    }
    if (off === 0x02 && DRAVIDIAN_M.has(code)) {
      const nx = offs[i + 1];
      out += nx === undefined || nx < 0 || LABIAL(nx) ? 'म्' : 'ं'; continue;
    }
    if (code === 'ta') {
      const p1 = offs[i - 1], p2 = offs[i - 2];
      // ட்ச is how Tamil writes क्ष (லட்சுமி Lakshmi, லட்சம் lakh); ற்ற is "tr"; ன்ற is "ndr"
      if (off === 0x1A && p1 === 0x4D && p2 === 0x1F) { out = out.slice(0, -2) + 'क्ष'; continue; }
      if (off === 0x31 && p1 === 0x4D && p2 === 0x31) { out = out.slice(0, -2) + 'त्र'; continue; }
      if (off === 0x31 && p1 === 0x4D && p2 === 0x29) { out += 'द्र'; continue; }
      if (TA_VOICED[off]) {
        if (offs[i + 1] === 0x4D) out += String.fromCharCode(0x0900 + off); // first half of a cluster (ட்ட, க்க): voiceless
        else if (p1 === 0x4D) out += NASAL.has(p2) ? TA_VOICED[off] : String.fromCharCode(0x0900 + off); // after a nasal: voiced
        else if (p1 === undefined || p1 < 0) out += off === 0x1A ? 'स' : String.fromCharCode(0x0900 + off); // word start
        else out += TA_INTERVOCALIC[off]; // between vowels
        continue;
      }
    }
    if (code === 'ml' && off === 0x31) {
      // Malayalam റ്റ is "tt" and ന്റ / ൻറ is "nt"
      const p1 = offs[i - 1], p2 = offs[i - 2];
      if (p1 === 0x4D && p2 === 0x31) { out = out.slice(0, -2) + 'ट्ट'; continue; }
      if ((p1 === 0x4D && p2 === 0x28) || p1 === 0x7B) { out += 'ट'; continue; }
    }
    out += String.fromCharCode(0x0900 + off);
  }
  return out;
}

// Telugu, Kannada, Malayalam and Tamil say the inherent vowel at the end of a word (సునీత Sunita); the others drop it.
const KEEP_FINAL_A = new Set(['te', 'kn', 'ml', 'ta']);

function devToLatin(word, keepFinalA = false) {
  const chars = [...word.normalize('NFC')];
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    let c = chars[i];
    if (CONS[c] !== undefined) {
      let base = CONS[c];
      if (chars[i + 1] === NUKTA_SIGN) { base = NUKTA[c] || base; i++; }
      out += base;
      const nx = chars[i + 1];
      if (nx === VIRAMA) { i++; continue; }
      if (MATRA[nx] !== undefined) { out += MATRA[nx]; i++; continue; }
      // inherent schwa; dropped at word end (except in the Dravidian scripts)
      const isEnd = nx === undefined || !/[\u0900-\u097F]/.test(nx);
      if (!isEnd || keepFinalA) out += 'a';
    } else if (VOW[c] !== undefined) out += VOW[c];
    else if (MATRA[c] !== undefined) out += MATRA[c]; // a vowel sign on a vowel carrier (Gurmukhi ੲ ੳ)
    else if (c === 'ं' || c === 'ँ') out += 'n';
    else if (c === 'ः' || c === 'ऽ' || c === VIRAMA || c === NUKTA_SIGN || c === '\u200C') continue;
    else if (DEV_DIGITS.includes(c)) out += String(DEV_DIGITS.indexOf(c));
    else out += c.toLowerCase();
  }
  return out;
}

/** Rough Latin for a word in any Indic script ("রমেশ" -> "ramesh"); Latin is lowercased. */
export function translit(word) {
  const w = String(word ?? '');
  if (!hasIndic(w)) return w.toLowerCase();
  const sc = indicScript(w);
  return devToLatin(sc ? toDevanagari(w) : w, KEEP_FINAL_A.has(sc));
}

// Phonetic key: keeps vowels, smooths common spelling variation. Script-neutral, for matching names.
export function nameKey(word) {
  let s = translit(word).toLowerCase().replace(/[^a-z0-9]/g, '');
  s = s.replace(/chh/g, 'ch').replace(/ph/g, 'f').replace(/zh/g, 'l').replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k')
       .replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/aa/g, 'a').replace(/ou/g, 'au')
       .replace(/([a-z])\1+/g, '$1');
  return s;
}

// Looser key for word lists: also drops 'a' sitting between two consonants (schwa noise: उनतीस -> unatis vs untis).
// A word in one of the other Indic scripts is keyed in its own script instead ("ta:" + its Devanagari mapping, with
// nukta, nasal marks and a final virama evened out; vowel length stays, it tells பாட்டில் "bottle" from பாட்டீல் "Patil"). So it never collides with a Hindi or Latin word that sounds alike
// (টাকা "money" vs टाका "put"), and words of one language stay apart even when their Latin would merge
// (চব্বিশ 24 / ছাব্বিশ 26, Odia ନଅ 9 / ନା "no").
export function looseKey(word) {
  const sc = indicScript(word);
  return sc ? sc + ':' + nativeKey(word) : nameKey(word).replace(/(?<=[^aeiou])a(?=[^aeiou])/g, '');
}
function nativeKey(word) {
  const d = toDevanagari(String(word).toLowerCase()).normalize('NFC').replace(/[\u093C\u200C]/g, '');
  return d.replace(/\u0901/g, '\u0902').replace(/\u0929/g, '\u0928').replace(/\u094D$/, '');
}

export function similarity(a, b) {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - d[m][n] / Math.max(m, n);
}
