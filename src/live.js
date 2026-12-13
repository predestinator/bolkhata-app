// The listening session. While the owner speaks: the suggestion rail (people, things to do, amounts, dishes), the hints
// the owner pins by tapping a chip, and the language being confirmed. After the sentence, while its card waits in the
// bottom half, the rail keeps the options for that sentence and marks the ones on the card (settle()); a tap then
// changes the card (app.js) instead of pinning a hint.
//
// Hints never stop listening and never lock the result: the final reading (interpret / senseDeal opts.hints) uses them to
// fill gaps and settle ambiguity, and explicit words still win. Suggestions are rules (suggest.js), recomputed on every
// interim result; the AI's closed-set probabilities (understand) are merged in when they arrive, for the text they were for.
//
// Language: evidence (script, words, the AI listener, voice.js onLangHeard) goes to langDecision(). A confirmed switch
// mid-sentence switches the app and restarts the recognizer in that language; a language that could not be confirmed by
// the end of the sentence gives way to the owner's default language. A quiet note by the language button names the
// language being confirmed, in its own script.
import { st } from './store.js';
import { suggest } from './suggest.js';
import { langDecision } from './langpolicy.js';
import { understand, cancelUnderstand } from './understand.js';
import { scriptLang, isLang, LANG } from './langs.js';
import { $, L, tt, cust, isRestaurant } from './ui.js';
import { chipHTML } from './stage.js';

const S = {
  hints: {}, t0: 0, text: '', sugg: null, ai: null, aiFor: '',
  ev: [], cand: null, foreign: false, noteT: 0,
  active: false, // a sentence is being spoken
  card: null,    // the values on the card waiting in the bottom half: { customerId, kind, amount, items }
};
let deps = { setLang: () => false, restartIn: () => {}, onPin: () => {}, understand, listening: () => false };
export function init(d) { deps = { ...deps, ...d }; }

export const hints = () => S.hints;
/** True when the owner pinned something this sentence. */
export const hasHints = () => Object.keys(S.hints).length > 0;
const sinceStart = (now = Date.now()) => (S.t0 ? now - S.t0 : 0);
const fallback = () => (isLang(st.settings.defaultLang) ? st.settings.defaultLang : 'en');

/** A new sentence starts: no hints, no suggestions yet; the rail keeps its space so the ticket does not move. */
export function begin(now = Date.now()) {
  S.hints = {}; S.t0 = now; S.text = ''; S.sugg = null; S.ai = null; S.aiFor = '';
  shown = []; // a new sentence: its chips come in fresh
  S.cand = null; S.foreign = false; S.active = true;
  S.ev = S.ev.filter((e) => e.source === 'words').slice(-3);
  renderRail();
}

function ctx() {
  return { customers: st.customers, entries: st.entries, menu: st.menu || [], business: isRestaurant() ? 'restaurant' : 'kirana', lang: L(), hints: S.hints, now: new Date() };
}

/** Every interim result: new suggestions, the rail, script evidence for the language. */
export function interim(text) {
  S.text = text || '';
  try { S.sugg = S.text ? suggest(S.text, ctx()) : null; } catch (e) { console.warn('suggest', e); S.sugg = null; }
  askAI(S.text);
  renderRail();
  const sc = scriptLang(S.text);
  // Devanagari (Hindi or Marathi) and Latin letters (Hinglish) are told apart by words at the end of the sentence;
  // a script of its own (Bengali, Tamil, ...) is evidence at once.
  if (sc && sc !== 'hi' && sc !== 'en') addEvidence({ lang: sc, prob: 1, ms: sinceStart(), source: 'script' });
}

// ---------- AI probabilities (understand), merged into the rules' suggestions ----------
// understand() debounces and supersedes by itself; only the answer for the latest words is kept.
let aiSeq = 0;
function askAI(text) {
  if (!deps.understand || !text || !S.active || text.split(/\s+/).length < 2) return;
  const seq = ++aiSeq;
  (async () => {
    try {
      const r = await deps.understand(text, {
        lang: L(),
        people: st.customers.slice(0, 100).map((c) => ({ id: c.id, name: c.name })),
        items: (st.menu || []).slice(0, 200).map((m) => ({ id: m.id, name: m.name?.en || m.name })),
        kinds: isRestaurant() ? ['order', 'credit', 'payment', 'balance', 'remind', 'close'] : ['credit', 'payment', 'balance', 'remind', 'register', 'close'],
      });
      if (seq !== aiSeq || !r || !S.active) return;
      S.ai = r; S.aiFor = text;
      renderRail();
    } catch { /* no AI: the rules alone */ }
  })();
}

