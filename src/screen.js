// The voice surface. Gemini Decisions picks a screen from a fixed list (no output tokens). This file turns that
// choice, plus the amounts and names in the words, into a small spec. The web and iOS apps draw the spec with the
// same component library. Prices the person did not say come from the shop rate card below, never from a model.
import { tokenize, detectLang } from './parser.js';
import { lookupNumberWord, softNumber, combine } from './numbers.js';
import { looseKey } from './translit.js';
import { isLang } from './langs.js';
import { UNITS, ITEMS } from './lexicon.js';

export const SCREENS = ['bill', 'udhaar', 'stock', 'chart', 'form', 'remind', 'totals', 'list', 'note', 'confirm'];
export const TONES = ['paper', 'due', 'paid', 'alert'];
export const UI_CAPS = { textChars: 500, bodyBytes: 16384, priorBytes: 8000, rows: 12, points: 12, fields: 6, name: 40 };
/** Flash-Lite is only the fallback when Decisions is rate-limited or missing. Output is hard-capped. */
export const UI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
export const UI_FALLBACK_TOKENS = 64;

/** Rupees per unit. Used only when the utterance names the good and the quantity but not a price. */
export const RATES = {
  rice: { kg: 56 }, atta: { kg: 40 }, dal: { kg: 118 }, sugar: { kg: 44 }, oil: { L: 162 }, milk: { L: 58 },
  soap: { pc: 32 }, tea: { kg: 460, packet: 20 }, salt: { kg: 22 }, eggs: { pc: 7, dozen: 84 }, bread: { pc: 45 },
  biscuit: { packet: 10 }, maggi: { packet: 14 }, ghee: { kg: 640 }, onion: { kg: 32 }, potato: { kg: 26 },
  jaggery: { kg: 55 }, besan: { kg: 70 }, poha: { kg: 48 }, detergent: { kg: 80, packet: 10 }, paneer: { kg: 360 },
  curd: { kg: 70 }, sooji: { kg: 42 }, maida: { kg: 38 }, namkeen: { packet: 10 }, coffee: { packet: 15 },
  colddrink: { bottle: 20 }, shampoo: { bottle: 3 }, matchbox: { pc: 2 }, toothpaste: { pc: 45 },
};

const COPY = {
  hi: {
    bill: 'बिल', udhaar: 'उधार', stock: 'स्टॉक', chart: 'बिक्री', form: 'फ़ॉर्म', remind: 'याद', totals: 'हिसाब',
    list: 'सूची', note: 'नोट', confirm: 'सेव करें?', total: 'कुल', due: 'बाकी', rate: 'रेट', qty: 'मात्रा', paid: 'चुकाया',
    send: 'भेजो', yes: 'हाँ', no: 'नहीं', low: 'कम', today: 'आज', week: 'इस हफ़्ते', month: 'इस महीने', shop: 'BolKhata',
    name: 'नाम', amount: 'रकम', when: 'कब', phone: 'फ़ोन', save: 'सेव', empty: 'बोलो', chartEmpty: 'दिन और रकम बोलो',
    unpriced: 'रेट नहीं कहा', heard: 'सुना',
  },
  mr: {
    bill: 'बिल', udhaar: 'उधार', stock: 'स्टॉक', chart: 'विक्री', form: 'फॉर्म', remind: 'आठवण', totals: 'हिशोब',
    list: 'यादी', note: 'नोट', confirm: 'सेव्ह करू?', total: 'एकूण', due: 'बाकी', rate: 'दर', qty: 'मात्रा', paid: 'भरले',
    send: 'पाठवा', yes: 'हो', no: 'नाही', low: 'कमी', today: 'आज', week: 'या आठवड्यात', month: 'या महिन्यात', shop: 'BolKhata',
    name: 'नाव', amount: 'रक्कम', when: 'केव्हा', phone: 'फोन', save: 'सेव्ह', empty: 'बोला', chartEmpty: 'दिवस आणि रक्कम सांगा',
    unpriced: 'दर सांगितले नाही', heard: 'ऐकले',
  },
  en: {
    bill: 'Bill', udhaar: 'Udhaar', stock: 'Stock', chart: 'Sales', form: 'Form', remind: 'Reminder', totals: 'Totals',
    list: 'List', note: 'Note', confirm: 'Save this?', total: 'Total', due: 'Due', rate: 'Rate', qty: 'Qty', paid: 'Paid',
    send: 'Send', yes: 'Yes', no: 'No', low: 'Low', today: 'Today', week: 'This week', month: 'This month', shop: 'BolKhata',
    name: 'Name', amount: 'Amount', when: 'When', phone: 'Phone', save: 'Save', empty: 'Speak', chartEmpty: 'Say the days and the amounts',
    unpriced: 'No rate said', heard: 'Heard',
  },
};

