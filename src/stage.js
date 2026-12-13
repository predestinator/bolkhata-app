// The live stage: a picture of the sentence while it is being spoken, and the suggestion rail above it.
// The shop sits on the left, the customer on the right. Credit sends goods right (red), payment brings notes left
// (green). Pictures fill in as words arrive: the face when a name or number is heard, item pictures, then the notes.
// In restaurant mode an order fills in dish by dish instead.
// The rail offers people, things to do, amounts and dishes as the owner speaks; tapping one pins it as a hint.
import { st } from './store.js';
import * as K from './ledger.js';
import { categorize } from './categories.js';
import { DENOMS, pieceHTML } from './cash.js';
import { cust, faceHTML, catBadge, cashHTML, icon, tt, bal, esc, firstName, menuItem, itemName, vegMark } from './ui.js';

export const KIND_ICON = {
  credit: 'shopping-basket', payment: 'hand-coins', register: 'user-plus', balance: 'wallet', remind: 'bell', undo: 'undo-2',
  period: 'calendar-days', close: 'store', dues: 'wallet', open: 'user-round', confirm: 'check', cancel: 'x', thinking: 'loader-circle',
  order: 'utensils', question: 'circle-help',
};

function whoOf(d) {
  if (d.customer) return { c: cust(d.customer.id) || d.customer, known: true };
  if (d.guessName) return { c: { name: d.guessName, nameDev: /[ऀ-ॿ]/.test(d.guessName) ? d.guessName : null, no: K.nextNumber(st.customers) }, known: false };
  return { c: null, known: false };
}

// The money row always takes its place on the live ticket (empty until an amount is heard), so the ticket keeps its height.
const money = (amount) => `<span class="st-money">${amount != null && amount > 0 ? `<b class="st-amt">${K.inr(amount)}</b>${cashHTML(amount)}` : ''}</span>`;

/** Scene markup for one sensed deal (see deal.js), or an order being spoken ({ kind: 'order', lines, total }). */
export function sceneHTML(d) {
  if (!d?.kind) return `<div class="scene wait">${icon('audio-lines', 'big')}</div>${money(null)}`;
  const { c, known } = whoOf(d);
  const face = faceHTML(c, { size: 'l', ghost: !known && !!c });
  const node = (inner, cls) => `<span class="node ${cls}">${inner}</span>`;
  switch (d.kind) {
    case 'credit': {
      const goods = (d.items || []).slice(0, 3).map((i) => catBadge(categorize({ items: [i], type: 'credit' }), 'sm')).join('') || icon('shopping-basket', 'goods-ic');
      return `<div class="scene out">${node(icon('store'), 'shop')}<span class="track"><span class="goods">${goods}</span>${icon('arrow-right', 'arrow')}</span>${node(face, 'who')}</div>${money(d.amount)}`;
    }
    case 'payment':
      return `<div class="scene in">${node(icon('store'), 'shop')}<span class="track">${icon('arrow-left', 'arrow')}<span class="goods">${icon('banknote', 'goods-ic')}</span></span>${node(face, 'who')}</div>${money(d.amount)}`;
    case 'register':
      return `<div class="scene reg">${node(faceHTML(c || { name: '+', no: K.nextNumber(st.customers) }, { size: 'l', ghost: true }), 'who')}${icon('plus', 'big')}</div>${money(null)}`;
    case 'balance': case 'open': {
      const due = known ? bal(c.id) : null;
      return `<div class="scene ask">${node(face, 'who')}${icon(d.kind === 'balance' ? 'wallet' : 'notebook-pen', 'big')}</div>${money(due || null)}`;
    }
    case 'remind':
      return `<div class="scene ask">${node(face, 'who')}${icon('bell', 'big')}</div>${money(null)}`;
    case 'order': {
      const lines = (d.lines || []).filter((l) => menuItem(l.itemId));
      const dish = (l) => { const m = menuItem(l.itemId); return `<span class="dish">${vegMark(m)}<b>${l.qty}</b><span>${esc(itemName(m))}</span></span>`; };
      const more = lines.length > 3 ? `<span class="dish more">+${lines.length - 3}</span>` : '';
      return `<div class="scene order">${lines.length ? lines.slice(0, 3).map(dish).join('') + more : icon('utensils', 'big')}</div>${money(d.total || null)}`;
    }
    default:
      return `<div class="scene ask">${icon(KIND_ICON[d.kind] || 'circle-help', 'big')}</div>${money(null)}`;
  }
}

/** The chip above the scene: picture + one word for the kind. */
export function kindHTML(d) {
  if (!d?.kind) return `${icon('mic')}<b>${esc(tt('listening'))}</b>`;
  return `${icon(KIND_ICON[d.kind] || 'circle-help')}<b>${esc(tt('k' + d.kind))}</b>`;
}

// ---------- the suggestion rail ----------
/** The biggest note or coin in an amount, drawn small, so an amount reads as money before it reads as digits. */
function miniCash(v) {
  const d = DENOMS.find((x) => x.v <= v) || DENOMS.at(-1);
  return `<span class="cash mini" aria-hidden="true">${pieceHTML(d)}</span>`;
}
const pin = (on) => (on ? `<span class="pinmark" aria-hidden="true">${icon('pin')}</span>` : '');

/**
 * One rail chip as { key, html }. kind: 'person' | 'kind' | 'amount' | 'item'. Keys are stable across interim results,
 * so a chip that stays suggested keeps its place on screen.
 */
export function chipHTML(kind, x, pinned = false) {
  const key = `${kind}:${kind === 'person' ? x.id : kind === 'kind' ? x.kind : kind === 'amount' ? x.value : x.id}`;
  const base = (cls, inner, label) => `<button type="button" class="hint ${cls}${pinned ? ' pinned' : ''}" data-hint="${esc(key)}" aria-pressed="${pinned}" aria-label="${esc(label)}">${inner}${pin(pinned)}</button>`;
  if (kind === 'person') {
    const c = cust(x.id) || x;
    return { key, html: base('h-person', `${faceHTML(c, { size: 's' })}<span class="hn">${esc(firstName(c))}</span>`, `${c.no} ${firstName(c)}`) };
  }
  if (kind === 'kind') return { key, html: base(`h-kind k-${x.kind}`, `${icon(KIND_ICON[x.kind] || 'circle-help')}<span class="hn">${esc(tt('k' + x.kind))}</span>`, tt('k' + x.kind)) };
  if (kind === 'amount') return { key, html: base('h-amount', `${miniCash(x.value)}<b>${K.inr(x.value)}</b>`, K.inr(x.value)) };
  const m = menuItem(x.id) || x;
  const name = itemName(m);
  const qty = x.qty > 1 ? `<span class="hq">${x.qty} ×</span>` : '';
  return { key, html: base('h-item', `${vegMark(m)}${qty}<span class="hn">${esc(name)}</span>${m.price ? `<b>${K.inr(m.price)}</b>` : ''}`, `${x.qty > 1 ? x.qty + ' ' : ''}${name} ${m.price ? K.inr(m.price) : ''}`) };
}
