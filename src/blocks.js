// Turns a screen spec into hand-drawn blocks. Decisions only picks the screen (and a short layout).
// Item names the shop already knows come from the rate card. A few open requests can ask for at most
// UI_WORDS_TOKENS of JSON (names and amounts), never HTML.
import { tokenize } from './parser.js';
import { looseKey } from './translit.js';

export const UI_WORDS_TOKENS = 120;
export const LAYOUTS = ['cart', 'people', 'flow', 'sheet', 'plain'];

const PAY = new Set(['pay', 'payment', 'chuka', 'chukao', 'bharo', 'भुगतान', 'चुकाओ', 'भरो'].map(looseKey));
const ORDER = new Set(['order', 'mangao', 'mangwa', 'mangaao', 'मंगाओ', 'ऑर्डर', 'order'].map(looseKey));
const SEND = new Set(['whatsapp', 'send', 'bhejo', 'pathva', 'pathava', 'भेजो', 'पाठवा', 'पाठव'].map(looseKey));
const SUPPLIER = new Set(['supplier', 'vendor', 'dudhwala', 'doodhwala', 'सप्लायर'].map(looseKey));
const REMOVE = new Set(['remove', 'delete', 'hatao', 'hata', 'nikaal', 'nikaalo', 'हटाओ', 'हटा', 'काढ'].map(looseKey));
const CHANGE = new Set(['change', 'badlo', 'badal', 'बदलो', 'बदला'].map(looseKey));
const YES = new Set(['yes', 'haan', 'han', 'ha', 'ho', 'ok', 'okay', 'theek', 'thik', 'हाँ', 'हां', 'हो', 'ठीक'].map(looseKey));
const NO = new Set(['no', 'nahi', 'nahin', 'cancel', 'radd', 'नहीं', 'नाही', 'रद्द'].map(looseKey));
const WRITE = new Set(['likho', 'likh', 'write', 'jodo', 'note', 'लिखो', 'लिख', 'लिखना', 'जोड़ो', 'जमा'].map(looseKey));
const SHOW = new Set(['dikhao', 'dikha', 'dikhava', 'dakhav', 'show', 'batao', 'bata', 'kitna', 'kiti', 'दिखाओ', 'दिखा', 'दिखाइए', 'बताओ', 'कितना', 'किती'].map(looseKey));
const PAID = new Set(['jama', 'payment', 'paid', 'जमा', 'पेमेंट', 'भरले', 'चुकाया'].map(looseKey));

const WORD = {
  en: {
    cart: 'Cart', address: 'Address', pay: 'Pay', receipt: 'Receipt', amount: 'Amount', message: 'Message', send: 'Send',
    bill: 'Bill', demo: 'Demo', sayYes: 'Say haan to pay', sent: 'Shown here only. Nothing was sent.',
    paid: 'Marked paid in the khata. No real payment.', cheaper: 'Cheaper', emi: 'Each month', months: '12 months',
    party: 'Party menu', guests: 'Guests', compare: 'Compare', loan: 'Loan', prices: 'Price list', tempo: 'Tempo',
    when: 'Tomorrow, 9:00', where: 'Main Road, at the shop', collect: 'Collect at the counter',
    hold: 'Half day', full: 'Full day', veg: 'Veg', sweet: 'With sweets', plain: 'No sweets',
    counter: 'Counter', supplier: 'Supplier',
  },
  hi: {
    cart: 'टोकरी', address: 'पता', pay: 'भुगतान', receipt: 'रसीद', amount: 'रकम', message: 'संदेश', send: 'भेजो',
    bill: 'बिल', demo: 'डेमो', sayYes: 'भुगतान के लिए हाँ बोलो', sent: 'यहीं दिखाया है। कहीं नहीं भेजा।',
    paid: 'खाते में लिखा। असली भुगतान नहीं।', cheaper: 'सस्ता', emi: 'हर महीने', months: '12 महीने',
    party: 'पार्टी मेनू', guests: 'मेहमान', compare: 'तुलना', loan: 'कर्ज', prices: 'रेट लिस्ट', tempo: 'टेम्पो',
    when: 'कल, 9:00', where: 'मेन रोड, दुकान पर', collect: 'दुकान से ले जाएँ',
    hold: 'आधा दिन', full: 'पूरा दिन', veg: 'शाकाहारी', sweet: 'मिठाई के साथ', plain: 'बिना मिठाई',
    counter: 'काउंटर', supplier: 'सप्लायर',
  },
  mr: {
    cart: 'टोकरी', address: 'पत्ता', pay: 'पेमेंट', receipt: 'पावती', amount: 'रक्कम', message: 'संदेश', send: 'पाठवा',
    bill: 'बिल', demo: 'डेमो', sayYes: 'पेमेंटसाठी हो म्हणा', sent: 'इथे दाखवले. कुठे पाठवले नाही.',
    paid: 'खात्यात लिहिले. खरे पेमेंट नाही.', cheaper: 'स्वस्त', emi: 'दर महिना', months: '12 महिने',
    party: 'पार्टी मेनू', guests: 'पाहुणे', compare: 'तुलना', loan: 'कर्ज', prices: 'रेट यादी', tempo: 'टेम्पो',
    when: 'उद्या, 9:00', where: 'मेन रोड, दुकानात', collect: 'दुकानातून न्या',
    hold: 'अर्धा दिवस', full: 'पूर्ण दिवस', veg: 'शाकाहारी', sweet: 'मिठाईसह', plain: 'मिठाईशिवाय',
    counter: 'काउंटर', supplier: 'सप्लायर',
  },
};

