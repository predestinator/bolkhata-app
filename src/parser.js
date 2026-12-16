// Rule-based parser for spoken kirana ledger sentences. No network, no keys.
import { nameKey, looseKey, translit, hasDevanagari, hasIndic, indicScript, devDigitsToAscii, similarity } from './translit.js';
import { lookupNumberWord, softNumber, combine } from './numbers.js';
import { scriptLang } from './langs.js';
import * as L from './lexicon.js';

const keySet = (arr) => new Set(arr.map(looseKey));
const S = {
  currency: keySet(L.CURRENCY), currencyStrict: keySet(L.CURRENCY_STRICT), credit: keySet(L.CREDIT_WORDS),
  payment: keySet(L.PAYMENT_WORDS), gave: keySet(L.GAVE_WORDS), query: keySet(L.QUERY_WORDS), today: keySet(L.TODAY_WORDS),
  confirm: keySet(L.CONFIRM_WORDS), cancel: keySet(L.CANCEL_WORDS), honor: keySet(L.HONORIFICS), verbDo: keySet(L.VERBS_BEFORE_DO),
  stop: keySet(L.STOP), toWords: keySet(['ko', 'को', 'la', 'ला', 'to', ...L.native('to')]),
};
// Telugu వెయ్యి / వేయి is both "1000" and "put (it down)": at the end of a sentence that already has a number it is the verb.
const TAIL_VERB = keySet(['వెయ్యి', 'వేయి']);
// Case endings fused onto a name in the eight languages, longest first: [ending, 'to' | 'by' | null].
// 'to' marks the receiver (রমেশকে, ரமேஷுக்கு, રમેશને), 'by' the giver (Gujarati ઇમરાને, Punjabi ਰਮੇਸ਼ਨੇ).
const NATIVE_SUFFIX = Object.fromEntries(L.NATIVE_LANGS.map((l) => {
  const list = [...L.nativeOf(l, 'dative').map((x) => [x, 'to']), ...L.nativeOf(l, 'ergative').map((x) => [x, 'by']), ...L.nativeOf(l, 'suffix').map((x) => [x, null])];
  return [l, list.sort((a, b) => b[0].length - a[0].length)];
}));
const UNIT_OF = new Map(); for (const [u, ws] of Object.entries(L.UNITS)) ws.forEach((w) => UNIT_OF.set(looseKey(w), u));
const ITEM_OF = new Map(); for (const [k, v] of Object.entries(L.ITEMS)) v.w.forEach((w) => ITEM_OF.set(looseKey(w), k));
const DAL_VERB_NEXT = keySet(['do', 'de', 'dena', 'diya', 'dijiye', 'दो', 'दे', 'देना', 'दिया', 'दीजिए']);
const MARATHI_SUFFIX = ['ला', 'चे', 'ची', 'चा', 'च्या', 'ने', 'कडे', 'ना', 'नी', 'चं', 'ं', 'भाऊ', 'जी', 'ताई', 'ताईंचे', 'काका', 'भाई', 'दादा', 'भाऊंचे', 'जींचे'];
const LATIN_SUFFIX = ['la', 'che', 'chi', 'cha', 'chya', 'ne', 'kade', 'ko', 'ka', 'ki', 'ke', 'bhau', 'bhai', 'ji', 'tai', 'kaka', 'dada', 'bhaiya', 's'];

