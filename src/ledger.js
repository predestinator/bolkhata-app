// Customers and their numbers, seed data, balances, totals, spoken replies, reminders and UPI links. No DOM.
import { categorize } from './categories.js';
import { LANG, scriptLang } from './langs.js';

export const MAX_NO = 999;
export const SEED_CUSTOMERS = [
  { id: 'c1', no: 1, name: 'Ramesh Patil', nameDev: 'रमेश पाटील', lang: 'mr', phone: '9800000001' },
  { id: 'c2', no: 2, name: 'Sunita Jadhav', nameDev: 'सुनीता जाधव', lang: 'mr', phone: '9800000002' },
  { id: 'c3', no: 3, name: 'Imran Shaikh', nameDev: 'इमरान शेख', lang: 'hi', phone: '9800000003' },
  { id: 'c4', no: 4, name: 'Ganesh Kulkarni', nameDev: 'गणेश कुलकर्णी', lang: 'mr', phone: '9800000004' },
  { id: 'c5', no: 5, name: 'Meena Deshmukh', nameDev: 'मीना देशमुख', lang: 'hi', phone: '9800000005' },
  { id: 'c6', no: 6, name: 'Babulal Yadav', nameDev: 'बाबूलाल यादव', lang: 'hi', phone: '9800000006' },
  { id: 'c7', no: 7, name: 'Lakshmi Naik', nameDev: 'लक्ष्मी नाईक', lang: 'mr', phone: '9800000007' },
];
// [customerId, daysAgo, hour, type, amount, note]
const SEED_ROWS = [
  ['c1', 18, 10, 'credit', 240, '2 kg तांदूळ, 1 kg साखर'], ['c1', 12, 18, 'credit', 180, '1 L तेल'], ['c1', 7, 11, 'payment', 300, ''], ['c1', 3, 9, 'credit', 95, '1 packet चहा'],
  ['c2', 20, 12, 'credit', 450, '5 kg पीठ'], ['c2', 14, 17, 'credit', 160, '1 kg डाळ'], ['c2', 9, 10, 'payment', 200, ''], ['c2', 2, 19, 'credit', 120, '12 अंडी'],
  ['c3', 16, 9, 'credit', 600, '1 L घी'], ['c3', 10, 13, 'credit', 85, '2 साबुन'], ['c3', 5, 16, 'payment', 500, ''], ['c3', 1, 20, 'credit', 210, '3 kg आलू, 2 kg प्याज'],
  ['c4', 21, 11, 'credit', 1200, 'महिन्याचा किराणा'], ['c4', 13, 15, 'payment', 700, ''], ['c4', 6, 18, 'credit', 140, '2 packet मॅगी, 1 बिस्किट'], ['c4', 2, 8, 'credit', 60, '1 kg मीठ'],
  ['c5', 19, 10, 'credit', 320, '2 kg चीनी, 1 kg दाल'], ['c5', 11, 9, 'credit', 75, '1 L दूध, ब्रेड'], ['c5', 4, 17, 'payment', 250, ''], ['c5', 1, 11, 'credit', 180, '1 kg बेसन, पोहा'],
  ['c6', 26, 10, 'credit', 900, '1 bag खाद'], ['c6', 15, 12, 'credit', 199, 'jio recharge'], ['c6', 8, 18, 'payment', 600, ''], ['c6', 0, 9, 'credit', 45, 'दवाई'],
  ['c7', 24, 16, 'credit', 350, 'मसाला, हळद'], ['c7', 17, 11, 'credit', 60, '2 बल्ब'], ['c7', 4, 10, 'credit', 110, 'केळी'], ['c7', 0, 8, 'payment', 200, ''],
];
export function seedEntries(now = Date.now()) {
  const base = new Date(now); base.setHours(0, 0, 0, 0);
  return SEED_ROWS.map(([customerId, d, h, type, amount, note], i) => {
    const at = new Date(base.getTime() - d * 864e5);
    at.setHours(d === 0 ? Math.min(h, new Date(now).getHours()) : h, 0, 0, 0); // today's seed rows never land in the future
    const e = { id: 'seed' + (i + 1), customerId, type, amount, items: [], note, raw: '', at: at.toISOString() };
    return { ...e, cat: categorize(e) };
  });
}
export const DEFAULT_SETTINGS = Object.freeze({ shop: 'Shree Ganesh Kirana', vpa: 'shreeganesh@upi', speak: true, lang: 'hi', stt: 'auto', autoListen: true,
  handsFree: false, touchSpeak: true, awake: true, ai: true, sound: true, owner: '', phone: '', onboarded: false,
  business: 'kirana', defaultLang: null }); // business 'kirana' | 'restaurant'; defaultLang: the owner's language (null: 'en')
/** The kirana demo book (state v3: a kirana keeps an empty menu and no orders). */
export function freshState(now = Date.now()) {
  return { v: 3, customers: SEED_CUSTOMERS.map((c) => ({ ...c })), entries: seedEntries(now), menu: [], orders: [],
    settings: { ...DEFAULT_SETTINGS } };
}
/** Lowest free number 1..999, or null when full. */
export function nextNumber(customers) {
  const used = new Set(customers.map((c) => c.no));
  for (let n = 1; n <= MAX_NO; n++) if (!used.has(n)) return n;
  return null;
}
export const byNumber = (customers, no) => customers.find((c) => c.no === Number(no)) || null;
export function makeCustomer({ name, nameDev = null, phone = '', lang = 'hi' }, customers, now = new Date()) {
  const no = nextNumber(customers);
  if (no == null) throw new Error('Customer list is full (999)');
  return { id: 'c' + now.getTime().toString(36) + Math.random().toString(36).slice(2, 5), no, name, nameDev, phone: String(phone || '').replace(/\D/g, '').slice(-10), lang, createdAt: now.toISOString() };
}
/** Migrate a v1 state (no numbers) to v2. */
export function migrate(s) {
  if (!s || !Array.isArray(s.customers)) return null;
  const out = { ...s, v: 2, customers: [], entries: (s.entries || []).map((e) => ({ ...e, cat: e.cat || categorize(e) })) };
  for (const c of s.customers) out.customers.push(c.no ? c : { ...c, no: nextNumber(out.customers) });
  out.settings = { ...DEFAULT_SETTINGS, ...(s.settings || {}) };
  return out;
}

export const signed = (e) => (e.type === 'credit' ? e.amount : -e.amount);
export const balanceOf = (entries, id) => entries.filter((e) => e.customerId === id).reduce((s, e) => s + signed(e), 0);
export const dayKey = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
export function totals(entries, from, to) {
  let credit = 0, payment = 0, count = 0;
  for (const e of entries) { const t = new Date(e.at).getTime(); if (t >= from.getTime() && t < to.getTime()) { count++; if (e.type === 'credit') credit += e.amount; else payment += e.amount; } }
  return { credit, payment, count };
}
/** Range for 'today' | 'week' (Mon-Sun) | 'month'. */
export function periodRange(kind, now = new Date()) {
  const d = new Date(now); d.setHours(0, 0, 0, 0);
  if (kind === 'today') return { from: d, to: new Date(d.getTime() + 864e5) };
  if (kind === 'week') { const from = new Date(d); from.setDate(d.getDate() - ((d.getDay() + 6) % 7)); const to = new Date(from); to.setDate(from.getDate() + 7); return { from, to }; }
  const from = new Date(d.getFullYear(), d.getMonth(), 1); return { from, to: new Date(d.getFullYear(), d.getMonth() + 1, 1) };
}
export function dues(customers, entries) {
  return customers.map((c) => ({ c, bal: balanceOf(entries, c.id) })).filter((x) => x.bal > 0).sort((a, b) => b.bal - a.bal);
}
export const inr = (n) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
/** A customer's native-script name when it is written in the script of lang (Devanagari for hi and mr), else the Latin one. */
export function displayName(c, lang) { return c.nameDev && scriptLang(c.nameDev) === (lang === 'hi' || lang === 'mr' ? 'hi' : lang) ? c.nameDev : c.name; }

const paise = (n) => Math.round(n * 100) / 100;
/**
 * The day's close for the local day containing now: credit given and money received (total and count), the net change
 * in dues, who paid (up to 8, biggest first), who took the most credit (top 3), and the dues outstanding at the close
 * (every entry up to the end of that day). With restaurant orders (a non-empty orders list) also sales: the orders paid
 * that day, { total, count }; orders put on a khata are already in credit through their entries. Pure: changes nothing.
 * Plain JSON out, so the iOS engine can call it too.
 */
