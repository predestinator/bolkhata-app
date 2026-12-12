// Ticket sounds and haptics (against fakes of Web Audio, vibrate and the iOS switch), the language-morph
// greeting data and DOM contract, and voice onboarding in Hindi, Marathi, English and mixes. No browser, no network.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as Snd from '../src/sound.js';
import { GREETINGS, GLYPHS, glyphFor, scriptOf, splitSentences, mountMorph, fontFor } from '../src/morph.js';
import * as O from '../src/onboard.js';

const g = globalThis;
const setGlobal = (name, value) => Object.defineProperty(g, name, { value, configurable: true, writable: true });

// ---- Web Audio fake ----------------------------------------------------------------------------------------------
class Param {
  constructor(v = 0) { this.value = v; this.calls = []; }
  setValueAtTime(v, t) { this.calls.push(['set', v, t]); }
  linearRampToValueAtTime(v, t) { this.calls.push(['lin', v, t]); }
  exponentialRampToValueAtTime(v, t) {
    if (!(v > 0)) throw new RangeError('exponential ramp target must be positive');
    this.calls.push(['exp', v, t]);
  }
}
function fakeAudio({ state = 'suspended', throwOnNew = false, rejectResume = false } = {}) {
  const log = { made: 0, nodes: [], starts: [], resumes: 0, suspends: 0 };
  class Node {
    constructor(kind, ctx) { this.kind = kind; this.ctx = ctx; this.out = []; log.nodes.push(this); }
    connect(n) { this.out.push(n); return n; }
    disconnect() { this.out = []; }
  }
  class Source extends Node {
    start(t = 0, offset, dur) { log.starts.push({ kind: this.kind, t, dur, node: this }); }
    stop(t) { this.stopAt = t; }
  }
  class Ctx {
    constructor() {
      if (throwOnNew) throw new Error('no audio device');
      log.made++; this.state = state; this.currentTime = 1; this.sampleRate = 48000; this.destination = new Node('destination', this);
    }
    resume() { log.resumes++; if (rejectResume) return Promise.reject(new Error('not allowed')); this.state = 'running'; return Promise.resolve(); }
    suspend() { log.suspends++; this.state = 'suspended'; return Promise.resolve(); }
    createGain() { const n = new Node('gain', this); n.gain = new Param(1); return n; }
    createBiquadFilter() { const n = new Node('biquad', this); n.frequency = new Param(350); n.Q = new Param(1); return n; }
    createDynamicsCompressor() { const n = new Node('comp', this); for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new Param(0); return n; }
    createOscillator() { const n = new Source('osc', this); n.frequency = new Param(440); return n; }
    createBufferSource() { const n = new Source('buffer', this); n.playbackRate = new Param(1); return n; }
    createBuffer(ch, len, rate) { const data = new Float32Array(len); return { length: len, sampleRate: rate, getChannelData: () => data }; }
  }
  return { Ctx, log };
}
const gainsOf = (log) => log.nodes.filter((n) => n.kind === 'gain' && n.gain.calls.length);
const noiseStarts = (log) => log.starts.filter((s) => s.kind === 'buffer' && s.node.buffer?.length > 1);

beforeEach(() => {
  Snd._reset();
  delete g.AudioContext; delete g.webkitAudioContext; delete g.document; delete g.HTMLInputElement; delete g.matchMedia;
  setGlobal('navigator', {});
});

test('sound: every call is a silent no-op without Web Audio, vibrate or a DOM', () => {
  for (const f of ['unlock', 'punch', 'tick', 'ok', 'no']) assert.equal(Snd[f](), false, f);
  for (const k of ['punch', 'tick', 'ok', 'no', 'bogus', undefined]) assert.equal(Snd.haptic(k), false);
  setGlobal('navigator', undefined);
  assert.doesNotThrow(() => { Snd.punch(); Snd.haptic('punch'); Snd.setEnabled(false); Snd.setEnabled(true); });
});

test('sound: one lazily created context, resumed by unlock() from the gesture', () => {
  const { Ctx, log } = fakeAudio();
  g.AudioContext = Ctx;
  assert.equal(log.made, 0, 'nothing is created at import');
  assert.equal(Snd.unlock(), true);
  assert.equal(log.made, 1); assert.equal(log.resumes, 1);
  Snd.punch(); Snd.tick(); Snd.unlock(); Snd.ok(); Snd.no();
  assert.equal(log.made, 1, 'the same context is reused');
  // the silent unlock buffer plays at once, inside the gesture
  assert.ok(log.starts.some((s) => s.kind === 'buffer' && s.node.buffer.length === 1 && s.t === 0));
});

