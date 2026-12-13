// The home screen, as on the iOS app (ios/BolKhata/UI/SplitHome.swift, VoiceBuild.swift, TalkButton.swift): two halves
// and one talk button. The top half is the rough board: a voice line along its top edge that moves with the mic level,
// the deal building as pictures (face, arrow, amount) with a shimmer on what is not sure yet, and big options under it;
// an answer shows big there, and unclear words show "say that again" with an ear. The bottom half holds the final card
// once the deal is ready: tap it to save, x to drop it. The talk button is press and hold; the mic is always on.
//
// The brain is src/session.js (one session per page); the ears are the server's live stream (GET /api/stream, protocol
// in server.js): PCM16LE mono 16 kHz frames from src/pcm-worklet.js, a 'hold' message around a press, the deal context
// whenever it changes. Readings go to session.apply; a saved deal goes to deps.commit (the app's ledger save path).
import { createSession } from './session.js';
import * as K from './ledger.js';
import { st } from './store.js';
import { t } from './i18n.js';
import { esc, icon, cust, L } from './ui.js';

const WORDS = {
  hold: { hi: 'दबाकर बोलिए', mr: 'दाबून बोला', en: 'Hold to speak' },
  saved: { hi: 'सेव हो गया', mr: 'सेव झाले', en: 'Saved' },
  voiceOn: { hi: 'आवाज़ चालू', mr: 'आवाज चालू', en: 'Voice on' },
  voiceOff: { hi: 'आवाज़ बंद', mr: 'आवाज बंद', en: 'Voice off' },
  noMic: { hi: 'माइक की इजाज़त नहीं है', mr: 'माइकची परवानगी नाही', en: 'The microphone is not allowed' },
  noVoice: { hi: 'अभी आवाज़ से नहीं चलेगा', mr: 'आत्ता आवाजाने चालणार नाही', en: 'Voice is not available right now' },
  tapSave: { hi: 'छूकर सेव करें', mr: 'स्पर्श करून सेव करा', en: 'Tap to save' },
  newOne: { hi: 'नया', mr: 'नवीन', en: 'New' },
  dues: { hi: 'कुल बाकी', mr: 'एकूण बाकी', en: 'Total due' },
};
const w = (k, lang = L()) => WORDS[k][lang] || WORDS[k].en;
const KIND_IC = { credit: 'arrow-up-right', payment: 'arrow-down-left', order: 'receipt' };
const TAP_MS = 250;      // a press shorter than this is a tap, not a hold
const FRAME_QUEUE = 20;  // frames kept while the socket opens (2 s)
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let B = null; // the mounted board; null when home is not on screen

/** The session lives for the page, so a deal half said survives a trip to a customer's page and back. */
let session = null;
function sessionFor(deps) {
  const ctx = { customers: st.customers, entries: st.entries, menu: st.menu || [], business: st.settings.business === 'restaurant' ? 'restaurant' : 'kirana', lang: L(), now: () => Date.now() };
  if (!session) session = createSession(ctx); else session.setContext(ctx);
  return session;
}

/** The context the server reads each utterance with: the deal state, the customer list, the business and language. */
function readContext() {
  return { ...session.context(), customerList: st.customers.slice(0, 300).map((c) => ({ id: c.id, name: c.name, ...(c.nameDev ? { nameDev: c.nameDev } : {}), no: c.no })),
    business: st.settings.business === 'restaurant' ? 'restaurant' : 'kirana', lang: L() };
}

export const active = () => !!B;
/** For the headless check: one reading, as the stream would deliver it. */
export const __test = (reading, meta = {}) => { if (B) update(session.apply(reading, meta)); };
export const voiceOn = () => st.settings.voice9 !== false;

