// The home screen (docs/CARDS.md). Always listening; each finished sentence or typed line becomes a card from
// POST /api/card. Confirming a card starts its session (a pill at the top that plays session.steps) or records a
// transaction. Swipe left for the panel: active sessions, then transactions in folders by category, with search.
// Demo only: nothing is booked, paid or sent.
import { st, save } from './store.js';
import { isLang } from './langs.js';
import { initVoice, startContinuous, pauseContinuous, resumeContinuous, listeningState, restartIn } from './voice.js';
import { isNo } from './blocks.js';
import { makeCustomer } from './ledger.js';
import { ICONS } from './icons.js';

const KEY = 'bolkhata.cards.v1';
const MUTE_KEY = 'bolkhata.muted';
const DONE_MS = 3000;
const DOCK_X = 80;
const CATS = [['travel', 'Travel'], ['food', 'Food'], ['shopping', 'Shopping'], ['bills', 'Bills'], ['money', 'Money'], ['udhaar', 'Udhaar'], ['reminders', 'Reminders'], ['other', 'Other']];
const CAT_NAME = Object.fromEntries(CATS);

// Icons: the contract's keys mapped to Lucide paths from src/icons.js, plus a few drawn here.
const OWN = {
  car: '<path d="M5 16.5h14v-4.2l-1.9-4.6A2 2 0 0 0 15.3 6.5H8.7a2 2 0 0 0-1.8 1.2L5 12.3z"/><path d="M5 12.5h14"/><circle cx="8" cy="16.5" r="1.6"/><circle cx="16" cy="16.5" r="1.6"/>',
  train: '<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 10.5h14M9 21l-1.5-4M15 21l1.5-4"/><circle cx="9" cy="13.6" r=".9"/><circle cx="15" cy="13.6" r=".9"/>',
  plane: '<path d="M10.5 3.8a1.5 1.5 0 0 1 3 0V9l7.5 4.5V16l-7.5-2.2v4l2 1.6V21l-3.5-1-3.5 1v-1.6l2-1.6v-4L3 16v-2.5L10.5 9z"/>',
  bus: '<rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 10.5h16M8 21v-3M16 21v-3"/><circle cx="8" cy="14.2" r=".9"/><circle cx="16" cy="14.2" r=".9"/>',
  food: '<path d="M6 3v7a2 2 0 0 0 2 2 2 2 0 0 0 2-2V3M8 3v18M17 21V3c-2 1.2-3 4-3 7.5h3"/>',
  bag: '<path d="M5.5 7.5h13l1 13.5h-15z"/><path d="M9 10V6.5a3 3 0 0 1 6 0V10"/>',
  bolt: '<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12z"/>',
  bed: '<path d="M3 6v14M3 16h18v4M21 16v-3.5A2.5 2.5 0 0 0 18.5 10H10v6"/><circle cx="6.5" cy="12.5" r="1.8"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7.5 4v16M16.5 4v16M3 9h4.5M3 15h4.5M16.5 9H21M16.5 15H21"/>',
};
const ALIAS = { cart: 'shopping-basket', phone: 'smartphone', send: 'send', book: 'notebook-pen', coin: 'coins', bell: 'bell', calendar: 'calendar-days', spark: 'sparkles', note: 'pencil' };
const svg = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
const icon = (key) => svg(OWN[key] || ICONS[ALIAS[key]] || ICONS[key] || ICONS.pencil);

const $ = (id) => document.getElementById(id);
const stage = $('stage'), heard = $('heard'), mic = $('mic'), keys = $('keys'), form = $('type'), typed = $('typed');
const rail = $('rail'), dock = $('dock'), panel = $('panel'), toastEl = $('toast'), said = $('said');
keys.innerHTML = icon('keyboard');
$('close').innerHTML = icon('x');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rupees = (n) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const when = (t) => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(t));
const langNow = () => (isLang(st.settings.lang) ? st.settings.lang : 'hi');

// ---------- Saved sessions and transactions ----------

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.sessions) && Array.isArray(d.tx)) return d;
  } catch { /* fresh */ }
  return { sessions: [], tx: [] };
}
const db = load();
function persist() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { toast('Could not save on this device'); } }

// ---------- Card ----------

let card = null;     // the card on screen
let pending = null;  // the card waiting for confirm (same object as card, or null)
let busy = false;