/** The rules' suggestions with the AI's probabilities folded in (only while the AI answer still fits the words). */
export function merged() {
  const s = S.sugg ? { people: [...S.sugg.people], actions: [...S.sugg.actions], amounts: [...S.sugg.amounts], items: [...(S.sugg.items || [])] }
    : { people: [], actions: [], amounts: [], items: [] };
  const ai = S.ai && S.text.startsWith(S.aiFor) ? S.ai : null;
  if (ai) {
    const who = ai.customer?.choice && ai.customer.choice !== 'none' ? ai.customer : null;
    if (who && (who.prob ?? 0) >= 0.4 && cust(who.choice)) {
      const hit = s.people.find((p) => p.id === who.choice);
      if (hit) hit.score = Math.max(hit.score || 0, who.prob); else s.people.push({ id: who.choice, score: who.prob, why: 'ai' });
    }
    for (const [kind, p] of Object.entries(ai.kind?.probabilities || {})) {
      if (kind === 'none' || p < 0.3) continue;
      const hit = s.actions.find((a) => a.kind === kind);
      if (hit) hit.score = Math.max(hit.score || 0, p); else s.actions.push({ kind, score: p });
    }
    for (const [id, p] of Object.entries(ai.items || {})) {
      if (p < 0.5 || !(st.menu || []).some((m) => m.id === id)) continue;
      const hit = s.items.find((i) => i.id === id);
      if (hit) hit.score = Math.max(hit.score || 0, p); else s.items.push({ id, score: p, qty: 1 });
    }
    const by = (a, b) => (b.score || 0) - (a.score || 0);
    s.people.sort(by); s.actions.sort(by); s.items.sort(by);
  }
  return { people: s.people.slice(0, 3), actions: s.actions.slice(0, 3), amounts: s.amounts.slice(0, 3), items: s.items.slice(0, isRestaurant() ? 5 : 0) };
}

// ---------- the rail ----------
/** Pinned first in each group, then the suggestions; restaurants lead with dishes. */
function chips() {
  const m = merged(), h = S.card && !S.active ? S.card : S.hints, out = [];
  const group = (kind, pinnedList, list, idOf) => {
    const seen = new Set();
    for (const x of pinnedList) { seen.add(idOf(x)); out.push(chipHTML(kind, x, true)); }
    for (const x of list) if (!seen.has(idOf(x))) { seen.add(idOf(x)); out.push(chipHTML(kind, x, false)); }
  };
  const people = () => group('person', h.customerId && cust(h.customerId) ? [cust(h.customerId)] : [], m.people, (x) => x.id);
  const kinds = () => group('kind', h.kind ? [{ kind: h.kind }] : [], m.actions, (x) => x.kind);
  const amounts = () => group('amount', h.amount ? [{ value: h.amount }] : [], m.amounts, (x) => String(x.value));
  const items = () => group('item', (h.items || []).map((i) => ({ id: i.id, qty: i.qty })), m.items, (x) => x.id);
  // Once a card waits, only options that can change it: no kinds or amounts for an order, credit or payment for an entry.
  if (S.card && !S.active) {
    if (S.card.kind === 'order') { items(); return out; }
    m.actions = m.actions.filter((a) => a.kind === 'credit' || a.kind === 'payment');
  }
  if (isRestaurant()) { items(); people(); kinds(); amounts(); } else { people(); kinds(); amounts(); items(); }
  return out;
}

/** How long a chip stays on screen at least, unless a better match of the same kind takes its place (v8: no flicker). */
export const CHIP_MIN_MS = 600;
/**
 * Steady chips (pure). prev: what the rail shows, in screen order, [{ key, html, since }]; next: what the reading suggests
 * now, [{ key, html }]. A chip that stays keeps its place; a chip no longer suggested stays until it has been on screen
 * minMs, unless a new chip of the same kind (person, kind, amount, item) takes its place, right where it was; other new
 * chips go after the ones on screen. Nothing already shown moves.
 */
