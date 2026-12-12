// Screens as HTML strings. app.js renders one into #view and wires its controls.
// Home is one big button (the ticket machine). A deal waiting for "haan" splits the screen into two halves, cancel and
// save, with the ticket on the seam. Saved entries are printed tickets.
import { st } from './store.js';
import * as K from './ledger.js';
import { CATEGORIES, CAT, catLabel, categorize } from './categories.js';
import { EXAMPLES, t } from './i18n.js';
import { LANG_LIST, LANG } from './langs.js';
import { groupByDay, monthGrid, weekDays, sameDay } from './calendar.js';
import { padHTML } from './cash.js';
import { interpret } from './commands.js';
import { KIND_ICON } from './stage.js';
import { esc, tt, L, LOCALE, DEVANAGARI, cust, bal, nameOf, altName, faceHTML, faceTile, entryRow, catBadge, cashHTML, icon, flowIcon, amtCls, tapArt, ticketNo, nextTicketNo,
  clock, isRestaurant, COURSES, menuItem, itemName, vegMark } from './ui.js';
import { ordersOn, orderNo, orderSummary } from './orders.js';
import * as WA from './whatsapp.js';

const kindOf = (s) => { const c = interpret(s, st.customers, { uiLang: L() }); return c.intent === 'entry' ? c.type : c.intent === 'period' ? 'period' : c.intent; };
const isDev = (s) => /[ऀ-ॿ]/.test(s || '');

const punchHTML = (cls = '') => `<button class="punch${cls}" id="punch" aria-label="${esc(tt('tapSpeak'))}" aria-pressed="false">
    <span class="greet" id="greet" aria-hidden="true"></span>
    <span class="cue">${tapArt()}<span class="cue-t">${tt('tapSpeak')}</span></span>
    <span class="stopcue" aria-hidden="true">${icon('square')}<span>${tt('tapStop')}</span></span>
  </button>`;

/** Home: today's money in one quiet line, then the whole screen is the button. A restaurant also sees today's orders. */
export function viewHome() {
  if (isRestaurant()) return viewHomeRestaurant();
  const r = K.periodRange('today'), td = K.totals(st.entries, r.from, r.to), dl = K.dues(st.customers, st.entries);
  const due = dl.reduce((s, x) => s + x.bal, 0);
  return `<div class="today" role="group" aria-label="${esc(tt('today'))}">
    <span class="tday">${tt('todayShort')}</span>
    <button class="tfig out" data-go-cal aria-label="${esc(`${tt('todayCredit')} ${K.inr(td.credit)}`)}" data-speak="${esc(`${tt('todayCredit')} ${K.inr(td.credit)}`)}">${icon('arrow-up-right')}<b id="tCredit">${K.inr(td.credit)}</b></button>
    <button class="tfig in" data-go-cal aria-label="${esc(`${tt('todayPaid')} ${K.inr(td.payment)}`)}" data-speak="${esc(`${tt('todayPaid')} ${K.inr(td.payment)}`)}">${icon('arrow-down-left')}<b id="tPaid">${K.inr(td.payment)}</b></button>
    <button class="tfig due" data-goto="customers/due" aria-label="${esc(`${tt('totalDue')} ${K.inr(due)}`)}" data-speak="${esc(K.duesReply(dl, L()))}"><span>${tt('totalDue')}</span><b id="tDue">${K.inr(due)}</b></button>
  </div>
  ${punchHTML()}`;
}

/** Restaurant home: orders and takings today, the button, then today's orders (open ones first). */
function viewHomeRestaurant() {
  const list = ordersOn(st), dl = K.dues(st.customers, st.entries);
  const took = list.filter((o) => o.status === 'paid').reduce((s, o) => s + o.total, 0);
  const due = dl.reduce((s, x) => s + x.bal, 0);
  const sorted = [...list.filter((o) => o.status === 'open'), ...list.filter((o) => o.status !== 'open')];
  return `<div class="today" role="group" aria-label="${esc(tt('today'))}">
    <span class="tday">${tt('todayShort')}</span>
    <a class="tfig" href="#orders" aria-label="${esc(`${tt('todayOrders')} ${list.length}`)}" data-speak="${esc(`${tt('todayOrders')} ${list.length}`)}">${icon('utensils')}<b id="tOrders">${list.length}</b></a>
    <button class="tfig in" data-go-cal aria-label="${esc(`${tt('todayPaid')} ${K.inr(took)}`)}" data-speak="${esc(`${tt('todayPaid')} ${K.inr(took)}`)}">${icon('arrow-down-left')}<b id="tTakings">${K.inr(took)}</b></button>
    <button class="tfig due" data-goto="customers/due" aria-label="${esc(`${tt('totalDue')} ${K.inr(due)}`)}" data-speak="${esc(K.duesReply(dl, L()))}"><span>${tt('totalDue')}</span><b id="tDue">${K.inr(due)}</b></button>
  </div>
  ${punchHTML(' short')}
  <section class="orders" id="orders" aria-labelledby="ordH"><h2 id="ordH">${tt('todayOrders')}</h2>
    <div class="list" id="orderList">${sorted.length ? sorted.map(orderRow).join('') : `<p class="empty">${tt('noOrders')}</p>`}</div></section>`;
}

const orderKind = (o) => (o.status === 'paid' ? 'in' : o.status === 'khata' ? 'out' : 'open');
const linesText = (o) => o.lines.map((l) => `${l.qty} ${itemName(menuItem(l.itemId))}`).join(', ');
function orderStatus(o) {
  if (o.status === 'paid') return `${tt('payment')} · ${o.paidBy === 'upi' ? tt('payUpi') : tt('payCash')}`;
  if (o.status === 'khata') { const c = cust(o.customerId); return `${tt('onKhata')}${c ? ` · ${nameOf(c)}` : ''}`; }
  return tt('notPaid');
}

