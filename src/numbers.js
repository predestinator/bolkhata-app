// Hindi + Marathi number words (Devanagari, 1-100) and common romanized spellings.
import { looseKey } from './translit.js';

export const HI = 'एक दो तीन चार पांच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे'.split(' ');
export const MR = 'एक दोन तीन चार पाच सहा सात आठ नऊ दहा अकरा बारा तेरा चौदा पंधरा सोळा सतरा अठरा एकोणीस वीस एकवीस बावीस तेवीस चोवीस पंचवीस सव्वीस सत्तावीस अठ्ठावीस एकोणतीस तीस एकतीस बत्तीस तेहेतीस चौतीस पस्तीस छत्तीस सदतीस अडतीस एकोणचाळीस चाळीस एक्केचाळीस बेचाळीस त्रेचाळीस चव्वेचाळीस पंचेचाळीस सेहेचाळीस सत्तेचाळीस अठ्ठेचाळीस एकोणपन्नास पन्नास एक्कावन्न बावन्न त्रेपन्न चोपन्न पंचावन्न छप्पन्न सत्तावन्न अठ्ठावन्न एकोणसाठ साठ एकसष्ठ बासष्ठ त्रेसष्ठ चौसष्ठ पासष्ठ सहासष्ठ सदुसष्ठ अडुसष्ठ एकोणसत्तर सत्तर एक्काहत्तर बाहत्तर त्र्याहत्तर चौऱ्याहत्तर पंच्याहत्तर शहात्तर सत्याहत्तर अठ्ठ्याहत्तर एकोणऐंशी ऐंशी एक्याऐंशी ब्याऐंशी त्र्याऐंशी चौऱ्याऐंशी पंच्याऐंशी शहाऐंशी सत्त्याऐंशी अठ्ठ्याऐंशी एकोणनव्वद नव्वद एक्याण्णव ब्याण्णव त्र्याण्णव चौऱ्याण्णव पंच्याण्णव शहाण्णव सत्त्याण्णव अठ्ठ्याण्णव नव्व्याण्णव'.split(' ');

// Romanized spellings people actually type / STT emits in Latin.
const LATIN = {
  1: ['ek', 'one'], 2: ['do', 'don', 'doan'], 3: ['teen', 'tin'], 4: ['char', 'chaar'], 5: ['paanch', 'panch', 'pach', 'paach'],
  6: ['chhe', 'chhah', 'chah', 'saha', 'sahaa', 'chhey'], 7: ['saat', 'sat'], 8: ['aath', 'aat'], 9: ['nau', 'nav', 'nou'],
  10: ['das', 'dus', 'daha'], 11: ['gyarah', 'gyara', 'akra', 'akara'], 12: ['barah', 'bara', 'baara'], 13: ['terah', 'tera'],
  14: ['chaudah', 'chauda', 'chouda'], 15: ['pandrah', 'pandra', 'pandhra'], 16: ['solah', 'sola'], 17: ['satrah', 'satra'],
  18: ['atharah', 'athara', 'atthara', 'athra'], 19: ['unnis', 'unees', 'ekonis'], 20: ['bees', 'bis', 'vees', 'vis'],
  21: ['ikkis', 'ekvis'], 22: ['bais', 'baais', 'bavis'], 23: ['teis', 'tevis'], 24: ['chaubis', 'chobis', 'chovis'],
  25: ['pachchis', 'pachis', 'pachees', 'panchvis'], 30: ['tees', 'tis'], 35: ['paintis', 'pastis'], 40: ['chalis', 'chaalis', 'chaalees'],
  45: ['paintalis', 'panchechalis'], 50: ['pachas', 'pachaas', 'pannas'], 60: ['saath', 'sath'], 70: ['sattar', 'sattar'],
  75: ['pachhattar', 'pachattar', 'panchyahattar'], 80: ['assi', 'ainshi', 'aishi'], 90: ['nabbe', 'navvad'], 99: ['ninyanve'],
};
export const MULT = { 100: ['sau', 'so', 'sheh', 'शे', 'सौ', 'शंभर', 'shambhar', 'shembhar', 'hundred'], 1000: ['hazaar', 'hazar', 'hajar', 'hajaar', 'हजार', 'हज़ार', 'thousand'], 100000: ['lakh', 'laakh', 'लाख', 'lac'] };
// Whole-number fractions: dedh 1.5, dhai 2.5. Modifiers: saade +0.5, sava +0.25, paune -0.25.
const FRAC = { 1.5: ['dedh', 'derh', 'डेढ़', 'डेढ', 'दीड', 'did', 'deed'], 2.5: ['dhai', 'dhaai', 'ढाई', 'अडीच', 'adich', 'adheech'] };
const MOD = { 0.5: ['saade', 'sade', 'saadhe', 'साढ़े', 'साढे', 'साडे', 'sadhe'], 0.25: ['sava', 'savva', 'सवा', 'सव्वा'], '-0.25': ['paune', 'pone', 'पौने', 'पावणे', 'pavne'] };
// Only count as numbers right before a unit ("aadha kilo", "pav kilo").
export const SOFT = { 0.5: ['aadha', 'adha', 'aadhi', 'आधा', 'आधी', 'अर्धा', 'ardha', 'half'], 0.25: ['pav', 'paav', 'पाव', 'quarter'] };
const EN = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 11: 'eleven', 12: 'twelve', 15: 'fifteen', 20: 'twenty', 30: 'thirty', 40: 'forty', 50: 'fifty', 60: 'sixty', 70: 'seventy', 80: 'eighty', 90: 'ninety' };