const UNIT = new Map();
for (const [u, ws] of Object.entries(UNITS)) for (const w of ws) UNIT.set(looseKey(w), u);
const ITEM = new Map();
for (const [k, v] of Object.entries(ITEMS)) for (const w of v.w) if (!ITEM.has(looseKey(w))) ITEM.set(looseKey(w), k);

const DAYS = [
  ['Mon', 'monday mon som somvar somvaar सोम सोमवार'],
  ['Tue', 'tuesday tue mangal mangalvar मंगल मंगलवार मंगळवार'],
  ['Wed', 'wednesday wed budh budhvar बुध बुधवार'],
  ['Thu', 'thursday thu guru guruvar गुरु गुरुवार बृहस्पतिवार'],
  ['Fri', 'friday fri shukra shukravar शुक्र शुक्रवार'],
  ['Sat', 'saturday sat shani shanivar शनि शनिवार'],
  ['Sun', 'sunday sun ravi ravivar रवि रविवार'],
].map(([label, ws]) => ({ label, keys: new Set(ws.split(/\s+/).map(looseKey)) }));

const AND = new Set(['and', 'aur', 'ani', 'aani', 'or', 'और', 'आणि', 'व', 'एवं'].map(looseKey));
const ADD = new Set(['add', 'also', 'aur', 'और', 'आणखी', 'अजून', 'plus'].map(looseKey));
const LOW = new Set(['low', 'kam', 'kamm', 'कम', 'कमी', 'खत्म', 'khatam'].map(looseKey));
const MONEY = new Set(['rs', 'rupaye', 'rupaiye', 'rupay', 'rupee', 'rupees', 'rupya', 'inr', 'रुपये', 'रुपए', 'रुपया', '₹'].map(looseKey));
const STOP = new Set(`  show me my please make this with on in at is are was what who how much left list today todays
  for the a an of to and aur bill invoice receipt stock chart graph sales total totals form new customer send remind
  reminder note udhaar udhar baaki credit paid payment due dues week month low kam add also hi hello ok okay yes no
  haan nahi ho aaj aajcha hisaab hishob kitna kiti naam name number no litre liter kilo kg packet piece bottle
  ko ka ki ke ne se par mein me yaad dilao dilana bhejo pathva पाठवा भेजो याद दिलाओ दिलाना
  बनाओ दिखाओ दिखा दो लिखो बोलो आज का की के को ने में से पर है हैं या तो भी ये वो एक
  दाखवा सांगा लिहा आजचा आहे नाही काय`.split(/\s+/).map(looseKey));

const round = (n) => Math.round(n * 100) / 100;
const clip = (s, n = UI_CAPS.name) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const titleWord = (w) => /^[\p{L}]/u.test(w) && w === w.toLowerCase() && /^[a-z]/i.test(w) ? w[0].toUpperCase() + w.slice(1) : w;

export const copyOf = (lang) => COPY[isLang(lang) && COPY[lang] ? lang : 'en'] || COPY.en;

function itemLabel(key, said, lang) {
  const row = ITEMS[key];
  const name = row ? (row[lang] || row.en || said) : said;
  return lang === 'en' ? titleWord(name) : name;
}

function rateFor(key, unit) {
  const row = RATES[key];
  if (!row) return null;
  if (unit && row[unit] != null) return row[unit];
  return null;
}

function dayOf(token) {
  const k = looseKey(token);
  return DAYS.find((d) => d.keys.has(k)) || null;
}

