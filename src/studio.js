// The full-screen voice surface. Listening is the app's existing voice pipeline. Each finished sentence becomes a spec.
import { st, save } from './store.js';
import { isLang } from './langs.js';
import { initVoice, startContinuous, pauseContinuous, resumeContinuous, listeningState, restartIn } from './voice.js';
import { mount } from './render.js';
import { applyBook, copyOf } from './screen.js';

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
const heard = $('heard');
const mic = $('mic');
const keys = $('keys');
const form = $('type');
const typed = $('typed');
let prior = null;
let busy = false;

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

async function ask(text, lang) {
  const said = String(text || '').replace(/\s+/g, ' ').trim();
  if (!said || busy) return;
  busy = true;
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
    prior = spec;
    const idle = $('idle');
    if (idle) idle.remove();
    view.show(spec);
    if (isLang(spec.lang)) setLang(spec.lang);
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
