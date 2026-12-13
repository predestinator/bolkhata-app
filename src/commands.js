// Turns a spoken or typed sentence into a command. Entries and balance questions go to parser.js;
// this file adds customer numbers, registration, open, remind, undo, periods, dues and help.
import { tokenize, parseUtterance, detectLang, nativeStem, matchCustomer } from './parser.js';
import { looseKey, translit, hasIndic, indicScript } from './translit.js';
import { lookupNumberWord, combine } from './numbers.js';
import * as L from './lexicon.js';
import { byNumber, MAX_NO } from './ledger.js';
import { readOrder, orderTotal } from './menu.js';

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
// A name match a tap may settle: another customer almost as close, or only a loose likeness.
const unsure = (m) => !!m.ambiguous || m.score < 0.8;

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
// (and order and question, see interpret below). meta (internal) learns whether the customer was a close call, for a hint to settle.
function read(text, customers = [], opts = {}, meta = {}) {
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
    if (p.customer && !p.customer.isNew) { if (unsure(p.customer)) meta.ambiguous = true; return { customer: customers.find((c) => c.id === p.customer.id) }; }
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
  else if (p.customer && !p.customer.isNew && unsure(p.customer)) meta.ambiguous = true;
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

// ---------------------------------------------------------------- orders and hints

// Restaurant orders: with business 'restaurant' and a menu, menu items heard make the sentence an order
//   -> { intent: 'order', lines: [{ itemId, qty, price }], vague, done, table, total, status: 'open' | 'paid' | 'khata', customer, guessName, missing }
// The words the order did not use are read as usual, for the customer ("Ramesh ke khate mein do chai") and for
// "udhaar / khata" (status 'khata') or "paid / jama" (status 'paid'). A sentence that is clearly something else
// (register, remind, undo, a period, day end, dues, a customer's balance) stays that.
const NOT_ORDER = new Set(['register', 'remind', 'undo', 'period', 'close', 'calendar', 'dues', 'home', 'help', 'notfound']);
const priceOf = (menu, id) => { const it = menu.find((x) => x && x.id === id); return it ? Number(it.price) || 0 : 0; };

function readWithOrder(raw, customers, opts, menu, meta) {
  const tokens = tokenize(raw);
  const lang = detectLang(raw, tokens, opts.uiLang || 'hi');
  const o = readOrder(raw, menu, { lang });
  if (!(o.lines.length || o.vague.length || o.table != null || o.done)) return read(raw, customers, opts, meta);
  const left = tokens.filter((_, i) => !o.used.has(i));
  const rest = read(left.join(' '), customers, opts, meta);
  const elsewise = NOT_ORDER.has(rest.intent) || (rest.intent === 'balance' && rest.customer)
    || ((rest.intent === 'confirm' || rest.intent === 'cancel') && !o.lines.length && !o.vague.length && !(o.done && rest.intent === 'cancel'));
  if (elsewise) {
    const r = read(tokens.filter((_, i) => !o.tableSpan.has(i)).join(' '), customers, opts, meta);
    return { ...r, raw };
  }
  const keys = left.map(looseKey);
  meta.explicitCredit = keys.some((k) => CREDK.has(k));
  meta.explicitPay = keys.some((k) => PAYK.has(k));
  meta.order = o;
  const lines = o.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, price: priceOf(menu, l.itemId) }));
  const customer = rest.customer || null;
  const status = meta.explicitPay ? 'paid' : meta.explicitCredit ? 'khata' : 'open';
  return {
    raw, lang, intent: 'order', customer, guessName: customer ? null : rest.guessName || null,
    lines, vague: o.vague, done: o.done, table: o.table, total: orderTotal(lines, menu), status,
    missing: status === 'khata' && !customer ? ['customer'] : [],
  };
}

// ---------------------------------------------------------------- questions