test('sound: webkitAudioContext works too (older Safari)', () => {
  const { Ctx, log } = fakeAudio();
  g.webkitAudioContext = Ctx;
  assert.equal(Snd.punch(), true);
  assert.equal(log.made, 1);
});

test('sound: punch is two snaps about 90 ms apart, each a little different', () => {
  const { Ctx, log } = fakeAudio({ state: 'running' });
  g.AudioContext = Ctx;
  const pitches = new Set();
  for (let i = 0; i < 6; i++) {
    log.starts.length = 0; log.nodes.length = 0;
    assert.equal(Snd.punch(), true);
    const snaps = noiseStarts(log).map((s) => s.t).sort((a, b) => a - b);
    assert.equal(snaps.length, 2, 'two noise bursts');
    const gap = snaps[1] - snaps[0];
    assert.ok(gap >= 0.08 && gap <= 0.1, `gap ${gap}`);
    log.nodes.filter((n) => n.kind === 'biquad' && n.type === 'bandpass').forEach((n) => pitches.add(Math.round(n.frequency.value)));
  }
  assert.ok(pitches.size > 2, 'pitch varies between punches');
});

test('sound: levels stay gentle, ramps never target zero, every sound ends within about 400 ms', () => {
  const limits = { punch: 0.22, tick: 0.12, ok: 0.45, no: 0.3 };
  for (const [kind, maxLen] of Object.entries(limits)) {
    Snd._reset();
    const { Ctx, log } = fakeAudio({ state: 'running' });
    g.AudioContext = Ctx;
    assert.equal(Snd[kind](), true, kind);
    const t0 = Math.min(...log.starts.map((s) => s.t));
    const ends = log.starts.map((s) => (s.node.stopAt ?? s.t + (s.dur ?? 0)) - t0);
    assert.ok(Math.max(...ends) <= maxLen, `${kind} lasts ${Math.max(...ends)}`);
    for (const n of gainsOf(log)) {
      const peak = Math.max(...n.gain.calls.map((c) => c[1]));
      assert.ok(peak <= 0.4, `${kind} voice peak ${peak}`);
      assert.ok(n.gain.calls.filter((c) => c[0] === 'exp').every((c) => c[1] > 0));
    }
    const master = log.nodes.find((n) => n.kind === 'gain' && n.out.some((o) => o.kind === 'comp'));
    assert.ok(master && master.gain.value <= 0.6, 'master gain through a limiter');
  }
});

test('sound: ok is the punch then a two-note chime; no is one low thud', () => {
  const { Ctx, log } = fakeAudio({ state: 'running' });
  g.AudioContext = Ctx;
  Snd.ok();
  assert.equal(noiseStarts(log).length, 2);
  const chime = log.starts.filter((s) => s.kind === 'osc' && s.node.frequency.calls[0]?.[1] >= 1300).map((s) => s.node.frequency.calls[0][1]);
  assert.ok(chime.includes(1318.5) && chime.includes(1760), 'E6 then A6');
  log.starts.length = 0; log.nodes.length = 0;
  Snd.no();
  const thud = log.starts.find((s) => s.kind === 'osc');
  assert.ok(thud.node.frequency.calls[0][1] <= 160, 'low');
  assert.equal(noiseStarts(log).length, 1);
});

test('sound: setEnabled(false) silences everything and lets the context sleep; true brings it back', () => {
  const { Ctx, log } = fakeAudio({ state: 'running' });
  g.AudioContext = Ctx;
  Snd.tick();
  const before = log.nodes.length;
  Snd.setEnabled(false);
  assert.equal(log.suspends, 1);
  for (const f of ['punch', 'tick', 'ok', 'no', 'unlock']) assert.equal(Snd[f](), false);
  assert.equal(log.nodes.length, before, 'no nodes made while off');
  assert.equal(Snd.isEnabled(), false);
  Snd.setEnabled(true);
  assert.equal(Snd.punch(), true);
});

test('sound: never throws when the device refuses (constructor throws, resume rejects)', async () => {
  g.AudioContext = fakeAudio({ throwOnNew: true }).Ctx;
  assert.equal(Snd.punch(), false);
  assert.equal(Snd.unlock(), false);
  Snd._reset();
  const unhandled = [];
  const onRej = (e) => unhandled.push(e);
  process.on('unhandledRejection', onRej);
  g.AudioContext = fakeAudio({ rejectResume: true }).Ctx;
  assert.equal(Snd.unlock(), true);
  assert.equal(Snd.punch(), true);
  await new Promise((r) => setTimeout(r, 20));
  process.off('unhandledRejection', onRej);
  assert.deepEqual(unhandled, []);
});

