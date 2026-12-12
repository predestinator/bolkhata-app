// Ticket-machine sounds and haptics. Everything is synthesized with Web Audio (no audio files, works offline).
// Each call is a silent no-op where the API is missing, where it throws, or when the user switched it off.
//
//   punch()  "katta katta": the bus conductor's ticket punch, two short metallic snaps about 90 ms apart
//   tick()   one soft wooden tick (a touch)
//   ok()     punch, then a small bright two-note chime (saved)
//   no()     a low soft thud (cancelled)
//   haptic(kind)  navigator.vibrate on Android; on iOS 18+ Safari (no vibrate) the switch-input trick
//
// Sound and haptics are separate switches, as on the phone itself: setEnabled() is sound, setHaptics() is touch.

const g = globalThis;

let ctx = null;       // the one AudioContext, created on first need
let out = null;       // master gain, then a limiter, then the speakers
let noise = null;     // 0.5 s of white noise shared by every snap
let soundOn = true;
let hapticOn = true;

const rnd = (a, b) => a + Math.random() * (b - a);
const AudioCtor = () => g.AudioContext || g.webkitAudioContext || null;

function context() {
  if (!soundOn) return null;
  if (ctx) return ctx.state === 'closed' ? null : ctx;
  const C = AudioCtor();
  if (!C) return null;
  try {
    const c = new C({ latencyHint: 'interactive' });
    const master = c.createGain();
    master.gain.value = 0.55;
    const lim = typeof c.createDynamicsCompressor === 'function' ? c.createDynamicsCompressor() : null;
    if (lim) {
      // A safety limiter: the voices below already peak well under full scale; this keeps stacked calls clean.
      lim.threshold.value = -9; lim.knee.value = 4; lim.ratio.value = 12; lim.attack.value = 0.002; lim.release.value = 0.12;
      master.connect(lim); lim.connect(c.destination);
    } else master.connect(c.destination);
    ctx = c; out = master;
  } catch { ctx = null; out = null; return null; }
  return ctx;
}

function wake(c) {
  if (c.state === 'suspended' || c.state === 'interrupted') {
    try { const p = c.resume?.(); p?.catch?.(() => {}); } catch { /* not allowed yet: needs a gesture */ }
  }
}

