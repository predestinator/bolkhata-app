// BolKhata app: routing, screens, the one text pipeline, commits, sheets, onboarding, demo.
// Home is two halves (docs/CONTRACTS-v7.md, paced by docs/CONTRACTS-v8.md, split.js): on top, from the first words, what
// is being understood and the options to pick from, or the answer to a question; below, calm while the owner speaks, then
// the one action card once the sentence is final and read (rules first, then the server's reading when the rules are
// unsure: parse.js). The app listens all the time on home (voice.js startContinuous). The card waits: "haan / theek hai /
// likh do" or a tap saves, "nahi / galat" or the x clears, "undo" right after takes it back. A new deal while a card waits
// keeps the older card above as "waiting". Settings > Save by itself brings back a 6-second ring. The end of a sentence
// adapts to what was heard so far (voice.js setEndHint); the app never talks over the owner and asks after a short beat.
// Every input ends in handleText(): the voice, the scripted demo, the keyboard and the test hook. A restaurant takes
// spoken orders onto an order ticket (orders.js) that stays open until "bas", is paid in cash or UPI, or goes on a khata.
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
import { needsOnboarding, answer, voiceQuestion, langGuess, heardValue, redoLine, isSkip } from './onboard.js';
import { parseAI } from './parse.js';
import { aiStatus, aiPrepare, aiRewrite } from './ai.js';
import { ask as askAI } from './ask.js';
import { loadPhotos, setPhoto, removePhoto, shrink, exportPhotos, importPhotos } from './photos.js';
import { parseOrder, suggestFromMenu, DEMO_MENU } from './menu.js';
import { demoState } from './demo.js';
import * as LIVE from './live.js';
import * as BOARD from './board.js';
import * as SPLIT from './split.js';
import * as O from './orders.js';
import { sceneHTML, kindHTML } from './stage.js';
import { viewHome, viewCustomers, viewCustomer, viewCalendar, viewEntry, viewRegister, viewDayEnd, printedHTML, pickerHTML, todayHTML, ordersListHTML,
  cardHTML, regCardHTML, orderCardHTML, answerHTML, viewMenu, viewOrder, menuPickHTML, dishSheetHTML, tableSheetHTML, confirmHTML, settingsHTML, waSendHTML, waitHTML } from './views.js';
import * as WA from './whatsapp.js';
import { $, $$, esc, L, tt, cust, bal, nameOf, faceTile, catBadge, icon, tapArt, isRestaurant, menuItem, itemName } from './ui.js';
/** The greeting rotation, starting in the app's language. */
const greetings = () => { const i = GREETINGS.findIndex((g) => g.lang === L()); return i > 0 ? [...GREETINGS.slice(i), ...GREETINGS.slice(0, i)] : GREETINGS; };

let pending = null;          // { kind: 'entry' | 'register' | 'order' } while a card waits for "haan", a tap (or its ring)
let draft = null;            // the entry or new customer on the card; the full form (route entry / register) edits the same object
let orderCard = null;        // restaurant: { orderId, add: [{ itemId, qty }], table, done } the open order on the card, dishes just heard
let heard = '';              // the words that made the card, for the options on top
let lastSave = 0;            // when a card was last saved: "galat" / "nahi" right after takes it back
const undoStack = [];
let lastVia = 'tap';
let demo = null;
let ob = null;               // onboarding in progress: { profile, step }
let lastInput = 'pointer';   // 'key' after keyboard use, so focus moves only for keyboard users
let printDayEnd = false;     // the next day-end render feeds the receipt out of the machine
let vague = [];              // dish suggestions for the last vague ask ("kuch meetha"): [{ want, suggestions }]
let capture = null;          // the open order hands-free sentences add to, until "bas" / "that's all"
let closedOrder = null;      // the order "bas" closed: the next spoken order starts a new ticket
let answerSeq = 0;           // the newest question; a slower answer to an older one is dropped
let waiting = [];            // v8: older cards kept above the active one, newest last: [{ key, kind: 'entry' | 'register', draft, heard }]
let waitSeq = 0;
let talking = false;         // the owner is saying a sentence (voice.js onSentence 'start' until it is over)
let readChain = Promise.resolve(); // finished sentences are read one after another, so none is lost while another is read
let saySeq = 0;              // the newest line to say; an older one still waiting for its turn is dropped
const SEED_IDS = new Set(K.SEED_CUSTOMERS.map((c) => c.id));
/** v8 pacing (tests may shorten them): the beat before a question; how long a line waits for the owner to finish. */
export const PACE = { beatMs: 400, waitTalkMs: 12000, ringMs: SPLIT.COUNTDOWN_MS };
/** v8 onboarding: silence this long after a question repeats it once, then moves on. */
export const OB = { silenceMs: 8000 };
const autoSave = () => st.settings.autoSave === true;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UNDO_WINDOW_MS = 30000; // "galat" / "nahi" with no card means "take back what was just saved" for this long

// ---------- feedback ----------
function toast(msg, ms = 2600) { const el = $('#toast'); el.textContent = msg; el.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (el.hidden = true), ms); }
const onForm = () => ['entry', 'register'].includes(route().name);
const onHome = () => route().name === 'home' && !ob;
/** The ticket machine's sound and feel: 'punch' | 'tick' | 'ok' | 'no'. */
function fx(kind) {
  if (st.settings.sound === false || demo) return;
  try { SND[kind]?.(); SND.haptic(kind); } catch (e) { console.warn('sound', e); }
}

function soundOn(on) { SND.setEnabled(on); SND.setHaptics?.(on); }

