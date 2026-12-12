// Turns a spoken or typed sentence into a command. Entries and balance questions go to parser.js;
// this file adds customer numbers, registration, open, remind, undo, periods, dues and help.
import { tokenize, parseUtterance, detectLang, nativeStem } from './parser.js';
import { looseKey, translit, hasIndic, indicScript } from './translit.js';
import { lookupNumberWord, combine } from './numbers.js';
import * as L from './lexicon.js';
import { byNumber, MAX_NO } from './ledger.js';

const ks = (arr) => new Set(arr.map(looseKey));
const N = L.native; // the same command words in Bengali, Tamil, Telugu, Gujarati, Kannada, Odia, Malayalam, Punjabi
export const W = {
  newW: ks(['naya', 'nayi', 'naye', 'new', 'नया', 'नई', 'नए', 'नवीन', 'navin', 'naveen', 'नवा', 'nava', 'navi', 'नवी'].concat(N('newW'))),
  cust: ks(['grahak', 'ग्राहक', 'customer', 'कस्टमर', 'costumer', 'gharak', 'graahak'].concat(N('cust'))),
  reg: ks(['register', 'रजिस्टर', 'registration', 'रजिस्ट्रेशन', 'नोंदणी', 'nondani', 'nondni'].concat(N('reg'))),
  numRef: ks(['number', 'nambar', 'numbar', 'नंबर', 'नम्बर', 'no', 'क्रमांक', 'kramank', 'num'].concat(N('numRef'))),
  phone: ks(['phone', 'fon', 'फोन', 'फ़ोन', 'mobile', 'मोबाइल', 'मोबाईल', 'contact', 'कॉन्टैक्ट', 'number', 'nambar', 'नंबर', 'नम्बर', 'no', 'क्रमांक'].concat(N('phone'))),
  undo: ks(['undo', 'अनडू', 'hatao', 'हटाओ', 'hata', 'हटा', 'mitao', 'मिटाओ', 'mita', 'pusa', 'पुसा', 'delete', 'डिलीट', 'kaato', 'काटो', 'khoda', 'खोडा', 'remove'].concat(N('undo'))),
  remind: ks(['yaad', 'याद', 'reminder', 'रिमाइंडर', 'remind', 'आठवण', 'aathvan', 'athvan', 'athavan', 'aathavan', 'tagada', 'तगादा', 'message', 'मैसेज', 'मेसेज', 'whatsapp', 'व्हाट्सएप', 'व्हॉट्सॲप', 'sandesh', 'संदेश'].concat(N('remind'))),
  open: ks(['khol', 'kholo', 'खोलो', 'खोल', 'open', 'dikhao', 'दिखाओ', 'dikha', 'दिखा', 'show', 'उघडा', 'ughda', 'dakhva', 'दाखवा', 'dakhav', 'details'].concat(N('open'))),
  week: ks(['hafta', 'hafte', 'हफ्ता', 'हफ्ते', 'हफ़्ता', 'हफ़्ते', 'सप्ताह', 'saptah', 'week', 'aathavda', 'aathvada', 'आठवडा', 'आठवड्याचा', 'आठवड्यात', 'आठवड्याचे', 'aathvadyacha', 'weekly'].concat(N('week'))),
  month: ks(['mahina', 'mahine', 'महीना', 'महीने', 'महिना', 'महिन्याचा', 'महिन्यात', 'महिन्याचे', 'month', 'monthly', 'maas', 'मास'].concat(N('month'))),
  cal: ks(['calendar', 'कैलेंडर', 'कॅलेंडर', 'calender'].concat(N('cal'))),
  today: ks(['aaj', 'आज', 'today', 'आजचा', 'आजचे', 'आजची', 'आजच्या', 'aajcha', 'aajche', 'aajchi', 'aajchya'].concat(N('today'))),
  // Closing the day: a closing word ("band", "khatam", "संपला", "close", "end") said about the day, the shop or the
  // day's hisaab. "band karo" alone, or "Ramesh ka hisaab band karo", is not a day end.
  close: ks(['band', 'bandh', 'बंद', 'बन्द', 'khatam', 'khatm', 'khattam', 'ख़त्म', 'खत्म', 'खतम', 'ख़तम', 'samapt', 'समाप्त', 'sampla', 'sampli', 'sample',
    'संपला', 'संपली', 'संपले', 'संपवा', 'sampva', 'close', 'closed', 'closing', 'end', 'ended', 'over', 'finish', 'finished'].concat(N('close'))),
  day: ks(['din', 'दिन', 'दिवस', 'divas', 'diwas', 'day', 'dukaan', 'dukan', 'dukhan', 'दुकान', 'shop', 'store', 'galla', 'gallaa', 'गल्ला'].concat(N('day'))),
  hisaab: ks(['hisaab', 'hisab', 'हिसाब', 'हिशोब', 'hishob', 'hisheb', 'हिशेब'].concat(N('hisaab'))),
  all: ks(['sab', 'sabka', 'sabhi', 'sabke', 'सब', 'सबका', 'सबके', 'सभी', 'total', 'kul', 'कुल', 'एकूण', 'ekun', 'sagle', 'सगळे', 'सगळ्यांचे', 'all', 'everyone', 'dues', 'kis', 'किस'].concat(N('all'))),
  home: ks(['home', 'होम', 'dashboard', 'डैशबोर्ड', 'डॅशबोर्ड']),
  help: ks(['help', 'madad', 'मदद', 'मदत', 'madat', 'हेल्प'].concat(N('help'))),
  poss: ks(['ko', 'को', 'ka', 'का', 'ki', 'की', 'ke', 'के', 'la', 'ला', 'ne', 'ने', 'che', 'चे', 'cha', 'चा', 'chi', 'ची', 'chya', 'च्या', 'yanche', 'यांचे', 'kade', 'कडे', 'wale', 'वाले', 'vale', 'वाला', 'wala', 'nu'].concat(N('poss'))),
  kaOnly: ks(['ka', 'का', 'ki', 'की', 'ke', 'के', 'cha', 'चा', 'che', 'चे', 'chi', 'ची', 'chya', 'च्या'].concat(N('kaOnly'))),
  query: ks([...L.QUERY_WORDS, 'baaki', 'baki', 'बाकी', 'hisaab', 'hisab', 'हिसाब', 'हिशोब', 'hishob', ...N('due'), ...N('hisaab')]),
  ord: ks(N('ord')), // "7ஆம் நம்பர்", "7వ నంబర్": an ordinal ending between the number and the word for number
  verbs: ks(['dilao', 'dila', 'दिलाओ', 'दिला', 'bhejo', 'bhej', 'भेजो', 'भेज', 'pathva', 'पाठवा', 'karo', 'kara', 'करो', 'करा', 'kar', 'कर', 'banao', 'बनाओ', 'bana', 'jodo', 'जोड़ो', 'add', 'naam', 'नाम', 'नाव', 'naav', 'name', 'hai', 'है', 'aahe', 'आहे', 'khata', 'खाता', 'khate', 'खाते', 'account', 'ledger', 'please', 'zara', 'ज़रा', 'jara', 'bhai', 'ji'].concat(N('verbs'))),
};
const STOPK = ks(L.STOP), HONK = ks(L.HONORIFICS), CREDK = ks(L.CREDIT_WORDS), PAYK = ks(L.PAYMENT_WORDS);
// rupees, units and goods are never part of a new customer's name ("naya grahak Raju 300 rupaye", "সুরেশকে 300 টাকা")
const GOODSK = ks([...L.CURRENCY_STRICT, ...Object.values(L.UNITS).flat(), ...Object.values(L.ITEMS).flatMap((i) => i.w)]);
// keys may hold, per token, the key and the key of the word without its case ending ("সপ্তাহের" -> "সপ্তাহ")
const has = (keys, set) => keys.some((k) => (Array.isArray(k) ? k.some((x) => set.has(x)) : set.has(k)));
const formsOf = (t) => { const st = indicScript(t) ? nativeStem(t) : t; return st !== t ? [looseKey(t), looseKey(st)] : [looseKey(t)]; };
const isIn = (set, t) => t !== undefined && formsOf(t).some((k) => set.has(k));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