const round = (n) => Math.round(n * 100) / 100;
const clip = (s, n = 40) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const say = (lang) => WORD[lang] || WORD.en;
const keysOf = (text) => new Set(tokenize(text).map(looseKey));
const has = (keys, set) => [...set].some((k) => keys.has(k));

export const isYes = (text) => has(keysOf(text), YES);
export const isNo = (text) => has(keysOf(text), NO) && !has(keysOf(text), YES);

function rowOf(line) {
  return {
    name: clip(line.name), key: line.key || null, qty: line.qty ?? null, unit: line.unit || null, rate: line.rate ?? null,
    amount: line.amount ?? null, meta: null, low: !!line.low, mark: null,
  };
}

function sumRows(rows) {
  const nums = rows.map((r) => r.amount).filter((n) => typeof n === 'number' && Number.isFinite(n));
  return nums.length ? round(nums.reduce((a, b) => a + b, 0)) : null;
}

/** A line with no unit takes the rate card's first unit, so "oil" still has a price. */
export function priceLine(line, rates) {
  const next = { ...line };
  const card = line.key ? rates?.[line.key] : null;
  if (next.amount == null && card) {
    const unit = next.unit || Object.keys(card)[0];
    const rate = card[unit];
    if (rate != null) {
      const qty = next.qty || 1;
      next.qty = qty; next.unit = unit; next.rate = rate; next.amount = round(rate * qty);
    }
  }
  return rowOf(next);
}

/**
 * A follow-up that edits the open screen: add, remove, change the quantity, put it in someone's name, or cancel.
 * Null when the words start a new screen.
 */
export function editOf(text, facts) {
  const keys = keysOf(text);
  if (has(keys, NO) && !facts?.lines?.length && !facts?.amounts?.length) return { op: 'cancel' };
  if (has(keys, REMOVE)) {
    const name = facts?.lines?.[0]?.name || facts?.people?.[0]?.name || '';
    return name ? { op: 'remove', name } : null;
  }
  if (has(keys, CHANGE)) {
    const line = facts?.lines?.[0];
    const qty = line?.qty ?? facts?.amounts?.[0];
    if (qty == null) return null;
    return { op: 'qty', qty, unit: line?.unit || null, name: line?.name || '' };
  }
  if (/naam pe|ke naam|in the name|नाम पे|नाम पर|नावावर|नावावर/.test(String(text).toLowerCase()) || /नाम पे|के नाम|नावावर/.test(text)) {
    const name = facts?.people?.map((p) => p.name).find((n) => !/naam|name|likho|लिखो/.test(n)) || facts?.people?.[0]?.name;
    return name ? { op: 'name', name } : null;
  }
  if (facts?.adding && facts.lines?.length) return { op: 'add' };
  return null;
}

/**
 * A new khata line, not a request to read the balance. "रमेश को 200 रुपये उधार लिखो" writes ₹200.
 * "दिखाओ" reads the book and does not write.
 */