export function dayEnd(customers, entries, now = new Date(), orders = []) {
  const { from, to } = periodRange('today', now);
  const lo = from.getTime(), hi = to.getTime();
  const byId = new Map(customers.map((c) => [c.id, c]));
  const credit = { total: 0, count: 0 }, payment = { total: 0, count: 0 };
  const took = new Map(), paid = new Map();
  for (const e of entries) {
    const t = new Date(e.at).getTime();
    if (!(t >= lo && t < hi)) continue;
    const out = e.type === 'credit';
    const side = out ? credit : payment, who = out ? took : paid;
    side.total += e.amount; side.count++;
    const row = who.get(e.customerId) || { amount: 0, count: 0 };
    row.amount += e.amount; row.count++;
    who.set(e.customerId, row);
  }
  const people = (m) => [...m].map(([id, r]) => {
    const c = byId.get(id);
    return { id, no: c?.no ?? null, name: c?.name || '?', nameDev: c?.nameDev || null, amount: paise(r.amount), count: r.count };
  }).sort((a, b) => b.amount - a.amount || (a.no ?? Infinity) - (b.no ?? Infinity));
  const owing = dues(customers, entries.filter((e) => new Date(e.at).getTime() < hi));
  const payers = people(paid), takers = people(took);
  credit.total = paise(credit.total); payment.total = paise(payment.total);
  const out = {
    date: dayKey(from), credit, payment, count: credit.count + payment.count, net: paise(credit.total - payment.total),
    payers: payers.slice(0, 8), payerCount: payers.length, takers: takers.slice(0, 3), takerCount: takers.length,
    due: paise(owing.reduce((s, x) => s + x.bal, 0)), dueCount: owing.length,
  };
  if (Array.isArray(orders) && orders.length) {
    const sales = { total: 0, count: 0 };
    for (const o of orders) {
      const t = new Date(o?.at).getTime();
      if (o?.status !== 'paid' || !(t >= lo && t < hi)) continue;
      sales.total += Number(o.total) || 0; sales.count++;
    }
    sales.total = paise(sales.total);
    out.sales = sales;
  }
  return out;
}

