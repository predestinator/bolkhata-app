// The deal session: the one brain the web app and the iOS app both render (docs/CONTRACTS-v9.md).
//
// Language understanding is Gemini's, always. Each utterance arrives as a reading: what the server's Gemini call
// returned for it, given the context dealContext() builds. This file reads no text. It is the app's rules: the deal and
// its slots, when it is ready, what to ask next, corrections, the waiting stack, guards, de-duplication, the order of
// results, the customer's priors and the language prompts are spoken in. Pure and deterministic: the time comes from
// ctx.now() (or meta.at), no timers, no DOM, no network, so it runs unchanged in JavaScriptCore.
//
//   const s = createSession({ customers, entries, menu, business, lang, now })
//   s.apply(reading, meta?)  one Gemini reading. Interim (final: false) fills the top half only; final drives the state.
//   s.tap(slot, value)       a chip or face tapped: 'who' | 'kind' | 'amount' | 'items' | 'suggestion' | 'waiting'
//   s.confirm()  s.cancel()  s.reset()  s.snapshot()  s.setContext(patch)  s.context() (= dealContext(s))
// Every method returns the snapshot. Events in it are those since the previous snapshot.
//
// reading = { seq, final, intent, kind, whoId, newName, amount, items: [{ name, qty, unit }], lines: [{ itemId, qty }],
//             correct: { slot: 'who' | 'kind' | 'amount' | 'items', value } | null, lang, confidence,
//             done?, table?, period?, phone?, tail? }
//   intent  'deal' | 'confirm' | 'cancel' | 'correct' | 'question' | 'register' | 'remind' | 'undo' | 'period' | 'dues'
//           | 'balance' | 'none'  (parse.js names are accepted too: entry, order -> deal; unknown -> none)
//   done    an order is complete ("bas"); a 'confirm' reading on an order still being taken means the same
//   tail    'deal' | 'number' | 'other': what the utterance ended on, for endHint (default: kind or amount present)
// meta = { text?, words?, at?, held? }: the words heard (for the record and the language rule), their count, the time (ms),
//   and held: the owner pressed and held the talk button for these words (v9e). A held reading locks the slots it sets
//   (firm) for the life of the deal; a reading that was not held may fill empty slots but never overwrites a held one,
//   never replaces a held customer with another deal, and never adds to a held line or item.
//
// The rules, in order of precedence:
//   order     a final reading older than the last final applied (seq) is ignored; a repeat of the same seq too. An
//             interim reading older than the last final, or than the last interim, is ignored.
//   noise     a reading below SESSION.minConfidence changes nothing. A new customer's name fills who only when it is a
//             name (two letters or more, not digits), the reading is SESSION.newNameAt sure, and the same reading has a
//             deal word (a kind) or is a 'register'. Otherwise the name shows as who.guess and who is asked.
//   amount    a whole number of SESSION.phoneDigits digits or more is a phone number, never an amount (guard 'phone').
//   one deal  every final reading applies to the open deal until it is saved or dropped: slots it leaves empty are filled,
//             slots it says again are replaced (newest wins; a tapped value only gives way to a reading SESSION.lockAt
//             sure). A different customer named while the open deal has more than a name: the open deal waits (snapshot
//             .waiting) and a new one opens; when the active deal is saved or dropped the newest waiting one comes back.
//   kind      from the reading, else the customer's usual kind (src 'prior', never firm), else asked.
//   missing   who -> amount -> kind, asked one at a time; with only who known and a usual deal on record, the usual deal
//             is offered instead ("Ramesh, doodh ₹60 phir se?"): yes fills it, no keeps the deal and asks the amount.
//   ready     all of who, kind, amount (an order: dishes and "bas"). It saves only on confirm() or a 'confirm' reading;
//             firm (may save by itself) only when every slot is locked, the customer is known and no guard is up.
//   guards    'phone' (amount was a phone number), 'double' (the same customer, kind and amount saved in the last
//             SESSION.doubleMs), 'large' (above SESSION.largeOver, or SESSION.largeTimes the customer's usual).
//   undo      a 'cancel' or 'undo' within SESSION.undoMs of a save, with no deal open, asks the app to take it back.
//   language  prompts use the app language (ctx.lang). It moves to reading.lang only on content (not replies), at
//             SESSION.switchAt confidence and SESSION.switchWords words or more: at once for a language with its own
//             script, after two such readings in a row for Hindi, Marathi and English.
import { isLang } from './langs.js';
import { displayName, inr } from './ledger.js';
import { priorsFor, suggestFor } from './priors.js';

export const SESSION = Object.freeze({
  minConfidence: 0.4,
  lockAt: 0.75,
  focusMs: 180000,   // a customer talked about stays the context for words without a who this long (not after a save)
  newNameAt: 0.7,
  phoneDigits: 10,
  doubleMs: 10000,
  undoMs: 10000,
  largeOver: 10000,
  largeTimes: 3,
  switchAt: 0.85,
  switchWords: 3,
});

const INTENTS = new Set(['deal', 'confirm', 'cancel', 'correct', 'question', 'register', 'remind', 'undo', 'period', 'dues', 'balance', 'none']);
const ALIAS = { entry: 'deal', order: 'deal', unknown: 'none' };
const KINDS = new Set(['credit', 'payment', 'order']);
const ANSWER = new Set(['question', 'balance', 'period', 'dues']);
const CONTENT = new Set(['deal', 'question', 'balance', 'period', 'dues', 'register', 'remind']);
const OWN_SCRIPT = new Set(['bn', 'ta', 'te', 'gu', 'kn', 'or', 'ml', 'pa']);
const ASK_ORDER = ['who', 'amount', 'kind'];
const r2 = (n) => Math.round(n * 100) / 100;
const clamp01 = (n) => Math.max(0, Math.min(1, n));

// ---------------------------------------------------------------- what is said, in the 11 languages