export function entryOf(text, facts) {
  const keys = keysOf(text);
  if (!has(keys, WRITE) || has(keys, SHOW)) return null;
  const person = (facts?.people || []).find((p) => p.amount != null);
  if (!person || !(person.amount > 0)) return null;
  return { name: person.name, amount: person.amount, type: has(keys, PAID) ? 'payment' : 'credit' };
}

/** An outcome the app can walk through: order and pay, bill and send, or pay a supplier. */
export function actOf(text, facts) {
  const keys = keysOf(text);
  const pay = has(keys, PAY);
  const supplier = has(keys, SUPPLIER) || /milk supplier|दूध\s*वाल|दूधवाल/.test(text);
  if (pay && supplier) {
    const amount = facts?.amounts?.[0] ?? facts?.lines?.map((l) => l.amount).find((n) => n >= 1) ?? null;
    const who = /milk supplier/i.test(text) ? 'Milk supplier' : /दूध/.test(text) ? 'दूध वाला' : (facts?.people?.[0]?.name || 'Supplier');
    return { kind: 'pay', who, amount };
  }
  if (pay && has(keys, ORDER)) return { kind: 'order', who: facts?.people?.[0]?.name || '' };
  if (has(keys, SEND)) {
    const who = (facts?.people || []).map((p) => p.name).find((n) => !/whats?app/i.test(n)) || '';
    if (who || /bill|बिल/.test(text)) return { kind: 'bill', who };
  }
  return null;
}

/** A request the ten shop screens do not already cover. */
export function openOf(text, screen, facts) {
  const s = String(text).toLowerCase();
  if (/party|पार्टी|मेहमान|पाहुण/.test(text) && /menu|मेनू|खान|food|khana|जेवण/.test(text)) return 'party';
  if (/compar|तुलना|तुलना/.test(s) || /\bvs\b/.test(s)) return 'compare';
  if (/loan|emi|कर्ज|ब्याज|interest/.test(s)) return 'loan';
  if (/price list|rate list|rate card|रेट लिस्ट|भाव सूची|रेट यादी/.test(s)) return 'prices';
  if (/tempo|टेम्पो|टेंपो/.test(text)) return 'tempo';
  if (screen === 'note' && !facts?.lines?.length && !facts?.points?.length) return 'open';
  return null;
}

function steps(items) {
  return { k: 'steps', items, show: 0 };
}

export function standardBlocks(spec, copy) {
  const c = copy || {};
  const rows = spec.rows || [];
  if (spec.screen === 'bill' || spec.screen === 'stock') {
    const blocks = [{ k: 'items', rows, show: 0 }];
    if (spec.screen === 'bill') blocks.push({ k: 'sum', label: c.total || 'Total', amount: spec.total, show: 0 });
    return blocks;
  }
  if (spec.screen === 'udhaar' || spec.screen === 'list') {
    return [{ k: 'list', rows, show: 0 }, { k: 'sum', label: spec.screen === 'udhaar' ? (c.due || 'Due') : (c.total || 'Total'), amount: spec.total, show: 0 }];
  }
  if (spec.screen === 'totals') return [{ k: 'list', rows, show: 0 }, { k: 'sum', label: c.total || 'Total', amount: spec.total, show: 0 }];
  if (spec.screen === 'chart') return [{ k: 'chart', points: spec.points || [], shape: spec.chart || 'bar', show: 0 }, { k: 'sum', label: c.total || 'Total', amount: spec.total, show: 0 }];
  if (spec.screen === 'form') return [{ k: 'fields', fields: spec.fields || [], show: 0 }];
  if (spec.screen === 'remind') {
    const blocks = [{ k: 'confirm', text: spec.note || spec.remind?.who || '', show: 0 }];
    if (spec.remind?.when) blocks.push({ k: 'when', label: spec.remind.when, show: 0 });
    if (spec.remind?.amount != null) blocks.push({ k: 'sum', label: c.amount || 'Amount', amount: spec.remind.amount, show: 0 });
    return blocks;
  }
  if (spec.screen === 'confirm') return [{ k: 'confirm', text: spec.note || spec.subtitle || '', show: 0 }];
  return [{ k: 'confirm', text: spec.note || spec.empty || '', show: 0 }];
}