export function mount(root, deps) {
  unmount();
  root.innerHTML = `<section class="b9" id="b9">
  <div class="b9-top" id="b9Top">
    <svg class="b9-line" id="b9Line" viewBox="0 0 320 40" preserveAspectRatio="none" fill="none" stroke="currentColor" aria-hidden="true"><path id="b9Wave" d="M0 20 H320"/></svg>
    <div class="b9-face" id="b9Face" aria-live="polite"></div>
  </div>
  <div class="b9-bottom" id="b9Bottom" aria-live="polite"></div>
  <div class="b9-talk">
    <button class="talk" id="b9Talk" type="button" aria-label="${esc(w('hold'))}" aria-pressed="false"><span class="talk-base" aria-hidden="true"></span><span class="talk-cap" aria-hidden="true">${icon('mic')}</span></button>
    <p class="b9-hint" id="b9Hint" aria-hidden="true">${esc(w('hold'))}</p>
  </div>
</section>`;
  B = { root, deps, el: (id) => root.querySelector('#' + id), snap: null, savedKey: null, savedAt: 0, ctxSent: '', hint: 0,
    ws: null, audio: null, queue: [], level: 0, levels: new Float32Array(48), raf: 0, pressAt: 0, holdTimer: 0, holding: false,
    texts: new Map(), problem: null, ready: false, timers: [] };
  sessionFor(deps);
  wireTalk();
  wireVoiceBtn();
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', onKey);
  paint(session.snapshot());
  drawLine();
  if (voiceOn()) navigator.permissions?.query?.({ name: 'microphone' }).then((p) => { if (B && p.state === 'granted') listen(); }).catch(() => {});
}

export function unmount() {
  if (!B) return;
  document.removeEventListener('keydown', onKey);
  document.removeEventListener('keyup', onKey);
  cancelAnimationFrame(B.raf);
  clearTimeout(B.holdTimer); clearTimeout(B.hint);
  B.timers.forEach(clearTimeout);
  stopListening();
  const vb = document.getElementById('voiceBtn'); if (vb) vb.hidden = true;
  B = null;
}

/** The ledger changed somewhere else (a save, an undo, a new customer): the session sees the new lists. */
export function refresh() { if (B) { sessionFor(B.deps); paint(session.snapshot()); } }

// ---------------------------------------------------------------- listening

/** Whether the server can listen (GET /api/config: stream = SARVAM_API_KEY and GEMINI_API_KEY), asked once per page. */
let canStream = null;
const streamable = () => (canStream ||= fetch('/api/config').then((r) => (r.ok ? r.json() : {})).then((c) => !!c.stream).catch(() => false));

async function listen() {
  if (!B || B.audio || B.starting || !voiceOn()) return;
  const b = B;
  b.starting = true;
  try {
    if (!(await streamable())) { b.problem = 'noVoice'; if (B === b) paint(b.snap); return; }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (B !== b) { stream.getTracks().forEach((tr) => tr.stop()); return; }
    const ac = new AudioContext();
    await ac.audioWorklet.addModule(new URL('./pcm-worklet.js', import.meta.url));
    const src = ac.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ac, 'pcm-frames');
    src.connect(node);
    node.port.onmessage = (e) => onFrame(e.data);
    b.audio = { stream, ac, node, src };
    b.problem = null;
    connect();
  } catch (e) {
    b.problem = e?.name === 'NotAllowedError' ? 'noMic' : 'noVoice';
    if (B === b) paint(B.snap);
  } finally { b.starting = false; }
  paintVoiceBtn();
}

function stopListening() {
  const b = B; if (!b) return;
  if (b.ws) { try { if (b.ws.readyState === WebSocket.OPEN) b.ws.send(JSON.stringify({ type: 'stop' })); b.ws.close(1000); } catch { /* closing */ } b.ws = null; }
  if (b.audio) { b.audio.node.port.onmessage = null; b.audio.stream.getTracks().forEach((tr) => tr.stop()); b.audio.ac.close().catch(() => {}); b.audio = null; }
  b.queue = []; b.ready = false; b.level = 0;
}