/** Number runs in token order. A unit sticks to the number before it. A currency word marks rupees. */
function readNumbers(tokens) {
  const out = [];
  let i = 0;
  while (i < tokens.length) {
    const word = lookupNumberWord(tokens[i]);
    const soft = softNumber(tokens[i]);
    if (!word && soft == null) { i++; continue; }
    const parts = [];
    const from = i;
    if (soft != null && !word) { parts.push({ kind: 'num', value: soft }); i++; }
    else {
      while (i < tokens.length) {
        const p = lookupNumberWord(tokens[i]);
        if (!p) break;
        parts.push(p); i++;
      }
    }
    const value = combine(parts);
    if (value == null) continue;
    let unit = null;
    if (i < tokens.length && UNIT.has(looseKey(tokens[i]))) { unit = UNIT.get(looseKey(tokens[i])); i++; }
    let money = !unit && (value >= 1);
    if (i < tokens.length && MONEY.has(looseKey(tokens[i]))) { money = true; i++; }
    if (from > 0 && MONEY.has(looseKey(tokens[from - 1]))) money = true;
    out.push({ value, unit, money: money && !unit, from, to: i });
  }
  return out;
}

/**
 * Names, goods, amounts and chart points taken from the words. Nothing here is guessed beyond the rate card.
 * Returns { lang, lines, people, points, amounts, period, adding }.
 */
export function extractFacts(text, langHint) {
  const tokens = tokenize(text);
  const lang = isLang(langHint) ? langHint : detectLang(text, tokens, 'hi');
  const numbers = readNumbers(tokens);
  const used = new Set();
  for (const n of numbers) for (let i = n.from; i < n.to; i++) used.add(i);

  const points = [];
  for (let i = 0; i < tokens.length; i++) {
    const day = dayOf(tokens[i]);
    if (!day) continue;
    const n = numbers.find((x) => !x.unit && x.from >= i && x.from <= i + 3 && !x._point);
    if (!n) continue;
    n._point = true;
    points.push({ label: day.label, value: n.value });
  }

  const lines = [];
  const people = [];
  let pendingMoney = null;
  const ranges = [];
  {
    let start = 0;
    tokens.forEach((t, i) => {
      if (AND.has(looseKey(t))) { if (i > start) ranges.push([start, i]); start = i + 1; }
    });
    if (start < tokens.length) ranges.push([start, tokens.length]);
    if (!ranges.length) ranges.push([0, tokens.length]);
  }

  for (const [a, b] of ranges) {
    const nums = numbers.filter((n) => n.from >= a && n.from < b && !n._point && !n._used);
    const items = [];
    for (let i = a; i < b; i++) {
      if (used.has(i)) continue;
      const key = ITEM.get(looseKey(tokens[i]));
      if (key) items.push({ key, i, said: tokens[i] });
    }
    const lows = [];
    for (let i = a; i < b; i++) if (LOW.has(looseKey(tokens[i]))) lows.push(i);
    const lowAt = (i) => lows.some((j) => items.reduce((best, it) => Math.abs(it.i - j) < Math.abs(best - j) ? it.i : best, items[0]?.i ?? -1) === i);
    const qtys = nums.filter((n) => n.unit);
    const moneys = nums.filter((n) => !n.unit);
    if (items.length) {
      items.forEach((it, k) => {
        const qtyN = qtys[k] || (items.length === 1 ? qtys[0] : null);
        const moneyN = moneys[k] || (items.length === 1 ? moneys[0] : null);
        if (qtyN) qtyN._used = true;
        if (moneyN) moneyN._used = true;
        const qty = qtyN ? qtyN.value : (moneyN ? null : 1);
        const unit = qtyN?.unit || null;
        const card = rateFor(it.key, unit);
        let rate = null, amount = null;
        if (moneyN && qty) {
          const asRate = moneyN.value;
          const asTotal = moneyN.value;
          if (card && asRate <= card * 3 && asRate * qty > card * qty * 1.4) { rate = card; amount = round(asTotal); }
          else if (card && Math.abs(asRate - card) <= Math.abs(asTotal / qty - card)) { rate = asRate; amount = round(asRate * qty); }
          else { amount = round(asTotal); rate = round(asTotal / qty); }
        } else if (moneyN) { amount = round(moneyN.value); }
        else if (card != null && qty) { rate = card; amount = round(card * qty); }
        lines.push({ key: it.key, name: itemLabel(it.key, it.said, lang), qty, unit, rate, amount, low: lowAt(it.i) });
      });
    } else if (qtys.length) {
      qtys.forEach((qtyN) => {
        qtyN._used = true;
        let said = null, at = -1;
        for (let i = a; i < b; i++) {
          if (used.has(i) || STOP.has(looseKey(tokens[i])) || dayOf(tokens[i]) || lookupNumberWord(tokens[i])) continue;
          if (Math.abs(i - qtyN.from) < Math.abs(at - qtyN.from)) { said = tokens[i]; at = i; }
        }
        if (said) used.add(at);
        const moneyN = moneys.find((n) => !n._used);
        if (moneyN) moneyN._used = true;
        const amount = moneyN ? round(moneyN.value) : null;
        const rate = amount != null && qtyN.value ? round(amount / qtyN.value) : null;
        lines.push({ key: null, name: said ? titleWord(said) : copyOf(lang).qty, qty: qtyN.value, unit: qtyN.unit, rate, amount, low: lowAt(at) });
      });
    }
    const named = [];
    for (let i = a; i < b; i++) {
      if (used.has(i)) continue;
      const raw = tokens[i];
      const k = looseKey(raw);
      if (!k || k.length < 2 || STOP.has(k) || dayOf(raw) || ITEM.has(k) || UNIT.has(k) || LOW.has(k) || MONEY.has(k)) continue;
      if (lookupNumberWord(raw) || softNumber(raw) != null) continue;
      named.push({ name: titleWord(raw), amount: null });
    }
    const freeMoney = moneys.filter((n) => !n._used);
    named.forEach((person, k) => {
      if (freeMoney[k]) { person.amount = freeMoney[k].value; freeMoney[k]._used = true; }
      people.push(person);
    });
    for (const n of freeMoney) if (!n._used) { n._used = true; pendingMoney = n.value; }
  }
  const amounts = [];
  if (pendingMoney != null) amounts.push(pendingMoney);
  for (const n of numbers) if (!n._used && !n._point && !n.unit) amounts.push(n.value);

  let period = null;
  const flat = tokens.map(looseKey);
  if (flat.some((t) => ['today', 'aaj', 'आज', 'aajcha', 'आजचा'].includes(t))) period = 'today';
  else if (flat.some((t) => ['week', 'hafte', 'hafta', 'सप्ताह', 'हफ्ता', 'आठवडा'].includes(t))) period = 'week';
  else if (flat.some((t) => ['month', 'mahina', 'mahine', 'महीना', 'महिना'].includes(t))) period = 'month';

  return {
    lang, lines: lines.slice(0, UI_CAPS.rows), people: people.slice(0, UI_CAPS.rows),
    points: points.slice(0, UI_CAPS.points), amounts: amounts.slice(0, UI_CAPS.rows), period,
    adding: tokens.some((t) => ADD.has(looseKey(t))),
  };
}