/** The total after the picked option: the server's total moved by the difference in option price. */
function totalOf(c) {
  const price = (i) => Number(c.options?.[i]?.price);
  const base = Number.isFinite(c.total) ? c.total : null;
  const now = price(c.pick ?? 0);
  if (!Number.isFinite(now)) return base;
  if (base == null) return now;
  const orig = price(c.basePick ?? c.pick ?? 0);
  return Number.isFinite(orig) ? base + now - orig : base;
}

function showIdle() {
  card = null; pending = null; shownId = null;
  stage.innerHTML = '<p class="idle" id="idle">बोलो</p>';
}

/** Renders a card. mode: 'pending' (can confirm), 'view' (a running session or a saved one), 'done', 'info' (no action). */
let shownId = null;
function render(c, mode, note = '') {
  card = c;
  const fresh = c.id !== shownId;
  shownId = c.id;
  const fields = (c.fields || []).slice(0, 6);
  const opts = (c.options || []).slice(0, 4);
  const total = totalOf(c);
  const act = c.action;
  const closeBtn = mode === 'pending' ? '' : `<button class="gbtn round x" type="button" data-close aria-label="Close card">${icon('x')}</button>`;
  stage.innerHTML = `
  <article class="card glass${fresh ? ' enter' : ''}" aria-labelledby="cardTitle" data-mode="${mode}">
    <header class="card-head">
      <span class="ico">${icon(c.icon)}</span>
      <div><h1 id="cardTitle">${esc(c.title)}</h1>${c.subtitle ? `<p class="sub">${esc(c.subtitle)}</p>` : ''}</div>
      ${closeBtn}
    </header>
    ${fields.length ? `<dl class="fields">${fields.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>` : ''}
    ${opts.length ? `<div class="opts" role="radiogroup" aria-label="Choices">${opts.map((o, i) => `
      <button class="opt" type="button" role="radio" aria-checked="${i === (c.pick ?? 0)}" data-pick="${i}" ${mode === 'pending' ? '' : 'disabled'}>
        <span class="t">${esc(o.title)}</span>${o.detail ? `<span class="d">${esc(o.detail)}</span>` : ''}${Number.isFinite(Number(o.price)) && o.price !== null ? `<span class="p">${rupees(o.price)}</span>` : ''}
      </button>`).join('')}</div>` : ''}
    ${total != null ? `<p class="total"><span>Total</span><strong>${rupees(total)}</strong></p>` : ''}
    ${mode === 'pending' && act ? `<div class="act">${act.confirm === 'slide' ? slideHtml(act.label) : `<button class="gbtn primary" type="button" data-confirm>${esc(act.label)}</button>`}</div>` : ''}
    ${note ? `<p class="state" role="status">${esc(note)}</p>` : ''}
    ${act || c.session ? '<p class="demo">Demo. Nothing is booked, paid or sent.</p>' : ''}
  </article>`;
  const art = stage.firstElementChild;
  art.querySelector('[data-close]')?.addEventListener('click', showIdle);
  art.querySelector('[data-confirm]')?.addEventListener('click', confirmCard);
  for (const b of art.querySelectorAll('[data-pick]')) b.addEventListener('click', () => pick(Number(b.dataset.pick)));
  const s = art.querySelector('.slide');
  if (s) wireSlide(s, confirmCard);
}

function pick(i) {
  if (!pending) return;
  pending.basePick ??= pending.pick ?? 0;
  pending.pick = i;
  render(pending, 'pending');
  stage.querySelector(`[data-pick="${i}"]`)?.focus();
}

function slideHtml(label) {
  return `<div class="slide"><span class="slide-fill" aria-hidden="true"></span><span class="slide-text" aria-hidden="true">${esc(label)}</span>
    <button class="slide-thumb" type="button" aria-label="${esc(label)}. Slide right, or press Enter, to confirm">${icon('chevron-right')}</button></div>`;
}

/** Slide to confirm: drag the thumb to the end. Enter or Space on the thumb confirms too. */
function wireSlide(track, done) {
  const thumb = track.querySelector('.slide-thumb');
  let x0 = 0, max = 0, x = 0, id = null, moved = false;
  const set = (v) => { x = v; track.style.setProperty('--x', v + 'px'); };
  thumb.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    id = e.pointerId; moved = false;
    thumb.setPointerCapture(id);
    max = track.clientWidth - thumb.offsetWidth - 12;
    x0 = e.clientX - x;
    track.classList.add('dragging');
  });
  thumb.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const v = Math.max(0, Math.min(max, e.clientX - x0));
    if (Math.abs(v) > 3) moved = true;
    set(v);
  });
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    track.classList.remove('dragging');
    if (x >= max * 0.85) { set(max); track.classList.add('done'); done(); return; }
    set(0);
    if (!moved) { track.classList.remove('nudge'); void track.offsetWidth; track.classList.add('nudge'); }
  };
  thumb.addEventListener('pointerup', end);
  thumb.addEventListener('pointercancel', end);
  thumb.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    set(track.clientWidth - thumb.offsetWidth - 12);
    track.classList.add('done');
    done();
  });
}