// ---------- spoken replies, in every language of src/langs.js ----------
// One object per message with all languages side by side. A language missing from an object falls back to English.
// Customer names sit at the front, set off by a comma, so no case ending has to be glued onto a Latin-script name.
const T = (lang, o) => o[lang] ?? o.en;
const locale = (lang) => (LANG[lang] ? LANG[lang].bcp47 : 'en-IN');
const DANDA = new Set(['hi', 'bn', 'or', 'pa']);              // scripts that end a sentence with । (Marathi uses a full stop)
const stop = (lang) => (DANDA.has(lang) ? '।' : '.');
export function balanceReply(c, bal, lang) {
  const n = displayName(c, lang), a = inr(Math.abs(bal));
  if (bal > 0) return T(lang, {
    hi: `${n} का ${a} बाकी है।`, mr: `${n} यांचे ${a} बाकी आहे.`, en: `${n} owes ${a}.`,
    bn: `${n}, ${a} বাকি আছে।`, te: `${n}, ${a} బాకీ ఉంది.`, ta: `${n}, ${a} பாக்கி உள்ளது.`, gu: `${n}, ${a} બાકી છે.`,
    kn: `${n}, ${a} ಬಾಕಿ ಇದೆ.`, or: `${n}, ${a} ବାକି ଅଛି।`, ml: `${n}, ${a} ബാക്കിയുണ്ട്.`, pa: `${n} ਦਾ ${a} ਬਾਕੀ ਹੈ।`,
  });
  if (bal < 0) return T(lang, {
    hi: `${n} के ${a} एडवांस जमा हैं।`, mr: `${n} यांचे ${a} आगाऊ जमा आहेत.`, en: `${n} has ${a} in advance.`,
    bn: `${n}, ${a} অগ্রিম জমা আছে।`, te: `${n}, ${a} అడ్వాన్స్ జమ ఉంది.`, ta: `${n}, ${a} முன்பணம் உள்ளது.`, gu: `${n}, ${a} એડવાન્સ જમા છે.`,
    kn: `${n}, ${a} ಮುಂಗಡ ಜಮಾ ಇದೆ.`, or: `${n}, ${a} ଅଗ୍ରିମ ଜମା ଅଛି।`, ml: `${n}, ${a} അഡ്വാൻസ് ഉണ്ട്.`, pa: `${n} ਦੇ ${a} ਐਡਵਾਂਸ ਜਮ੍ਹਾ ਹਨ।`,
  });
  return T(lang, {
    hi: `${n} का कुछ भी बाकी नहीं है।`, mr: `${n} यांचे काहीही बाकी नाही.`, en: `${n} owes nothing.`,
    bn: `${n}, কিছুই বাকি নেই।`, te: `${n}, ఏమీ బాకీ లేదు.`, ta: `${n}, எந்தப் பாக்கியும் இல்லை.`, gu: `${n}, કંઈ બાકી નથી.`,
    kn: `${n}, ಏನೂ ಬಾಕಿ ಇಲ್ಲ.`, or: `${n}, କିଛି ବାକି ନାହିଁ।`, ml: `${n}, ഒന്നും ബാക്കിയില്ല.`, pa: `${n} ਦਾ ਕੁਝ ਵੀ ਬਾਕੀ ਨਹੀਂ।`,
  });
}
const PERIOD_WORDS = {
  today: { hi: 'आज', mr: 'आज', en: 'Today', bn: 'আজ', te: 'ఈరోజు', ta: 'இன்று', gu: 'આજે', kn: 'ಇಂದು', or: 'ଆଜି', ml: 'ഇന്ന്', pa: 'ਅੱਜ' },
  week: { hi: 'इस हफ़्ते', mr: 'या आठवड्यात', en: 'This week', bn: 'এই সপ্তাহে', te: 'ఈ వారం', ta: 'இந்த வாரம்', gu: 'આ અઠવાડિયે', kn: 'ಈ ವಾರ', or: 'ଏହି ସପ୍ତାହରେ', ml: 'ഈ ആഴ്ച', pa: 'ਇਸ ਹਫ਼ਤੇ' },
  month: { hi: 'इस महीने', mr: 'या महिन्यात', en: 'This month', bn: 'এই মাসে', te: 'ఈ నెల', ta: 'இந்த மாதம்', gu: 'આ મહિને', kn: 'ಈ ತಿಂಗಳು', or: 'ଏହି ମାସରେ', ml: 'ഈ മാസം', pa: 'ਇਸ ਮਹੀਨੇ' },
};
export function periodReply(kind, t, lang) {
  const w = T(lang, PERIOD_WORDS[kind] || PERIOD_WORDS.today), c = inr(t.credit), p = inr(t.payment);
  return T(lang, {
    hi: `${w} ${c} उधार गया, ${p} जमा आया।`,
    mr: `${w} ${c} उधार गेले, ${p} जमा झाले.`,
    en: `${w}: ${c} given on credit, ${p} received.`,
    bn: `${w} ${c} ধার গেছে, ${p} জমা এসেছে।`,
    te: `${w} ${c} అప్పు ఇచ్చారు, ${p} జమ అయింది.`,
    ta: `${w} ${c} கடன் கொடுத்தீர்கள், ${p} வரவு வந்தது.`,
    gu: `${w} ${c} ઉધાર ગયું, ${p} જમા આવ્યા.`,
    kn: `${w} ${c} ಸಾಲ ಕೊಟ್ಟಿದ್ದೀರಿ, ${p} ಜಮಾ ಆಗಿದೆ.`,
    or: `${w} ${c} ଧାର ଗଲା, ${p} ଜମା ଆସିଲା।`,
    ml: `${w} ${c} കടം കൊടുത്തു, ${p} വരവ് വന്നു.`,
    pa: `${w} ${c} ਉਧਾਰ ਗਿਆ, ${p} ਜਮ੍ਹਾ ਆਇਆ।`,
  });
}
export function duesReply(list, lang) {
  const sum = inr(list.reduce((s, x) => s + x.bal, 0)), k = list.length, top = list[0];
  const tn = top ? displayName(top.c, lang) : '', tb = top ? inr(top.bal) : '';
  return T(lang, {
    hi: `कुल ${sum} बाकी है, ${k} ग्राहकों पर।`, mr: `एकूण ${sum} बाकी आहे, ${k} ग्राहकांकडे.`, en: `${sum} pending from ${k} customers.`,
    bn: `মোট ${sum} বাকি, ${k} জন খদ্দেরের কাছে।`, te: `మొత్తం ${sum} బాకీ, ${k} మంది కస్టమర్ల దగ్గర.`,
    ta: `மொத்தம் ${sum} பாக்கி, ${k} வாடிக்கையாளர்களிடம்.`, gu: `કુલ ${sum} બાકી છે, ${k} ગ્રાહકો પાસે.`,
    kn: `ಒಟ್ಟು ${sum} ಬಾಕಿ ಇದೆ, ${k} ಗ್ರಾಹಕರಿಂದ.`, or: `ମୋଟ ${sum} ବାକି ଅଛି, ${k} ଜଣ ଗ୍ରାହକଙ୍କ ପାଖରେ।`,
    ml: `ആകെ ${sum} ബാക്കിയുണ്ട്, ${k} ഇടപാടുകാരിൽ നിന്ന്.`, pa: `ਕੁੱਲ ${sum} ਬਾਕੀ ਹੈ, ${k} ਗਾਹਕਾਂ ਵੱਲ।`,
  }) + (top ? T(lang, {
    hi: ` सबसे ज़्यादा ${tn}, ${tb}।`, mr: ` सर्वात जास्त ${tn}, ${tb}.`, en: ` Highest: ${tn}, ${tb}.`,
    bn: ` সবচেয়ে বেশি ${tn}, ${tb}।`, te: ` ఎక్కువ బాకీ: ${tn}, ${tb}.`, ta: ` அதிகம்: ${tn}, ${tb}.`, gu: ` સૌથી વધુ ${tn}, ${tb}.`,
    kn: ` ಹೆಚ್ಚು ಬಾಕಿ: ${tn}, ${tb}.`, or: ` ସବୁଠୁ ବେଶି ${tn}, ${tb}।`, ml: ` കൂടുതൽ: ${tn}, ${tb}.`, pa: ` ਸਭ ਤੋਂ ਵੱਧ ${tn}, ${tb}।`,
  }) : '');
}
/** The day end in one short spoken summary (see dayEnd). */
/** "Sales ₹2,340 from 9 paid orders." in lang (restaurants), or '' when no order was paid that day. */
export function salesReply(s, lang) {
  const n = s?.sales?.count || 0;
  if (!n) return '';
  const t = inr(s.sales.total);
  return T(lang, {
    hi: `आज ${n} ऑर्डर से ${t} की बिक्री हुई।`, mr: `आज ${n} ऑर्डरमधून ${t} ची विक्री झाली.`, en: `Sales ${t} from ${n} paid ${n === 1 ? 'order' : 'orders'}.`,
    bn: `আজ ${n}টি অর্ডারে ${t} বিক্রি হয়েছে।`, te: `ఈరోజు ${n} ఆర్డర్లతో ${t} అమ్మకం జరిగింది.`, ta: `இன்று ${n} ஆர்டர்களில் ${t} விற்பனை ஆனது.`,
    gu: `આજે ${n} ઓર્ડરથી ${t}નું વેચાણ થયું.`, kn: `ಇಂದು ${n} ಆರ್ಡರ್‌ಗಳಿಂದ ${t} ಮಾರಾಟ ಆಗಿದೆ.`, or: `ଆଜି ${n}ଟି ଅର୍ଡରରୁ ${t} ବିକ୍ରି ହେଲା।`,
    ml: `ഇന്ന് ${n} ഓർഡറുകളിൽ നിന്ന് ${t} വിൽപ്പന നടന്നു.`, pa: `ਅੱਜ ${n} ਆਰਡਰਾਂ ਤੋਂ ${t} ਦੀ ਵਿਕਰੀ ਹੋਈ।`,
  });
}
export function dayEndReply(s, lang) {
  const sales = salesReply(s, lang);
  const ledger = ledgerReply(s, lang);
  return sales ? `${sales} ${ledger}` : ledger;
}
function ledgerReply(s, lang) {
  const d = inr(s.due);
  if (!s.count) return T(lang, {
    hi: `आज कोई एंट्री नहीं हुई। कुल बाकी ${d}।`, mr: `आज एकही नोंद झाली नाही. एकूण बाकी ${d}.`, en: `No entries today. Total due ${d}.`,
    bn: `আজ কোনো এন্ট্রি হয়নি। মোট বাকি ${d}।`, te: `ఈరోజు ఎంట్రీలు ఏవీ లేవు. మొత్తం బాకీ ${d}.`, ta: `இன்று பதிவுகள் எதுவும் இல்லை. மொத்த பாக்கி ${d}.`,
    gu: `આજે કોઈ એન્ટ્રી નથી થઈ. કુલ બાકી ${d}.`, kn: `ಇಂದು ಯಾವುದೇ ಎಂಟ್ರಿ ಆಗಿಲ್ಲ. ಒಟ್ಟು ಬಾಕಿ ${d}.`, or: `ଆଜି କୌଣସି ଏଣ୍ଟ୍ରି ହୋଇନାହିଁ। ମୋଟ ବାକି ${d}।`,
    ml: `ഇന്ന് എൻട്രികളൊന്നുമില്ല. ആകെ ബാക്കി ${d}.`, pa: `ਅੱਜ ਕੋਈ ਐਂਟਰੀ ਨਹੀਂ ਹੋਈ। ਕੁੱਲ ਬਾਕੀ ${d}।`,
  });
  const c = inr(s.credit.total), p = inr(s.payment.total), n = inr(Math.abs(s.net));
  const move = T(lang, s.net > 0 ? {
    hi: `बाकी ${n} बढ़ा।`, mr: `बाकी ${n} ने वाढली.`, en: `Dues up ${n}.`, bn: `বাকি ${n} বেড়েছে।`, te: `బాకీ ${n} పెరిగింది.`, ta: `பாக்கி ${n} கூடியது.`,
    gu: `બાકી ${n} વધ્યું.`, kn: `ಬಾಕಿ ${n} ಹೆಚ್ಚಾಯಿತು.`, or: `ବାକି ${n} ବଢ଼ିଲା।`, ml: `ബാക്കി ${n} കൂടി.`, pa: `ਬਾਕੀ ${n} ਵਧਿਆ।`,
  } : s.net < 0 ? {
    hi: `बाकी ${n} घटा।`, mr: `बाकी ${n} ने कमी झाली.`, en: `Dues down ${n}.`, bn: `বাকি ${n} কমেছে।`, te: `బాకీ ${n} తగ్గింది.`, ta: `பாக்கி ${n} குறைந்தது.`,
    gu: `બાકી ${n} ઘટ્યું.`, kn: `ಬಾಕಿ ${n} ಕಡಿಮೆಯಾಯಿತು.`, or: `ବାକି ${n} କମିଲା।`, ml: `ബാക്കി ${n} കുറഞ്ഞു.`, pa: `ਬਾਕੀ ${n} ਘਟਿਆ।`,
  } : {
    hi: 'बाकी उतना ही रहा।', mr: 'बाकी तेवढीच राहिली.', en: 'Dues unchanged.', bn: 'বাকি একই আছে।', te: 'బాకీ అంతే ఉంది.', ta: 'பாக்கி அப்படியே உள்ளது.',
    gu: 'બાકી એટલું જ રહ્યું.', kn: 'ಬಾಕಿ ಅಷ್ಟೇ ಇದೆ.', or: 'ବାକି ସେତିକି ରହିଲା।', ml: 'ബാക്കി മാറിയില്ല.', pa: 'ਬਾਕੀ ਓਨਾ ਹੀ ਰਿਹਾ।',
  });
  return T(lang, {
    hi: `आज का हिसाब: ${c} उधार गया, ${p} जमा आया। ${move} कुल बाकी ${d}।`,
    mr: `आजचा हिशोब: ${c} उधार गेले, ${p} जमा झाले. ${move} एकूण बाकी ${d}.`,
    en: `Today: ${c} given on credit, ${p} received. ${move} Total due ${d}.`,
    bn: `আজকের হিসাব: ${c} ধার গেছে, ${p} জমা এসেছে। ${move} মোট বাকি ${d}।`,
    te: `ఈరోజు లెక్క: ${c} అప్పు ఇచ్చారు, ${p} జమ అయింది. ${move} మొత్తం బాకీ ${d}.`,
    ta: `இன்றைய கணக்கு: ${c} கடன் கொடுத்தீர்கள், ${p} வரவு வந்தது. ${move} மொத்த பாக்கி ${d}.`,
    gu: `આજનો હિસાબ: ${c} ઉધાર ગયું, ${p} જમા આવ્યા. ${move} કુલ બાકી ${d}.`,
    kn: `ಇಂದಿನ ಲೆಕ್ಕ: ${c} ಸಾಲ ಕೊಟ್ಟಿದ್ದೀರಿ, ${p} ಜಮಾ ಆಗಿದೆ. ${move} ಒಟ್ಟು ಬಾಕಿ ${d}.`,
    or: `ଆଜିର ହିସାବ: ${c} ଧାର ଗଲା, ${p} ଜମା ଆସିଲା। ${move} ମୋଟ ବାକି ${d}।`,
    ml: `ഇന്നത്തെ കണക്ക്: ${c} കടം കൊടുത്തു, ${p} വരവ് വന്നു. ${move} ആകെ ബാക്കി ${d}.`,
    pa: `ਅੱਜ ਦਾ ਹਿਸਾਬ: ${c} ਉਧਾਰ ਗਿਆ, ${p} ਜਮ੍ਹਾ ਆਇਆ। ${move} ਕੁੱਲ ਬਾਕੀ ${d}।`,
  });
}
const DAY_END_WORDS = {
  hi: { title: 'दिन का हिसाब', credit: 'उधार दिया', paid: 'जमा आया', up: 'बाकी बढ़ा', down: 'बाकी घटा', same: 'बाकी उतना ही', payers: 'आज जमा करने वाले', takers: 'आज सबसे ज़्यादा उधार', more: (k) => `और ${k}`, n: (k) => `${k} एंट्री`, due: 'कुल बाकी', cust: 'ग्राहक', sales: 'बिक्री', orders: (k) => `${k} ऑर्डर` },
  mr: { title: 'दिवसाचा हिशोब', credit: 'उधार दिले', paid: 'जमा झाले', up: 'बाकी वाढली', down: 'बाकी कमी झाली', same: 'बाकी तेवढीच', payers: 'आज पैसे भरणारे', takers: 'आज सर्वात जास्त उधार', more: (k) => `आणखी ${k}`, n: (k) => `${k} ${k === 1 ? 'नोंद' : 'नोंदी'}`, due: 'एकूण बाकी', cust: 'ग्राहक', sales: 'विक्री', orders: (k) => `${k} ऑर्डर` },
  en: { title: 'Day end', credit: 'Credit given', paid: 'Received', up: 'Dues up', down: 'Dues down', same: 'Dues unchanged', payers: 'Paid today', takers: 'Most credit today', more: (k) => `${k} more`, n: (k) => `${k} ${k === 1 ? 'entry' : 'entries'}`, due: 'Total due', cust: 'customers', sales: 'Sales', orders: (k) => `${k} paid ${k === 1 ? 'order' : 'orders'}` },
  bn: { title: 'দিনের হিসাব', credit: 'ধার দেওয়া', paid: 'জমা এসেছে', up: 'বাকি বেড়েছে', down: 'বাকি কমেছে', same: 'বাকি একই', payers: 'আজ যাঁরা জমা দিলেন', takers: 'আজ সবচেয়ে বেশি ধার', more: (k) => `আরও ${k} জন`, n: (k) => `${k}টি এন্ট্রি`, due: 'মোট বাকি', cust: 'জন খদ্দের', sales: 'বিক্রি', orders: (k) => `${k}টি অর্ডার` },
  te: { title: 'రోజు లెక్క', credit: 'ఇచ్చిన అప్పు', paid: 'వచ్చిన జమ', up: 'బాకీ పెరిగింది', down: 'బాకీ తగ్గింది', same: 'బాకీ అంతే', payers: 'ఈరోజు జమ చేసినవారు', takers: 'ఈరోజు ఎక్కువ అప్పు', more: (k) => `ఇంకా ${k} మంది`, n: (k) => `${k} ${k === 1 ? 'ఎంట్రీ' : 'ఎంట్రీలు'}`, due: 'మొత్తం బాకీ', cust: 'మంది కస్టమర్లు', sales: 'అమ్మకాలు', orders: (k) => `${k} ఆర్డర్లు` },
  ta: { title: 'நாள் கணக்கு', credit: 'கொடுத்த கடன்', paid: 'வந்த வரவு', up: 'பாக்கி கூடியது', down: 'பாக்கி குறைந்தது', same: 'பாக்கி அப்படியே', payers: 'இன்று பணம் கட்டியவர்கள்', takers: 'இன்று அதிக கடன்', more: (k) => `இன்னும் ${k} பேர்`, n: (k) => `${k} ${k === 1 ? 'பதிவு' : 'பதிவுகள்'}`, due: 'மொத்த பாக்கி', cust: 'வாடிக்கையாளர்கள்', sales: 'விற்பனை', orders: (k) => `${k} ஆர்டர்கள்` },
  gu: { title: 'દિવસનો હિસાબ', credit: 'ઉધાર આપ્યું', paid: 'જમા આવ્યા', up: 'બાકી વધ્યું', down: 'બાકી ઘટ્યું', same: 'બાકી એટલું જ', payers: 'આજે જમા કરનારા', takers: 'આજે સૌથી વધુ ઉધાર', more: (k) => `બીજા ${k}`, n: (k) => `${k} એન્ટ્રી`, due: 'કુલ બાકી', cust: 'ગ્રાહક', sales: 'વેચાણ', orders: (k) => `${k} ઓર્ડર` },
  kn: { title: 'ದಿನದ ಲೆಕ್ಕ', credit: 'ಕೊಟ್ಟ ಸಾಲ', paid: 'ಬಂದ ಜಮಾ', up: 'ಬಾಕಿ ಹೆಚ್ಚಾಯಿತು', down: 'ಬಾಕಿ ಕಡಿಮೆಯಾಯಿತು', same: 'ಬಾಕಿ ಅಷ್ಟೇ', payers: 'ಇಂದು ಹಣ ಕಟ್ಟಿದವರು', takers: 'ಇಂದು ಹೆಚ್ಚು ಸಾಲ', more: (k) => `ಇನ್ನೂ ${k} ಜನ`, n: (k) => `${k} ಎಂಟ್ರಿ`, due: 'ಒಟ್ಟು ಬಾಕಿ', cust: 'ಗ್ರಾಹಕರು', sales: 'ಮಾರಾಟ', orders: (k) => `${k} ಆರ್ಡರ್` },
  or: { title: 'ଦିନର ହିସାବ', credit: 'ଧାର ଦିଆଗଲା', paid: 'ଜମା ଆସିଲା', up: 'ବାକି ବଢ଼ିଲା', down: 'ବାକି କମିଲା', same: 'ବାକି ସେତିକି', payers: 'ଆଜି ଜମା କରିଥିବା ଲୋକ', takers: 'ଆଜି ସବୁଠୁ ବେଶି ଧାର', more: (k) => `ଆଉ ${k} ଜଣ`, n: (k) => `${k}ଟି ଏଣ୍ଟ୍ରି`, due: 'ମୋଟ ବାକି', cust: 'ଜଣ ଗ୍ରାହକ', sales: 'ବିକ୍ରି', orders: (k) => `${k}ଟି ଅର୍ଡର` },
  ml: { title: 'ദിവസത്തെ കണക്ക്', credit: 'കൊടുത്ത കടം', paid: 'വന്ന വരവ്', up: 'ബാക്കി കൂടി', down: 'ബാക്കി കുറഞ്ഞു', same: 'ബാക്കി മാറിയില്ല', payers: 'ഇന്ന് പണം തന്നവർ', takers: 'ഇന്ന് കൂടുതൽ കടം', more: (k) => `${k} പേർ കൂടി`, n: (k) => `${k} എൻട്രി`, due: 'ആകെ ബാക്കി', cust: 'ഇടപാടുകാർ', sales: 'വിൽപ്പന', orders: (k) => `${k} ഓർഡർ` },
  pa: { title: 'ਦਿਨ ਦਾ ਹਿਸਾਬ', credit: 'ਉਧਾਰ ਦਿੱਤਾ', paid: 'ਜਮ੍ਹਾ ਆਇਆ', up: 'ਬਾਕੀ ਵਧਿਆ', down: 'ਬਾਕੀ ਘਟਿਆ', same: 'ਬਾਕੀ ਓਨਾ ਹੀ', payers: 'ਅੱਜ ਜਮ੍ਹਾ ਕਰਨ ਵਾਲੇ', takers: 'ਅੱਜ ਸਭ ਤੋਂ ਵੱਧ ਉਧਾਰ', more: (k) => `ਹੋਰ ${k}`, n: (k) => `${k} ${k === 1 ? 'ਐਂਟਰੀ' : 'ਐਂਟਰੀਆਂ'}`, due: 'ਕੁੱਲ ਬਾਕੀ', cust: 'ਗਾਹਕ', sales: 'ਵਿਕਰੀ', orders: (k) => `${k} ਆਰਡਰ` },
};
/** The words of the day-end receipt, shared by the screen and the shared text. */
export const dayEndWords = (lang) => T(lang, DAY_END_WORDS);
/** The day end as plain text for WhatsApp or the share sheet, in the shop owner's language. */
export function dayEndText(s, shop, lang) {
  const w = T(lang, DAY_END_WORDS);
  const [y, m, d] = s.date.split('-').map(Number);
  const when = new Date(y, m - 1, d).toLocaleDateString(locale(lang), { day: 'numeric', month: 'long', year: 'numeric' });
  const who = (p) => `${p.no != null ? p.no + '. ' : ''}${displayName(p, lang)}: ${inr(p.amount)}`;
  const net = s.net > 0 ? `${w.up}: ${inr(s.net)}` : s.net < 0 ? `${w.down}: ${inr(-s.net)}` : w.same;
  const lines = [shop, `${w.title}, ${when}`, ''];
  if (s.sales) lines.push(`${w.sales || DAY_END_WORDS.en.sales}: ${inr(s.sales.total)} (${(w.orders || DAY_END_WORDS.en.orders)(s.sales.count)})`);
  lines.push(`${w.credit}: ${inr(s.credit.total)} (${w.n(s.credit.count)})`, `${w.paid}: ${inr(s.payment.total)} (${w.n(s.payment.count)})`, net);
  if (s.payers.length) lines.push('', `${w.payers}:`, ...s.payers.map(who), ...(s.payerCount > s.payers.length ? [w.more(s.payerCount - s.payers.length)] : []));
  if (s.takers.length) lines.push('', `${w.takers}:`, ...s.takers.map(who));
  lines.push('', `${w.due}: ${inr(s.due)} (${s.dueCount} ${w.cust})`);
  return lines.join('\n').trim();
}
const KIND_WORD = {
  credit: { hi: 'उधार', mr: 'उधार', en: 'credit', bn: 'ধার', te: 'అప్పు', ta: 'கடன்', gu: 'ઉધાર', kn: 'ಸಾಲ', or: 'ଧାର', ml: 'കടം', pa: 'ਉਧਾਰ' },
  payment: { hi: 'जमा', mr: 'जमा', en: 'paid', bn: 'জমা', te: 'జమ', ta: 'வரவு', gu: 'જમા', kn: 'ಜಮಾ', or: 'ଜମା', ml: 'വരവ്', pa: 'ਜਮ੍ਹਾ' },
};
export function savedReply(e, c, lang) {
  const n = displayName(c, lang), a = inr(e.amount);
  if (e.type === 'credit') return T(lang, {
    hi: `${n} के खाते में ${a} उधार लिखा।`, mr: `${n} यांच्या नावे ${a} लिहिले.`, en: `Added ${a} credit for ${n}.`,
    bn: `${n}, ${a} ধার লেখা হল।`, te: `${n}, ${a} అప్పు రాశాను.`, ta: `${n}, ${a} கடன் எழுதினேன்.`, gu: `${n}, ${a} ઉધાર લખ્યું.`,
    kn: `${n}, ${a} ಸಾಲ ಬರೆದೆ.`, or: `${n}, ${a} ଧାର ଲେଖିଲି।`, ml: `${n}, ${a} കടം എഴുതി.`, pa: `${n} ਦੇ ਖਾਤੇ ਵਿੱਚ ${a} ਉਧਾਰ ਲਿਖਿਆ।`,
  });
  return T(lang, {
    hi: `${n} के ${a} जमा किए।`, mr: `${n} यांचे ${a} जमा केले.`, en: `Recorded ${a} paid by ${n}.`,
    bn: `${n}, ${a} জমা হল।`, te: `${n}, ${a} జమ చేశాను.`, ta: `${n}, ${a} வரவு வைத்தேன்.`, gu: `${n}, ${a} જમા કર્યા.`,
    kn: `${n}, ${a} ಜಮಾ ಮಾಡಿದೆ.`, or: `${n}, ${a} ଜମା କଲି।`, ml: `${n}, ${a} വരവ് വച്ചു.`, pa: `${n} ਦੇ ${a} ਜਮ੍ਹਾ ਕੀਤੇ।`,
  });
}
export function entryQuestion(e, c, isNew, lang) {
  const n = displayName(c, lang), a = inr(e.amount), what = T(lang, e.type === 'credit' ? KIND_WORD.credit : KIND_WORD.payment), no = c.no;
  const nw = isNew ? T(lang, {
    hi: `नया ग्राहक, नंबर ${no}। `, mr: `नवीन ग्राहक, नंबर ${no}. `, en: `New customer, number ${no}. `,
    bn: `নতুন খদ্দের, নম্বর ${no}। `, te: `కొత్త కస్టమర్, నంబర్ ${no}. `, ta: `புதிய வாடிக்கையாளர், எண் ${no}. `, gu: `નવો ગ્રાહક, નંબર ${no}. `,
    kn: `ಹೊಸ ಗ್ರಾಹಕ, ನಂಬರ್ ${no}. `, or: `ନୂଆ ଗ୍ରାହକ, ନମ୍ବର ${no}। `, ml: `പുതിയ ഇടപാടുകാരൻ, നമ്പർ ${no}. `, pa: `ਨਵਾਂ ਗਾਹਕ, ਨੰਬਰ ${no}। `,
  }) : '';
  return nw + T(lang, {
    hi: `${n}, ${a} ${what}। सही है?`, mr: `${n}, ${a} ${what}. बरोबर आहे का?`, en: `${n}, ${a} ${what}. Is that right?`,
    bn: `${n}, ${a} ${what}। ঠিক আছে?`, te: `${n}, ${a} ${what}. సరేనా?`, ta: `${n}, ${a} ${what}. சரியா?`, gu: `${n}, ${a} ${what}. બરાબર છે?`,
    kn: `${n}, ${a} ${what}. ಸರಿಯೇ?`, or: `${n}, ${a} ${what}। ଠିକ୍ ଅଛି?`, ml: `${n}, ${a} ${what}. ശരിയാണോ?`, pa: `${n}, ${a} ${what}। ਠੀਕ ਹੈ?`,
  });
}
export const registerQuestion = (name, no, lang) => T(lang, {
  hi: `नया ग्राहक ${name}, नंबर ${no}। सही है?`, mr: `नवीन ग्राहक ${name}, नंबर ${no}. बरोबर आहे का?`, en: `New customer ${name}, number ${no}. Is that right?`,
  bn: `নতুন খদ্দের ${name}, নম্বর ${no}। ঠিক আছে?`, te: `కొత్త కస్టమర్ ${name}, నంబర్ ${no}. సరేనా?`, ta: `புதிய வாடிக்கையாளர் ${name}, எண் ${no}. சரியா?`,
  gu: `નવો ગ્રાહક ${name}, નંબર ${no}. બરાબર છે?`, kn: `ಹೊಸ ಗ್ರಾಹಕ ${name}, ನಂಬರ್ ${no}. ಸರಿಯೇ?`, or: `ନୂଆ ଗ୍ରାହକ ${name}, ନମ୍ବର ${no}। ଠିକ୍ ଅଛି?`,
  ml: `പുതിയ ഇടപാടുകാരൻ ${name}, നമ്പർ ${no}. ശരിയാണോ?`, pa: `ਨਵਾਂ ਗਾਹਕ ${name}, ਨੰਬਰ ${no}। ਠੀਕ ਹੈ?`,
});
export const registeredReply = (c, lang) => { const n = displayName(c, lang), no = c.no; return T(lang, {
  hi: `${n} को नंबर ${no} मिला।`, mr: `${n} यांना नंबर ${no} मिळाला.`, en: `${c.name} is customer number ${no}.`,
  bn: `${n}, নম্বর ${no} দেওয়া হল।`, te: `${n}, నంబర్ ${no} ఇచ్చాను.`, ta: `${n}, எண் ${no} கொடுத்தேன்.`, gu: `${n}, નંબર ${no} મળ્યો.`,
  kn: `${n}, ನಂಬರ್ ${no} ಕೊಟ್ಟೆ.`, or: `${n}, ନମ୍ବର ${no} ଦିଆଗଲା।`, ml: `${n}, നമ്പർ ${no} കൊടുത്തു.`, pa: `${n} ਨੂੰ ਨੰਬਰ ${no} ਮਿਲਿਆ।`,
}); };
export const notFoundReply = (no, lang) => T(lang, {
  hi: `नंबर ${no} का कोई ग्राहक नहीं है।`, mr: `नंबर ${no} चा ग्राहक नाही.`, en: `No customer with number ${no}.`,
  bn: `${no} নম্বরের কোনো খদ্দের নেই।`, te: `నంబర్ ${no} కస్టమర్ ఎవరూ లేరు.`, ta: `எண் ${no} வாடிக்கையாளர் யாரும் இல்லை.`, gu: `નંબર ${no}નો કોઈ ગ્રાહક નથી.`,
  kn: `ನಂಬರ್ ${no} ಗ್ರಾಹಕರು ಯಾರೂ ಇಲ್ಲ.`, or: `ନମ୍ବର ${no}ର କୌଣସି ଗ୍ରାହକ ନାହାନ୍ତି।`, ml: `നമ്പർ ${no} ഉള്ള ഇടപാടുകാരൻ ഇല്ല.`, pa: `ਨੰਬਰ ${no} ਦਾ ਕੋਈ ਗਾਹਕ ਨਹੀਂ ਹੈ।`,
});
export const unknownNameReply = (name, no, lang) => T(lang, {
  hi: `${name} नाम का ग्राहक नहीं मिला। नया बनाऊँ? नंबर ${no} मिलेगा। "हाँ" बोलिए।`,
  mr: `${name} नावाचा ग्राहक नाही. नवीन बनवू का? नंबर ${no} मिळेल. "हो" म्हणा.`,
  en: `No customer called ${name}. Add as new, number ${no}? Say yes.`,
  bn: `${name} নামে কোনো খদ্দের নেই। নতুন করব? নম্বর ${no} পাবেন। "হ্যাঁ" বলুন।`,
  te: `${name} పేరుతో కస్టమర్ లేరు. కొత్తగా చేర్చనా? నంబర్ ${no} వస్తుంది. "అవును" అనండి.`,
  ta: `${name} என்ற பெயரில் வாடிக்கையாளர் இல்லை. புதிதாகச் சேர்க்கவா? எண் ${no} கிடைக்கும். "ஆமாம்" சொல்லுங்கள்.`,
  gu: `${name} નામનો કોઈ ગ્રાહક નથી. નવો બનાવું? નંબર ${no} મળશે. "હા" બોલો.`,
  kn: `${name} ಹೆಸರಿನ ಗ್ರಾಹಕರು ಇಲ್ಲ. ಹೊಸದಾಗಿ ಸೇರಿಸಲೇ? ನಂಬರ್ ${no} ಸಿಗುತ್ತದೆ. "ಹೌದು" ಎನ್ನಿ.`,
  or: `${name} ନାମରେ କୌଣସି ଗ୍ରାହକ ନାହାନ୍ତି। ନୂଆ କରିବି? ନମ୍ବର ${no} ମିଳିବ। "ହଁ" କୁହନ୍ତୁ।`,
  ml: `${name} എന്ന പേരിൽ ഇടപാടുകാരൻ ഇല്ല. പുതുതായി ചേർക്കട്ടേ? നമ്പർ ${no} കിട്ടും. "അതെ" എന്ന് പറയൂ.`,
  pa: `${name} ਨਾਮ ਦਾ ਕੋਈ ਗਾਹਕ ਨਹੀਂ ਮਿਲਿਆ। ਨਵਾਂ ਬਣਾਵਾਂ? ਨੰਬਰ ${no} ਮਿਲੇਗਾ। "ਹਾਂ" ਬੋਲੋ।`,
});
export const nowDueReply = (bal, lang) => { const a = inr(bal); return T(lang, {
  hi: `अब बाकी ${a}।`, mr: `आता बाकी ${a}.`, en: `Balance now ${a}.`, bn: `এখন বাকি ${a}।`, te: `ఇప్పుడు బాకీ ${a}.`, ta: `இப்போது பாக்கி ${a}.`,
  gu: `હવે બાકી ${a}.`, kn: `ಈಗ ಬಾಕಿ ${a}.`, or: `ଏବେ ବାକି ${a}।`, ml: `ഇപ്പോൾ ബാക്കി ${a}.`, pa: `ਹੁਣ ਬਾਕੀ ${a}।`,
}); };
export const askAmount = (lang) => T(lang, {
  hi: 'कितने रुपये?', mr: 'किती रुपये?', en: 'How much?', bn: 'কত টাকা?', te: 'ఎన్ని రూపాయలు?', ta: 'எவ்வளவு ரூபாய்?',
  gu: 'કેટલા રૂપિયા?', kn: 'ಎಷ್ಟು ರೂಪಾಯಿ?', or: 'କେତେ ଟଙ୍କା?', ml: 'എത്ര രൂപ?', pa: 'ਕਿੰਨੇ ਰੁਪਏ?',
});
export const askCustomer = (lang) => T(lang, {
  hi: 'किस ग्राहक का? नाम या नंबर बोलिए।', mr: 'कोणाचे? नाव किंवा नंबर सांगा.', en: 'Which customer? Say a name or number.',
  bn: 'কোন খদ্দের? নাম বা নম্বর বলুন।', te: 'ఏ కస్టమర్? పేరు లేదా నంబర్ చెప్పండి.', ta: 'எந்த வாடிக்கையாளர்? பெயர் அல்லது எண் சொல்லுங்கள்.',
  gu: 'કયો ગ્રાહક? નામ અથવા નંબર બોલો.', kn: 'ಯಾವ ಗ್ರಾಹಕ? ಹೆಸರು ಅಥವಾ ನಂಬರ್ ಹೇಳಿ.', or: 'କେଉଁ ଗ୍ରାହକ? ନାମ କିମ୍ବା ନମ୍ବର କୁହନ୍ତୁ।',
  ml: 'ഏത് ഇടപാടുകാരൻ? പേര് അല്ലെങ്കിൽ നമ്പർ പറയൂ.', pa: 'ਕਿਹੜਾ ਗਾਹਕ? ਨਾਮ ਜਾਂ ਨੰਬਰ ਬੋਲੋ।',
});
export const cancelledReply = (lang) => T(lang, {
  hi: 'रद्द किया।', mr: 'रद्द केले.', en: 'Cancelled.', bn: 'বাতিল করা হল।', te: 'రద్దు చేశాను.', ta: 'ரத்து செய்தேன்.',
  gu: 'રદ કર્યું.', kn: 'ರದ್ದು ಮಾಡಿದೆ.', or: 'ବାତିଲ କଲି।', ml: 'റദ്ദാക്കി.', pa: 'ਰੱਦ ਕੀਤਾ।',
});
export const undoReply = (ok, lang) => (ok ? T(lang, {
  hi: 'पिछली एंट्री हटा दी।', mr: 'मागची नोंद काढली.', en: 'Last entry removed.', bn: 'শেষ এন্ট্রি মুছে দিলাম।', te: 'చివరి ఎంట్రీ తీసేశాను.',
  ta: 'கடைசி பதிவை நீக்கினேன்.', gu: 'છેલ્લી એન્ટ્રી હટાવી.', kn: 'ಕೊನೆಯ ಎಂಟ್ರಿ ತೆಗೆದೆ.', or: 'ଶେଷ ଏଣ୍ଟ୍ରି ହଟାଇଲି।', ml: 'അവസാനത്തെ എൻട്രി നീക്കി.',
  pa: 'ਪਿਛਲੀ ਐਂਟਰੀ ਹਟਾ ਦਿੱਤੀ।',
}) : T(lang, {
  hi: 'हटाने के लिए कुछ नहीं है।', mr: 'काढायला काही नाही.', en: 'Nothing to undo.', bn: 'মোছার মতো কিছু নেই।', te: 'తీసేయడానికి ఏమీ లేదు.',
  ta: 'நீக்க எதுவும் இல்லை.', gu: 'હટાવવા માટે કંઈ નથી.', kn: 'ತೆಗೆಯಲು ಏನೂ ಇಲ್ಲ.', or: 'ହଟାଇବାକୁ କିଛି ନାହିଁ।', ml: 'നീക്കാൻ ഒന്നുമില്ല.',
  pa: 'ਹਟਾਉਣ ਲਈ ਕੁਝ ਨਹੀਂ ਹੈ।',
}));
export function entrySpeech(e, c, lang) {
  const when = new Date(e.at).toLocaleDateString(locale(lang), { day: 'numeric', month: 'long' });
  const what = e.type === 'credit' ? T(lang, { ...KIND_WORD.credit, en: 'on credit' }) : T(lang, KIND_WORD.payment);
  return [when, c ? displayName(c, lang) : '', e.note, `${inr(e.amount)} ${what}`].filter(Boolean).join(', ') + stop(lang);
}
export const remindReply = (c, bal, lang) => { const n = displayName(c, lang), a = inr(bal); return T(lang, {
  hi: `${n} का ${a} का रिमाइंडर तैयार है। व्हाट्सऐप दबाइए।`, mr: `${n} यांचा ${a} चा रिमाइंडर तयार आहे. व्हॉट्सॲप दाबा.`,
  en: `Reminder for ${c.name}, ${a}, is ready. Tap WhatsApp to send.`,
  bn: `${n}, ${a}, রিমাইন্ডার তৈরি। হোয়াটসঅ্যাপ টিপুন।`, te: `${n}, ${a}, రిమైండర్ సిద్ధం. వాట్సాప్ నొక్కండి.`,
  ta: `${n}, ${a}, நினைவூட்டல் தயார். வாட்ஸ்அப்பை அழுத்துங்கள்.`, gu: `${n}, ${a}, રિમાઇન્ડર તૈયાર છે. વોટ્સએપ દબાવો.`,
  kn: `${n}, ${a}, ರಿಮೈಂಡರ್ ಸಿದ್ಧ. ವಾಟ್ಸಾಪ್ ಒತ್ತಿ.`, or: `${n}, ${a}, ରିମାଇଣ୍ଡର ପ୍ରସ୍ତୁତ। ହ୍ୱାଟସଆପ୍ ଦବାନ୍ତୁ।`,
  ml: `${n}, ${a}, ഓർമ്മപ്പെടുത്തൽ തയ്യാർ. വാട്സ്ആപ്പ് അമർത്തൂ.`, pa: `${n} ਦਾ ${a} ਦਾ ਰਿਮਾਈਂਡਰ ਤਿਆਰ ਹੈ। ਵਟਸਐਪ ਦਬਾਓ।`,
}); };
export const openReply = (c, bal, lang) => { const n = displayName(c, lang), no = c.no; return T(lang, {
  hi: `${n}, नंबर ${no}। `, mr: `${n}, नंबर ${no}. `, en: `${c.name}, number ${no}. `, bn: `${n}, নম্বর ${no}। `, te: `${n}, నంబర్ ${no}. `,
  ta: `${n}, எண் ${no}. `, gu: `${n}, નંબર ${no}. `, kn: `${n}, ನಂಬರ್ ${no}. `, or: `${n}, ନମ୍ବର ${no}। `, ml: `${n}, നമ്പർ ${no}. `, pa: `${n}, ਨੰਬਰ ${no}। `,
}) + balanceReply(c, bal, lang); };
export const notUnderstood = (lang) => T(lang, {
  hi: 'समझ नहीं आया। ऐसे बोलिए: "रमेश को 200 उधार"।', mr: 'समजले नाही. असे सांगा: "रमेशला 200 उधार".', en: 'Sorry, try: "Ramesh 200 credit".',
  bn: 'বুঝতে পারিনি। এভাবে বলুন: "রমেশকে 200 ধার"।', te: 'అర్థం కాలేదు. ఇలా చెప్పండి: "రమేష్‌కి 200 అప్పు".',
  ta: 'புரியவில்லை. இப்படிச் சொல்லுங்கள்: "ரமேஷுக்கு 200 கடன்".', gu: 'સમજાયું નહીં. આ રીતે બોલો: "રમેશને 200 ઉધાર".',
  kn: 'ಅರ್ಥ ಆಗಲಿಲ್ಲ. ಹೀಗೆ ಹೇಳಿ: "ರಮೇಶ್‌ಗೆ 200 ಸಾಲ".', or: 'ବୁଝିପାରିଲି ନାହିଁ। ଏମିତି କୁହନ୍ତୁ: "ରମେଶକୁ 200 ଧାର"।',
  ml: 'മനസ്സിലായില്ല. ഇങ്ങനെ പറയൂ: "രമേശിന് 200 കടം".', pa: 'ਸਮਝ ਨਹੀਂ ਆਇਆ। ਇੰਝ ਬੋਲੋ: "ਰਮੇਸ਼ ਨੂੰ 200 ਉਧਾਰ"।',
});
export const helpReply = (lang) => T(lang, {
  hi: 'बोलिए: "रमेश को 200 उधार", "7 नंबर का बाकी", "नया ग्राहक सुरेश", "इस हफ़्ते का हिसाब", "रमेश को याद दिलाओ", "अनडू"।',
  mr: 'सांगा: "रमेशला 200 उधार", "7 नंबरचे बाकी", "नवीन ग्राहक सुरेश", "या आठवड्याचा हिशोब", "रमेशला आठवण करा".',
  en: 'Say: "Ramesh 200 credit", "customer 7 balance", "new customer Suresh", "this week", "remind Ramesh", "undo".',
  bn: 'বলুন: "রমেশকে 200 ধার", "7 নম্বরের বাকি", "নতুন খদ্দের সুরেশ", "এই সপ্তাহের হিসাব", "রমেশকে মনে করাও", "আনডু"।',
  te: 'ఇలా చెప్పండి: "రమేష్‌కి 200 అప్పు", "7 నంబర్ బాకీ", "కొత్త కస్టమర్ సురేష్", "ఈ వారం లెక్క", "రమేష్‌కి గుర్తు చేయి", "అన్‌డూ".',
  ta: 'சொல்லுங்கள்: "ரமேஷுக்கு 200 கடன்", "7 நம்பர் பாக்கி", "புதிய வாடிக்கையாளர் சுரேஷ்", "இந்த வாரக் கணக்கு", "ரமேஷுக்கு நினைவூட்டு", "அன்டூ".',
  gu: 'બોલો: "રમેશને 200 ઉધાર", "7 નંબરનું બાકી", "નવો ગ્રાહક સુરેશ", "આ અઠવાડિયાનો હિસાબ", "રમેશને યાદ અપાવો", "અનડૂ".',
  kn: 'ಹೇಳಿ: "ರಮೇಶ್‌ಗೆ 200 ಸಾಲ", "7 ನಂಬರ್ ಬಾಕಿ", "ಹೊಸ ಗ್ರಾಹಕ ಸುರೇಶ್", "ಈ ವಾರದ ಲೆಕ್ಕ", "ರಮೇಶ್‌ಗೆ ನೆನಪಿಸು", "ಅನ್‌ಡೂ".',
  or: 'କୁହନ୍ତୁ: "ରମେଶକୁ 200 ଧାର", "7 ନମ୍ବରର ବାକି", "ନୂଆ ଗ୍ରାହକ ସୁରେଶ", "ଏହି ସପ୍ତାହର ହିସାବ", "ରମେଶକୁ ମନେ ପକାଅ", "ଅନଡୁ"।',
  ml: 'പറയൂ: "രമേശിന് 200 കടം", "7 നമ്പറിന്റെ ബാക്കി", "പുതിയ ഇടപാടുകാരൻ സുരേഷ്", "ഈ ആഴ്ചത്തെ കണക്ക്", "രമേശിനെ ഓർമ്മിപ്പിക്കൂ", "അൺഡൂ".',
  pa: 'ਬੋਲੋ: "ਰਮੇਸ਼ ਨੂੰ 200 ਉਧਾਰ", "7 ਨੰਬਰ ਦਾ ਬਾਕੀ", "ਨਵਾਂ ਗਾਹਕ ਸੁਰੇਸ਼", "ਇਸ ਹਫ਼ਤੇ ਦਾ ਹਿਸਾਬ", "ਰਮੇਸ਼ ਨੂੰ ਯਾਦ ਕਰਾਓ", "ਅਨਡੂ"।',
});