const MR_MARK = keySet(['आहे', 'किती', 'लिहा', 'लिही', 'दोन', 'शंभर', 'तांदूळ', 'साखर', 'पीठ', 'डाळ', 'झाले', 'दिले', 'भरले', 'मध्ये', 'नावे', 'टाका', 'सांगा', 'बाकी आहे', 'ahe', 'aahe', 'kiti', 'liha', 'lihi', 'don', 'shambhar', 'tandul', 'sakhar', 'madhye', 'taka', 'sanga', 'bharle', 'dile', 'kara', 'ani', 'आणि', 'नको', 'nako', 'हो', 'बरोबर', 'आजचा', 'आजचे', 'आजची', 'आजच्या', 'aajcha', 'दिवस', 'संपला', 'संपली', 'संपले', 'हिशोब', 'उद्या', 'वाजता', 'सकाळी', 'आठवण', 'विक्री', 'दाखव', 'दाखवा']);
const HI_MARK = keySet(['है', 'कितना', 'कितने', 'लिख', 'लिखो', 'में', 'दो', 'सौ', 'का', 'को', 'और', 'hai', 'kitna', 'kitne', 'likh', 'likho', 'mein', 'sau', 'ka', 'ko', 'aur', 'diye', 'dijiye', 'karo', 'haan', 'nahi', 'chawal', 'cheeni']);
const EN_MARK = keySet(['how', 'much', 'owe', 'owes', 'balance', 'write', 'give', 'add', 'paid', 'rice', 'sugar', 'rupees', 'yes', 'no', 'kg', 'credit', 'the', 'for', 'to']);

export function tokenize(text) {
  // native digits of every Indic script -> ASCII; a zero-width joiner is part of a letter (Malayalam, Bengali), so it goes
  let s = devDigitsToAscii(String(text || '')).replace(/\u200D/g, '').toLowerCase();
  s = s.replace(/(\d),(?=\d)/g, '$1').replace(/₹/g, ' ₹ ');
  s = s.replace(/[^\p{L}\p{M}\p{N}₹.]+/gu, ' ').replace(/(?<!\d)\.|\.(?!\d)/g, ' ');
  s = s.replace(/(\d)(?=[^\d.\s])/g, '$1 ').replace(/([^\d.\s])(?=\d)/g, '$1 ');
  return s.split(/\s+/).filter(Boolean);
}

/**
 * The speaker's language: the script decides for Bengali, Tamil, Telugu, Gujarati, Kannada, Odia, Malayalam and
 * Punjabi; Devanagari is Hindi or Marathi by its words; Latin is English, Hindi or Marathi by its words, else fallback.
 */
export function detectLang(text, tokens = tokenize(text), fallback = 'hi') {
  const sl = scriptLang(text);
  if (sl && sl !== 'hi' && sl !== 'en') return sl;
  let mr = 0, hi = 0, en = 0;
  for (const t of tokens) { const k = looseKey(t); if (MR_MARK.has(k)) mr++; if (HI_MARK.has(k)) hi++; if (EN_MARK.has(k)) en++; }
  if (hasDevanagari(text)) return mr > hi ? 'mr' : 'hi';
  if (mr > hi && mr >= en) return 'mr';
  if (hi > 0 && hi >= en) return 'hi';
  return en > 0 ? 'en' : fallback;
}

