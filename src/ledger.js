// Customers and their numbers, seed data, balances, totals, spoken replies, reminders and UPI links. No DOM.
import { categorize } from './categories.js';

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
  handsFree: false, touchSpeak: true, awake: true, ai: true, sound: true, owner: '', phone: '', onboarded: false });
export function freshState(now = Date.now()) {
  return { v: 2, customers: SEED_CUSTOMERS.map((c) => ({ ...c })), entries: seedEntries(now),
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
export function displayName(c, lang) { return lang === 'en' || !c.nameDev ? c.name : c.nameDev; }

const paise = (n) => Math.round(n * 100) / 100;
/**
 * The day's close for the local day containing now: credit given and money received (total and count), the net change
 * in dues, who paid (up to 8, biggest first), who took the most credit (top 3), and the dues outstanding at the close
 * (every entry up to the end of that day). Pure: reads customers and entries, changes neither. Plain JSON out, so the
 * iOS engine can call it too.
 */
export function dayEnd(customers, entries, now = new Date()) {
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
  return {
    date: dayKey(from), credit, payment, count: credit.count + payment.count, net: paise(credit.total - payment.total),
    payers: payers.slice(0, 8), payerCount: payers.length, takers: takers.slice(0, 3), takerCount: takers.length,
    due: paise(owing.reduce((s, x) => s + x.bal, 0)), dueCount: owing.length,
  };
}

// ---------- spoken replies (hi / mr / en) ----------
const T = (lang, o) => o[lang] ?? o.hi;
export function balanceReply(c, bal, lang) {
  const n = displayName(c, lang);
  if (lang === 'mr') return bal > 0 ? `${n} यांचे ${inr(bal)} बाकी आहे.` : bal < 0 ? `${n} यांचे ${inr(-bal)} आगाऊ जमा आहेत.` : `${n} यांचे काहीही बाकी नाही.`;
  if (lang === 'en') return bal > 0 ? `${n} owes ${inr(bal)}.` : bal < 0 ? `${n} has ${inr(-bal)} in advance.` : `${n} owes nothing.`;
  return bal > 0 ? `${n} का ${inr(bal)} बाकी है।` : bal < 0 ? `${n} के ${inr(-bal)} एडवांस जमा हैं।` : `${n} का कुछ भी बाकी नहीं है।`;
}
export function periodReply(kind, t, lang) {
  const w = { today: { hi: 'आज', mr: 'आज', en: 'Today' }, week: { hi: 'इस हफ़्ते', mr: 'या आठवड्यात', en: 'This week' }, month: { hi: 'इस महीने', mr: 'या महिन्यात', en: 'This month' } }[kind];
  return T(lang, {
    hi: `${w.hi} ${inr(t.credit)} उधार गया, ${inr(t.payment)} जमा आया।`,
    mr: `${w.mr} ${inr(t.credit)} उधार गेले, ${inr(t.payment)} जमा झाले.`,
    en: `${w.en}: ${inr(t.credit)} given on credit, ${inr(t.payment)} received.`,
  });
}
export function duesReply(list, lang) {
  const sum = list.reduce((s, x) => s + x.bal, 0), top = list[0];
  const tn = top ? displayName(top.c, lang) : '';
  return T(lang, {
    hi: `कुल ${inr(sum)} बाकी है, ${list.length} ग्राहकों पर।` + (top ? ` सबसे ज़्यादा ${tn}, ${inr(top.bal)}।` : ''),
    mr: `एकूण ${inr(sum)} बाकी आहे, ${list.length} ग्राहकांकडे.` + (top ? ` सर्वात जास्त ${tn}, ${inr(top.bal)}.` : ''),
    en: `${inr(sum)} pending from ${list.length} customers.` + (top ? ` Highest: ${tn}, ${inr(top.bal)}.` : ''),
  });
}
/** The day end in one short spoken summary (see dayEnd). */
export function dayEndReply(s, lang) {
  const d = inr(s.due);
  if (!s.count) return T(lang, { hi: `आज कोई एंट्री नहीं हुई। कुल बाकी ${d}।`, mr: `आज एकही नोंद झाली नाही. एकूण बाकी ${d}.`, en: `No entries today. Total due ${d}.` });
  const c = inr(s.credit.total), p = inr(s.payment.total), n = inr(Math.abs(s.net));
  const move = T(lang, s.net > 0 ? { hi: `बाकी ${n} बढ़ा।`, mr: `बाकी ${n} ने वाढली.`, en: `Dues up ${n}.` }
    : s.net < 0 ? { hi: `बाकी ${n} घटा।`, mr: `बाकी ${n} ने कमी झाली.`, en: `Dues down ${n}.` }
    : { hi: 'बाकी उतना ही रहा।', mr: 'बाकी तेवढीच राहिली.', en: 'Dues unchanged.' });
  return T(lang, {
    hi: `आज का हिसाब: ${c} उधार गया, ${p} जमा आया। ${move} कुल बाकी ${d}।`,
    mr: `आजचा हिशोब: ${c} उधार गेले, ${p} जमा झाले. ${move} एकूण बाकी ${d}.`,
    en: `Today: ${c} given on credit, ${p} received. ${move} Total due ${d}.`,
  });
}
const DAY_END_WORDS = {
  hi: { title: 'दिन का हिसाब', credit: 'उधार दिया', paid: 'जमा आया', up: 'बाकी बढ़ा', down: 'बाकी घटा', same: 'बाकी उतना ही', payers: 'आज जमा करने वाले', takers: 'आज सबसे ज़्यादा उधार', more: (k) => `और ${k}`, n: (k) => `${k} एंट्री`, due: 'कुल बाकी', cust: 'ग्राहक' },
  mr: { title: 'दिवसाचा हिशोब', credit: 'उधार दिले', paid: 'जमा झाले', up: 'बाकी वाढली', down: 'बाकी कमी झाली', same: 'बाकी तेवढीच', payers: 'आज पैसे भरणारे', takers: 'आज सर्वात जास्त उधार', more: (k) => `आणखी ${k}`, n: (k) => `${k} ${k === 1 ? 'नोंद' : 'नोंदी'}`, due: 'एकूण बाकी', cust: 'ग्राहक' },
  en: { title: 'Day end', credit: 'Credit given', paid: 'Received', up: 'Dues up', down: 'Dues down', same: 'Dues unchanged', payers: 'Paid today', takers: 'Most credit today', more: (k) => `${k} more`, n: (k) => `${k} ${k === 1 ? 'entry' : 'entries'}`, due: 'Total due', cust: 'customers' },
};
/** The words of the day-end receipt, shared by the screen and the shared text. */
export const dayEndWords = (lang) => T(lang, DAY_END_WORDS);
/** The day end as plain text for WhatsApp or the share sheet, in the shop owner's language. */
export function dayEndText(s, shop, lang) {
  const w = T(lang, DAY_END_WORDS);
  const [y, m, d] = s.date.split('-').map(Number);
  const when = new Date(y, m - 1, d).toLocaleDateString({ hi: 'hi-IN', mr: 'mr-IN', en: 'en-IN' }[lang] || 'hi-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  const who = (p) => `${p.no != null ? p.no + '. ' : ''}${displayName(p, lang)}: ${inr(p.amount)}`;
  const net = s.net > 0 ? `${w.up}: ${inr(s.net)}` : s.net < 0 ? `${w.down}: ${inr(-s.net)}` : w.same;
  const lines = [shop, `${w.title}, ${when}`, '', `${w.credit}: ${inr(s.credit.total)} (${w.n(s.credit.count)})`, `${w.paid}: ${inr(s.payment.total)} (${w.n(s.payment.count)})`, net];
  if (s.payers.length) lines.push('', `${w.payers}:`, ...s.payers.map(who), ...(s.payerCount > s.payers.length ? [w.more(s.payerCount - s.payers.length)] : []));
  if (s.takers.length) lines.push('', `${w.takers}:`, ...s.takers.map(who));
  lines.push('', `${w.due}: ${inr(s.due)} (${s.dueCount} ${w.cust})`);
  return lines.join('\n').trim();
}
export function savedReply(e, c, lang) {
  const n = displayName(c, lang);
  if (lang === 'mr') return e.type === 'credit' ? `${n} यांच्या नावे ${inr(e.amount)} लिहिले.` : `${n} यांचे ${inr(e.amount)} जमा केले.`;
  if (lang === 'en') return e.type === 'credit' ? `Added ${inr(e.amount)} credit for ${n}.` : `Recorded ${inr(e.amount)} paid by ${n}.`;
  return e.type === 'credit' ? `${n} के खाते में ${inr(e.amount)} उधार लिखा।` : `${n} के ${inr(e.amount)} जमा किए।`;
}
export function entryQuestion(e, c, isNew, lang) {
  const n = displayName(c, lang), what = e.type === 'credit' ? T(lang, { hi: 'उधार', mr: 'उधार', en: 'credit' }) : T(lang, { hi: 'जमा', mr: 'जमा', en: 'paid' });
  const nw = isNew ? T(lang, { hi: `नया ग्राहक, नंबर ${c.no}। `, mr: `नवीन ग्राहक, नंबर ${c.no}. `, en: `New customer, number ${c.no}. ` }) : '';
  return nw + T(lang, { hi: `${n}, ${inr(e.amount)} ${what}। सही है?`, mr: `${n}, ${inr(e.amount)} ${what}. बरोबर आहे का?`, en: `${n}, ${inr(e.amount)} ${what}. Is that right?` });
}
export const registerQuestion = (name, no, lang) => T(lang, { hi: `नया ग्राहक ${name}, नंबर ${no}। सही है?`, mr: `नवीन ग्राहक ${name}, नंबर ${no}. बरोबर आहे का?`, en: `New customer ${name}, number ${no}. Is that right?` });
export const registeredReply = (c, lang) => T(lang, { hi: `${displayName(c, lang)} को नंबर ${c.no} मिला।`, mr: `${displayName(c, lang)} यांना नंबर ${c.no} मिळाला.`, en: `${c.name} is customer number ${c.no}.` });
export const notFoundReply = (no, lang) => T(lang, { hi: `नंबर ${no} का कोई ग्राहक नहीं है।`, mr: `नंबर ${no} चा ग्राहक नाही.`, en: `No customer with number ${no}.` });
export const unknownNameReply = (name, no, lang) => T(lang, { hi: `${name} नाम का ग्राहक नहीं मिला। नया बनाऊँ? नंबर ${no} मिलेगा। "हाँ" बोलिए।`, mr: `${name} नावाचा ग्राहक नाही. नवीन बनवू का? नंबर ${no} मिळेल. "हो" म्हणा.`, en: `No customer called ${name}. Add as new, number ${no}? Say yes.` });
export const nowDueReply = (bal, lang) => T(lang, { hi: `अब बाकी ${inr(bal)}।`, mr: `आता बाकी ${inr(bal)}.`, en: `Balance now ${inr(bal)}.` });
export const askAmount = (lang) => T(lang, { hi: 'कितने रुपये?', mr: 'किती रुपये?', en: 'How much?' });
export const askCustomer = (lang) => T(lang, { hi: 'किस ग्राहक का? नाम या नंबर बोलिए।', mr: 'कोणाचे? नाव किंवा नंबर सांगा.', en: 'Which customer? Say a name or number.' });
export const cancelledReply = (lang) => T(lang, { hi: 'रद्द किया।', mr: 'रद्द केले.', en: 'Cancelled.' });
export const undoReply = (ok, lang) => (ok ? T(lang, { hi: 'पिछली एंट्री हटा दी।', mr: 'मागची नोंद काढली.', en: 'Last entry removed.' }) : T(lang, { hi: 'हटाने के लिए कुछ नहीं है।', mr: 'काढायला काही नाही.', en: 'Nothing to undo.' }));
export function entrySpeech(e, c, lang) {
  const when = new Date(e.at).toLocaleDateString({ hi: 'hi-IN', mr: 'mr-IN', en: 'en-IN' }[lang] || 'hi-IN', { day: 'numeric', month: 'long' });
  const what = e.type === 'credit' ? T(lang, { hi: 'उधार', mr: 'उधार', en: 'on credit' }) : T(lang, { hi: 'जमा', mr: 'जमा', en: 'paid' });
  return [when, c ? displayName(c, lang) : '', e.note, `${inr(e.amount)} ${what}`].filter(Boolean).join(', ') + (lang === 'en' ? '.' : lang === 'mr' ? '.' : '।');
}
export const remindReply = (c, bal, lang) => T(lang, { hi: `${displayName(c, lang)} का ${inr(bal)} का रिमाइंडर तैयार है। व्हाट्सऐप दबाइए।`, mr: `${displayName(c, lang)} यांचा ${inr(bal)} चा रिमाइंडर तयार आहे. व्हॉट्सॲप दाबा.`, en: `Reminder for ${c.name}, ${inr(bal)}, is ready. Tap WhatsApp to send.` });
export const openReply = (c, bal, lang) => T(lang, { hi: `${displayName(c, lang)}, नंबर ${c.no}। `, mr: `${displayName(c, lang)}, नंबर ${c.no}. `, en: `${c.name}, number ${c.no}. ` }) + balanceReply(c, bal, lang);
export const notUnderstood = (lang) => T(lang, { hi: 'समझ नहीं आया। ऐसे बोलिए: "रमेश को 200 उधार"।', mr: 'समजले नाही. असे सांगा: "रमेशला 200 उधार".', en: 'Sorry, try: "Ramesh 200 credit".' });
export const helpReply = (lang) => T(lang, { hi: 'बोलिए: "रमेश को 200 उधार", "7 नंबर का बाकी", "नया ग्राहक सुरेश", "इस हफ़्ते का हिसाब", "रमेश को याद दिलाओ", "अनडू"।', mr: 'सांगा: "रमेशला 200 उधार", "7 नंबरचे बाकी", "नवीन ग्राहक सुरेश", "या आठवड्याचा हिशोब", "रमेशला आठवण करा".', en: 'Say: "Ramesh 200 credit", "customer 7 balance", "new customer Suresh", "this week", "remind Ramesh", "undo".' });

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
  if (lang === 'mr') return `नमस्कार ${c.nameDev || c.name}, ${shop} मध्ये तुमचे ${inr(bal)} उधार बाकी आहे (ग्राहक नं. ${c.no}). ` + (upi ? `सोयीनुसार UPI ने भरा: ${link} धन्यवाद!` : 'सोयीनुसार दुकानात येऊन भरा. धन्यवाद!');
  if (lang === 'en') return `Hello ${c.name}, your pending balance at ${shop} is ${inr(bal)} (customer no. ${c.no}). ` + (upi ? `Please pay by UPI when convenient: ${link} Thank you!` : 'Please pay at the shop when convenient. Thank you!');
  return `नमस्ते ${c.nameDev || c.name} जी, ${shop} में आपका ${inr(bal)} उधार बाकी है (ग्राहक नं. ${c.no})। ` + (upi ? `सुविधा अनुसार UPI से भुगतान करें: ${link} धन्यवाद!` : 'सुविधा अनुसार दुकान पर आकर चुका दें। धन्यवाद!');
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
