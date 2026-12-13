// The home screen's two halves (docs/CONTRACTS-v7.md, paced by docs/CONTRACTS-v8.md).
//   Top:    from the first words, what is understood and the options to pick from; after a question, the answer,
//           large; idle, today's totals and the greeting, small. A tap on it pauses or resumes listening.
//   Bottom: calm while the owner speaks (a quiet listening cue); the card only once the sentence is final and read. The
//           card waits: "haan" or a tap saves, "nahi" or the x clears. A new deal while a card waits keeps the older one
//           above as "waiting". The countdown ring comes back only with Settings > Save by itself (6 s). Undo after a save.
// Both halves keep one height. Content changes by opacity and transform only, so nothing on screen jumps.
//
// The state lives here, not in the DOM: a re-render of home (language switch, view transition) paints the same halves
// again through mount(). app.js decides what to show; this file shows it and keeps the timers. No DOM at import time,
// so the pure parts load in node tests.
import { $, esc, tt, icon } from './ui.js';

export const COUNTDOWN_MS = 6000; // only when the owner turned on "Save by itself after a pause"
export const UNDO_MS = 5000;

const M = {
  top: 'idle',     // 'idle' | 'live' | 'say'
  say: null,       // { html, kind: 'answer' | 'thinking' | 'note' | 'done', lang, len }
  kind: '',        // the understanding on top: the kind (icon and word) ...
  scene: '',       // ... and the picture of the deal, or the one question a card is waiting on
  dkind: '', firm: false, // the deal's kind (its colour) and whether it is settled
  ask: null,       // { text, lang }: that question
  card: null,      // { html, mode: 'count' | 'wait' | 'fill' | 'preview' | 'order', kind }
  waiting: [],     // [{ html, key, kind }]: older cards kept above the active one, newest last
  hear: '',        // '' | 'on' (the owner is speaking: a quiet cue, no card yet) | 'read' (the sentence is being read)
  mic: 'off',      // 'on' | 'paused' | 'off'
  undoUntil: 0,
};
const cd = { total: 0, left: 0, at: 0, timer: 0, tick: 0, done: null, held: false };
let sayT = 0, undoT = 0;
const hooks = { onUndo: () => {}, onCancel: () => {}, onRow: () => {}, onWaiting: () => {} };
export function init(h) { Object.assign(hooks, h); }

const doc = () => typeof document !== 'undefined';
const el = (s) => (doc() ? $(s) : null);

// ---------- pure helpers (tested in node) ----------
/**
 * What the card for an entry draft needs. draft: { type, amount, customerId, newName }; known: the customer exists.
 * missing: 'customer' | 'amount' | null. firm: complete, an existing customer, a credit or payment: it may save by itself.
 * A new name waits for "haan" or a tap: a misheard name must not become a customer on its own.
 */
export function entryState(draft, known) {
  const amount = Number(draft?.amount) || 0;
  const missing = !known && !draft?.newName ? 'customer' : !(amount > 0) ? 'amount' : null;
  const firm = !missing && !!known && (draft.type === 'credit' || draft.type === 'payment');
  return { missing, firm, mode: missing ? 'fill' : firm ? 'count' : 'wait' };
}
/** Answer text size by length: short answers read big, long ones still fit the top half. */
export const sayLen = (text) => { const n = String(text || '').length; return n <= 48 ? 's' : n <= 120 ? 'm' : 'l'; };
/** Seconds shown in the ring: 3, 2, 1. */
export const secondsLeft = (ms) => Math.max(1, Math.ceil(ms / 1000));