function classify(tokens) {
  return tokens.map((t, i) => {
    const k = looseKey(t), prev = tokens[i - 1], next = tokens[i + 1];
    const nk = next ? looseKey(next) : null;
    const next2 = tokens[i + 2];
    const numberish = (w) => !!w && (!!lookupNumberWord(w) || UNIT_OF.has(looseKey(w)) || ITEM_OF.has(looseKey(w)) || S.currencyStrict.has(looseKey(w)) || w === '₹');
    if (t === '₹' || S.currencyStrict.has(k)) return { t, k, cls: 'cur' };
    if (UNIT_OF.has(k)) return { t, k, cls: 'unit', unit: UNIT_OF.get(k) };
    if (softNumber(t) !== undefined && nk && UNIT_OF.has(nk)) return { t, k, cls: 'num', n: { kind: 'num', value: softNumber(t) } };
    if (ITEM_OF.has(k) && !(ITEM_OF.get(k) === 'dal' && nk && DAL_VERB_NEXT.has(nk) && !numberish(next2)) && !(ITEM_OF.get(k) === 'bread' && nk && UNIT_OF.has(nk)))
      return { t, k, cls: 'item', item: ITEM_OF.get(k) };
    if (k === 'do' || k === 'दो') {
      const pk = prev ? looseKey(prev) : null;
      if (!next || (pk && S.verbDo.has(pk) && !numberish(next)) || (nk && (S.stop.has(nk) || S.credit.has(nk) || S.payment.has(nk)) && !S.currency.has(nk))) return { t, k, cls: 'stop' };
    }
    if (TAIL_VERB.has(k) && !next && tokens.slice(0, i).some((w) => !!lookupNumberWord(w))) return { t, k, cls: 'stop' };
    const n = lookupNumberWord(t);
    if (n && !(S.stop.has(k) && k !== 'do')) return { t, k, cls: 'num', n };
    if (S.confirm.has(k) && tokens.length <= 3) return { t, k, cls: 'confirm' };
    if (S.cancel.has(k) && tokens.length <= 3) return { t, k, cls: 'cancel' };
    if (S.payment.has(k)) return { t, k, cls: 'pay' };
    if (S.gave.has(k)) return { t, k, cls: 'gave' };
    if (S.query.has(k)) return { t, k, cls: 'query' };
    if (S.today.has(k)) return { t, k, cls: 'today' };
    if (S.credit.has(k)) return { t, k, cls: 'credit' };
    if (S.honor.has(k)) return { t, k, cls: 'honor' };
    if (S.stop.has(k)) return { t, k, cls: 'stop' };
    if (S.currency.has(k)) return { t, k, cls: 'curSoft' };
    return { t, k, cls: 'word' };
  });
}

function customerKeys(c) {
  const parts = [c.name, c.nameDev, ...(c.aliases || [])].filter(Boolean);
  const first = new Set(), full = new Set();
  for (const p of parts) {
    const ws = p.split(/\s+/);
    first.add(nameKey(ws[0])); full.add(nameKey(ws.join('')));
    ws.slice(1).forEach((w) => first.add(nameKey(w) + '#last'));
  }
  return { first, full };
}

function stripSuffix(t) {
  const out = [t];
  for (const s of (hasDevanagari(t) ? MARATHI_SUFFIX : LATIN_SUFFIX)) if (t.length > s.length + 2 && t.endsWith(s)) out.push(t.slice(0, -s.length));
  return out;
}

// Tamil, Telugu, Kannada and Malayalam write a consonant-final name with a virama (ரமேஷ்); an ending that begins with a
// vowel sign replaces it (ரமேஷுக்கு), so taking the ending off puts the virama back.
const VIRAMA_AT = { ta: '\u0BCD', te: '\u0C4D', kn: '\u0CCD', ml: '\u0D4D' };
const isSign = (ch) => { const c = ch.charCodeAt(0) & 0x7F; return c >= 0x3E && c <= 0x4C; };
function unsuffix(t, s, sc) {
  const v = t.slice(0, -s.length);
  return VIRAMA_AT[sc] && isSign(s[0]) ? v + VIRAMA_AT[sc] : v;
}
/** A name token and the forms it may have under a case ending: [{ v, dir }]. Two endings deep for the eight languages. */
function variants(t) {
  const sc = indicScript(t);
  if (!sc) return stripSuffix(t).map((v) => ({ v, dir: null }));
  const out = [{ v: t, dir: null }], list = NATIVE_SUFFIX[sc] || [];
  for (const [s, dir] of list) {
    if (!(t.length > s.length + 2 && t.endsWith(s))) continue;
    const v = unsuffix(t, s, sc);
    out.push({ v, dir });
    for (const [s2] of list) if (v.length > s2.length + 2 && v.endsWith(s2)) out.push({ v: unsuffix(v, s2, sc), dir });
  }
  return out;
}
/** A name word and its forms without a case ending, as the customer matcher reads it (रमेशला -> रमेश, রমেশকে -> রমেশ). */
export function nameForms(t) { return variants(t).map((x) => x.v); }
/** The receiver ('to') or giver ('by') marked by the longest case ending on a word in one of the eight languages. */
export function fusedDir(t, strict = false) {
  for (const [s, dir] of NATIVE_SUFFIX[indicScript(t)] || []) {
    if (!dir || (strict && s.length < 2)) continue;
    if (t.length > s.length + 2 && t.endsWith(s)) return dir;
  }
  return null;
}
/** A word without its case ending (রমেশকে -> রমেশ); words not in the eight languages come back as they are. */
export function nativeStem(t) {
  const sc = indicScript(t);
  for (const [s] of NATIVE_SUFFIX[sc] || []) if (t.length > s.length + 2 && t.endsWith(s)) return unsuffix(t, s, sc);
  return t;
}
const dropA = (k) => k.replace(/(?<=[^aeiou])a(?=[^aeiou])/g, '');