/** One order as a printed ticket: its number of the day and time, the table, the dishes, the total in its state's colour. */
export function orderRow(o) {
  const sum = linesText(o) || tt('korder');
  return `<button class="row orow k-${orderKind(o)}" data-order="${esc(o.id)}" data-speak="${esc(`${sum}. ${tt('total')} ${K.inr(o.total)}`)}">
    <span class="paper"><span class="stub"><b class="tno">${orderNo(st, o)}</b><span class="ttm">${esc(clock(o.at))}</span></span>
    <span class="rbody"><span class="tbl" aria-label="${esc(o.table ? `${tt('table')} ${o.table}` : tt('korder'))}">${o.table ? `${icon('hash')}<b>${o.table}</b>` : icon('utensils')}</span>
    <span class="main"><span class="nm">${esc(sum)}</span><span class="sub">${esc(orderStatus(o))}</span></span>
    <span class="amt">${K.inr(o.total)}</span></span></span></button>`;
}

/**
 * WhatsApp for one message (WA.*Message): Send on WhatsApp (the server's Cloud API, shown when it has WhatsApp and the
 * phone is online) and the wa.me link with the same words as the fallback, then a status line. app.js wires .wa-send.
 * link: false leaves the fallback to an existing link elsewhere (fallback: its selector), as in the reminder sheet.
 */
export function waSendHTML(msg, label = 'waSend', { link = true, fallback = '', customer = null } = {}) {
  const api = WA.canSend();
  if (!api && !link) return '';
  // Meta requires the customer's opt-in before a business-initiated message: the owner ticks it once per customer.
  if (api && customer && !customer.waOk) return `<div class="wa-send"><label class="toggle wa-consent"><input type="checkbox" data-wa-consent="${esc(customer.id)}"><span>${tt('waConsent')}</span></label>${link ? `<div class="btns"><a class="btn quiet" data-wa-link href="${esc(K.whatsappLink(msg.to, msg.text))}" target="_blank" rel="noopener">${icon('message-circle')}<span>${tt('whatsapp')}</span></a></div>` : ''}</div>`;
  return `<div class="wa-send" data-wa="${esc(JSON.stringify(msg))}"${fallback ? ` data-wa-fallback="${esc(fallback)}"` : ''}><div class="btns">
    ${api ? `<button type="button" class="btn wa${link ? '' : ' wa-api'}" data-wa-send>${icon('send')}<span>${tt(label)}</span></button>` : ''}
    ${link ? `<a class="btn quiet" data-wa-link href="${esc(K.whatsappLink(msg.to, msg.text))}" target="_blank" rel="noopener">${icon('message-circle')}<span>${tt('whatsapp')}</span></a>` : ''}
  </div><p class="note" data-wa-state role="status" aria-live="polite"></p></div>`;
}

// ---------- restaurant: the menu, an order ----------
const menuRow = (m) => `<button class="mrow" data-item="${esc(m.id)}">${vegMark(m)}<span class="mn">${esc(itemName(m))}</span><b class="mp">${K.inr(m.price)}</b>${icon('pencil', 'med')}</button>`;
const courseOf = (m) => (COURSES.includes(m.course) ? m.course : 'main');

/** The menu card: dishes by course, each with its veg mark and price. Tap a dish to change it. */
export function viewMenu() {
  const menu = st.menu || [];
  const groups = COURSES.map((c) => [c, menu.filter((m) => courseOf(m) === c)]).filter(([, l]) => l.length);
  return `<div class="page menu">
    <div class="menuhead"><h1>${tt('menu')}</h1><button class="btn quiet" id="mAdd">${icon('plus')}<span>${tt('addItem')}</span></button></div>
    ${menu.length ? groups.map(([c, list]) => `<section class="course"><h2>${tt('c' + c)}</h2><div class="mlist">${list.map(menuRow).join('')}</div></section>`).join('') : `<p class="empty">${tt('menuEmpty')}</p>`}
  </div>`;
}

/** Dish tiles to add to an order, by course. */
export function menuPickHTML() {
  const menu = st.menu || [];
  return `<h2 class="sheet-h">${icon('utensils')}${tt('addItem')}</h2>
  ${COURSES.map((c) => [c, menu.filter((m) => courseOf(m) === c)]).filter(([, l]) => l.length).map(([c, list]) => `<h3 class="pick-c">${tt('c' + c)}</h3>
    <div class="dpick">${list.map((m) => `<button type="button" class="dcard" data-pick-item="${esc(m.id)}">${vegMark(m)}<span class="dn">${esc(itemName(m))}</span><b>${K.inr(m.price)}</b></button>`).join('')}</div>`).join('')}
  <button class="btn quiet" data-close>${icon('x')}<span>${tt('close')}</span></button>`;
}

/**
 * The order ticket: dishes with − and + to change how many, the total, cards for what a vague ask could mean
 * ("kuch meetha"), then how it is settled: cash, UPI, on a customer's khata, or held for a table.
 * vague: [{ want, suggestions: [itemId] }] from the last spoken sentence.
 */
