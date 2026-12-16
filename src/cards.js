// Cards (docs/CARDS.md): whatever is said becomes a card. The models say what kind of thing it is and pull out a few
// short slots; this file builds the card from them. Pure: no DOM, no network, the same in the browser and in Node.
// Demo data (trains, cab types, flights, dishes, plans) comes from a seeded hash of the slots, so the same sentence gives
// the same card. Nothing is booked, paid or sent: every card where money would move says Demo.

export const KINDS = ['ride', 'train', 'flight', 'bus', 'food', 'grocery', 'shopping', 'recharge', 'bill', 'transfer',
  'udhaar', 'payment', 'reminder', 'appointment', 'hotel', 'movie', 'question', 'note'];

export const CATEGORIES = ['travel', 'food', 'shopping', 'bills', 'money', 'udhaar', 'reminders', 'other'];

export const CATEGORY = {
  ride: 'travel', train: 'travel', flight: 'travel', bus: 'travel', hotel: 'travel', food: 'food', grocery: 'shopping',
  shopping: 'shopping', recharge: 'bills', bill: 'bills', transfer: 'money', payment: 'money', udhaar: 'udhaar',
  reminder: 'reminders', appointment: 'reminders', movie: 'other', question: 'other', note: 'other',
};

export const ICONS = ['car', 'train', 'plane', 'bus', 'food', 'cart', 'bag', 'phone', 'bolt', 'send', 'book', 'coin', 'bell',
  'calendar', 'bed', 'film', 'spark', 'note'];

const KIND_ICON = {
  ride: 'car', train: 'train', flight: 'plane', bus: 'bus', food: 'food', grocery: 'cart', shopping: 'bag', recharge: 'phone',
  bill: 'bolt', transfer: 'send', udhaar: 'book', payment: 'coin', reminder: 'bell', appointment: 'calendar', hotel: 'bed',
  movie: 'film', question: 'spark', note: 'note',
};

export const SLOT_KEYS = ['title', 'from', 'to', 'when', 'who', 'what', 'qty', 'amount', 'place', 'note', 'lang'];

/** Kinds where money would move: their titles and actions say Demo. */
const MONEY = new Set(['ride', 'train', 'flight', 'bus', 'food', 'grocery', 'shopping', 'recharge', 'bill', 'transfer', 'hotel', 'movie']);

// ---------- words ----------

const TITLE = {
  en: { ride: 'Cab', train: 'Train ticket', flight: 'Flight', bus: 'Bus ticket', food: 'Food order', grocery: 'Groceries',
    shopping: 'Shopping', recharge: 'Mobile recharge', bill: 'Bill payment', transfer: 'Send money', udhaar: 'Udhaar',
    payment: 'Payment received', reminder: 'Reminder', appointment: 'Appointment', hotel: 'Hotel', movie: 'Movie tickets',
    question: 'Question', note: 'Note' },
  hi: { ride: 'कैब', train: 'ट्रेन टिकट', flight: 'फ्लाइट', bus: 'बस टिकट', food: 'खाने का ऑर्डर', grocery: 'किराना',
    shopping: 'खरीदारी', recharge: 'मोबाइल रिचार्ज', bill: 'बिल भुगतान', transfer: 'पैसे भेजें', udhaar: 'उधार',
    payment: 'पैसे मिले', reminder: 'रिमाइंडर', appointment: 'अपॉइंटमेंट', hotel: 'होटल', movie: 'मूवी टिकट',
    question: 'सवाल', note: 'नोट' },
  mr: { ride: 'कॅब', train: 'रेल्वे तिकीट', flight: 'विमान तिकीट', bus: 'बस तिकीट', food: 'जेवणाची ऑर्डर', grocery: 'किराणा',
    shopping: 'खरेदी', recharge: 'मोबाइल रिचार्ज', bill: 'बिल भरणा', transfer: 'पैसे पाठवा', udhaar: 'उधारी',
    payment: 'पैसे मिळाले', reminder: 'आठवण', appointment: 'अपॉइंटमेंट', hotel: 'हॉटेल', movie: 'सिनेमा तिकीट',
    question: 'प्रश्न', note: 'नोंद' },
};