export function matchCustomer(cands, customers) {
  // cands: [{t, i}] unclaimed word tokens in order.
  let best = null, second = 0;
  for (const c of customers) {
    const { first, full } = customerKeys(c);
    let score = 0, used = [], dir = null;
    cands.forEach((w, j) => {
      // Bengali, Odia and Gurmukhi spell names with inherent vowels Latin leaves out (ਲਕਸ਼ਮੀ "lakashami"): compare without them too.
      const nat = !!indicScript(w.t);
      const sim2 = (a, b) => (nat ? Math.max(similarity(a, b), similarity(dropA(a), dropA(b))) : similarity(a, b));
      for (const { v, dir: d } of variants(w.t)) {
        const k = nameKey(v);
        if (k.length < 2) continue;
        for (const f of first) {
          const isLast = f.endsWith('#last'), fk = f.replace('#last', '');
          const sim = sim2(k, fk) - (isLast ? 0.08 : 0);
          if (sim > score) { score = sim; used = [w.i]; dir = d; }
        }
        const nx = cands[j + 1];
        if (nx && nx.i === w.i + 1) for (const nv of (indicScript(nx.t) ? variants(nx.t) : [{ v: nx.t, dir: null }])) for (const fu of full) {
          const sim = similarity(k + nameKey(nv.v), fu) + 0.05;
          if (sim > score) { score = sim; used = [w.i, nx.i]; dir = nv.dir; }
        }
      }
    });
    if (!best || score > best.score) { second = best ? best.score : 0; best = { customer: c, score, used, dir }; }
    else if (score > second) second = score;
  }
  if (!best || best.score < 0.72) return null;
  return { ...best, raw: best.score, score: Math.min(1, best.score), ambiguous: best.score - second < 0.06 };
}

const cap = (s) => (hasIndic(s) ? s : s.charAt(0).toUpperCase() + s.slice(1));