let CMD_ALL = null;
const num = (t) => {
  CMD_ALL ||= new Set([W.undo, W.remind, W.open, W.week, W.month, W.cal, W.home, W.help, W.numRef, W.cust].flatMap((s) => [...s]));
  return CMD_ALL.has(looseKey(t)) ? null : lookupNumberWord(t);
};
function numberGroups(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const n = num(tokens[i]);
    if (!n) continue;
    const start = i, parts = [];
    while (i < tokens.length && num(tokens[i])) { parts.push(num(tokens[i])); i++; }
    out.push({ start, end: i - 1, value: combine(parts) }); i--;
  }
  return out;
}

// "customer 7", "7 number", "42 ko 200 udhaar", "7 ka balance" -> { no, span: Set of token indexes }
export function findNumberRef(tokens) {
  const keys = tokens.map(looseKey);
  const groups = numberGroups(tokens).filter((g) => Number.isInteger(g.value) && g.value >= 1 && g.value <= MAX_NO);
  for (const g of groups) {
      let j = g.start - 1, trig = [];
    while (j >= 0 && (isIn(W.cust, tokens[j]) || isIn(W.numRef, tokens[j]))) trig.push(j--);
    if (trig.length) return { no: g.value, span: new Set([...trig, ...range(g.start, g.end)]) };
    // "7 number", "saat number wale ko", "7ஆம் நம்பர்", "7 নম্বরের"
    const e = W.ord.has(keys[g.end + 1]) ? g.end + 2 : g.end + 1;
    if (isIn(W.numRef, tokens[e])) return { no: g.value, span: new Set([...range(g.start, e)]) };
  }
  const g = groups.find((x) => x.start === 0);
  if (g) {
    const nk = keys[g.end + 1];
    const rest = keys.slice(g.end + 2);
    const laterAmount = numberGroups(tokens.slice(g.end + 2)).length > 0;
    const asks = has(rest, W.query) || has(rest, W.remind) || has(rest, W.open);
    if (nk && W.poss.has(nk) && (asks || (laterAmount && !W.kaOnly.has(nk)))) return { no: g.value, span: new Set(range(g.start, g.end)) };
  }
  return null;
}
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