const LABEL = {
  en: { from: 'From', to: 'To', when: 'When', class: 'Class', fare: 'Fare', type: 'Type', eta: 'Pickup in', who: 'Who',
    amount: 'Amount', item: 'Item', qty: 'Quantity', total: 'Total', plan: 'Plan', number: 'Number', biller: 'Biller',
    due: 'Due by', place: 'Place', with: 'With', seats: 'Seats', answer: 'Answer', note: 'Note', ledger: 'Khata line',
    what: 'What', here: 'Current location', min: '{n} min', days: 'days', answerSoon: 'Answer coming from the live model',
    power: 'Electricity board', mine: 'My number', perNight: 'a night', udhaarWord: 'udhaar', paidWord: 'paid',
    demo: 'Demo', ride: 'Book cab · Demo', book: 'Book · Demo', order: 'Place order · Demo', pay: 'Pay · Demo',
    send: 'Send · Demo', recharge: 'Recharge · Demo', khata: 'Write in khata', remind: 'Set reminder', slot: 'Request slot',
    save: 'Save' },
  hi: { from: 'कहाँ से', to: 'कहाँ तक', when: 'कब', class: 'क्लास', fare: 'किराया', type: 'गाड़ी', eta: 'पहुँचेगी', who: 'किसका',
    amount: 'रकम', item: 'सामान', qty: 'मात्रा', total: 'कुल', plan: 'प्लान', number: 'नंबर', biller: 'बिलर',
    due: 'आख़िरी तारीख', place: 'जगह', with: 'किसके साथ', seats: 'सीटें', answer: 'जवाब', note: 'नोट', ledger: 'खाते की लाइन',
    what: 'क्या', here: 'अभी की जगह', min: '{n} मिनट', days: 'दिन', answerSoon: 'जवाब लाइव मॉडल से आ रहा है',
    power: 'बिजली विभाग', mine: 'मेरा नंबर', perNight: 'एक रात', udhaarWord: 'उधार', paidWord: 'जमा',
    demo: 'डेमो', ride: 'कैब बुक करें · डेमो', book: 'बुक करें · डेमो', order: 'ऑर्डर करें · डेमो', pay: 'भुगतान · डेमो',
    send: 'भेजें · डेमो', recharge: 'रिचार्ज · डेमो', khata: 'खाते में लिखें', remind: 'याद दिलाएँ', slot: 'समय माँगें',
    save: 'सेव करें' },
  mr: { from: 'कुठून', to: 'कुठे', when: 'कधी', class: 'क्लास', fare: 'भाडे', type: 'गाडी', eta: 'पोहोचेल', who: 'कोणाचे',
    amount: 'रक्कम', item: 'वस्तू', qty: 'प्रमाण', total: 'एकूण', plan: 'प्लॅन', number: 'नंबर', biller: 'बिलर',
    due: 'शेवटची तारीख', place: 'ठिकाण', with: 'कोणासोबत', seats: 'जागा', answer: 'उत्तर', note: 'नोंद', ledger: 'खात्यातील ओळ',
    what: 'काय', here: 'सध्याचे ठिकाण', min: '{n} मिनिटे', days: 'दिवस', answerSoon: 'उत्तर लाइव्ह मॉडेलकडून येत आहे',
    power: 'वीज मंडळ', mine: 'माझा नंबर', perNight: 'एक रात्र', udhaarWord: 'उधारी', paidWord: 'जमा',
    demo: 'डेमो', ride: 'कॅब बुक करा · डेमो', book: 'बुक करा · डेमो', order: 'ऑर्डर करा · डेमो', pay: 'भरा · डेमो',
    send: 'पाठवा · डेमो', recharge: 'रिचार्ज · डेमो', khata: 'खात्यात लिहा', remind: 'आठवण ठेवा', slot: 'वेळ मागा',
    save: 'सेव्ह करा' },
};