// ---------- "haan" and "nahi" for a waiting card, in all 11 languages ----------
// Whole replies only (a few words, nothing else of substance): "haan likh do", "theek hai", "nahi rehne do". A sentence
// with a name or a number in it is read as a sentence (a correction, or a new deal), never as a yes or a no.
const SAVE_PHRASES = `haan|han|haa|ha|haanji|theek hai|thik hai|theek|thik|ok|okay|save|save karo|save kar do|ho gaya|hogaya|likh do|likho|likh lo|likh dijiye|sahi|sahi hai|bilkul|chalega|done
  |हाँ|हां|हा|हाँजी|हांजी|ठीक है|ठीक|सेव|सेव करो|सेव कर दो|हो गया|लिख दो|लिखो|लिख लो|लिख दीजिए|सही|सही है|बिल्कुल|बिलकुल|चलेगा
  |yes|yeah|yep|correct|right|write it|save it|thats right|that is right|go ahead|confirm
  |हो|होय|बरोबर|ठीक आहे|सेव्ह|झालं|झाले|लिहा|लिहून घ्या|चालेल|ho|hoy|barobar|zala|jhala|liha
  |হ্যাঁ|হাঁ|ঠিক আছে|ঠিক|সেভ|হয়ে গেছে|লিখে দাও|লিখে রাখো|লেখো|আচ্ছা|একদম
  |అవును|ఔను|సరే|సరి|ఓకే|సేవ్|అయిపోయింది|రాసుకో|రాయండి|రాయి|అలాగే
  |ஆமா|ஆமாம்|சரி|ஓகே|சேவ்|முடிஞ்சது|எழுதிக்கோ|எழுதுங்க|எழுது|சரிதான்
  |હા|હાં|બરાબર|ઠીક છે|સેવ|થઈ ગયું|લખી દો|લખો|ચાલશે
  |ಹೌದು|ಸರಿ|ಓಕೆ|ಸೇವ್|ಆಯ್ತು|ಬರೆದುಕೊಳ್ಳಿ|ಬರೆದುಕೋ|ಬರೆಯಿರಿ|ಬರೆ
  |ହଁ|ହଉ|ଠିକ ଅଛି|ଠିକ୍ ଅଛି|ସେଭ|ହେଇଗଲା|ଲେଖିଦିଅ|ଲେଖ
  |അതെ|ശരി|ഓക്കേ|ഓകെ|സേവ്|കഴിഞ്ഞു|എഴുതിക്കോ|എഴുതൂ|ശരിയാണ്
  |ਹਾਂ|ਹਾਂਜੀ|ਠੀਕ ਹੈ|ਠੀਕ|ਸਹੀ|ਸੇਵ|ਹੋ ਗਿਆ|ਲਿਖ ਦਿਓ|ਲਿਖੋ|ਚੱਲੇਗਾ`;
const CANCEL_PHRASES = `nahi|nahin|nai|na|naa|no|mat|mat likho|mat likhna|galat|galat hai|cancel|rehne do|rahne do|chhodo|chodo|hatao|radd|radd karo
  |नहीं|नही|ना|मत|मत लिखो|मत लिखना|गलत|ग़लत|गलत है|ग़लत है|कैंसल|रहने दो|छोड़ो|छोडो|हटाओ|रद्द|रद्द करो
  |nope|wrong|dont|do not|not this|leave it|delete|delete it|scrap it
  |नाही|नको|चूक|चुकीचं|चुकीचे|राहू दे|काढा|nako|naahi|chuk
  |না|নাহ|বাতিল|ভুল|ক্যানসেল|থাক|লিখো না
  |వద్దు|కాదు|లేదు|తప్పు|క్యాన్సిల్|రద్దు|వద్దులే
  |இல்ல|இல்லை|வேண்டாம்|வேணாம்|தப்பு|தவறு|கேன்சல்|ரத்து
  |ના|નહીં|નહિ|ખોટું|રદ|કેન્સલ|રહેવા દો
  |ಬೇಡ|ಇಲ್ಲ|ಅಲ್ಲ|ತಪ್ಪು|ಕ್ಯಾನ್ಸಲ್|ರದ್ದು
  |ନା|ନାହିଁ|ଭୁଲ|ବାତିଲ|କ୍ୟାନସେଲ|ଥାଉ
  |വേണ്ട|ഇല്ല|അല്ല|തെറ്റ്|ക്യാൻസൽ|റദ്ദ്
  |ਨਹੀਂ|ਨਾ|ਨਹੀ|ਗਲਤ|ਗ਼ਲਤ|ਰੱਦ|ਕੈਂਸਲ|ਰਹਿਣ ਦਿਓ`;
