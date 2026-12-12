// BolKhata app: routing, screens, the one text pipeline, commits, sheets, onboarding, demo.
// Every input ends in handleText(): the mic (on-device, Wispr, AI or browser speech), the scripted demo, the search bar,
// and the test hook. While a sentence is being spoken the live stage writes the ticket (deal.js senses the kind) and the
// rail above it offers people, things to do, amounts and dishes (live.js); a tapped chip is a hint for the final reading.
// Home is one big button; a deal waiting for "haan" splits the screen into cancel and save halves. A restaurant takes
// spoken orders onto an order ticket (orders.js) that is paid in cash or UPI, put on a customer's khata, or held for a table.
import { interpret } from './commands.js';
import { parseUtterance, tokenize } from './parser.js';
import * as K from './ledger.js';
import { st, save, replace, freeze, parseBackup, backupBlob } from './store.js';
import { categorize, catLabel } from './categories.js';
import { t, LANGS, STT_TAG } from './i18n.js';
import { LANG_LIST, LANG, isLang } from './langs.js';
import { translit, hasIndic } from './translit.js';
import { senseDeal, settle } from './deal.js';
import { cashHTML } from './cash.js';
import * as STT from './stt.js';
import * as V from './voice.js';
import * as OD from './ondevice.js';
import * as SND from './sound.js';
import { mountMorph, GREETINGS } from './morph.js';
import { needsOnboarding, question, answer } from './onboard.js';
import { aiStatus, aiPrepare, aiRewrite } from './ai.js';
import { loadPhotos, setPhoto, removePhoto, shrink, exportPhotos, importPhotos } from './photos.js';
import { parseOrder, suggestFromMenu, DEMO_MENU } from './menu.js';
import { demoState } from './demo.js';
import * as LIVE from './live.js';
import * as O from './orders.js';
import { sceneHTML, kindHTML } from './stage.js';
import { viewHome, viewCustomers, viewCustomer, viewCalendar, viewEntry, viewRegister, viewCheck, viewRegCheck, viewDayEnd, printedHTML, pickerHTML,
  viewMenu, viewOrder, menuPickHTML, dishSheetHTML, tableSheetHTML, confirmHTML, settingsHTML, waSendHTML } from './views.js';
import * as WA from './whatsapp.js';
import { $, $$, esc, L, tt, cust, bal, nameOf, faceTile, catBadge, icon, tapArt, isRestaurant, menuItem, itemName } from './ui.js';
/** The greeting rotation, starting in the app's language. */
const greetings = () => { const i = GREETINGS.findIndex((g) => g.lang === L()); return i > 0 ? [...GREETINGS.slice(i), ...GREETINGS.slice(0, i)] : GREETINGS; };

let pending = null;          // { kind: 'entry' | 'register' } while a card waits for "haan"
let draft = null;            // the card on screen; draft.editing shows the full card instead of the two halves
const undoStack = [];
let lastVia = 'tap';
let demo = null;
let ob = null;               // onboarding in progress: { profile, step }
let lastInput = 'pointer';   // 'key' after keyboard use, so focus moves only for keyboard users
let printDayEnd = false;     // the next day-end render feeds the receipt out of the machine
let early = null;            // { text, final }: the live ticket was tapped; its words are read if no final text comes
let vague = [];              // dish cards for the last vague ask on the order on screen ("kuch meetha")
let capture = null;          // the order hands-free sentences add to, until "bas" / "that's all"
let closedOrder = null;      // the order "bas" closed: the next spoken order starts a new ticket
const SEED_IDS = new Set(K.SEED_CUSTOMERS.map((c) => c.id));

// ---------- feedback ----------
function toast(msg, ms = 2600) { const el = $('#toast'); el.textContent = msg; el.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (el.hidden = true), ms); }
const onForm = () => ['entry', 'register'].includes(route().name);
/** The ticket machine's sound and feel: 'punch' | 'tick' | 'ok' | 'no'. */
function fx(kind) {
  if (st.settings.sound === false || demo) return;
  try { SND[kind]?.(); SND.haptic(kind); } catch (e) { console.warn('sound', e); }
}

function soundOn(on) { SND.setEnabled(on); SND.setHaptics?.(on); }

// ---------- the live stage ----------
const stage = { sense: null, row: '', hideT: 0, text: '' };
function stageShow(on) { const s = $('#stage'); s.hidden = !on; if (on) document.body.dataset.stage = s.dataset.mode; else delete document.body.dataset.stage; }
/** Paints the stage. mode 'live' writes the ticket while you speak; 'say' shows what was heard and the written reply. */
function paintStage(d, heard, mode) {
  const s = $('#stage');
  s.dataset.mode = mode; s.dataset.kind = d?.kind || ''; s.dataset.firm = d?.firm ? '1' : '';
  if (document.body.dataset.stage) document.body.dataset.stage = mode;
  $('#stKind').innerHTML = kindHTML(d);
  const row = sceneHTML(d);
  if (row !== stage.row) { $('#stScene').innerHTML = row; stage.row = row; }
  if (heard != null) { const h = $('#heard'); h.textContent = heard; if (mode === 'live') h.scrollTop = h.scrollHeight; } // the newest words stay in view
  const paper = $('#stage .paper');
  if (mode === 'live') { paper.setAttribute('role', 'button'); paper.tabIndex = 0; paper.setAttribute('aria-label', tt('useNow')); }
  else { paper.removeAttribute('role'); paper.removeAttribute('tabindex'); paper.removeAttribute('aria-label'); }
  stageShow(true);
  clearTimeout(stage.hideT);
}
/** What the reading engine needs besides the words: the hints the owner pinned, the menu, the kind of business. */
const senseOpts = (hints = LIVE.hints()) => ({ uiLang: L(), hints, menu: st.menu || [], business: isRestaurant() ? 'restaurant' : 'kirana' });
function orderOf(text, hints = LIVE.hints()) {
  let po = { lines: [], vague: [], done: false, table: null };
  try { if (text) po = parseOrder(text, st.menu || [], { lang: L() }) || po; } catch (e) { console.warn('order', e); }
  const extra = (hints.items || []).filter((h) => !po.lines.some((l) => l.itemId === h.id)).map((h) => ({ itemId: h.id, qty: h.qty || 1 }));
  return { ...po, lines: [...po.lines, ...extra] };
}
/** The live reading of the words so far: an order taking shape (restaurant), else the deal being spoken. */
function liveSense(text) {
  if (isRestaurant()) {
    const po = orderOf(text);
    const lines = po.lines.filter((l) => menuItem(l.itemId)).map((l) => ({ ...l, price: Number(menuItem(l.itemId).price) || 0 }));
    if (lines.length) return { kind: 'order', sure: 0.9, firm: true, lines, total: O.linesTotal(lines) };
  }
  return text ? senseDeal(text, st.customers, senseOpts()) : null;
}
function paintLive(text) {
  const prev = stage.sense;
  const next = liveSense(text);
  const d = next ? (next.kind === 'order' || prev?.kind === 'order' ? next : settle(prev, next)) : null;
  stage.sense = d;
  if (d?.firm && (!prev?.firm || prev.kind !== d.kind) && st.settings.sound !== false) SND.haptic('tick');
  $('#reply').textContent = '';
  paintStage(d, text || tt('listening'), 'live');
}
function onInterim(text) {
  if (ob) { const h = $('#obHeard'); h.textContent = text; h.scrollTop = h.scrollHeight; return; }
  stage.text = text || '';
  LIVE.interim(stage.text);
  paintLive(stage.text);
}
function bubble(heard, reply) {
  if (heard != null) $('#heard').textContent = heard;
  if (reply != null) $('#reply').textContent = reply;
  const s = $('#stage');
  if (!V.isListening()) s.dataset.mode = 'say';
  stageShow(!!($('#heard').textContent || $('#reply').textContent));
  clearTimeout(stage.hideT);
  stage.hideT = setTimeout(() => { if (!V.isListening() && !demo) stageShow(false); }, onForm() ? 3000 : 6000);
}
/** The live ticket was tapped: take what is written on it now, without waiting for the end of the sentence. */
function acceptEarly() {
  if (!V.isListening()) return;
  fx('tick');
  const text = stage.text.trim();
  early = text && !/^[.…\s]*$/.test(text) ? { text, final: false } : null;
  V.stopListening();
}
const speak = (text, lang = L(), o) => V.speak(text, lang, o);
async function ask(text, lang) { // a question that wants a spoken answer
  await speak(text, lang);
  if (lastVia === 'voice' && st.settings.autoListen && pending && !V.isListening()) V.listen();
}
function persist() { if (!save()) toast(tt('saveFailed'), 5000); }

// ---------- greeting ----------
let morph = null;
function mountGreeting(el) {
  try { morph?.stop(); } catch { /* already stopped */ }
  morph = null;
  if (!el) return;
  try { morph = mountMorph(el, { phrases: greetings() }); } catch (e) { console.warn('morph', e); el.textContent = greetings()[0]?.text || ''; }
}