/** Session steps per kind: [text, ms]. The last step is the done state (ms 0). */
const STEPS = {
  en: {
    ride: [['Finding a driver', 2500], ['Driver {driver}, {plate}, {eta} min away', 6000], ['Arriving', 6000], ['On trip', 8000], ['Trip done', 0]],
    train: [['Holding seats', 2500], ['Payment (demo)', 2500], ['Ticket booked · PNR {pnr}', 3000], ['Done', 0]],
    flight: [['Holding a seat', 2500], ['Payment (demo)', 2500], ['Flight booked · PNR {ref}', 3000], ['Done', 0]],
    bus: [['Holding a seat', 2500], ['Payment (demo)', 2500], ['Seat {seat} booked', 3000], ['Done', 0]],
    hotel: [['Checking rooms', 2500], ['Payment (demo)', 2500], ['Room booked · {ref}', 3000], ['Done', 0]],
    movie: [['Holding seats', 2500], ['Payment (demo)', 2500], ['Seats {seats} booked', 3000], ['Done', 0]],
    food: [['Order placed', 2500], ['Preparing', 8000], ['Out for delivery', 10000], ['Delivered', 0]],
    grocery: [['Order placed', 2500], ['Packed', 6000], ['Out for delivery', 10000], ['Delivered', 0]],
    recharge: [['Recharging (demo)', 2500], ['Recharge done', 0]],
    bill: [['Paying (demo)', 2500], ['Bill paid (demo)', 0]],
    transfer: [['Sending (demo)', 2500], ['Sent (demo)', 0]],
    appointment: [['Requesting the slot', 3000], ['Slot confirmed (demo)', 0]],
  },
  hi: {
    ride: [['ड्राइवर ढूँढ रहे हैं', 2500], ['ड्राइवर {driver}, {plate}, {eta} मिनट दूर', 6000], ['पहुँच रहे हैं', 6000], ['सफ़र जारी', 8000], ['सफ़र पूरा', 0]],
    train: [['सीटें रोकी जा रही हैं', 2500], ['भुगतान (डेमो)', 2500], ['टिकट बुक · PNR {pnr}', 3000], ['हो गया', 0]],
    flight: [['सीट रोकी जा रही है', 2500], ['भुगतान (डेमो)', 2500], ['फ्लाइट बुक · PNR {ref}', 3000], ['हो गया', 0]],
    bus: [['सीट रोकी जा रही है', 2500], ['भुगतान (डेमो)', 2500], ['सीट {seat} बुक', 3000], ['हो गया', 0]],
    hotel: [['कमरे देख रहे हैं', 2500], ['भुगतान (डेमो)', 2500], ['कमरा बुक · {ref}', 3000], ['हो गया', 0]],
    movie: [['सीटें रोकी जा रही हैं', 2500], ['भुगतान (डेमो)', 2500], ['सीटें {seats} बुक', 3000], ['हो गया', 0]],
    food: [['ऑर्डर हो गया', 2500], ['बन रहा है', 8000], ['रास्ते में है', 10000], ['पहुँच गया', 0]],
    grocery: [['ऑर्डर हो गया', 2500], ['पैक हो गया', 6000], ['रास्ते में है', 10000], ['पहुँच गया', 0]],
    recharge: [['रिचार्ज हो रहा है (डेमो)', 2500], ['रिचार्ज हो गया', 0]],
    bill: [['भुगतान हो रहा है (डेमो)', 2500], ['बिल भर दिया (डेमो)', 0]],
    transfer: [['भेज रहे हैं (डेमो)', 2500], ['भेज दिया (डेमो)', 0]],
    appointment: [['समय माँग रहे हैं', 3000], ['समय पक्का (डेमो)', 0]],
  },
  mr: {
    ride: [['ड्रायव्हर शोधत आहोत', 2500], ['ड्रायव्हर {driver}, {plate}, {eta} मिनिटांवर', 6000], ['पोहोचत आहे', 6000], ['प्रवास सुरू', 8000], ['प्रवास पूर्ण', 0]],
    train: [['जागा राखून ठेवत आहोत', 2500], ['पेमेंट (डेमो)', 2500], ['तिकीट बुक · PNR {pnr}', 3000], ['झाले', 0]],
    flight: [['जागा राखून ठेवत आहोत', 2500], ['पेमेंट (डेमो)', 2500], ['विमान तिकीट बुक · PNR {ref}', 3000], ['झाले', 0]],
    bus: [['जागा राखून ठेवत आहोत', 2500], ['पेमेंट (डेमो)', 2500], ['जागा {seat} बुक', 3000], ['झाले', 0]],
    hotel: [['खोल्या पाहत आहोत', 2500], ['पेमेंट (डेमो)', 2500], ['खोली बुक · {ref}', 3000], ['झाले', 0]],
    movie: [['जागा राखून ठेवत आहोत', 2500], ['पेमेंट (डेमो)', 2500], ['जागा {seats} बुक', 3000], ['झाले', 0]],
    food: [['ऑर्डर दिली', 2500], ['तयार होत आहे', 8000], ['वाटेत आहे', 10000], ['पोहोचले', 0]],
    grocery: [['ऑर्डर दिली', 2500], ['पॅक झाले', 6000], ['वाटेत आहे', 10000], ['पोहोचले', 0]],
    recharge: [['रिचार्ज होत आहे (डेमो)', 2500], ['रिचार्ज झाले', 0]],
    bill: [['भरणा होत आहे (डेमो)', 2500], ['बिल भरले (डेमो)', 0]],
    transfer: [['पाठवत आहोत (डेमो)', 2500], ['पाठवले (डेमो)', 0]],
    appointment: [['वेळ मागत आहोत', 3000], ['वेळ निश्चित (डेमो)', 0]],
  },
};
STEPS.en.shopping = STEPS.en.grocery; STEPS.hi.shopping = STEPS.hi.grocery; STEPS.mr.shopping = STEPS.mr.grocery;

const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
const words = (lang) => (lang === 'hi' || lang === 'mr' ? lang : 'en');

// ---------- seeded demo data ----------

/** FNV-1a, 32-bit. */
function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
/** mulberry32: a small deterministic generator from a seed. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const between = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const round = (n, step) => Math.max(step, Math.round(n / step) * step);
const pickN = (r, list, n) => { const a = [...list]; const out = []; while (out.length < n && a.length) out.push(a.splice(Math.floor(r() * a.length), 1)[0]); return out; };
const hhmm = (min) => { const m = ((min % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const dur = (min) => `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`;
export const rupees = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;

const TRAINS = ['Rajdhani Express', 'Shatabdi Express', 'Duronto Express', 'Garib Rath Express', 'Sampark Kranti Express',
  'Jan Shatabdi Express', 'Superfast Express', 'Mail Express', 'Humsafar Express'];
const AIRLINES = [['IndiGo', '6E'], ['Air India', 'AI'], ['Akasa Air', 'QP'], ['SpiceJet', 'SG']];
const BUSES = ['VRL Travels', 'Zingbus', 'Neeta Travels', 'State Transport'];
const BUS_TYPES = ['AC Sleeper', 'Non-AC Seater', 'Volvo AC Seater'];
const HOTELS = ['Hotel Sai Palace', 'Treebo Green Park', 'FabHotel Royal Stay', 'Hotel Shree Residency', 'Lemon Tree Inn'];
const THEATRES = ['PVR', 'INOX', 'Cinepolis', 'Carnival'];
const DISHES = [['Paneer Butter Masala', 240], ['Veg Biryani', 220], ['Masala Dosa', 120]];
const DRIVERS = ['Ramesh', 'Suresh', 'Imran', 'Prakash', 'Sandeep'];

// ---------- the card ----------

const s = (v, max = 80) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null);
const num = (v) => { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 ? n : null; };

/** Slots restricted to SLOT_KEYS, each a short string or null. */
export function cleanSlots(slots) {
  const out = {};
  for (const k of SLOT_KEYS) out[k] = s(slots?.[k]);
  return out;
}