export function parseUtterance(text, customers = [], opts = {}) {
  const raw = String(text || '').trim();
  const tokens = tokenize(raw);
  const lang = opts.lang || detectLang(raw, tokens, opts.fallbackLang || 'hi');
  const C = classify(tokens);
  const has = (cls) => C.some((c) => c.cls === cls);
  const base = { raw, lang, tokens };
  if (!tokens.length) return { ...base, intent: 'unknown' };

  if (C.every((c) => ['confirm', 'stop', 'honor'].includes(c.cls)) && has('confirm')) return { ...base, intent: 'confirm' };
  if (C.every((c) => ['cancel', 'stop', 'honor'].includes(c.cls)) && has('cancel')) return { ...base, intent: 'cancel' };

  // number groups
  const groups = [];
  for (let i = 0; i < C.length; i++) {
    if (C[i].cls !== 'num') continue;
    const start = i, parts = [];
    while (i < C.length && C[i].cls === 'num') { parts.push(C[i].n); i++; }
    const end = i - 1; i--;
    groups.push({ start, end, value: combine(parts) });
  }
  for (const g of groups) {
    const nx = C[g.end + 1], pv = C[g.start - 1];
    if (nx && nx.cls === 'unit') { g.role = 'qty'; g.unit = nx.unit; }
    else if (nx && nx.cls === 'item') { g.role = 'qty'; g.unit = 'pc'; }
    else if ((pv && pv.cls === 'cur') || (nx && (nx.cls === 'cur' || nx.cls === 'curSoft'))) g.role = 'amount';
  }
  // A number right after an item with a unit after it ("chawal do kilo") is a qty too: handled above. Items:
  const items = [];
  const claimed = new Set();
  C.forEach((c, i) => {
    if (c.cls !== 'item') return;
    let q = groups.find((g) => g.role === 'qty' && !claimed.has(g) && g.end < i && i - g.end <= 2);
    if (!q) q = groups.find((g) => g.role === 'qty' && !claimed.has(g) && g.start > i && g.start - i <= 1);
    if (q) claimed.add(q);
    const def = L.ITEMS[c.item];
    items.push({ key: c.item, name: def[lang] || def.hi, qty: q ? q.value : null, unit: q ? q.unit : null });
  });
  for (const g of groups) if (g.role === 'qty' && !claimed.has(g)) items.push({ key: 'saman', name: L.GOODS[lang] || L.GOODS.hi, qty: g.value, unit: g.unit });

  const amountGroups = groups.filter((g) => g.role === 'amount');
  const loose = groups.filter((g) => !g.role);
  let amount = null;
  if (amountGroups.length) amount = amountGroups[amountGroups.length - 1].value;
  else if (loose.length) amount = loose[loose.length - 1].value;

  // customer
  const words = C.map((c, i) => ({ ...c, i })).filter((c) => c.cls === 'word' || c.cls === 'curSoft');
  let customer = null;
  const m = matchCustomer(words, customers);
  // Receiver or giver marked by a case ending on the name (Bengali -কে, Tamil -க்கு, Gujarati -ને / -ે, ...).
  let dir = null;
  if (m) {
    customer = { id: m.customer.id, name: m.customer.name, score: +m.score.toFixed(2), ambiguous: m.ambiguous, isNew: false };
    dir = m.dir;
    const nx = C[Math.max(...m.used) + 1]; // the ending may sit on the surname: ரமேஷ் பாட்டீலுக்கு
    if (!dir && nx && nx.cls === 'word') dir = fusedDir(nx.t);
  } else {
    const w = words.filter((x) => x.cls === 'word');
    if (w.length) {
      const nameToks = [w[0]];
      if (w[1] && w[1].i === w[0].i + 1) nameToks.push(w[1]);
      const name = nameToks.map((x) => cap(indicScript(x.t) ? nativeStem(x.t) : stripSuffix(x.t).slice(-1)[0])).join(' ');
      customer = { id: null, name, score: 0, isNew: true };
      dir = fusedDir(nameToks[nameToks.length - 1].t);
    }
  }

  const isQuery = has('query') && !items.length && !(has('pay') || (has('gave') && amount != null));
  if (isQuery) {
    if (!customer || customer.isNew) {
      if (has('today')) return { ...base, intent: 'today' };
      return { ...base, intent: 'balance', customer: customer && !customer.isNew ? customer : null, missing: ['customer'] };
    }
    return { ...base, intent: 'balance', customer, missing: [] };
  }
  const dirOut = dir ? { dir } : {};

  let type = 'credit';
  const toSomeone = C.some((c) => S.toWords.has(c.k)) || dir === 'to';
  if (has('pay')) type = 'payment';
  else if (has('gave') && !items.length && !toSomeone && !has('credit')) type = 'payment';

  const missing = [];
  if (!customer) missing.push('customer');
  if (amount == null) missing.push('amount');
  if (!has('credit') && !has('pay') && !has('gave') && amount == null && !items.length) return { ...base, intent: 'unknown', customer, missing, ...dirOut };
  return { ...base, intent: 'entry', customer, items, amount, type, missing, ...dirOut, date: opts.now || new Date().toISOString() };
}

export { translit };