function confirmCard() {
  if (!pending) return;
  const c = pending;
  pending = null;
  c.total = totalOf(c);
  delete c.basePick;
  writeLedger(c);
  if (c.session?.steps?.length) {
    const s = { id: 's' + Date.now().toString(36), card: c, startedAt: Date.now(), dock: false };
    db.sessions.push(s);
    persist();
    paintPills(true);
    render(c, 'done', stepAt(s).text);
    toast(c.session.label || 'Started');
  } else {
    addTx(c, Date.now());
    render(c, 'done', 'Saved');
    toast('Saved');
  }
}

function dismiss() {
  if (!pending) return;
  pending = null;
  const art = stage.firstElementChild;
  art?.classList.add('leaving');
  setTimeout(showIdle, 220);
  toast('Cancelled');
}

// ---------- The shop ledger (udhaar and payment cards; demo) ----------

function personNamed(name) {
  const want = String(name || '').toLowerCase();
  return st.customers.find((c) => c.name.toLowerCase() === want || c.name.toLowerCase().startsWith(want) || want.startsWith(c.name.split(' ')[0].toLowerCase())) || null;
}
function writeLedger(c) {
  if (c.kind !== 'udhaar' && c.kind !== 'payment') return;
  const amount = Number(c.total ?? c.slots?.amount);
  const field = (re) => (c.fields || []).find((f) => re.test(f.label))?.value;
  const name = c.slots?.who || field(/who|name|customer|naam|नाम|ग्राहक/i) || 'Counter';
  let person = personNamed(name);
  if (!person) {
    try { person = makeCustomer({ name, lang: langNow() }, st.customers); } catch { return; }
    st.customers.push(person);
  }
  if (amount > 0) {
    st.entries.push({ id: 'k' + Date.now().toString(36), customerId: person.id, type: c.kind === 'udhaar' ? 'credit' : 'payment', amount,
      items: [], note: 'demo ' + c.kind, raw: String(c.heard || '').slice(0, 300), at: new Date().toISOString(), cat: 'other' });
  }
  save();
}

// ---------- Sessions ----------

function stepAt(s, now = Date.now()) {
  const steps = s.card.session.steps;
  const total = steps.reduce((a, x) => a + Math.max(0, Number(x.ms) || 0), 0);
  const el = now - s.startedAt;
  let acc = 0;
  for (let i = 0; i < steps.length; i++) {
    acc += Math.max(0, Number(steps[i].ms) || 0);
    if (el < acc) return { i, text: steps[i].text, p: total ? el / total : 1, done: false, over: false };
  }
  return { i: steps.length, text: 'Done', p: 1, done: true, over: el >= total + DONE_MS, end: s.startedAt + total };
}

function addTx(c, at) {
  db.tx.push({ id: 't' + at.toString(36) + Math.random().toString(36).slice(2, 5), card: c, at });
  persist();
  if (panel.open) paintPanel();
}

const lastStep = new Map();
function pillHtml(s, st8) {
  const label = `${s.card.session.label || s.card.title}: ${st8.text}`;
  return `<span class="pi">${icon(s.card.session.icon || s.card.icon)}</span><span class="pt">${esc(st8.text)}</span>
    <span class="bar-p" aria-hidden="true"><i style="--p:${st8.p.toFixed(3)}"></i></span><span class="sr">${esc(label)}</span>`;
}