export function steady(prev, next, now = Date.now(), minMs = CHIP_MIN_MS) {
  const kindOf = (k) => k.slice(0, k.indexOf(':'));
  const want = new Map(next.map((c) => [c.key, c]));
  const had = new Set(prev.map((p) => p.key));
  const fresh = next.filter((c) => !had.has(c.key)), byKind = {};
  for (const c of fresh) (byKind[kindOf(c.key)] ||= []).push(c);
  const out = [], placed = new Set();
  for (const p of prev) {
    if (want.has(p.key)) { out.push({ ...want.get(p.key), since: p.since }); continue; }
    const rep = byKind[kindOf(p.key)]?.shift();
    if (rep) { out.push({ ...rep, since: now }); placed.add(rep.key); continue; }
    if (now - p.since < minMs) out.push({ key: p.key, html: p.html, since: p.since, linger: true });
  }
  for (const c of fresh) if (!placed.has(c.key)) out.push({ ...c, since: now });
  return out;
}

/** Keyed update: a chip that stays keeps its element (and place); new chips fade in; only changed chips are redrawn. */
function reconcile(box, list) {
  const have = new Map([...box.children].map((el) => [el.dataset.hint, el]));
  let prev = null;
  for (const { key, html } of list) {
    let el = have.get(key);
    if (el && el._html !== html) { const t = document.createElement('template'); t.innerHTML = html; const fresh = t.content.firstElementChild; fresh.classList.add('still'); el.replaceWith(fresh); el = fresh; el._html = html; }
    if (!el) { const t = document.createElement('template'); t.innerHTML = html; el = t.content.firstElementChild; el._html = html; }
    have.delete(key);
    const want = prev ? prev.nextElementSibling : box.firstElementChild;
    if (want !== el) box.insertBefore(el, want);
    prev = el;
  }
  for (const el of have.values()) el.remove();
}

let raf = 0, shown = [], lingerT = 0;
/** The chips on screen now (keys in order), for tests. */
export const railKeys = () => shown.map((c) => c.key);
export function renderRail(now = false) {
  const draw = () => {
    raf = 0;
    const t = Date.now();
    shown = steady(shown, S.active || S.card || hasHints() ? chips() : [], t);
    clearTimeout(lingerT);
    const due = shown.filter((c) => c.linger).map((c) => c.since + CHIP_MIN_MS);
    if (due.length) lingerT = setTimeout(() => renderRail(), Math.max(0, Math.min(...due) - t) + 5);
    const box = typeof document !== 'undefined' && $('#rail');
    if (box) { reconcile(box, shown); box.dataset.n = box.children.length; }
  };
  if (now || typeof requestAnimationFrame !== 'function') { globalThis.cancelAnimationFrame?.(raf); return draw(); }
  if (!raf) raf = requestAnimationFrame(draw);
}

/** A chip was tapped: pin it, or unpin it when it was pinned. Listening goes on. */
export function toggle(key) {
  const i = key.indexOf(':'), kind = key.slice(0, i), val = key.slice(i + 1), h = S.hints;
  if (kind === 'person') { if (h.customerId === val) delete h.customerId; else h.customerId = val; }
  else if (kind === 'kind') { if (h.kind === val) delete h.kind; else h.kind = val; }
  else if (kind === 'amount') { const n = Number(val); if (h.amount === n) delete h.amount; else h.amount = n; }
  else if (kind === 'item') {
    const list = h.items || [];
    const sug = merged().items.find((x) => x.id === val);
    h.items = list.some((x) => x.id === val) ? list.filter((x) => x.id !== val) : [...list, { id: val, qty: sug?.qty || 1 }];
    if (!h.items.length) delete h.items;
  }
  renderRail(true);
  deps.onPin(S.hints);
  return S.hints;
}

/** After the sentence is read: hints are spent, the rail empties (settle() may fill it again for the card). */
export function end() { aiSeq++; try { cancelUnderstand(); } catch { /* nothing pending */ } S.hints = {}; S.sugg = null; S.ai = null; S.active = false; S.card = null; renderRail(true); }
export const isActive = () => S.active;

/**
 * The sentence became a card in the bottom half: the rail keeps the options for its words, and the chips that match the
 * card are marked. card: { customerId, kind, amount, items: [{ id, qty }] }. extra: more suggestions to offer (dishes
 * for a vague ask). Call again when the card changes; clearCard() when it is saved or cancelled.
 */
export function settle(text, card, { extraItems = [] } = {}) {
  S.text = text || ''; S.active = false; S.ai = null;
  const hints = { ...(card.customerId ? { customerId: card.customerId } : {}), ...(card.kind ? { kind: card.kind } : {}), ...(card.amount ? { amount: card.amount } : {}) };
  try { S.sugg = S.text ? suggest(S.text, { ...ctx(), hints }) : null; } catch (e) { console.warn('suggest', e); S.sugg = null; }
  if (extraItems.length) {
    S.sugg ||= { people: [], actions: [], amounts: [], items: [] };
    const have = new Set((S.sugg.items || []).map((i) => i.id));
    S.sugg.items = [...extraItems.filter((x) => !have.has(x.id)), ...(S.sugg.items || [])];
  }
  S.card = { ...card, items: card.items?.length ? card.items : undefined };
  renderRail(true);
}
export function clearCard() { if (!S.card) return; S.card = null; renderRail(true); }
export const cardValues = () => S.card;