const SCREEN_HINTS = [
  ['stock', ['stock', 'inventory', 'माल', 'स्टॉक', 'स्टाक']],
  ['chart', ['chart', 'graph', 'ग्राफ', 'चार्ट', 'ग्राफ']],
  ['remind', ['remind', 'reminder', 'याद', 'आठवण', 'याद']],
  ['form', ['form', 'फॉर्म', 'फॉर्म']],
  ['bill', ['bill', 'invoice', 'receipt', 'बिल', 'रसीद', 'बिल']],
  ['udhaar', ['udhaar', 'udhar', 'बाकी', 'उधार', 'उधारी', 'dues', 'khata', 'खाता']],
  ['totals', ['total', 'totals', 'hisaab', 'हिसाब', 'हिशोब', 'sales', 'बिक्री', 'विक्री']],
  ['list', ['list', 'सूची', 'यादी']],
  ['confirm', ['confirm', 'save', 'सेव']],
  ['note', ['note', 'नोट']],
];

/** A screen from the words alone, when Decisions is not asked or not sure. */
export function guessScreen(text, facts) {
  const keys = new Set(tokenize(text).map(looseKey));
  for (const [screen, words] of SCREEN_HINTS) if (words.some((w) => keys.has(looseKey(w)))) return screen;
  if (facts?.points?.length) return 'chart';
  if (facts?.lines?.length) return 'bill';
  if (facts?.people?.length) return 'udhaar';
  if (facts?.amounts?.length) return 'totals';
  return 'note';
}

function sumAmounts(rows) {
  const nums = rows.map((r) => r.amount).filter((n) => typeof n === 'number' && Number.isFinite(n));
  return nums.length ? round(nums.reduce((a, b) => a + b, 0)) : null;
}

function labelsOf(c) {
  return { total: c.total, due: c.due, rate: c.rate, qty: c.qty, paid: c.paid, send: c.send, yes: c.yes, no: c.no, low: c.low, shop: c.shop, save: c.save, unpriced: c.unpriced };
}