export function viewOrder(o, vague = []) {
  if (!o) return `<div class="page"><div class="empty">?</div></div>`;
  const open = o.status === 'open', no = orderNo(st, o);
  const lines = o.lines.map((l) => {
    const m = menuItem(l.itemId), id = esc(l.itemId), nm = esc(itemName(m));
    return `<li class="oline" data-line="${id}"><span class="on">${vegMark(m)}<span>${nm}</span></span><b class="oa">${K.inr(l.qty * l.price)}</b>
      ${open ? `<span class="oq"><button type="button" class="qb" data-dec="${id}" aria-label="− ${nm}">${icon('minus')}</button><b class="qn">${l.qty}</b><button type="button" class="qb" data-inc="${id}" aria-label="+ ${nm}">${icon('plus')}</button></span>`
        : `<span class="oq done"><b class="qn">${l.qty}</b> × ${K.inr(l.price)}</span>`}</li>`;
  }).join('');
  const cards = vague.filter((v) => v.suggestions?.some((id) => menuItem(id))).map((v) => `<section class="vague"><p class="vq">“${esc(v.want)}”</p>
    <div class="dpick">${v.suggestions.map(menuItem).filter(Boolean).map((m) => `<button type="button" class="dcard" data-add="${esc(m.id)}">${vegMark(m)}<span class="dn">${esc(itemName(m))}</span><b>${K.inr(m.price)}</b><span class="dplus" aria-hidden="true">${icon('plus')}</span></button>`).join('')}</div></section>`).join('');
  const empty = !o.lines.length;
  const tableLabel = o.table ? `${tt('table')} ${o.table}` : tt('table');
  const owner = o.status === 'khata' ? cust(o.customerId) : null; // the order receipt goes to the customer whose khata it is on
  const wa = owner && WA.configured() && WA.hasPhone(owner) ? waSendHTML(WA.orderMessage(o, owner, WA.shopOf(st.settings), (lang) => orderSummary(o, st.menu, lang)), 'waSend', { customer: owner }) : '';
  return `<div class="page order">
  <div class="tk big otk k-${orderKind(o)}" id="orderTk"><span class="paper">
    <span class="stub"><b class="tno">${no}</b>${icon('utensils', 'kpic')}<span class="kw">${esc(o.table ? tableLabel : tt('korder'))}</span></span>
    <span class="tbody"><ul class="olines" id="oLines">${lines || `<li class="oempty">${tt('noOrders')}</li>`}</ul>
      <span class="much"><span class="tl">${tt('total')}</span><b id="oTotal">${K.inr(o.total)}</b></span>
      ${open ? '' : `<span class="ostat" id="oStatus">${icon('check')}<span>${esc(orderStatus(o))}</span></span>`}</span>
  </span></div>
  ${open ? cards : wa}
  ${open ? `<div class="opay" id="oPay">
    <button class="btn yes" id="oCash" ${empty ? 'disabled' : ''}>${icon('banknote')}<span>${tt('payCash')}</span></button>
    <button class="btn yes" id="oUpi" ${empty ? 'disabled' : ''}>${icon('smartphone')}<span>${tt('payUpi')}</span></button>
    <button class="btn no" id="oKhata" ${empty ? 'disabled' : ''}>${icon('notebook-pen')}<span>${tt('onKhata')}</span></button>
    <button class="btn quiet" id="oTable">${icon('hash')}<span>${esc(tableLabel)}</span></button>
  </div>
  <div class="btns"><button class="btn quiet" id="oAdd">${icon('plus')}<span>${tt('addItem')}</span></button><button class="btn quiet danger" id="oDrop">${icon('x')}<span>${tt('cancelOrder')}</span></button></div>` : ''}
</div>`;
}

/** Add or change a dish: name, price, course, veg or non-veg. Native validation; nothing is saved until Save. */
export function dishSheetHTML(m = null) {
  const veg = m ? !(m.tags || []).includes('nonveg') : true;
  return `<h2 class="sheet-h">${icon('utensils')}${esc(m ? itemName(m) : tt('addItem'))}</h2>
  <form class="form" id="dishForm">
    <div class="field"><label for="dName">${tt('dishName')}</label><input id="dName" value="${esc(m ? itemName(m) : '')}" required maxlength="60" autocomplete="off"></div>
    <div class="field"><label for="dPrice">${tt('price')} (₹)</label><input id="dPrice" inputmode="decimal" value="${esc(m?.price ?? '')}" required pattern="\\d+(\\.\\d{1,2})?" autocomplete="off"></div>
    <div class="field"><label for="dCourse">${tt('course')}</label><select id="dCourse">${COURSES.map((c) => `<option value="${c}" ${(m ? courseOf(m) : 'main') === c ? 'selected' : ''}>${esc(tt('c' + c))}</option>`).join('')}</select></div>
    <div class="radio vegpick" role="radiogroup" aria-label="${esc(`${tt('veg')} / ${tt('nonveg')}`)}">
      <label><input type="radio" name="dVeg" value="veg" ${veg ? 'checked' : ''}>${vegMark({ tags: [] })}<span>${tt('veg')}</span></label>
      <label><input type="radio" name="dVeg" value="nonveg" ${veg ? '' : 'checked'}>${vegMark({ tags: ['nonveg'] })}<span>${tt('nonveg')}</span></label></div>
    <div class="btns"><button type="button" class="btn quiet" data-close>${icon('x')}<span>${tt('cancel')}</span></button><button type="submit" class="btn yes" id="dSave">${icon('check')}<span>${tt('save')}</span></button></div>
  </form>`;
}

/** Big numbers to hold an order for a table. */
export function tableSheetHTML(o) {
  return `<h2 class="sheet-h">${icon('hash')}${tt('pickTable')}</h2>
  <div class="tables" id="tableGrid">${Array.from({ length: 24 }, (_, i) => i + 1).map((n) => `<button type="button" data-table="${n}" aria-pressed="${o?.table === n}">${n}</button>`).join('')}</div>
  <button class="btn quiet" data-close>${icon('x')}<span>${tt('close')}</span></button>`;
}

/** A question with a cancel and a do-it button (the do-it button is the dangerous one, so it is not the default). */
export function confirmHTML(q, yes, ic = 'trash-2') {
  return `<h2 class="sheet-h">${icon(ic)}${esc(yes)}</h2><p class="msg">${esc(q)}</p>
  <div class="btns"><button class="btn quiet" data-close autofocus>${icon('x')}<span>${tt('cancel')}</span></button><button class="btn danger-fill" id="cfYes">${icon(ic)}<span>${esc(yes)}</span></button></div>`;
}

// ---------- settings ----------
/**
 * The settings sheet. o: { keyState, aiListen, voiceMode, keySaved } from the speech layer.
 * The Connect section lists what is coming, in plain words: nothing there is a button yet.
 */