const FILLER = new Set(['ji', 'jee', 'जी', 'bhai', 'भाई', 'bhaiya', 'भैया', 'please', 'sir', 'सर', 'ਜੀ', 'জি', 'గారు', 'அண்ணா', 'ભાઈ', 'ಅಣ್ಣ', 'ଭାଇ', 'ചേട്ടാ', 'hai', 'है']);
const words = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[’'`]/g, '').replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
const phraseSet = (list) => new Set(list.split('|').map((p) => words(p).join(' ')).filter(Boolean));
const SAVE_SET = phraseSet(SAVE_PHRASES), CANCEL_SET = phraseSet(CANCEL_PHRASES);
/** True when toks split wholly into phrases of set (up to three words each) and fillers. */
function covers(toks, set) {
  const ok = [true];
  for (let i = 1; i <= toks.length; i++) {
    ok[i] = false;
    for (let n = 1; n <= 3 && n <= i && !ok[i]; n++) {
      const p = toks.slice(i - n, i).join(' ');
      if (ok[i - n] && (set.has(p) || (n === 1 && FILLER.has(p)))) ok[i] = true;
    }
  }
  return toks.some((t) => !FILLER.has(t)) && ok[toks.length];
}
/** A whole reply to a waiting card: 'save' ("haan", "theek hai", "likh do", "ho gaya"...), 'cancel' ("nahi", "galat"...), or null. */
export function replyKind(text) {
  const toks = words(text);
  if (!toks.length || toks.length > 5) return null;
  if (covers(toks, SAVE_SET)) return 'save';
  if (covers(toks, CANCEL_SET)) return 'cancel';
  return null;
}

// ---------- painting ----------
function paintTop() {
  const top = el('#spTop'); if (!top) return;
  top.dataset.mode = M.top;
  top.dataset.ask = M.ask ? '1' : '';
  top.dataset.kind = M.dkind; top.dataset.firm = M.firm ? '1' : '';
  const k = el('#spKind'), sc = el('#spScene');
  if (k && k._html !== M.kind) { k.innerHTML = M.kind; k._html = M.kind; }
  const scene = M.ask ? `<p class="sp-q"${M.ask.lang ? ` lang="${esc(M.ask.lang)}"` : ''}>${esc(M.ask.text)}</p>` : M.scene;
  if (sc && sc._html !== scene) { sc.innerHTML = scene; sc._html = scene; }
  for (const l of top.querySelectorAll('.sp-layer')) {
    const on = l.dataset.layer === M.top;
    l.dataset.on = on ? '1' : '';
    l.inert = !on;
  }
  const s = el('#spSay');
  if (s) {
    const html = M.say?.html || '';
    if (s._html !== html) { s.innerHTML = html; s._html = html; }
    s.dataset.kind = M.say?.kind || '';
    s.dataset.len = M.say?.len || 's';
    if (M.say?.lang) s.lang = M.say.lang; else s.removeAttribute('lang');
  }
}
function paintMic() {
  const b = el('#spMic'); if (!b) return;
  b.dataset.state = M.mic;
  b.setAttribute('aria-pressed', String(M.mic === 'on'));
  b.setAttribute('aria-label', M.mic === 'on' ? tt('micPause') : tt('micResume'));
  paintCue();
  const split = el('#split'); if (split) split.dataset.mic = M.mic;
}
/** The calm bottom half: "speak" when idle, a quiet "listening" while the owner speaks, "reading" before the card comes. */
function paintCue() {
  const cue = el('#spCue');
  if (cue) cue.textContent = tt(M.hear === 'read' ? 'thinking' : M.hear === 'on' && M.mic === 'on' ? 'listening' : M.mic === 'on' ? 'cueOn' : M.mic === 'paused' ? 'cuePaused' : 'cueOff');
  const bot = el('#spBot'); if (bot) bot.dataset.hear = M.hear;
}
function rowHTML() {
  const m = M.card?.mode;
  if (m === 'count' || m === 'wait' || m === 'fill') {
    const hint = tt(m === 'fill' ? 'tapFill' : 'tapSave');
    return `<button type="button" class="sp-x" id="spCancel" aria-label="${esc(tt('cancel'))}" data-speak="${esc(tt('cancel'))}">${icon('x')}</button><p class="sp-hint">${esc(hint)}</p>`;
  }
  if (m === 'order') {
    const b = (id, ic, label) => `<button type="button" class="sp-act" id="${id}" data-row="${id}">${icon(ic)}<span>${esc(label)}</span></button>`;
    return `${b('spCash', 'banknote', tt('payCash'))}${b('spUpi', 'smartphone', tt('payUpi'))}${b('spKhata', 'notebook-pen', tt('onKhata'))}${b('spTable', 'hash', tt('table'))}`;
  }
  if (!M.card && M.undoUntil > Date.now()) return `<button type="button" class="sp-undo" id="spUndo">${icon('undo-2')}<span>${esc(tt('undoLast'))}</span></button>`;
  return '';
}
function paintBottom() {
  const bot = el('#spBot'); if (!bot) return;
  const mode = M.card ? 'card' : 'idle';
  bot.dataset.mode = mode;
  bot.dataset.card = M.card?.mode || '';
  for (const l of bot.querySelectorAll('.sp-layer')) { const on = l.dataset.layer === mode; l.dataset.on = on ? '1' : ''; l.inert = !on; }
  const box = el('#spCard');
  if (box) {
    const html = M.card?.html || '';
    if (box._html !== html) { box.innerHTML = html; box._html = html; if (M.card) paintRing(true); }
    box.dataset.kind = M.card?.kind || '';
  }
  const wait = el('#spWait');
  if (wait) {
    const html = M.card ? waitingHTML() : '';
    if (wait._html !== html) { wait.innerHTML = html; wait._html = html; for (const b of wait.querySelectorAll('[data-wait]')) b.onclick = (e) => { e.stopPropagation(); hooks.onWaiting(b.dataset.wait); }; }
    bot.dataset.waiting = M.card && M.waiting.length ? String(M.waiting.length) : '';
  }
  paintCue();
  const row = el('#spRow');
  if (row) {
    const html = rowHTML();
    if (row._html !== html) { row.innerHTML = html; row._html = html; wireRow(row); }
  }
}
function wireRow(row) {
  const x = row.querySelector('#spCancel'); if (x) x.onclick = () => hooks.onCancel();
  const u = row.querySelector('#spUndo'); if (u) u.onclick = () => { clearUndo(); hooks.onUndo(); };
  for (const b of row.querySelectorAll('[data-row]')) b.onclick = () => hooks.onRow(b.dataset.row);
}
/** The older cards above the active one, newest nearest to it; at most two shown, then a count. */
function waitingHTML() {
  const list = M.waiting.slice(-2), more = M.waiting.length - list.length;
  return `${more > 0 ? `<span class="sp-more">+${more}</span>` : ''}${list.map((w) => w.html).join('')}`;
}
/** The ring: its state for CSS, the seconds inside it. fresh: a new card element (its animation starts over). */
function paintRing(fresh = false) {
  const card = el('#spCard'); if (!card) return;
  const run = !!cd.timer || cd.held;
  card.dataset.cd = cd.held ? 'held' : cd.timer ? 'run' : '';
  const ring = card.querySelector('.cdring');
  if (!ring) return;
  ring.hidden = !run;
  if (fresh || !ring.style.getPropertyValue('--cd-ms')) {
    ring.style.setProperty('--cd-ms', `${cd.total || COUNTDOWN_MS}ms`);
    ring.style.setProperty('--cd-delay', `${-Math.max(0, (cd.total || 0) - remaining())}ms`);
    const arc = ring.querySelector('.cd');
    if (arc && run) { arc.style.animation = 'none'; void arc.getBoundingClientRect(); arc.style.animation = ''; } // start the drain over
  }
  const n = ring.querySelector('.ring-n');
  if (n) n.textContent = run ? String(secondsLeft(remaining())) : '';
}
/** Paints everything from the state: after home renders, or after a language switch. */
export function mount() { paintTop(); paintMic(); paintBottom(); }

// ---------- top half ----------
/** Shows a layer of the top half: 'idle' (totals and greeting), 'live' (understanding and options), 'say'. */
export function top(mode) {
  if (mode !== 'say') clearTimeout(sayT);
  M.top = mode;
  paintTop();
}
/**
 * Writes in the top half, large. kind: 'answer' (to a question), 'thinking', 'note' (a short line that fades back),
 * 'done' (what was saved). html is trusted markup from app.js; plain text goes through esc(). ms: after that long the
 * top half goes back to the card's understanding, or to idle (0 keeps it).
 */
export function say(text, { kind = 'answer', html = null, lang = null, ms = 0 } = {}) {
  clearTimeout(sayT);
  M.say = { html: html ?? `<p class="sp-text">${esc(text)}</p>`, kind, lang, len: sayLen(text) };
  M.top = 'say';
  paintTop();
  if (ms > 0) sayT = setTimeout(() => { if (M.top === 'say' && M.say?.kind === kind) { M.top = M.card ? 'live' : 'idle'; paintTop(); } }, ms);
}
export const topMode = () => M.top;
export const sayKind = () => (M.top === 'say' ? M.say?.kind || null : null);

/** The understanding on top: the kind (icon and word) and the picture of the deal. Redrawn only when changed. */
export function understand(kindHTML, sceneHTML, { kind = '', firm = false } = {}) {
  M.kind = kindHTML || ''; M.scene = sceneHTML || ''; M.ask = null; M.dkind = kind || ''; M.firm = !!firm;
  paintTop();
}
/** The one short question a card is waiting on, written where the picture of the deal was; the options stay under it. */
export function ask(text, lang = null) {
  M.ask = { text, lang };
  M.top = 'live';
  paintTop();
}
export const asking = () => M.ask?.text || null;

// ---------- mic state ----------
/** 'on' | 'paused' | 'off' (no mic, or not allowed yet). */
export function mic(state) { M.mic = state; paintMic(); }
export const micState = () => M.mic;

// ---------- bottom half: the card ----------
/**
 * Puts one card in the bottom half. mode: 'count' (complete and firm: saves after the countdown), 'wait' (complete but
 * waits for "haan" or a tap), 'fill' (missing something), 'preview' (while the owner is still speaking), 'order' (an open
 * order: pay, khata and table in the row). A card replaces the undo offer.
 */
export function card(html, { mode = 'count', kind = '' } = {}) {
  if (mode !== 'preview') clearUndo(false);
  M.card = { html, mode, kind };
  paintBottom();
}
/** The bottom half back to the calm cue. */
export function clearCard() {
  stopCountdown();
  M.card = null;
  paintBottom();
}
export const cardMode = () => M.card?.mode || null;
/** The older cards kept above the active one (app.js owns them; html from views.waitHTML, key to bring one back). */
export function waiting(list = []) { M.waiting = list.map((w) => ({ html: w.html, key: String(w.key), kind: w.kind || '' })); paintBottom(); }
export const waitingCount = () => M.waiting.length;
/** The owner is speaking ('on'), the sentence is being read ('read'), or neither (''): the calm cue says which. */
export function hearing(state = '') { M.hear = state === 'on' || state === 'read' ? state : ''; paintCue(); }
export const hearingState = () => M.hear;
export const hasCard = () => !!M.card && M.card.mode !== 'preview';

// ---------- the countdown ----------
const remaining = () => (cd.held || !cd.timer ? cd.left : Math.max(0, cd.left - (Date.now() - cd.at)));
function arm() {
  cd.at = Date.now();
  cd.timer = setTimeout(fire, cd.left);
  clearInterval(cd.tick);
  cd.tick = setInterval(() => paintRing(), 200);
}
function fire() {
  const done = cd.done;
  stopCountdown();
  try { done?.(); } catch (e) { console.warn('countdown', e); }
}
/** Starts the ring on the card on screen; done() runs when it runs out. A new countdown replaces the old one. */
export function countdown(ms = COUNTDOWN_MS, done) {
  stopCountdown();
  Object.assign(cd, { total: ms, left: ms, done, held: false });
  arm();
  paintRing(true);
}
/** The owner started speaking: the ring waits for what they say. */
export function hold() {
  if (!cd.timer) return false;
  cd.left = remaining();
  clearTimeout(cd.timer); clearInterval(cd.tick); cd.timer = 0; cd.held = true;
  paintRing();
  return true;
}
/** What they said was not about the card: the ring goes on from where it stopped. */
export function resume() {
  if (!cd.held) return false;
  cd.held = false;
  arm();
  paintRing();
  return true;
}
export function stopCountdown() {
  clearTimeout(cd.timer); clearInterval(cd.tick);
  Object.assign(cd, { timer: 0, tick: 0, held: false, done: null, left: 0 });
  paintRing();
}
export const countdownState = () => ({ running: !!cd.timer, held: cd.held, left: Math.round(remaining()) });

// ---------- undo ----------
/** After a save: a small undo for ms in the bottom row. Speaking "undo" works longer; this is the visible one. */
export function offerUndo(ms = UNDO_MS) {
  clearTimeout(undoT);
  M.undoUntil = Date.now() + ms;
  paintBottom();
  undoT = setTimeout(() => { M.undoUntil = 0; paintBottom(); }, ms);
}
export function clearUndo(paint = true) { clearTimeout(undoT); M.undoUntil = 0; if (paint) paintBottom(); }
export const undoOpen = () => M.undoUntil > Date.now();

/** Test hook: the halves as the owner sees them. */
export function snapshot() {
  return { top: M.top, say: M.top === 'say' ? M.say?.kind : null, ask: M.ask?.text || null, card: M.card?.mode || null, kind: M.card?.kind || null, mic: M.mic, undo: undoOpen(), countdown: countdownState(),
    waiting: M.waiting.length, hear: M.hear };
}