// A sentence that asks (a question word in any of the 11 languages, or a "?") and that no command answers becomes
// { intent: 'question', text } for the AI (src/ask.js). The commands keep winning where they fit: a customer's balance,
// period totals, dues, remind, undo, open, day end, register, an entry with an amount and a deal word, an order with
// quantities. What turns into a question:
//   unknown                    "GST kya hai?", "what should I stock for Diwali?"
//   entry without an amount    with a question word: "kya kal doodh mangwana chahiye?", "chawal kitne ka hai?"
//   entry with an amount       with who / when / why / where / which, or a question word and no deal word
//   balance                    no known customer and no due / balance word ("dukaan ka kiraya kitna hai?"), or a who
//                              word ("who owes the most?"); with a known customer, only when a period is named too
//                              ("aaj Ramesh ne kitna diya?": the balance would answer something else)
//   week / month               a known customer named ("Ramesh ne is mahine kitna diya?": the totals are the shop's)
//   open (a name alone)        with a question word ("Ramesh kab aaya tha?"); "kholo / dikhao" stays open
//   order                      a question word and dishes with no quantity said ("paneer tikka kitne ka hai?")
const QASKK = ks(L.QUESTION_WORDS), QWHOK = ks(L.QUESTION_WHO), QLEADK = ks(L.QUESTION_LEAD), BALK = ks(L.BALANCE_WORDS), GAVEK = ks(L.GAVE_WORDS);
const STAYS = new Set(['confirm', 'cancel', 'register', 'notfound', 'close', 'undo', 'remind', 'calendar', 'home', 'help', 'dues', 'question']);
const PERIOD_SETS = [W.today, W.week, W.month];

/** A known customer named in the sentence, by number or by name, command words aside. */
function namedCustomer(tokens, customers, lang) {
  if (!customers.length) return null;
  const ref = findNumberRef(tokens);
  if (ref) return byNumber(customers, ref.no);
  const cmdSets = [W.undo, W.remind, W.open, W.week, W.month, W.cal, W.today, W.all, W.home, W.help, W.query, W.verbs, QASKK];
  const clean = tokens.filter((t) => !cmdSets.some((s) => isIn(s, t))).join(' ');
  const p = clean ? parseUtterance(clean, customers, { lang }) : null;
  return p?.customer && !p.customer.isNew ? customers.find((c) => c.id === p.customer.id) || null : null;
}

/** Whether a command reading r of a sentence that asks is better sent to the AI. */
function isQuestion(r, raw, customers, meta) {
  if (STAYS.has(r.intent)) return false;
  const tokens = tokenize(raw);
  if (tokens.length < 2) return false; // "kya?" alone: not heard, not a question to answer
  const forms = tokens.map(formsOf);
  const any = (set) => forms.some((f) => f.some((k) => set.has(k)));
  const who = any(QWHOK);
  const word = who || any(QASKK) || forms[0].some((k) => QLEADK.has(k));
  if (!word && !/[?？]/.test(raw)) return false;
  switch (r.intent) {
    case 'unknown': return true;
    case 'entry': { // a "?" alone leaves an entry an entry: recognizers add one to commands too
      if (who) return true;
      const deal = forms.some((f) => f.some((k) => CREDK.has(k) || PAYK.has(k) || GAVEK.has(k)));
      return word && (r.amount == null || !deal);
    }
    case 'balance':
      if (r.customer) return PERIOD_SETS.some(any);
      return who || !any(BALK);
    case 'period':
      return r.period !== 'today' && !!namedCustomer(tokens, customers, r.lang);
    case 'open':
      return word && !any(W.open);
    case 'order':
      return word && r.lines.length > 0 && r.table == null && !r.done && !(meta.order?.lines || []).some((l) => l.said);
    default: return false;
  }
}

// What the owner tapped that makes the sentence a command again: a kind, an amount, goods. A face alone keeps the question.
const commandHint = (h) => HINT_KINDS.has(h.kind) || Number(h.amount) > 0 || (Array.isArray(h.items) && h.items.some((x) => x && x.id != null));

/**
 * A sentence -> a command. opts: { uiLang, hints?, menu?, business? }.
 * hints = what the owner tapped while speaking: { customerId?, kind?, amount?, items?: [{ id, qty }] }. A hint fills a
 * slot the words left empty or settles a close call; it never overrides an explicit, unambiguous word. Slots a hint
 * filled are listed in result.hinted.
 * A question no command answers is { raw, lang, intent: 'question', text } (see above); a tapped kind, amount or goods
 * that fit the sentence make it the command instead.
 */