export function settingsHTML({ keyState = '', aiListen = false, voiceMode = 'auto', keySaved = false } = {}) {
  const s = st.settings;
  const tog = (id, on, label) => `<label class="toggle"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span>${label}</span></label>`;
  const radio = (v, label) => `<label><input type="radio" name="stt" value="${v}" ${(s.stt || 'auto') === v ? 'checked' : ''}><span>${label}</span></label>`;
  const field = (id, label, val, type = 'text') => `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="${type}" value="${esc(val || '')}" autocomplete="off"></div>`;
  const biz = s.business === 'restaurant' ? 'restaurant' : 'kirana';
  const def = LANG[s.defaultLang] ? s.defaultLang : 'en';
  const soon = `<span class="soon">${tt('comingSoon')}</span>`;
  return `<div class="set"><h2 class="sheet-h">${icon('settings')}${tt('settings')}</h2>
    <fieldset><legend>${tt('shopSec')}</legend>
      ${field('sShop', tt('shop'), s.shop)}${field('sOwner', tt('owner'), s.owner)}${field('sVpa', tt('upi'), s.vpa)}${field('sPhone', tt('shopPhone'), s.phone, 'tel')}
      <button class="btn quiet" id="sSetup">${icon('mic')}<span>${tt('setupAgain')}</span></button></fieldset>
    <fieldset><legend>${tt('bizSec')}</legend>
      <div class="radio" id="sBiz">${['kirana', 'restaurant'].map((b) => `<label><input type="radio" name="biz" value="${b}" ${biz === b ? 'checked' : ''}>${icon(b === 'kirana' ? 'store' : 'utensils')}<span>${tt(b)}</span></label>`).join('')}</div>
      <div class="field"><label for="sDefLang">${tt('defaultLang')}</label><select id="sDefLang">${LANG_LIST.map((l) => `<option value="${l.code}" lang="${l.code}" ${def === l.code ? 'selected' : ''}>${esc(l.name)}${l.code === 'en' ? '' : ` · ${esc(l.english)}`}</option>`).join('')}</select>
      <p class="note">${tt('defaultLangNote')}</p></div></fieldset>
    <fieldset><legend>${tt('trySay')}</legend>${examplesHTML()}</fieldset>
    <fieldset><legend>${tt('voiceSec')}</legend>
      <div class="radio">${radio('auto', tt('engAuto'))}${aiListen ? radio('ai', tt('aiListen')) : ''}${radio('local', tt('engLocal'))}${radio('browser', tt('fallback'))}${radio('wispr', 'Wispr Flow')}</div>
      <div class="vmode"><p class="flabel">${tt('voiceMode')}</p><div class="radio">${['auto', 'ai', 'device', 'text'].map((m) => `<label><input type="radio" name="vm" value="${m}" ${voiceMode === m ? 'checked' : ''}><span>${tt({ auto: 'vmAuto', ai: 'vmAI', device: 'vmDevice', text: 'vmText' }[m])}</span></label>`).join('')}</div>
        <p class="note" id="sVoiceNow" aria-live="polite"></p></div>
      <div class="statusrow"><span>${icon('cpu')}${tt('localSpeech')}</span><b id="sLocal">…</b><button class="chip" id="sLocalGet" hidden>${icon('download')}${tt('sDownloadable')}</button></div>
      <div class="statusrow"><span>${icon('cpu')}${tt('localAI')}</span><b id="sAI">…</b><button class="chip" id="sAIGet" hidden>${icon('download')}${tt('sDownloadable')}</button></div>
      ${tog('sSpeak', s.speak, tt('speakBack'))}${tog('sSound', s.sound !== false, tt('sound'))}${tog('sAuto', s.autoListen, tt('autoListen'))}${tog('sHands', s.handsFree, tt('handsFree'))}
      ${tog('sTouch', s.touchSpeak, tt('touchSpeak'))}${tog('sAwake', s.awake, tt('awake'))}${tog('sAI2', s.ai, tt('useAI'))}
      <details class="wispr"><summary>Wispr Flow · <span id="sKeyState">${esc(keyState)}</span></summary>
        <input id="sKey" type="password" autocomplete="off" aria-label="Wispr Flow API key" placeholder="${keySaved ? '•••••••• (saved)' : 'fl-…'}">
        <p class="note">Stored only in this browser and sent only to platform-api.wisprflow.ai. Or set WISPR_API_KEY on the server.</p>
        <button class="chip" id="sKeyClear">${icon('trash-2')}Remove key</button></details></fieldset>
    <fieldset><legend>${tt('dataSec')}</legend>
      <div class="btns two"><button class="btn quiet" id="sExport">${icon('download')}<span>${tt('export')}</span></button>
      <label class="btn quiet" for="sImport">${icon('upload')}<span>${tt('restore')}</span></label><input type="file" id="sImport" accept="application/json,.json" hidden>
      <button class="btn quiet" id="sDemoK">${icon('store')}<span>${tt('demoKirana')}</span></button><button class="btn quiet" id="sDemoR">${icon('utensils')}<span>${tt('demoRestaurant')}</span></button>
      <button class="btn quiet" id="sDemo">${icon('play')}<span>${tt('demo')}</span></button></div>
      <button class="btn quiet danger" id="sFresh">${icon('refresh-ccw')}<span>${tt('startFresh')}</span></button></fieldset>
    <fieldset id="sConnect"><legend>${tt('connect')}</legend>
      <ul class="connect">
        <li>${icon('code')}<span class="ct"><span class="cn"><b>BolKhata API</b> ${soon}</span><span>${tt('apiDesc')}</span></span></li>
        <li>${icon('workflow')}<span class="ct"><span class="cn"><b>${tt('autoTitle')}</b> ${soon}</span><span>${tt('autoDesc')}</span></span></li>
        <li>${icon('plug')}<span class="ct"><span class="cn"><b>${tt('posTitle')}</b> ${soon}</span><span lang="en">Petpooja, Posist, Square, Shopify POS, Vyapar, Tally</span></span></li>
      </ul></fieldset>
    <button class="btn ink" id="sDone">${icon('check')}<span>${tt('close')}</span></button></div>`;
}

export function viewCustomers(sort) {
  const list = sort === 'due' ? [...st.customers].sort((a, b) => bal(b.id) - bal(a.id) || a.no - b.no) : [...st.customers].sort((a, b) => a.no - b.no);
  const dl = K.dues(st.customers, st.entries), due = dl.reduce((s, x) => s + x.bal, 0);
  return `<div class="page">
  <button class="duecard" id="dueCard" data-goto="customers/due" data-speak="${esc(K.duesReply(dl, L()))}">
    <span class="dl">${icon('wallet')}${tt('totalDue')} · ${dl.length} ${tt('customers')}</span><b id="dueTotal">${K.inr(due)}</b>${cashHTML(due, { cls: 'sm' })}</button>
  <div class="seg" role="group" aria-label="${esc(tt('customers'))}"><button data-goto="customers/no" aria-pressed="${sort !== 'due'}">${icon('hash')}${tt('sortNo')}</button><button data-goto="customers/due" aria-pressed="${sort === 'due'}">${icon('wallet')}${tt('sortDue')}</button></div>
  <div class="faces grid" id="custList">${list.map(faceTile).join('')}<button class="ftile add" data-goto="register" data-speak="${esc(tt('register'))}"><span class="face s-l ghost">${icon('user-plus')}</span><span class="fname">${tt('newCust')}</span></button></div>
  </div>`;
}