function nameFrom(tokens) {
  const keep = tokens.filter((t) => {
    const k = looseKey(t);
    return !/\d/.test(t) && !lookupNumberWord(t) && ![W.newW, W.cust, W.reg, W.phone, W.verbs, W.poss, STOPK, HONK, CREDK, PAYK, GOODSK].some((s) => s.has(k));
  }).slice(0, 3);
  if (!keep.length) return null;
  // a name in an Indic script is kept as said (nameDev) and romanized for name; a case ending comes off (সুরেশকে -> সুরেশ)
  const words = keep.map((t) => (indicScript(t) ? nativeStem(t) : t));
  const dev = words.some(hasIndic);
  const name = words.map((t) => cap(hasIndic(t) ? translit(t) : t)).join(' ');
  return { name, nameDev: dev ? words.join(' ') : null };
}

function parseRegister(raw, tokens, lang) {
  const digitIdx = [], digits = tokens.filter((t, i) => /^\d+$/.test(t) && digitIdx.push(i)).join('');
  const isPhone = digits.length >= 10;
  const phone = isPhone ? digits.replace(/^(91|0)(?=\d{10}$)/, '').slice(-10) : '';
  const nameToks = tokens.filter((t, i) => !(isPhone && digitIdx.includes(i)));
  const n = nameFrom(nameToks);
  const out = { intent: 'register', raw, lang, name: n?.name || null, nameDev: n?.nameDev || null, phone };
  if (!isPhone) {
    const keys = tokens.map(looseKey);
    const rest = tokens.filter((t, i) => ![W.newW, W.cust, W.reg].some((s) => s.has(keys[i]))).join(' ');
    const p = parseUtterance(rest, [], { lang });
    if (p.intent === 'entry' && p.amount != null) out.entry = { type: p.type, amount: p.amount, items: p.items, raw };
  }
  return out;
}