function connect() {
  const b = B; if (!b || b.ws) return;
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/stream`);
  ws.binaryType = 'arraybuffer';
  b.ws = ws;
  ws.onopen = () => {
    const ctx = readContext();
    b.ctxSent = JSON.stringify(ctx);
    ws.send(JSON.stringify({ type: 'start', lang: 'auto', keyterms: st.customers.slice(0, 50).map((c) => c.name), context: ctx }));
    for (const f of b.queue) ws.send(f);
    b.queue = [];
    if (b.holding) ws.send(JSON.stringify({ type: 'hold', state: 'start' }));
  };
  ws.onmessage = (e) => { if (typeof e.data === 'string') { try { onMessage(JSON.parse(e.data)); } catch { /* not ours */ } } };
  ws.onclose = (e) => {
    if (b.ws !== ws) return;
    b.ws = null; b.ready = false;
    // A server that cannot listen (no keys: 503 on upgrade, close 1006 before open) or a fatal error: say so, stop.
    if (e.code !== 1000 && B === b) { b.problem = 'noVoice'; stopListening(); paint(b.snap); paintVoiceBtn(); }
  };
}

function onFrame({ pcm, level }) {
  const b = B; if (!b) return;
  b.level = Math.min(1, level * 6);
  b.levels.copyWithin(0, 1); b.levels[b.levels.length - 1] = b.level;
  if (b.ws?.readyState === WebSocket.OPEN) b.ws.send(pcm);
  else { b.queue.push(pcm); if (b.queue.length > FRAME_QUEUE) b.queue.shift(); }
}

function onMessage(m) {
  const b = B; if (!b) return;
  if (m.type === 'ready') { b.ready = true; paintVoiceBtn(); return; }
  if (m.type === 'partial' || m.type === 'final') { b.texts.set(m.seq, m.text || ''); if (b.texts.size > 50) b.texts.delete(b.texts.keys().next().value); return; }
  if (m.type === 'reading' && m.reading) {
    if (m.inHold) return; // the held reply supersedes it
    const text = b.texts.get(m.seq) || '';
    update(session.apply({ ...m.reading, seq: m.seq, final: !!m.final }, { text, words: wordsIn(text) }));
    return;
  }
  if (m.type === 'held' && m.reading) {
    update(session.apply({ ...m.reading, seq: m.seq, final: true }, { text: m.text || '', words: wordsIn(m.text), held: true }));
    return;
  }
  if (m.type === 'error' && m.fatal) { b.problem = 'noVoice'; paint(b.snap); }
}
const wordsIn = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;

/** After every session change: save what it saved, take back what it undid, tell the server the new context. */
function update(snap) {
  const b = B; if (!b) return;
  if (snap.saved && snap.saved.key !== b.savedKey) {
    b.savedKey = snap.saved.key;
    const id = b.deps.commit(snap.saved);
    if (id) { (b.saves ||= new Map()).set(snap.saved.key, id); b.savedAt = Date.now(); }
    sessionFor(b.deps);
    b.timers.push(setTimeout(() => { if (B === b) paint(session.snapshot()); }, 2200));
  }
  if (snap.command?.intent === 'undo' && snap.command.key && b.saves?.has(snap.command.key)) {
    b.deps.remove(b.saves.get(snap.command.key)); b.saves.delete(snap.command.key); b.savedAt = 0;
    sessionFor(b.deps);
  }
  paint(snap);
  if (b.ws?.readyState === WebSocket.OPEN) {
    const ctx = readContext(), s = JSON.stringify(ctx);
    if (s !== b.ctxSent) { b.ctxSent = s; b.ws.send(JSON.stringify({ type: 'context', context: ctx })); }
    if (snap.endHint && snap.endHint !== b.endHint) { b.endHint = snap.endHint; b.ws.send(JSON.stringify({ type: 'endHint', value: snap.endHint })); }
  }
}

// ---------------------------------------------------------------- the talk button

function holdStart() {
  const b = B; if (!b || b.holding) return;
  b.holding = true;
  b.el('b9Talk').setAttribute('aria-pressed', 'true');
  b.el('b9Talk').classList.add('held');
  navigator.vibrate?.(12);
  if (!b.audio) { b.problem = null; listen(); }
  if (b.ws?.readyState === WebSocket.OPEN) b.ws.send(JSON.stringify({ type: 'hold', state: 'start' }));
}
function holdEnd() {
  const b = B; if (!b || !b.holding) return;
  b.holding = false;
  b.el('b9Talk').setAttribute('aria-pressed', 'false');
  b.el('b9Talk').classList.remove('held');
  navigator.vibrate?.(8);
  if (b.ws?.readyState === WebSocket.OPEN) b.ws.send(JSON.stringify({ type: 'hold', state: 'end' }));
}
/** A short press: saves a ready card, else says how to use the button. */
function tapped() {
  const b = B; if (!b) return;
  if (b.snap?.ready) { confirm(); return; }
  if (!b.audio && voiceOn()) listen();
  const h = b.el('b9Hint');
  h.classList.add('on');
  clearTimeout(b.hint);
  b.hint = setTimeout(() => h.classList.remove('on'), 1600);
}

function wireTalk() {
  const btn = B.el('b9Talk');
  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !B) return;
    e.preventDefault();
    btn.setPointerCapture(e.pointerId);
    btn.classList.add('down');
    navigator.vibrate?.(6);
    B.pressAt = performance.now();
    clearTimeout(B.holdTimer);
    B.holdTimer = setTimeout(holdStart, TAP_MS);
  });
  const up = (e) => {
    if (!B || !B.pressAt) return;
    btn.classList.remove('down');
    if (btn.hasPointerCapture?.(e.pointerId)) btn.releasePointerCapture(e.pointerId);
    clearTimeout(B.holdTimer);
    const short = performance.now() - B.pressAt < TAP_MS;
    B.pressAt = 0;
    if (B.holding) holdEnd(); else if (short && e.type === 'pointerup') tapped();
  };
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  // Space and Enter on the focused button are handled in onKey (hold); a click from assistive tech is a tap.
  btn.addEventListener('click', (e) => { if (e.detail === 0 && !B?.keyDown) tapped(); });
}

function onKey(e) {
  const b = B; if (!b) return;
  if (e.target.closest?.('input,textarea,select,[contenteditable]') || document.querySelector('dialog[open]')) return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (e.type === 'keydown') {
      if (e.repeat || b.keyDown) return;
      b.keyDown = true; b.el('b9Talk').classList.add('down'); b.keyAt = performance.now();
      clearTimeout(b.holdTimer); b.holdTimer = setTimeout(holdStart, TAP_MS);
    } else if (b.keyDown) {
      b.keyDown = false; b.el('b9Talk').classList.remove('down'); clearTimeout(b.holdTimer);
      if (b.holding) holdEnd(); else if (performance.now() - b.keyAt < TAP_MS) tapped();
    }
    return;
  }
  if (e.type === 'keydown' && e.key === 'Escape' && b.snap?.ready) { e.preventDefault(); cancel(); }
}

function confirm() { if (!B) return; navigator.vibrate?.(15); update(session.confirm()); }
function cancel() { if (!B) return; update(session.cancel()); }

// ---------------------------------------------------------------- the voice toggle (top bar)

function wireVoiceBtn() {
  const vb = document.getElementById('voiceBtn'); if (!vb) return;
  vb.hidden = false;
  vb.onclick = () => {
    st.settings.voice9 = !voiceOn();
    B?.deps.persist?.();
    if (voiceOn()) { B.problem = null; listen(); } else stopListening();
    paintVoiceBtn(); paint(B?.snap);
  };
  paintVoiceBtn();
}
function paintVoiceBtn() {
  const vb = document.getElementById('voiceBtn'); if (!vb) return;
  const on = voiceOn();
  vb.setAttribute('aria-pressed', String(on));
  vb.setAttribute('aria-label', on ? w('voiceOn') : w('voiceOff'));
  vb.title = on ? w('voiceOn') : w('voiceOff');
  vb.innerHTML = icon(on ? 'mic' : 'mic-off');
  vb.classList.toggle('live', on && !!B?.audio);
}

// ---------------------------------------------------------------- the voice line

function drawLine() {
  const b = B; if (!b) return;
  const path = b.el('b9Wave'), svg = b.el('b9Line');
  const live = !!b.audio;
  svg.classList.toggle('live', live);
  svg.classList.toggle('held', b.holding);
  if (reduced() || !live) {
    path.setAttribute('d', 'M0 20 H320');
    svg.style.setProperty('--lv', live ? String(0.4 + b.level * 0.6) : '0.25');
  } else {
    const n = b.levels.length, t0 = performance.now() / 420;
    let d = '';
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 320;
      const a = 2 + b.levels[i] * 17;
      const y = 20 + Math.sin(i * 0.55 + t0) * a;
      d += (i ? ' L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
    }
    path.setAttribute('d', d);
    svg.style.setProperty('--lv', '1');
  }
  b.raf = requestAnimationFrame(drawLine);
}

// ---------------------------------------------------------------- painting

const initial = (name) => esc(String(name || '?').trim().charAt(0).toUpperCase() || '?');
const nameOfSlot = (who) => who.name || who.newName || who.guess || null;
const sureCls = (slot) => (slot.locked ? '' : ' unsure');

// a face is a coloured disc with the first letter; the hue comes from the name, so a person keeps their colour
const hueOf = (name) => { let h = 0; for (const ch of String(name || '')) h = (h * 31 + ch.codePointAt(0)) % 360; return h; };
function faceHTML(name, cls = '') { return `<span class="b9-disc${cls}" style="--fh:${hueOf(name)}" aria-hidden="true">${initial(name)}</span>`; }

function slotsHTML(s, lang) {
  const who = s.slots.who, kind = s.slots.kind, amt = s.slots.amount;
  const wn = nameOfSlot(who);
  const kc = kind.value || 'none';
  return `<div class="b9-slots">
    <div class="b9-slot b9-who${wn ? sureCls(who) : ' empty'}">${wn ? faceHTML(wn) + `<b class="b9-name">${esc(wn)}</b>` : '<span class="b9-disc ghost"></span>'}</div>
    <div class="b9-slot b9-kind k9-${kc}${kind.value ? sureCls(kind) : ' empty'}">${kind.value ? icon(KIND_IC[kind.value]) + `<span>${esc(kindWord(kind.value, lang))}</span>` : '<span class="ghost-bar"></span>'}</div>
    <div class="b9-slot b9-amt k9-${kc}${amt.value != null ? sureCls(amt) : ' empty'}">${amt.value != null ? `<b>${esc(K.inr(amt.value))}</b>` : '<span class="ghost-bar wide"></span>'}</div>
  </div>`;
}
const KIND_WORD = { credit: { hi: 'उधार', mr: 'उधार', en: 'Credit' }, payment: { hi: 'जमा', mr: 'जमा', en: 'Paid' }, order: { hi: 'ऑर्डर', mr: 'ऑर्डर', en: 'Order' } };
const kindWord = (k, lang) => KIND_WORD[k]?.[lang] || KIND_WORD[k]?.en || '';

function optionsHTML(s, lang) {
  const o = s.options; if (!o) return '';
  const who = o.who.map((c) => `<button class="b9-opt b9-opt-who" data-slot="who" data-v="${esc(c.id)}"${s.slots.who.id === c.id ? ' aria-pressed="true"' : ''}>${faceHTML(c.name)}<span>${esc(c.name)}</span></button>`).join('');
  const kind = o.kind.filter((k) => k !== 'order').map((k) => `<button class="b9-opt b9-opt-kind k9-${k}" data-slot="kind" data-v="${k}"${s.slots.kind.value === k ? ' aria-pressed="true"' : ''}>${icon(KIND_IC[k])}<span>${esc(kindWord(k, lang))}</span></button>`).join('');
  const amount = o.amount.map((a) => `<button class="b9-opt b9-opt-amt" data-slot="amount" data-v="${a}"${s.slots.amount.value === a ? ' aria-pressed="true"' : ''}>${esc(K.inr(a))}</button>`).join('');
  return `<div class="b9-opts">${who ? `<div class="b9-row">${who}</div>` : ''}${kind ? `<div class="b9-row b9-kinds">${kind}</div>` : ''}${amount ? `<div class="b9-row">${amount}</div>` : ''}</div>`;
}

function answerHTML(a, lang) {
  if (a.intent === 'balance' && a.whoId && cust(a.whoId)) {
    const c = cust(a.whoId), bal = K.balanceOf(st.entries, c.id);
    return `<div class="b9-answer">${faceHTML(K.displayName(c, lang))}<b class="b9-name">${esc(K.displayName(c, lang))}</b><b class="b9-big ${bal > 0 ? 'k9-credit' : 'k9-payment'}">${esc(K.inr(Math.abs(bal)))}</b></div>`;
  }
  if (a.intent === 'dues') {
    const list = K.dues(st.customers, st.entries), sum = list.reduce((x, d) => x + d.bal, 0);
    return `<div class="b9-answer"><span class="b9-say">${esc(w('dues', lang))}</span><b class="b9-big k9-credit">${esc(K.inr(sum))}</b></div>`;
  }
  if (a.intent === 'period' || a.period) {
    const r = K.periodRange(a.period || 'today'), tot = K.totals(st.entries, r.from, r.to);
    return `<div class="b9-answer b9-two"><span class="k9-credit">${icon(KIND_IC.credit)}<b>${esc(K.inr(tot.credit))}</b></span><span class="k9-payment">${icon(KIND_IC.payment)}<b>${esc(K.inr(tot.payment))}</b></span></div>`;
  }
  return `<div class="b9-answer"><span class="b9-say">${esc(a.question || '')}</span></div>`;
}

function idleHTML(b, lang) {
  const r = K.periodRange('today'), tot = K.totals(st.entries, r.from, r.to);
  const problem = b.problem ? `<p class="b9-problem">${esc(w(b.problem, lang))}</p>` : !voiceOn() ? `<p class="b9-problem">${esc(w('voiceOff', lang))}</p>` : '';
  return `<div class="b9-idle">
    <div class="b9-today"><span class="k9-credit">${icon(KIND_IC.credit)}<span>${esc(t('todayCredit', lang))}</span><b>${esc(K.inr(tot.credit))}</b></span><span class="k9-payment">${icon(KIND_IC.payment)}<span>${esc(t('todayPaid', lang))}</span><b>${esc(K.inr(tot.payment))}</b></span></div>
    ${problem}
  </div>`;
}

function cardHTML(s, lang) {
  const e = s.entry, who = s.slots.who, wn = nameOfSlot(who) || '?';
  const k = e.type === 'order' ? 'order' : e.type;
  const amount = e.type === 'order' ? e.total : e.amount;
  const label = `${wn}, ${kindWord(k, lang)} ${K.inr(amount)}. ${w('tapSave', lang)}`;
  return `<div class="b9-card k9-${k}">
    <button class="b9-final" id="b9Save" aria-label="${esc(label)}">
      <span class="b9-final-who">${faceHTML(wn, ' big')}<b class="b9-name">${esc(wn)}</b>${who.id ? '' : `<span class="b9-new">${esc(w('newOne', lang))}</span>`}</span>
      <span class="b9-final-amt">${icon(KIND_IC[k])}<b>${esc(K.inr(amount))}</b></span>
      <span class="b9-final-tap">${icon('check')}${esc(w('tapSave', lang))}</span>
    </button>
    <button class="b9-x" id="b9Cancel" aria-label="${esc(t('cancel', lang))}">${icon('x')}</button>
  </div>`;
}

function paint(snap) {
  const b = B; if (!b) return;
  if (!snap) snap = session.snapshot();
  b.snap = snap;
  const lang = L();
  const face = b.el('b9Face'), bottom = b.el('b9Bottom');
  const hasDeal = !!(snap.slots.who.id || nameOfSlot(snap.slots.who) || snap.slots.kind.value || snap.slots.amount.value != null);
  const justSaved = b.savedAt && Date.now() - b.savedAt < 2000;
  let top, key;
  if (snap.repeat) { key = 'repeat'; top = `<div class="b9-answer">${icon('ear', 'b9-ear')}<b class="b9-say">${esc(snap.repeat.text)}</b></div>`; }
  else if (snap.state === 'answer' && snap.answer) { key = 'answer'; top = answerHTML(snap.answer, lang); }
  else if (justSaved && !hasDeal) { key = 'saved'; top = `<div class="b9-answer">${icon('check', 'b9-tick')}<b class="b9-say">${esc(w('saved', lang))}</b></div>`; }
  else if (hasDeal) { key = 'deal'; top = `${snap.prompt?.text && !snap.ready ? `<p class="b9-ask">${esc(snap.prompt.text)}</p>` : ''}${slotsHTML(snap, lang)}${optionsHTML(snap, lang)}`; }
  else { key = 'idle'; top = idleHTML(b, lang); }
  face.dataset.face = key;
  face.innerHTML = top;
  face.querySelectorAll('.b9-opt').forEach((o) => { o.onclick = () => { navigator.vibrate?.(8); const v = o.dataset.slot === 'amount' ? Number(o.dataset.v) : o.dataset.v; update(session.tap(o.dataset.slot, v)); }; });
  bottom.innerHTML = snap.ready && snap.entry ? cardHTML(snap, lang) : '';
  bottom.dataset.on = snap.ready ? 'card' : '';
  b.el('b9Save')?.addEventListener('click', confirm);
  b.el('b9Cancel')?.addEventListener('click', cancel);
}