export function viewCustomer(id) {
  const c = cust(id); if (!c) return `<div class="page"><div class="empty">?</div></div>`;
  const b = bal(c.id);
  const es = st.entries.filter((e) => e.customerId === c.id).sort((a, b2) => b2.at.localeCompare(a.at));
  let lastDay = '', rows = '';
  for (const e of es) {
    const d = new Date(e.at).toLocaleDateString(LOCALE[L()], { weekday: 'short', day: 'numeric', month: 'long' });
    if (d !== lastDay) { rows += `<div class="daysep">${d}</div>`; lastDay = d; }
    rows += entryRow(e, false);
  }
  const state = b > 0 ? tt('balance') : b < 0 ? tt('advance') : tt('clear');
  const bill = es[0] && WA.configured() && WA.hasPhone(c) && K.dayKey(es[0].at) === K.dayKey(new Date()) ? waSendHTML(WA.billMessage(es[0], c, b, WA.shopOf(st.settings)), 'waReceipt', { customer: c }) : '';
  return `<div class="page">
  <div class="hero" id="custHero">
    <button class="facebtn" data-photo="${c.id}" aria-label="${esc(tt('photo'))}">${faceHTML(c, { size: 'xl' })}<span class="cam">${icon('camera')}</span></button>
    <div class="who"><h1 class="nm">${esc(nameOf(c))}</h1><div class="sub">${esc(altName(c))}</div>${c.phone ? `<div class="sub">${icon('phone')}${esc(c.phone)}</div>` : ''}</div>
  </div>
  <button class="balbig ${amtCls(b) || 'in'}" id="custBal" data-speak="${esc(K.balanceReply(c, b, L()))}"><span class="bl">${state}</span><b>${K.inr(Math.abs(b))}</b>${cashHTML(Math.abs(b))}</button>
  <div class="acts">
    <button class="a-out" data-new-entry="credit" data-c="${c.id}" data-speak="${esc(tt('credit'))}">${flowIcon('credit')}<span>${tt('creditShort')}</span></button>
    <button class="a-in" data-new-entry="payment" data-c="${c.id}" data-speak="${esc(tt('payment'))}">${flowIcon('payment')}<span>${tt('paymentShort')}</span></button>
    <button class="a-rem" id="remBtn" data-remind="${c.id}" data-speak="${esc(tt('remind'))}">${icon('bell')}<span>${tt('remind')}</span></button>
    ${c.phone ? `<a class="a-call" href="tel:${esc(c.phone)}">${icon('phone')}<span>${tt('call')}</span></a>` : `<button disabled>${icon('phone')}<span>${tt('call')}</span></button>`}
  </div>
  ${bill}
  <h2>${es.length} ${tt('entries')}</h2>
  <div class="list" id="ledger">${rows || `<div class="empty">${tt('noEntries')}</div>`}</div>
  </div>`;
}

const short = (n) => (n >= 1000 ? (n / 1000).toFixed(n % 1000 ? 1 : 0) + 'k' : String(n));
export function viewCalendar(mode, refStr, selStr) {
  const ref = refStr ? new Date(refStr + 'T12:00:00') : new Date();
  const sel = selStr ? new Date(selStr + 'T12:00:00') : null;
  const by = groupByDay(st.entries);
  const loc = LOCALE[L()];
  const dowNames = weekDays(new Date(2026, 10, 23)).map((d) => d.toLocaleDateString(loc, { weekday: 'short' }));
  let body = '', title = '', from, to;
  if (mode === 'week') {
    const days = weekDays(ref); from = days[0]; to = new Date(days[6].getTime() + 864e5);
    title = `${days[0].toLocaleDateString(loc, { day: 'numeric', month: 'short' })} – ${days[6].toLocaleDateString(loc, { day: 'numeric', month: 'short' })}`;
    const max = Math.max(1, ...days.map((d) => { const g = by.get(K.dayKey(d)); return g ? Math.max(g.credit, g.payment) : 0; }));
    body = `<div class="week" id="calWeek">${days.map((d) => {
      const g = by.get(K.dayKey(d)) || { credit: 0, payment: 0, list: [] };
      const cats = [...new Set(g.list.map((e) => e.cat))].slice(0, 5);
      return `<button class="wrow${sameDay(d, new Date()) ? ' today' : ''}${sel && sameDay(d, sel) ? ' sel' : ''}" data-day="${K.dayKey(d)}">
        <span class="wd">${d.getDate()}<small>${d.toLocaleDateString(loc, { weekday: 'short' })}</small></span>
        <span class="bars">${g.credit ? `<span class="bar out" style="width:${(g.credit / max) * 100}%"></span>` : ''}${g.payment ? `<span class="bar in" style="width:${(g.payment / max) * 100}%"></span>` : ''}<span class="icons">${cats.map((c) => catBadge(c, 'xs')).join('')}</span></span>
        <span class="sums"><span class="amt out">${g.credit ? K.inr(g.credit) : ''}</span><span class="amt in">${g.payment ? '−' + K.inr(g.payment) : ''}</span></span></button>`;
    }).join('')}</div>`;
  } else {
    const grid = monthGrid(ref); from = new Date(ref.getFullYear(), ref.getMonth(), 1); to = new Date(ref.getFullYear(), ref.getMonth() + 1, 1);
    title = ref.toLocaleDateString(loc, { month: 'long', year: 'numeric' });
    body = `<div class="dow" aria-hidden="true">${dowNames.map((n) => `<span>${n}</span>`).join('')}</div><div class="month" id="calMonth">${grid.map((d) => {
      const g = by.get(K.dayKey(d));
      const cats = g ? [...new Set(g.list.map((e) => e.cat))].slice(0, 4) : [];
      return `<button class="day${d.getMonth() !== ref.getMonth() ? ' outm' : ''}${sameDay(d, new Date()) ? ' today' : ''}${sel && sameDay(d, sel) ? ' sel' : ''}" data-day="${K.dayKey(d)}">
        <span class="d">${d.getDate()}</span>${g?.credit ? `<span class="cr">${short(g.credit)}</span>` : ''}${g?.payment ? `<span class="pm">−${short(g.payment)}</span>` : ''}
        <span class="dots">${cats.map((c) => `<i style="background:${CAT[c]?.color}"></i>`).join('')}</span></button>`;
    }).join('')}</div>`;
  }
  const sum = K.totals(st.entries, from, to);
  const prev = mode === 'week' ? new Date(ref.getTime() - 7 * 864e5) : new Date(ref.getFullYear(), ref.getMonth() - 1, 15);
  const next = mode === 'week' ? new Date(ref.getTime() + 7 * 864e5) : new Date(ref.getFullYear(), ref.getMonth() + 1, 15);
  let dayList = '';
  if (sel) {
    const g = by.get(K.dayKey(sel));
    dayList = `<h2 id="dayTitle">${sel.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
      <div class="list" id="dayList">${g ? g.list.map((e) => entryRow(e)).join('') : `<div class="empty">${tt('noEntries')}</div>`}</div>`;
  }
  return `<div class="page"><div class="seg" role="group"><button data-goto="calendar/week/${K.dayKey(ref)}" aria-pressed="${mode === 'week'}" id="calWeekBtn">${icon('calendar-range')}${tt('week')}</button><button data-goto="calendar/month/${K.dayKey(ref)}" aria-pressed="${mode !== 'week'}" id="calMonthBtn">${icon('calendar-days')}${tt('month')}</button></div>
  <div class="calhead"><button data-goto="calendar/${mode}/${K.dayKey(prev)}" aria-label="prev">${icon('chevron-left')}</button><h1 id="calTitle">${title}</h1><button data-goto="calendar/${mode}/${K.dayKey(next)}" aria-label="next">${icon('chevron-right')}</button></div>
  <div class="sumline" id="calSum"><div class="out">${flowIcon('credit')}<b>${K.inr(sum.credit)}</b></div><div class="in">${flowIcon('payment')}<b>${K.inr(sum.payment)}</b></div></div>
  ${body}${dayList}</div>`;
}