// intents: confirm, cancel, register, entry, balance, open, remind, undo, period, close, calendar, dues, home, help, notfound, unknown
export function interpret(text, customers = [], opts = {}) {
  const raw = String(text || '').trim();
  const tokens = tokenize(raw);
  const keys = tokens.map(looseKey), forms = tokens.map(formsOf);
  const lang = detectLang(raw, tokens, opts.uiLang || 'hi');
  const base = { raw, lang };
  if (!tokens.length) return { ...base, intent: 'unknown' };

  if (tokens.length <= 3) {
    const q = parseUtterance(raw, [], { lang });
    if (q.intent === 'confirm' || q.intent === 'cancel') return { ...base, intent: q.intent };
  }
  // Registration: "naya grahak Ramesh phone 98...", "new customer Suresh", "register Suresh"
  if ((has(forms, W.newW) && has(forms, W.cust)) || has(forms, W.reg) || (keys.includes(looseKey('add')) && has(forms, W.cust)))
    return parseRegister(raw, tokens, lang);

  // just a number: open that customer ("7", "सात")
  const only = numberGroups(tokens);
  if (only.length === 1 && only[0].start === 0 && only[0].end === tokens.length - 1 && Number.isInteger(only[0].value) && only[0].value <= MAX_NO) {
    const c = byNumber(customers, only[0].value);
    return c ? { ...base, intent: 'open', customer: c } : { ...base, intent: 'notfound', no: only[0].value };
  }
  const ref = findNumberRef(tokens);
  let refCustomer = null;
  if (ref) { refCustomer = byNumber(customers, ref.no); if (!refCustomer) return { ...base, intent: 'notfound', no: ref.no }; }
  const restTokens = ref ? tokens.filter((_, i) => !ref.span.has(i)) : tokens;
  const restKeys = restTokens.map(looseKey), restForms = restTokens.map(formsOf);
  const nums = numberGroups(restTokens).filter((g) => !(g.end === restTokens.length - 1 && ['do', 'दो'].includes(restKeys[g.end]) && g.start === g.end));
  const hasAmount = nums.length > 0;

  // customer by name, ignoring command words
  const resolve = () => {
    if (refCustomer) return { customer: refCustomer };
    const cmdSets = [W.undo, W.remind, W.open, W.week, W.month, W.cal, W.today, W.all, W.home, W.help, W.query, W.verbs];
    const clean = restTokens.filter((t, i) => !cmdSets.some((s) => restForms[i].some((k) => s.has(k)))).join(' ');
    const p = parseUtterance(clean, customers, { lang });
    if (p.customer && !p.customer.isNew) return { customer: customers.find((c) => c.id === p.customer.id) };
    const n = nameFrom(tokenize(clean));
    return { customer: null, guessName: n?.name || null, guessDev: n?.nameDev || null };
  };

  // Day end: a closing word about the day, the shop or the hisaab, with no amount and no customer in it.
  // A lone "do"/"दो" is the verb ("band kar do"), not the number two.
  if (!refCustomer && has(restForms, W.close) && (has(restForms, W.day) || has(restForms, W.today) || has(restForms, W.hisaab))
    && !has(restForms, W.week) && !has(restForms, W.month) && !nums.some((g) => !(g.start === g.end && restKeys[g.start] === 'do'))) {
    const words = [W.close, W.day, W.today, W.hisaab, W.query, W.verbs, W.poss, STOPK, HONK];
    const left = restTokens.filter((_, i) => !words.some((s) => restForms[i].some((k) => s.has(k))));
    const p = left.length ? parseUtterance(left.join(' '), customers, { lang }) : null;
    if (!(p?.customer && !p.customer.isNew)) return { ...base, intent: 'close' };
  }
  if (has(restForms, W.undo) && !hasAmount) return { ...base, intent: 'undo' };
  if (has(restForms, W.remind) && !hasAmount) return { ...base, intent: 'remind', ...resolve() };
  if (has(restForms, W.week) && !hasAmount) return { ...base, intent: 'period', period: 'week' };
  if (has(restForms, W.month) && !hasAmount) return { ...base, intent: 'period', period: 'month' };
  if (has(restForms, W.cal) && !hasAmount) return { ...base, intent: 'calendar' };
  if (has(restForms, W.home) && !hasAmount) return { ...base, intent: 'home' };
  if (has(restForms, W.help) && !hasAmount) return { ...base, intent: 'help' };
  if (!refCustomer && has(restForms, W.today) && !hasAmount) {
    const r = resolve();
    if (!r.customer) return { ...base, intent: 'period', period: 'today' };
  }
  if (!refCustomer && has(restForms, W.all) && (has(restForms, W.query) || has(restForms, CREDK)) && !hasAmount) return { ...base, intent: 'dues' };
  if (has(restForms, W.open) && !hasAmount) return { ...base, intent: 'open', ...resolve() };

  // entries and balance questions go through the original parser
  const p = parseUtterance(restTokens.join(' '), refCustomer ? [] : customers, { lang });
  if (refCustomer) p.customer = { id: refCustomer.id, name: refCustomer.name, score: 1, isNew: false };
  if (p.missing) p.missing = p.missing.filter((m) => !(m === 'customer' && p.customer));
  const customer = p.customer && !p.customer.isNew ? customers.find((c) => c.id === p.customer.id) : null;
  const guessName = p.customer?.isNew ? p.customer.name : null;
  if (p.intent === 'balance') return { ...base, intent: 'balance', customer, guessName };
  if (p.intent === 'today') return { ...base, intent: 'period', period: 'today' };
  const dir = p.dir ? { dir: p.dir } : {}; // receiver / giver from a case ending on the name (see parser)
  if (p.intent === 'entry') return { ...base, intent: 'entry', customer, guessName, guessDev: guessName && hasIndic(guessName) ? guessName : null, type: p.type, amount: p.amount, items: p.items, missing: p.missing, ...dir };
  // a bare name or number: open that customer
  if (customer && !hasAmount) return { ...base, intent: 'open', customer, ...dir };
  return { ...base, intent: 'unknown', customer, guessName };
}