function noiseBuffer(c) {
  if (noise) return noise;
  const len = Math.max(1, Math.floor(c.sampleRate * 0.5));
  const b = c.createBuffer(1, len, c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  noise = b;
  return b;
}

// Gain envelope: silence, fast rise to peak, exponential fall. Exponential ramps never target 0.
function envelope(param, t, peak, attack, decay) {
  param.setValueAtTime(0.0001, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

// Disconnect a voice's nodes once its last source has ended, so nothing lingers in the graph.
function release(sources, nodes) {
  let left = sources.length;
  const done = () => { if (--left > 0) return; for (const n of nodes) { try { n.disconnect(); } catch { /* already gone */ } } };
  for (const s of sources) s.onended = done;
}

function osc(c, type, f0, f1, t, dur) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  return o;
}

// One snap of the punch: a bright filtered noise crack, an inharmonic steel ring, and the low clack of the jaws.
function snap(c, t, pitch, level) {
  const nodes = [], sources = [];
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  src.playbackRate.value = rnd(0.9, 1.1);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3400 * pitch; bp.Q.value = 1.3;
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
  const ng = c.createGain(); envelope(ng.gain, t, 0.34 * level, 0.0008, 0.026);
  src.connect(bp); bp.connect(hp); hp.connect(ng); ng.connect(out);
  src.start(t, rnd(0, 0.4), 0.06);
  nodes.push(src, bp, hp, ng); sources.push(src);

  const f = 2300 * pitch;                       // steel bar modes sit at about 1 : 2.76
  for (const [mul, peak, decay] of [[1, 0.11, 0.045], [2.76, 0.05, 0.028]]) {
    const o = osc(c, 'sine', f * mul, f * mul * 0.985, t, decay);
    const og = c.createGain(); envelope(og.gain, t, peak * level, 0.001, decay);
    o.connect(og); og.connect(out);
    o.start(t); o.stop(t + decay + 0.02);
    nodes.push(o, og); sources.push(o);
  }

  const body = osc(c, 'triangle', 210 * pitch, 120 * pitch, t, 0.04);
  const bg = c.createGain(); envelope(bg.gain, t, 0.2 * level, 0.0015, 0.035);
  body.connect(bg); bg.connect(out);
  body.start(t); body.stop(t + 0.06);
  nodes.push(body, bg); sources.push(body);
  release(sources, nodes);
}

function chimeNote(c, t, f, peak) {
  const nodes = [], sources = [];
  for (const [mul, p, decay] of [[1, peak, 0.16], [2, peak * 0.22, 0.09], [3.01, peak * 0.07, 0.05]]) {
    const o = osc(c, 'sine', f * mul, 0, t, decay);
    const og = c.createGain(); envelope(og.gain, t, p, 0.004, decay);
    o.connect(og); og.connect(out);
    o.start(t); o.stop(t + decay + 0.03);
    nodes.push(o, og); sources.push(o);
  }
  release(sources, nodes);
}

function play(fn) {
  const c = context();
  if (!c || !out) return false;
  wake(c);
  try { fn(c, c.currentTime + 0.012); return true; } catch { return false; }
}

function punchAt(c, t) {
  const p = rnd(0.95, 1.05);                     // a little different every time, like a hand
  snap(c, t, p, 1);
  snap(c, t + rnd(0.084, 0.098), p * rnd(0.93, 0.98), rnd(0.72, 0.85));
}

/** Call from a user gesture (tap, key). Creates or resumes the audio context; iOS needs this before any sound. */
export function unlock() {
  const c = context();
  if (!c) return false;
  wake(c);
  try {
    // Older iOS only unmutes Web Audio after a buffer has played inside the gesture.
    const s = c.createBufferSource();
    s.buffer = c.createBuffer(1, 1, c.sampleRate || 44100);
    s.connect(c.destination); s.start(0);
    s.onended = () => { try { s.disconnect(); } catch { /* gone */ } };
  } catch { /* fine: modern engines only need resume() */ }
  return true;
}

/** Sound on or off (the settings switch). Off also lets the audio hardware sleep. */
export function setEnabled(on) {
  soundOn = !!on;
  if (!soundOn && ctx && ctx.state === 'running') {
    try { ctx.suspend?.()?.catch?.(() => {}); } catch { /* ignore */ }
  }
}

/** Haptics on or off, separately from sound. */
export function setHaptics(on) { hapticOn = !!on; }

export const isEnabled = () => soundOn;

/** "Katta katta": two short metallic snaps about 90 ms apart (start listening, confirm). */
export function punch() { return play(punchAt); }

/** One soft wooden tick (a touch). */
export function tick() {
  return play((c, t) => {
    const p = rnd(0.96, 1.04);
    const nodes = [], sources = [];
    const o = osc(c, 'sine', 980 * p, 720 * p, t, 0.03);
    const og = c.createGain(); envelope(og.gain, t, 0.26, 0.001, 0.045);
    o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.07);
    const src = c.createBufferSource(); src.buffer = noiseBuffer(c);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1900 * p; bp.Q.value = 5;
    const ng = c.createGain(); envelope(ng.gain, t, 0.15, 0.0006, 0.012);
    src.connect(bp); bp.connect(ng); ng.connect(out); src.start(t, rnd(0, 0.4), 0.03);
    nodes.push(o, og, src, bp, ng); sources.push(o, src);
    release(sources, nodes);
  });
}

/** Saved: the punch, then a small bright rising chime. */
export function ok() {
  return play((c, t) => {
    punchAt(c, t);
    chimeNote(c, t + 0.14, 1318.5, 0.12);         // E6
    chimeNote(c, t + 0.21, 1760, 0.1);            // A6
  });
}

/** Cancelled: a low soft thud. */
export function no() {
  return play((c, t) => {
    const nodes = [], sources = [];
    const o = osc(c, 'triangle', 150, 64, t, 0.15);
    const og = c.createGain(); envelope(og.gain, t, 0.3, 0.006, 0.2);
    o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.24);
    const src = c.createBufferSource(); src.buffer = noiseBuffer(c);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 0.7;
    const ng = c.createGain(); envelope(ng.gain, t, 0.14, 0.002, 0.05);
    src.connect(lp); lp.connect(ng); ng.connect(out); src.start(t, rnd(0, 0.4), 0.08);
    nodes.push(o, og, src, lp, ng); sources.push(o, src);
    release(sources, nodes);
  });
}