/** Draws every pill again (structure changed) or just updates text and progress. */
function paintPills(rebuild = false) {
  const now = Date.now();
  let changed = rebuild;
  for (const s of [...db.sessions]) {
    const at = stepAt(s, now);
    if (at.over) {
      db.sessions.splice(db.sessions.indexOf(s), 1);
      addTx(s.card, at.end);
      changed = true;
      continue;
    }
    const prev = lastStep.get(s.id);
    if (prev !== undefined && prev !== at.i) said.textContent = `${s.card.session.label || s.card.title}: ${at.text}`;
    lastStep.set(s.id, at.i);
  }
  if (changed) persist();
  const want = (d) => db.sessions.filter((s) => !!s.dock === d);
  for (const [host, list] of [[rail, want(false)], [dock, want(true)]]) {
    const ids = list.map((s) => s.id).join();
    if (changed || host.dataset.ids !== ids) {
      host.dataset.ids = ids;
      host.replaceChildren(...list.map((s) => makePill(s)));
    }
    for (const el of host.children) {
      const s = db.sessions.find((x) => x.id === el.dataset.id);
      if (!s) continue;
      const at = stepAt(s, now);
      el.classList.toggle('done', at.done);
      el.querySelector('.pt').textContent = at.text;
      el.querySelector('.bar-p i').style.setProperty('--p', at.p.toFixed(3));
      el.querySelector('.sr').textContent = `${s.card.session.label || s.card.title}: ${at.text}`;
    }
  }
  document.documentElement.style.setProperty('--rail-h', rail.children.length ? `${rail.children.length * 58}px` : '0px');
  if (card && db.sessions.some((s) => s.card === card || s.card.id === card.id)) {
    const s = db.sessions.find((x) => x.card.id === card.id);
    const st8 = stage.querySelector('.state');
    if (s && st8) st8.textContent = stepAt(s, now).text;
  }
  if (panel.open) paintActive();
}

function makePill(s) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'pill glass';
  el.dataset.id = s.id;
  el.innerHTML = pillHtml(s, stepAt(s));
  el.setAttribute('aria-describedby', 'pillHelp');
  let x0 = 0, y0 = 0, moved = false, pid = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    pid = e.pointerId; x0 = e.clientX; y0 = e.clientY; moved = false;
    el.setPointerCapture(pid);
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pid) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (!moved && Math.hypot(dx, dy) < 6) return;
    moved = true;
    el.classList.add('dragging');
    el.style.transform = `translate(${dx}px, ${dy}px)`;
  });
  const up = (e) => {
    if (e.pointerId !== pid) return;
    pid = null;
    if (!moved) return;
    el.dataset.dragged = '1';
    const dockIt = e.clientX <= DOCK_X;
    if (dockIt !== !!s.dock) { s.dock = dockIt; persist(); paintPills(true); toast(dockIt ? 'Docked on the left' : 'Back on top'); return; }
    el.classList.remove('dragging');
    el.style.transform = '';
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('click', () => {
    if (el.dataset.dragged) { delete el.dataset.dragged; return; }
    openSession(s);
  });
  return el;
}

function openSession(s) {
  pending = null;
  if (panel.open) panel.close();
  render(s.card, 'view', stepAt(s).text);
}

// ---------- Asking ----------

const noteCard = (text) => ({
  id: 'c' + Date.now().toString(36), kind: 'note', category: 'other', lang: langNow(), heard: text,
  title: text.length > 60 ? text.slice(0, 57) + '…' : text, subtitle: 'Saved as a note', icon: 'note',
  fields: [], options: [], pick: 0, total: null, action: { label: 'Keep', confirm: 'tap' }, session: null,
});
// A line confirms the waiting card only when every word in it is a yes or a filler ("haan", "ok book karo", "हाँ कर दो"). A
// line with anything else in it ("sedan kar do", "Bhopal tak") is a follow-up that changes the card, not a yes.
const CONFIRM_ONLY = new Set(('haan han ha haa yes yeah yep ok okay okk theek thik sahi hai haina ji please pls book karo kar do '
  + 'confirm done chalo chal bas lo le kardo karna kijiye करो कर दो बुक हाँ हां हा ठीक सही है जी चलो बस हो होय').split(' '));
const onlyConfirm = (line) => {
  const words = line.toLowerCase().replace(/[.,!?।]/g, ' ').split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => CONFIRM_ONLY.has(w)) && words.some((w) => !['hai', 'है', 'ji', 'जी', 'please', 'pls'].includes(w));
};

async function ask(text, lang) {
  const line = String(text || '').replace(/\s+/g, ' ').trim();
  if (!line || busy) return;
  heard.textContent = line;
  const short = line.split(' ').length <= 4;
  if (pending && short && onlyConfirm(line)) { confirmCard(); return; }
  if (pending && short && isNo(line)) { dismiss(); return; }
  busy = true;
  const prior = card ? { kind: card.kind, ...(card.slots ? { slots: card.slots } : {}) } : undefined;
  try {
    const res = await fetch('api/card', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: line.slice(0, 500), lang: lang || langNow(), ...(prior ? { prior } : {}) }),
    });
    if (res.status === 429) { toast('Busy. Say it again in a moment.'); return; }
    const body = await res.json().catch(() => null);
    const c = res.ok && body?.card ? body.card : noteCard(line);
    if (isLang(c.lang)) setLang(c.lang);
    pending = c.action ? c : null;
    render(c, c.action ? 'pending' : 'info');
  } catch {
    const c = noteCard(line);
    pending = c;
    render(c, 'pending');
  } finally { busy = false; }
}

