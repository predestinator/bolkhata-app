// The full-screen voice surface. Listening is the app's existing voice pipeline. Each finished sentence becomes a spec.
import { st, save } from './store.js';
import { isLang } from './langs.js';
import { initVoice, startContinuous, pauseContinuous, resumeContinuous, listeningState, restartIn } from './voice.js';
import { mount } from './render.js';
import { applyBook, bookEntry, copyOf } from './screen.js';
import { isYes, isNo } from './blocks.js';
import { makeCustomer } from './ledger.js';

const SEED_IDS = new Set(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']);
function ensureDemo() {
  if (!st.customers.length || !st.customers.every((c) => SEED_IDS.has(c.id))) return;
  if (!st.entries.every((e) => String(e.id).startsWith('seed'))) return;
  if (st.customers.some((c) => /^sita\b/i.test(c.name) || (c.nameDev || '').includes('सीता'))) return;
  st.customers.push({ id: 'c8', no: 8, name: 'Sita More', nameDev: 'सीता मोरे', lang: 'mr', phone: '9800000008' });
  const at = new Date();
  at.setHours(Math.min(11, at.getHours()), 0, 0, 0);
  st.entries.push({ id: 'seed-sita', customerId: 'c8', type: 'credit', amount: 450, items: [], note: '', raw: '', at: at.toISOString(), cat: 'other' });
  save();
}
ensureDemo();

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const view = mount(stage);
stage.addEventListener('confirm', () => { if (waiting) confirmWaiting(); });
const heard = $('heard');
const mic = $('mic');
const keys = $('keys');
const form = $('type');
const typed = $('typed');
let prior = null;
let busy = false;
let playToken = 0;
let playTimer = 0;
let waiting = null;

const langNow = () => (isLang(st.settings.lang) ? st.settings.lang : 'hi');
const idleWord = () => { const n = $('idle'); if (n) n.textContent = copyOf(langNow()).empty; };

function setLang(code) {
  if (!isLang(code) || code === langNow()) return;
  st.settings.lang = code;
  save();
  document.documentElement.lang = code;
  idleWord();
  restartIn(code);
}

function paintMic() {
  const on = listeningState() === 'on';
  mic.setAttribute('aria-pressed', on ? 'true' : 'false');
}

function show(spec) {
  prior = spec;
  const idle = $('idle');
  if (idle) idle.remove();
  view.show(spec);
  if (isLang(spec.lang)) setLang(spec.lang);
}

function personNamed(name) {
  const want = String(name || '').toLowerCase();
  return st.customers.find((c) => c.name.toLowerCase() === want || c.name.toLowerCase().startsWith(want) || want.startsWith(c.name.split(' ')[0].toLowerCase()))
    || null;
}

function writeAct(spec) {
  const act = spec.act;
  if (!act || act.kind === 'bill') return;
  const name = act.who || (act.kind === 'order' ? 'Counter' : 'Supplier');
  let person = personNamed(name);
  if (!person) {
    person = makeCustomer({ name, lang: langNow() }, st.customers);
    st.customers.push(person);
  }
  const amount = Number(act.amount);
  if (!(amount > 0)) { save(); return; }
  const stamp = new Date().toISOString();
  const note = act.kind === 'order' ? 'demo order' : 'demo payment';
  if (act.kind === 'order') {
    st.entries.push({ id: 'v' + Date.now().toString(36) + 'c', customerId: person.id, type: 'credit', amount, items: [], note, raw: '', at: stamp, cat: 'other' });
    st.entries.push({ id: 'v' + Date.now().toString(36) + 'p', customerId: person.id, type: 'payment', amount, items: [], note, raw: '', at: stamp, cat: 'other' });
  } else {
    st.entries.push({ id: 'v' + Date.now().toString(36), customerId: person.id, type: 'payment', amount, items: [], note, raw: '', at: stamp, cat: 'other' });
  }
  save();
}

function frame(spec, at) {
  const next = { ...spec, act: { ...spec.act, at } };
  if (next.blocks) next.blocks = next.blocks.map((b) => (b.k === 'steps' ? b : b));
  show(next);
}

function play(spec) {
  window.clearTimeout(playTimer);
  const token = ++playToken;
  waiting = null;
  if (!spec.act) { show(spec); return; }
  if (!spec.act.vpa && st.settings?.vpa) {
    for (const b of spec.blocks || []) if (b.k === 'pay' && !b.vpa) b.vpa = st.settings.vpa;
  }
  let at = 0;
  const step = () => {
    if (token !== playToken) return;
    frame(spec, at);
    if (at === spec.act.hold) { waiting = { spec, token }; return; }
    if (at >= spec.act.steps.length - 1) return;
    at += 1;
    playTimer = window.setTimeout(step, 700);
  };
  step();
}

function confirmWaiting() {
  if (!waiting) return;
  const { spec, token } = waiting;
  waiting = null;
  if (token !== playToken) return;
  writeAct(spec);
  frame(spec, spec.act.steps.length - 1);
}

async function ask(text, lang) {
  const said = String(text || '').replace(/\s+/g, ' ').trim();
  if (!said || busy) return;
  if (waiting && isYes(said)) { heard.textContent = said; confirmWaiting(); return; }
  if (waiting && isNo(said)) { heard.textContent = said; waiting = null; playToken += 1; show({ ...prior, act: null, blocks: [{ k: 'confirm', text: copyOf(langNow()).no, show: 0 }], title: copyOf(langNow()).no }); return; }
  busy = true;
  waiting = null;
  playToken += 1;
  heard.textContent = said;
  try {
    const res = await fetch('api/ui', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: said.slice(0, 500), lang: lang || langNow(), prior }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.spec) { heard.textContent = body?.error || '…'; return; }
    const spec = applyBook(body.spec, { customers: st.customers, entries: st.entries });
    const wrote = bookEntry({ customers: st.customers, entries: st.entries }, spec);
    if (wrote) {
      if (wrote.person) st.customers.push(wrote.person);
      st.entries.push(wrote.entry);
      save();
    }
    play(spec);
  } catch {
    heard.textContent = '…';
  } finally { busy = false; }
}

initVoice({
  onInterim(text) { if (text) heard.textContent = text; },
  onUtterance(text, meta) {
    const lang = isLang(meta?.lang) ? meta.lang : langNow();
    if (isLang(meta?.lang)) setLang(meta.lang);
    ask(text, lang);
  },
  onLangHeard(h) { if (h?.sure && isLang(h.lang)) setLang(h.lang); },
  onListening() { paintMic(); },
  onError(code) {
    paintMic();
    if (code === 'not-allowed' || code === 'nomic' || code === 'audio-capture') {
      form.hidden = false;
      keys.setAttribute('aria-expanded', 'true');
      typed.focus();
    }
  },
});

mic.addEventListener('click', () => {
  const state = listeningState();
  if (state === 'on') pauseContinuous();
  else if (state === 'paused') resumeContinuous();
  else startContinuous();
});
keys.addEventListener('click', () => {
  form.hidden = !form.hidden;
  keys.setAttribute('aria-expanded', form.hidden ? 'false' : 'true');
  if (!form.hidden) typed.focus();
});
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = typed.value;
  typed.value = '';
  ask(text, langNow());
});

const say = new URLSearchParams(location.search).get('say');
if (say) ask(say, new URLSearchParams(location.search).get('lang') || langNow());
else idleWord();

if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !say) navigator.serviceWorker.register('sw.js').catch(() => {});