// ---------- tickets ----------
const newWho = (d) => (d.newName ? { name: d.newName, nameDev: isDev(d.newName) ? d.newName : null, no: K.nextNumber(st.customers) } : null);
const KIND_PIC = { credit: 'shopping-basket', payment: 'hand-coins', register: 'user-plus' };

/** The paper of a big ticket: stub (number, picture, kind word), then the body rows. */
function paper({ kind, no = '', who, what = '', much = '', foot = '' }) {
  return `<span class="paper"><span class="stub">${no !== '' ? `<b class="tno">${no}</b>` : ''}${icon(KIND_PIC[kind] || 'receipt', 'kpic')}<span class="kw">${esc(tt('k' + kind))}</span></span>
    <span class="tbody">${who}${what}${much}${foot}</span></span>`;
}
const goodsOf = (type, items, cat) => (type === 'payment'
  ? icon('banknote', 'pay-ic')
  : (items || []).slice(0, 4).map((i) => catBadge(categorize({ items: [i], type: 'credit' }), 'sm')).join('') || catBadge(cat || 'other', 'sm'));
const halves = () => `<button class="half no" id="noHalf" data-speak="${esc(tt('cancel'))}"><span class="glyph">${icon('x')}</span><span class="hl">${tt('cancel')}</span></button>
    <button class="half yes" id="yesHalf" data-speak="${esc(tt('save'))}"><span class="glyph">${icon('check')}</span><span class="hl">${tt('save')}</span></button>`;
const askLine = () => `<span class="askline" id="checkQ"><span class="q">${icon('volume-2', 'q-say')}${icon('mic', 'q-mic')}<span>${tt('right')}</span></span><span class="edit">${icon('pencil')}${tt('edit')}</span></span>`;

/** The check: the deal on a ticket between two halves of the screen, cancel and save. Tap the ticket to change it. */
export function viewCheck(d) {
  const c = d.customerId && cust(d.customerId);
  const who = c || newWho(d);
  const amount = Number(d.amount) || 0;
  const label = K.entryQuestion({ type: d.type, amount }, who, !c, L());
  const hint = c ? `${tt('balance')} ${K.inr(bal(c.id))}` : tt('newWillBe');
  const note = d.note || (d.type === 'payment' ? tt('payment') : catLabel(d.cat, L()));
  return `<div class="check k-${d.type}" id="check">
    <button class="tk big" id="ticket" aria-label="${esc(`${label} ${tt('edit')}`)}">${paper({
      kind: d.type, no: nextTicketNo(),
      who: `<span class="who">${faceHTML(who, { size: 'l', ghost: !c, numId: 'eNo' })}<span class="wn"><b id="cName">${esc(who ? nameOf(who) : '?')}</b><span id="eCustHint">${esc(hint)}</span></span></span>`,
      what: `<span class="what">${goodsOf(d.type, d.items, d.cat)}<span id="cNote">${esc(note)}</span></span>`,
      much: `<span class="much"><b id="cAmt">${K.inr(amount)}</b><span id="cCash">${cashHTML(amount)}</span></span>`,
      foot: askLine(),
    })}</button>
    ${halves()}
  </div>`;
}

/** The check for a new customer: their face with the number they will get. */
export function viewRegCheck(d) {
  const no = K.nextNumber(st.customers), name = d.nameDev || d.name;
  const face = d.photoURL ? `<span class="face s-l" style="--hue:#555" aria-hidden="true"><img src="${d.photoURL}" alt=""><span class="fno" id="rNo">${no ?? ''}</span></span>`
    : faceHTML({ name: d.name || '+', nameDev: d.nameDev, no }, { size: 'l', ghost: true, numId: 'rNo' });
  const e = d.entry;
  return `<div class="check k-register" id="check">
    <button class="tk big" id="ticket" aria-label="${esc(`${K.registerQuestion(name, no, L())} ${tt('edit')}`)}">${paper({
      kind: 'register',
      who: `<span class="who">${face}<span class="wn"><b id="cName">${esc(name)}</b><span>${tt('willGet')} ${no ?? ''}</span></span></span>`,
      what: d.phone ? `<span class="what">${icon('phone', 'pay-ic')}<span id="cPhone">${esc(d.phone)}</span></span>` : '',
      much: e?.amount ? `<span class="much ${e.type === 'payment' ? 'in' : 'out'}"><b id="cAmt">${K.inr(e.amount)}</b><span id="cCash">${cashHTML(e.amount)}</span></span>` : '',
      foot: askLine(),
    })}</button>
    ${halves()}
  </div>`;
}