export function upiLink({ vpa, payee, amount, note = 'BolKhata udhaar' }) {
  const q = new URLSearchParams({ pa: vpa, pn: payee, am: Number(amount).toFixed(2), cu: 'INR', tn: note });
  return 'upi://pay?' + q.toString().replace(/\+/g, '%20');
}
/** An Indian mobile number (starts 6-9, optional +91 or 0) as people write it, "98765 43210"; anything else passes through trimmed. */
export function prettyPhone(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  const t = d.slice(-10);
  if (/^[6-9]/.test(t) && (d.length === 10 || (d.length === 11 && d[0] === '0') || (d.length === 12 && d.startsWith('91')))) return `${t.slice(0, 5)} ${t.slice(5)}`;
  return String(phone || '').trim();
}
/** The reminder's last line: who wrote it and the number to call back, so it reads as the shopkeeper's own message. */
export function signOff({ owner = '', phone = '' } = {}) {
  const parts = [String(owner || '').trim(), prettyPhone(phone)].filter(Boolean);
  return parts.length ? `\n— ${parts.join(', ')}` : '';
}
/**
 * Reminder in the customer's language. Without a UPI ID (link empty or with no payee) it asks them to pay at the shop.
 * `from` ({ owner, phone }) signs it with the owner's name and the shop phone when they are known.
 */