export function interpret(text, customers = [], opts = {}) {
  const raw = String(text || '').trim();
  const menu = opts.business === 'restaurant' && Array.isArray(opts.menu) && opts.menu.length ? opts.menu : null;
  const meta = {};
  const r = menu ? readWithOrder(raw, customers, opts, menu, meta) : read(raw, customers, opts, meta);
  const h = opts.hints && typeof opts.hints === 'object' && raw ? opts.hints : null;
  if (raw && isQuestion(r, raw, customers, meta)) {
    if (h && commandHint(h)) {
      const out = applyHints(r, h, customers, menu, meta);
      if (out.hinted || (h.kind && (r.intent === 'entry' ? r.type : r.intent) === h.kind)) return out; // the tap fits the command reading
    }
    return { raw, lang: r.lang, intent: 'question', text: raw };
  }
  return h ? applyHints(r, h, customers, menu, meta) : r;
}

const HINT_KINDS = new Set(['credit', 'payment', 'balance', 'remind', 'order', 'register', 'close']);
const TAKES_CUSTOMER = new Set(['entry', 'balance', 'remind', 'open', 'unknown', 'order']);
const UNITK = ks(Object.values(L.UNITS).flat()), ITEMK = ks(Object.values(L.ITEMS).flatMap((i) => i.w)), CURK = ks(L.CURRENCY_STRICT);
const missingOf = (r) => [!r.customer && 'customer', r.amount == null && 'amount'].filter(Boolean);

/** Amounts said (number groups that are not a quantity or a customer number), and whether one was marked as rupees. */
function heardAmounts(tokens) {
  const ref = findNumberRef(tokens);
  const keys = tokens.map(looseKey);
  const values = [];
  let marked = false;
  for (const g of numberGroups(tokens)) {
    if (ref && ref.span.has(g.start)) continue;
    const nx = keys[g.end + 1], pv = keys[g.start - 1];
    if (nx && (UNITK.has(nx) || ITEMK.has(nx))) continue;
    if ((nx && CURK.has(nx)) || (pv && CURK.has(pv)) || tokens[g.start - 1] === '₹') marked = true;
    if (g.value > 0) values.push(g.value);
  }
  return { values, marked };
}

/** A close call the tap may settle: the tapped customer fits the words heard about as well as the one read (or that one was a loose guess). */
function fitsAsWell(tokens, read, tapped) {
  const cands = tokens.map((t, i) => ({ t, i })).filter((x) => !/\d/.test(x.t) && !lookupNumberWord(x.t));
  const a = matchCustomer(cands, [read]), b = matchCustomer(cands, [tapped]);
  if (!a) return true;
  return b ? a.raw - b.raw < 0.03 : a.raw < 0.8;
}

function toOrder(r, menu) {
  const lines = [];
  return { raw: r.raw, lang: r.lang, intent: 'order', customer: r.customer || null, guessName: r.customer ? null : r.guessName || null,
    lines, vague: [], done: false, table: null, total: orderTotal(lines, menu), status: 'open', missing: [] };
}