// ---------- routing ----------
function go(name, params = {}) { const h = '#/' + [name, ...Object.values(params)].join('/'); if (location.hash === h) render(); else location.hash = h; }
function route() { const [name = 'home', a, b, c] = location.hash.replace(/^#\/?/, '').split('/'); return { name: name || 'home', a, b, c }; }
window.addEventListener('hashchange', () => {
  if (document.startViewTransition && !OD.reducedMotion() && !demo) document.startViewTransition(render).ready.catch(() => {});
  else render();
});

function render() {
  const r = route();
  if (render.last !== location.hash) { window.scrollTo(0, 0); render.last = location.hash; }
  if (!onForm()) { pending = null; draft = null; }
  if (r.name !== 'order') vague = [];
  const v = $('#view'), was = document.body.dataset.view;
  let view = r.name;
  if (r.name === 'customers') v.innerHTML = viewCustomers(r.a || 'no');
  else if (r.name === 'customer') v.innerHTML = viewCustomer(r.a);
  else if (r.name === 'calendar') v.innerHTML = viewCalendar(r.a || 'month', r.b, r.c);
  else if (r.name === 'dayend') { v.innerHTML = viewDayEnd({ lang: LANGS[r.a] ? r.a : L(), shop: shopLabel(), printing: printDayEnd }); printDayEnd = false; }
  else if (r.name === 'menu') v.innerHTML = viewMenu();
  else if (r.name === 'order') v.innerHTML = viewOrder(O.orderById(st, r.a), vague);
  else if (r.name === 'entry') {
    draft ||= blankDraft();
    if (pending?.kind === 'entry' && !draft.editing) { v.innerHTML = viewCheck(draft); view = 'check'; } else v.innerHTML = viewEntry(draft, pending?.kind === 'entry');
  } else if (r.name === 'register') {
    draft ||= blankReg();
    if (pending?.kind === 'register' && !draft.editing && (draft.name || draft.nameDev)) { v.innerHTML = viewRegCheck(draft); view = 'check'; } else v.innerHTML = viewRegister(draft, pending?.kind === 'register');
  } else { v.innerHTML = viewHome(); view = 'home'; }
  document.body.dataset.view = view;
  document.body.dataset.biz = isRestaurant() ? 'restaurant' : 'kirana';
  $$('.dock .nav').forEach((b) => (b.dataset.go === r.name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  mountGreeting(view === 'home' && !ob ? $('#greet') : null);
  paintMic(V.isListening());
  wire(r);
  // The check covers the bars: keep them out of the tab order, and move focus to the ticket for keyboard users.
  for (const el of [$('.top'), $('#dock')]) el.inert = view === 'check';
  if (view === 'check' && was !== 'check' && lastInput === 'key') $('#ticket')?.focus({ preventScroll: true });
}
const blankDraft = (o = {}) => ({ type: 'credit', amount: '', note: '', cat: 'other', catManual: false, custText: '', customerId: null, newName: null, items: [], raw: '', ...o });
const blankReg = () => ({ name: '', nameDev: null, phone: '', lang: L() });

function wire(r) {
  const v = $('#view');
  $$('[data-cust]', v).forEach((b) => b.dataset.cust && (b.onclick = () => go('customer', { id: b.dataset.cust })));
  $$('[data-goto]', v).forEach((b) => (b.onclick = () => (location.hash = '#/' + b.dataset.goto)));
  $$('[data-go-cal]', v).forEach((b) => (b.onclick = () => go('calendar', { m: 'week', r: K.dayKey(new Date()), s: K.dayKey(new Date()) })));
  $$('[data-say]', v).forEach((b) => (b.onclick = () => V.stream(b.dataset.say)));
  $$('[data-day]', v).forEach((b) => (b.onclick = () => go('calendar', { m: r.a || 'month', r: r.b || K.dayKey(new Date()), s: b.dataset.day })));
  $$('[data-new-entry]', v).forEach((b) => (b.onclick = () => { draft = blankDraft({ type: b.dataset.newEntry, cat: b.dataset.newEntry === 'payment' ? 'payment' : 'other', customerId: b.dataset.c }); go('entry'); }));
  $$('[data-remind]', v).forEach((b) => (b.onclick = () => openReminder(cust(b.dataset.remind))));
  $$('[data-photo]', v).forEach((b) => (b.onclick = () => pickPhoto((blob) => setPhoto(b.dataset.photo, blob).then(render))));
  $$('[data-order]', v).forEach((b) => (b.onclick = () => go('order', { id: b.dataset.order })));
  $$('a[href="#orders"]', v).forEach((a) => (a.onclick = (e) => { e.preventDefault(); $('#orders')?.scrollIntoView({ behavior: OD.reducedMotion() ? 'auto' : 'smooth' }); }));
  const punch = $('#punch', v); if (punch) punch.onclick = tapMic;
  if ($('#check', v)) {
    $('#yesHalf').onclick = () => confirmPending(L());
    $('#noHalf').onclick = () => cancelPending(L(), true);
    $('#ticket').onclick = () => { draft.editing = true; fx('tick'); render(); };
  } else if (r.name === 'entry') wireEntry();
  else if (r.name === 'dayend') wireDayEnd(r);
  else if (r.name === 'register') wireRegister();
  else if (r.name === 'menu') wireMenu();
  else if (r.name === 'order') wireOrder(O.orderById(st, r.a));
  wireWa(v);
}

// ---------- the full deal card ----------
function wireEntry() {
  const d = draft;
  const syncCust = () => {
    const txt = $('#eCust').value.trim(); d.custText = txt;
    const c = resolveCustomerText(txt);
    d.customerId = c?.id || null; d.newName = !c && txt && !/^\d+$/.test(txt) ? txt : null;
    $('#eNo').textContent = c ? c.no : d.newName ? K.nextNumber(st.customers) : '?';
    $('#eCustHint').textContent = c ? `${nameOf(c)} · ${tt('balance')} ${K.inr(bal(c.id))}` : d.newName ? tt('newWillBe') : '';
  };
  const syncCat = () => {
    if (!d.catManual) d.cat = categorize({ type: d.type, items: d.items, note: d.note });
    $('#eCatIc').innerHTML = catBadge(d.cat); $('#eCatNm').textContent = catLabel(d.cat, L());
    $$('#eCatGrid button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.cat === d.cat));
  };
  const syncAmt = (fromInput) => {
    if (!fromInput) $('#eAmt').value = d.amount;
    $('#eTray').innerHTML = cashHTML(Number(d.amount) || 0);
    wireTray();
  };
  const sayTotal = () => { clearTimeout(sayTotal.h); if (st.settings.touchSpeak) sayTotal.h = setTimeout(() => speak(K.inr(Number(d.amount) || 0), L(), { quiet: true }), 650); };
  const wireTray = () => $$('#eTray .money[data-v]').forEach((m) => (m.onclick = () => { d.amount = String(Math.max(0, (Number(d.amount) || 0) - Number(m.dataset.v)) || ''); fx('tick'); syncAmt(); sayTotal(); }));
  $('#eCust').oninput = syncCust;
  $('#eAmt').oninput = () => { d.amount = $('#eAmt').value.replace(/[^\d.]/g, ''); syncAmt(true); };
  $('#eNote').oninput = () => { d.note = $('#eNote').value; d.items = []; syncCat(); };
  $$('.typeseg button').forEach((b) => (b.onclick = () => {
    d.type = b.dataset.type; fx('tick');
    $$('.typeseg button').forEach((x) => x.setAttribute('aria-pressed', x === b));
    $('#entryForm').className = `deal k-${d.type}`; syncCat();
  }));
  $$('#ePad [data-note]').forEach((b) => (b.onclick = () => {
    d.amount = String(Math.round(((Number(d.amount) || 0) + Number(b.dataset.note)) * 100) / 100);
    fx('tick'); syncAmt(); sayTotal();
    const last = $(`#eTray .money[data-v="${b.dataset.note}"]`); last?.classList.add('drop');
  }));
  $('#eClr').onclick = () => { d.amount = ''; syncAmt(); };
  $('#eCatBtn').onclick = () => { const g = $('#eCatGrid'); g.hidden = !g.hidden; $('#eCatBtn').setAttribute('aria-expanded', !g.hidden); };
  $$('#eCatGrid button').forEach((b) => (b.onclick = () => { d.cat = b.dataset.cat; d.catManual = true; syncCat(); $('#eCatGrid').hidden = true; }));
  $('#ePick').onclick = openPicker;
  $('#okBtn').onclick = () => commitEntry(d, L());
  $('#eCancel').onclick = () => cancelPending(L(), true);
  wireTray();
  if (d.custText && !d.customerId && !d.newName) syncCust();
}
/** Faces to pick from; done(customer id). Without done, the pick fills the card on screen. */
function openPicker(done) {
  sheet(pickerHTML());
  $$('#pickList [data-pick]').forEach((b) => (b.onclick = () => {
    $('#sheet').close();
    if (typeof done === 'function') return done(b.dataset.pick);
    draft.customerId = b.dataset.pick; draft.newName = null; draft.custText = '';
    render();
  }));
}
function wireRegister() {
  const d = draft;
  $('#rName').oninput = () => { const v = $('#rName').value.trim(); if (hasIndic(v)) { d.nameDev = v; d.name = latinName(v); } else { d.name = v; d.nameDev = null; } };
  $('#rPhone').oninput = () => (d.phone = $('#rPhone').value);
  $('#rLang').onchange = () => (d.lang = $('#rLang').value);
  $('#rPhotoBtn').onclick = () => pickPhoto((blob) => { if (d.photoURL) URL.revokeObjectURL(d.photoURL); d.photo = blob; d.photoURL = URL.createObjectURL(blob); render(); });
  $('#rOk').onclick = () => commitRegister(d, L());
  $('#rCancel').onclick = () => cancelPending(L(), true);
}
/** Opens the camera (or gallery) and hands back a small square face. */
function pickPhoto(done) {
  const input = $('#photoIn');
  input.value = '';
  input.onchange = async () => { const f = input.files?.[0]; if (!f) return; try { done(await shrink(f)); } catch { toast('?'); } };
  input.click();
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const latinName = (dev) => dev.split(/\s+/).map((w) => cap(translit(w))).join(' ');
function resolveCustomerText(txt) {
  if (!txt) return null;
  if (/^\d+$/.test(txt)) return K.byNumber(st.customers, txt);
  const exact = st.customers.find((c) => [c.name, c.nameDev].some((n) => n && n.toLowerCase() === txt.toLowerCase()));
  if (exact) return exact;
  const p = parseUtterance(txt, st.customers);
  return p.customer && !p.customer.isNew ? cust(p.customer.id) : null;
}

// ---------- restaurant: orders and the menu ----------
/** The open order a spoken order goes onto: the one on screen, else (hands-free) the one being taken; null for a new one. */
function targetOrder() {
  const r = route();
  const here = r.name === 'order' ? O.orderById(st, r.a) : null;
  if (here?.status === 'open' && here.id !== closedOrder) return here;
  const cap = capture && O.orderById(st, capture);
  return cap?.status === 'open' ? cap : null;
}
const dishWords = (lines) => lines.map((l) => `${l.qty} ${itemName(menuItem(l.itemId))}`).join(', ');
/**
 * A spoken sentence in restaurant mode that is about an order: dishes, a vague ask ("kuch meetha"), a table, or "bas".
 * po: parseOrder's reading with the pinned dishes added. Returns true when it was handled as an order, false to read
 * it as a khata command instead.
 */
function takeOrder(text, po, heardAs) {
  const lines = po.lines.filter((l) => menuItem(l.itemId));
  let o = targetOrder();
  if (!lines.length && !po.vague?.length && !(o && (po.done || po.table != null))) return false;
  if (!o) { o = O.newOrder(st, { table: po.table }); closedOrder = null; }
  if (po.table != null) O.setTable(o, po.table);
  O.addLines(o, lines, st.menu);
  if (po.vague?.length) {
    // The card says what was asked, in the owner's words when there was one ask ("kuch meetha"), else the taste it read.
    vague = po.vague.map((x) => ({ want: po.vague.length === 1 ? heardAs ?? text : x.want, suggestions: x.suggestions?.length ? x.suggestions : suggestFromMenu(x.want, st.menu || [], { lang: L(), limit: 4 }) }))
      .filter((x) => x.suggestions.length);
  }
  if (po.done) { capture = null; closedOrder = o.id; } else capture = o.id;
  persist(); fx('tick');
  paintStage({ kind: 'order', firm: true, lines: o.lines, total: o.total }, heardAs ?? text, 'say');
  go('order', { id: o.id });
  const lang = L(), said = [];
  if (lines.length) said.push(dishWords(lines));
  if (vague.length && po.vague?.length) said.push(vague[0].suggestions.slice(0, 3).map((id) => itemName(menuItem(id))).join(', ') + '?');
  else if (po.table != null) said.push(`${tt('table')} ${o.table}`);
  if (o.total > 0 && (lines.length || po.done)) said.push(`${tt('total')} ${K.inr(o.total)}`);
  if (said.length) speak(said.join('. '), lang, { quiet: true });
  return true;
}
function wireOrder(o) {
  if (!o) return;
  const v = $('#view');
  const redraw = () => { persist(); render(); };
  $$('[data-inc]', v).forEach((b) => (b.onclick = () => { const l = o.lines.find((x) => x.itemId === b.dataset.inc); O.setQty(o, b.dataset.inc, (l?.qty || 0) + 1, st.menu); fx('tick'); redraw(); }));
  $$('[data-dec]', v).forEach((b) => (b.onclick = () => { const l = o.lines.find((x) => x.itemId === b.dataset.dec); O.setQty(o, b.dataset.dec, (l?.qty || 0) - 1, st.menu); fx('tick'); redraw(); }));
  $$('[data-add]', v).forEach((b) => (b.onclick = () => {
    O.addLines(o, [{ itemId: b.dataset.add, qty: 1 }], st.menu); fx('tick');
    vague = vague.filter((x) => !x.suggestions.includes(b.dataset.add)); // that ask is answered
    redraw();
  }));
  if (o.status !== 'open') return;
  $('#oCash').onclick = () => settleOrder(o, 'cash');
  $('#oUpi').onclick = () => settleOrder(o, 'upi');
  $('#oKhata').onclick = () => openPicker((id) => {
    const e = O.khataOrder(st, o, id, { lang: L() });
    if (!e) return;
    const c = cust(id);
    undoStack.push({ entryIds: [e.id], customerId: null, orderId: o.id });
    persist(); fx('ok'); vague = []; capture = null;
    printTicket({ entry: e, customer: c });
    go('home');
    speak(K.savedReply(e, c, L()) + ' ' + K.nowDueReply(bal(c.id), L()), L());
  });
  $('#oTable').onclick = () => {
    sheet(tableSheetHTML(o));
    $$('#tableGrid [data-table]').forEach((b) => (b.onclick = () => { O.setTable(o, Number(b.dataset.table)); $('#sheet').close(); fx('tick'); redraw(); }));
  };
  $('#oAdd').onclick = () => {
    sheet(menuPickHTML());
    $$('#sheet [data-pick-item]').forEach((b) => (b.onclick = () => { O.addLines(o, [{ itemId: b.dataset.pickItem, qty: 1 }], st.menu); fx('tick'); $('#sheet').close(); redraw(); }));
  };
  $('#oDrop').onclick = () => { O.dropOrder(st, o); capture = null; vague = []; persist(); fx('no'); go('home'); };
}
function settleOrder(o, how) {
  if (!O.payOrder(o, how)) return;
  persist(); fx('ok'); vague = []; capture = null; closedOrder = null;
  toast(`${tt('payment')} · ${K.inr(o.total)}`);
  go('home');
  speak(`${tt('payment')} ${K.inr(o.total)}`, L(), { quiet: true });
}
function wireMenu() {
  $('#mAdd').onclick = () => openDish(null);
  $$('#view [data-item]').forEach((b) => (b.onclick = () => openDish(menuItem(b.dataset.item))));
}
/** Add a dish, or change one's name, price, course or veg mark. */
function openDish(m) {
  sheet(dishSheetHTML(m));
  $('#dishForm').onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    if (!f.reportValidity()) return;
    const name = $('#dName').value.trim(), price = Math.round(Number($('#dPrice').value) * 100) / 100;
    if (!name || !(price >= 0)) return;
    st.menu ||= [];
    const lang = L(), veg = f.elements.dVeg.value !== 'nonveg';
    if (!m) { m = { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: {}, aliases: [], price, course: 'main', tags: [] }; st.menu.push(m); }
    if (itemName(m) !== name) {
      m.name = { ...(m.name && typeof m.name === 'object' ? m.name : {}), [lang]: name };
      if (!m.name.en) m.name.en = hasIndic(name) ? latinName(name) : name;
      m.aliases = [...new Set([...(m.aliases || []), name])];
    }
    m.price = price; m.course = $('#dCourse').value;
    m.tags = [...(m.tags || []).filter((x) => x !== 'veg' && x !== 'nonveg'), veg ? 'veg' : 'nonveg'];
    persist(); fx('ok'); $('#sheet').close(); render();
  };
}

// ---------- typing ----------
function searchCustomers(q) {
  q = q.trim().toLowerCase(); if (!q) return [];
  if (/^\d+$/.test(q)) return st.customers.filter((c) => String(c.no).startsWith(q) || (q.length >= 4 && c.phone?.includes(q))).sort((a, b) => a.no - b.no);
  const lat = hasIndic(q) ? translit(q) : q;
  return st.customers.filter((c) => [c.name, c.nameDev].some((n) => n && n.toLowerCase().includes(q)) || c.name.toLowerCase().replace(/[aeiou]/g, '').includes(lat.replace(/[aeiou]/g, '')) || c.name.toLowerCase().includes(lat));
}
function showResults() {
  const res = searchCustomers($('#q').value).slice(0, 8), box = $('#results');
  box.innerHTML = res.map(faceTile).join('');
  box.hidden = !res.length;
  $$('[data-cust]', box).forEach((b) => (b.onclick = () => { clearSearch(); go('customer', { id: b.dataset.cust }); }));
}
function clearSearch() { $('#q').value = ''; $('#results').hidden = true; $('#q').blur(); }
function submitSearch() {
  const q = $('#q').value.trim(); if (!q) return;
  const first = searchCustomers(q)[0];
  clearSearch(); toggleSearch(false);
  handleText(q, 'type', first);
}
function toggleSearch(open = !$('#searchwrap').classList.contains('open')) {
  $('#searchwrap').classList.toggle('open', open);
  $('#kbBtn').setAttribute('aria-expanded', open);
  if (open) setTimeout(() => $('#q').focus(), 30);
}

// ---------- the one pipeline ----------
export async function handleText(text, via = 'type', searchHit = null, heardAs = null, meta = {}) {
  if (via !== 'ai') lastVia = via;
  if (ob) return obAnswer(text);
  // The language first, so the ticket and the reply below are painted in it. Typed text says nothing about the voice.
  if (via !== 'type' && via !== 'ai') LIVE.finalLang(text, { wordLang: senseDeal(text, st.customers, { uiLang: L() }).lang, aiLang: meta.lang, aiProb: meta.prob, ms: meta.ms });
  const opts = senseOpts({ ...LIVE.hints() });
  LIVE.end(); // the hints are spent on this sentence; the rail empties
  const d = senseDeal(text, st.customers, opts);
  stage.sense = d;
  paintStage(d, heardAs ?? text, 'say');
  bubble(heardAs ?? text, '');
  // A card that is missing a field accepts a bare answer ("120", "Ramesh", "7").
  if (pending?.kind === 'entry') {
    const bare = text.trim();
    const p = parseUtterance(bare, st.customers);
    if (!draft.amount && p.amount != null && !p.customer && p.intent !== 'confirm' && p.intent !== 'cancel') { draft.amount = String(p.amount); return reviewEntry(p.lang); }
    if (!draft.customerId && !draft.newName && p.intent !== 'confirm' && p.intent !== 'cancel') {
      const c = /^\d+$/.test(bare) ? K.byNumber(st.customers, bare) : p.customer && !p.customer.isNew ? cust(p.customer.id) : null;
      if (c) { draft.customerId = c.id; return reviewEntry(p.lang); }
    }
  }
  let cmd = interpret(text, st.customers, opts);
  if (cmd.intent === 'unknown' && meta.english) {
    // The AI listener also hears the sentence in English; the English grammar is the most complete, so a sentence
    // in a language the rules know less well still lands. Replies stay in the language that was spoken.
    const en = interpret(meta.english, st.customers, { ...opts, uiLang: 'en' });
    if (en.intent !== 'unknown') cmd = { ...en, lang: isLang(meta.lang) ? meta.lang : cmd.lang };
  }
  const lang = cmd.lang;
  // A restaurant: dishes, a vague ask ("kuch meetha"), a table, or "bas" for an order being taken go onto the order
  // ("bas" before yes/no, which could read it as "cancel"); khata commands read as usual.
  if (isRestaurant() && !pending) {
    const po = orderOf(text, opts.hints), here = targetOrder();
    const orderish = cmd.intent === 'order' || po.lines.some((l) => menuItem(l.itemId)) || po.vague?.length > 0 || (here && (po.done || po.table != null));
    if (orderish && takeOrder(text, po, heardAs)) return;
  }
  if (cmd.intent === 'confirm') return pending ? confirmPending(lang) : speak(K.notUnderstood(lang), lang);
  if (cmd.intent === 'cancel') return pending ? cancelPending(lang) : null;
  const c = cmd.customer && (cust(cmd.customer.id) || cmd.customer);
  switch (cmd.intent) {
    case 'entry': {
      draft = blankDraft({ type: cmd.type, amount: cmd.amount != null ? String(cmd.amount) : '', items: cmd.items || [], raw: heardAs ?? text, customerId: c?.id || null, newName: !c ? cmd.guessName : null });
      draft.note = (cmd.items || []).map((i) => [i.qty, i.unit && i.unit !== 'pc' ? i.unit : null, i.name].filter((x) => x != null).join(' ')).join(', ');
      draft.cat = categorize({ type: draft.type, items: draft.items, note: draft.note, raw: text });
      pending = { kind: 'entry' };
      return reviewEntry(lang);
    }
    case 'register': {
      draft = { name: cmd.name || '', nameDev: cmd.nameDev, phone: cmd.phone || '', lang: cmd.lang, entry: cmd.entry || null };
      pending = cmd.name ? { kind: 'register' } : null;
      go('register');
      if (!cmd.name) { setTimeout(() => $('#rName')?.focus(), 60); return speak(t('name', lang) + '?', lang); }
      return ask(K.registerQuestion(cmd.nameDev || cmd.name, K.nextNumber(st.customers), lang), lang);
    }
    case 'balance':
      if (c) { go('customer', { id: c.id }); return speak(K.balanceReply(c, bal(c.id), lang), lang); }
      return offerRegister(cmd, lang);
    case 'open':
      if (c) { go('customer', { id: c.id }); return speak(K.openReply(c, bal(c.id), lang), lang); }
      return offerRegister(cmd, lang);
    case 'remind':
      if (c) { go('customer', { id: c.id }); const b = bal(c.id); if (b <= 0) return speak(K.balanceReply(c, b, lang), lang); openReminder(c); return speak(K.remindReply(c, b, lang), lang); }
      return offerRegister(cmd, lang);
    case 'undo': return doUndo(lang);
    case 'period': {
      const r = K.periodRange(cmd.period), tot = K.totals(st.entries, r.from, r.to);
      if (cmd.period === 'today') go('home'); else go('calendar', { m: cmd.period, r: K.dayKey(new Date()), s: K.dayKey(new Date()) });
      return speak(K.periodReply(cmd.period, tot, lang), lang);
    }
    case 'close': { // the day end prints as a receipt; nothing in the ledger changes
      printDayEnd = true; go('dayend', { l: lang }); fx('punch');
      return speak(K.dayEndReply(K.dayEnd(st.customers, st.entries, new Date()), lang), lang);
    }
    case 'calendar': go('calendar', { m: 'month', r: K.dayKey(new Date()) }); return;
    case 'dues': go('customers', { s: 'due' }); return speak(K.duesReply(K.dues(st.customers, st.entries), lang), lang);
    case 'home': go('home'); return;
    case 'help': return speak(K.helpReply(lang), lang);
    case 'notfound': return speak(K.notFoundReply(cmd.no, lang), lang);
    default: {
      if (searchHit) { go('customer', { id: searchHit.id }); return; }
      // Hard sentence: let the on-device model rewrite it into plain command form, then read that.
      if (via !== 'ai' && st.settings.ai && tokenize(text).length >= 2) {
        paintStage({ kind: 'thinking' }, text, 'say'); document.body.dataset.busy = '1';
        const r = await aiRewrite(text, { customers: st.customers }).finally(() => delete document.body.dataset.busy);
        if (r) return handleText(r.phrase, 'ai', null, heardAs ?? text);
      }
      paintStage({ kind: 'unknown' }, heardAs ?? text, 'say');
      if (st.settings.handsFree && via === 'voice') return bubble(null, K.notUnderstood(lang)); // shop chatter: show, don't talk back
      return speak(K.notUnderstood(lang), lang);
    }
  }
}
function offerRegister(cmd, lang) {
  if (cmd.guessName) {
    draft = { name: cmd.guessDev ? latinName(cmd.guessDev) : cmd.guessName, nameDev: cmd.guessDev || null, phone: '', lang };
    pending = { kind: 'register' };
    go('register');
    return ask(K.unknownNameReply(cmd.guessDev || cmd.guessName, K.nextNumber(st.customers), lang), lang);
  }
  return speak(K.askCustomer(lang), lang);
}
function reviewEntry(lang) {
  const d = draft, c = d.customerId && cust(d.customerId);
  d.editing = !(c || d.newName) || !d.amount; // something missing: the full card, where it can be filled by tapping
  go('entry');
  if (!c && !d.newName) return ask(K.askCustomer(lang), lang);
  if (!d.amount) { setTimeout(() => $('#eAmt')?.focus({ preventScroll: true }), 80); return ask(K.askAmount(lang), lang); }
  const who = c || { name: d.newName, nameDev: hasIndic(d.newName) ? d.newName : null, no: K.nextNumber(st.customers) };
  return ask(K.entryQuestion({ type: d.type, amount: Number(d.amount) }, who, !c, lang), lang);
}
function confirmPending(lang) {
  if (pending?.kind === 'entry') return commitEntry(draft, lang);
  if (pending?.kind === 'register') return commitRegister(draft, lang);
}
function cancelPending(lang, quiet = false) {
  pending = null; draft = null; fx('no'); go('home');
  if (!quiet) speak(K.cancelledReply(lang), lang); else toast(K.cancelledReply(lang));
}
function flash() { requestAnimationFrame(() => $('#custBal')?.classList.add('just')); }
/** The saved ticket gets punched twice and torn off the machine, over whatever screen comes next. */
function printTicket(o) {
  const host = document.createElement('div');
  host.className = 'printwrap'; host.innerHTML = printedHTML(o);
  document.body.append(host);
  const done = () => host.remove();
  host.addEventListener('animationend', (e) => { if (e.animationName === 'tear' || e.animationName === 'fade-out') done(); });
  setTimeout(done, 2000);
}
function commitEntry(d, lang) {
  const amount = Number(d.amount);
  let c = d.customerId && cust(d.customerId);
  if (!c && !d.newName) return ask(K.askCustomer(lang), lang);
  if (!(amount > 0)) return ask(K.askAmount(lang), lang);
  const undo = { entryIds: [], customerId: null };
  if (!c) {
    const dev = hasIndic(d.newName);
    try { c = K.makeCustomer({ name: dev ? latinName(d.newName) : d.newName, nameDev: dev ? d.newName : null, lang }, st.customers); }
    catch (e) { return toast(e.message); }
    st.customers.push(c); undo.customerId = c.id;
  }
  const e = K.makeEntry({ type: d.type, amount, items: d.items || [], raw: d.raw || '', note: d.note || '' }, c.id);
  e.cat = d.catManual ? d.cat : e.cat;
  st.entries.push(e); undo.entryIds.push(e.id); undoStack.push(undo); persist();
  pending = null; draft = null; fx('ok');
  printTicket({ entry: e, customer: c });
  go('customer', { id: c.id }); flash();
  return speak(K.savedReply(e, c, lang) + ' ' + K.nowDueReply(bal(c.id), lang), lang);
}
async function commitRegister(d, lang) {
  if (!d.name && !d.nameDev) { $('#rName')?.focus(); return speak(t('name', lang) + '?', lang); }
  let c;
  try { c = K.makeCustomer({ name: d.name || d.nameDev, nameDev: d.nameDev, phone: d.phone, lang: d.lang || lang }, st.customers); } catch (e) { return toast(e.message); }
  st.customers.push(c);
  const undo = { entryIds: [], customerId: c.id };
  let extra = '';
  if (d.entry) { const e = K.makeEntry(d.entry, c.id); st.entries.push(e); undo.entryIds.push(e.id); extra = ' ' + K.savedReply(e, c, lang); }
  undoStack.push(undo); persist();
  pending = null; draft = null; fx('ok');
  if (d.photo) { try { await setPhoto(c.id, d.photo); } catch { /* the customer is saved; the photo can be added later */ } URL.revokeObjectURL(d.photoURL); }
  printTicket({ registered: c });
  go('customer', { id: c.id });
  return speak(K.registeredReply(c, lang) + extra, lang);
}
function doUndo(lang) {
  const u = undoStack.pop() || lastEntryUndo();
  if (!u) return speak(K.undoReply(false, lang), lang);
  st.entries = st.entries.filter((e) => !u.entryIds.includes(e.id));
  if (u.customerId) { st.customers = st.customers.filter((c) => c.id !== u.customerId); removePhoto(u.customerId); }
  if (u.orderId) { const o = O.orderById(st, u.orderId); if (o) Object.assign(o, { status: 'open', customerId: null, entryId: undefined }); } // back to an open order
  persist(); render(); toast(tt('undo'));
  return speak(K.undoReply(true, lang), lang);
}
function lastEntryUndo() { // after a reload the stack is empty: undo the newest non-seed entry made today
  const e = [...st.entries].filter((x) => !x.id.startsWith('seed') && K.dayKey(x.at) === K.dayKey(new Date())).sort((a, b) => b.at.localeCompare(a.at))[0];
  return e ? { entryIds: [e.id], customerId: null, orderId: e.orderId } : null;
}

// ---------- sheets ----------
function sheet(html) {
  const d = $('#sheet'); $('#sheetBody').innerHTML = html;
  $('.sheet-h', d)?.setAttribute('tabindex', '-1'); $('.sheet-h', d)?.setAttribute('autofocus', '');
  $$('[data-close]', d).forEach((b) => (b.onclick = () => d.close()));
  if (!d.open) d.showModal();
}
/** A yes/no question in the sheet. yes() runs only on the dangerous button. */
function confirmSheet(q, yesLabel, yes, ic) {
  sheet(confirmHTML(q, yesLabel, ic));
  $('#cfYes').onclick = () => { $('#sheet').close(); yes(); };
}
const shopLabel = () => st.settings.shop || st.settings.owner || 'BolKhata';
function openReminder(c) {
  if (!c) return;
  const b = bal(c.id), shop = shopLabel(), vpa = st.settings.vpa;
  const link = vpa ? K.upiLink({ vpa, payee: shop, amount: Math.max(b, 0) }) : '';
  const text = K.reminderText(c, b, shop, link, { owner: st.settings.owner, phone: st.settings.phone });
  // With the server's WhatsApp the template goes out from there; the wa.me link below stays as the fallback.
  const api = WA.configured() && WA.hasPhone(c) ? waSendHTML(WA.reminderMessage(c, b, WA.shopOf(st.settings)), 'waSend', { link: false, fallback: '#remWa', customer: c }) : '';
  sheet(`<h2 class="sheet-h">${icon('bell')}${esc(nameOf(c))}</h2>
    <div class="balbig out"><span class="bl">${tt('balance')}</span><b>${K.inr(b)}</b>${cashHTML(b)}</div>
    <p class="msg" id="remText">${esc(text)}</p>${link ? `<p class="note wrap">UPI: <code id="upiLink">${esc(link)}</code></p>` : ''}${api}
    <div class="btns two"><a class="btn wa" id="remWa" href="${esc(K.whatsappLink(c.phone, text))}" target="_blank" rel="noopener">${icon('message-circle')}<span>${tt('whatsapp')}</span></a>
    <button class="btn ink" id="remShare">${icon('share-2')}<span>${tt('share')}</span></button>
    <a class="btn quiet" href="sms:${esc(c.phone || '')}?body=${encodeURIComponent(text)}">${icon('send')}<span>${tt('sms')}</span></a>
    <button class="btn quiet" id="remCopy">${icon('copy')}<span>${tt('copy')}</span></button>
    <button class="btn quiet" id="remPlay">${icon('volume-2')}<span>${tt('play')}</span></button>
    <button class="btn quiet" data-close>${icon('x')}<span>${tt('close')}</span></button></div>`);
  $('#remCopy').onclick = async () => { try { await navigator.clipboard.writeText(text); } catch { /* insecure context */ } toast(tt('copied')); };
  $('#remPlay').onclick = () => speak(text, c.lang || 'hi');
  $('#remShare').onclick = async () => { if ((await OD.shareText({ text })) === 'unsupported') $('#remWa').click(); };
  wireWa($('#sheet'));
}
/**
 * Send on WhatsApp (views.waSendHTML): the server sends the template and the status line says how it went. Offline the
 * button opens the wa.me link instead; after a failure that link is still there. One Idempotency-Key per screen, so a
 * second tap gets the first answer instead of sending a second message.
 */
function wireWa(root) {
  $$('[data-wa-consent]', root).forEach((box) => (box.onchange = () => {
    const c = cust(box.dataset.waConsent); if (!c || !box.checked) return;
    c.waOk = true; c.waOkAt = new Date().toISOString(); persist();
    const sheetOpen = $('#sheet')?.open; if (sheetOpen && $('#remText')) openReminder(c); else render();
  }));
  $$('.wa-send[data-wa]', root).forEach((row) => {
    const btn = $('[data-wa-send]', row), state = $('[data-wa-state]', row);
    let msg; try { msg = JSON.parse(row.dataset.wa); } catch { return; }
    if (!btn || !state) return;
    const key = WA.newKey();
    const fallback = () => ($('[data-wa-link]', row) || (row.dataset.waFallback ? $(row.dataset.waFallback) : null))?.click();
    btn.onclick = async () => {
      if (!WA.canSend()) return fallback();
      btn.disabled = true; state.textContent = tt('waSending');
      const r = await WA.sendTemplate(msg, { key });
      state.textContent = tt(r.ok ? 'waSent' : r.error === 'opted-out' ? 'waStopped' : 'waFailed');
      btn.disabled = r.ok;
      fx(r.ok ? 'ok' : 'no');
    };
  });
}

/** The day-end receipt: share it as plain text (the phone's share sheet, else WhatsApp) or hear it again. */
function wireDayEnd(r) {
  const lang = LANGS[r.a] ? r.a : L();
  const s = K.dayEnd(st.customers, st.entries, new Date());
  $('#deShare').onclick = async () => { if ((await OD.shareText({ text: K.dayEndText(s, shopLabel(), lang) })) === 'unsupported') $('#deWa').click(); };
  $('#dePlay').onclick = () => speak(K.dayEndReply(s, lang), lang);
}

const untouchedDemo = () => st.customers.every((c) => SEED_IDS.has(c.id)) && st.entries.every((e) => e.id.startsWith('seed')) && !(st.orders || []).length;
/** True when the book holds something the owner wrote (not only demo data). */
const hasRealData = () => !untouchedDemo() && (st.entries.some((e) => !String(e.id).startsWith('seed')) || (st.orders || []).length > 0 || st.customers.some((c) => !SEED_IDS.has(c.id)));
const STATUS = { available: 'sAvailable', downloadable: 'sNotYet', downloading: 'sDownloading', unavailable: 'sUnavailable', unsupported: 'sUnsupported' };
function openSettings() {
  const s = st.settings, keyState = V.caps().cfg.wispr ? 'WISPR_API_KEY' : STT.browserKey() ? tt('sAvailable') : tt('keyNotSet');
  sheet(settingsHTML({ keyState, aiListen: !!V.caps().cfg.ai, voiceMode: V.voiceMode(), keySaved: !!STT.browserKey() }));
  paintStatuses(); paintVoiceNow();
  $$('input[name=vm]').forEach((x) => (x.onchange = () => { V.setVoiceMode(x.value); persist(); paintVoiceNow(); }));
  $$('#sheet [data-say]').forEach((b) => (b.onclick = () => { $('#sheet').close(); V.stream(b.dataset.say); }));
  $$('input[name=biz]').forEach((x) => (x.onchange = () => setBusiness(x.value)));
  $('#sDefLang').onchange = () => { s.defaultLang = $('#sDefLang').value; persist(); };
  $('#sLocalGet').onclick = async () => { $('#sLocal').textContent = tt('sDownloading'); const ok = await OD.installLocalSpeech(STT_TAG[L()]); await V.refreshCaps(); if (!ok) toast(tt('sUnavailable')); paintStatuses(); };
  $('#sAIGet').onclick = async () => {
    $('#sAI').textContent = tt('sDownloading');
    try { await aiPrepare((p) => ($('#sAI').textContent = `${tt('sDownloading')} ${Math.round((p || 0) * 100)}%`)); } catch { toast(tt('sUnavailable')); }
    paintStatuses();
  };
  const keep = () => {
    s.shop = $('#sShop').value.trim(); s.owner = $('#sOwner').value.trim(); s.vpa = $('#sVpa').value.trim(); s.phone = $('#sPhone').value.replace(/[^\d+ ]/g, '').trim();
    s.stt = $$('input[name=stt]').find((x) => x.checked)?.value || 'auto';
    s.speak = $('#sSpeak').checked; s.sound = $('#sSound').checked; s.autoListen = $('#sAuto').checked; s.handsFree = $('#sHands').checked;
    s.touchSpeak = $('#sTouch').checked; s.awake = $('#sAwake').checked; s.ai = $('#sAI2').checked;
    s.defaultLang = $('#sDefLang').value;
    V.setVoiceMode($$('input[name=vm]').find((x) => x.checked)?.value || 'auto');
    const k = $('#sKey').value.trim(); if (k) STT.setBrowserKey(k);
    soundOn(s.sound !== false); persist(); OD.keepAwake(s.awake);
  };
  $('#sDone').onclick = () => { keep(); $('#sheet').close(); paintChrome(); render(); };
  $('#sSetup').onclick = () => { keep(); $('#sheet').close(); startOnboarding(); };
  $('#sKeyClear').onclick = () => { STT.setBrowserKey(''); $('#sKeyState').textContent = tt('keyNotSet'); };
  const demoBtn = (kind) => () => { keep(); if (hasRealData()) confirmSheet(tt('loadDemoQ'), tt(kind === 'restaurant' ? 'demoRestaurant' : 'demoKirana'), () => loadDemo(kind), kind === 'restaurant' ? 'utensils' : 'store'); else { $('#sheet').close(); loadDemo(kind); } };
  $('#sDemoK').onclick = demoBtn('kirana');
  $('#sDemoR').onclick = demoBtn('restaurant');
  $('#sFresh').onclick = () => { keep(); confirmSheet(tt('startFreshQ'), tt('eraseAll'), startFresh); };
  $('#sExport').onclick = async () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(backupBlob(await exportPhotos()));
    a.download = `bolkhata-backup-${K.dayKey(new Date())}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  $('#sImport').onchange = async (ev) => {
    const f = ev.target.files?.[0]; if (!f) return;
    try {
      const { state, photos } = parseBackup(JSON.parse(await f.text()));
      replace(state); undoStack.length = 0; await importPhotos(photos);
      $('#sheet').close(); paintChrome(); go('home'); toast(tt('restored'));
    } catch { toast(tt('badBackup'), 4000); }
  };
  $('#sDemo').onclick = () => { $('#sheet').close(); runDemo(); };
}
/** Kirana or restaurant. A restaurant with no menu yet starts from the demo menu, which the owner then edits. */
function setBusiness(kind) {
  st.settings.business = kind === 'restaurant' ? 'restaurant' : 'kirana';
  if (st.settings.business === 'restaurant' && !(st.menu || []).length) st.menu = structuredClone(DEMO_MENU);
  st.orders ||= [];
  persist(); paintChrome();
}
/** Replaces the book with a demo shop or restaurant; the owner's voice and language settings stay. */
async function loadDemo(kind) {
  V.stopListening();
  const d = demoState(kind === 'restaurant' ? 'restaurant' : 'kirana', Date.now());
  const keepS = st.settings, ds = d.settings || {};
  replace({ ...d, menu: d.menu || [], orders: d.orders || [],
    settings: { ...keepS, business: ds.business || kind, shop: ds.shop ?? keepS.shop, owner: ds.owner ?? keepS.owner, vpa: ds.vpa ?? keepS.vpa, phone: ds.phone ?? keepS.phone,
      defaultLang: isLang(keepS.defaultLang) ? keepS.defaultLang : L(), onboarded: true } });
  undoStack.length = 0; capture = null; closedOrder = null; vague = [];
  await importPhotos({});
  if (ob) closeOnboarding();
  if ($('#sheet').open) $('#sheet').close();
  paintChrome(); go('home');
}
/** Erases everything (customers, entries, orders, menu, photos, the shop's details) and opens the setup again. */
async function startFresh() {
  V.stopListening();
  const lang = L();
  replace({ v: st.v || 2, customers: [], entries: [], menu: [], orders: [], settings: { ...K.DEFAULT_SETTINGS, shop: '', vpa: '', lang, defaultLang: lang, business: 'kirana', onboarded: false } });
  undoStack.length = 0; capture = null; closedOrder = null; vague = [];
  await importPhotos({});
  if ($('#sheet').open) $('#sheet').close();
  paintChrome(); go('home');
  startOnboarding();
}
/** Under the talk-back choice: what the next reply will use, and a hint when no natural voice exists. */
function paintVoiceNow() {
  const el = $('#sVoiceNow'); if (!el) return;
  const v = V.voiceStatus(L());
  const what = tt({ ai: 'vmAI', device: 'vmDevice', text: 'vmText' }[v.effective] || 'vmText');
  el.textContent = `${tt('vmUsing')}: ${what}${v.effective === 'device' && v.deviceVoice ? ` (${v.deviceVoice})` : ''}` + (v.effective === 'text' && v.mode !== 'text' ? ` · ${tt('noGoodVoice')}` : '');
}
async function paintStatuses() {
  const show = (id, btn, s) => { const el = $(id); if (!el) return; el.textContent = tt(STATUS[s] || 'sUnsupported'); el.dataset.state = s; $(btn).hidden = s !== 'downloadable'; };
  show('#sLocal', '#sLocalGet', V.caps().localState);
  show('#sAI', '#sAIGet', await aiStatus());
}

// ---------- onboarding: the app asks for the shop's details by talking ----------
function paintOnboard() {
  $('#obCue').textContent = tt('tapSpeak'); $('#obSkipT').textContent = tt('skip');
  $('#obArt').innerHTML = tapArt(); $('#onboard .skip-ic').innerHTML = icon('chevron-right') + icon('chevron-right');
  $('#obKb').innerHTML = icon('keyboard'); $('#obKb').setAttribute('aria-label', tt('typeAnswer'));
  $('#obIn').setAttribute('aria-label', tt('typeAnswer')); $('#obIn').placeholder = tt('typeAnswer');
  $('#obGo').innerHTML = icon('arrow-right'); $('#obGo').setAttribute('aria-label', tt('typeAnswer'));
  $('#obStopIc').innerHTML = icon('square'); $('#obStopT').textContent = tt('tapStop');
  $('#obFresh').innerHTML = `${icon('mic')}<span>${tt('startFresh')}</span>`;
  $('#obDemoK').innerHTML = `${icon('store')}<span>${tt('demoKirana')}</span>`;
  $('#obDemoR').innerHTML = `${icon('utensils')}<span>${tt('demoRestaurant')}</span>`;
  $('#obPunch').setAttribute('aria-label', $('#obShow').textContent || tt('tapSpeak'));
}
let obMorph = null;
function startOnboarding() {
  ob = { profile: { lang: L() }, step: null };
  const d = $('#onboard');
  d.dataset.phase = 'hello';
  for (const id of ['#obShow', '#obHeard', '#obReply']) $(id).textContent = '';
  paintOnboard();
  mountGreeting(null);
  if (!d.open) d.showModal();
  d.focus(); // the dialog itself, so no control starts with a focus ring; Space still punches
  try { obMorph = mountMorph($('#obGreet'), { phrases: greetings() }); } catch (e) { console.warn('morph', e); $('#obGreet').textContent = greetings()[0]?.text || ''; }
}
function obTap() {
  SND.unlock();
  if (!ob) return;
  if (ob.step == null) { fx('punch'); return obAsk(); }
  if (V.isListening()) { fx('tick'); V.stopListening(); return; }
  fx('punch'); V.listen();
}
/** "Start fresh" on the first screen: an empty book (asking first when it holds real entries), then the setup. */
function obFresh() {
  if (!ob) return;
  const go2 = () => {
    for (const c of st.customers) removePhoto(c.id);
    st.customers = []; st.entries = []; st.orders = []; undoStack.length = 0; persist();
    fx('punch'); obAsk();
  };
  if (hasRealData()) confirmSheet(tt('startFreshQ'), tt('eraseAll'), go2); else go2();
}
async function obAsk() {
  if (!ob) return;
  const lang = ob.profile.lang || L();
  let q;
  try { q = question(ob.profile, lang); } catch (e) { console.warn('onboard', e); q = null; }
  if (!q || !q.step || q.step === 'done') return finishOnboarding(false, q);
  ob.step = q.step;
  $('#onboard').dataset.phase = 'ask'; $('#onboard').dataset.step = q.step;
  $('#obShow').textContent = q.show || q.say || '';
  $('#obHeard').textContent = '';
  $('#obPunch').setAttribute('aria-label', $('#obShow').textContent);
  await speak(q.say || q.show || '', lang, { quiet: true });
  if (ob?.step === q.step && !V.isListening() && STT.browserSupported()) V.listen();
}
async function obAnswer(text) {
  if (!ob) return;
  if (ob.step == null) return obAsk();
  const lang = ob.profile.lang || L(), step = ob.step;
  $('#obHeard').textContent = text;
  let r;
  try { r = answer(ob.profile, step, text, lang); } catch (e) { console.warn('onboard', e); r = null; }
  if (!ob) return;
  ob.profile = { ...ob.profile, ...(r?.profile || {}) };
  if (ob.profile.lang && LANGS[ob.profile.lang] && ob.profile.lang !== st.settings.lang) { st.settings.lang = ob.profile.lang; paintChrome(); paintOnboard(); }
  $('#obReply').textContent = r?.reply || '';
  if (r?.reply) await speak(r.reply, ob.profile.lang || lang, { quiet: true });
  if (ob) return obAsk();
}
function closeOnboarding() {
  ob = null; V.stopListening();
  try { obMorph?.stop(); } catch { /* already stopped */ }
  obMorph = null;
  const d = $('#onboard'); delete d.dataset.step; if (d.open) d.close();
}
/** Saves the profile into settings and lands on home. done: the last question() result, whose summary is spoken there. */
function finishOnboarding(skipped, done = null) {
  const p = ob?.profile || {}, s = st.settings, D = K.DEFAULT_SETTINGS;
  s.shop = p.shop || (s.shop === D.shop ? '' : s.shop || '');
  s.owner = p.owner || s.owner || '';
  s.vpa = p.vpa || (s.vpa === D.vpa ? '' : s.vpa || '');
  s.phone = p.phone || s.phone || '';
  if (p.lang && LANGS[p.lang]) s.lang = p.lang;
  // The language the owner set up in is the one the app falls back to when it is not sure what is being spoken.
  s.defaultLang = isLang(p.lang) ? p.lang : isLang(s.defaultLang) ? s.defaultLang : s.lang;
  s.onboarded = true;
  // A first run starts a real shop: the demo customers go, unless the owner has already written real entries.
  if (untouchedDemo() && st.customers.length) { for (const c of st.customers) removePhoto(c.id); st.customers = []; st.entries = []; undoStack.length = 0; }
  persist();
  closeOnboarding();
  paintChrome(); go('home');
  if (!skipped) speak(done?.say || done?.show || tt('ready'));
}

// ---------- demo: a scripted pitch that plays on a copy of the data ----------
export const DEMO = {
  hi: ['Ramesh bhau, do kilo chawal, ek sau bees, udhaar mein likh do', 'haan', 'Imran ne paanch sau jama kiye', 'haan', 'naya grahak Suresh Pawar', 'haan',
    'Suresh ko pachaas rupaye ka doodh udhaar', 'haan', 'sabka kitna baaki hai', 'Ramesh ko yaad dilao'],
  mr: ['रमेशला दोन किलो तांदूळ एकशे वीस रुपये उधार', 'हो', 'इमरानने पाचशे रुपये भरले', 'हो', 'नवीन ग्राहक सुरेश पवार', 'हो',
    'सुरेशला पन्नास रुपयांचे दूध उधार', 'हो', 'सगळ्यांचे किती बाकी', 'रमेशला आठवण करा'],
  en: ['Ramesh 2 kg rice 120 credit', 'yes', 'Imran paid 500', 'yes', 'new customer Suresh Pawar', 'yes', 'Suresh 50 rupees milk credit', 'yes', 'total balance', 'remind Ramesh'],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function runDemo({ speed = 1 } = {}) {
  if (demo) { demo.stop = true; return; }
  V.stopListening();
  demo = { snapshot: structuredClone(st), undo: [...undoStack], stop: false };
  freeze(true); document.body.dataset.demo = '1'; $('#demoBar').hidden = false;
  // A real shop starts empty; the pitch needs its customers, so it plays on the kirana demo ledger.
  if (!st.customers.some((c) => SEED_IDS.has(c.id)) || isRestaurant()) replace({ ...K.freshState(), settings: { ...st.settings, business: 'kirana' } }, { persist: false });
  go('home');
  try {
    for (const line of DEMO[L()] || DEMO.hi) {
      if (demo.stop) break;
      await sleep(700 / speed);
      await V.stream(line, { wordMs: 300 / speed });
      await sleep(900 / speed);
    }
    if (!demo.stop) await sleep(2200 / speed);
  } finally {
    if ($('#sheet').open) $('#sheet').close();
    replace(demo.snapshot, { persist: false }); undoStack.length = 0; undoStack.push(...demo.undo);
    freeze(false); demo = null; pending = null; draft = null;
    delete document.body.dataset.demo; $('#demoBar').hidden = true; stageShow(false);
    paintChrome(); go('home');
  }
}

// ---------- chrome ----------
/** Starts listening, or stops when already listening. The big button, the dock mic and Space all come here. */
function tapMic() {
  SND.unlock();
  if (V.isListening()) { fx('tick'); V.stopListening(); return; }
  fx('punch'); OD.keepAwake(st.settings.awake); stage.sense = null; V.listen();
}
function paintMic(live) {
  document.body.dataset.mic = live ? 'live' : '';
  for (const m of [$('#mic'), $('#punch'), $('#obPunch')]) if (m) { m.classList.toggle('live', live); m.setAttribute('aria-pressed', live); }
  $('#mic').classList.toggle('hf', !!st.settings.handsFree);
  $('#mic').setAttribute('aria-label', live ? tt('tapStop') : tt('speak'));
  $('#punch')?.setAttribute('aria-label', live ? tt('tapStop') : tt('tapSpeak'));
}
function setMic(state) {
  paintMic(state === 'live');
  if (state !== 'live' && $('#stage').dataset.mode === 'live') { $('#stage').dataset.mode = 'say'; bubble(null, null); }
}
/** Every language in its own script; one tap switches the whole app (screens, replies, the listening language). */
function openLangPicker() {
  sheet(`<h2 class="sheet-h">${icon('languages')}${tt('language')}</h2>
    <div class="langgrid">${LANG_LIST.map((l) => `<button data-lang="${l.code}" lang="${l.code}" aria-pressed="${l.code === L()}"><b>${esc(l.name)}</b>${l.code === 'en' ? '' : `<span lang="en">${esc(l.english)}</span>`}</button>`).join('')}</div>
    <button class="btn quiet" data-close>${icon('x')}<span>${tt('close')}</span></button>`);
  $$('#sheet [data-lang]').forEach((b) => (b.onclick = () => { $('#sheet').close(); LIVE.forget(); setLang(b.dataset.lang); }));
}
/** Switches the app's language. The day-end receipt follows it. Returns true when it changed. */
function setLang(code) {
  if (!isLang(code) || code === L()) return false;
  st.settings.lang = code; persist();
  if (route().name === 'dayend' && route().a) history.replaceState(null, '', '#/dayend');
  paintChrome(); render(); V.refreshCaps();
  return true;
}
function paintChrome() {
  document.documentElement.lang = L();
  $('#shopName').textContent = shopLabel();
  $('#brand').setAttribute('aria-label', `${tt('home')} · ${shopLabel()}`);
  const cur = LANG[L()] || LANG.hi;
  $('#langs').innerHTML = `<button id="langBtn" lang="${cur.code}" aria-haspopup="dialog">${icon('languages')}<span>${esc(cur.short)}</span></button><span class="langnote" id="langNote" aria-live="polite"></span>`;
  $('#langBtn').setAttribute('aria-label', `${tt('language')}: ${cur.name}`);
  $('#langBtn').onclick = openLangPicker;
  $('#setBtn').innerHTML = icon('settings'); $('#kbBtn').innerHTML = icon('keyboard'); $('#sIc').innerHTML = icon('search'); $('#qGo').innerHTML = icon('arrow-right');
  $('#demoStop').innerHTML = icon('circle-stop') + `<span>${tt('stop')}</span>`; $('#demoText').textContent = tt('demoOn');
  $('#kbBtn').setAttribute('aria-label', tt('type')); $('#setBtn').setAttribute('aria-label', tt('settings'));
  $('#dock').setAttribute('aria-label', tt('home'));
  $('#q').placeholder = tt('search'); $('#q').setAttribute('aria-label', tt('type')); $('#qGo').setAttribute('aria-label', tt('type'));
  $('#rail').setAttribute('aria-label', tt('tapHelp'));
  // A restaurant keeps its menu one tap away; a kirana its calendar.
  const nav2 = $('#nav2'), menuNav = isRestaurant();
  nav2.dataset.go = menuNav ? 'menu' : 'calendar';
  nav2.querySelector('.ni').dataset.ic = menuNav ? 'book-open' : 'calendar-days';
  nav2.querySelector('[data-t]').dataset.t = menuNav ? 'menu' : 'calendar';
  $$('[data-t]').forEach((el) => (el.textContent = tt(el.dataset.t)));
  $$('[data-ic]').forEach((el) => (el.innerHTML = icon(el.dataset.ic)));
  document.body.dataset.biz = menuNav ? 'restaurant' : 'kirana';
  paintMic(V.isListening());
}

function init() {
  // Settings written before v6: the language the owner has been using is their default; the book has no menu or orders.
  if (!isLang(st.settings.defaultLang) && st.settings.onboarded) st.settings.defaultLang = st.settings.lang || 'hi';
  st.menu ||= []; st.orders ||= [];
  LIVE.init({ setLang, restartIn: (l) => V.restartIn(l), listening: () => V.isListening(), onPin: () => { fx('tick'); if (V.isListening()) paintLive(stage.text); } });
  V.initVoice({
    onInterim,
    onFinal: (text, via, heard) => {
      if (early) early.final = true;
      handleText(text, via, null, null, heard ? { lang: heard.lang, prob: heard.prob, english: heard.english, ms: heard.ms } : {});
    },
    onVoiceStatus: () => paintVoiceNow(),
    onLangHeard: (h) => { if (!ob) LIVE.langHeard(h); },
    onState: (s) => {
      if (s === 'live') { stage.sense = null; stage.row = ''; stage.text = ''; early = null; if (!ob) LIVE.begin(); }
      setMic(s);
      if (s !== 'live' && early) { const e = early; early = null; if (!e.final && !ob) handleText(e.text, 'voice'); }
    },
    onSpeak: (text) => { if (!ob) bubble(null, text); },
    onError: (e) => {
      if (e === 'nomic') { toast(tt('noMic'), 4500); if (ob) { $('#obType').hidden = false; $('#obIn').focus(); } else toggleSearch(true); return; }
      if (e === 'nokey') return toast(`${tt('keyNotSet')} · ${tt('fallback')}`);
      if (e === 'nolocal') return toast(`${tt('localSpeech')}: ${tt('sUnavailable')}`);
      toast(String(e), 3500);
    },
  });
  soundOn(st.settings.sound !== false);
  paintChrome();
  $('#brand').onclick = () => go('home');
  $('#setBtn').onclick = openSettings;
  $('#kbBtn').onclick = () => toggleSearch();
  // The stage: a chip pins a hint (listening goes on); the live ticket is taken as it is; elsewhere stops listening.
  $('#stage').onclick = (e) => {
    const chip = e.target.closest('.hint');
    if (chip) { e.stopPropagation(); LIVE.toggle(chip.dataset.hint); return; }
    if (V.isListening()) return e.target.closest('.paper') ? acceptEarly() : tapMic();
    stageShow(false);
  };
  $('#stage').onkeydown = (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.paper[role=button]')) { e.preventDefault(); acceptEarly(); } };
  $('#demoStop').onclick = () => { if (demo) demo.stop = true; V.stopListening(); };
  $$('.dock .nav').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  $('#mic').onclick = tapMic;
  $('#q').addEventListener('input', showResults);
  $('#q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submitSearch(); } if (e.key === 'Escape') { clearSearch(); toggleSearch(false); } });
  $('#qGo').onclick = submitSearch;
  // onboarding controls
  const obd = $('#onboard');
  obd.addEventListener('cancel', (e) => e.preventDefault()); // Escape must not skip the setup by accident
  $('#obPunch').onclick = obTap;
  $('#obSkip').onclick = () => finishOnboarding(true);
  $('#obFresh').onclick = obFresh;
  $('#obDemoK').onclick = () => loadDemo('kirana');
  $('#obDemoR').onclick = () => loadDemo('restaurant');
  $('#obKb').onclick = () => { const f = $('#obType'); f.hidden = !f.hidden; $('#obKb').setAttribute('aria-expanded', !f.hidden); if (!f.hidden) $('#obIn').focus(); };
  $('#obType').onsubmit = (e) => { e.preventDefault(); const v = $('#obIn').value.trim(); if (!v || !ob) return; $('#obIn').value = ''; obAnswer(v); };
  document.addEventListener('click', (e) => { if (!e.target.closest('.searchwrap')) $('#results').hidden = true; });
  // Read aloud on touch: anything with data-speak says what it is before it acts.
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-speak]');
    if (el && st.settings.touchSpeak && !demo) speak(el.dataset.speak, L(), { quiet: true });
  }, true);
  document.addEventListener('pointerdown', () => SND.unlock(), { once: true, capture: true });
  document.addEventListener('pointerdown', () => (lastInput = 'pointer'), true);
  document.addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey) lastInput = 'key'; }, true);
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !e.target.closest('input,textarea,select,button,summary,a,label,[contenteditable],[role=button]')) {
      if (obd.open) { e.preventDefault(); obTap(); } else if (!e.target.closest('dialog')) { e.preventDefault(); tapMic(); }
    }
    if (e.key === 'Escape' && document.body.dataset.view === 'check' && !$('#sheet').open && !obd.open) cancelPending(L(), true);
  });
  render();
  loadPhotos().then((n) => n && render());
  if (needsOnboarding(st.settings)) startOnboarding();
  V.refreshCaps().then(() => {
    if (WA.useConfig(V.caps().cfg)) render(); // the server can send WhatsApp: the send buttons appear
    // Open the app and start talking: when the mic is already allowed, listen right away.
    if (!ob && st.settings.autoListen && navigator.permissions?.query && !navigator.webdriver)
      navigator.permissions.query({ name: 'microphone' }).then((p) => { if (p.state === 'granted' && STT.browserSupported() && !ob) V.listen(); }).catch(() => {});
  });
  if ('speechSynthesis' in window) speechSynthesis.getVoices();
  if (st.settings.awake) { OD.keepAwake(true); document.addEventListener('pointerdown', () => OD.keepAwake(st.settings.awake), { once: true }); }
  OD.persistStorage();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
init();

// Test and demo hook: sends text through the same pipeline as the mic.
window.bolkhata = {
  hear: (txt, meta) => handleText(txt, 'sim', null, null, meta || {}),
  stream: (txt, wordMs = 60) => V.stream(txt, { wordMs }),
  sense: () => stage.sense,
  demo: (o) => runDemo(o),
  state: () => st, go, lang: (code) => { LIVE.forget(); return setLang(code); },
  interpret: (x) => interpret(x, st.customers, senseOpts()),
  voice: () => ({ listening: V.isListening(), provider: V.providerId(), local: V.local() }),
  onboarding: () => (ob ? { step: ob.step, profile: { ...ob.profile } } : null),
  /** What voice.js would report from api/lang while a sentence is spoken. */
  langHeard: (h) => LIVE.langHeard(h),
  hints: () => ({ ...LIVE.hints() }),
  evidence: () => LIVE._evidence(),
  loadDemo: (kind) => loadDemo(kind),
  startOnboarding: () => startOnboarding(),
  /** Shows one onboarding step's question (for layout checks), without speaking or listening. */
  obPreview: (step, { reply = '', heard = '' } = {}) => {
    if (!ob) startOnboarding();
    paintOnboard();
    const answered = ['lang', 'shop', 'owner', 'upi'].slice(0, Math.max(0, ['lang', 'shop', 'owner', 'upi'].indexOf(step)));
    const q = question({ lang: L(), answered }, L());
    ob.step = q.step; $('#onboard').dataset.phase = step === 'hello' ? 'hello' : 'ask'; $('#onboard').dataset.step = q.step;
    $('#obShow').textContent = step === 'hello' ? '' : q.show || q.say || '';
    $('#obReply').textContent = reply; $('#obHeard').textContent = heard;
    return q.step;
  },
};