/** A follow-up of the same kind keeps the prior slots and replaces only the ones it says. */
export function mergePrior(prior, kind, slots) {
  const now = cleanSlots(slots);
  if (!prior || prior.kind !== kind) return now;
  const out = cleanSlots(prior.slots);
  for (const k of SLOT_KEYS) if (now[k] != null) out[k] = now[k];
  return out;
}

/**
 * CardSpec for a kind and its slots (docs/CARDS.md). opts: { text (the words as said), lang, now (ms) }.
 * Fields are semantic (From, To, When, Class, Fare), never one per word.
 */
export function buildCard(kind, slots, { text = '', lang = null, now = Date.now() } = {}) {
  if (!KINDS.includes(kind)) kind = 'note';
  const sl = cleanSlots(slots);
  const heard = s(text, 500) || '';
  const code = s(lang, 8) || sl.lang || guessLang(heard);
  const W = LABEL[words(code)], T = TITLE[words(code)];
  const r = rng(hash([kind, sl.from, sl.to, sl.what, sl.who, sl.place].join('|').toLowerCase()));
  const fields = [], options = [];
  const add = (label, value) => { if (value != null && value !== '') fields.push({ label, value: String(value) }); };
  const lower = `${heard} ${sl.what || ''} ${sl.note || ''}`.toLowerCase();
  let pick = 0, total = null, vars = {}, title = T[kind] + (MONEY.has(kind) ? ` · ${W.demo}` : '');
  let action = null;
  const qty = num(sl.qty), amount = num(sl.amount);

  switch (kind) {
    case 'train': {
      const km = between(r, 250, 1600);
      const fares = { SL: round(km * 0.45 + 40, 5), '3A': round(km * 1.2 + 120, 5), '2A': round(km * 1.75 + 180, 5) };
      const cls = /\b(sl|sleeper)\b|स्लीपर/.test(lower) ? 'SL' : /\b2a\b|2 ?ac|second ac|सेकंड/.test(lower) ? '2A' : '3A';
      for (const name of pickN(r, TRAINS, 3)) {
        const dep = between(r, 0, 95) * 15, len = Math.round(km / between(r, 45, 75) * 60), f = 0.9 + r() * 0.3;
        const fare = (c) => round(fares[c] * f, 5);
        options.push({ id: `o${options.length + 1}`, title: `${between(r, 12001, 22999)} ${name}`,
          detail: `${hhmm(dep)} → ${hhmm(dep + len)} · ${dur(len)} · SL ${rupees(fare('SL'))} · 3A ${rupees(fare('3A'))} · 2A ${rupees(fare('2A'))}`,
          price: fare(cls) });
      }
      add(W.from, sl.from); add(W.to, sl.to); add(W.when, sl.when); add(W.class, cls); add(W.fare, rupees(options[0].price));
      total = options[0].price; action = { label: W.book, confirm: 'slide' };
      vars = { pnr: String(between(r, 1e9, 9999999999)) };
      break;
    }
    case 'ride': {
      const km = between(r, 3, 22);
      const types = [['Auto', 30 + km * 15, between(r, 2, 5)], ['Mini', 50 + km * 18, between(r, 3, 7)], ['Sedan', 70 + km * 24, between(r, 4, 9)]];
      types.forEach(([name, fare, eta], i) => options.push({ id: name.toLowerCase(), title: name, detail: `${fill(W.min, { n: eta })} · ${km} km`, price: round(fare, 5), eta }));
      pick = /sedan|सेडान|prime|बड़ी/.test(lower) ? 2 : /\bmini\b|मिनी|\bcab\b|taxi|टैक्सी|कैब/.test(lower) && !/auto|ऑटो|रिक्शा|rickshaw/.test(lower) ? 1 : 0;
      const o = options[pick];
      add(W.from, sl.from || W.here); add(W.to, sl.to || sl.place); add(W.type, o.title); add(W.eta, fill(W.min, { n: o.eta })); add(W.fare, rupees(o.price));
      total = o.price; action = { label: W.ride, confirm: 'slide' };
      vars = { driver: DRIVERS[Math.floor(r() * DRIVERS.length)], plate: `KA0${between(r, 1, 9)}·${between(r, 1000, 9999)}`, eta: o.eta };
      for (const x of options) delete x.eta;
      break;
    }
    case 'flight': {
      for (const [name, code2] of pickN(r, AIRLINES, 3)) {
        const dep = between(r, 20, 90) * 15, len = between(r, 70, 170);
        options.push({ id: `o${options.length + 1}`, title: `${name} ${code2}-${between(r, 100, 6999)}`, detail: `${hhmm(dep)} → ${hhmm(dep + len)} · ${dur(len)}`, price: round(between(r, 3200, 9800), 10) });
      }
      add(W.from, sl.from); add(W.to, sl.to); add(W.when, sl.when); add(W.fare, rupees(options[0].price));
      total = options[0].price; action = { label: W.book, confirm: 'slide' };
      vars = { ref: Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(r() * 32)]).join('') };
      break;
    }
    case 'bus': {
      for (const name of pickN(r, BUSES, 3)) {
        const dep = between(r, 64, 92) * 15, len = between(r, 240, 720);
        options.push({ id: `o${options.length + 1}`, title: name, detail: `${BUS_TYPES[Math.floor(r() * BUS_TYPES.length)]} · ${hhmm(dep)} → ${hhmm(dep + len)}`, price: round(between(r, 450, 1600), 10) });
      }
      add(W.from, sl.from); add(W.to, sl.to); add(W.when, sl.when); add(W.fare, rupees(options[0].price));
      total = options[0].price; action = { label: W.book, confirm: 'slide' };
      vars = { seat: `${between(r, 1, 12)}${'ABCD'[Math.floor(r() * 4)]}` };
      break;
    }
    case 'food': {
      const n = qty || 1;
      if (sl.what) options.push({ id: 'o1', title: sl.what, detail: `× ${n}`, price: amount || round(between(r, 80, 450), 10) });
      else for (const [name, price] of DISHES) options.push({ id: `o${options.length + 1}`, title: name, detail: `× ${n}`, price });
      add(W.item, options[0].title); add(W.qty, String(n)); add(W.place, sl.place || sl.from); add(W.total, rupees(options[0].price * n));
      total = options[0].price * n; action = { label: W.order, confirm: 'slide' };
      break;
    }
    case 'grocery': case 'shopping': {
      const n = qty || 1;
      const each = amount ? null : kind === 'grocery' ? round(between(r, 30, 300), 5) : round(between(r, 299, 2999), 10);
      total = amount || each * n;
      add(W.item, sl.what || sl.note); add(W.qty, sl.qty); add(W.total, rupees(total));
      action = { label: W.order, confirm: 'slide' };
      break;
    }
    case 'recharge': {
      const plans = [[199, 28, '1.5 GB'], [299, 28, '2 GB'], [719, 84, '2 GB']];
      plans.forEach(([p, d, g], i) => options.push({ id: `p${p}`, title: rupees(p), detail: `${d} ${W.days} · ${g}/day`, price: p }));
      const said = amount ? plans.findIndex(([p]) => p === amount) : -1;
      pick = said >= 0 ? said : 1;
      add(W.number, sl.who || W.mine); add(W.plan, `${options[pick].title} · ${options[pick].detail}`); add(W.amount, rupees(options[pick].price));
      total = options[pick].price; action = { label: W.recharge, confirm: 'slide' };
      break;
    }
    case 'bill': {
      total = amount || round(between(r, 400, 3000), 10);
      const due = new Date(now + 7 * 864e5);
      add(W.biller, sl.what || sl.who || W.power); add(W.amount, rupees(total)); add(W.due, `${due.getUTCDate()}/${due.getUTCMonth() + 1}`);
      action = { label: W.pay, confirm: 'slide' };
      break;
    }
    case 'transfer': {
      total = amount; add(W.to, sl.who || sl.to); add(W.amount, amount ? rupees(amount) : null); add(W.note, sl.note);
      action = { label: W.send, confirm: 'slide' };
      break;
    }
    case 'udhaar': case 'payment': {
      total = amount;
      const word = kind === 'udhaar' ? W.udhaarWord : W.paidWord;
      add(W.who, sl.who); add(W.amount, amount ? rupees(amount) : null); add(W.item, sl.what);
      add(W.ledger, [sl.who, amount ? rupees(amount) : null, word].filter(Boolean).join(' · '));
      action = { label: W.khata, confirm: 'tap' };
      break;
    }
    case 'reminder': {
      add(W.what, sl.what || sl.note || heard); add(W.when, sl.when); add(W.who, sl.who);
      action = { label: W.remind, confirm: 'tap' };
      break;
    }
    case 'appointment': {
      add(W.with, sl.who || sl.what); add(W.when, sl.when); add(W.place, sl.place);
      action = { label: W.slot, confirm: 'tap' };
      break;
    }
    case 'hotel': {
      for (const name of pickN(r, HOTELS, 3)) options.push({ id: `o${options.length + 1}`, title: name, detail: `${(3.6 + r() * 1.2).toFixed(1)} ★ · ${W.perNight}`, price: round(between(r, 1200, 4500), 50) });
      add(W.place, sl.place || sl.to); add(W.when, sl.when); add(W.fare, rupees(options[0].price));
      total = options[0].price; action = { label: W.book, confirm: 'slide' };
      vars = { ref: `BK${between(r, 100000, 999999)}` };
      break;
    }
    case 'movie': {
      const seats = qty || 2;
      for (const name of pickN(r, THEATRES, 3)) options.push({ id: `o${options.length + 1}`, title: `${name} · ${hhmm(between(r, 40, 88) * 15)}`, detail: `× ${seats}`, price: round(between(r, 180, 350), 10) });
      add(W.what, sl.what); add(W.when, sl.when); add(W.place, sl.place); add(W.seats, String(seats)); add(W.total, rupees(options[0].price * seats));
      total = options[0].price * seats; action = { label: W.book, confirm: 'slide' };
      const row = 'DEFGH'[Math.floor(r() * 5)], first = between(r, 1, 14);
      vars = { seats: Array.from({ length: Math.min(seats, 6) }, (_, i) => `${row}${first + i}`).join(', ') };
      break;
    }
    case 'question': {
      title = sl.title || heard || T.question;
      add(W.answer, sl.note || W.answerSoon);
      break;
    }
    default: {
      title = sl.title || T.note;
      add(W.note, sl.note || heard);
      action = { label: W.save, confirm: 'tap' };
    }
  }

  const steps = STEPS[words(code)][kind];
  const subtitle = [sl.from || sl.to ? [sl.from, sl.to].filter(Boolean).join(' → ') : null,
    sl.who && !['udhaar', 'payment', 'transfer'].includes(kind) ? null : sl.who,
    kind === 'question' || kind === 'note' ? null : sl.when,
    ['udhaar', 'payment', 'transfer'].includes(kind) && amount ? rupees(amount) : null].filter(Boolean).join(' · ') || null;
  const card = {
    id: 'c' + Math.max(0, Math.floor(now)).toString(36),
    kind, category: CATEGORY[kind], lang: code, heard,
    title, subtitle, icon: KIND_ICON[kind],
    fields: fields.slice(0, 6),
    options: options.slice(0, 4),
    pick,
    total: Number.isFinite(total) && total > 0 ? Math.round(total) : null,
    action,
    session: steps ? { label: T[kind], icon: KIND_ICON[kind],
      steps: steps.map(([t, ms], i) => (i === steps.length - 1 ? { text: fill(t, vars), ms, done: true } : { text: fill(t, vars), ms })) } : null,
    slots: sl,
  };
  if (kind === 'udhaar' || kind === 'payment') card.ledger = { who: sl.who, amount, kind: kind === 'udhaar' ? 'credit' : 'payment' };
  return card;
}