test('haptics: navigator.vibrate patterns per kind (Android); off switch; a throwing vibrate is fine', () => {
  const calls = [];
  setGlobal('navigator', { vibrate: (p) => { calls.push(p); return true; } });
  for (const k of ['punch', 'tick', 'ok', 'no']) assert.equal(Snd.haptic(k), true);
  assert.deepEqual(calls[0], [14, 80, 14], 'punch: two short pulses');
  assert.equal(calls[0].filter((_, i) => i % 2 === 0).length, 2);
  assert.deepEqual(calls[1], [8]);
  assert.equal(calls[2].filter((_, i) => i % 2 === 0).length, 3, 'ok: punch and one more');
  assert.equal(calls[3].length, 1);
  calls[0].push(999);
  assert.deepEqual(Snd.VIBRATE.punch, [14, 80, 14], 'callers get a copy');
  assert.equal(Snd.haptic('bogus'), false);
  Snd.setHaptics(false);
  assert.equal(Snd.haptic('punch'), false);
  assert.equal(calls.length, 4);
  Snd.setHaptics(true);
  setGlobal('navigator', { vibrate: () => { throw new Error('blocked'); } });
  assert.equal(Snd.haptic('punch'), false);
});

// ---- iOS switch fake ----
function fakeDom() {
  const clicks = [], appended = [], listeners = {};
  class El {
    constructor(tag) { this.tagName = tag.toUpperCase(); this.attrs = {}; this.style = {}; this.children = []; this.isConnected = false; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    appendChild(c) { this.children.push(c); c.parent = this; c.isConnected = this.isConnected; return c; }
    addEventListener(t, f) { (listeners[t] ||= []).push(f); }
    remove() { this.isConnected = false; }
    click() {
      clicks.push(this);
      const input = this.children[0];
      if (input) input.checked = !input.checked;
      let stopped = false;
      for (const f of listeners.click || []) f({ stopPropagation: () => { stopped = true; } });
      if (!stopped) doc.bubbled = (doc.bubbled || 0) + 1;
    }
  }
  const body = new El('body'); body.isConnected = true;
  const origAppend = body.appendChild.bind(body);
  body.appendChild = (c) => { appended.push(c); return origAppend(c); };
  const doc = { body, documentElement: body, activeElement: body, createElement: (t) => new El(t) };
  class HTMLInputElement {}
  HTMLInputElement.prototype.switch = false;
  return { doc, HTMLInputElement, clicks, appended };
}

test('haptics: iOS 18 Safari switch trick, hidden, aria-hidden, clicked once per tap, twice for punch', async () => {
  const { doc, HTMLInputElement, clicks, appended } = fakeDom();
  setGlobal('document', doc); setGlobal('HTMLInputElement', HTMLInputElement);
  setGlobal('matchMedia', (q) => ({ matches: q === '(pointer: coarse)' }));
  assert.equal(Snd.haptic('punch'), true);
  assert.equal(clicks.length, 1, 'first tap inside the gesture');
  await new Promise((r) => setTimeout(r, Snd.IOS_TAPS.punch * 90 + 60));
  assert.equal(clicks.length, 2, 'punch: two system haptics');
  assert.equal(appended.length, 1, 'one hidden element, reused');
  const label = appended[0], input = label.children[0];
  assert.equal(label.getAttribute('aria-hidden'), 'true');
  assert.match(label.style.cssText, /position:fixed/); assert.match(label.style.cssText, /opacity:0/); assert.match(label.style.cssText, /pointer-events:none/);
  assert.equal(input.type, 'checkbox'); assert.equal(input.getAttribute('switch'), ''); assert.equal(input.tabIndex, -1);
  assert.equal(doc.bubbled || 0, 0, 'our click never reaches app handlers');
  Snd.haptic('tick');
  assert.equal(clicks.length, 3);
  assert.equal(appended.length, 1);
});

test('haptics: no iOS trick without the switch input or on a fine pointer', () => {
  const { doc, HTMLInputElement, clicks } = fakeDom();
  setGlobal('document', doc);
  setGlobal('HTMLInputElement', class {});            // no "switch" in the prototype: not WebKit
  assert.equal(Snd.haptic('punch'), false);
  setGlobal('HTMLInputElement', HTMLInputElement);
  setGlobal('matchMedia', () => ({ matches: false })); // desktop Safari with a mouse
  assert.equal(Snd.haptic('punch'), false);
  assert.equal(clicks.length, 0);
});

// ---- Morph -------------------------------------------------------------------------------------------------------
const NEEDED = ['hi', 'mr', 'en', 'bn', 'ta', 'te', 'gu', 'kn', 'ml', 'pa', 'ur', 'or'];
const SCRIPT_OF_LANG = { hi: 'Deva', mr: 'Deva', en: 'Latn', bn: 'Beng', ta: 'Taml', te: 'Telu', gu: 'Gujr', kn: 'Knda', ml: 'Mlym', pa: 'Guru', ur: 'Arab', or: 'Orya', ar: 'Arab', zh: 'Hani', ru: 'Cyrl', es: 'Latn' };

test('morph: GREETINGS cover 12+ languages, Hindi and Marathi first, each written in its own script', () => {
  assert.ok(GREETINGS.length >= 12);
  assert.deepEqual(GREETINGS.slice(0, 2).map((p) => p.lang), ['hi', 'mr']);
  const langs = GREETINGS.map((p) => p.lang);
  assert.equal(new Set(langs).size, langs.length, 'unique langs');
  for (const l of NEEDED) assert.ok(langs.includes(l), `has ${l}`);
  for (const p of GREETINGS) {
    assert.ok(typeof p.text === 'string' && p.text.trim().length > 8, p.lang);
    assert.equal(p.text, p.text.normalize('NFC'), `${p.lang} is NFC`);
    assert.equal(scriptOf(p.text), SCRIPT_OF_LANG[p.lang], `${p.lang} script`);
    assert.equal(splitSentences(p.text).length, 2, `${p.lang}: "no language" + "just speak"`);
    assert.doesNotMatch(p.text, /!/, 'calm, no exclamation');
  }
});

test('morph: Urdu and Arabic are right-to-left, the rest left-to-right', () => {
  const ur = GREETINGS.find((p) => p.lang === 'ur');
  assert.equal(ur.dir, 'rtl');
  assert.equal(GREETINGS.find((p) => p.lang === 'ar').dir, 'rtl');
  for (const p of GREETINGS.filter((x) => !['ur', 'ar'].includes(x.lang))) assert.notEqual(p.dir, 'rtl');
});

test('morph: the gathered letter is never from either neighbouring sentence\'s script, and changes every time', () => {
  assert.equal(new Set(GLYPHS.map((x) => x.script)).size, GLYPHS.length);
  for (const gl of GLYPHS) assert.equal(scriptOf(gl.ch), gl.script, gl.ch);
  let prev = null;
  for (let i = 0; i < GREETINGS.length * 2; i++) {
    const gl = glyphFor(i);
    assert.notEqual(gl.script, scriptOf(GREETINGS[i % GREETINGS.length].text));
    assert.notEqual(gl.script, scriptOf(GREETINGS[(i + 1) % GREETINGS.length].text));
    assert.notEqual(gl.ch, prev?.ch);
    prev = gl;
  }
  assert.ok(glyphFor(0, [{ text: 'नमस्ते', lang: 'hi' }]).script !== 'Deva', 'works with a single phrase');
});

test('morph: font stacks are system fonts per script', () => {
  assert.match(fontFor('Deva', 30), /Noto Sans Devanagari.*Nirmala UI.*sans-serif$/);
  assert.match(fontFor('Taml', 30), /Tamil/);
  assert.match(fontFor('Arab', 30, 600), /^600 30px/);
  assert.doesNotMatch(Object.values({ a: fontFor('Hani', 20) }).join(), /url\(|https?:/);
});

// A small fake DOM, enough for the text (reduced-motion) path and the controller contract.
function morphDom() {
  const listeners = new Map();
  class N {
    constructor(tag) { this.tagName = tag; this.childNodes = []; this.style = { cssText: '' }; this.attrs = {}; this.textContent = ''; this.parent = null; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    append(...cs) { for (const c of cs) { c.parent = this; this.childNodes.push(c); } }
    prepend(...cs) { for (const c of cs) { c.parent = this; this.childNodes.unshift(c); } }
    replaceChildren(...cs) { this.childNodes = []; this.append(...cs); if (cs.every((c) => c.tagName === '#text' || c.tagName === 'span')) this.textContent = cs.map((c) => c.textContent).join(''); }
    remove() { if (this.parent) this.parent.childNodes = this.parent.childNodes.filter((c) => c !== this); this.parent = null; }
    getBoundingClientRect() { return { width: 390, height: 300 }; }
    getContext() { return null; }                    // no canvas: must fall back to text
  }
  const win = {
    getComputedStyle: () => ({ position: 'static', getPropertyValue: () => '', color: 'rgb(42,30,23)' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    setTimeout: (f, ms) => setTimeout(f, ms <= 600 ? 1 : ms), clearTimeout: (id) => clearTimeout(id),   // crossfade delay shortened, rotation real
    requestAnimationFrame: () => 0, cancelAnimationFrame() {}, devicePixelRatio: 2,
  };
  const doc = { hidden: false, defaultView: win, createElement: (t) => new N(t), createTextNode: (s) => Object.assign(new N('#text'), { textContent: s }),
    addEventListener: (t, f) => listeners.set(t, f), removeEventListener: (t) => listeners.delete(t) };
  const el = new N('div');
  el.ownerDocument = doc;
  return { el, doc, N };
}

test('morph: mountMorph without an element, or without canvas, never throws; text path keeps lang and dir', async () => {
  const idle = mountMorph(null);
  assert.doesNotThrow(() => { idle.next(); idle.stop(); });
  assert.equal(idle.state().mode, 'off');

  const { el, N } = morphDom();
  const keep = new N('h1'); keep.textContent = 'fallback';
  el.append(keep);
  const ctl = mountMorph(el, { reducedMotion: false, interval: 60000 });
  try {
  assert.equal(ctl.state().mode, 'text', 'no 2D context: crossfade instead');
  const live = el.childNodes.find((c) => c.attrs['data-morph-text'] === '');
  assert.ok(live);
  assert.equal(live.lang, 'hi'); assert.equal(live.dir, 'ltr');
  assert.equal(live.getAttribute('aria-live'), 'polite');
  assert.equal(live.childNodes.filter((c) => c.tagName === 'span').length, 2, 'one block per sentence');
  assert.equal(live.textContent.replace(/\s+/g, ' '), GREETINGS[0].text.replace(/\s+/g, ' '));
  assert.equal(el.style.position, 'relative');
  ctl.next();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(ctl.state().index, 1);
  assert.equal(live.lang, 'mr');
  } finally { ctl.stop(); }
  ctl.stop();
  assert.deepEqual(el.childNodes, [keep], 'stop() puts back what was there');
  assert.equal(el.style.position, '');
  assert.equal(ctl.state().mode, 'off');
});

test('morph: an RTL phrase sets dir=rtl on the live text, and the live region goes quiet after one round', async () => {
  const { el } = morphDom();
  const phrases = GREETINGS.filter((p) => ['ur', 'hi'].includes(p.lang));
  const ctl = mountMorph(el, { phrases, reducedMotion: true, interval: 60000 });
  try {
  const live = el.childNodes.find((c) => c.attrs['data-morph-text'] === '');
  assert.equal(live.lang, 'hi');
  ctl.next(); await new Promise((r) => setTimeout(r, 30));
  assert.equal(live.lang, 'ur'); assert.equal(live.dir, 'rtl');
  ctl.next(); await new Promise((r) => setTimeout(r, 30));
  assert.equal(live.getAttribute('aria-live'), 'off');
  } finally { ctl.stop(); }
});

// ---- Onboarding --------------------------------------------------------------------------------------------------
const run = (answers, lang = 'hi') => {
  let p = {};
  const log = [];
  for (const text of answers) {
    const q = O.question(p, lang);
    const r = O.answer(p, q.step, text, lang);
    log.push({ q, r });
    p = r.profile;
  }
  return { p, log, last: O.question(p, lang) };
};

test('onboard: steps, needsOnboarding, and every question in three languages', () => {
  assert.deepEqual(O.STEPS, ['lang', 'shop', 'owner', 'upi', 'done']);
  assert.equal(O.needsOnboarding(undefined), true);
  assert.equal(O.needsOnboarding({}), true);
  assert.equal(O.needsOnboarding({ onboarded: true }), false);
  for (const lang of ['hi', 'mr', 'en']) {
    let p = { lang, answered: [] };
    for (const step of O.STEPS) {
      const q = O.question(p, lang);
      assert.equal(q.step, step);
      assert.ok(q.say && q.show, `${lang} ${step}`);
      assert.ok(q.show.length < q.say.length, `${lang} ${step}: show is the shorter line`);
      assert.doesNotMatch(q.say + q.show, /!|—/, 'no exclamation marks or em dashes');
      if (step !== 'done') p = { ...p, answered: [...p.answered, step] };
    }
  }
  assert.match(O.question({}, 'mr').say, /तुमच्या भाषेत/);
  assert.match(O.question({}, 'en').show, /language/);
});

test('onboard: a full Hindi run, start to "ready"', () => {
  const { p, log, last } = run(['नमस्ते, मैं रमेश हूँ', 'मेरी दुकान का नाम श्री गणेश किराना है', 'मेरा नाम रमेश है', 'रमेश एट ओकेएसबीआई']);
  assert.equal(p.lang, 'hi');
  assert.equal(p.shop, 'श्री गणेश किराना');
  assert.equal(p.owner, 'रमेश');
  assert.equal(p.vpa, 'ramesh@oksbi');
  assert.equal(p.onboarded, true);
  assert.equal(O.needsOnboarding(p), false);
  assert.ok(log.every((x) => x.r.ok));
  assert.equal(last.step, 'done');
  assert.equal(last.say, 'नमस्ते रमेश जी, श्री गणेश किराना तैयार है। स्क्रीन छूकर बोलिए।');
  assert.match(log[2].q.say, /^श्री गणेश किराना।/, 'the owner question carries the shop name');
  const fin = O.answer(p, 'done', '', 'hi');
  assert.ok(fin.ok); assert.equal(fin.profile.onboarded, true); assert.equal(fin.reply, last.say);
});

test('onboard: a full Marathi run', () => {
  const { p, last } = run(['नमस्कार, मी सुनीता', 'माझ्या दुकानाचं नाव साई किराणा आहे', 'माझं नाव सुनीता पाटील', 'नंतर']);
  assert.equal(p.lang, 'mr');
  assert.equal(p.shop, 'साई किराणा');
  assert.equal(p.owner, 'सुनीता पाटील');
  assert.equal(p.vpa, undefined, 'skipped: nothing written over settings');
  assert.deepEqual(p.skipped, ['upi']);
  assert.equal(last.say, 'नमस्कार सुनीता पाटील जी, साई किराणा तयार आहे. स्क्रीनला स्पर्श करून बोला.');
});

test('onboard: a full English run, and Hinglish', () => {
  const en = run(['Hello, I am Imran', 'Ganesh General Store', 'I am Imran', '9876543210 at paytm'], 'en');
  assert.equal(en.p.lang, 'en');
  assert.equal(en.p.shop, 'Ganesh General Store');
  assert.equal(en.p.owner, 'Imran');
  assert.equal(en.p.vpa, '9876543210@paytm'); assert.equal(en.p.phone, '9876543210');
  assert.equal(en.last.say, 'Namaste Imran ji, Ganesh General Store is ready. Touch the screen and speak.');
  const hing = run(['mera naam Ramesh hai', 'shop ka naam sharma kirana hai', 'main Ramesh hoon', 'ramesh at ybl'], 'en');
  assert.equal(hing.p.lang, 'hi');
  assert.equal(hing.p.shop, 'Sharma Kirana');
  assert.equal(hing.p.owner, 'Ramesh');
  assert.equal(hing.p.vpa, 'ramesh@ybl');
  assert.match(hing.last.say, /^नमस्ते Ramesh जी, Sharma Kirana तैयार है/);
});

test('onboard: language from anything said, or from a language name', () => {
  const cases = [
    ['नमस्ते', 'hi'], ['राम राम, मैं रमेश हूँ', 'hi'], ['नमस्कार, मी सुनीता', 'mr'], ['मला मराठी येते', 'mr'], ['मराठी', 'mr'],
    ['Hindi', 'hi'], ['हिंदी में', 'hi'], ['English please', 'en'], ['इंग्लिश', 'en'], ['Hello I am Ramesh', 'en'], ['Ramesh', 'en'],
    ['mera naam Ramesh hai', 'hi'], ['mi Sunita aahe', 'mr'], ['marathi mein baat karo', 'mr'],
    ['வணக்கம்', 'en'], ['ನಮಸ್ಕಾರ', 'en'], ['হ্যালো', 'hi'], ['السلام علیکم', 'hi'],
  ];
  for (const [said, want] of cases) assert.equal(O.langFromSpeech(said), want, said);
  const r = O.answer({}, 'lang', 'मराठी', 'hi');
  assert.equal(r.reply, 'बरं, आपण मराठीत बोलूया.');
  assert.deepEqual(r.profile.answered, ['lang']);
});

test('onboard: shop names come out clean in every language', () => {
  const cases = [
    ['मेरी दुकान का नाम श्री गणेश किराना है', 'श्री गणेश किराना'],
    ['दुकान का नाम है बालाजी स्टोर्स', 'बालाजी स्टोर्स'],
    ['हमारी दुकान लक्ष्मी जनरल स्टोर है', 'लक्ष्मी जनरल स्टोर'],
    ['श्री गणेश किराना मेरी दुकान का नाम है', 'श्री गणेश किराना'],
    ['माझ्या दुकानाचं नाव साई किराणा आहे', 'साई किराणा'],
    ['साई किराणा असं नाव आहे', 'साई किराणा'],
    ['Ganesh General Store', 'Ganesh General Store'],
    ['my shop is called Ganesh General Store', 'Ganesh General Store'],
    ['the name of my shop is Lucky Stores', 'Lucky Stores'],
    ["it's called lucky stores", 'Lucky Stores'],
    ['shop ka naam Sharma Kirana hai', 'Sharma Kirana'],
    ['mera dukaan ka naam hai Om Sai Provision', 'Om Sai Provision'],
    ['Ganesh Shop', 'Ganesh Shop'],
    ['Sharma and Sons', 'Sharma and Sons'],
    ['Main Road Stores', 'Main Road Stores'],
    ['24x7 मार्ट', '24x7 मार्ट'],
  ];
  for (const [said, want] of cases) assert.equal(O.extractNames(said, 'shop').shop, want, said);
  const r = O.answer({ lang: 'hi', answered: ['lang'] }, 'shop', 'मेरी दुकान का नाम श्री गणेश किराना है');
  assert.equal(r.reply, 'ठीक है, श्री गणेश किराना।');
});

test('onboard: owner names come out clean, honorifics dropped', () => {
  const cases = [
    ['मैं रमेश हूँ', 'रमेश'], ['मेरा नाम रमेश कुमार है जी', 'रमेश कुमार'], ['रमेश बोल रहा हूँ', 'रमेश'], ['नाम रमेश', 'रमेश'], ['श्री रमेश जी', 'रमेश'],
    ['माझं नाव सुनीता', 'सुनीता'], ['मी सुनीता पाटील आहे', 'सुनीता पाटील'],
    ['I am Imran', 'Imran'], ['Myself Ramesh Patil', 'Ramesh Patil'], ['this is imran speaking', 'Imran'], ['Balaji', 'Balaji'],
    ['Mera naam Ramesh hai', 'Ramesh'], ['main Ramesh hoon', 'Ramesh'],
  ];
  for (const [said, want] of cases) assert.equal(O.extractNames(said, 'owner').owner, want, said);
});

test('onboard: shop and owner in one breath fill both, and the owner question is skipped', () => {
  const p0 = { lang: 'hi', answered: ['lang'] };
  const r = O.answer(p0, 'shop', 'मेरा नाम रमेश है और मेरी दुकान श्री गणेश किराना है');
  assert.equal(r.profile.shop, 'श्री गणेश किराना');
  assert.equal(r.profile.owner, 'रमेश');
  assert.equal(O.question(r.profile).step, 'upi');
  assert.equal(r.reply, 'ठीक है, श्री गणेश किराना। नमस्ते रमेश जी।');
  assert.deepEqual(p0, { lang: 'hi', answered: ['lang'] }, 'input profile untouched');
  const en = O.extractNames('My name is Ramesh and my shop is Ganesh Kirana', 'owner');
  assert.deepEqual(en, { owner: 'Ramesh', shop: 'Ganesh Kirana' });
  assert.deepEqual(O.extractNames('Mera naam Ramesh hai aur meri dukaan Ganesh Kirana', 'shop'), { shop: 'Ganesh Kirana', owner: 'Ramesh' });
});

test('onboard: UPI IDs from spoken and typed forms', () => {
  const cases = [
    ['ramesh at oksbi', 'ramesh@oksbi'], ['Ramesh@OKSBI', 'ramesh@oksbi'], ['रमेश ॲट ybl', 'ramesh@ybl'], ['रमेश एट ओके एसबीआई', 'ramesh@oksbi'],
    ['मेरा यूपीआई रमेश एट वाईबीएल है', 'ramesh@ybl'], ['sunita at o k s b i', 'sunita@oksbi'], ['ramesh dot kumar at okhdfcbank', 'ramesh.kumar@okhdfcbank'],
    ['इमरान एट आईबीएल', 'imran@ibl'], ['सुनीता ॲट ओकेएक्सिस', 'sunita@okaxis'], ['ramesh at the rate oksbi', 'ramesh@oksbi'],
    ['रमेश एट द रेट वाईबीएल', 'ramesh@ybl'], ['ramesh das at ybl', 'rameshdas@ybl'], ['ramesh one two three at ybl', 'ramesh123@ybl'],
    ['ramesh oksbi', 'ramesh@oksbi'], ['ramesh at why b l', 'ramesh@ybl'], ['ramesh at okay sbi', 'ramesh@oksbi'],
  ];
  for (const [said, want] of cases) assert.equal(O.parseUpi(said).vpa, want, said);
  assert.equal(O.isVpa('ramesh@oksbi'), true);
  for (const bad of ['ramesh', '@oksbi', 'ramesh@', 'r@x', 'ram esh@ybl', 'ramesh@ok sbi', 'a@b@c']) assert.equal(O.isVpa(bad), false, bad);
});

test('onboard: phone numbers, digits or words, Hindi, Marathi and English; vpa only when UPI is said', () => {
  const phone = [
    ['9876543210', '', '9876543210'], ['+91 98765 43210', '', '9876543210'], ['98765-43210', '', '9876543210'], ['०९८७६५४३२१०', '', '9876543210'],
    ['nine eight seven six five four three two one zero', '', '9876543210'],
    ['ninety eight seventy six five four three two one zero', '', '9876543210'],
    ['double nine eight seven six five four three two one', '', '9987654321'],
    ['नौ आठ सात छह पांच चार तीन दो एक शून्य', '', '9876543210'],
    ['नऊ आठ सात सहा पाच चार तीन दोन एक शून्य', '', '9876543210'],
    ['98765 43210 लिख दो', '', '9876543210'],
    ['मेरा यूपीआई नंबर 9876543210 है', '9876543210@upi', '9876543210'],
    ['9876543210 upi', '9876543210@upi', '9876543210'],
    ['9876543210 at paytm', '9876543210@paytm', '9876543210'],
    ['9876543210 पेटीएम', '9876543210@paytm', '9876543210'],
  ];
  for (const [said, vpa, ph] of phone) {
    const r = O.parseUpi(said);
    assert.equal(r.vpa, vpa, said); assert.equal(r.phone, ph, said);
  }
  assert.deepEqual(O.parseUpi('987654321'), { error: 'phone' });
  assert.deepEqual(O.parseUpi('ramesh at'), { error: 'handle' });
  assert.deepEqual(O.parseUpi('पता नहीं क्या'), { error: 'upi' });
  const r = O.answer({ lang: 'hi', answered: ['lang', 'shop', 'owner'] }, 'upi', '9876543210');
  assert.ok(r.ok);
  assert.equal(r.profile.vpa, ''); assert.equal(r.profile.phone, '9876543210'); assert.equal(r.profile.onboarded, true);
  assert.match(r.reply, /98765 43210/);
  const bad = O.answer({ lang: 'en', answered: ['lang'] }, 'upi', '98765');
  assert.equal(bad.ok, false);
  assert.match(bad.reply, /UPI ID|ten digit/);
});

test('onboard: skip, later, baad mein, नंतर, नहीं on any step but the first', () => {
  const skips = { shop: ['नहीं', 'बाद में', 'skip', 'दुकान का नाम बाद में बताऊँगा', 'rehne do'], owner: ['later', 'अभी नहीं', 'नाम नहीं बताना', 'नको'], upi: ['UPI नहीं है', 'मेरे पास यूपीआई नहीं है', 'नंतर सांगतो', "I don't have UPI", 'baad mein'] };
  for (const [step, list] of Object.entries(skips)) for (const said of list) {
    assert.equal(O.isSkip(said, step), true, `${step}: ${said}`);
    const r = O.answer({ lang: 'hi', answered: ['lang'] }, step, said);
    assert.ok(r.ok); assert.ok(r.profile.answered.includes(step)); assert.equal(r.profile[step === 'upi' ? 'vpa' : step], undefined);
  }
  for (const said of ['रमेश', 'Ganesh Stores', '9876543210', 'ramesh at ybl']) assert.equal(O.isSkip(said, 'upi'), false, said);
  assert.equal(O.isSkip('नहीं', 'lang'), false);
  const lang = O.answer({}, 'lang', 'नहीं', 'hi');
  assert.ok(lang.ok); assert.equal(lang.profile.lang, 'hi', 'the first step always sets a language');
  // skipping all the way still finishes
  const { p, last } = run(['hello', 'skip', 'skip', 'skip'], 'en');
  assert.equal(p.onboarded, true); assert.equal(p.shop, undefined);
  assert.equal(last.say, 'Your book is ready. Touch the screen and speak.');
});

test('onboard: empty or unreadable answers ask again in the right language, without changing the profile', () => {
  const p = { lang: 'mr', answered: ['lang'] };
  for (const step of ['shop', 'owner', 'upi']) {
    const r = O.answer(p, step, '   ', 'hi');
    assert.equal(r.ok, false); assert.equal(r.profile, p);
    assert.match(r.reply, /पुन्हा/, 'Marathi re-ask');
  }
  assert.equal(O.answer({}, 'lang', '', 'en').reply, "I didn't hear anything. Please say it again.");
  const tooLong = O.answer({ lang: 'en', answered: ['lang'] }, 'shop', 'one two three four five six seven eight nine ten eleven');
  assert.equal(tooLong.ok, false);
  assert.equal(O.answer(p, 'nonsense', 'x').ok, false);
});

test('onboard: romanizing Devanagari names for an ID follows how they are said', () => {
  const cases = { रमेश: 'ramesh', सुनीता: 'sunita', इमरान: 'imran', कमला: 'kamla', नरेंद्र: 'narendra', प्रकाश: 'prakash', विजय: 'vijay', शर्मा: 'sharma', संजय: 'sanjay', गणेश: 'ganesh', लक्ष्मी: 'lakshmi', सचिन: 'sachin' };
  for (const [dev, lat] of Object.entries(cases)) assert.equal(O.romanize(dev), lat, dev);
});
