// Devanagari -> rough Latin, plus phonetic keys so "बीस", "bees" and "bis" all meet.
const CONS = {
  'क':'k','ख':'kh','ग':'g','घ':'gh','ङ':'n','च':'ch','छ':'chh','ज':'j','झ':'jh','ञ':'n',
  'ट':'t','ठ':'th','ड':'d','ढ':'dh','ण':'n','त':'t','थ':'th','द':'d','ध':'dh','न':'n',
  'प':'p','फ':'ph','ब':'b','भ':'bh','म':'m','य':'y','र':'r','ल':'l','ळ':'l','व':'v',
  'श':'sh','ष':'sh','स':'s','ह':'h','ऱ':'r','क़':'k','ख़':'kh','ग़':'g','ज़':'z','ड़':'r','ढ़':'rh','फ़':'f'
};
const NUKTA = { 'ड':'r', 'ढ':'rh', 'ज':'z', 'फ':'f', 'क':'k', 'ख':'kh', 'ग':'g' };
const VOW = { 'अ':'a','आ':'aa','इ':'i','ई':'ee','उ':'u','ऊ':'oo','ऋ':'ri','ए':'e','ऐ':'ai','ओ':'o','औ':'au','ऑ':'o','ॲ':'a','ऍ':'e' };
const MATRA = { 'ा':'aa','ि':'i','ी':'ee','ु':'u','ू':'oo','ृ':'ri','े':'e','ै':'ai','ो':'o','ौ':'au','ॉ':'o','ॅ':'e' };
const VIRAMA = '्', NUKTA_SIGN = '़';
const DEV_DIGITS = '०१२३४५६७८९';

export const hasDevanagari = (s) => /[\u0900-\u097F]/.test(s);

export function devDigitsToAscii(s) {
  return s.replace(/[०-९]/g, (d) => String(DEV_DIGITS.indexOf(d)));
}

export function translit(word) {
  if (!hasDevanagari(word)) return word.toLowerCase();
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
      // inherent schwa; dropped at word end
      const isEnd = nx === undefined || !/[\u0900-\u097F]/.test(nx);
      if (!isEnd) out += 'a';
    } else if (VOW[c] !== undefined) out += VOW[c];
    else if (c === 'ं' || c === 'ँ') out += 'n';
    else if (c === 'ः' || c === 'ऽ') continue;
    else if (DEV_DIGITS.includes(c)) out += String(DEV_DIGITS.indexOf(c));
    else out += c.toLowerCase();
  }
  return out;
}

// Phonetic key: keeps vowels, smooths common spelling variation.
export function nameKey(word) {
  let s = translit(word).toLowerCase().replace(/[^a-z0-9]/g, '');
  s = s.replace(/chh/g, 'ch').replace(/ph/g, 'f').replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k')
       .replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/aa/g, 'a').replace(/ou/g, 'au')
       .replace(/([a-z])\1+/g, '$1');
  return s;
}

// Looser key: also drops 'a' sitting between two consonants (schwa noise: उनतीस -> unatis vs untis).
export function looseKey(word) {
  return nameKey(word).replace(/(?<=[^aeiou])a(?=[^aeiou])/g, '');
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
