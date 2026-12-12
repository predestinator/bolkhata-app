// Shared picture pieces: faces, category badges, ticket rows, the touch-and-speak picture. Strings only; app.js wires events.
import { st } from './store.js';
import * as K from './ledger.js';
import { CAT, catLabel, categorize } from './categories.js';
import { icon as lucide } from './icons.js';
import { cashHTML } from './cash.js';
import { photoURL } from './photos.js';
import { t } from './i18n.js';
import { sameDay } from './calendar.js';
import { LANG_LIST, scriptLang } from './langs.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const LOCALE = Object.fromEntries(LANG_LIST.map((l) => [l.code, l.bcp47]));
/** Languages written in Devanagari show a customer's Devanagari name; every other language shows the Latin one. */
export const DEVANAGARI = new Set(['hi', 'mr']);
/** A customer's native-script name is shown when it is in the script of the app's language (Devanagari for hi and mr). */
const native = (c) => !!c.nameDev && scriptLang(c.nameDev) === (DEVANAGARI.has(L()) ? 'hi' : L());
export const L = () => st.settings.lang || 'hi';
export const tt = (k) => t(k, L());
export const cust = (id) => st.customers.find((c) => c.id === id);
export const bal = (id) => K.balanceOf(st.entries, id);
export const nameOf = (c) => (native(c) ? c.nameDev : c.name);
export const altName = (c) => (native(c) ? c.name : c.nameDev || '');
export const firstName = (c) => nameOf(c).split(/\s+/)[0];
export const amtCls = (b) => (b > 0 ? 'out' : b < 0 ? 'in' : '');

// Face colours stay clear of crimson (credit), green (payment) and orange (the app's own accent).
const HUES = ['#3949ab', '#8e3b8f', '#4a5a6a', '#6d4c3d', '#1e6fb8', '#6a4bc4', '#546e7a', '#7b5a32', '#283c86', '#9c4a6b', '#3d6b78', '#5b4a8a'];
export const faceHue = (no) => HUES[(Number(no) || 0) % HUES.length];
const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('hi', { granularity: 'grapheme' }) : null;
export const initial = (s) => { const x = String(s || '?').trim(); if (!x) return '?'; return seg ? seg.segment(x)[Symbol.iterator]().next().value.segment : [...x][0]; };

/**
 * A customer's face: their photo, or their first letter on a colour of their own, with their number on it.
 * c may be a draft ({ name, nameDev, no }) or null for "who?".
 */
export function faceHTML(c, { size = 'm', ghost = false, numId = '' } = {}) {
  if (!c) return `<span class="face s-${size} ghost" aria-hidden="true"><span class="ini">?</span><span class="fno"${numId ? ` id="${numId}"` : ''}>?</span></span>`;
  const img = c.id && photoURL(c.id);
  const letter = initial(native(c) ? c.nameDev : c.name);
  return `<span class="face s-${size}${ghost ? ' ghost' : ''}" style="--hue:${faceHue(c.no)}" aria-hidden="true">${img ? `<img src="${img}" alt="">` : `<span class="ini">${esc(letter)}</span>`}<span class="fno"${numId ? ` id="${numId}"` : ''}>${c.no ?? '?'}</span></span>`;
}

export const catBadge = (id, cls = '') => { const c = CAT[id] || CAT.other; return `<span class="cat ${cls}" style="--cat:${c.color}" title="${esc(catLabel(c.id, L()))}">${icon(c.icon)}</span>`; };

export const clock = (iso) => new Date(iso).toLocaleTimeString(LOCALE[L()], { hour: 'numeric', minute: '2-digit' });
export function when(iso) {
  const d = new Date(iso);
  if (sameDay(d, new Date())) return `${tt('today')} ${clock(iso)}`;
  return d.toLocaleDateString(LOCALE[L()], { day: 'numeric', month: 'short' }) + ' · ' + clock(iso);
}

// The largest due, so every face can show its share as a ring. Cached per ledger change.
let ring = { key: '', max: 1 };
const ledgerKey = () => `${st.entries.length}:${st.customers.length}:${st.entries.at(-1)?.id || ''}`;
export function maxDue() {
  if (ring.key !== ledgerKey()) ring = { key: ledgerKey(), max: Math.max(1, ...st.customers.map((c) => bal(c.id))) };
  return ring.max;
}

// Ticket numbers: the nth entry of its day, like the counter on a conductor's machine. Cached per ledger change.
let tno = { key: '', map: new Map() };
export function ticketNo(e) {
  if (tno.key !== ledgerKey()) {
    const map = new Map(), days = new Map();
    for (const x of [...st.entries].sort((a, b) => a.at.localeCompare(b.at))) { const k = K.dayKey(x.at); const n = (days.get(k) || 0) + 1; days.set(k, n); map.set(x.id, n); }
    tno = { key: ledgerKey(), map };
  }
  return tno.map.get(e.id) || 1;
}
/** The number the next ticket of today will get. */
export const nextTicketNo = () => st.entries.filter((e) => sameDay(new Date(e.at), new Date())).length + 1;

/** A face tile: the face inside a crimson ring as big as their share of the dues, a short name, what they owe. */
export function faceTile(c) {
  const b = bal(c.id);
  const p = Math.max(0, b) / maxDue();
  const say = K.balanceReply(c, b, L());
  return `<button class="ftile" data-cust="${c.id}" data-speak="${esc(say)}"><span class="ring" style="--p:${p.toFixed(3)}">${faceHTML(c, { size: 'l' })}</span><span class="fname">${esc(firstName(c))}</span><span class="famt ${amtCls(b)}">${b === 0 ? icon('check') : K.inr(Math.abs(b))}</span></button>`;
}