// ---- Haptics -------------------------------------------------------------------------------------------------

/** navigator.vibrate patterns (ms on, off, on ...). */
export const VIBRATE = Object.freeze({
  punch: Object.freeze([14, 80, 14]),
  tick: Object.freeze([8]),
  ok: Object.freeze([14, 80, 14, 110, 26]),
  no: Object.freeze([45]),
});
/** iOS switch-trick taps per kind and the gap between them (each tap is one system haptic). */
export const IOS_TAPS = Object.freeze({ punch: 2, tick: 1, ok: 3, no: 1 });
const IOS_GAP = 90;

let iosLabel = null;
let busy = false;

function iosSupported() {
  const d = g.document, I = g.HTMLInputElement;
  if (!d || typeof d.createElement !== 'function' || !I) return false;
  // The switch attribute exists in WebKit (Safari 17.4+); the haptic on toggle arrived with iOS 18.
  if (!('switch' in I.prototype)) return false;
  const coarse = g.matchMedia?.('(pointer: coarse)');
  return coarse ? !!coarse.matches : true;
}

function iosSwitch() {
  if (iosLabel && iosLabel.isConnected !== false) return iosLabel;
  const d = g.document;
  const label = d.createElement('label');
  label.setAttribute('aria-hidden', 'true');
  label.setAttribute('data-haptic', '');
  // Rendered but invisible and out of flow: no layout, no hit target, not in the tab order.
  label.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;'
    + 'clip-path:inset(50%);opacity:0;pointer-events:none;white-space:nowrap';
  const input = d.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.tabIndex = -1;
  label.appendChild(input);
  // Our synthetic click must not reach the app's own click handlers.
  label.addEventListener?.('click', (e) => e.stopPropagation());
  (d.body || d.documentElement).appendChild(label);
  iosLabel = label;
  return label;
}

function iosTap() {
  if (busy) return false;
  busy = true;
  try {
    const d = g.document, before = d.activeElement;
    iosSwitch().click();
    if (before && d.activeElement !== before && typeof before.focus === 'function') before.focus({ preventScroll: true });
    return true;
  } catch { return false; } finally { busy = false; }
}

/** 'punch' | 'tick' | 'ok' | 'no'. Call inside the user gesture (iOS only allows the haptic there). */
export function haptic(kind) {
  if (!hapticOn || !Object.hasOwn(VIBRATE, kind)) return false;
  try {
    const nav = g.navigator;
    if (nav && typeof nav.vibrate === 'function') return !!nav.vibrate([...VIBRATE[kind]]);
    if (!iosSupported()) return false;
    const first = iosTap();
    for (let i = 1; i < IOS_TAPS[kind]; i++) g.setTimeout?.(iosTap, i * IOS_GAP);
    return first;
  } catch { return false; }
}

/** Test hook: forget the context and helpers so a fresh fake environment can be installed. */
export function _reset() {
  ctx = null; out = null; noise = null; soundOn = true; hapticOn = true; busy = false;
  try { iosLabel?.remove?.(); } catch { /* ignore */ }
  iosLabel = null;
}