/** A just-saved ticket, for the printed animation (punched twice, then torn off). */
export function printedHTML({ entry, customer, registered }) {
  if (registered) {
    return `<div class="tk big printed k-register" aria-hidden="true">${paper({ kind: 'register', who: `<span class="who">${faceHTML(registered, { size: 'l' })}<span class="wn"><b>${esc(nameOf(registered))}</b></span></span>` })}<i class="hole"></i><i class="hole two"></i></div>`;
  }
  const e = entry, c = customer;
  return `<div class="tk big printed k-${e.type}" aria-hidden="true">${paper({
    kind: e.type, no: ticketNo(e),
    who: `<span class="who">${faceHTML(c, { size: 'l' })}<span class="wn"><b>${esc(nameOf(c))}</b></span></span>`,
    what: e.note ? `<span class="what">${goodsOf(e.type, e.items, e.cat)}<span>${esc(e.note)}</span></span>` : '',
    much: `<span class="much"><b>${K.inr(e.amount)}</b>${cashHTML(e.amount)}</span>`,
  })}<i class="hole"></i><i class="hole two"></i></div>`;
}

/** The full deal card: who, which way, what, how much. Every field can be set by tapping pictures alone. */
export function viewEntry(d, pending) {
  const c = d.customerId && cust(d.customerId);
  const who = c || newWho(d);
  return `<div class="page"><div class="deal k-${d.type}" id="entryForm">
    ${pending ? `<p class="ask" id="askBox">${icon('volume-2')}${tt('isRight')}</p>` : ''}
    <div class="seg typeseg" role="group">
      <button data-type="credit" aria-pressed="${d.type === 'credit'}" data-speak="${esc(tt('credit'))}">${flowIcon('credit')}<span>${tt('credit')}</span></button>
      <button data-type="payment" aria-pressed="${d.type === 'payment'}" data-speak="${esc(tt('payment'))}">${flowIcon('payment')}<span>${tt('payment')}</span></button>
    </div>
    <div class="whobox">
      <button class="facebtn" id="ePick" aria-label="${esc(tt('pick'))}">${faceHTML(who, { size: 'xl', ghost: !c, numId: 'eNo' })}</button>
      <div class="field"><label for="eCust">${tt('customer')}</label><input id="eCust" value="${esc(c ? nameOf(c) : d.newName || d.custText || '')}" autocomplete="off">
      <p class="note" id="eCustHint">${c ? `${esc(nameOf(c))} · ${tt('balance')} ${K.inr(bal(c.id))}` : d.newName ? tt('newWillBe') : ''}</p></div>
    </div>
    <div class="howmuch">
      <div class="amountbox"><label for="eAmt" class="vh">${tt('amount')}</label><span aria-hidden="true">₹</span><input id="eAmt" inputmode="decimal" value="${esc(d.amount ?? '')}" placeholder="0" autocomplete="off">
        <button type="button" class="clr" id="eClr" aria-label="${esc(tt('clearAmt'))}">${icon('delete')}</button></div>
      <div class="tray" id="eTray">${cashHTML(Number(d.amount) || 0)}</div>
      <div class="pad" id="ePad" role="group" aria-label="${esc(tt('pad'))}">${padHTML()}</div>
    </div>
    <div class="whatbox">
      <button type="button" class="catbtn" id="eCatBtn" aria-expanded="false"><span id="eCatIc">${catBadge(d.cat)}</span><span class="nm" id="eCatNm">${esc(catLabel(d.cat, L()))}</span></button>
      <div class="field"><label for="eNote">${tt('item')}</label><input id="eNote" value="${esc(d.note)}" autocomplete="off"></div>
    </div>
    <div class="catgrid" id="eCatGrid" hidden>${CATEGORIES.map((k) => `<button type="button" data-cat="${k.id}" aria-pressed="${k.id === d.cat}" data-speak="${esc(k.label[L()])}">${catBadge(k.id, 'sm')}<span>${esc(k.label[L()])}</span></button>`).join('')}</div>
    <div class="btns big"><button class="btn no" id="eCancel">${icon('x')}<span>${tt('cancel')}</span></button><button class="btn yes" id="okBtn">${icon('check')}<span>${tt('save')}</span></button></div>
  </div></div>`;
}