const table = new Map();
const put = (w, v) => { const k = looseKey(w); if (k && !table.has(k)) table.set(k, v); };
// Latin first, so hand-picked spellings win over transliterated ones on collisions.
for (const [v, ws] of Object.entries(LATIN)) ws.forEach((w) => put(w, { kind: 'num', value: +v }));
for (const [v, w] of Object.entries(EN)) put(w, { kind: 'num', value: +v });
HI.forEach((w, i) => put(w, { kind: 'num', value: i + 1 }));
MR.forEach((w, i) => put(w, { kind: 'num', value: i + 1 }));
for (const [v, ws] of Object.entries(FRAC)) ws.forEach((w) => put(w, { kind: 'num', value: +v }));
for (const [v, ws] of Object.entries(MOD)) ws.forEach((w) => put(w, { kind: 'mod', value: +v }));
for (const [v, ws] of Object.entries(MULT)) ws.forEach((w) => put(w, { kind: 'mult', value: +v }));
const softTable = new Map();
for (const [v, ws] of Object.entries(SOFT)) ws.forEach((w) => softTable.set(looseKey(w), +v));

export function lookupNumberWord(token) {
  if (/^\d+(\.\d+)?$/.test(token)) return { kind: 'num', value: parseFloat(token) };
  const k = looseKey(token);
  if (table.has(k)) return table.get(k);
  // Marathi compounds: एकशे (100), दोनशे (200), दीडशे (150), ekshe ...
  if (k.length > 3 && k.endsWith('she')) {
    const pre = table.get(k.slice(0, -3)) || (/^\d+$/.test(token.slice(0, -2)) ? { kind: 'num', value: +token.slice(0, -2) } : null);
    if (pre && pre.kind === 'num') return { kind: 'num', value: pre.value * 100, compound: true };
  }
  return null;
}
export const softNumber = (token) => softTable.get(looseKey(token));

// Combine a run of number tokens: [ek, sau, bees] -> 120; [do, hazaar, paanch, sau] -> 2500; [saade, teen, sau] -> 350.
export function combine(parts) {
  let total = 0, cur = 0, mod = 0, seen = false;
  for (const p of parts) {
    if (p.kind === 'mod') { mod += p.value; continue; }
    if (p.kind === 'num') { cur += p.value + mod; mod = 0; seen = true; continue; }
    if (p.kind === 'mult') {
      cur = (cur || (1 + mod)) * p.value; mod = 0; seen = true;
      if (p.value >= 1000) { total += cur; cur = 0; }
    }
  }
  return seen ? Math.round((total + cur) * 100) / 100 : null;
}

export function numberTableSize() { return table.size; }
export function _table() { return table; }