const SAY = {
  who: { hi: 'किसको?', mr: 'कोणाला?', en: 'Who?', bn: 'কাকে?', te: 'ఎవరికి?', ta: 'யாருக்கு?', gu: 'કોને?', kn: 'ಯಾರಿಗೆ?', or: 'କାହାକୁ?', ml: 'ആർക്ക്?', pa: 'ਕਿਸਨੂੰ?' },
  whoPaid: { hi: 'किसने?', mr: 'कोणी?', en: 'Who paid?', bn: 'কে দিল?', te: 'ఎవరు ఇచ్చారు?', ta: 'யார் கொடுத்தார்?', gu: 'કોણે આપ્યા?', kn: 'ಯಾರು ಕೊಟ್ಟರು?', or: 'କିଏ ଦେଲେ?', ml: 'ആര് തന്നു?', pa: 'ਕਿਸਨੇ ਦਿੱਤੇ?' },
  amount: { hi: 'कितना?', mr: 'किती?', en: 'How much?', bn: 'কত?', te: 'ఎంత?', ta: 'எவ்வளவு?', gu: 'કેટલા?', kn: 'ಎಷ್ಟು?', or: 'କେତେ?', ml: 'എത്ര?', pa: 'ਕਿੰਨੇ?' },
  kind: { hi: 'उधार या जमा?', mr: 'उधार की जमा?', en: 'Credit or paid?', bn: 'ধার না জমা?', te: 'అప్పా జమా?', ta: 'கடனா வரவா?', gu: 'ઉધાર કે જમા?', kn: 'ಸಾಲವೋ ಜಮಾವೋ?', or: 'ଧାର ନା ଜମା?', ml: 'കടമോ വരവോ?', pa: 'ਉਧਾਰ ਜਾਂ ਜਮ੍ਹਾ?' },
  repeat: { hi: 'फिर से बोलिए?', mr: 'पुन्हा सांगा?', en: 'Say that again?', bn: 'আবার বলুন?', te: 'మళ్ళీ చెప్పండి?', ta: 'மீண்டும் சொல்லுங்கள்?', gu: 'ફરી બોલો?', kn: 'ಮತ್ತೆ ಹೇಳಿ?', or: 'ପୁଣି କୁହନ୍ତୁ?', ml: 'വീണ്ടും പറയൂ?', pa: 'ਫਿਰ ਬੋਲੋ?' },
  confirm: { hi: 'हाँ?', mr: 'हो?', en: 'Save?', bn: 'ঠিক আছে?', te: 'సరేనా?', ta: 'சரியா?', gu: 'બરાબર?', kn: 'ಸರಿಯೇ?', or: 'ଠିକ୍?', ml: 'ശരിയാണോ?', pa: 'ਠੀਕ ਹੈ?' },
  double: { hi: 'दो बार?', mr: 'दोनदा?', en: 'Twice?', bn: 'দুবার?', te: 'రెండుసార్లా?', ta: 'இரண்டு முறையா?', gu: 'બે વાર?', kn: 'ಎರಡು ಸಲವೇ?', or: 'ଦୁଇଥର?', ml: 'രണ്ടു തവണയോ?', pa: 'ਦੋ ਵਾਰ?' },
  sure: { hi: 'पक्का?', mr: 'नक्की?', en: 'sure?', bn: 'ঠিক তো?', te: 'నిజమేనా?', ta: 'உறுதியா?', gu: 'પાક્કું?', kn: 'ಖಚಿತವೇ?', or: 'ନିଶ୍ଚିତ?', ml: 'ഉറപ്പാണോ?', pa: 'ਪੱਕਾ?' },
  phone: { hi: 'यह फ़ोन नंबर लगता है। कितना?', mr: 'हा फोन नंबर वाटतो. किती?', en: 'That sounds like a phone number. How much?',
    bn: 'এটা ফোন নম্বর মনে হচ্ছে। কত?', te: 'ఇది ఫోన్ నంబర్ లా ఉంది. ఎంత?', ta: 'இது போன் நம்பர் போல இருக்கு. எவ்வளவு?', gu: 'આ ફોન નંબર લાગે છે. કેટલા?',
    kn: 'ಇದು ಫೋನ್ ನಂಬರ್ ತರಹ ಇದೆ. ಎಷ್ಟು?', or: 'ଏହା ଫୋନ ନମ୍ବର ପରି ଲାଗୁଛି। କେତେ?', ml: 'ഇത് ഫോൺ നമ്പർ പോലെ തോന്നുന്നു. എത്ര?', pa: 'ਇਹ ਫ਼ੋਨ ਨੰਬਰ ਲੱਗਦਾ ਹੈ। ਕਿੰਨੇ?' },
  more: { hi: 'और कुछ?', mr: 'आणखी काही?', en: 'Anything else?', bn: 'আর কিছু?', te: 'ఇంకా ఏమైనా?', ta: 'வேறு ஏதாவது?', gu: 'બીજું કંઈ?', kn: 'ಇನ್ನೇನಾದರೂ?', or: 'ଆଉ କିଛି?', ml: 'വേറെ എന്തെങ്കിലും?', pa: 'ਹੋਰ ਕੁਝ?' },
  items: { hi: 'क्या चाहिए?', mr: 'काय हवं?', en: 'What would you like?', bn: 'কী লাগবে?', te: 'ఏం కావాలి?', ta: 'என்ன வேணும்?', gu: 'શું જોઈએ?', kn: 'ಏನು ಬೇಕು?', or: 'କଣ ଦରକାର?', ml: 'എന്ത് വേണം?', pa: 'ਕੀ ਚਾਹੀਦਾ?' },
  again: { hi: 'फिर से?', mr: 'पुन्हा?', en: 'again?', bn: 'আবার?', te: 'మళ్ళీ?', ta: 'மீண்டும்?', gu: 'ફરીથી?', kn: 'ಮತ್ತೆ?', or: 'ପୁଣି?', ml: 'വീണ്ടും?', pa: 'ਫਿਰ ਤੋਂ?' },
  credit: { hi: 'उधार', mr: 'उधार', en: 'credit', bn: 'ধার', te: 'అప్పు', ta: 'கடன்', gu: 'ઉધાર', kn: 'ಸಾಲ', or: 'ଧାର', ml: 'കടം', pa: 'ਉਧਾਰ' },
  payment: { hi: 'जमा', mr: 'जमा', en: 'paid', bn: 'জমা', te: 'జమ', ta: 'வரவு', gu: 'જમા', kn: 'ಜಮಾ', or: 'ଜମା', ml: 'വരവ്', pa: 'ਜਮ੍ਹਾ' },
};
const pick = (o, lang) => o[lang] ?? o.en;
/** The spoken line in Hindi, English and the language prompts are in: { hi, en, [lang] }. */
const sayIn = (lang, fn) => { const out = { hi: fn('hi'), en: fn('en') }; if (!(lang in out)) out[lang] = fn(lang); return out; };
/** The prompt strings, for the apps' own use (a table of every language). */
export const PROMPTS = SAY;

// ---------------------------------------------------------------- reading the inputs

const nameOk = (s) => typeof s === 'string' && (s.match(/\p{L}/gu) || []).length >= 2 && !/^[\d\s.,₹-]+$/.test(s);
const digitsOf = (v) => String(v ?? '').replace(/\D/g, '');

/** An amount as heard: { amount } or { phone } (a phone number is never an amount), or {} for nothing usable. */
function amountOf(v) {
  if (v == null || v === '') return {};
  if (typeof v === 'string' && digitsOf(v).length >= SESSION.phoneDigits) return { phone: digitsOf(v) };
  const n = Number(typeof v === 'string' ? v.replace(/[₹,\s]/g, '') : v);
  if (!Number.isFinite(n) || n <= 0) return {};
  if (n >= 10 ** (SESSION.phoneDigits - 1)) return { phone: Number.isSafeInteger(n) ? String(n) : null };
  return { amount: r2(n) };
}
const cleanItems = (items) => (Array.isArray(items) ? items : [])
  .filter((i) => i && typeof i.name === 'string' && i.name.trim())
  .map((i) => ({ name: i.name.trim().slice(0, 64), qty: Number(i.qty) > 0 ? Number(i.qty) : null, unit: typeof i.unit === 'string' && i.unit ? i.unit.slice(0, 16) : null }));

/** The customers by id and the menu by id, cached per array. */
const IDX = new WeakMap();
function byId(list) {
  if (!Array.isArray(list)) return new Map();
  const c = IDX.get(list);
  if (c && c.n === list.length && c.last === list[list.length - 1]) return c.map;
  const map = new Map();
  for (const x of list) if (x && x.id != null) map.set(String(x.id), x);
  IDX.set(list, { n: list.length, last: list[list.length - 1], map });
  return map;
}