function row(line) {
  return {
    name: clip(line.name), qty: line.qty ?? null, unit: line.unit || null, rate: line.rate ?? null,
    amount: line.amount ?? null, meta: null, low: !!line.low, mark: null,
  };
}

/**
 * The spec both clients render. `decision` is the Decisions reading (or the Flash-Lite fallback in the same shape),
 * or null. `prior` is the previous spec when this utterance edits it. Arithmetic stays here.
 */
export function compose({ text, lang, decision = null, prior = null }) {
  const facts = extractFacts(text, lang);
  const L = facts.lang;
  const c = copyOf(L);
  let screen = decision?.screen && SCREENS.includes(decision.screen) ? decision.screen : guessScreen(text, facts);
  if (decision && decision.screenProb != null && decision.screenProb < 0.45) screen = guessScreen(text, facts);
  const tone = decision?.tone && TONES.includes(decision.tone) ? decision.tone : (screen === 'udhaar' || screen === 'remind' ? 'due' : screen === 'stock' ? 'paper' : 'paper');
  const period = decision?.period || facts.period || null;
  const refine = (decision?.refine >= 0.6 || (!decision && facts.adding)) && prior && prior.screen === screen;

  const spec = {
    v: 1, screen, lang: L, tone, title: c[screen] || c.note, subtitle: period ? c[period] || '' : '',
    total: null, rows: [], points: [], fields: [], remind: null, note: null, actions: [], empty: null, labels: labelsOf(c),
  };

  if (screen === 'bill' || screen === 'stock') {
    let lines = facts.lines.map(row);
    if (refine && Array.isArray(prior.rows)) {
      const kept = prior.rows.filter((r) => !lines.some((n) => n.name === r.name));
      lines = [...kept, ...lines].slice(0, UI_CAPS.rows);
    }
    spec.rows = screen === 'stock' ? lines.map((r) => ({ ...r, rate: null, amount: null })) : lines;
    spec.total = screen === 'bill' ? sumAmounts(lines) : null;
    if (!lines.length) spec.empty = c.empty;
    if (screen === 'stock') spec.tone = lines.some((r) => r.low) ? 'alert' : tone;
  } else if (screen === 'udhaar' || screen === 'list') {
    let rows = facts.people.map((p) => ({ name: clip(p.name), qty: null, unit: null, rate: null, amount: p.amount ?? null, meta: null, low: false, mark: null }));
    if (!rows.length && facts.lines.length) rows = facts.lines.map(row);
    if (refine && Array.isArray(prior.rows)) {
      const kept = prior.rows.filter((r) => !rows.some((n) => n.name === r.name));
      rows = [...kept, ...rows].slice(0, UI_CAPS.rows);
    }
    spec.rows = rows;
    spec.total = sumAmounts(rows);
    spec.subtitle = [period ? c[period] : '', rows.length ? rows.map((r) => r.name).slice(0, 3).join(', ') : ''].filter(Boolean).join(' · ');
    if (!rows.length) spec.empty = c.empty;
  } else if (screen === 'chart') {
    let points = facts.points.map((p) => ({ label: p.label, value: p.value }));
    if (!points.length && facts.amounts.length) points = facts.amounts.map((v, i) => ({ label: String(i + 1), value: v }));
    if (refine && Array.isArray(prior.points)) {
      const kept = prior.points.filter((p) => !points.some((n) => n.label === p.label));
      points = [...kept, ...points].slice(0, UI_CAPS.points);
    }
    spec.points = points;
    spec.total = points.length ? round(points.reduce((a, p) => a + p.value, 0)) : null;
    spec.tone = 'paper';
    if (!points.length) spec.empty = c.chartEmpty;
    const shape = decision?.chart === 'line' ? 'line' : 'bar';
    spec.chart = shape;
  } else if (screen === 'remind') {
    const who = facts.people[0]?.name || prior?.remind?.who || '';
    const amount = facts.people[0]?.amount ?? facts.amounts[0] ?? prior?.remind?.amount ?? null;
    spec.remind = { who: clip(who), amount, when: period ? c[period] : c.today };
    spec.title = c.remind;
    spec.subtitle = who;
    spec.actions = [{ id: 'send', label: c.send }];
    spec.tone = 'due';
  } else if (screen === 'form') {
    spec.fields = [
      { id: 'name', label: c.name, kind: 'text', value: facts.people[0]?.name || '' },
      { id: 'phone', label: c.phone, kind: 'tel', value: '' },
      { id: 'amount', label: c.amount, kind: 'number', value: facts.amounts[0] != null ? String(facts.amounts[0]) : '' },
      { id: 'when', label: c.when, kind: 'text', value: period ? c[period] : '' },
    ].slice(0, UI_CAPS.fields);
    spec.actions = [{ id: 'save', label: c.save }];
  } else if (screen === 'totals') {
    const sum = sumAmounts(facts.lines) ?? (facts.amounts.length ? round(facts.amounts.reduce((a, b) => a + b, 0)) : null) ?? sumAmounts(facts.people.map((p) => ({ amount: p.amount })));
    const which = period || 'today';
    spec.rows = ['today', 'week', 'month'].map((p) => ({
      name: c[p], qty: null, unit: null, rate: null, amount: p === which ? sum : null, meta: null, low: false, mark: null,
    }));
    spec.total = sum;
    spec.subtitle = c[which] || '';
    spec.title = c.totals;
  } else if (screen === 'confirm') {
    spec.title = c.confirm;
    spec.subtitle = prior?.title || '';
    spec.actions = [{ id: 'yes', label: c.yes }, { id: 'no', label: c.no }];
    spec.note = prior?.title ? clip(prior.title, 80) : null;
  } else {
    spec.screen = 'note';
    spec.title = c.note;
    spec.note = clip(text, 280);
    spec.empty = spec.note ? null : c.empty;
  }
  if (screen !== 'chart') spec.chart = 'none';
  return spec;
}