/**
 * One saved entry as a printed ticket: a stub with the day's ticket number and the time, then who or what,
 * then the amount in the colour of its direction. The paper shape (notches, torn edge) is drawn in CSS.
 */
export function entryRow(e, showCust = true) {
  const c = cust(e.customerId) || { no: '?', name: '?' };
  const cat = e.cat || categorize(e);
  const out = e.type === 'credit';
  const title = showCust ? esc(nameOf(c)) : esc(e.note || catLabel(cat, L()));
  const day = sameDay(new Date(e.at), new Date()) ? '' : new Date(e.at).toLocaleDateString(LOCALE[L()], { day: 'numeric', month: 'short' });
  const sub = [showCust ? e.note || catLabel(cat, L()) : '', day].filter(Boolean).join(' · ');
  return `<button class="row ${out ? 'k-out' : 'k-in'}" data-cust="${c.id || ''}" data-speak="${esc(K.entrySpeech(e, c.id ? c : null, L()))}">
    <span class="paper"><span class="stub"><b class="tno">${ticketNo(e)}</b><span class="ttm">${esc(clock(e.at))}</span></span>
    <span class="rbody">${showCust ? faceHTML(c, { size: 's' }) : catBadge(cat)}
    <span class="main"><span class="nm">${title}</span><span class="sub">${showCust ? catBadge(cat, 'xs') : ''}${esc(sub)}</span></span>
    <span class="amt ${out ? 'out' : 'in'}">${out ? '' : '−'}${K.inr(e.amount)}<span class="tag">${tt(out ? 'creditShort' : 'paymentShort')}</span></span></span></span></button>`;
}

/** The "goods out" / "money in" pictogram used on buttons and the stage. */
export function flowIcon(kind) {
  return kind === 'payment'
    ? `<span class="flow in" aria-hidden="true">${icon('hand-coins')}${icon('arrow-right')}${icon('store')}</span>`
    : `<span class="flow out" aria-hidden="true">${icon('store')}${icon('arrow-right')}${icon('shopping-basket')}</span>`;
}

// A pointing hand, from Lucide ("pointer", ISC licence, see LICENSE-lucide.txt). Filled so it sits on top of the disc.
const POINTER = '<svg class="tap-hand" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M22 14a8 8 0 0 1-8 8" /><path d="M18 11v-1a2 2 0 0 0-2-2a2 2 0 0 0-2 2" /><path d="M14 10V9a2 2 0 0 0-2-2a2 2 0 0 0-2 2v1" />'
  + '<path d="M10 9.5V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v10" /><path d="M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" /></svg>';
/** "Touch and speak" as a picture: a microphone on a disc, a finger touching it, rings where it was touched. */
export const tapArt = () => `<span class="tap-art" aria-hidden="true"><span class="tap-disc">${icon('mic', 'tap-mic')}</span>${POINTER}</span>`;

// Icons that src/icons.js does not bundle, drawn from Lucide (ISC licence, see LICENSE-lucide.txt).
const MORE_ICONS = {
  utensils: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" /><path d="M7 2v20" /><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />',
  'book-open': '<path d="M12 7v14" /><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />',
  plug: '<path d="M12 22v-5" /><path d="M9 8V2" /><path d="M15 8V2" /><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" />',
  code: '<path d="m16 18 6-6-6-6" /><path d="m8 6-6 6 6 6" />',
  // "receipt-indian-rupee": the receipt outline with a rupee, for the day end (the bundled "receipt" carries a dollar sign)
  'receipt-indian-rupee': '<path d="M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z" /><path d="M8 7h8" /><path d="M8 11h8" /><path d="M12 17.5 8 15h1a4 4 0 0 0 0-8" />',
  workflow: '<rect width="8" height="8" x="3" y="3" rx="2" /><path d="M7 11v4a2 2 0 0 0 2 2h4" /><rect width="8" height="8" x="13" y="13" rx="2" />',
  pin: '<path d="M12 17v5" /><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />',
};
export function icon(name, cls = '') {
  if (!MORE_ICONS[name]) return lucide(name, cls);
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MORE_ICONS[name]}</svg>`;
}

// ---------- the menu (restaurant mode) ----------
/** Courses in the order a menu card lists them. */
export const COURSES = ['starter', 'snack', 'main', 'bread', 'rice', 'dessert', 'drink'];
export const isRestaurant = () => st.settings.business === 'restaurant';
export const menuItem = (id) => (st.menu || []).find((m) => m.id === id) || null;
/** A dish's name in the app's language, else English, else whatever name it has. */
export function itemName(m, lang = L()) {
  if (!m) return '?';
  if (typeof m.name === 'string') return m.name;
  return m.name?.[lang] || m.name?.en || Object.values(m.name || {})[0] || m.id;
}
export const isVeg = (m) => !(m?.tags || []).includes('nonveg');
/** The Indian food mark: a green square with a dot for veg, a brown square with a triangle for non-veg. */
export const vegMark = (m) => { const v = isVeg(m); return `<span class="vm ${v ? 'veg' : 'nonveg'}" role="img" aria-label="${esc(tt(v ? 'veg' : 'nonveg'))}"></span>`; };

export { cashHTML };