function asAct(spec, act, ctx) {
  const w = say(spec.lang);
  const rates = ctx.rates || {};
  spec.demo = true;
  spec.customer = act.who || null;
  spec.open = false;
  if (act.kind === 'order') {
    const rows = (ctx.facts?.lines || []).map((line) => priceLine(line, rates));
    spec.screen = 'bill';
    spec.title = w.cart;
    spec.rows = rows;
    spec.total = sumRows(rows);
    spec.tone = 'paper';
    spec.act = { kind: 'order', steps: [w.cart, w.address, w.pay, w.receipt], at: 0, hold: 2, who: act.who || w.counter, amount: spec.total };
    spec.blocks = [
      steps(spec.act.steps),
      { k: 'items', rows, show: 0 },
      { k: 'sum', label: ctx.copy?.total || 'Total', amount: spec.total, show: 0 },
      { k: 'address', title: w.address, lines: [w.where, w.collect], show: 1 },
      { k: 'pay', who: spec.act.who, amount: spec.total, vpa: '', text: w.sayYes, demo: true, show: 2 },
      { k: 'receipt', title: w.receipt, lines: rows.map((r) => r.name), amount: spec.total, text: w.paid, demo: true, show: 3 },
    ];
    spec.actions = [{ id: 'pay', label: w.pay }];
    return spec;
  }
  if (act.kind === 'bill') {
    spec.screen = 'bill';
    spec.title = w.bill;
    spec.subtitle = act.who || '';
    spec.tone = 'due';
    spec.customer = act.who || null;
    spec.act = { kind: 'bill', steps: [w.bill, w.message, w.send], at: 0, hold: 2, who: act.who || '', amount: null };
    spec.blocks = [
      steps(spec.act.steps),
      { k: 'items', rows: spec.rows, show: 0 },
      { k: 'sum', label: ctx.copy?.due || 'Due', amount: spec.total, show: 0 },
      { k: 'confirm', text: act.who ? `${act.who}` : '', show: 1 },
      { k: 'receipt', title: w.send, lines: [act.who || w.bill], amount: spec.total, text: w.sent, demo: true, show: 2 },
    ];
    spec.actions = [{ id: 'pay', label: w.send }];
    return spec;
  }
  const amount = act.amount ?? null;
  spec.screen = 'confirm';
  spec.title = w.pay;
  spec.subtitle = act.who || w.supplier;
  spec.customer = act.who || w.supplier;
  spec.total = amount;
  spec.tone = 'paid';
  spec.rows = [{ name: spec.customer, qty: null, unit: null, rate: null, amount, meta: null, low: false, mark: null }];
  spec.act = { kind: 'pay', steps: [w.amount, w.pay, w.receipt], at: 0, hold: 1, who: spec.customer, amount };
  spec.blocks = [
    steps(spec.act.steps),
    { k: 'sum', label: w.amount, amount, show: 0 },
    { k: 'pay', who: spec.customer, amount, vpa: '', text: w.sayYes, demo: true, show: 1 },
    { k: 'receipt', title: w.receipt, lines: [spec.customer], amount, text: w.paid, demo: true, show: 2 },
  ];
  spec.actions = [{ id: 'pay', label: w.pay }];
  return spec;
}

function partyRows(lang, guests) {
  const names = lang === 'hi'
    ? ['समोसा', 'चाय', 'जलेबी']
    : lang === 'mr' ? ['समोसा', 'चहा', 'जिलबी'] : ['Samosa', 'Chai', 'Jalebi'];
  const qty = [guests * 2, guests, Math.max(1, Math.round(guests / 10))];
  const unit = ['pc', 'cup', 'kg'];
  const rate = [15, 10, 220];
  return names.map((name, i) => ({ name, qty: qty[i], unit: unit[i], rate: rate[i], amount: round(rate[i] * qty[i]), meta: null, low: false, mark: null }));
}

function compareRows(facts, rates, lang) {
  const lines = (facts?.lines || []).slice(0, 2).map((line) => priceLine({ ...line, qty: line.qty || 1 }, rates));
  if (lines.length >= 2) return lines;
  const sugar = priceLine({ key: 'sugar', name: lang === 'en' ? 'Sugar' : 'साखर', qty: 1, unit: 'kg' }, rates);
  const jag = priceLine({ key: 'jaggery', name: lang === 'en' ? 'Jaggery' : 'गुड़', qty: 1, unit: 'kg' }, rates);
  return [sugar, jag];
}