export function reminderText(c, bal, shop, link, from = {}) {
  return reminderBody(c, bal, shop, link) + signOff(from || {});
}
function reminderBody(c, bal, shop, link) {
  const lang = c.lang || 'hi';
  const upi = !!link && !/[?&]pa=(&|$)/.test(link);
  const n = displayName(c, lang), a = inr(bal), no = c.no;
  const head = T(lang, {
    hi: `नमस्ते ${n} जी, ${shop} में आपका ${a} उधार बाकी है (ग्राहक नं. ${no})। `,
    mr: `नमस्कार ${n}, ${shop} मध्ये तुमचे ${a} उधार बाकी आहे (ग्राहक नं. ${no}). `,
    en: `Hello ${n}, your pending balance at ${shop} is ${a} (customer no. ${no}). `,
    bn: `নমস্কার ${n}, ${shop} দোকানে আপনার ${a} বাকি আছে (খদ্দের নং ${no})। `,
    te: `నమస్కారం ${n} గారు, ${shop} దుకాణంలో మీ ${a} బాకీ ఉంది (కస్టమర్ నం. ${no}). `,
    ta: `வணக்கம் ${n}, ${shop} கடையில் உங்கள் ${a} பாக்கி உள்ளது (வாடிக்கையாளர் எண் ${no}). `,
    gu: `નમસ્તે ${n}, ${shop} દુકાનમાં તમારું ${a} ઉધાર બાકી છે (ગ્રાહક નં. ${no}). `,
    kn: `ನಮಸ್ಕಾರ ${n}, ${shop} ಅಂಗಡಿಯಲ್ಲಿ ನಿಮ್ಮ ${a} ಬಾಕಿ ಇದೆ (ಗ್ರಾಹಕ ಸಂಖ್ಯೆ ${no}). `,
    or: `ନମସ୍କାର ${n}, ${shop} ଦୋକାନରେ ଆପଣଙ୍କ ${a} ବାକି ଅଛି (ଗ୍ରାହକ ନଂ ${no})। `,
    ml: `നമസ്കാരം ${n}, ${shop} കടയിൽ നിങ്ങളുടെ ${a} ബാക്കിയുണ്ട് (ഇടപാടുകാരൻ നമ്പർ ${no}). `,
    pa: `ਸਤ ਸ੍ਰੀ ਅਕਾਲ ${n} ਜੀ, ${shop} ਵਿੱਚ ਤੁਹਾਡਾ ${a} ਉਧਾਰ ਬਾਕੀ ਹੈ (ਗਾਹਕ ਨੰ. ${no})। `,
  });
  const tail = T(lang, upi ? {
    hi: `सुविधा अनुसार UPI से भुगतान करें: ${link} धन्यवाद।`,
    mr: `सोयीनुसार UPI ने भरा: ${link} धन्यवाद.`,
    en: `Please pay by UPI when convenient: ${link} Thank you.`,
    bn: `সুবিধামতো UPI-তে দিয়ে দিন: ${link} ধন্যবাদ।`,
    te: `వీలైనప్పుడు UPI ద్వారా చెల్లించండి: ${link} ధన్యవాదాలు.`,
    ta: `வசதிப்படும்போது UPI மூலம் செலுத்துங்கள்: ${link} நன்றி.`,
    gu: `અનુકૂળતાએ UPI થી ચૂકવી દેજો: ${link} આભાર.`,
    kn: `ಅನುಕೂಲವಾದಾಗ UPI ಮೂಲಕ ಪಾವತಿಸಿ: ${link} ಧನ್ಯವಾದಗಳು.`,
    or: `ସୁବିଧା ଅନୁସାରେ UPI ରେ ପୈଠ କରନ୍ତୁ: ${link} ଧନ୍ୟବାଦ।`,
    ml: `സൗകര്യം പോലെ UPI വഴി അടയ്ക്കൂ: ${link} നന്ദി.`,
    pa: `ਸਹੂਲਤ ਅਨੁਸਾਰ UPI ਰਾਹੀਂ ਭੁਗਤਾਨ ਕਰੋ: ${link} ਧੰਨਵਾਦ।`,
  } : {
    hi: 'सुविधा अनुसार दुकान पर आकर चुका दें। धन्यवाद।',
    mr: 'सोयीनुसार दुकानात येऊन भरा. धन्यवाद.',
    en: 'Please pay at the shop when convenient. Thank you.',
    bn: 'সুবিধামতো দোকানে এসে দিয়ে যান। ধন্যবাদ।',
    te: 'వీలైనప్పుడు దుకాణానికి వచ్చి చెల్లించండి. ధన్యవాదాలు.',
    ta: 'வசதிப்படும்போது கடைக்கு வந்து செலுத்துங்கள். நன்றி.',
    gu: 'અનુકૂળતાએ દુકાને આવીને ચૂકવી દેજો. આભાર.',
    kn: 'ಅನುಕೂಲವಾದಾಗ ಅಂಗಡಿಗೆ ಬಂದು ಪಾವತಿಸಿ. ಧನ್ಯವಾದಗಳು.',
    or: 'ସୁବିଧା ଅନୁସାରେ ଦୋକାନକୁ ଆସି ଦେଇଯାଆନ୍ତୁ। ଧନ୍ୟବାଦ।',
    ml: 'സൗകര്യം പോലെ കടയിൽ വന്ന് അടയ്ക്കൂ. നന്ദി.',
    pa: 'ਸਹੂਲਤ ਅਨੁਸਾਰ ਦੁਕਾਨ ਤੇ ਆ ਕੇ ਚੁਕਾ ਦਿਓ। ਧੰਨਵਾਦ।',
  });
  return head + tail;
}
export function whatsappLink(phone, text) {
  const p = String(phone || '').replace(/\D/g, '');
  return `https://wa.me/${p ? (p.length === 10 ? '91' + p : p) : ''}?text=${encodeURIComponent(text)}`;
}

export function makeEntry(parsed, customerId, now = new Date()) {
  const note = parsed.note ?? (parsed.items || []).map((i) => [i.qty, i.unit, i.name].filter((x) => x != null && x !== 'pc').join(' ')).join(', ');
  const e = { id: 'e' + now.getTime().toString(36) + Math.random().toString(36).slice(2, 6), customerId, type: parsed.type, amount: parsed.amount, items: parsed.items || [], note, raw: parsed.raw || '', at: now.toISOString() };
  return { ...e, cat: categorize(e) };
}