function setLang(code) {
  if (!isLang(code) || code === langNow()) return;
  st.settings.lang = code;
  save();
  document.documentElement.lang = code;
  restartIn(code);
}

// ---------- Listening ----------

function paintMic() {
  const on = listeningState() === 'on';
  mic.setAttribute('aria-pressed', on ? 'true' : 'false');
  mic.setAttribute('aria-label', on ? 'Microphone on. Mute' : 'Microphone off. Listen');
  mic.innerHTML = icon(on ? 'mic' : 'mic-off');
}
paintMic();

initVoice({
  onInterim(t) { if (t) heard.textContent = t; },
  onUtterance(t, meta) {
    const lang = isLang(meta?.lang) ? meta.lang : langNow();
    if (isLang(meta?.lang)) setLang(meta.lang);
    ask(t, lang);
  },
  onLangHeard(h) { if (h?.sure && isLang(h.lang)) setLang(h.lang); },
  onListening() { paintMic(); },
  onError(code) {
    paintMic();
    if (code === 'not-allowed' || code === 'nomic' || code === 'audio-capture') openKeys(true);
  },
});

let muted = localStorage.getItem(MUTE_KEY) === '1';
function listen() { if (!muted) startContinuous().catch(() => {}).finally(paintMic); }
mic.addEventListener('click', () => {
  const state = listeningState();
  muted = state === 'on';
  try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch { /* fine */ }
  if (state === 'on') pauseContinuous();
  else if (state === 'paused') resumeContinuous();
  else startContinuous();
  setTimeout(paintMic, 50);
});
(async () => {
  let granted = false;
  try { granted = (await navigator.permissions.query({ name: 'microphone' })).state === 'granted'; } catch { /* unknown */ }
  if (granted) { listen(); return; }
  const first = (e) => {
    document.removeEventListener('pointerdown', first, true);
    if (!e.target.closest?.('#mic') && listeningState() === 'off') listen();
  };
  document.addEventListener('pointerdown', first, true);
})();

function openKeys(open = form.hidden) {
  form.hidden = !open;
  keys.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) typed.focus();
}
keys.addEventListener('click', () => openKeys());
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const t = typed.value;
  typed.value = '';
  ask(t, langNow());
});

// ---------- Toast ----------

let toastT = 0;
function toast(text) {
  toastEl.textContent = text;
  toastEl.style.bottom = `${$('bar').offsetHeight + 28}px`;
  toastEl.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => toastEl.classList.remove('on'), 2400);
}

// ---------- The panel ----------

const activeEl = $('active'), foldersEl = $('folders'), q = $('q'), findNote = $('findNote');

function paintActive() {
  if (!db.sessions.length) { activeEl.innerHTML = '<li><p class="empty">Nothing running.</p></li>'; return; }
  const ids = db.sessions.map((s) => s.id).join();
  if (activeEl.dataset.ids !== ids) {
    activeEl.dataset.ids = ids;
    activeEl.replaceChildren(...db.sessions.map((s) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'pill glass'; b.dataset.id = s.id;
      b.addEventListener('click', () => openSession(s));
      li.append(b);
      return li;
    }));
  }
  for (const b of activeEl.querySelectorAll('.pill')) {
    const s = db.sessions.find((x) => x.id === b.dataset.id);
    if (s) b.innerHTML = pillHtml(s, stepAt(s));
  }
}

const hay = (c) => [c.title, c.subtitle, c.heard, ...(c.fields || []).flatMap((f) => [f.label, f.value]), CAT_NAME[c.category]].join(' ').toLowerCase();