function applyHints(r, h, customers, menu, meta) {
  let out = { ...r };
  const used = [];
  const tokens = tokenize(out.raw || '');
  const keys = tokens.map(looseKey);
  const explicitCredit = meta.explicitCredit ?? keys.some((k) => CREDK.has(k));
  const explicitPay = meta.explicitPay ?? keys.some((k) => PAYK.has(k));
  const explicit = explicitCredit || explicitPay;
  // open / unknown, or an entry whose kind no deal word fixed: the kind is the owner's to settle
  const soft = () => out.intent === 'open' || out.intent === 'unknown' || (out.intent === 'entry' && !explicit);
  const kind = HINT_KINDS.has(h.kind) ? h.kind : null;
  const bare = () => ({ raw: out.raw, lang: out.lang });

  // the kind first: it decides which slots there are
  if (kind === 'credit' || kind === 'payment') {
    if (out.intent === 'order') {
      const st = kind === 'credit' ? 'khata' : 'paid';
      if (!explicit && out.status !== st) { out.status = st; out.missing = st === 'khata' && !out.customer ? ['customer'] : []; used.push('kind'); }
    } else if (soft() && !(out.intent === 'entry' && out.type === kind)) {
      if (out.intent !== 'entry') out = { ...bare(), intent: 'entry', customer: out.customer || null, guessName: out.guessName || null, guessDev: out.guessDev || null, amount: null, items: [], ...(out.dir ? { dir: out.dir } : {}) };
      out.type = kind; out.missing = missingOf(out); used.push('kind');
    }
  } else if (kind === 'balance' || kind === 'remind') {
    if (soft() && out.amount == null) { out = { ...bare(), intent: kind, customer: out.customer || null, guessName: out.guessName || null }; used.push('kind'); }
  } else if (kind === 'close') {
    if (!out.customer && (out.intent === 'unknown' || (out.intent === 'period' && out.period === 'today'))) { out = { ...bare(), intent: 'close' }; used.push('kind'); }
  } else if (kind === 'register') {
    if (soft() && !out.customer) {
      const n = out.guessName ? { name: out.guessName, nameDev: out.guessDev || null } : { name: null, nameDev: null };
      out = { ...bare(), intent: 'register', ...n, phone: '' }; used.push('kind');
    }
  } else if (kind === 'order' && menu && out.intent !== 'order' && soft()) { out = toOrder(out, menu); used.push('kind'); }

  // customer: fills a gap or settles a close call; a clear name or number stays
  const hc = h.customerId != null ? customers.find((c) => c.id === h.customerId) || null : null;
  if (hc && TAKES_CUSTOMER.has(out.intent) && (!out.customer || (meta.ambiguous && out.customer.id !== hc.id && fitsAsWell(tokens, out.customer, hc)))) {
    out.customer = hc;
    if ('guessName' in out) out.guessName = null;
    if ('guessDev' in out) out.guessDev = null;
    if (Array.isArray(out.missing)) out.missing = out.missing.filter((m) => m !== 'customer');
    if (out.intent === 'unknown') out.intent = 'open';
    used.push('customer');
  }

  // amount: fills a missing one, or picks between two numbers said without "rupees"
  const amt = Number(h.amount);
  if (amt > 0 && out.intent === 'entry' && out.amount !== amt) {
    const heard = out.amount == null ? null : heardAmounts(tokens);
    if (out.amount == null || (!heard.marked && heard.values.length > 1 && heard.values.includes(amt))) {
      out.amount = amt;
      if (Array.isArray(out.missing)) out.missing = out.missing.filter((m) => m !== 'amount');
      used.push('amount');
    }
  }

  // items: add what was tapped and not said; a tapped count replaces a count nobody said
  const hi = Array.isArray(h.items) ? h.items.filter((x) => x && x.id != null) : [];
  if (hi.length) {
    if (menu && out.intent !== 'order' && (out.intent === 'open' || out.intent === 'unknown')) out = toOrder(out, menu);
    let changed = false;
    if (out.intent === 'order') {
      const lines = out.lines.map((l) => ({ ...l }));
      for (const x of hi) {
        const q = Number(x.qty) > 0 ? Number(x.qty) : null;
        const l = lines.find((y) => y.itemId === x.id);
        const said = meta.order?.lines.find((y) => y.itemId === x.id)?.said;
        if (l) { if (q && !said && l.qty !== q) { l.qty = q; changed = true; } }
        else if (menu && menu.some((it) => it && it.id === x.id)) { lines.push({ itemId: x.id, qty: q || 1, price: priceOf(menu, x.id) }); changed = true; }
      }
      if (changed) { out.lines = lines; out.total = orderTotal(lines, menu); }
    } else if (out.intent === 'entry') {
      const items = (out.items || []).map((i) => ({ ...i }));
      for (const x of hi) {
        const def = L.ITEMS[x.id];
        if (!def || items.some((i) => i.key === x.id)) continue;
        items.push({ key: x.id, name: def[out.lang] || def.hi, qty: Number(x.qty) > 0 ? Number(x.qty) : null, unit: null }); changed = true;
      }
      if (changed) out.items = items;
    }
    if (changed) used.push('items');
  }
  if (used.length) out.hinted = used;
  return out;
}