/** The Decisions call. The rubric is fixed and short; the only variable text is the utterance and the open screen. */
export function screenRequest(text, priorScreen = null) {
  const said = clip(text, UI_CAPS.textChars);
  const on = SCREENS.includes(priorScreen) ? priorScreen : null;
  return {
    model: 'gemini-decision-1',
    input: { type: 'text', text: `Shopkeeper, any Indian language:\n«${said}»${on ? `\nOpen:${on}` : ''}` },
    questions: {
      screen: { type: 'choice', instructions: 'Which screen?', criteria: {
        bill: 'A bill of goods, with quantities.', udhaar: 'Who owes, a credit list.', stock: 'Stock on hand.',
        chart: 'A chart of sales or totals.', form: 'A form to fill.', remind: 'Chase a payment.',
        totals: 'Today, week or month totals.', list: 'A list of people or tasks.', note: 'A note to self.',
        confirm: 'Yes or no to the open screen.',
      } },
      tone: { type: 'choice', instructions: 'Money colour.', criteria: {
        due: 'Still owed.', paid: 'Money received.', alert: 'Low or overdue.', paper: 'Neutral.',
      } },
      chart: { type: 'choice', instructions: 'Chart shape.', criteria: { bar: 'Bars.', line: 'A line.', none: 'Not a chart.' } },
      period: { type: 'choice', instructions: 'Period named.', criteria: { today: 'Today.', week: 'This week.', month: 'This month.', none: 'None.' } },
      refine: { type: 'noul', instructions: 'These words edit the open screen instead of starting a new one.' },
    },
  };
}

function pick(answer, ids) {
  if (!answer || answer.type !== 'choice' || !ids.includes(answer.choice)) return null;
  const p = Number(answer.probabilities?.[answer.choice] ?? answer.confidence);
  return { choice: answer.choice, prob: Number.isFinite(p) ? p : 0 };
}

/** Decisions answers -> { screen, screenProb, tone, chart, period, refine } or null. */
export function readScreen(answers) {
  const screen = pick(answers?.screen, SCREENS);
  if (!screen) return null;
  const tone = pick(answers?.tone, TONES);
  const chart = pick(answers?.chart, ['bar', 'line', 'none']);
  const period = pick(answers?.period, ['today', 'week', 'month', 'none']);
  const refine = Number(answers?.refine?.noul);
  return {
    screen: screen.choice, screenProb: screen.prob,
    tone: tone?.choice || 'paper',
    chart: chart?.choice || 'none',
    period: period && period.choice !== 'none' ? period.choice : null,
    refine: Number.isFinite(refine) ? refine : 0,
  };
}

export const FALLBACK_SCHEMA = {
  type: 'OBJECT',
  properties: {
    screen: { type: 'STRING', enum: SCREENS },
    tone: { type: 'STRING', enum: TONES },
    chart: { type: 'STRING', enum: ['bar', 'line', 'none'] },
    period: { type: 'STRING', enum: ['today', 'week', 'month', 'none'] },
    refine: { type: 'BOOLEAN' },
  },
  required: ['screen', 'tone', 'chart', 'period', 'refine'],
  propertyOrdering: ['screen', 'tone', 'chart', 'period', 'refine'],
};