export function viewRegister(d, pending) {
  const no = K.nextNumber(st.customers);
  return `<div class="page"><div class="form" id="regForm">
    ${pending ? `<p class="ask" id="askBox">${icon('volume-2')}${tt('isRight')}</p>` : ''}
    <div class="regface">
      <button class="facebtn" id="rPhotoBtn" aria-label="${esc(tt('photo'))}">${d.photoURL ? `<span class="face s-xl" style="--hue:#555"><img src="${d.photoURL}" alt=""><span class="fno" id="rNo">${no ?? ''}</span></span>` : faceHTML({ name: d.nameDev || d.name || '+', nameDev: d.nameDev, no }, { size: 'xl', ghost: !(d.name || d.nameDev), numId: 'rNo' })}<span class="cam">${icon('camera')}</span></button>
      <p class="willget">${tt('willGet')} <b>${no ?? ''}</b></p>
    </div>
    <div class="field"><label for="rName">${tt('name')}</label><input id="rName" value="${esc(d.nameDev || d.name)}" autocomplete="off"></div>
    <div class="field"><label for="rPhone">${tt('phone')}</label><input id="rPhone" type="tel" inputmode="tel" value="${esc(d.phone)}" autocomplete="off"></div>
    <div class="field"><label for="rLang">${tt('replyLang')}</label><select id="rLang">${LANG_LIST.map(({ code: k, name: v }) => `<option value="${k}" ${d.lang === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="btns big"><button class="btn no" id="rCancel">${icon('x')}<span>${tt('cancel')}</span></button><button class="btn yes" id="rOk">${icon('check')}<span>${tt('save')}</span></button></div>
  </div></div>`;
}

/** Customer picker for people who can't read names: faces with numbers, biggest dues first. */
export function pickerHTML() {
  const list = [...st.customers].sort((a, b) => bal(b.id) - bal(a.id) || a.no - b.no);
  return `<h2 class="sheet-h">${icon('users')}${tt('pick')}</h2><div class="faces grid" id="pickList">${list.map((c) => `<button class="ftile" data-pick="${c.id}" data-speak="${esc(nameOf(c))}">${faceHTML(c, { size: 'l' })}<span class="fname">${esc(nameOf(c).split(/\s+/)[0])}</span></button>`).join('')}</div>
  <button class="btn quiet" data-close>${icon('x')}${tt('close')}</button>`;
}

/**
 * The day end: a tall printed receipt for today. Money out and in, the change in dues, who paid (faces), who took the
 * most credit, and what is owed now. Reads the ledger, changes nothing. lang is the language the close was said in.
 */
export function viewDayEnd({ lang = L(), shop = '', printing = false } = {}) {
  const s = K.dayEnd(st.customers, st.entries, new Date());
  const w = K.dayEndWords(lang), T = (k) => t(k, lang);
  const nm = (p) => K.displayName(p, lang);
  const face = (p, size) => faceHTML(!DEVANAGARI.has(lang) ? { ...p, nameDev: null } : { ...p, name: p.nameDev || p.name }, { size }); // initial in the receipt's language
  const when = new Date(s.date + 'T12:00:00').toLocaleDateString(LOCALE[lang], { weekday: 'long', day: 'numeric', month: 'long' });
  const line = (kind, label, side, id) => {
    const say = `${label} ${K.inr(side.total)}, ${w.n(side.count)}`;
    return `<button class="rc-line k-${kind}" data-go-cal data-speak="${esc(say)}" aria-label="${esc(say)}">
      <span class="rc-l">${flowIcon(kind === 'out' ? 'credit' : 'payment')}<span>${esc(label)}<small>${esc(w.n(side.count))}</small></span></span>
      <b id="${id}">${K.inr(side.total)}</b>${side.total ? cashHTML(side.total, { cls: 'sm' }) : ''}</button>`;
  };
  const dir = s.net > 0 ? 'up' : s.net < 0 ? 'down' : 'same';
  const netSay = dir === 'same' ? w.same : `${w[dir]} ${K.inr(Math.abs(s.net))}`;
  const says = (p) => esc(`${nm(p)} ${K.inr(p.amount)}`);
  const payers = s.payers.map((p) => `<button class="rc-face" data-cust="${esc(p.id)}" data-speak="${says(p)}">${face(p, 'm')}<span class="fname">${esc(nm(p).split(/\s+/)[0])}</span><b>${K.inr(p.amount)}</b></button>`).join('')
    + (s.payerCount > s.payers.length ? `<span class="rc-more">${esc(w.more(s.payerCount - s.payers.length))}</span>` : '');
  const most = s.takers[0]?.amount || 1;
  const takers = s.takers.map((p) => `<li><button class="rc-top" data-cust="${esc(p.id)}" data-speak="${says(p)}">${face(p, 's')}
    <span class="rc-tn"><span class="nm">${esc(nm(p))}</span><span class="bar out" style="width:${((p.amount / most) * 100).toFixed(1)}%"></span></span><b>${K.inr(p.amount)}</b></button></li>`).join('');
  const dueSay = `${w.due} ${K.inr(s.due)}, ${s.dueCount} ${w.cust}`;
  return `<div class="page dayend" lang="${lang}">
  <p class="de-say"><button class="de-play" id="dePlay" aria-label="${esc(T('play'))}">${icon('volume-2')}</button><span id="deSay">${esc(K.dayEndReply(s, lang))}</span></p>
  <article class="receipt k-close${printing ? ' printing' : ''}" id="dayEnd" aria-labelledby="deTitle">
    <header class="rc-head"><i class="hole" aria-hidden="true"></i><i class="hole two" aria-hidden="true"></i>${icon('store', 'rc-ic')}
      <h1 id="deTitle">${esc(w.title)}</h1>${shop ? `<span class="rc-shop">${esc(shop)}</span>` : ''}<time datetime="${s.date}">${esc(when)}</time></header>
    <div class="rc-body">
      ${line('out', w.credit, s.credit, 'deCredit')}
      ${line('in', w.paid, s.payment, 'dePaid')}
      <p class="rc-net ${dir}" data-speak="${esc(netSay)}">${icon(dir === 'down' ? 'arrow-down-left' : dir === 'up' ? 'arrow-up-right' : 'minus')}<span>${esc(dir === 'same' ? w.same : w[dir])}</span>${dir === 'same' ? '' : `<b id="deNet">${K.inr(Math.abs(s.net))}</b>`}</p>
      <div class="rc-people"><section class="rc-sec"><h2>${esc(w.payers)}</h2>${s.payers.length ? `<div class="rc-faces" id="dePayers">${payers}</div>` : `<p class="rc-none">${esc(T('deNoPay'))}</p>`}</section>
      <section class="rc-sec"><h2>${esc(w.takers)}</h2>${s.takers.length ? `<ol class="rc-tops" id="deTakers">${takers}</ol>` : `<p class="rc-none">${esc(T('deNoCredit'))}</p>`}</section></div>
      <button class="rc-due" data-goto="customers/due" data-speak="${esc(dueSay)}" aria-label="${esc(dueSay)}"><span class="rc-dl">${esc(w.due)} · ${s.dueCount} ${esc(w.cust)}</span><b id="deDue">${K.inr(s.due)}</b>${s.due ? cashHTML(s.due, { cls: 'sm' }) : ''}</button>
    </div>
  </article>
  <div class="btns de-acts"><button class="btn ink" id="deShare">${icon('share-2')}<span>${esc(T('share'))}</span></button><a class="btn wa" id="deWa" href="${esc(K.whatsappLink('', K.dayEndText(s, shop, lang)))}" target="_blank" rel="noopener">${icon('message-circle')}<span>${esc(T('whatsapp'))}</span></a></div>
</div>`;
}

/** Example sentences that play through the same pipeline as the mic. */
export function examplesHTML() {
  return `<div class="chips">${EXAMPLES[L()].map((x) => { const k = kindOf(x); return `<button class="chip k-${k}" data-say="${esc(x)}">${icon(KIND_ICON[k] || 'mic')}<span>${esc(x)}</span></button>`; }).join('')}</div>`;
}
