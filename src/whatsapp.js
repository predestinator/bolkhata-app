// WhatsApp from the book: the server sends Meta-approved templates (POST api/whatsapp/send, WhatsApp Cloud API), and the
// wa.me link with the same words stays as the fallback: when the server has no WhatsApp, the phone is offline, the
// customer has no number, or a send fails. The book stays on the phone: only the customer's number, the template, its
// language and the values are sent.
//
//   useConfig(cfg) -> bool       remembers api/config's whatsapp flag; true when it changed (the caller re-renders)
//   configured()                 the server can send WhatsApp templates
//   canSend()                    configured and online
//   hasPhone(c)                  the customer has a number the server can send to (10-15 digits)
//   shopOf(settings)             { shop, phone, vpa } for the messages, from the shop's settings
//   reminderMessage(c, bal, shop) / orderMessage(o, c, shop, dishes) / billMessage(e, c, bal, shop)
//                                -> { to, template, lang, params, text }; text is the same message for the wa.me link
//   sendTemplate(msg, { key })   -> { ok: true, id } | { ok: false, error, status }; never rejects. error is the
//                                server's ('bad input', 'opted-out', 'limit', 'upstream', 'upstream-timeout',
//                                'not-configured') or 'offline' | 'network' | 'timeout'
//   newKey()                     an Idempotency-Key: a second tap with the same key cannot send twice
import { inr, displayName, prettyPhone } from './ledger.js';
import { LANG } from './langs.js';

/** Template languages; every other app language gets the English template. */
export const WA_LANGS = ['hi', 'mr', 'en'];
export const waLang = (code) => (WA_LANGS.includes(code) ? code : 'en');

/**
 * The template bodies word for word as submitted to Meta (docs/OPS.md); {{n}} is params[n - 1]. server.js WA_TEMPLATES
 * holds the same variables in the same order.
 */
export const BODIES = {
  order_confirmation: {
    hi: 'नमस्ते {{1}} जी, {{2}} ने आपका ऑर्डर पक्का किया: {{3}}। कुल {{4}}। धन्यवाद।',
    mr: 'नमस्कार {{1}}, {{2}} यांनी तुमची ऑर्डर नक्की केली: {{3}}. एकूण {{4}}. धन्यवाद.',
    en: 'Hello {{1}}, {{2}} has confirmed your order: {{3}}. Total {{4}}. Thank you.',
  },
  bill_receipt: {
    hi: 'नमस्ते {{1}} जी, {{2}} ने आपके खाते में लिखा: {{3}}। अब बाकी {{4}}। धन्यवाद।',
    mr: 'नमस्कार {{1}}, {{2}} यांनी तुमच्या खात्यात नोंद केली: {{3}}. आता बाकी {{4}}. धन्यवाद.',
    en: 'Hello {{1}}, {{2}} has recorded this in your account: {{3}}. Balance due now {{4}}. Thank you.',
  },
  payment_reminder: {
    hi: 'नमस्ते {{1}} जी, {{2}} की ओर से भुगतान की याद। आपका {{3}} उधार बाकी है। आप {{4}} भुगतान कर सकते हैं। धन्यवाद।',
    mr: 'नमस्कार {{1}}, {{2}} कडून पैसे भरण्याची आठवण. तुमचे {{3}} उधार बाकी आहे. तुम्ही {{4}} पैसे भरू शकता. धन्यवाद.',
    en: 'Hello {{1}}, this is a payment reminder from {{2}}. Your pending balance is {{3}}. You can pay {{4}}. Thank you.',
  },
};

let enabled = false;
/** Takes api/config ({ whatsapp }). Returns true when the flag changed. */
export function useConfig(cfg) { const was = enabled; enabled = !!cfg?.whatsapp; return was !== enabled; }
export const configured = () => enabled;
export const canSend = () => enabled && globalThis.navigator?.onLine !== false;

/** 10-15 digits once separators and a 00 / 0 prefix are dropped; the server normalizes and has the last word. */
export function hasPhone(c) {
  const d = String(c?.phone || '').replace(/\D/g, '').replace(/^00|^0(?=\d{10}$)/, '');
  return d.length >= 10 && d.length <= 15;
}

/** The shop as messages name it: shop, else owner, else BolKhata; the shop phone and UPI ID when set. */
export const shopOf = (s = {}) => ({ shop: String(s.shop || s.owner || 'BolKhata').trim(), phone: String(s.phone || ''), vpa: String(s.vpa || '').trim() });