function readingOf(x, env) {
  const r = x && typeof x === 'object' ? x : {};
  let intent = ALIAS[r.intent] || r.intent;
  if (!INTENTS.has(intent)) intent = 'none';
  const kind = KINDS.has(r.kind) ? r.kind : r.intent === 'order' ? 'order' : null;
  const id = r.whoId ?? r.customerId ?? null;
  const whoId = id != null && env.customers.has(String(id)) ? String(id) : null;
  const newName = typeof r.newName === 'string' && r.newName.trim() ? r.newName.trim().slice(0, 64) : null;
  const a = amountOf(r.amount);
  const phone = a.phone || (digitsOf(r.phone).length >= SESSION.phoneDigits ? digitsOf(r.phone) : null);
  const lines = (Array.isArray(r.lines) ? r.lines : [])
    .filter((l) => l && l.itemId != null && (!env.menu.size || env.menu.has(String(l.itemId))))
    .map((l) => ({ itemId: String(l.itemId), qty: Number(l.qty) > 0 ? Math.round(Number(l.qty)) : 1 }));
  const c = Number(r.confidence);
  const seq = r.seq != null && Number.isFinite(Number(r.seq)) ? Number(r.seq) : null;
  return {
    seq, final: r.final !== false, intent, kind, whoId, newName, amount: a.amount ?? null, phone: phone || null,
    phoneHeard: !!a.phone, items: cleanItems(r.items), lines, correct: correctOf(r.correct, env), lang: isLang(r.lang) ? r.lang : null,
    confidence: Number.isFinite(c) ? clamp01(c) : 0.5, done: r.done === true,
    table: Number.isFinite(Number(r.table)) && r.table != null ? Number(r.table) : null,
    period: typeof r.period === 'string' ? r.period : null, tail: ['deal', 'number', 'other'].includes(r.tail) ? r.tail : null,
  };
}
function correctOf(c, env) {
  if (!c || typeof c !== 'object' || !['who', 'kind', 'amount', 'items'].includes(c.slot)) return null;
  const v = c.value;
  if (v == null) return { slot: c.slot, value: null };
  if (c.slot === 'who') {
    const id = typeof v === 'object' ? v.id ?? v.whoId : v;
    if (id != null && env.customers.has(String(id))) return { slot: 'who', value: { id: String(id) } };
    const name = typeof v === 'object' ? v.newName : v;
    return nameOk(name) ? { slot: 'who', value: { newName: String(name).trim().slice(0, 64) } } : null;
  }
  if (c.slot === 'kind') return KINDS.has(v) ? { slot: 'kind', value: v } : null;
  if (c.slot === 'amount') { const a = amountOf(v); return a.amount != null ? { slot: 'amount', value: a.amount } : a.phone ? { slot: 'amount', value: null, phone: a.phone } : null; }
  return { slot: 'items', value: cleanItems(v) };
}

// ---------------------------------------------------------------- the deal

const blankDeal = (id, at) => ({
  id, at, who: { id: null, newName: null, sure: 0, src: null, guess: null }, kind: { value: null, sure: 0, src: null },
  amount: { value: null, sure: 0, src: null }, items: [], lines: [], table: null, done: false, status: 'open',
  phone: null, phoneHeard: false, declined: false, raw: [], lang: null, told: { ready: false, ask: null },
});
const cloneDeal = (d) => ({
  ...d, who: { ...d.who }, kind: { ...d.kind }, amount: { ...d.amount }, items: d.items.map((i) => ({ ...i })),
  lines: d.lines.map((l) => ({ ...l })), raw: d.raw.slice(), told: { ...d.told },
});
const hasWho = (d) => !!(d.who.id || d.who.newName);
const sameWho = (w, x) => (w.id || x.id ? w.id === x.id : String(w.newName).toLowerCase() === String(x.newName).toLowerCase());
const locked = (s) => s.sure >= SESSION.lockAt && s.src !== 'prior';
/** The deal says nothing but who: a later name may simply replace it. */
const onlyWho = (d) => d.amount.value == null && !d.items.length && !d.lines.length && !(d.kind.value && d.kind.src !== 'prior');

/** Who a reading names, under the noise rule, or null. */
function whoOf(r) {
  if (r.whoId) return { id: r.whoId, newName: null, sure: r.confidence, src: 'words', guess: null };
  const dealWord = r.intent === 'register' || (r.kind != null && r.kind !== 'order') || (r.kind === 'order' && r.lines.length > 0);
  if (r.newName && nameOk(r.newName) && r.confidence >= SESSION.newNameAt && dealWord) return { id: null, newName: r.newName, sure: r.confidence, src: 'words', guess: null };
  return null;
}
/** Sets one slot from words; a tapped value gives way only to a sure reading, a held one only to another held reading
 *  (or a tap). Returns true when a set value changed. */
function put(slot, value, sure, src, held = false) {
  if (slot.held && !held && src !== 'tap') return false;
  if (slot.src === 'tap' && src !== 'tap' && sure < SESSION.lockAt && !held) return false;
  const before = slot.value;
  Object.assign(slot, { value, sure: held ? Math.max(sure, SESSION.lockAt) : sure, src, held: !!held });
  return before != null && before !== value;
}
/** The slot was set by a held reading and a reading that was not held cannot change it. */
const keeps = (x, held) => !!x?.held && !held;

/** Applies a deal reading to d (in place). Returns the slots whose earlier value it changed. */
function fill(d, r, env, held = false) {
  const changed = [];
  const w = whoOf(r);
  if (w && held) Object.assign(w, { sure: Math.max(w.sure, SESSION.lockAt), held: true });
  if (w && keeps(d.who, held)) { /* a held customer stays */ }
  else if (w) {
    if (!hasWho(d)) d.who = w;
    else if (sameWho(d.who, w) && d.who.src !== 'tap') Object.assign(d.who, { sure: Math.max(d.who.sure, w.sure), held: !!(d.who.held || held) });
    else if (!sameWho(d.who, w) && !(w.newName && d.who.id)) { d.who = w; changed.push('who'); } // a new name never replaces a known customer
  } else if (r.newName && !hasWho(d)) d.who.guess = r.newName;
  if (r.lines.length) {
    for (const l of r.lines) {
      const x = d.lines.find((y) => y.itemId === l.itemId);
      if (x && !held && d.held?.has('line:' + l.itemId)) continue;
      if (held) (d.held ||= new Set()).add('line:' + l.itemId);
      if (x) x.qty += l.qty; else d.lines.push({ ...l });
    }
    if (d.kind.value !== 'order' && (env.restaurant || r.kind === 'order')) d.kind = { value: 'order', sure: r.confidence, src: 'words' };
  }
  if (r.kind && d.kind.value === 'order' && r.kind !== 'order') d.status = r.kind === 'credit' ? 'khata' : 'paid';
  else if (r.kind && !(r.kind === 'order' && !d.lines.length && !env.restaurant)) {
    if (put(d.kind, r.kind, r.confidence, 'words', held)) changed.push('kind');
  }
  if (r.amount != null && d.kind.value !== 'order' && !keeps(d.amount, held)) { if (put(d.amount, r.amount, r.confidence, 'words', held)) changed.push('amount'); d.phoneHeard = false; }
  if (r.phone) { d.phone = r.phone; if (r.phoneHeard && d.amount.value == null) d.phoneHeard = true; }
  for (const it of r.items) {
    const x = d.items.find((y) => y.name.toLowerCase() === it.name.toLowerCase());
    const key = 'item:' + it.name.toLowerCase();
    if (x && !held && d.held?.has(key)) continue;
    if (held) (d.held ||= new Set()).add(key);
    if (x) Object.assign(x, { qty: it.qty ?? x.qty, unit: it.unit ?? x.unit }); else d.items.push({ ...it });
  }
  if (r.table != null && !(!held && d.held?.has('table'))) { d.table = r.table; if (held) (d.held ||= new Set()).add('table'); }
  if (r.done) d.done = true;
  if (r.lang) d.lang = r.lang;
  return changed;
}