// ---------- offline understanding (fallback only) ----------

const DEV = /[ऀ-ॿ]/;
const MR = /(?:^|\s)(?:आहे|नाही|उद्या|पाहिजे|करा|मला|हवे|हवी|द्या)(?=\s|$)|\S+(?:हून|ला|ची|चे|चा)(?=\s|$)/;
const HINGLISH = /\b(?:ko|ka|ki|ke|karo|bulao|se|kal|aaj|baje|udhaar|udhar|hai|chahiye|liye|mujhe|bhejo|diye|jama)\b/i;
function guessLang(text) {
  if (!text) return 'en';
  if (DEV.test(text)) return MR.test(text) ? 'mr' : 'hi';
  return HINGLISH.test(text) ? 'hi' : 'en';
}

// Ordered: the first that matches wins. Words are as people say them, in Latin and Devanagari.
const KIND_WORDS = [
  ['flight', /flight|plane|airport|हवाई|फ्लाइट|विमान|उड़ान/],
  ['bus', /\bbus\b|बस(?=\s|$)|volvo/],
  ['movie', /movie|film|cinema|picture|फिल्म|फ़िल्म|सिनेमा|पिक्चर|चित्रपट/],
  ['train', /train|railway|\brail\b|irctc|ट्रेन|रेल|ticket|tikat|टिकट|तिकीट/],
  ['ride', /taxi|sedan|\bmini\b|\bcab\b|\bauto\b|\bola\b|uber|rickshaw|ओला|उबर|टैक्सी|ऑटो|रिक्शा|कैब|कॅब/],
  ['hotel', /hotel|होटल|हॉटेल|\broom\b|kamra|कमरा|खोली/],
  ['recharge', /recharge|रिचार्ज|data pack/],
  ['bill', /\bbill\b|बिल|bijli|बिजली|light bill|वीज|electricity|water bill|gas bill/],
  ['appointment', /appointment|doctor|dentist|salon|meeting|अपॉइंटमेंट|डॉक्टर|डॉक्टरांची|मीटिंग|सैलून/],
  ['reminder', /remind|reminder|yaad|याद|आठवण|alarm/],
  ['udhaar', /udh?aa?r|उधार|उधारी|\bcredit\b|baaki|बाकी|khate|खाते/],
  ['payment', /\bjama\b|जमा|\bpaid\b|received|mil gaye|मिल गए|मिळाले|de gaya|दे गया/],
  ['transfer', /bhejo|bhej do|भेजो|भेज दो|send|transfer|पाठव|gpay|upi/],
  ['food', /pizza|biryani|burger|dosa|thali|khana|zomato|swiggy|paneer|momos|पिज़्ज़ा|पिज्जा|बिरयानी|खाना|डोसा|थाली|जेवण/],
  ['grocery', /sugar|cheeni|atta|\bdal\b|chawal|rice|doodh|milk|\btel\b|sabzi|grocery|kirana|चीनी|आटा|दाल|चावल|दूध|तेल|सब्जी|किराना|साखर|किराणा/],
  ['shopping', /\bbuy\b|kharid|खरीद|खरेदी|shirt|shoes|joote|kapde|कपड़े|amazon|flipkart/],
  ['question', /\?|^(?:what|why|how|when|where|who|is|can|kya|kaise|kyun|kab|kahan|kitna)\b|(?:^|\s)(?:क्या|कैसे|क्यों|कब|कहाँ|कितना|काय|कसे|किती)(?=\s|$)/],
];