/** A body parameter Meta accepts: one line, no control characters, single spaces, 1-max characters. */
export function cleanParam(s, max = 300) {
  const v = String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
  return [...v].slice(0, max).join('').trim() || '-';
}

/** The message as the customer reads it: the body with its params in place. */
export const fill = (template, lang, params) => (BODIES[template]?.[waLang(lang)] || '').replace(/\{\{(\d+)\}\}/g, (_, n) => params[n - 1] ?? '');

const nameFor = (c, lang) => (lang === 'en' ? c.name : displayName(c, lang)) || c.name || '-';
const shopLine = ({ shop, phone }) => (prettyPhone(phone) ? `${shop} (${prettyPhone(phone)})` : shop);
const VPA = /^[\w.-]{2,256}@[a-z][\w.-]{1,63}$/i;
function message(template, lang, c, params) {
  const p = params.map((x) => cleanParam(x));
  return { to: String(c.phone || ''), template, lang, params: p, text: fill(template, lang, p) };
}

/** payment_reminder in the customer's language (the reminder's own language, Hindi when unset). */
export function reminderMessage(c, bal, shop = shopOf()) {
  const lang = waLang(c.lang || 'hi'), v = shop.vpa;
  const how = VPA.test(v) ? { hi: `UPI से ${v} पर`, mr: `UPI ने ${v} वर`, en: `by UPI to ${v}` } : { hi: 'दुकान पर', mr: 'दुकानात', en: 'at the shop' };
  return message('payment_reminder', lang, c, [nameFor(c, lang), shopLine(shop), inr(Math.max(0, bal)), how[lang]]);
}

/** order_confirmation for an order on the customer's khata. dishes: (lang) => "2 Masala Dosa, 1 Chai" in that language. */
export function orderMessage(o, c, shop = shopOf(), dishes = () => '') {
  const lang = waLang(c.lang || 'hi');
  return message('order_confirmation', lang, c, [nameFor(c, lang), shopLine(shop), cleanParam(typeof dishes === 'function' ? dishes(lang) : dishes, 200), inr(o.total)]);
}

const ENTRY = {
  credit: { hi: (a, n) => `${a} उधार${n}`, mr: (a, n) => `${a} उधार${n}`, en: (a, n) => `${a} credit${n}` },
  payment: { hi: (a) => `${a} जमा`, mr: (a) => `${a} जमा`, en: (a) => `${a} paid` },
};
/** bill_receipt for one entry: what was written ("₹120 credit (2 kg rice), 12 December") and the balance due now. */
export function billMessage(e, c, bal, shop = shopOf()) {
  const lang = waLang(c.lang || 'hi');
  const note = e.type === 'credit' && String(e.note || '').trim() ? ` (${cleanParam(e.note, 120)})` : '';
  const when = new Date(e.at).toLocaleDateString(LANG[lang].bcp47, { day: 'numeric', month: 'long', numberingSystem: 'latn' }); // digits like the amounts
  const what = (ENTRY[e.type] || ENTRY.credit)[lang](inr(e.amount), note);
  return message('bill_receipt', lang, c, [nameFor(c, lang), shopLine(shop), `${what}, ${when}`, inr(Math.max(0, bal))]);
}

/** A random Idempotency-Key (randomUUID needs a secure context; getRandomValues does not). */
export function newKey() {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16); c.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** See the top of this file. */
export async function sendTemplate({ to, template, lang, params, button } = {}, { key = newKey(), timeoutMs = 15000 } = {}) {
  if (globalThis.navigator?.onLine === false) return { ok: false, error: 'offline', status: 0 };
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeoutMs); // the server gives Meta 10 s
  try {
    const r = await fetch('api/whatsapp/send', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify({ to, template, lang, params, ...(button ? { button } : {}) }), signal: ctrl.signal });
    const j = await r.json().catch(() => null);
    if (r.ok && j?.ok && typeof j.id === 'string') return { ok: true, id: j.id };
    return { ok: false, error: typeof j?.error === 'string' ? j.error : 'upstream', status: r.status };
  } catch (e) {
    return { ok: false, error: e?.name === 'AbortError' ? 'timeout' : 'network', status: 0 };
  } finally { clearTimeout(timer); }
}