/** A correction (intent 'correct'): the slot named, or every slot the reading carries, is replaced. One that was not
 *  held leaves a held slot as it is; a held one holds what it sets. */
function correct(d, r, held = false) {
  const changed = [];
  const heldList = (slot) => (slot === 'items' ? [...(d.held || [])].some((k) => k.startsWith('item:') || k.startsWith('line:')) : !!d[slot].held);
  const set = (slot, fn) => {
    if (!held && heldList(slot)) return;
    fn();
    if (held && slot === 'items') {
      d.held ||= new Set();
      d.items.forEach((i) => d.held.add('item:' + String(i.name).toLowerCase()));
      d.lines.forEach((l) => d.held.add('line:' + l.itemId));
    } else if (held) d[slot].held = slot === 'who' ? hasWho(d) : d[slot].value != null;
    changed.push(slot);
  };
  const sure = Math.max(r.confidence, SESSION.lockAt);
  const c = r.correct;
  if (c) {
    if (c.slot === 'who') set('who', () => { d.who = c.value ? { id: c.value.id || null, newName: c.value.newName || null, sure, src: 'correct', guess: null } : { id: null, newName: null, sure: 0, src: null, guess: null }; });
    if (c.slot === 'kind') set('kind', () => { d.kind = c.value ? { value: c.value, sure, src: 'correct' } : { value: null, sure: 0, src: null }; });
    if (c.slot === 'amount') set('amount', () => { d.amount = c.value != null ? { value: c.value, sure, src: 'correct' } : { value: null, sure: 0, src: null }; if (c.phone) { d.phone = c.phone; d.phoneHeard = true; } else d.phoneHeard = false; });
    if (c.slot === 'items') set('items', () => {
      const next = cleanItems(Array.isArray(c.value) ? c.value : r.items);
      // "chawal nahi, daal": one item renamed keeps the quantity said before unless a new one is said.
      if (d.items.length === 1 && next.length === 1 && next[0].qty == null) next[0] = { ...next[0], qty: d.items[0].qty, unit: next[0].unit ?? d.items[0].unit };
      d.items = next;
    });
    return changed;
  }
  if (r.whoId || (r.newName && nameOk(r.newName))) set('who', () => { d.who = { id: r.whoId, newName: r.whoId ? null : r.newName, sure, src: 'correct', guess: null }; });
  if (r.kind && r.kind !== 'order') set('kind', () => { d.kind = { value: r.kind, sure, src: 'correct' }; });
  if (r.amount != null) set('amount', () => { d.amount = { value: r.amount, sure, src: 'correct' }; d.phoneHeard = false; });
  else if (r.phoneHeard) { d.phone = r.phone; d.phoneHeard = true; }
  if (r.items.length) set('items', () => { d.items = r.items.map((i) => ({ ...i })); });
  if (r.lines.length) set('items', () => { d.lines = r.lines.map((l) => ({ ...l })); });
  return [...new Set(changed)];
}

// ---------------------------------------------------------------- the session

let SESSIONS = 0;

/**
 * ctx = { customers, entries, menu, business: 'kirana' | 'restaurant', lang, now: () => ms | Date, sessionId? }.
 * The app passes its state; arrays it changes in place are seen at the next call (or call setContext).
 */