function emi(principal, annual, months) {
  const r = annual / 12 / 100;
  if (!(principal > 0) || !(months > 0)) return null;
  if (r === 0) return round(principal / months);
  const f = (1 + r) ** months;
  return round(principal * r * f / (f - 1));
}

function asOpen(spec, kind, ctx) {
  const w = say(spec.lang);
  const rates = ctx.rates || {};
  const facts = ctx.facts || {};
  spec.open = false;
  spec.demo = false;
  spec.act = null;
  if (kind === 'party') {
    const guests = (facts.amounts || []).find((n) => n >= 4 && n <= 500) || 12;
    const rows = partyRows(spec.lang, guests);
    spec.screen = 'bill';
    spec.title = w.party;
    spec.subtitle = `${w.guests} ${guests}`;
    spec.rows = rows;
    spec.total = sumRows(rows);
    spec.blocks = [
      { k: 'chips', options: [w.veg, w.sweet, w.plain], show: 0 },
      { k: 'items', rows, show: 0 },
      { k: 'sum', label: ctx.copy?.total || 'Total', amount: spec.total, show: 0 },
    ];
    return spec;
  }
  if (kind === 'compare') {
    const rows = compareRows(facts, rates, spec.lang);
    const priced = rows.filter((r) => r.rate != null);
    const cheap = priced.slice().sort((a, b) => a.rate - b.rate)[0];
    spec.screen = 'list';
    spec.title = w.compare;
    spec.subtitle = cheap ? `${w.cheaper}: ${cheap.name}` : '';
    spec.rows = rows;
    spec.total = cheap?.rate ?? null;
    spec.blocks = [
      { k: 'items', rows, show: 0 },
      { k: 'sum', label: w.cheaper, amount: spec.total, show: 0 },
    ];
    return spec;
  }
  if (kind === 'loan') {
    const principal = facts.amounts?.[0] || 50000;
    const annual = facts.amounts?.[1] || 12;
    const months = 12;
    const each = emi(principal, annual, months);
    spec.screen = 'form';
    spec.title = w.loan;
    spec.subtitle = w.months;
    spec.total = each;
    spec.fields = [
      { id: 'principal', label: w.amount, kind: 'number', value: String(principal) },
      { id: 'rate', label: '%', kind: 'number', value: String(annual) },
      { id: 'months', label: w.months, kind: 'text', value: String(months) },
    ];
    spec.blocks = [
      { k: 'fields', fields: spec.fields, show: 0 },
      { k: 'sum', label: w.emi, amount: each, show: 0 },
    ];
    return spec;
  }
  if (kind === 'prices') {
    const rows = Object.entries(rates).slice(0, 8).map(([key, card]) => {
      const unit = Object.keys(card)[0];
      return priceLine({ key, name: key, qty: 1, unit }, rates);
    });
    spec.screen = 'list';
    spec.title = w.prices;
    spec.rows = rows;
    spec.total = null;
    spec.blocks = [{ k: 'list', rows, show: 0 }];
    return spec;
  }
  if (kind === 'tempo') {
    spec.screen = 'form';
    spec.title = w.tempo;
    spec.subtitle = w.when;
    spec.fields = [
      { id: 'when', label: w.when, kind: 'text', value: w.when },
      { id: 'where', label: w.address, kind: 'text', value: w.where },
    ];
    spec.blocks = [
      { k: 'chips', options: [w.hold, w.full], show: 0 },
      { k: 'when', label: w.when, show: 0 },
      { k: 'address', title: w.address, lines: [w.where], show: 0 },
      { k: 'fields', fields: spec.fields, show: 0 },
      { k: 'confirm', text: w.tempo, show: 0 },
    ];
    return spec;
  }
  const rows = (facts.people || []).slice(0, 6).map((p) => ({ name: clip(p.name), qty: null, unit: null, rate: null, amount: p.amount ?? null, meta: null, low: false, mark: null }));
  spec.screen = 'list';
  spec.title = clip(ctx.text, 48);
  spec.rows = rows;
  spec.total = sumRows(rows);
  spec.open = true;
  spec.blocks = rows.length
    ? [{ k: 'list', rows, show: 0 }, { k: 'sum', label: ctx.copy?.total || 'Total', amount: spec.total, show: 0 }]
    : [{ k: 'confirm', text: clip(ctx.text, 180), show: 0 }];
  return spec;
}