function paintFolders() {
  const by = new Map(CATS.map(([k]) => [k, []]));
  for (const t of [...db.tx].sort((a, b) => b.at - a.at)) (by.get(t.card.category) || by.get('other')).push(t);
  const open = new Set([...foldersEl.querySelectorAll('details[open]')].map((d) => d.dataset.cat));
  const list = CATS.filter(([k]) => by.get(k).length);
  if (!list.length) { foldersEl.innerHTML = '<p class="empty">Confirmed cards and finished trips show up here.</p>'; return; }
  foldersEl.innerHTML = list.map(([k, name]) => `
    <details class="folder" data-cat="${k}" ${open.has(k) ? 'open' : ''}>
      <summary><span>${name}</span><span class="n" data-n>${by.get(k).length}</span></summary>
      <ul>${by.get(k).map((t) => { const total = totalOf(t.card); return `
        <li class="tx" data-hay="${esc(hay(t.card))}"><span class="tt">${esc(t.card.title)}</span><span class="ta">${total != null ? rupees(total) : ''}</span>
        <span class="tw">${esc(when(t.at))}</span></li>`; }).join('')}</ul>
    </details>`).join('');
  filter(q.value);
}

/** Filters the folders by words; returns the folders that still have items. */
function filter(text) {
  const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
  const hits = [];
  for (const d of foldersEl.querySelectorAll('.folder')) {
    let n = 0;
    for (const li of d.querySelectorAll('.tx')) {
      const ok = words.every((w) => li.dataset.hay.includes(w));
      li.hidden = !ok;
      if (ok) n++;
    }
    d.hidden = words.length > 0 && n === 0;
    d.querySelector('[data-n]').textContent = String(n);
    if (words.length && n) { d.open = true; hits.push(d); }
    d.classList.remove('hit');
  }
  return hits;
}

function paintPanel() { paintActive(); paintFolders(); }

function openPanel() {
  if (panel.open) return;
  paintPanel();
  findNote.textContent = '';
  panel.showModal();
}
function closePanel() { if (panel.open) panel.close(); }
$('edge').addEventListener('click', openPanel);
$('close').addEventListener('click', closePanel);
panel.addEventListener('click', (e) => { if (e.target === panel) { const r = panel.getBoundingClientRect(); if (e.clientX < r.left) closePanel(); } });
q.addEventListener('input', () => { findNote.textContent = ''; filter(q.value); });
$('find').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = q.value.trim();
  if (!text) return;
  let cat = null, words = null;
  try {
    const res = await fetch('api/find', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: text.slice(0, 200) }) });
    const body = res.ok ? await res.json() : null;
    if (CAT_NAME[body?.category]) cat = body.category;
    if (Array.isArray(body?.words)) words = body.words.join(' ');
  } catch { /* local only */ }
  let target = cat && foldersEl.querySelector(`.folder[data-cat="${cat}"]`);
  if (cat) {
    filter('');
    if (!target) { findNote.textContent = `Nothing in ${CAT_NAME[cat]} yet.`; return; }
    if (words) { const h = filter(words); if (!h.includes(target)) filter(''); }
  } else {
    const h = filter(words || text);
    target = h[0];
    if (!target) { findNote.textContent = 'No match.'; return; }
  }
  target.open = true;
  target.classList.add('hit');
  target.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  target.querySelector('summary').focus();
});

// Swipe left anywhere (mostly horizontal, over 80 px; from the right edge 40 px is enough) opens the panel; swipe
// right inside it closes it.
let sw = null;
document.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.target.closest('.pill, .slide, input, .opt')) { sw = null; return; }
  sw = { x: e.clientX, y: e.clientY, edge: e.clientX >= innerWidth - 24, inPanel: panel.open };
}, true);
document.addEventListener('pointerup', (e) => {
  if (!sw) return;
  const dx = e.clientX - sw.x, dy = e.clientY - sw.y, flat = Math.abs(dx) > 2 * Math.abs(dy);
  if (!sw.inPanel && flat && (dx < -80 || (sw.edge && dx < -40))) openPanel();
  else if (sw.inPanel && flat && dx > 80) closePanel();
  sw = null;
}, true);
document.addEventListener('pointercancel', () => { sw = null; }, true);

// ---------- Start ----------

const help = document.createElement('p');
help.id = 'pillHelp'; help.className = 'sr';
help.textContent = 'Opens the card. Drag to the left edge to dock it.';
document.body.append(help);

if (CSS.supports('backdrop-filter', 'url(#lg-refract)') && /Chrome\//.test(navigator.userAgent) && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  document.documentElement.classList.add('refract');
}
paintPills(true);
setInterval(paintPills, 250);

const say = new URLSearchParams(location.search).get('say');
if (say) ask(say, new URLSearchParams(location.search).get('lang') || langNow());

window.bolkhata = { ...(window.bolkhata || {}), cards: () => JSON.parse(JSON.stringify(db)), ask };

if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !say) navigator.serviceWorker.register('sw.js').catch(() => {});