const STOP = new Set(['ki', 'ka', 'ke', 'की', 'का', 'के', 'tak', 'तक', 'ko', 'को', 'railway', 'rail', 'रेलवे', 'रेल', 'train', 'ट्रेन',
  'ticket', 'tickets', 'tikat', 'टिकट', 'तिकीट', 'jaana', 'jana', 'जाना', 'जाने', 'जानी', 'chahiye', 'चाहिए', 'book', 'बुक', 'karo',
  'करो', 'kar', 'कर', 'do', 'दो', 'mujhe', 'मुझे', 'मला', 'bus', 'बस', 'flight', 'फ्लाइट', 'taxi', 'cab', 'auto', 'टैक्सी', 'ऑटो',
  'kal', 'कल', 'aaj', 'आज', 'parso', 'उद्या', 'for', 'the', 'a', 'an', 'please', 'mera', 'meri', 'मेरा', 'मेरी', 'liye', 'लिए',
  'ek', 'एक', 'la', 'ला', 'पर्यंत', 'and', 'on', 'at', 'by', 'tomorrow', 'today', 'tonight', 'want', 'i', 'need', 'se', 'से', 'from',
  'to', 'in', 'hai', 'है', 'आहे', 'bulao', 'बुलाओ', 'chalo', 'चलो', 'me', 'mein', 'में', 'ne', 'ने', 'ticket.', 'of', 'my', 'is', 'और',
  'aur', 'udhaar', 'udhar', 'उधार', 'उधारी', 'diye', 'दिए', 'jama', 'जमा', 'bhejo', 'भेजो', 'send', 'rupees', 'rupaye', 'रुपये', 'रुपए', 'rs',
  'order', 'ऑर्डर', 'subah', 'सुबह', 'shaam', 'शाम', 'raat', 'रात', 'baje', 'बजे', 'वाजता', 'liye.', 'वर', 'साठी']);