/** Attaches blocks, or replaces the spec when the words are an action or an open request. */
export function finish(spec, ctx) {
  const act = actOf(ctx.text, ctx.facts);
  if (act && spec.screen !== 'remind') return asAct(spec, act, ctx);
  const kind = openOf(ctx.text, spec.screen, ctx.facts);
  const known = spec.screen === 'remind' || spec.screen === 'totals' || spec.screen === 'chart';
  if (kind === 'open' && spec.screen === 'note') return asOpen(spec, kind, ctx);
  if (kind && kind !== 'open' && !known) return asOpen(spec, kind, ctx);
  spec.blocks = standardBlocks(spec, ctx.copy);
  spec.demo = !!spec.demo;
  spec.act = spec.act || null;
  spec.open = false;
  return spec;
}

/** After the book fills amounts, the sum and pay blocks follow. */
export function syncBlocks(spec) {
  if (!spec?.blocks) return spec;
  for (const b of spec.blocks) {
    if (b.k === 'items' || b.k === 'cart' || b.k === 'list') b.rows = spec.rows;
    if (b.k === 'sum') b.amount = spec.total;
    if ((b.k === 'pay' || b.k === 'receipt') && spec.act?.kind === 'bill') b.amount = spec.total;
    if (b.k === 'pay' && spec.act?.kind === 'order') b.amount = spec.total;
    if (b.k === 'receipt' && spec.act?.kind === 'order') b.amount = spec.total;
  }
  if (spec.act && (spec.act.kind === 'order' || spec.act.kind === 'bill')) spec.act.amount = spec.total;
  return spec;
}

const WORDS_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { name: { type: 'STRING' }, qty: { type: 'NUMBER' }, amount: { type: 'NUMBER' } },
        required: ['name'],
      },
    },
  },
  required: ['title', 'items'],
  propertyOrdering: ['title', 'items'],
};

/** A short JSON list for a request the rate card does not cover. Capped well under 150 output tokens. */
export function wordsRequest({ text, lang }) {
  const said = clip(text, 180);
  return {
    systemInstruction: { parts: [{ text: 'Shop screen. At most 6 short items. JSON only. No HTML, no prices you were not told.' }] },
    contents: [{ role: 'user', parts: [{ text: `${lang || 'hi'}\n«${said}»` }] }],
    generationConfig: {
      temperature: 0, maxOutputTokens: UI_WORDS_TOKENS, responseMimeType: 'application/json', responseSchema: WORDS_SCHEMA,
      thinkingConfig: { thinkingBudget: 0 },
    },
  };
}

export function readWords(raw) {
  let out;
  try { out = JSON.parse(String(raw ?? '').replace(/^```(?:json)?|```$/g, '').trim()); } catch { return null; }
  if (!out || typeof out !== 'object') return null;
  const items = Array.isArray(out.items) ? out.items : [];
  const clean = [];
  for (const it of items) {
    if (!it || typeof it.name !== 'string' || /[<>]/.test(it.name)) continue;
    const name = clip(it.name, 40);
    if (!name) continue;
    const qty = Number(it.qty), amount = Number(it.amount);
    clean.push({
      name,
      qty: Number.isFinite(qty) ? qty : null,
      amount: Number.isFinite(amount) ? amount : null,
    });
    if (clean.length === 6) break;
  }
  if (!clean.length) return null;
  return { title: clip(out.title, 48), items: clean };
}

export function applyWords(spec, words, copy) {
  if (!words?.items?.length) return spec;
  spec.title = words.title || spec.title;
  spec.rows = words.items.map((it) => ({ name: it.name, qty: it.qty, unit: null, rate: null, amount: it.amount, meta: null, low: false, mark: null }));
  spec.total = sumRows(spec.rows);
  spec.screen = 'list';
  spec.open = false;
  spec.note = null;
  spec.blocks = [
    { k: 'list', rows: spec.rows, show: 0 },
    { k: 'sum', label: copy?.total || 'Total', amount: spec.total, show: 0 },
  ];
  return spec;
}
