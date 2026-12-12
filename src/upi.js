// UPI links, one source for the app, the reminders and the pay page. No DOM and no URL parser: the iOS engine bundles
// this file, and JavaScriptCore has no URL or URLSearchParams (scripts/bundle-engine.mjs gives a stand-in that only
// serializes), so links are read with linkParams below.
//   upiLink          the upi://pay deep link a UPI app opens
//   payLink          the https page that opens it; WhatsApp does not make upi:// tappable. Same params, plus the language
//   reminderPayLink  what a reminder prints: the pay link, or '' when the pay page would refuse the payment

export const PAY_BASE = 'https://bolkhata-in.fly.dev';
export const DEFAULT_NOTE = 'BolKhata udhaar';
export const MAX_NAME = 60;
export const MIN_AMOUNT = 1;
export const MAX_AMOUNT = 1e6;
/** A UPI ID: name@handle (letters, digits, dot, hyphen, underscore before the @; the bank handle starts with a letter). */
export const VPA_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;
// Control characters and bidirectional overrides can make a name display as something it is not.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f؜‎‏‪-‮⁦-⁩]/;

export const validVpa = (s) => typeof s === 'string' && s.length <= 255 && VPA_RE.test(s);
/** A payee name or a note: 1 to 60 characters once trimmed, with nothing that hides or reorders text. */
export function validName(s) {
  if (typeof s !== 'string' || UNSAFE.test(s)) return false;
  const n = [...s.trim()].length;
  return n >= 1 && n <= MAX_NAME;
}
/** Rupees from 1 to 10 lakh, in whole paise. */
export const validAmount = (n) => typeof n === 'number' && Number.isFinite(n) && n >= MIN_AMOUNT && n <= MAX_AMOUNT
  && Math.abs(Math.round(n * 100) - n * 100) < 1e-6;

const query = (o) => new URLSearchParams(o).toString().replace(/\+/g, '%20');

/** The UPI deep link (NPCI linking specification): pa payee UPI ID, pn payee name, am amount, cu INR, tn note. */
export function upiLink({ vpa, payee, amount, note = DEFAULT_NOTE }) {
  return 'upi://pay?' + query({ pa: vpa, pn: payee, am: Number(amount).toFixed(2), cu: 'INR', tn: note });
}

/** The https pay page for the same payment: <base>/pay?pa&pn&am&tn, then l, the page's language, when given. */
export function payLink({ vpa, payee, amount, note = DEFAULT_NOTE, lang = '', base = PAY_BASE }) {
  const o = { pa: vpa, pn: payee, am: Number(amount).toFixed(2), tn: note };
  if (lang) o.l = lang;
  return String(base || PAY_BASE).replace(/\/+$/, '') + '/pay?' + query(o);
}

/** The query of a link as name -> first value, decoded; a part with a broken %-escape is left out. */
export function linkParams(link) {
  const s = String(link || ''), q = s.indexOf('?');
  const out = Object.create(null);
  if (q < 0) return out;
  const dec = (x) => { try { return decodeURIComponent(x.replace(/\+/g, ' ')); } catch { return null; } };
  for (const part of s.slice(q + 1).split('#')[0].split('&')) {
    if (!part) continue;
    const i = part.indexOf('=');
    const k = dec(i < 0 ? part : part.slice(0, i)), v = dec(i < 0 ? '' : part.slice(i + 1));
    if (k != null && v != null && !(k in out)) out[k] = v;
  }
  return out;
}

/**
 * The link a reminder prints for a payment link. A upi:// deep link becomes the https pay link in lang, names cut to
 * 60 characters; an https link with a payee is kept as it is. '' when there is nothing the pay page would accept
 * (no link, no UPI ID, a bad ID, an amount outside 1 to 10 lakh), so the reminder asks to pay at the shop instead.
 */
export function reminderPayLink(link, lang = '', base = PAY_BASE) {
  const s = String(link || '').trim();
  if (/^https?:\/\//i.test(s)) return linkParams(s).pa ? s : '';
  if (!/^upi:\/\/pay\?/i.test(s)) return '';
  const p = linkParams(s);
  const cut = (x) => [...String(x ?? '').trim()].slice(0, MAX_NAME).join('');
  const payee = cut(p.pn), note = cut(p.tn) || DEFAULT_NOTE, amount = Number(p.am);
  if (!validVpa(p.pa) || !validName(payee) || !validName(note) || !validAmount(amount)) return '';
  return payLink({ vpa: p.pa, payee, amount, note, lang, base });
}