// ---------- the live stage (screens other than home: the ticket being written and the reply, over the screen) ----------
const stage = { sense: null, row: '', hideT: 0, text: '' };
function stageShow(on) { const s = $('#stage'); s.hidden = !on; if (on) document.body.dataset.stage = s.dataset.mode; else delete document.body.dataset.stage; }
/** Paints the stage. mode 'live' writes the ticket while you speak; 'say' shows the written reply. */
function paintStage(d, said, mode) {
  if (onHome()) return;
  const s = $('#stage');
  s.dataset.mode = mode; s.dataset.kind = d?.kind || ''; s.dataset.firm = d?.firm ? '1' : '';
  if (document.body.dataset.stage) document.body.dataset.stage = mode;
  $('#stKind').innerHTML = kindHTML(d);
  const row = sceneHTML(d);
  if (row !== stage.row) { $('#stScene').innerHTML = row; stage.row = row; }
  if (said != null) $('#heard').textContent = said; // for screen readers only: the owner sees what was understood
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
const itemsNote = (items) => (items || []).map((i) => [i.qty, i.unit && i.unit !== 'pc' ? i.unit : null, i.name].filter((x) => x != null).join(' ')).join(', ');
/**
 * What the words so far say about the end of the sentence (voice.js setEndHint). 'reply': a card or a question waits and
 * this looks like the short answer to it ("haan", "nahi", the missing amount or name); 'incomplete': a name without an
 * amount, or an amount without a name; 'complete': a whole deal or command; null: nothing read yet.
 */
function endHintFor(text, d) {
  if ((pending || SPLIT.asking()) && tokenize(text).length <= 2 && looksLikeReply(text, d)) return 'reply';
  if (!d?.kind) return null;
  if (d.kind === 'credit' || d.kind === 'payment' || d.kind === 'open') {
    const who = !!(d.customer || d.guessName), amt = Number(d.amount) > 0;
    return who !== amt ? 'incomplete' : who ? 'complete' : null;
  }
  if (d.kind === 'register') return d.guessName ? 'complete' : 'incomplete';
  return 'complete';
}
function looksLikeReply(text, d) {
  if (SPLIT.replyKind(text)) return true;
  const who = !!(d?.customer || d?.guessName), amt = Number(d?.amount) > 0;
  if (pending?.kind === 'entry' && draft) {
    const s = SPLIT.entryState(draft, known(draft));
    return (s.missing === 'amount' && amt && !who) || (s.missing === 'customer' && who && !amt) || (!s.missing && amt && !who);
  }
  return pending?.kind === 'register' && !(draft?.name || draft?.nameDev);
}
/** The end hint between sentences: a card or a question waiting means the next words may be a short reply. */
const baseHint = () => (pending || SPLIT.asking() ? 'reply' : null);
function paintLive(text) {
  const prev = stage.sense;
  const next = liveSense(text);
  const d = next ? (next.kind === 'order' || prev?.kind === 'order' ? next : settle(prev, next)) : null;
  stage.sense = d;
  if (d?.firm && (!prev?.firm || prev.kind !== d.kind) && st.settings.sound !== false) SND.haptic('tick');
  if (onHome()) { // the top half follows every interim result; the bottom half waits for the sentence to be over
    SPLIT.understand(kindHTML(d), sceneHTML(d), { kind: d?.kind, firm: d?.firm });
    SPLIT.top('live');
  } else { $('#reply').textContent = ''; paintStage(d, text || tt('listening'), 'live'); }
}
/**
 * voice.js onSentence: speech began a sentence ('start'), or a sentence is over ('end'; dropped: noise with no words).
 * While the owner speaks the app keeps quiet (a reply still playing stops), a ring on a waiting card holds, and the bottom
 * half shows only a quiet listening cue.
 */
function onSentence(phase, info = {}) {
  if (phase === 'start') {
    talking = true;
    if (V.isSpeaking()) V.stopSpeaking();
    if (ob) return obHearing();
    if (!LIVE.isActive()) { LIVE.begin(); stage.sense = null; stage.row = ''; }
    SPLIT.hold(); SPLIT.hearing('on');
    V.setEndHint?.(baseHint());
  } else if (phase === 'end') {
    talking = false;
    if (ob) { if (info.dropped) obListenAgain(); return; }
    if (info.dropped) endSentence();
  }
}
/** Words still coming in: the top half reads them at once. Nothing is committed from them; the bottom half stays calm. */
function onInterim(text) {
  if (ob) { $('#obHeard').textContent = text; obHearing(); return; }
  if (!String(text || '').trim()) return;
  if (!LIVE.isActive()) { LIVE.begin(); stage.sense = null; stage.row = ''; SPLIT.hold(); }
  SPLIT.hearing('on');
  stage.text = text;
  LIVE.interim(stage.text);
  paintLive(stage.text);
  V.setEndHint?.(endHintFor(stage.text, stage.sense));
}
/** Off home: the written reply over the screen, hidden again after a while. */
function bubble(said, reply) {
  if (onHome()) return;
  if (said != null) $('#heard').textContent = said;
  if (reply != null) $('#reply').textContent = reply;
  const s = $('#stage');
  if (!V.isListening()) s.dataset.mode = 'say';
  stageShow(!!$('#reply').textContent);
  clearTimeout(stage.hideT);
  stage.hideT = setTimeout(() => { if (!demo) stageShow(false); }, onForm() ? 3000 : 6000);
}
/**
 * Says a line, never over the owner: while they are speaking it waits (up to PACE.waitTalkMs) for them to finish, and a
 * newer line replaces one still waiting. o.beat: a question, said after a short beat (PACE.beatMs) so it never lands on
 * the owner's next breath. Returns at once: reading the next sentence never waits for the app to finish talking.
 */
function speak(text, lang = L(), o = {}) {
  const my = ++saySeq;
  if (!talking && !o.beat) { V.speak(text, lang, o); return; }
  (async () => {
    if (o.beat) await sleep(PACE.beatMs);
    for (const t0 = Date.now(); talking && Date.now() - t0 < PACE.waitTalkMs;) await sleep(100);
    if (my !== saySeq || talking || (o.still && !o.still())) return; // superseded, or the question no longer stands
    return V.speak(text, lang, o);
  })();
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
  // Leaving home: an order's dishes just heard are put away; an entry card (and the ones waiting) stays for when home is back.
  if (r.name !== 'home' && !onForm()) dropCard();
  if (r.name !== 'order' && r.name !== 'home') vague = [];
  const v = $('#view');
  let view = r.name;
  if (r.name === 'customers') v.innerHTML = viewCustomers(r.a || 'no');
  else if (r.name === 'customer') v.innerHTML = viewCustomer(r.a);
  else if (r.name === 'calendar') v.innerHTML = viewCalendar(r.a || 'month', r.b, r.c);
  else if (r.name === 'dayend') { v.innerHTML = viewDayEnd({ lang: LANGS[r.a] ? r.a : L(), shop: shopLabel(), printing: printDayEnd }); printDayEnd = false; }
  else if (r.name === 'menu') v.innerHTML = viewMenu();
  else if (r.name === 'order') v.innerHTML = viewOrder(O.orderById(st, r.a), vague);
  else if (r.name === 'entry') { draft ||= blankDraft(); SPLIT.stopCountdown(); v.innerHTML = viewEntry(draft, pending?.kind === 'entry'); }
  else if (r.name === 'register') { draft ||= blankReg(); SPLIT.stopCountdown(); v.innerHTML = viewRegister(draft, pending?.kind === 'register'); }
  else { view = 'home'; }
  // Home is the board (src/board.js, as on iOS): two halves and the talk button, wired to the session and the live stream.
  if (view === 'home' && !ob && !globalThis.__splitHome) BOARD.mount(v, boardDeps); else { BOARD.unmount(); if (view === 'home') v.innerHTML = viewHome(); }
  document.body.dataset.view = view;
  document.body.dataset.biz = isRestaurant() ? 'restaurant' : 'kirana';
  if (view === 'home') { stageShow(false); if (!BOARD.active()) { repaintCard(); SPLIT.mount(); LIVE.renderRail(true); } }
  $$('.dock .nav').forEach((b) => (b.dataset.go === r.name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  mountGreeting(view === 'home' && !ob && !BOARD.active() ? $('#greet') : null);
  paintMic();
  wire(r);
  syncListening();
}
const blankDraft = (o = {}) => ({ type: 'credit', amount: '', note: '', cat: 'other', catManual: false, custText: '', customerId: null, newName: null, items: [], raw: '', ...o });
const blankReg = () => ({ name: '', nameDev: null, phone: '', lang: L() });

/** Taps that only move between screens, for a whole view or a fragment of it repainted in place. */
function wireLinks(root, r = route()) {
  $$('[data-cust]', root).forEach((b) => b.dataset.cust && (b.onclick = () => go('customer', { id: b.dataset.cust })));
  $$('[data-goto]', root).forEach((b) => (b.onclick = () => (location.hash = '#/' + b.dataset.goto)));
  $$('[data-go-cal]', root).forEach((b) => (b.onclick = () => go('calendar', { m: 'week', r: K.dayKey(new Date()), s: K.dayKey(new Date()) })));
  $$('[data-order]', root).forEach((b) => (b.onclick = () => go('order', { id: b.dataset.order })));
  $$('a[href="#orders"]', root).forEach((a) => (a.onclick = (e) => { e.preventDefault(); $('#orders')?.scrollIntoView({ behavior: OD.reducedMotion() ? 'auto' : 'smooth' }); }));
  $$('[data-day]', root).forEach((b) => (b.onclick = () => go('calendar', { m: r.a || 'month', r: r.b || K.dayKey(new Date()), s: b.dataset.day })));
}
function wire(r) {
  const v = $('#view');
  wireLinks(v, r);
  $$('[data-say]', v).forEach((b) => (b.onclick = () => V.stream(b.dataset.say)));
  $$('[data-new-entry]', v).forEach((b) => (b.onclick = () => { stash(); draft = blankDraft({ type: b.dataset.newEntry, cat: b.dataset.newEntry === 'payment' ? 'payment' : 'other', customerId: b.dataset.c, back: ['customer', { id: b.dataset.c }] }); pending = { kind: 'entry' }; go('entry'); }));
  $$('[data-remind]', v).forEach((b) => (b.onclick = () => openReminder(cust(b.dataset.remind))));
  $$('[data-photo]', v).forEach((b) => (b.onclick = () => pickPhoto((blob) => setPhoto(b.dataset.photo, blob).then(render))));
  if (r.name === 'home' && !ob) { if (!BOARD.active()) wireHome(); }
  else if (r.name === 'entry') wireEntry();
  else if (r.name === 'dayend') wireDayEnd(r);
  else if (r.name === 'register') wireRegister();
  else if (r.name === 'menu') wireMenu();
  else if (r.name === 'order') wireOrder(O.orderById(st, r.a));
  wireWa(v);
}

// ---------- home: the two halves ----------
function wireHome() {
  // The top half pauses or resumes listening; its chips and links keep their own taps.
  $('#spTop').onclick = (e) => {
    const chip = e.target.closest('.hint');
    if (chip) { e.stopPropagation(); return chipTap(chip.dataset.hint); }
    if (e.target.closest('button, a') && !e.target.closest('#spMic')) return;
    if (V.isSpeaking()) { V.stopSpeaking(); return; } // a touch while the app talks just quiets it
    toggleListening();
  };
  $('#spCard').onclick = (e) => { if (e.target.closest('#spTicket')) cardTap(); };
}
/** Today's line on top and today's orders, repainted in place after a save so the halves do not move. */
function refreshToday() {
  const line = $('#spTop .today');
  if (line) { const tmp = document.createElement('div'); tmp.innerHTML = todayHTML(); const fresh = tmp.firstElementChild; line.replaceWith(fresh); wireLinks(fresh); }
  const list = $('#orderList');
  if (list) { list.innerHTML = ordersListHTML(); wireLinks(list); }
}
/** A chip on top: while speaking it pins a hint for the sentence; once a card waits it changes the card. */
function chipTap(key) {
  if (LIVE.isActive() || !LIVE.cardValues()) { LIVE.toggle(key); return; }
  const i = key.indexOf(':'), kind = key.slice(0, i), val = key.slice(i + 1);
  fx('tick');
  if (pending?.kind === 'entry' && draft) {
    if (kind === 'person' && cust(val)) { draft.customerId = val; draft.newName = null; }
    else if (kind === 'kind' && (val === 'credit' || val === 'payment')) { draft.type = val; if (!draft.catManual) draft.cat = categorize({ type: val, items: draft.items, note: draft.note }); }
    else if (kind === 'amount' && Number(val) > 0) draft.amount = String(Number(val));
    else return;
    return showEntryCard(L(), { speakIt: false });
  }
  if (isRestaurant() && kind === 'item' && menuItem(val)) {
    orderCard ||= { orderId: targetOrder()?.id || null, add: [], table: null };
    orderCard.add.push({ itemId: val, qty: 1 });
    vague = vague.filter((x) => !x.suggestions.includes(val));
    pending = { kind: 'order' };
    return showOrderCard(L(), 'count');
  }
}
/** The card itself: saves at once when it can; a card missing something opens the full form to fill it by tapping. */
function cardTap() {
  if (!pending && orderCard?.orderId) { fx('tick'); return go('order', { id: orderCard.orderId }); }
  if (!pending) return;
  if (pending.kind === 'entry' && SPLIT.cardMode() === 'fill') { fx('tick'); SPLIT.stopCountdown(); draft.editing = true; return go('entry'); }
  if (pending.kind === 'register' && !(draft?.name || draft?.nameDev)) { fx('tick'); return go('register'); }
  confirmPending(L());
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
const dishWords = (lines, lang = L()) => lines.map((l) => `${l.qty} ${itemName(menuItem(l.itemId), lang)}`).join(', ');
/**
 * A spoken sentence in restaurant mode that is about an order: dishes, a vague ask ("kuch meetha"), a table, or "bas".
 * po: parseOrder's reading with the pinned dishes added. The dishes go on the order card in the bottom half and onto
 * the open order when its ring runs out (or "haan" / a tap); a vague ask offers dishes on top; "bas" closes the order.
 * On the order's own screen they go straight onto it. Returns false to read the sentence as a khata command instead.
 */
function takeOrder(text, po, heardAs, lang) {
  const lines = po.lines.filter((l) => menuItem(l.itemId)).map((l) => ({ itemId: l.itemId, qty: l.qty || 1 }));
  const o = targetOrder();
  const taking = o || orderCard?.add?.length > 0; // an open order, or dishes on the card not yet put on one
  if (!lines.length && !po.vague?.length && !(taking && (po.done || po.table != null))) return false;
  vague = po.vague?.length ? po.vague.map((x) => ({ want: po.vague.length === 1 ? heardAs ?? text : x.want, suggestions: x.suggestions?.length ? x.suggestions : suggestFromMenu(x.want, st.menu || [], { lang: L(), limit: 4 }) }))
    .filter((x) => x.suggestions.length) : [];
  if (route().name === 'order' && o) return orderHere(o, lines, po, lang);
  orderCard ||= { orderId: o?.id || null, add: [], table: null };
  if (o) orderCard.orderId = o.id;
  orderCard.add.push(...lines);
  if (po.table != null) orderCard.table = po.table;
  if (po.done) orderCard.done = true;
  heard = heardAs ?? text;
  if (orderCard.add.length) {
    pending = { kind: 'order' };
    if (po.done) { commitOrder(lang); return true; }
    showOrderCard(lang, 'count');
    return true;
  }
  if (po.done && o) { closeOrder(o, lang); return true; }
  if (po.table != null && o) { O.setTable(o, po.table); orderCard.table = null; persist(); fx('tick'); }
  showOrderCard(lang, 'order');
  return true;
}
/** On an order's own screen, spoken dishes, a table, a vague ask or "bas" change that order at once. */
function orderHere(o, lines, po, lang) {
  if (po.table != null) O.setTable(o, po.table);
  O.addLines(o, lines, st.menu);
  if (po.done) { capture = null; closedOrder = o.id; } else capture = o.id;
  persist(); fx('tick'); render();
  const said = [];
  if (lines.length) said.push(dishWords(lines, lang));
  if (vague.length) said.push(vague[0].suggestions.slice(0, 3).map((id) => itemName(menuItem(id), lang)).join(', ') + '?');
  else if (po.table != null) said.push(`${t('table', lang)} ${o.table}`);
  if (o.total > 0 && (lines.length || po.done)) said.push(`${t('total', lang)} ${K.inr(o.total)}`);
  if (said.length) speak(said.join('. '), lang, { quiet: true });
  return true;
}
/** The order ticket in the bottom half. mode 'count': dishes just heard, ring running; 'order': the open order, settled actions in the row. */
function showOrderCard(lang, mode, { keepRing = false } = {}) {
  const o = orderCard?.orderId ? O.orderById(st, orderCard.orderId) : null;
  // v8: the dishes just heard wait for "haan" or a tap; the ring only with Save by itself.
  const m = mode === 'count' ? (autoSave() ? 'count' : 'wait') : 'order';
  if (!orderCard || (!o && !orderCard.add.length)) { SPLIT.clearCard(); LIVE.clearCard(); }
  else SPLIT.card(orderCardHTML(o, orderCard.add, m), { mode: m, kind: 'order' });
  const lines = [...(o?.lines || []), ...(orderCard?.add || [])].map((l) => ({ ...l, price: Number(menuItem(l.itemId)?.price) || 0 }));
  const extra = vague.flatMap((v) => v.suggestions).filter((id) => menuItem(id)).map((id) => ({ id, qty: 1, score: 1 }));
  SPLIT.understand(kindHTML({ kind: 'order' }), lines.length ? sceneHTML({ kind: 'order', lines, total: O.linesTotal(lines) }) : sceneHTML({ kind: 'order', lines: [] }), { kind: 'order', firm: lines.length > 0 });
  if (vague.length) SPLIT.ask(t('addItem', lang), lang); // the dishes that fit the ask are the options under it (never the words heard)
  LIVE.settle(heard, { kind: 'order', items: (orderCard?.add || []).map((a) => ({ id: a.itemId, qty: a.qty })) }, { extraItems: extra });
  SPLIT.top('live');
  if (m === 'count') { if (!(keepRing && SPLIT.resume())) SPLIT.countdown(PACE.ringMs, () => commitOrder(lang)); }
  else SPLIT.stopCountdown();
  if (route().name !== 'home') go('home');
}
/** The ring ran out (or "haan" / a tap): the dishes just heard go onto the open order, a new one if none is open. */
function commitOrder(lang) {
  const oc = orderCard; if (!oc) return;
  let o = oc.orderId ? O.orderById(st, oc.orderId) : null;
  const created = !o || o.status !== 'open';
  if (created) { o = O.newOrder(st, { table: oc.table }); closedOrder = null; }
  const prev = o.lines.map((l) => ({ ...l }));
  if (oc.table != null) O.setTable(o, oc.table);
  const added = oc.add.filter((l) => menuItem(l.itemId));
  O.addLines(o, added, st.menu);
  undoStack.push({ entryIds: [], customerId: null, order: { id: o.id, prev, created } });
  Object.assign(oc, { add: [], orderId: o.id, table: null });
  capture = o.id; pending = null; vague = []; lastSave = Date.now();
  persist(); fx('ok'); refreshToday();
  const said = `${dishWords(added, lang)}. ${t('total', lang)} ${K.inr(o.total)}`;
  if (oc.done) return closeOrder(o, lang);
  showOrderCard(lang, 'order');
  SPLIT.say(`${said}. ${t('orderMore', lang)}`, { kind: 'done', lang, ms: 4000 });
  return speak(said, lang, { quiet: true });
}
/** "bas": the order is complete (still open for payment, on today's list); its ticket prints and the half goes idle. */
function closeOrder(o, lang) {
  capture = null; closedOrder = o.id; orderCard = null; pending = null; vague = [];
  printTicket({ order: o });
  SPLIT.clearCard(); LIVE.clearCard(); SPLIT.offerUndo(); refreshToday();
  const said = `${t('total', lang)} ${K.inr(o.total)}`;
  SPLIT.say(`${dishWords(o.lines, lang)}. ${said}`, { kind: 'done', lang, ms: 4000 });
  return speak(said, lang, { quiet: true });
}
/** The order card's row: paid in cash or UPI, on a customer's khata, or held for a table. */
function orderRow(id) {
  const o = orderCard?.orderId && O.orderById(st, orderCard.orderId);
  if (!o || o.status !== 'open') return;
  if (id === 'spCash' || id === 'spUpi') return settleOrder(o, id === 'spCash' ? 'cash' : 'upi');
  if (id === 'spKhata') return khataOrder(o);
  if (id === 'spTable') {
    sheet(tableSheetHTML(o));
    $$('#tableGrid [data-table]').forEach((b) => (b.onclick = () => { O.setTable(o, Number(b.dataset.table)); $('#sheet').close(); fx('tick'); persist(); showOrderCard(L(), 'order'); }));
  }
}
function khataOrder(o) {
  openPicker((id) => {
    const e = O.khataOrder(st, o, id, { lang: L() });
    if (!e) return;
    const c = cust(id);
    undoStack.push({ entryIds: [e.id], customerId: null, orderId: o.id });
    persist(); fx('ok'); vague = []; capture = null; lastSave = Date.now();
    if (orderCard?.orderId === o.id) { orderCard = null; pending = null; SPLIT.clearCard(); LIVE.clearCard(); }
    printTicket({ entry: e, customer: c });
    if (route().name !== 'home') go('home'); else refreshToday();
    const reply = K.savedReply(e, c, L()) + ' ' + K.nowDueReply(bal(c.id), L());
    SPLIT.say(reply, { kind: 'done', ms: 4000 });
    speak(reply, L());
  });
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
  $('#oKhata').onclick = () => khataOrder(o);
  $('#oTable').onclick = () => {
    sheet(tableSheetHTML(o));
    $$('#tableGrid [data-table]').forEach((b) => (b.onclick = () => { O.setTable(o, Number(b.dataset.table)); $('#sheet').close(); fx('tick'); redraw(); }));
  };
  $('#oAdd').onclick = () => {
    sheet(menuPickHTML());
    $$('#sheet [data-pick-item]').forEach((b) => (b.onclick = () => { O.addLines(o, [{ itemId: b.dataset.pickItem, qty: 1 }], st.menu); fx('tick'); $('#sheet').close(); redraw(); }));
  };
  $('#oDrop').onclick = () => { O.dropOrder(st, o); if (orderCard?.orderId === o.id) orderCard = null; capture = null; vague = []; persist(); fx('no'); go('home'); };
}
function settleOrder(o, how) {
  if (!O.payOrder(o, how)) return;
  persist(); fx('ok'); vague = []; capture = null; closedOrder = null;
  if (orderCard?.orderId === o.id) { orderCard = null; pending = null; SPLIT.clearCard(); LIVE.clearCard(); }
  printTicket({ order: o });
  const said = `${tt('payment')} ${K.inr(o.total)}`;
  if (route().name !== 'home') go('home'); else refreshToday();
  SPLIT.say(said, { kind: 'done', ms: 4000 });
  speak(said, L(), { quiet: true });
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
/**
 * A sentence is over (voice.js found its endpoint, or the test hook): read it once. Sentences are read one after another
 * (one may wait for the server's reading), so a deal said while another is being read is never lost. Resolves when read.
 */
function onUtterance(text, meta = {}) {
  talking = false;
  const words = String(text || '').trim();
  if (ob) { if (words) obAnswer(words, meta); else obListenAgain(); return; }
  if (!words) { endSentence(); return; }
  V.setEndHint?.(null);
  SPLIT.hearing('read');
  const via = meta.source === 'stream' || meta.via === 'stream' ? 'stream' : meta.via || 'voice';
  const run = async () => {
    try { await handleText(words, via, null, null, meta); } catch (e) { console.warn('read', e); }
    SPLIT.hearing(talking ? 'on' : '');
    if (!talking) V.setEndHint?.(baseHint()); // a card or a question now waiting: the next words may be a short reply
    // Not about the card (a question, chatter): a ring on it goes on from where it stopped.
    if (SPLIT.countdownState().held && !talking) SPLIT.resume();
    if (pending?.kind === 'entry' && !LIVE.isActive() && !LIVE.cardValues()) settleRail(); // the card's options come back
  };
  readChain = readChain.then(run, run);
  return readChain;
}
/** The words led nowhere (noise, chatter): the ring on a waiting card goes on, the top half shows the card again or rests. */
function endSentence() {
  if (LIVE.isActive()) LIVE.end();
  SPLIT.hearing('');
  if (pending?.kind === 'entry' && draft) showEntryCard(L(), { speakIt: false, keepRing: true });
  else if (pending?.kind === 'order') showOrderCard(L(), 'count', { keepRing: true });
  else if (pending) { repaintCard(); SPLIT.resume(); }
  else if (orderCard) showOrderCard(L(), 'order');
  else if (SPLIT.topMode() === 'live') SPLIT.top('idle');
}

export async function handleText(text, via = 'type', searchHit = null, heardAs = null, meta = {}) {
  if (via !== 'ai') lastVia = via;
  if (ob) return obAnswer(text);
  // The language first, so the card and the reply below are painted in it. Typed text says nothing about the voice.
  if (via !== 'type' && via !== 'ai') LIVE.finalLang(text, { wordLang: senseDeal(text, st.customers, { uiLang: L() }).lang, aiLang: meta.lang, aiProb: meta.prob, ms: meta.ms });
  const opts = senseOpts({ ...LIVE.hints() });
  LIVE.end(); // the hints are spent on this sentence; settle() fills the rail again for a card
  stage.sense = senseDeal(text, st.customers, opts);
  paintStage(stage.sense, heardAs ?? text, 'say');
  let cmd = interpret(text, st.customers, opts);
  // A card that is missing something, or waiting, takes a bare answer ("120", "Ramesh", "7"); a new customer's card takes
  // a name. A whole command ("Ramesh ka kitna baaki") is read as that command instead.
  if (pending?.kind === 'entry' && draft && bareAnswer(cmd) && fillCard(text)) return showEntryCard(L(), { speakIt: true });
  if (pending?.kind === 'register' && draft && !(draft.name || draft.nameDev) && ['open', 'unknown', 'notfound'].includes(cmd.intent) && tokenize(text).length <= 4) {
    const v = text.trim(); if (hasIndic(v)) { draft.nameDev = v; draft.name = latinName(v); } else { draft.name = v.split(/\s+/).map(cap).join(' '); draft.nameDev = null; }
    return showRegCard(L());
  }
  if (cmd.intent === 'unknown' && meta.english) {
    // The AI listener also hears the sentence in English; the English grammar is the most complete, so a sentence
    // in a language the rules know less well still lands. Replies stay in the language that was spoken.
    const en = interpret(meta.english, st.customers, { ...opts, uiLang: 'en' });
    if (en.intent !== 'unknown') cmd = { ...en, lang: isLang(meta.lang) ? meta.lang : cmd.lang };
  }
  // A whole "haan" / "nahi" for the waiting card, in any of the 11 languages ("likh do", "ho gaya", "rehne do"...).
  if (pending && !['confirm', 'cancel'].includes(cmd.intent)) { const k = SPLIT.replyKind(text); if (k) cmd = { ...cmd, intent: k === 'save' ? 'confirm' : 'cancel' }; }
  // v8 accuracy: the server's reading when the rules are unsure, or the AI's and the phone's words disagree.
  if (via !== 'ai') cmd = await readBetter(text, cmd, meta);
  const lang = cmd.lang;
  const spoken = via !== 'type';
  // Right after a save, "galat" / "nahi" (and a bare "wapas") with no card waiting takes it back.
  if (!pending && Date.now() - lastSave < UNDO_WINDOW_MS && (cmd.intent === 'cancel' || bareTakeBack(cmd, text))) return doUndo(lang);
  // A restaurant: dishes, a vague ask ("kuch meetha"), a table, or "bas" for an order being taken go onto the order
  // ("bas" before yes/no, which could read it as "cancel"); khata commands read as usual.
  if (isRestaurant() && (!pending || pending.kind === 'order')) {
    const po = orderOf(text, opts.hints), here = targetOrder() || (orderCard?.add?.length > 0);
    if (cmd.intent === 'order' && cmd.lines?.length && !po.lines.length) po.lines = cmd.lines; // the server read the dishes
    const orderish = cmd.intent === 'order' || po.lines.some((l) => menuItem(l.itemId)) || po.vague?.length > 0 || (here && (po.done || po.table != null));
    if (orderish && takeOrder(text, po, heardAs, lang)) return;
  }
  if (cmd.intent === 'confirm') return pending ? confirmPending(lang) : spoken ? endSentence() : note(K.notUnderstood(lang), lang, true);
  if (cmd.intent === 'cancel') return pending ? cancelPending(lang) : endSentence();
  const c = cmd.customer && (cust(cmd.customer.id) || cmd.customer);
  switch (cmd.intent) {
    case 'entry': {
      // A card waiting for someone else: it is kept above as "waiting", nothing is lost. Same customer: a correction.
      if (pending && draft && !(pending.kind === 'entry' && c?.id && c.id === draft.customerId)) stash();
      draft = blankDraft({ type: cmd.type, amount: cmd.amount != null ? String(cmd.amount) : '', items: cmd.items || [], raw: heardAs ?? text, customerId: c?.id && cust(c.id) ? c.id : null, newName: !c || !cust(c.id) ? cmd.guessName : null });
      draft.note = itemsNote(cmd.items);
      draft.cat = categorize({ type: draft.type, items: draft.items, note: draft.note, raw: text });
      heard = heardAs ?? text;
      return showEntryCard(lang);
    }
    case 'register': {
      stash();
      draft = { name: cmd.name || '', nameDev: cmd.nameDev, phone: cmd.phone || '', lang: cmd.lang, entry: cmd.entry || null };
      heard = heardAs ?? text;
      return showRegCard(lang);
    }
    case 'balance':
      if (c && cust(c.id)) return tell(K.balanceReply(c, bal(c.id), lang), lang, { customer: c, amount: bal(c.id), go: { to: `customer/${c.id}`, label: t('kopen', lang), icon: 'notebook-pen' } });
      return offerRegister(cmd, lang);
    case 'open':
      if (c && cust(c.id)) { go('customer', { id: c.id }); return speak(K.openReply(c, bal(c.id), lang), lang); }
      return offerRegister(cmd, lang);
    case 'remind':
      if (c && cust(c.id)) { go('customer', { id: c.id }); const b = bal(c.id); if (b <= 0) return speak(K.balanceReply(c, b, lang), lang); openReminder(c); return speak(K.remindReply(c, b, lang), lang); }
      return offerRegister(cmd, lang);
    case 'undo': return doUndo(lang);
    case 'period': {
      const r = K.periodRange(cmd.period), tot = K.totals(st.entries, r.from, r.to);
      const to = cmd.period === 'today' ? null : { to: `calendar/${cmd.period === 'week' ? 'week' : 'month'}/${K.dayKey(new Date())}/${K.dayKey(new Date())}`, label: t('calendar', lang), icon: 'calendar-days' };
      return tell(K.periodReply(cmd.period, tot, lang), lang, { go: to });
    }
    case 'close': { // the day end prints as a receipt; nothing in the ledger changes
      printDayEnd = true; go('dayend', { l: lang }); fx('punch');
      return speak(K.dayEndReply(K.dayEnd(st.customers, st.entries, new Date()), lang), lang);
    }
    case 'calendar': go('calendar', { m: 'month', r: K.dayKey(new Date()) }); return;
    case 'dues': return tell(K.duesReply(K.dues(st.customers, st.entries), lang), lang, { go: { to: 'customers/due', label: t('customers', lang), icon: 'users' } });
    case 'home': go('home'); return;
    case 'help': return tell(K.helpReply(lang), lang);
    case 'notfound': return tell(K.notFoundReply(cmd.no, lang), lang);
    case 'question': { answerQuestion(cmd.text || text, L()); return; } // answered in its own time; the next sentence is read meanwhile
    default: {
      if (searchHit) { go('customer', { id: searchHit.id }); return; }
      // Hard sentence: let the on-device model rewrite it into plain command form, then read that.
      if (via !== 'ai' && st.settings.ai && tokenize(text).length >= 2) {
        if (onHome()) SPLIT.say(tt('thinking'), { kind: 'thinking' }); else paintStage({ kind: 'thinking' }, text, 'say');
        document.body.dataset.busy = '1';
        const r = await aiRewrite(text, { customers: st.customers }).finally(() => delete document.body.dataset.busy);
        if (r) return handleText(r.phrase, 'ai', null, heardAs ?? text);
      }
      paintStage({ kind: 'unknown' }, heardAs ?? text, 'say');
      // Shop chatter heard by the always-on mic: shown quietly, not talked back to.
      if (spoken) { note(t('kunknown', lang), lang); return endSentence(); }
      return note(K.notUnderstood(lang), lang, true);
    }
  }
}
// ---------- accuracy (docs/CONTRACTS-v8.md): the rules first, the server's reading when they are unsure ----------
/** The rules' reading is complete and firm: nothing for the server to add. */
function firmReading(cmd) {
  const c = cmd.customer && cust(cmd.customer.id);
  switch (cmd.intent) {
    case 'entry': return !!c && Number(cmd.amount) > 0 && (cmd.type === 'credit' || cmd.type === 'payment');
    case 'register': return !!(cmd.name || cmd.nameDev);
    case 'balance': case 'open': case 'remind': return !!c;
    case 'unknown': case 'notfound': return false;
    default: return true; // confirm, cancel, undo, period, dues, close, order, question ...: the rules are sure of the kind
  }
}
/** How sure the rules are, on the server reading's 0..1 scale. */
const ruleConfidence = (cmd) => (firmReading(cmd) ? 0.9 : cmd.intent === 'entry' && (cmd.customer || cmd.guessName || Number(cmd.amount) > 0) ? 0.5 : cmd.intent === 'unknown' ? 0 : 0.4);
/** The AI's words and the phone's own words name different people or amounts (or one has them and the other not). */
function wordsDisagree(a, b) {
  const o = { uiLang: L() }, x = senseDeal(a, st.customers, o), y = senseDeal(b, st.customers, o);
  const amt = (d) => Number(d?.amount) || 0, who = (d) => d?.customer?.id || null;
  return amt(x) !== amt(y) || who(x) !== who(y);
}
/** The server's reading in the rule engine's shape, or null when it adds nothing the app can act on. */
function fromParse(r, cmd, text) {
  const lang = cmd.lang, c = r.customerId && cust(r.customerId) ? { id: r.customerId } : null;
  const items = (r.items || []).map((i) => ({ name: i.name, qty: i.qty ?? null, unit: i.unit || null }));
  switch (r.intent) {
    case 'entry': return { intent: 'entry', lang, raw: text, type: r.kind === 'payment' ? 'payment' : 'credit', amount: Number(r.amount) > 0 ? Number(r.amount) : null, items, customer: c, guessName: c ? null : r.newName || null };
    case 'balance': case 'remind': return c ? { intent: r.intent, lang, customer: c } : null;
    case 'register': {
      if (!r.newName) return null;
      const dev = hasIndic(r.newName);
      const entry = Number(r.amount) > 0 ? { type: r.kind === 'payment' ? 'payment' : 'credit', amount: Number(r.amount), items } : null;
      return { intent: 'register', lang, name: dev ? latinName(r.newName) : r.newName, nameDev: dev ? r.newName : null, phone: '', entry };
    }
    case 'period': return { intent: 'period', lang, period: ['today', 'week', 'month'].includes(r.period) ? r.period : 'today' };
    case 'order': return r.lines?.length ? { intent: 'order', lang, lines: r.lines.filter((l) => menuItem(l.itemId)).map((l) => ({ itemId: l.itemId, qty: l.qty || 1 })) } : null;
    case 'dues': case 'undo': case 'confirm': case 'cancel': return { intent: r.intent, lang };
    case 'question': return { intent: 'question', lang, text };
    default: return null;
  }
}
/**
 * The best reading of a finished sentence. The rule engine reads it first; when that is not complete and firm, or the AI
 * listener's text and the phone's own words disagree on names or numbers, the server reads it too (parse.js) and its
 * reading is used when it is surer. Offline, or a short reply, the rules alone.
 */
async function readBetter(text, cmd, meta = {}) {
  if (globalThis.navigator?.onLine === false || tokenize(text).length < 2) return cmd;
  const disagree = !!(meta.device && meta.source === 'ai' && meta.device !== text && wordsDisagree(meta.device, text));
  if (!disagree && firmReading(cmd)) return cmd;
  let r = null;
  try { r = await parseAI(text, { english: meta.english || null, lang: cmd.lang, state: st }); } catch (e) { console.warn('parse', e); }
  const better = r && fromParse(r, cmd, text);
  return better && (Number(r.confidence) || 0) > ruleConfidence(cmd) ? better : cmd;
}

// ---------- cards waiting above the active one (v8: nothing is lost silently) ----------
/** The active card steps back: it waits above, small, while a new one takes the front. */
function stash() {
  if (!draft || (pending?.kind !== 'entry' && pending?.kind !== 'register')) return;
  SPLIT.stopCountdown();
  waiting.push({ key: 'w' + ++waitSeq, kind: pending.kind, draft, heard });
  pending = null; draft = null;
  paintWaiting();
}
function paintWaiting() { SPLIT.waiting(waiting.map((w) => ({ key: w.key, kind: w.kind, html: waitHTML(w) }))); }
/** The active card is done (saved or cleared): the newest waiting card comes to the front. Returns true when one did. */
function nextWaiting(lang) {
  const w = waiting.pop();
  paintWaiting();
  if (!w) return false;
  draft = w.draft; heard = w.heard || '';
  if (w.kind === 'register') showRegCard(lang, { quiet: true }); else showEntryCard(lang, { speakIt: false });
  return true;
}
/** A tap on a waiting card: it comes to the front, and the active one waits in its place. */
function bringWaiting(key) {
  const i = waiting.findIndex((w) => w.key === key);
  if (i < 0) return;
  const [w] = waiting.splice(i, 1);
  if (draft && (pending?.kind === 'entry' || pending?.kind === 'register')) waiting.push({ key: 'w' + ++waitSeq, kind: pending.kind, draft, heard });
  draft = w.draft; heard = w.heard || ''; fx('tick');
  paintWaiting();
  if (w.kind === 'register') showRegCard(L(), { quiet: true }); else showEntryCard(L(), { speakIt: false });
}

/** "wapas" alone reads as a payment with no one and no amount: right after a save it means "take that back". */
const bareTakeBack = (cmd, text) => cmd.intent === 'entry' && !cmd.customer && !cmd.guessName && cmd.amount == null && tokenize(text).length <= 2;
const known = (d) => !!(d?.customerId && cust(d.customerId));
/** A sentence that could be a bare answer to the card: a name, a number, an amount; not a command of its own. */
const bareAnswer = (cmd) => ['open', 'notfound', 'unknown'].includes(cmd.intent) || (cmd.intent === 'entry' && (!cmd.customer || cmd.amount == null));
/**
 * A bare answer for the entry card: an amount when it has none (or a new amount for a complete card), a customer by
 * number or name when it has none. Returns true when the card changed.
 */
function fillCard(text) {
  const bare = text.trim();
  const p = parseUtterance(bare, st.customers);
  if (p.intent === 'confirm' || p.intent === 'cancel') return false;
  const num = /^\d+(\.\d+)?$/.test(bare);
  if (!known(draft) && !draft.newName) {
    const c = num ? K.byNumber(st.customers, bare) : p.customer && !p.customer.isNew ? cust(p.customer.id) : null;
    if (c) { draft.customerId = c.id; if (p.amount != null && !num && !(Number(draft.amount) > 0)) draft.amount = String(p.amount); return true; }
    if (num || p.amount == null) return false;
  }
  if (p.amount != null && !p.customer && (num || tokenize(bare).length <= 3)) { draft.amount = String(p.amount); return true; }
  return false;
}
/** Says an answer: large on top (home), spoken. extra: a face and an amount, a link to open (views.answerHTML). */
function tell(text, lang, extra = {}) {
  answerSeq++;
  if (route().name !== 'home') go('home');
  SPLIT.say(text, { kind: 'answer', lang, ms: 20000, html: answerHTML(text, extra) });
  wireAnswer();
  return speak(text, lang);
}
function note(text, lang, aloud = false) {
  if (onHome()) SPLIT.say(text, { kind: 'note', lang, ms: 2600 }); else bubble(null, text);
  if (aloud) return speak(text, lang, { quiet: true });
}
function wireAnswer() { const s = $('#spSay'); if (s) wireLinks(s); }
/** A question no rule answers: the AI answers from the shop's own numbers (ask.js); offline or failing, the app says so. */
async function answerQuestion(text, lang) {
  const seq = ++answerSeq;
  if (route().name !== 'home') go('home');
  SPLIT.say(t('thinking', lang), { kind: 'thinking', lang });
  document.body.dataset.busy = '1';
  let r = null;
  try { r = await askAI(text, { lang }); } catch (e) { console.warn('ask', e); r = null; }
  if (seq !== answerSeq) return; // a newer sentence took over
  delete document.body.dataset.busy;
  const said = r?.answer || t(globalThis.navigator?.onLine === false ? 'cantAnswerOffline' : 'cantAnswer', lang);
  SPLIT.say(said, { kind: r?.answer ? 'answer' : 'note', lang, ms: r?.answer ? 30000 : 6000 });
  return speak(said, lang);
}
function offerRegister(cmd, lang) {
  if (cmd.guessName) {
    draft = { name: cmd.guessDev ? latinName(cmd.guessDev) : cmd.guessName, nameDev: cmd.guessDev || null, phone: '', lang };
    return showRegCard(lang, { firm: false, ask: K.unknownNameReply(cmd.guessDev || cmd.guessName, K.nextNumber(st.customers), lang) });
  }
  return tell(K.askCustomer(lang), lang);
}

// ---------- the card ----------
/** What the top half shows for the entry on the card: the kind and the picture, drawn from the card itself. */
const senseOf = (d) => ({ kind: d.type, firm: true, customer: known(d) ? cust(d.customerId) : null, guessName: d.newName, amount: Number(d.amount) || null, items: d.items || [] });
/** The options on top for the card on screen: other people, amounts and kinds for the words that made it. */
function settleRail() {
  if (pending?.kind === 'entry' && draft) LIVE.settle(heard || draft.raw || '', { customerId: draft.customerId, kind: draft.type, amount: Number(draft.amount) || null });
  else if (pending?.kind === 'register') LIVE.clearCard();
}
/**
 * The card's mode: 'fill' (something missing), 'wait' (complete: waits for "haan" or a tap, the v8 default), or 'count'
 * (complete and firm, and the owner turned on Save by itself: the ring runs, then it saves).
 */
function entryMode(d) {
  const s = SPLIT.entryState(d, known(d));
  return { ...s, mode: s.mode === 'count' && !autoSave() ? 'wait' : s.mode };
}
/** Paints the card for the current state again (after home renders, or the language changed). */
function repaintCard() {
  if (pending?.kind === 'entry' && draft) { const s = entryMode(draft); SPLIT.card(cardHTML(draft, s.mode), { mode: s.mode, kind: draft.type }); }
  else if (pending?.kind === 'register' && draft) SPLIT.card(regCardHTML(draft, SPLIT.cardMode() || 'wait'), { mode: SPLIT.cardMode() || 'wait', kind: 'register' });
  else if (orderCard) {
    const o = orderCard.orderId ? O.orderById(st, orderCard.orderId) : null, m = pending ? (autoSave() ? 'count' : 'wait') : 'order';
    if (o || orderCard.add.length) SPLIT.card(orderCardHTML(o, orderCard.add, m), { mode: m, kind: 'order' });
  } else if (SPLIT.cardMode() !== 'preview') SPLIT.clearCard();
  paintWaiting();
}
/**
 * The entry card in the bottom half, once the sentence is read. Complete: it waits for "haan" or a tap (with Save by
 * itself, a known customer's card runs the 6-second ring instead). A new customer's name: one short question. Something
 * missing: one short question, written on top and said once after a beat; the next sentence fills it.
 */
function showEntryCard(lang, { speakIt = true, keepRing = false } = {}) {
  const d = draft, s = entryMode(d);
  pending = { kind: 'entry' };
  d.editing = false;
  if (route().name !== 'home') go('home');
  SPLIT.card(cardHTML(d, s.mode), { mode: s.mode, kind: d.type });
  SPLIT.understand(kindHTML(senseOf(d)), sceneHTML(senseOf(d)), { kind: d.type, firm: s.firm });
  settleRail();
  SPLIT.top('live');
  if (s.mode === 'count') { if (!(keepRing && SPLIT.resume())) SPLIT.countdown(PACE.ringMs, () => commitEntry(draft, lang)); return; }
  SPLIT.stopCountdown();
  if (s.firm) return; // complete: the card just waits, nothing to ask
  const q = s.missing === 'customer' ? K.askCustomer(lang) : s.missing === 'amount' ? K.askAmount(lang)
    : K.entryQuestion({ type: d.type, amount: Number(d.amount) }, { name: d.newName, nameDev: hasIndic(d.newName) ? d.newName : null, no: K.nextNumber(st.customers) }, true, lang);
  SPLIT.ask(q, lang);
  if (speakIt && d.asked !== q) { d.asked = q; return speak(q, lang, { quiet: true, beat: true, still: () => SPLIT.asking() === q }); } // each question once
}
/** A new customer's card: complete when the name was said with the command (it waits); without a name it asks for one. */
function showRegCard(lang, { firm = true, ask = null, quiet = false } = {}) {
  const d = draft, named = !!(d.name || d.nameDev);
  pending = { kind: 'register' };
  if (route().name !== 'home') go('home');
  const mode = !named ? 'fill' : firm && autoSave() ? 'count' : 'wait';
  SPLIT.card(regCardHTML(d, mode), { mode, kind: 'register' });
  SPLIT.understand(kindHTML({ kind: 'register' }), sceneHTML({ kind: 'register', guessName: d.nameDev || d.name || null }), { kind: 'register', firm: named });
  LIVE.clearCard();
  SPLIT.top('live');
  if (mode === 'count') { SPLIT.countdown(PACE.ringMs, () => commitRegister(draft, lang)); return; }
  SPLIT.stopCountdown();
  if (named && firm && !ask) return; // "naya grahak Suresh Pawar": the card says it all and waits
  const q = ask || (named ? K.registerQuestion(d.nameDev || d.name, K.nextNumber(st.customers), lang) : t('name', lang) + '?');
  SPLIT.ask(q, lang);
  if (!quiet && d.asked !== q) { d.asked = q; return speak(q, lang, { quiet: true, beat: true, still: () => SPLIT.asking() === q }); }
}
function confirmPending(lang) {
  if (pending?.kind === 'entry') return commitEntry(draft, lang);
  if (pending?.kind === 'register') return commitRegister(draft, lang);
  if (pending?.kind === 'order') return commitOrder(lang);
}
/** The card goes, nothing saved. */
function cancelPending(lang, quiet = false) {
  const was = pending?.kind;
  pending = null; fx('no'); SPLIT.stopCountdown();
  if (was === 'order' && orderCard) { orderCard.add = []; orderCard.done = false; vague = []; showOrderCard(lang, 'order'); }
  else { draft = null; SPLIT.clearCard(); LIVE.clearCard(); nextWaiting(lang); }
  if (route().name !== 'home') go('home');
  SPLIT.say(K.cancelledReply(lang), { kind: 'note', lang, ms: 2600 });
  if (!quiet) speak(K.cancelledReply(lang), lang, { quiet: true });
}
/**
 * Leaving home for another screen. The dishes of an order just heard are put away (the open order stays on its list);
 * an entry or new-customer card, and the cards waiting above it, stay as they are for when home is back (v8: nothing is
 * lost silently). A ring holds meanwhile.
 */
function dropCard() {
  if (pending && pending.kind !== 'order') { SPLIT.hold(); return; }
  if (!pending && !orderCard && !SPLIT.cardMode()) return;
  pending = null; vague = [];
  if (orderCard) orderCard.add = [];
  SPLIT.clearCard(); LIVE.clearCard();
  if (SPLIT.topMode() !== 'say') SPLIT.top('idle');
}
/** After a save: the next waiting card comes to the front, else the bottom half goes idle and offers undo for a while. */
function afterSave(lang = L()) {
  lastSave = Date.now();
  SPLIT.clearCard(); LIVE.clearCard();
  if (!nextWaiting(lang)) SPLIT.offerUndo();
  refreshToday();
}
/** The saved ticket gets punched twice and torn off the machine, over whatever screen comes next. */
function printTicket(o) {
  const host = document.createElement('div');
  host.className = 'printwrap'; host.innerHTML = printedHTML(o);
  document.body.append(host);
  const done = () => host.remove();
  host.addEventListener('animationend', (e) => { if (e.animationName === 'tear' || e.animationName === 'fade-out') done(); });
  setTimeout(done, 2000);
}
function commitEntry(d, lang, { quiet = false } = {}) {
  if (!d) return;
  const amount = Number(d.amount);
  let c = d.customerId && cust(d.customerId);
  if (!c && !d.newName) return showEntryCard(lang);
  if (!(amount > 0)) return showEntryCard(lang);
  SPLIT.stopCountdown();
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
  afterSave();
  if (d.back) go(...d.back); else if (route().name !== 'home') go('home');
  if (d.back) requestAnimationFrame(() => $('#custBal')?.classList.add('just'));
  if (quiet) return;
  const reply = K.savedReply(e, c, lang) + ' ' + K.nowDueReply(bal(c.id), lang);
  SPLIT.say(reply, { kind: 'done', lang, ms: 4000 });
  return speak(reply, lang);
}
/** The board's save: a deal the session saved (snapshot.saved) goes through the same path as a card saved by tap. */
const boardDeps = {
  commit(entry) {
    if (!entry || entry.type === 'order' || !(Number(entry.amount) > 0)) return null;
    const n = st.entries.length;
    commitEntry({ type: entry.type, amount: entry.amount, items: entry.items || [], raw: entry.raw || '', note: '', customerId: entry.customerId,
      newName: entry.newCustomer?.name || null, cat: 'other', catManual: false }, entry.lang || L(), { quiet: true });
    return st.entries.length > n ? st.entries[st.entries.length - 1].id : null;
  },
  remove(id) {
    const i = st.entries.findIndex((e) => e.id === id);
    if (i >= 0) { st.entries.splice(i, 1); persist(); }
  },
  persist,
};
async function commitRegister(d, lang) {
  if (!d) return;
  if (!d.name && !d.nameDev) { $('#rName')?.focus(); return speak(t('name', lang) + '?', lang); }
  SPLIT.stopCountdown();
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
  afterSave();
  if (route().name !== 'home') go('home');
  const reply = K.registeredReply(c, lang) + extra;
  SPLIT.say(reply, { kind: 'done', lang, ms: 4000 });
  return speak(reply, lang);
}
function doUndo(lang) {
  const u = undoStack.pop() || lastEntryUndo();
  if (!u) return note(K.undoReply(false, lang), lang, true);
  st.entries = st.entries.filter((e) => !u.entryIds.includes(e.id));
  if (u.customerId) { st.customers = st.customers.filter((c) => c.id !== u.customerId); removePhoto(u.customerId); }
  if (u.orderId) { const o = O.orderById(st, u.orderId); if (o) Object.assign(o, { status: 'open', customerId: null, entryId: undefined }); } // back to an open order
  if (u.order) { // dishes put on an order: back to the lines it had (an order they started goes)
    const o = O.orderById(st, u.order.id);
    if (o && o.status === 'open') {
      if (u.order.created) { O.dropOrder(st, o); if (capture === o.id) capture = null; if (orderCard?.orderId === o.id) { orderCard = null; pending = null; SPLIT.clearCard(); LIVE.clearCard(); } }
      else { o.lines = u.order.prev; o.total = O.linesTotal(o.lines); if (orderCard?.orderId === o.id && !pending) showOrderCard(lang, 'order'); }
    }
  }
  lastSave = 0;
  persist(); SPLIT.clearUndo();
  if (route().name === 'home') refreshToday(); else render();
  fx('no');
  SPLIT.say(K.undoReply(true, lang), { kind: 'note', lang, ms: 3000 });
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
    s.speak = $('#sSpeak').checked; s.sound = $('#sSound').checked; s.autoListen = $('#sAuto').checked;
    s.touchSpeak = $('#sTouch').checked; s.awake = $('#sAwake').checked; s.ai = $('#sAI2').checked; s.autoSave = $('#sAutoSave').checked;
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
  resetCard();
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
  resetCard();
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

// ---------- onboarding: voice first (docs/CONTRACTS-v8.md) ----------
// One touch starts it (the phone needs a touch before it may talk and listen). Then the app asks each question itself,
// after a short beat, and listens by itself: no more taps. The first answer is the shop's name and its language becomes
// the app's (the language question comes only when that is unclear). Each answer is read back in one line on the way to
// the next question; "galat" redoes the one before, "baad mein" skips; 8 s of silence repeats the question once, then
// moves on. The question sits on top, the heard answer as a card below, like home. Typing is a fallback button only.
const OB_LABEL = { shop: 'shop', owner: 'owner', upi: 'upi', lang: 'language' };
function paintOnboard() {
  $('#obCue').textContent = tt('obStart'); $('#obSkipT').textContent = tt('skip');
  $('#obArt').innerHTML = tapArt(); $('#onboard .skip-ic').innerHTML = icon('chevron-right') + icon('chevron-right');
  $('#obKb').innerHTML = icon('keyboard') + `<span>${tt('typeAnswer')}</span>`;
  $('#obIn').setAttribute('aria-label', tt('typeAnswer')); $('#obIn').placeholder = tt('typeAnswer');
  $('#obGo').innerHTML = icon('arrow-right'); $('#obGo').setAttribute('aria-label', tt('typeAnswer'));
  $('#obMic').innerHTML = icon('mic', 'm-on') + icon('mic-off', 'm-off');
  $('#obHint').textContent = tt('obHint');
  $('#obFresh').innerHTML = `${icon('mic')}<span>${tt('startFresh')}</span>`;
  $('#obDemoK').innerHTML = `${icon('store')}<span>${tt('demoKirana')}</span>`;
  $('#obDemoR').innerHTML = `${icon('utensils')}<span>${tt('demoRestaurant')}</span>`;
  $('#obPunch').setAttribute('aria-label', $('#obShow').textContent || tt('obStart'));
  obState($('#obAns')?.dataset.state || 'listen');
}
/** The answer half: 'listen' (waiting for the answer), 'hear' (the owner is speaking), 'got' (the answer, read back). */
function obState(state) {
  const a = $('#obAns'); if (!a) return;
  a.dataset.state = state;
  $('#obWaitT').textContent = tt(state === 'hear' ? 'listening' : micLive() || !ob?.step ? 'cueOn' : listenState === 'off' ? 'obNoMic' : 'cuePaused');
}
/** The card under the question: what this step now holds (the shop's name, the owner's name, the UPI ID), or "later". */
function obCard(step) {
  const v = heardValue(ob?.profile || {}, step);
  $('#obLabel').textContent = tt(v?.key || OB_LABEL[step] || 'shop');
  $('#obValue').textContent = step === 'lang' ? (LANG[ob.profile.lang]?.name || '') : v?.value || tt('obLater');
  $('#obValue').lang = ob?.profile?.lang || L();
}
let obMorph = null;
function startOnboarding() {
  ob = { profile: { lang: L(), answered: ['lang'] }, step: null, history: [], asked: new Set(), langDone: false, misses: 0, repeated: false, silenceT: 0, q: null };
  const d = $('#onboard');
  d.dataset.phase = 'hello'; delete d.dataset.step;
  for (const id of ['#obShow', '#obHeard', '#obReply', '#obLabel', '#obValue']) $(id).textContent = '';
  $('#obType').hidden = true; $('#obKb').setAttribute('aria-expanded', 'false');
  paintOnboard();
  mountGreeting(null);
  if (!d.open) d.showModal();
  d.focus(); // the dialog itself, so no control starts with a focus ring; Space still starts
  try { obMorph = mountMorph($('#obGreet'), { phrases: greetings() }); } catch (e) { console.warn('morph', e); $('#obGreet').textContent = greetings()[0]?.text || ''; }
}
/** The top half: the one touch that starts the setup; afterwards it quiets the app, or pauses and resumes listening. */
function obTap() {
  SND.unlock();
  if (!ob) return;
  if (ob.step == null) { fx('punch'); return obBegin(); }
  if (V.isSpeaking()) { V.stopSpeaking(); return; }
  if (micLive()) { fx('tick'); pauseMic(true); obState('listen'); return; }
  fx('punch'); startMic(); obState('listen');
}
/** The setup starts: the mic opens (and stays open), the first question is asked. */
function obBegin() {
  if (!ob || ob.step != null) return;
  ob.step = 'starting';
  if (CONT() || STT.browserSupported()) startMic();
  else { $('#obType').hidden = false; $('#obKb').setAttribute('aria-expanded', 'true'); }
  obAsk();
}
/** "Start fresh" on the first screen: an empty book (asking first when it holds real entries), then the setup. */
function obFresh() {
  if (!ob) return;
  const go2 = () => {
    for (const c of st.customers) removePhoto(c.id);
    st.customers = []; st.entries = []; st.orders = []; undoStack.length = 0; persist();
    fx('punch'); obBegin();
  };
  if (hasRealData()) confirmSheet(tt('startFreshQ'), tt('eraseAll'), go2); else go2();
}
/** Says a line of the setup after a short beat, never over the owner; resolves when said. */
async function obSay(text, lang) {
  if (!text) return;
  await sleep(PACE.beatMs);
  for (const t0 = Date.now(); talking && Date.now() - t0 < PACE.waitTalkMs;) await sleep(100);
  if (!ob || talking) return;
  await V.speak(text, lang, { quiet: true });
}
/**
 * The next question, said after the read-back of the last answer (prefix), in one breath. The question is written large on
 * top; the card below keeps the read-back until the owner speaks. Then it listens by itself and starts the silence clock.
 */
async function obAsk(prefix = '') {
  if (!ob) return;
  clearTimeout(ob.silenceT);
  const lang = ob.profile.lang || L();
  let q;
  try { q = voiceQuestion({ ...ob.profile, asked: ob.asked.size }, lang); } catch (e) { console.warn('onboard', e); q = null; }
  if (!q || q.step === 'done') return finishOnboarding(false, q, prefix);
  if (q.step !== ob.step) { ob.repeated = false; ob.misses = 0; }
  ob.step = q.step; ob.q = q; ob.asked.add(q.step);
  const d = $('#onboard');
  d.dataset.phase = 'ask'; d.dataset.step = q.step;
  $('#obShow').textContent = q.show || q.say;
  $('#obShow').lang = q.lang;
  $('#obPunch').setAttribute('aria-label', q.show || q.say);
  if (!prefix) { $('#obReply').textContent = ''; obState('listen'); }
  await obSay(prefix ? `${prefix} ${q.say}` : q.say, q.lang);
  if (!ob || ob.step !== q.step) return;
  if (!micLive() && !userPaused && (CONT() || STT.browserSupported())) startMic();
  obArmSilence();
}
function obArmSilence() { if (!ob) return; clearTimeout(ob.silenceT); ob.silenceT = setTimeout(obSilence, OB.silenceMs); }
/** Nothing said for OB.silenceMs: the question once more, then on with the sensible default (skip it). */
async function obSilence() {
  if (!ob?.q || ob.step == null) return;
  if (talking || !micLive()) return obArmSilence(); // the owner is talking, or listening is paused: wait
  if (!ob.repeated) {
    ob.repeated = true; obState('listen');
    await obSay(ob.q.say, ob.q.lang);
    return obArmSilence();
  }
  obSkip(ob.step);
}
/** Moves past a step with its default: the language stays, anything else is left for later (Settings has every field). */
function obSkip(step) {
  const lang = ob.profile.lang || L();
  ob.history.push({ profile: ob.profile });
  if (step === 'lang') { ob.profile = { ...ob.profile, needLang: false, answered: [...new Set([...(ob.profile.answered || []), 'lang'])] }; return obAsk(); }
  const r = answer(ob.profile, step, 'skip', lang);
  ob.profile = r.profile;
  obCard(step); obState('got');
  $('#obReply').textContent = r.reply;
  return obAsk(r.reply);
}
/** The owner started speaking: the silence clock stops; the card shows a quiet "listening". */
function obHearing() { if (!ob) return; clearTimeout(ob.silenceT); if (ob.step && ob.step !== 'starting') obState('hear'); }
/** Nothing usable was heard (noise, a dropped sentence, a "haan" to the read-back): listen on for the answer. */
function obListenAgain() { if (!ob?.q) return; obState($('#obValue').textContent ? 'got' : 'listen'); obArmSilence(); }
function obSetLang(code) {
  if (!isLang(code)) return;
  ob.profile = { ...ob.profile, lang: code };
  if (code !== st.settings.lang) { st.settings.lang = code; paintChrome(); paintOnboard(); V.refreshCaps(); }
}
/**
 * One answer, by voice (or typed). The first answer also picks the language. "galat / nahi" redoes the step before (or
 * asks this one again), "baad mein" skips, a lone "haan" to a read-back is let pass; anything else is the answer, read
 * back on the way to the next question. Twice not understood: on with the default.
 */
async function obAnswer(text, meta = {}) {
  if (!ob || ob.step == null || ob.step === 'starting') return;
  clearTimeout(ob.silenceT);
  const step = ob.step;
  let lang = ob.profile.lang || L();
  $('#obHeard').textContent = text;
  const reply = SPLIT.replyKind(text);
  if (reply === 'save') return obListenAgain(); // "haan" to the line just read back: the answer is still to come
  if (reply === 'cancel' && !(step === 'upi' && isSkip(text, 'upi'))) {
    fx('no');
    if (ob.history.length) ob.profile = ob.history.pop().profile; // that one again
    $('#obReply').textContent = ''; $('#obLabel').textContent = ''; $('#obValue').textContent = '';
    obState('listen');
    return obAsk(redoLine(lang));
  }
  if (!ob.langDone && step !== 'lang') { // the first answer's language is the app's; the question only when unclear
    ob.langDone = true;
    const g = langGuess(text, { current: lang, aiLang: meta.lang, aiProb: meta.prob });
    if (g.sure) { obSetLang(g.lang); lang = g.lang; }
    else ob.profile = { ...ob.profile, needLang: true, answered: (ob.profile.answered || []).filter((s) => s !== 'lang') };
  }
  let r;
  try { r = answer(ob.profile, step, text, lang); } catch (e) { console.warn('onboard', e); r = null; }
  if (!ob) return;
  if (r?.ok) {
    ob.history.push({ profile: ob.profile });
    ob.profile = { ...r.profile, needLang: step === 'lang' ? false : r.profile.needLang };
    if (step === 'lang') { obSetLang(r.profile.lang); lang = r.profile.lang; }
    obCard(step); obState('got'); fx('tick');
    $('#obReply').textContent = r.reply;
    return obAsk(r.reply);
  }
  if (++ob.misses >= 2) return obSkip(step);
  $('#obReply').textContent = r?.reply || '';
  obState('listen');
  await obSay(r?.reply || ob.q?.say, lang);
  obArmSilence();
}
function closeOnboarding() {
  if (ob) clearTimeout(ob.silenceT);
  ob = null; if (!CONT()) V.stopListening();
  try { obMorph?.stop(); } catch { /* already stopped */ }
  obMorph = null;
  const d = $('#onboard'); delete d.dataset.step; if (d.open) d.close();
}
/**
 * Saves the profile into settings and lands on home. done: the last voiceQuestion() result; prefix: the read-back of the
 * last answer. Home then says the read-back and that the book is ready, and listens.
 */
function finishOnboarding(skipped, done = null, prefix = '') {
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
  micAllowed ||= started; // the setup used the mic: home listens from here on
  paintChrome(); go('home');
  if (skipped) return;
  const lang = L(), end = /[।.?]$/.test(done?.show || '') ? '' : (['hi', 'bn', 'or', 'pa'].includes(lang) ? '।' : '.');
  speak([prefix, `${done?.show || tt('ready')}${end}`, t('cueOn', lang)].filter(Boolean).join(' '), lang, { beat: true });
}

// ---------- demo: a scripted pitch that plays on a copy of the data ----------
export const DEMO = {
  hi: ['Ramesh bhau, do kilo chawal, ek sau bees, udhaar mein likh do', 'haan', 'Imran ne paanch sau jama kiye', 'haan', 'naya grahak Suresh Pawar', 'haan',
    'Suresh ko pachaas rupaye ka doodh udhaar', 'haan', 'sabka kitna baaki hai', 'Ramesh ko yaad dilao'],
  mr: ['रमेशला दोन किलो तांदूळ एकशे वीस रुपये उधार', 'हो', 'इमरानने पाचशे रुपये भरले', 'हो', 'नवीन ग्राहक सुरेश पवार', 'हो',
    'सुरेशला पन्नास रुपयांचे दूध उधार', 'हो', 'सगळ्यांचे किती बाकी', 'रमेशला आठवण करा'],
  en: ['Ramesh 2 kg rice 120 credit', 'yes', 'Imran paid 500', 'yes', 'new customer Suresh Pawar', 'yes', 'Suresh 50 rupees milk credit', 'yes', 'total balance', 'remind Ramesh'],
};
async function runDemo({ speed = 1 } = {}) {
  if (demo) { demo.stop = true; return; }
  pauseMic(false); resetCard();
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
      while (V.isSpeaking() && !demo.stop) await sleep(100); // the reply is heard out before the next line
      await sleep(900 / speed);
    }
    if (!demo.stop) await sleep(2200 / speed);
  } finally {
    if ($('#sheet').open) $('#sheet').close();
    replace(demo.snapshot, { persist: false }); undoStack.length = 0; undoStack.push(...demo.undo);
    freeze(false); demo = null; resetCard();
    delete document.body.dataset.demo; $('#demoBar').hidden = true; stageShow(false);
    paintChrome(); go('home'); syncListening();
  }
}

// ---------- listening ----------
// On home the app listens all the time (voice.js startContinuous): no tap starts a sentence. A tap on the top half, or
// Space, pauses or resumes, and the quiet mic icon on top shows which. Other screens rest the mic; the dock's mic turns
// it on there. It starts by itself once onboarding is done and the microphone is allowed.
const CONT = () => typeof V.startContinuous === 'function';
let listenState = 'off';     // voice.js onListening: 'on' | 'paused' | 'off' (no mic, or not allowed)
let listenWhy = '';          // why it is paused or off: 'user' | 'speaking' | 'script' | 'hidden' | 'not-allowed' ...
let started = false;         // startContinuous() was called
let userPaused = false;      // the owner paused it
let micAllowed = false;      // the microphone is allowed (the permission, or the owner asked to listen)
let awayOn = false;          // the owner turned listening on on a screen other than home
/** Paused by voice.js itself for a moment (a reply playing, the demo's sentence, the page hidden): still listening, as the owner sees it. */
const engineHeld = () => listenState === 'paused' && ['speaking', 'script', 'hidden'].includes(listenWhy);
const micLive = () => (CONT() ? listenState === 'on' || (engineHeld() && !userPaused) : V.isListening());
function startMic() {
  userPaused = false; micAllowed = true;
  if (!CONT()) return V.listen();
  if (!started) { started = true; return V.startContinuous(); }
  return V.resumeContinuous();
}
function pauseMic(byOwner = true) {
  if (byOwner) userPaused = true;
  if (!CONT()) return V.stopListening();
  if (started) V.pauseContinuous();
}
/** Home listens unless the owner paused it; another screen listens only when the owner turned it on there. */
function syncListening() {
  // The board listens through the live stream itself; the old recognizer stays paused while it is on screen.
  if (BOARD.active()) { if (started && (listenState === 'on' || engineHeld())) V.pauseContinuous(); return; }
  if (!CONT() || demo || ob) return;
  const home = route().name === 'home';
  if (home) awayOn = false;
  const want = micAllowed && !userPaused && st.settings.autoListen !== false && (home || awayOn);
  const on = listenState === 'on' || engineHeld();
  if (want && !on) { if (!started) { started = true; V.startContinuous(); } else V.resumeContinuous(); }
  else if (!want && started && on) V.pauseContinuous();
}
/** The top half, or Space on home: pause or resume. */
function toggleListening() {
  SND.unlock();
  if (micLive()) { fx('tick'); pauseMic(true); return; }
  fx('punch'); OD.keepAwake(st.settings.awake); startMic();
}
/** The dock's mic on other screens: listen here too, or rest again. */
function tapMic() {
  SND.unlock();
  if (micLive()) { fx('tick'); awayOn = false; pauseMic(route().name === 'home'); return; }
  fx('punch'); OD.keepAwake(st.settings.awake); awayOn = route().name !== 'home'; startMic();
}
function onListening(state, why = '') {
  listenState = state === 'on' || state === 'paused' ? state : 'off';
  listenWhy = why || '';
  if (state === 'off' && why === 'not-allowed') micAllowed = false;
  if (state === 'on') micAllowed = true;
  paintMic();
  if (ob?.step && ob.step !== 'starting') {
    const a = $('#obAns')?.dataset.state || 'listen';
    obState(a);
    if (state === 'off' && why === 'not-allowed') { $('#obType').hidden = false; $('#obKb').setAttribute('aria-expanded', 'true'); }
  }
}
function paintMic() {
  const live = micLive();
  document.body.dataset.mic = live ? 'live' : '';
  SPLIT.mic(live ? 'on' : CONT() && (listenState === 'paused' || (userPaused && started)) ? 'paused' : 'off');
  if (!live) SPLIT.resume(); // nothing more will be heard: a ring that waited goes on
  for (const m of [$('#mic'), $('#obPunch')]) if (m) { m.classList.toggle('live', live); m.setAttribute('aria-pressed', live); }
  const om = $('#obMic'); if (om) om.dataset.state = live ? 'on' : 'off';
  $('#mic').setAttribute('aria-label', live ? tt('micPause') : tt('micResume'));
}

// ---------- chrome ----------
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
  // A restaurant keeps its menu one tap away; a kirana its calendar.
  const nav2 = $('#nav2'), menuNav = isRestaurant();
  nav2.dataset.go = menuNav ? 'menu' : 'calendar';
  nav2.querySelector('.ni').dataset.ic = menuNav ? 'book-open' : 'calendar-days';
  nav2.querySelector('[data-t]').dataset.t = menuNav ? 'menu' : 'calendar';
  $$('[data-t]').forEach((el) => (el.textContent = tt(el.dataset.t)));
  $$('[data-ic]').forEach((el) => (el.innerHTML = icon(el.dataset.ic)));
  document.body.dataset.biz = menuNav ? 'restaurant' : 'kirana';
  paintMic();
}
/** Back to no card, no options, nothing pending (a new book, the end of the demo). */
function resetCard() {
  pending = null; draft = null; orderCard = null; vague = []; heard = ''; lastSave = 0; waiting = [];
  SPLIT.waiting([]); SPLIT.clearCard(); SPLIT.clearUndo(); LIVE.end(); SPLIT.top('idle');
}

function init() {
  // Settings written before v6: the language the owner has been using is their default; the book has no menu or orders.
  if (!isLang(st.settings.defaultLang) && st.settings.onboarded) st.settings.defaultLang = st.settings.lang || 'hi';
  st.menu ||= []; st.orders ||= [];
  LIVE.init({ setLang, restartIn: (l) => V.restartIn(l), listening: () => micLive(), onPin: () => { fx('tick'); if (LIVE.isActive()) paintLive(stage.text); } });
  SPLIT.init({ onCancel: () => cancelPending(L(), true), onUndo: () => doUndo(L()), onRow: orderRow, onWaiting: bringWaiting });
  V.initVoice({
    onInterim,
    onUtterance,
    onListening,
    onSentence,
    onVoiceStatus: () => paintVoiceNow(),
    onLangHeard: (h) => { if (!ob) LIVE.langHeard(h); },
    onState: () => { if (!CONT()) paintMic(); },
    onSpeak: (text) => { if (!ob) bubble(null, text); },
    onBargeIn: () => { if (ob) obListenAgain(); },
    onError: (e) => {
      if (e === 'nomic') { toast(tt('noMic'), 4500); if (ob) { $('#obType').hidden = false; $('#obIn').focus(); } else toggleSearch(true); return; }
      if (e === 'nokey') return toast(`${tt('keyNotSet')} · ${tt('fallback')}`);
      if (e === 'nolocal') return toast(`${tt('localSpeech')}: ${tt('sUnavailable')}`);
      if (e === 'not-allowed' || e === 'audio-capture') { micAllowed = false; paintMic(); if (ob) { $('#obType').hidden = false; $('#obKb').setAttribute('aria-expanded', 'true'); obState('listen'); } return toast(tt('noMic'), 4500); }
      toast(String(e), 3500);
    },
  });
  soundOn(st.settings.sound !== false);
  paintChrome();
  $('#brand').onclick = () => go('home');
  $('#setBtn').onclick = openSettings;
  $('#kbBtn').onclick = () => toggleSearch();
  $('#stage').onclick = () => stageShow(false); // the reply over another screen goes away when touched
  $('#demoStop').onclick = () => { if (demo) demo.stop = true; };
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
      if (obd.open) { e.preventDefault(); obTap(); } else if (!e.target.closest('dialog')) { if (BOARD.active()) return; e.preventDefault(); if (onHome()) toggleListening(); else tapMic(); }
    }
    if (e.key === 'Escape' && onHome() && pending && !$('#sheet').open && !obd.open) cancelPending(L(), true);
  });
  render();
  loadPhotos().then((n) => n && render());
  if (needsOnboarding(st.settings)) startOnboarding();
  V.refreshCaps().then(() => {
    if (WA.useConfig(V.caps().cfg)) render(); // the server can send WhatsApp: the send buttons appear
    // Open the app and start talking: when the mic is already allowed, listen right away, all the time on home.
    navigator.permissions?.query?.({ name: 'microphone' }).then((p) => {
      const check = () => { if (p.state === 'granted') { micAllowed = true; syncListening(); } else if (p.state === 'denied') { micAllowed = false; paintMic(); } };
      check(); p.onchange = check;
    }).catch(() => {});
  });
  if ('speechSynthesis' in window) speechSynthesis.getVoices();
  if (st.settings.awake) { OD.keepAwake(true); document.addEventListener('pointerdown', () => OD.keepAwake(st.settings.awake), { once: true }); }
  OD.persistStorage();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
init();

// Test and demo hook: sends text through the same pipeline as the mic.
window.bolkhata = {
  /** A sentence as if voice.js found its endpoint (onUtterance). */
  hear: (txt, meta) => onUtterance(txt, { ...(meta || {}), via: 'sim' }),
  /** Words still coming in (onInterim): a preview, nothing is read from them. */
  interim: (txt) => onInterim(txt),
  /** Typed text, as from the keyboard. */
  type: (txt) => handleText(txt, 'type'),
  stream: (txt, wordMs = 60) => V.stream(txt, { wordMs }),
  sense: () => stage.sense,
  split: () => SPLIT.snapshot(),
  listening: () => ({ state: listenState, started, userPaused, allowed: micAllowed, live: micLive() }),
  toggleListening: () => toggleListening(),
  /** Ends the sentence being spoken now, without waiting for the pause. */
  endSentence: () => V.endSentence?.(),
  /** voice.js endpoint timings (tests may lengthen them on slow machines). */
  vad: V.VAD,
  /** v8 pacing and onboarding timings (tests shorten them), and the end hint the engine has now. */
  pace: PACE, obTimes: OB, endHint: () => V.endHintNow?.() ?? null,
  demo: (o) => runDemo(o),
  state: () => st, go, lang: (code) => { LIVE.forget(); return setLang(code); },
  interpret: (x) => interpret(x, st.customers, senseOpts()),
  voice: () => ({ listening: micLive(), provider: V.providerId(), local: V.local() }),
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
    const d = $('#onboard');
    if (step === 'hello') { clearTimeout(ob.silenceT); ob.step = null; ob.q = null; d.dataset.phase = 'hello'; delete d.dataset.step; $('#obShow').textContent = ''; return 'hello'; }
    const answered = { lang: [], shop: ['lang'], owner: ['lang', 'shop'], upi: ['lang', 'shop', 'owner'] }[step] || ['lang'];
    const q = voiceQuestion({ lang: L(), answered, needLang: step === 'lang' }, L());
    ob.step = q.step; ob.q = null; d.dataset.phase = 'ask'; d.dataset.step = q.step;
    $('#obShow').textContent = q.show || q.say || '';
    $('#obReply').textContent = reply; $('#obHeard').textContent = heard;
    $('#obLabel').textContent = heard ? tt(OB_LABEL[q.step] || 'shop') : ''; $('#obValue').textContent = heard;
    obState(heard ? 'got' : 'listen');
    return q.step;
  },
};