export function createSession(ctx = {}) {
  const C = { customers: [], entries: [], menu: [], business: 'kirana', lang: 'hi', now: null, ...ctx };
  const S = {
    deal: null, waiting: [], preview: null, nextId: 1,
    lastFinal: null, lastInterim: null,
    saves: [],          // [{ key, whoId, newName, kind, amount, at, entry }], newest last (for 'double' and undo)
    answer: null,       // { intent, whoId, period, question } until the next input
    command: null,      // { intent, ... } until the next input
    repeat: null,       // { text } when the last words meant for the app were not clear, until the next input
    focus: null,        // { id, newName, at } the customer last talked about (named, registered, asked about), for words without a who
    saved: null,        // the entry just saved, until the next input
    state: 'idle',      // the last settled state (without the interim)
    events: [],
    ticked: { id: null },
    lang: isLang(C.lang) ? C.lang : 'hi', streak: null,
  };
  const env = () => ({ customers: byId(C.customers), menu: byId(C.menu), restaurant: C.business === 'restaurant' });
  const nowOf = (meta) => {
    const m = Number(meta?.at);
    if (meta?.at != null && Number.isFinite(m)) return m;
    const n = typeof C.now === 'function' ? Number(C.now()) : C.now != null ? Number(C.now) : NaN;
    return Number.isFinite(n) ? n : Date.now();
  };
  // Entry keys are `${sid}-${dealId}`: the session's start time is in sid, so keys stay unique across app launches.
  const sid = typeof C.sessionId === 'string' && C.sessionId ? C.sessionId : 's' + Math.round(nowOf()).toString(36) + '.' + (++SESSIONS);
  const emit = (e) => { S.events.push(e); };
  const customer = (id) => (id ? env().customers.get(id) || null : null);
  const entries = () => (Array.isArray(C.entries) ? C.entries : []);

  // ---- derived views of a deal
  /** Kind with the customer's usual kind filled in when nothing said it. */
  function kindOf(d, at) {
    if (d.kind.value || !d.who.id) return d.kind;
    const p = priorsFor(d.who.id, entries(), at);
    return p.usualKind ? { value: p.usualKind, sure: 0.5, src: 'prior' } : d.kind;
  }
  function orderTotal(d) {
    const menu = env().menu;
    return r2(d.lines.reduce((s, l) => s + (Number(menu.get(l.itemId)?.price) || 0) * l.qty, 0));
  }
  function missingOf(d, at) {
    if (d.kind.value === 'order') return [...(d.lines.length ? [] : ['items']), ...(d.status === 'khata' && !hasWho(d) ? ['who'] : [])];
    const k = kindOf(d, at);
    return ASK_ORDER.filter((s) => (s === 'who' ? !hasWho(d) : s === 'amount' ? d.amount.value == null : !k.value));
  }
  const isReady = (d, at) => !missingOf(d, at).length && (d.kind.value !== 'order' || d.done);
  function suggestionOf(d, at) {
    if (!d.who.id || d.declined || d.amount.value != null || d.items.length || d.lines.length) return null;
    const sg = suggestFor(d.who.id, entries(), at);
    if (!sg || (d.kind.value && d.kind.src !== 'prior' && d.kind.value !== sg.kind)) return null;
    return sg;
  }
  function guardOf(d, at) {
    if (d.phoneHeard && d.amount.value == null) return 'phone';
    if (d.amount.value == null || d.kind.value === 'order') return null;
    const k = kindOf(d, at).value;
    if (k && hasWho(d)) {
      const same = (x) => at - x.at <= SESSION.doubleMs && at >= x.at && x.kind === k && x.amount === d.amount.value
        && (d.who.id ? x.whoId === d.who.id : !x.whoId && String(x.newName).toLowerCase() === String(d.who.newName).toLowerCase());
      if (S.saves.some(same)) return 'double';
      const es = entries();
      for (let i = es.length - 1, n = 0; i >= 0 && n < 50; i--, n++) {
        const e = es[i], t = Date.parse(e?.at);
        if (e && Number.isFinite(t) && same({ at: t, kind: e.type, amount: Number(e.amount), whoId: e.customerId == null ? null : String(e.customerId), newName: null })) return 'double';
      }
    }
    if (d.amount.value > SESSION.largeOver) return 'large';
    if (d.who.id && k) {
      const usual = priorsFor(d.who.id, entries(), at).byKind[k];
      if (usual && usual.n >= 2 && usual.usual && d.amount.value > SESSION.largeTimes * usual.usual) return 'large';
    }
    return null;
  }
  const nameOf = (d, lang) => { const c = customer(d.who.id); return c ? displayName(c, lang) : d.who.newName || null; };
  function promptOf(d, at, lang) {
    const name = (l) => nameOf(d, l);
    const pre = (l, s) => (name(l) ? `${name(l)}, ${s}` : s);
    const k = kindOf(d, at).value;
    const mk = (slot, fn) => { const say = sayIn(lang, fn); return { slot, say, lang, text: say[lang] }; };
    if (isReady(d, at)) {
      const g = guardOf(d, at);
      if (g === 'double') return mk('double', (l) => pick(SAY.double, l));
      if (g === 'large') return mk('large', (l) => `${inr(d.amount.value)}, ${pick(SAY.sure, l)}`);
      // The read-back names the amount and the kind (v9e: "इमरान, ₹500 जमा?"), so a misheard amount is heard at once.
      if (d.kind.value !== 'order' && d.amount.value != null && (k === 'credit' || k === 'payment')) return mk('confirm', (l) => pre(l, `${inr(d.amount.value)} ${pick(SAY[k], l)}?`));
      return mk('confirm', (l) => pick(SAY.confirm, l));
    }
    if (d.kind.value === 'order') return mk(d.lines.length ? 'more' : 'items', (l) => pick(d.lines.length ? SAY.more : SAY.items, l));
    const sg = suggestionOf(d, at);
    if (sg) return mk('suggestion', (l) => suggestionLine(d, sg, l));
    const m = missingOf(d, at)[0];
    if (m === 'who') return mk('who', (l) => pick(k === 'payment' ? SAY.whoPaid : SAY.who, l));
    if (m === 'amount') return mk('amount', (l) => (d.phoneHeard ? pick(SAY.phone, l) : pre(l, pick(SAY.amount, l))));
    return mk('kind', (l) => pre(l, pick(SAY.kind, l)));
  }
  function suggestionLine(d, sg, l) {
    const what = sg.items.length ? sg.items.map((i) => [i.qty, i.unit, i.name].filter((x) => x != null && x !== 'pc').join(' ')).join(', ') : sg.note || '';
    return `${nameOf(d, l)}, ${[what, inr(sg.amount), pick(SAY[sg.kind], l)].filter(Boolean).join(' ')} ${pick(SAY.again, l)}`;
  }
  function entryOf(d, at) {
    const key = `${sid}-${d.id}`;
    const raw = d.raw.join(' … ');
    if (d.kind.value === 'order') {
      return { key, type: 'order', customerId: d.who.id, newCustomer: d.who.id || !d.who.newName ? null : { name: d.who.newName, phone: d.phone },
        lines: d.lines.map((l) => ({ ...l, price: Number(env().menu.get(l.itemId)?.price) || 0 })), table: d.table, status: d.status, total: orderTotal(d), raw, lang: d.lang || S.lang };
    }
    return { key, type: kindOf(d, at).value, amount: d.amount.value, items: d.items.map((i) => ({ ...i })), raw,
      customerId: d.who.id, newCustomer: d.who.id ? null : { name: d.who.newName, phone: d.phone }, lang: d.lang || S.lang };
  }
  /** Tick once per value when a slot locks. A corrected slot is marked ticked by the correction itself. */
  function ticks(d, at, corrected = []) {
    if (S.ticked.id !== d.id) S.ticked = { id: d.id };
    const keys = { who: d.who.id || (d.who.newName ? 'new:' + d.who.newName.toLowerCase() : null), kind: kindOf(d, at).value, amount: d.kind.value === 'order' ? (d.lines.length ? orderTotal(d) : null) : d.amount.value };
    const isLocked = { who: hasWho(d) && locked(d.who), kind: !!keys.kind && locked(kindOf(d, at)), amount: keys.amount != null && (d.kind.value === 'order' ? d.lines.length > 0 : locked(d.amount)) };
    for (const slot of ['who', 'kind', 'amount']) {
      if (corrected.includes(slot)) { S.ticked[slot] = keys[slot]; continue; }
      if (isLocked[slot] && S.ticked[slot] !== keys[slot]) { S.ticked[slot] = keys[slot]; emit('lock:' + slot); }
    }
  }
  /** After a final change to the open deal: 'ready' once per readiness, 'ask:<slot>' once per new question. */
  function settle(at) {
    const d = S.deal;
    if (!d) { S.state = S.saved ? 'saved' : 'idle'; return; }
    const ready = isReady(d, at);
    if (ready && !d.told.ready) emit('ready');
    d.told.ready = ready;
    const p = promptOf(d, at, S.lang);
    if (p.slot !== d.told.ask) { d.told.ask = p.slot; emit('ask:' + p.slot); }
    const g = guardOf(d, at);
    if (g && g !== d.told.guard) emit('guard:' + g);
    d.told.guard = g;
    S.state = ready ? 'ready' : 'asking';
  }
  const fresh = () => { S.preview = null; S.answer = null; S.command = null; S.saved = null; S.repeat = null; };
  function open(r, at, meta, id = S.nextId++) {
    const d = blankDeal(id, at);
    fill(d, r, env(), meta?.held === true);
    if (meta?.text) d.raw.push(String(meta.text));
    fromFocus(d, at);
    return d;
  }
  /** The customer last talked about, as a context guess (shown, asked to confirm, never locked) for a deal without a who. */
  function focusWho(at) {
    const f = S.focus;
    if (!f || at - f.at > SESSION.focusMs) return null;
    if (f.id && customer(f.id)) return { id: f.id, newName: null };
    // A name registered a moment ago: the app has added it to the book by now (setContext), so match it to its id.
    const n = String(f.newName || '').trim().toLowerCase();
    if (!n) return null;
    for (const c of env().customers.values()) if ([c.name, c.nameDev].some((x) => x && String(x).trim().toLowerCase() === n)) return { id: c.id, newName: null };
    return { id: null, newName: f.newName };
  }
  function fromFocus(d, at) {
    if (hasWho(d)) return;
    const w = focusWho(at);
    if (w) { d.who = { ...w, sure: 0.7, src: 'context', guess: null }; emit('context:who'); }
  }
  function setFocus(r, at) {
    // The same noise rule as who: a known customer, or a new name said with a deal word or as a registration.
    const w = whoOf(r);
    if (w && (w.newName || customer(w.id))) S.focus = { id: w.id, newName: w.newName, at };
    else if (r.whoId && customer(r.whoId)) S.focus = { id: r.whoId, newName: null, at };
    else if (r.intent === 'register' && nameOk(r.newName) && r.confidence >= SESSION.newNameAt) S.focus = { id: null, newName: r.newName, at };
  }
  function resume() {
    S.deal = S.waiting.pop() || null;
    if (S.deal) { S.deal.told = { ready: false, ask: null }; emit('resumed'); }
  }
  function save(at) {
    const d = S.deal;
    S.focus = null; // the next deal is usually someone else
    const entry = entryOf(d, at);
    S.saves.push({ key: entry.key, whoId: d.who.id, newName: d.who.newName, kind: entry.type, amount: d.kind.value === 'order' ? entry.total : d.amount.value, at, entry });
    if (S.saves.length > 20) S.saves.shift();
    S.saved = entry;
    S.deal = null;
    emit('saved');
    resume();
    settle(at);
  }
  function drop(at) { S.deal = null; emit('cancelled'); resume(); settle(at); }
  /** A cancel or undo with no deal open, soon after a save: the app takes the save back. */
  function undoLast(at) {
    const last = S.saves[S.saves.length - 1];
    if (last && at - last.at <= SESSION.undoMs) { S.saves.pop(); S.command = { intent: 'undo', key: last.key }; emit('undo'); return true; }
    return false;
  }

  // ---- language for prompts
  function heardLang(r, meta) {
    if (!r.lang || !CONTENT.has(r.intent) || r.confidence < SESSION.switchAt) return;
    const words = Number.isFinite(Number(meta?.words)) && meta?.words != null ? Number(meta.words)
      : typeof meta?.text === 'string' ? meta.text.trim().split(/\s+/).filter(Boolean).length : 0;
    if (words < SESSION.switchWords) return;
    if (r.lang === S.lang) { S.streak = null; return; }
    S.streak = S.streak && S.streak.lang === r.lang ? { lang: r.lang, n: S.streak.n + 1 } : { lang: r.lang, n: 1 };
    // Two confident sentences in a row, in any script: one misheard clip (clean Hindi once came back as Telugu) never flips the app.
    if (S.streak.n >= 2) { S.lang = r.lang; S.streak = null; emit('lang:' + r.lang); }
  }

  // ---- the board's options (the top half: tap one to set that slot; sessionTap(slot, value))
  /** Up to 4 faces, both kinds, up to 3 amounts, for the open deal; null without one. */
  function optionsOf(d, at) {
    if (!d) return null;
    const lang = S.lang;
    const seen = new Set(), who = [];
    const add = (id) => { const c = customer(id); if (c && !seen.has(c.id) && who.length < 4) { seen.add(c.id); who.push({ id: c.id, name: displayName(c, lang), no: c.no ?? null }); } };
    add(d.who.id);
    const heard = String(d.who.guess || d.who.newName || '').trim().toLowerCase();
    if (heard.length >= 2) {
      const first = heard.split(/\s+/)[0];
      for (const c of env().customers.values()) {
        const names = [c.name, c.nameDev].filter(Boolean).map((n) => String(n).toLowerCase());
        if (names.some((n) => n.startsWith(first) || n.split(/\s+/).some((w) => w.startsWith(first.slice(0, 3))))) add(c.id);
      }
    }
    for (const w of S.waiting) add(w.who.id);
    for (let i = S.saves.length - 1; i >= 0; i--) add(S.saves[i].whoId);
    const recent = entries().slice().sort((a, b) => (Number(b.at ?? b.time ?? 0)) - (Number(a.at ?? a.time ?? 0)));
    for (const e of recent) { add(e.customerId); if (who.length >= 4) break; }
    const kind = C.business === 'restaurant' ? ['order', 'credit', 'payment'] : ['credit', 'payment'];
    const amounts = [];
    const put = (a) => { const n = Number(a); if (Number.isFinite(n) && n > 0 && !amounts.includes(n) && amounts.length < 3) amounts.push(n); };
    const a = d.amount.value;
    put(a);
    if (a != null && a < 10) put(a * 100);       // "paanch" heard for "paanch sau"
    else if (a != null && a < 100) put(a * 10);
    if (d.who.id) put(priorsFor(d.who.id, entries(), at).usualAmount);
    return { who, kind, amount: amounts };
  }

  // ---- inputs
  function interim(r, at) {
    if (S.lastFinal != null && r.seq != null && r.seq <= S.lastFinal) { emit('stale'); return; }
    if (S.lastInterim != null && r.seq != null && r.seq < S.lastInterim) { emit('stale'); return; }
    if (r.seq != null) S.lastInterim = r.seq;
    if (r.confidence < SESSION.minConfidence || r.intent !== 'deal' && r.intent !== 'correct' && r.intent !== 'register') { S.preview = { deal: null, reading: r }; return; }
    const base = S.deal;
    let d, displaced = false;
    if (r.intent === 'correct') { if (!base) { S.preview = { deal: null, reading: r }; return; } d = cloneDeal(base); correct(d, r); }
    else {
      const w = whoOf(r);
      if (base && !(w && hasWho(base) && !sameWho(base.who, w))) { d = cloneDeal(base); fill(d, r, env()); }
      else { displaced = !!base; d = blankDeal(base && onlyWho(base) ? base.id : S.nextId, at); fill(d, r, env()); }
    }
    S.preview = { deal: d, reading: r, displaced };
    ticks(d, at);
  }

  function final(r, at, meta) {
    if (r.seq != null && S.lastFinal != null && r.seq <= S.lastFinal) { emit('stale'); return; }
    const held = meta?.held === true;
    if (r.seq != null) S.lastFinal = r.seq;
    fresh();
    heardLang(r, meta);
    if (r.confidence >= SESSION.minConfidence) setFocus(r, at);
    if (r.confidence < SESSION.minConfidence || r.intent === 'none') {
      // Words meant for the app (held, or a reply while it asked something) that were not clear: ask once to repeat.
      const words = typeof meta?.text === 'string' ? meta.text.trim().split(/\s+/).filter(Boolean).length : Number(meta?.words) || 0;
      const meant = meta?.held === true || (S.deal && !!promptOf(S.deal, at, S.lang));
      if (words >= 1 && meant) { S.repeat = { text: pick(SAY.repeat, S.lang) }; emit('repeat'); }
      settle(at); return;
    }
    const d = S.deal;
    switch (r.intent) {
      case 'confirm': {
        if (!d) { settle(at); return; }
        if (d.kind.value === 'order' && !d.done && d.lines.length) { d.done = true; break; } // "bas"
        const sg = suggestionOf(d, at);
        if (sg && !isReady(d, at)) { acceptSuggestion(d, sg, at); break; }
        if (isReady(d, at)) { save(at); return; }
        settle(at); return;
      }
      case 'cancel': {
        if (!d) { undoLast(at); settle(at); return; }
        if (suggestionOf(d, at) && !isReady(d, at)) { d.declined = true; emit('declined'); break; }
        drop(at); return;
      }
      case 'undo':
        if (!undoLast(at)) S.command = { intent: 'undo', key: null };
        settle(at); return;
      case 'correct': {
        if (!d) { emit('ignored'); settle(at); return; }
        const ch = correct(d, r, held);
        if (meta?.text) d.raw.push(String(meta.text));
        ch.forEach((s) => emit('corrected:' + s));
        ticks(d, at, ch);
        break;
      }
      case 'question': case 'balance': case 'period': case 'dues':
        S.answer = { intent: r.intent, whoId: r.whoId, period: r.period, question: typeof meta?.text === 'string' ? meta.text : null, lang: S.lang };
        emit('answer');
        if (d) settle(at);
        S.state = 'answer';
        return;
      case 'remind':
        S.command = { intent: 'remind', whoId: r.whoId };
        settle(at); return;
      case 'register':
        if (r.amount == null && r.kind == null && !r.lines.length) {
          const named = r.newName && nameOk(r.newName) && r.confidence >= SESSION.newNameAt;
          S.command = { intent: 'register', name: named ? r.newName : null, phone: r.phone };
          settle(at); return;
        }
      // fall through: a new customer with a deal ("naya grahak Raju 300 udhaar")
      case 'deal': {
        const w = whoOf(r);
        if (!d) {
          const hasSlot = w || r.amount != null || r.kind || r.items.length || r.lines.length || r.phoneHeard;
          if (!hasSlot) { settle(at); return; }
          S.deal = open(r, at, meta);
        } else if (w && hasWho(d) && !sameWho(d.who, w) && d.who.src === 'context') {
          // The who was only a context guess: the name said now replaces it on the same card.
          d.who = { ...w };
          if (meta?.text) d.raw.push(String(meta.text));
          emit('corrected:who');
          ticks(d, at, ['who']);
          break;
        } else if (w && hasWho(d) && !sameWho(d.who, w) && !keeps(d.who, held)) {
          if (onlyWho(d)) S.deal = open(r, at, meta, d.id);
          else { S.waiting.push(d); emit('waiting'); S.deal = open(r, at, meta); }
        } else if (!w && r.amount != null && r.kind && r.kind !== 'order' && isReady(d, at) && kindOf(d, at).value && r.kind !== kindOf(d, at).value && !keeps(d.kind, held) && !keeps(d.amount, held)) {
          // A finished card is waiting and the words are a different kind with their own amount ("120 udhaar" on Imran's
          // paid ₹500): a new deal; the waiting card is kept, never overwritten.
          S.waiting.push(d); emit('waiting'); S.deal = open(r, at, meta);
        } else {
          const ch = fill(d, r, env(), held);
          fromFocus(d, at);
          if (meta?.text) d.raw.push(String(meta.text));
          ch.forEach((s) => emit('corrected:' + s));
          ticks(d, at, ch);
          break;
        }
        ticks(S.deal, at);
        break;
      }
      default: settle(at); return;
    }
    settle(at);
  }
  function acceptSuggestion(d, sg, at) {
    if (!d.kind.value || d.kind.src === 'prior') d.kind = { value: sg.kind, sure: 0.9, src: 'suggestion' };
    d.amount = { value: sg.amount, sure: 0.9, src: 'suggestion' };
    d.items = sg.items.map((i) => ({ ...i }));
    emit('accepted');
    ticks(d, at);
  }

  // ---- the snapshot
  function view() {
    const at = nowOf();
    const pv = S.preview;
    const d = pv?.deal || S.deal;
    const lang = S.lang;
    let state = S.state;
    if (pv && pv.deal) state = 'hearing';
    else if (S.answer) state = 'answer';
    const ready = !!S.deal && !pv?.deal && isReady(S.deal, at);
    const k = d ? kindOf(d, at) : { value: null, sure: 0, src: null };
    const c = d ? customer(d.who.id) : null;
    const prompt = S.deal && !pv?.deal && state !== 'answer' ? promptOf(S.deal, at, lang) : null;
    const sg = S.deal && !pv?.deal && prompt?.slot === 'suggestion' ? suggestionOf(S.deal, at) : null;
    const guard = d ? guardOf(d, at) : null;
    const missing = d ? missingOf(d, at) : [];
    const isOrder = d?.kind.value === 'order';
    const complete = d ? isReady(d, at) : false;
    const allLocked = !!d && (isOrder ? d.lines.length > 0 && (d.status !== 'khata' || (!!c && locked(d.who)))
      : !!c && locked(d.who) && locked(k) && locked(d.amount));
    const snap = {
      state,
      slots: {
        who: { id: d?.who.id || null, name: c ? displayName(c, lang) : null, no: c?.no ?? null, newName: d?.who.newName || null,
          guess: d?.who.guess || null, sure: d ? r2(d.who.sure) : 0, locked: !!d && hasWho(d) && locked(d.who) },
        kind: { value: k.value, sure: r2(k.sure), locked: !!k.value && locked(k), src: k.src },
        amount: { value: d ? (isOrder ? (d.lines.length ? orderTotal(d) : null) : d.amount.value) : null, sure: d ? r2(isOrder ? (d.lines.length ? 1 : 0) : d.amount.sure) : 0,
          locked: !!d && (isOrder ? d.lines.length > 0 : d.amount.value != null && locked(d.amount)) },
        items: d ? d.items.map((i) => ({ ...i })) : [],
        lines: d ? d.lines.map((l) => ({ ...l, price: Number(env().menu.get(l.itemId)?.price) || 0 })) : [],
        table: d?.table ?? null, done: !!d?.done, status: isOrder ? d.status : null,
      },
      missing,
      prompt,
      ready,
      firm: ready && allLocked && !guard,
      entry: ready ? entryOf(S.deal, at) : null,
      saved: S.saved,
      question: S.answer?.question ?? null,
      answer: S.answer,
      command: S.command,
      repeat: S.repeat,
      options: optionsOf(S.deal, at),
      endHint: endHint(pv, complete, at),
      guard,
      priorSuggestion: sg ? { ...sg, say: prompt.say, text: prompt.text } : null,
      waiting: S.waiting.map((w) => ({ id: w.id, who: { id: w.who.id, name: customer(w.who.id) ? displayName(customer(w.who.id), lang) : null, newName: w.who.newName }, kind: kindOf(w, at).value, amount: w.amount.value, ready: isReady(w, at) })),
      lang,
      events: S.events,
    };
    S.events = [];
    return snap;
  }
  function endHint(pv, complete, at) {
    if (S.answer && !pv) return 'complete';
    const promptOpen = !!S.deal && (S.state === 'asking' || S.state === 'ready');
    const r = pv?.reading;
    if (!r) return promptOpen ? 'reply' : 'incomplete';
    if (['confirm', 'cancel', 'correct', 'undo'].includes(r.intent)) return promptOpen ? 'reply' : 'complete';
    if (ANSWER.has(r.intent) || r.intent === 'remind') return 'complete';
    if (!pv.deal) return promptOpen ? 'reply' : 'incomplete';
    if (promptOpen && !pv.displaced) return 'reply';
    const endsOnDeal = r.tail ? r.tail === 'deal' || r.tail === 'number' : r.kind != null || r.amount != null || r.lines.length > 0;
    return complete && endsOnDeal ? 'complete' : 'incomplete';
  }

  const api = {
    /** One Gemini reading for one utterance. meta: { text?, words?, at?, held? }. */
    apply(reading, meta = {}) {
      const at = nowOf(meta);
      const r = readingOf(reading, env());
      if (r.final) final(r, at, meta); else interim(r, at);
      return view();
    },
    /** A chip or face tapped. who: customer id (or { id } / { newName }); kind; amount; items: [{ name, qty, unit }];
     *  suggestion: accept the usual deal; waiting: the id of a waiting deal to bring to the front. */
    tap(slot, value) {
      const at = nowOf();
      fresh();
      if (slot === 'waiting') {
        const i = S.waiting.findIndex((w) => w.id === Number(value));
        if (i >= 0) { const [w] = S.waiting.splice(i, 1); if (S.deal) S.waiting.push(S.deal); S.deal = w; w.told = { ready: false, ask: null }; emit('resumed'); }
        settle(at); return view();
      }
      if (slot === 'suggestion') {
        const sg = S.deal && suggestionOf(S.deal, at);
        if (sg) acceptSuggestion(S.deal, sg, at);
        settle(at); return view();
      }
      const d = S.deal || (S.deal = blankDeal(S.nextId++, at));
      const changed = [];
      if (slot === 'who') {
        const id = typeof value === 'object' && value ? value.id : value;
        const w = id != null && env().customers.has(String(id)) ? { id: String(id), newName: null }
          : value && typeof value === 'object' && nameOk(value.newName) ? { id: null, newName: value.newName.trim() } : null;
        if (w) { if (hasWho(d) && !sameWho(d.who, w)) changed.push('who'); d.who = { ...w, sure: 1, src: 'tap', guess: null }; }
      } else if (slot === 'kind' && KINDS.has(value)) {
        if (d.kind.value === 'order' && value !== 'order') d.status = value === 'credit' ? 'khata' : 'paid';
        else { if (d.kind.value && d.kind.value !== value) changed.push('kind'); d.kind = { value, sure: 1, src: 'tap' }; }
      } else if (slot === 'amount') {
        const a = amountOf(value);
        if (a.amount != null) { if (d.amount.value != null && d.amount.value !== a.amount) changed.push('amount'); d.amount = { value: a.amount, sure: 1, src: 'tap' }; d.phoneHeard = false; }
      } else if (slot === 'items') {
        for (const it of cleanItems(value)) { const x = d.items.find((y) => y.name.toLowerCase() === it.name.toLowerCase()); if (x) Object.assign(x, it); else d.items.push(it); }
      }
      changed.forEach((c) => emit('corrected:' + c));
      ticks(d, at, changed);
      settle(at);
      return view();
    },
    /** Save the open deal when it is ready (a tap on the card, or "haan" read by the app itself). */
    confirm() {
      const at = nowOf();
      fresh();
      const d = S.deal;
      if (d && d.kind.value === 'order' && !d.done && d.lines.length) d.done = true;
      else if (d && isReady(d, at)) { save(at); return view(); }
      settle(at);
      return view();
    },
    /** Drop the open deal (the newest waiting one comes back); with none open, soon after a save: undo. */
    cancel() {
      const at = nowOf();
      fresh();
      if (S.deal) drop(at); else { undoLast(at); settle(at); }
      return view();
    },
    /** Nothing open, nothing waiting. Saves stay remembered for the 'double' guard. */
    reset() {
      fresh();
      S.deal = null; S.waiting = []; S.state = 'idle'; S.ticked = { id: null }; S.lastInterim = null;
      return view();
    },
    snapshot: () => view(),
    /** New state from the app (customers, entries, menu, business, lang, now). A new lang is the app's choice: it wins. */
    setContext(patch = {}) {
      Object.assign(C, patch);
      if ('lang' in patch && isLang(patch.lang)) { S.lang = patch.lang; S.streak = null; }
      return view();
    },
    context: () => contextOf(),
  };

  // ---- what Gemini is told with each utterance
  function contextOf() {
    const at = nowOf();
    const lang = S.lang;
    const brief = (d) => d && {
      who: { id: d.who.id, name: customer(d.who.id)?.name || null, newName: d.who.newName },
      kind: kindOf(d, at).value, amount: d.kind.value === 'order' ? orderTotal(d) : d.amount.value,
      items: d.items.map((i) => ({ ...i })), lines: d.lines.map((l) => ({ ...l })),
      missing: missingOf(d, at), ready: isReady(d, at),
    };
    const prompt = S.deal ? promptOf(S.deal, at, lang) : null;
    const sg = S.deal ? suggestionOf(S.deal, at) : null;
    const ids = new Set([S.deal?.who.id, ...S.waiting.map((w) => w.who.id), S.saves[S.saves.length - 1]?.whoId].filter(Boolean));
    const last = S.saves[S.saves.length - 1];
    return {
      v: 1, lang, business: C.business === 'restaurant' ? 'restaurant' : 'kirana', state: S.state,
      asked: prompt ? { slot: prompt.slot, text: prompt.text } : null,
      open: brief(S.deal) || null,
      suggestion: sg ? { kind: sg.kind, amount: sg.amount, items: sg.items, note: sg.note } : null,
      waiting: S.waiting.map((w) => ({ who: { id: w.who.id, name: customer(w.who.id)?.name || null, newName: w.who.newName }, kind: kindOf(w, at).value, amount: w.amount.value })),
      lastSaved: last ? { whoId: last.whoId, newName: last.newName, kind: last.kind, amount: last.amount, secondsAgo: Math.max(0, Math.round((at - last.at) / 1000)) } : null,
      customers: [...ids].slice(0, 5).map((id) => {
        const c = customer(id), p = priorsFor(id, entries(), at);
        return { id, no: c?.no ?? null, name: c?.name || null, nameDev: c?.nameDev || null, usualKind: p.usualKind, usualAmount: p.usualAmount,
          usualItems: p.usualItems.map((i) => i.name), lastDays: p.lastAt == null ? null : Math.floor((at - p.lastAt) / 864e5) };
      }),
    };
  }

  return api;
}