const WHEN = new Set(['aaj', 'आज', 'today', 'kal', 'कल', 'tomorrow', 'उद्या', 'parso', 'परसों', 'subah', 'सुबह', 'morning', 'सकाळी',
  'shaam', 'sham', 'शाम', 'evening', 'संध्याकाळी', 'raat', 'रात', 'night', 'tonight', 'dopahar', 'दोपहर', 'दुपारी', 'monday', 'tuesday',
  'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'somvar', 'सोमवार', 'ravivar', 'रविवार', 'next', 'week', 'अगले', 'हफ्ते']);
const CLOCK = /^(?:baje|बजे|वाजता|am|pm|o'clock|bajkar)$/i;
const UNIT = /^(?:kg|kilo|किलो|g|gram|ग्राम|litre|liter|l|लीटर|लिटर|packet|पैकेट|plate|प्लेट|dozen|दर्जन|pcs?|piece)$/i;
const NUMW = { ek: 1, एक: 1, do: 2, दो: 2, teen: 3, तीन: 3, char: 4, chaar: 4, चार: 4, paanch: 5, panch: 5, पांच: 5, पाँच: 5, das: 10, दस: 10 };
const MULT = { sau: 100, सौ: 100, hazaar: 1000, hazar: 1000, हज़ार: 1000, हजार: 1000 };
const tidy = (w) => w.replace(/^[^\p{L}\p{N}₹]+|[^\p{L}\p{N}\p{M}]+$/gu, '');
const DIG = (w) => w.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));

/** Offline fallback only: a best-effort { kind, slots } from small readable rules in Hindi, Marathi and English. */
export function localUnderstand(text, lang = null) {
  const said = s(text, 500) || '';
  const low = said.toLowerCase();
  const kind = (KIND_WORDS.find(([, re]) => re.test(low)) || ['note'])[0];
  const tok = said.split(/\s+/).map(tidy).filter(Boolean);
  const lt = tok.map((w) => DIG(w.toLowerCase()));
  const slots = Object.fromEntries(SLOT_KEYS.map((k) => [k, null]));
  slots.lang = s(lang, 8) || guessLang(said);
  const used = new Set();
  const free = (i) => i >= 0 && i < tok.length && !STOP.has(lt[i]) && !used.has(i) && !/^\d/.test(lt[i]);
  const run = (from, step) => { const out = []; for (let i = from; free(i) && out.length < 3; i += step) out.push(i); return step < 0 ? out.reverse() : out; };
  const take = (idx) => { idx.forEach((i) => used.add(i)); return idx.length ? idx.map((i) => tok[i]).join(' ') : null; };

  // When: time words and "9 baje" / "9 am", kept as said.
  const when = [];
  lt.forEach((w, i) => {
    if (WHEN.has(w)) when.push(i);
    else if (/^\d{1,2}(?::\d\d)?$/.test(w) && CLOCK.test(lt[i + 1] || '')) when.push(i, i + 1);
    else if (/^\d{1,2}(?:am|pm)$/.test(w)) when.push(i);
  });
  if (when.length) slots.when = take([...new Set(when)].sort((a, b) => a - b));

  // From and to: "from X to Y", "X se Y", "X से Y", Marathi "Xहून Yला".
  const travel = ['train', 'flight', 'bus', 'ride', 'hotel'].includes(kind);
  if (travel) {
    const fi = lt.indexOf('from'), ti = lt.indexOf('to', fi + 1);
    const si = lt.findIndex((w) => w === 'se' || w === 'से' || w === 'पासून');
    const hun = lt.findIndex((w) => /\S(?:हून|पासून)$/.test(w));
    if (fi >= 0) { slots.from = take(ti > fi ? range(fi + 1, ti) : run(fi + 1, 1)); if (ti > fi) slots.to = take(run(ti + 1, 1)); }
    else if (si > 0) { slots.from = take(run(si - 1, -1)); slots.to = take(run(si + 1, 1)); used.add(si); }
    else if (hun >= 0) {
      slots.from = tok[hun].replace(/(?:हून|पासून)$/, ''); used.add(hun);
      const la = lt.findIndex((w, i) => i > hun && /\Sला$/.test(w));
      if (la >= 0) { slots.to = tok[la].replace(/ला$/, ''); used.add(la); }
    }
    if (!slots.to) {
      const t = lt.indexOf('to');
      const kel = lt.findIndex((w, i) => (w === 'ke' || w === 'के') && (lt[i + 1] === 'liye' || lt[i + 1] === 'लिए'));
      const go = lt.findIndex((w) => ['chalo', 'चलो', 'jaana', 'jana', 'जाना'].includes(w));
      if (t >= 0) slots.to = take(run(t + 1, 1));
      else if (kel > 0) slots.to = take(run(kel - 1, -1));
      else if (go > 0) slots.to = take(run(go - 1, -1));
    }
    if (kind === 'hotel' && !slots.place) { slots.place = slots.to; }
  }

  // Quantity and amount: digits (or a number word before sau / hazaar). A number before a unit or the item is a quantity.
  for (let i = 0; i < lt.length; i++) {
    if (used.has(i)) continue;
    let n = /^₹?\d[\d,]*(?:\.\d+)?$/.test(lt[i]) ? Number(lt[i].replace(/[₹,]/g, '')) : NUMW[lt[i]] ?? null;
    if (n == null) continue;
    if (MULT[lt[i + 1]]) { n *= MULT[lt[i + 1]]; used.add(i + 1); }
    else if (!/^₹?\d/.test(lt[i])) continue; // a lone number word ("do") is usually a verb
    used.add(i);
    if (UNIT.test(lt[i + 1] || '')) { slots.qty = `${n} ${tok[i + 1]}`; used.add(i + 1); }
    else if (['food', 'grocery', 'shopping', 'movie'].includes(kind) && free(i + 1) && !slots.qty && n < 50) slots.qty = String(n);
    else if (!slots.amount) slots.amount = String(n);
  }

  // Who: "X ko", "X को", "X ne", Marathi "Xला", English "to X" (send) or "with X".
  if (!travel) {
    const ko = lt.findIndex((w) => ['ko', 'को', 'ne', 'ने', 'kade', 'कडून', 'with'].includes(w));
    if (ko > 0 && lt[ko] !== 'with') slots.who = take(run(ko - 1, -1).slice(-2));
    else if (ko >= 0 && lt[ko] === 'with') slots.who = take(run(ko + 1, 1).slice(0, 2));
    if (!slots.who && kind === 'transfer') { const t = lt.indexOf('to'); if (t >= 0) slots.who = take(run(t + 1, 1).slice(0, 2)); }
    if (!slots.who && ['udhaar', 'payment', 'transfer'].includes(kind)) {
      const la = lt.findIndex((w, i) => /\Sला$/.test(w) && !used.has(i));
      if (la >= 0) { slots.who = tok[la].replace(/ला$/, ''); used.add(la); }
      else { const i = lt.findIndex((w, j) => free(j) && !KIND_WORDS.some(([, re]) => re.test(w))); if (i >= 0) slots.who = take([i]); }
    }
  }

  // What: the item, dish, service or film, as said.
  const re = (KIND_WORDS.find(([k]) => k === kind) || [])[1];
  if (['food', 'grocery', 'shopping', 'appointment', 'bill'].includes(kind) && re) {
    const i = lt.findIndex((w) => re.test(w));
    if (i >= 0) { slots.what = tok[i]; used.add(i); }
  }
  if (kind === 'movie') { const i = lt.findIndex((w, j) => free(j) && !re.test(w)); if (i >= 0) slots.what = take(run(i, 1)); }
  if (kind === 'reminder' || kind === 'note') slots.note = said.slice(0, 80);
  if (kind === 'question') slots.title = said.slice(0, 80);
  return { kind, slots };
}
const range = (a, b) => Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i);

const FOLDER_WORDS = {
  travel: /travel|trip|safar|सफ़र|सफर|यात्रा|प्रवास/, food: /food|khana|खाना|जेवण/, shopping: /shopping|kharid|खरीदारी|खरेदी/,
  bills: /bills?\b|बिल/, money: /money|paisa|paise|पैसे|पैसा/, udhaar: /udh?aa?r|उधार|उधारी|khata|खाता/,
  reminders: /remind|yaad|याद|आठवण|appointment/,
};

/** Local search help: the folder a query points to (or null) and its words. */
export function findFolder(q) {
  const text = s(q, 200) || '';
  const low = text.toLowerCase();
  const words = low.split(/\s+/).map(tidy).filter(Boolean).slice(0, 8);
  let category = Object.keys(FOLDER_WORDS).find((c) => FOLDER_WORDS[c].test(low)) || null;
  if (!category && text) {
    const hit = KIND_WORDS.find(([k, re]) => k !== 'question' && re.test(low));
    if (hit && CATEGORY[hit[0]] !== 'other') category = CATEGORY[hit[0]];
  }
  return { category, words };
}
