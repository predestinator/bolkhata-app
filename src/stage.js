// The live stage: a picture of the sentence while it is being spoken.
// The shop sits on the left, the customer on the right. Credit sends goods right (red), payment brings notes left
// (green). Pictures fill in as words arrive: the face when a name or number is heard, item pictures, then the notes.
import { st } from './store.js';
import * as K from './ledger.js';
import { categorize } from './categories.js';
import { cust, faceHTML, catBadge, cashHTML, icon, tt, bal, esc } from './ui.js';

export const KIND_ICON = {
  credit: 'shopping-basket', payment: 'hand-coins', register: 'user-plus', balance: 'wallet', remind: 'bell', undo: 'undo-2',
  period: 'calendar-days', close: 'store', dues: 'wallet', open: 'user-round', confirm: 'check', cancel: 'x', thinking: 'loader-circle',
};

function whoOf(d) {
  if (d.customer) return { c: cust(d.customer.id) || d.customer, known: true };
  if (d.guessName) return { c: { name: d.guessName, nameDev: /[ऀ-ॿ]/.test(d.guessName) ? d.guessName : null, no: K.nextNumber(st.customers) }, known: false };
  return { c: null, known: false };
}

const money = (amount) => (amount != null && amount > 0 ? `<span class="st-money"><b class="st-amt">${K.inr(amount)}</b>${cashHTML(amount)}</span>` : '');

/** Scene markup for one sensed deal (see deal.js). */
export function sceneHTML(d) {
  if (!d?.kind) return `<div class="scene wait">${icon('audio-lines', 'big')}</div>`;
  const { c, known } = whoOf(d);
  const face = faceHTML(c, { size: 'l', ghost: !known && !!c });
  const node = (inner, cls) => `<span class="node ${cls}">${inner}</span>`;
  switch (d.kind) {
    case 'credit': {
      const goods = d.items.slice(0, 3).map((i) => catBadge(categorize({ items: [i], type: 'credit' }), 'sm')).join('') || icon('shopping-basket', 'goods-ic');
      return `<div class="scene out">${node(icon('store'), 'shop')}<span class="track"><span class="goods">${goods}</span>${icon('arrow-right', 'arrow')}</span>${node(face, 'who')}</div>${money(d.amount)}`;
    }
    case 'payment':
      return `<div class="scene in">${node(icon('store'), 'shop')}<span class="track">${icon('arrow-left', 'arrow')}<span class="goods">${icon('banknote', 'goods-ic')}</span></span>${node(face, 'who')}</div>${money(d.amount)}`;
    case 'register':
      return `<div class="scene reg">${node(faceHTML(c || { name: '+', no: K.nextNumber(st.customers) }, { size: 'l', ghost: true }), 'who')}${icon('plus', 'big')}</div>`;
    case 'balance': case 'open': {
      const due = known ? bal(c.id) : null;
      return `<div class="scene ask">${node(face, 'who')}${icon(d.kind === 'balance' ? 'wallet' : 'notebook-pen', 'big')}</div>${due ? money(due) : ''}`;
    }
    case 'remind':
      return `<div class="scene ask">${node(face, 'who')}${icon('bell', 'big')}</div>`;
    default:
      return `<div class="scene ask">${icon(KIND_ICON[d.kind] || 'circle-help', 'big')}</div>`;
  }
}

/** The chip above the scene: picture + one word for the kind. */
export function kindHTML(d) {
  if (!d?.kind) return `${icon('mic')}<b>${esc(tt('listening'))}</b>`;
  return `${icon(KIND_ICON[d.kind] || 'circle-help')}<b>${esc(tt('k' + d.kind))}</b>`;
}