/** Flash-Lite body. Same closed fields as Decisions, never a design. */
export function fallbackRequest({ text, lang, priorScreen }) {
  const said = clip(text, UI_CAPS.textChars);
  return {
    systemInstruction: { parts: [{ text: 'Choose a screen for a shop voice app. JSON only. Do not write labels or prices.' }] },
    contents: [{ role: 'user', parts: [{ text: `${lang || 'hi'}${priorScreen ? ` open:${priorScreen}` : ''}\n«${said}»` }] }],
    generationConfig: {
      temperature: 0, maxOutputTokens: UI_FALLBACK_TOKENS, responseMimeType: 'application/json', responseSchema: FALLBACK_SCHEMA,
      thinkingConfig: { thinkingBudget: 0 },
    },
  };
}

export function readFallback(raw) {
  let out; try { out = JSON.parse(String(raw ?? '').replace(/^```(?:json)?|```$/g, '').trim()); } catch { return null; }
  return readScreen({
    screen: { type: 'choice', choice: out?.screen, confidence: 0.7 },
    tone: { type: 'choice', choice: out?.tone, confidence: 0.7 },
    chart: { type: 'choice', choice: out?.chart, confidence: 0.7 },
    period: { type: 'choice', choice: out?.period, confidence: 0.7 },
    refine: { type: 'noul', noul: out?.refine ? 0.9 : 0.1 },
  });
}

export function readUsage(j) {
  const u = j?.usage || j?.usageMetadata || {};
  const inn = Number(u.total_input_tokens ?? u.totalInputTokens ?? u.promptTokenCount ?? u.prompt_token_count);
  const out = Number(u.total_output_tokens ?? u.totalOutputTokens ?? u.candidatesTokenCount ?? u.candidates_token_count);
  return { in: Number.isFinite(inn) ? inn : 0, out: Number.isFinite(out) ? out : 0 };
}

function clipRow(r) {
  if (!r || typeof r !== 'object') return null;
  const qty = Number(r.qty), rate = Number(r.rate), amount = Number(r.amount);
  return {
    name: clip(r.name), qty: Number.isFinite(qty) ? qty : null, unit: r.unit ? clip(r.unit, 12) : null,
    rate: Number.isFinite(rate) ? rate : null, amount: Number.isFinite(amount) ? amount : null,
    low: r.low === true, mark: r.mark === 'paid' ? 'paid' : null,
  };
}

/** The previous spec, cut down to what a follow-up is allowed to edit. */
export function clipPrior(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  if (!SCREENS.includes(v.screen)) return null;
  const rows = Array.isArray(v.rows) ? v.rows.map(clipRow).filter((r) => r && r.name).slice(0, UI_CAPS.rows) : [];
  const points = Array.isArray(v.points) ? v.points.map((p) => {
    const value = Number(p?.value);
    return p && clip(p.label, 16) && Number.isFinite(value) ? { label: clip(p.label, 16), value } : null;
  }).filter(Boolean).slice(0, UI_CAPS.points) : [];
  const remind = v.remind && typeof v.remind === 'object' ? { who: clip(v.remind.who), amount: Number.isFinite(Number(v.remind.amount)) ? Number(v.remind.amount) : null, when: clip(v.remind.when, 24) } : null;
  return { screen: v.screen, title: clip(v.title, 48), rows, points, remind };
}

/** Checks a POST /api/ui body. */
export function cleanScreen(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'body must be a JSON object' };
  const text = typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim() : '';
  if (!text || text.length > UI_CAPS.textChars) return { error: `text must be 1-${UI_CAPS.textChars} characters` };
  if (body.lang != null && body.lang !== '' && !isLang(body.lang)) return { error: 'unsupported lang' };
  let prior = null;
  if (body.prior != null) {
    if (typeof body.prior !== 'object' || Array.isArray(body.prior)) return { error: 'prior must be an object' };
    if (Buffer.byteLength(JSON.stringify(body.prior)) > UI_CAPS.priorBytes) return { error: 'prior is too large' };
    prior = clipPrior(body.prior);
  }
  return { text, lang: isLang(body.lang) ? body.lang : null, prior };
}