/** The compact JSON the server sends Gemini with each utterance: the open deal, the question last asked, the waiting
 *  deals, the app language and the priors of the customers in play. */
export const dealContext = (session) => session.context();

// ---------------------------------------------------------------- the iOS bridge (JSON in, JSON out)
// JavaScriptCore's call(name, argsJSON) passes plain JSON, so a session lives here under a handle. ctx.now may be a
// number (ms) there; meta.at sets the time of a reading.
const OPEN = new Map();
let HANDLES = 0;
export function sessionOpen(ctx = {}) { const id = 'h' + (++HANDLES); OPEN.set(id, createSession(ctx)); return id; }
const withSession = (id, fn) => { const s = OPEN.get(id); if (!s) throw new Error('no session ' + id); return fn(s); };
export const sessionApply = (id, reading, meta) => withSession(id, (s) => s.apply(reading, meta || {}));
export const sessionTap = (id, slot, value) => withSession(id, (s) => s.tap(slot, value));
export const sessionConfirm = (id) => withSession(id, (s) => s.confirm());
export const sessionCancel = (id) => withSession(id, (s) => s.cancel());
export const sessionReset = (id) => withSession(id, (s) => s.reset());
export const sessionSnapshot = (id) => withSession(id, (s) => s.snapshot());
export const sessionSet = (id, patch) => withSession(id, (s) => s.setContext(patch || {}));
export const sessionContext = (id) => withSession(id, (s) => s.context());
export function sessionClose(id) { return OPEN.delete(id); }