// ---------- language confirmation ----------
function addEvidence(e) {
  if (!isLang(e.lang)) return;
  const last = S.ev.at(-1);
  if (last && last.source === e.source && last.lang === e.lang && e.source === 'script' && e.ms - last.ms < 800) return; // one per moment
  S.ev.push(e);
  if (S.ev.length > 24) S.ev.splice(0, S.ev.length - 24);
  if (e.lang !== L() && e.source !== 'words') S.foreign = true;
  decide(false);
}

/** voice.js onLangHeard: what the AI heard from the first seconds of speech. */
export function langHeard({ lang, prob, ms, sure } = {}) {
  // voice.js marks a probe sure (one answer at 0.85+, or two agreeing at 0.7+): it then counts like a confident answer.
  const p = typeof prob === 'number' ? prob : 0;
  addEvidence({ lang, prob: sure ? Math.max(p, 0.9) : p, ms: typeof ms === 'number' ? ms : sinceStart(), source: 'ai' });
}

function decide(final) {
  const current = L();
  let d;
  // The owner wants the switch as soon as the language is clear, not after the sentence: AI evidence counts from 1 s.
  try { d = langDecision(S.ev, { current, fallback: fallback(), final, minMs: 1000 }); } catch (e) { console.warn('langDecision', e); return null; }
  if (!d) return null;
  if (d.switch && d.lang !== current && (d.confirmed || (final && S.foreign))) {
    const mid = !final && deps.listening();
    S.ev = []; S.foreign = false;
    if (deps.setLang(d.lang)) {
      note(d.lang, 'done');
      if (mid) deps.restartIn(d.lang);
      renderRail(true);
      return d.lang;
    }
    return null;
  }
  // Not settled yet: name the language that is being listened for, if it is not the app's.
  const cand = [...S.ev].reverse().find((e) => e.source !== 'words' && e.lang !== current)?.lang || null;
  if (!final && cand) note(cand, 'wait');
  if (final) note(null);
  return null;
}

/**
 * The sentence is over (or typed text is not spoken: call only for voice). Adds the words and the AI listener's language
 * as evidence and settles: a confirmed language, else the default when another language was in the air. Returns the
 * language switched to, or null.
 */
export function finalLang(text, { wordLang = null, aiLang = null, aiProb = null, ms = null } = {}) {
  const t = ms ?? (S.t0 ? sinceStart() : 2000);
  const sc = scriptLang(text);
  if (sc && sc !== 'hi' && sc !== 'en') S.ev.push({ lang: sc, prob: 1, ms: t, source: 'script' });
  if (isLang(aiLang)) { S.ev.push({ lang: aiLang, prob: aiProb ?? 0.8, ms: t, source: 'ai' }); if (aiLang !== L()) S.foreign = true; }
  if (isLang(wordLang)) S.ev.push({ lang: wordLang, prob: 1, ms: t, source: 'words' });
  if (S.foreign === false && sc && sc !== 'hi' && sc !== 'en' && sc !== L()) S.foreign = true;
  const out = decide(true);
  S.ev = S.ev.filter((e) => e.source === 'words').slice(-3);
  S.foreign = false; S.t0 = 0;
  return out;
}

/** The quiet note by the language button. state 'wait' (being confirmed) or 'done' (switched); null hides it. */
function note(lang, state) {
  const el = typeof document !== 'undefined' && $('#langNote'); if (!el) return;
  clearTimeout(S.noteT);
  if (!lang) { if (el.dataset.state === 'wait') { el.dataset.state = ''; } return; }
  el.textContent = LANG[lang]?.name || lang;
  el.lang = lang;
  el.dataset.state = state;
  S.noteT = setTimeout(() => { el.dataset.state = ''; }, state === 'done' ? 1800 : 4000);
}

/** The owner chose a language by hand: what was heard before no longer counts. */
export function forget() { S.ev = []; S.foreign = false; note(null); }

/** Test hook: the evidence so far. */
export const _evidence = () => S.ev.map((e) => ({ ...e }));
