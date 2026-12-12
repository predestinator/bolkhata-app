// "This app has no language. Just speak." Each sentence breaks into light and shadow in reading order,
// gathers into one large letter of another script, holds, then opens into the next sentence: converge, diverge.
// Canvas 2D, system fonts only (works offline). The sentence is always real text in the DOM for screen readers.
// Reduced motion (or no canvas) falls back to a plain crossfade of the text.

/** "This app has no language. Just speak." Hindi and Marathi first. */
export const GREETINGS = [
  { text: 'इस ऐप की कोई भाषा नहीं। बस बोलिए।', lang: 'hi' },
  { text: 'या ॲपला कोणतीही भाषा नाही. फक्त बोला.', lang: 'mr' },
  { text: 'This app has no language. Just speak.', lang: 'en' },
  { text: 'এই অ্যাপের কোনো ভাষা নেই। শুধু বলুন।', lang: 'bn' },
  { text: 'இந்தச் செயலிக்கு மொழி இல்லை. பேசினால் போதும்.', lang: 'ta' },
  { text: 'ఈ యాప్\u200Cకు భాష లేదు. మాట్లాడితే చాలు.', lang: 'te' },
  { text: 'આ એપની કોઈ ભાષા નથી. બસ બોલો.', lang: 'gu' },
  { text: 'ಈ ಆಪ್\u200Cಗೆ ಯಾವುದೇ ಭಾಷೆ ಇಲ್ಲ. ಮಾತನಾಡಿದರೆ ಸಾಕು.', lang: 'kn' },
  { text: 'ഈ ആപ്പിന് ഭാഷയില്ല. സംസാരിച്ചാൽ മതി.', lang: 'ml' },
  { text: 'ਇਸ ਐਪ ਦੀ ਕੋਈ ਭਾਸ਼ਾ ਨਹੀਂ। ਬਸ ਬੋਲੋ।', lang: 'pa' },
  { text: 'اس ایپ کی کوئی زبان نہیں۔ بس بولیے۔', lang: 'ur', dir: 'rtl' },
  { text: 'ଏହି ଆପ୍\u200Cର କୌଣସି ଭାଷା ନାହିଁ। କେବଳ କୁହନ୍ତୁ।', lang: 'or' },
  { text: 'هذا التطبيق بلا لغة. فقط تكلّم.', lang: 'ar', dir: 'rtl' },
  { text: '这个应用没有语言。开口说就好。', lang: 'zh' },
  { text: 'У этого приложения нет языка. Просто говорите.', lang: 'ru' },
  { text: 'Esta app no tiene idioma. Solo habla.', lang: 'es' },
];

/** The single letters the sentences gather into, one per script. */
export const GLYPHS = [
  { ch: 'अ', script: 'Deva' }, { ch: 'ক', script: 'Beng' }, { ch: 'அ', script: 'Taml' }, { ch: 'క', script: 'Telu' },
  { ch: 'ગ', script: 'Gujr' }, { ch: 'ಕ', script: 'Knda' }, { ch: 'മ', script: 'Mlym' }, { ch: 'ਕ', script: 'Guru' },
  { ch: 'ع', script: 'Arab' }, { ch: 'ଓ', script: 'Orya' }, { ch: '字', script: 'Hani' }, { ch: 'Ж', script: 'Cyrl' },
  { ch: 'A', script: 'Latn' },
];

const SCRIPTS = [
  ['Deva', /[\u0900-\u0963\u0966-\u097F]/], ['Beng', /[\u0980-\u09FF]/], ['Guru', /[\u0A00-\u0A7F]/], ['Gujr', /[\u0A80-\u0AFF]/],
  ['Orya', /[\u0B00-\u0B7F]/], ['Taml', /[\u0B80-\u0BFF]/], ['Telu', /[\u0C00-\u0C7F]/], ['Knda', /[\u0C80-\u0CFF]/],
  ['Mlym', /[\u0D00-\u0D7F]/], ['Arab', /[\u0600-\u06FF\u0750-\u077F]/], ['Cyrl', /[\u0400-\u04FF]/], ['Hani', /[\u3400-\u9FFF]/],
];
/** Unicode script of a piece of text (first match), 'Latn' otherwise. */
export function scriptOf(text) {
  for (const [s, re] of SCRIPTS) if (re.test(text)) return s;
  return 'Latn';
}

const RTL = new Set(['ur', 'ar', 'fa', 'he', 'sd', 'ks']);
const dirOf = (p) => p.dir || (RTL.has(p.lang) ? 'rtl' : 'ltr');

/** The glyph between phrase i and the next: never from the script of either sentence, never the same twice running. */
export function glyphFor(i, phrases = GREETINGS) {
  const n = phrases.length, G = GLYPHS.length;
  const at = (j) => scriptOf(phrases[((j % n) + n) % n].text);
  const a = at(i), b = at(i + 1);
  // Walk the glyph list from a point that moves 5 places per transition (5 and 13 share no factor).
  const start = (((i * 5) % G) + G) % G;
  for (let k = 0; k < G; k++) {
    const g = GLYPHS[(start + k) % G];
    if (g.script !== a && g.script !== b) return g;
  }
  return GLYPHS[0];
}

// System font stacks per script: Android (Noto), iOS/macOS, Windows. No downloads.
const UI = "'Segoe UI','Roboto','Helvetica Neue','Noto Sans',Arial";
const STACK = {
  Deva: "'Noto Sans Devanagari','Kohinoor Devanagari','Nirmala UI','Mukta'",
  Beng: "'Noto Sans Bengali','Kohinoor Bangla','Nirmala UI','Vrinda'",
  Guru: "'Noto Sans Gurmukhi','Gurmukhi MN','Nirmala UI','Raavi'",
  Gujr: "'Noto Sans Gujarati','Kohinoor Gujarati','Gujarati Sangam MN','Nirmala UI','Shruti'",
  Orya: "'Noto Sans Oriya','Oriya Sangam MN','Nirmala UI','Kalinga'",
  Taml: "'Noto Sans Tamil','Tamil Sangam MN','Nirmala UI','Latha'",
  Telu: "'Noto Sans Telugu','Kohinoor Telugu','Telugu Sangam MN','Nirmala UI','Gautami'",
  Knda: "'Noto Sans Kannada','Kannada Sangam MN','Nirmala UI','Tunga'",
  Mlym: "'Noto Sans Malayalam','Malayalam Sangam MN','Nirmala UI','Kartika'",
  Arab: "'Noto Naskh Arabic','Geeza Pro','Segoe UI','Tahoma'",
  Hani: "'PingFang SC','Hiragino Sans GB','Noto Sans SC','Noto Sans CJK SC','Microsoft YaHei'",
  Cyrl: UI, Latn: UI,
};
const LINE = { Deva: 1.55, Beng: 1.55, Guru: 1.55, Gujr: 1.55, Orya: 1.6, Taml: 1.55, Telu: 1.65, Knda: 1.65, Mlym: 1.6, Arab: 1.7, Hani: 1.45, Cyrl: 1.35, Latn: 1.35 };
/** CSS font shorthand for a script. */
export const fontFor = (script, size, weight = 500) => `${weight} ${Math.round(size * 10) / 10}px ${STACK[script] || UI},system-ui,sans-serif`;

/** A greeting's sentences (danda, full stop, Urdu and Chinese stops). */
export const splitSentences = (text) => String(text).split(/(?<=[\u0964.\u06D4\u3002!?])\s*/u).map((t) => t.trim()).filter(Boolean);

// ---- small maths ----
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// Particle timing inside a transition (fractions of its length): reading-order stagger, jitter, flight.
const DMAX = 0.36, JIT = 0.06, FLIGHT = 1 - DMAX - JIT;
const FEATHER = 0.09;
const BASE = { converge: 1900, glyph: 1100, diverge: 1900 };

/**
 * Mounts the rotating greeting into el. Returns a controller { stop(), next(), state() }.
 * Colours come from CSS custom properties on el when set: --morph-ink (text, shadow), --morph-glow (light).
 */
export function mountMorph(el, { phrases = GREETINGS, interval = 7600, reducedMotion } = {}) {
  const idle = { stop() {}, next() {}, state: () => ({ mode: 'off', phase: 'off', index: 0, t: 0 }) };
  const doc = el?.ownerDocument;
  const win = doc?.defaultView;
  if (!el || !doc || !win || !Array.isArray(phrases) || !phrases.length) return idle;

  const list = phrases.map((p) => ({ text: String(p.text), lang: p.lang || '', dir: dirOf(p), script: scriptOf(String(p.text)) }));
  const saved = { nodes: [...el.childNodes], position: el.style.position, minHeight: el.style.minHeight };
  el.replaceChildren();
  if (win.getComputedStyle(el).position === 'static') el.style.position = 'relative';
  if (el.getBoundingClientRect().height < 40) el.style.minHeight = '240px';

  // The sentence as real text. A live region for the first full round only, so it does not chatter forever.
  const live = doc.createElement('p');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  live.setAttribute('data-morph-text', '');
  el.append(live);
  let spoken = 0;
  function announce(i) {
    const p = list[i];
    // One block per sentence, so a visible crossfade breaks lines between sentences, never inside one.
    const parts = splitSentences(p.text).flatMap((t, k) => {
      const span = doc.createElement('span');
      span.style.display = 'block';
      span.textContent = t;
      return k ? [doc.createTextNode(' '), span] : [span];
    });
    live.replaceChildren(...parts);
    live.lang = p.lang;
    live.dir = p.dir;
    if (++spoken > list.length) live.setAttribute('aria-live', 'off');
  }

  const mq = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const wantsReduced = () => reducedMotion === true || (reducedMotion == null && !!mq?.matches);

  let index = 0, alive = true, teardown = null;

  function textMode() {
    live.style.cssText = 'position:absolute;inset:0;margin:0;display:flex;align-items:center;justify-content:center;text-align:center;'
      + 'flex-direction:column;box-sizing:border-box;padding:0 6%;color:var(--morph-ink,currentColor);text-wrap:balance;transition:opacity .6s ease;opacity:1';
    const show = (i) => { announce(i); live.style.font = fontFor(list[i].script, 0, 500).replace(/ 0px /, ' clamp(22px,7.6vw,56px)/1.5 '); };
    show(index);
    let timer = 0, swap = 0;
    const step = () => {
      if (doc.hidden) { timer = win.setTimeout(step, 600); return; }
      live.style.opacity = '0';
      swap = win.setTimeout(() => { index = (index + 1) % list.length; show(index); live.style.opacity = '1'; }, 600);
      timer = win.setTimeout(step, Math.max(2500, interval));
    };
    timer = win.setTimeout(step, Math.max(2500, interval));
    return {
      next() { win.clearTimeout(timer); win.clearTimeout(swap); step(); },
      state: () => ({ mode: 'text', phase: 'hold', index, t: 0 }),
      stop() { win.clearTimeout(timer); win.clearTimeout(swap); live.style.cssText = ''; },
    };
  }

  function canvasMode() {
    const canvas = doc.createElement('canvas');
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return null;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
    live.style.cssText = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
    el.prepend(canvas);

    const mk = (w = 1, h = 1) => { const c = doc.createElement('canvas'); c.width = w; c.height = h; return c; };
    const sampler = mk();
    const sctx = sampler.getContext('2d', { willReadFrequently: true });
    const layer = mk();
    const lctx = layer.getContext('2d');

    let W = 0, H = 0, S = 1, dpr = 1, N = 0, dirty = true, grain = 1;
    let colors = null, sprites = null;
    let px, py, ax, ay, bx, by, dl, cu, sz, kd, ph, sp, pa, fb;
    const shapes = new Map();     // sampled point sets, per size
    const crisp = new Map();      // pre-rendered sharp text / glyph glow, per size

    // ---- colours ----
    function rgbOf(value, fallback) {
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.clearRect(0, 0, 1, 1);
      sctx.fillStyle = fallback; sctx.fillStyle = value || fallback;
      sctx.fillRect(0, 0, 1, 1);
      const d = sctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2]];
    }
    function readColors() {
      sampler.width = sampler.width || 1;
      const cs = win.getComputedStyle(el);
      const v = (name) => cs.getPropertyValue(name).trim();
      const ink = rgbOf(v('--morph-ink') || cs.color, '#2A1E17');
      const glow = rgbOf(v('--morph-glow'), '#D97757');
      const deep = rgbOf(v('--morph-deep'), '#C15F3C');
      const cream = rgbOf(v('--morph-light'), '#F5F0E8');
      const lum = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
      colors = { ink, glow, deep, cream, dark: lum(ink) > 0.5 };
    }
    const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

    function sprite(stops) {
      const s = 64, c = mk(s, s), g = c.getContext('2d');
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      for (const [o, col] of stops) gr.addColorStop(o, col);
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
      return c;
    }
    function makeSprites() {
      const { ink, glow, deep, cream, dark } = colors;
      // Light: a bright core with a wide faint halo. Shadow: a soft warm blur, never a hard speck.
      sprites = dark
        ? { light: sprite([[0, rgba(cream, 1)], [0.1, rgba(cream, 0.95)], [0.24, rgba(glow, 0.55)], [0.5, rgba(glow, 0.12)], [1, rgba(glow, 0)]]),
            shadow: sprite([[0, rgba(deep, 0.55)], [0.45, rgba(deep, 0.2)], [1, rgba(deep, 0)]]) }
        : { light: sprite([[0, rgba(deep, 1)], [0.12, rgba(glow, 0.95)], [0.3, rgba(glow, 0.4)], [0.6, rgba(glow, 0.08)], [1, rgba(glow, 0)]]),
            shadow: sprite([[0, rgba(mix(ink, deep, 0.55), 0.2)], [0.5, rgba(mix(ink, deep, 0.55), 0.07)], [1, rgba(mix(ink, deep, 0.55), 0)]]) };
    }

    // ---- layout ----
    function wrapSentence(s, maxW, script) {
      const words = script === 'Hani' ? [...s] : s.split(/\s+/).filter(Boolean);
      const join = script === 'Hani' ? '' : ' ';
      const width = (a) => sctx.measureText(a.join(join)).width;
      if (width(words) <= maxW) return [words.join(join)];
      if (words.length > 1) {
        // Two balanced lines when that fits; otherwise greedy.
        let best = null;
        for (let k = 1; k < words.length; k++) {
          const w = Math.max(width(words.slice(0, k)), width(words.slice(k)));
          if (w <= maxW && (!best || w < best.w)) best = { k, w };
        }
        if (best) return [words.slice(0, best.k).join(join), words.slice(best.k).join(join)];
      }
      const lines = [];
      let cur = [];
      for (const w of words) {
        if (cur.length && width([...cur, w]) > maxW) { lines.push(cur.join(join)); cur = []; }
        cur.push(w);
      }
      if (cur.length) lines.push(cur.join(join));
      return lines;
    }

    function layoutText(p) {
      const sentences = splitSentences(p.text);
      const maxW = W * (W < 560 ? 0.88 : 0.8), maxH = H * 0.62;
      const start = clamp(Math.min(W * 0.084, H * 0.11), 18, 60);
      const lh = LINE[p.script] || 1.4;
      const tryAt = (size, allowWrap) => {
        sctx.font = fontFor(p.script, size);
        let lines = [];
        for (const s of sentences) {
          if (!allowWrap) { if (sctx.measureText(s).width > maxW) return null; lines.push(s); } else lines.push(...wrapSentence(s, maxW, p.script));
        }
        if (lines.some((l) => sctx.measureText(l).width > maxW)) return null;
        if (lines.length > 4 || lines.length * size * lh > maxH) return null;
        return lines;
      };
      let size = start, lines = null;
      for (let s = start; s >= start * 0.8 && !lines; s *= 0.95) { lines = tryAt(s, false); size = s; }
      for (let s = start; !lines && s >= 14; s *= 0.94) { lines = tryAt(s, true); size = s; }
      if (!lines) { size = 14; sctx.font = fontFor(p.script, size); lines = sentences; }
      sctx.font = fontFor(p.script, size);
      const step = size * lh;
      const widths = lines.map((l) => sctx.measureText(l).width);
      const bw = Math.min(W, Math.max(...widths) + size), bh = lines.length * step + size * 0.6;
      return { lines, size, step, font: fontFor(p.script, size), dir: p.dir, box: { x: W / 2 - bw / 2, y: H / 2 - bh / 2, w: bw, h: bh } };
    }

    function drawText(g, L, color) {
      g.font = L.font; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
      try { g.direction = L.dir; } catch { /* older engines */ }
      const y0 = H / 2 - ((L.lines.length - 1) * L.step) / 2;
      L.lines.forEach((l, k) => g.fillText(l, W / 2, y0 + k * L.step));
    }

    function layoutGlyph(gl) {
      const probe = 100;
      sctx.font = fontFor(gl.script, probe, 600);
      sctx.textAlign = 'left'; sctx.textBaseline = 'alphabetic';
      try { sctx.direction = 'ltr'; } catch { /* ignore */ }
      const m = sctx.measureText(gl.ch);
      const L = m.actualBoundingBoxLeft || 0, R = m.actualBoundingBoxRight || m.width, A = m.actualBoundingBoxAscent || probe * 0.7, D = m.actualBoundingBoxDescent || 0;
      const k = Math.min(Math.min(W * 0.62, 400) / Math.max(1, L + R), Math.min(H * 0.48, 340) / Math.max(1, A + D), 6);
      const size = probe * k;
      const iw = (L + R) * k, ih = (A + D) * k;
      const x = W / 2 - iw / 2 + L * k, y = H / 2 - ih / 2 + A * k;
      const pad = size * 0.25;
      return { ch: gl.ch, font: fontFor(gl.script, size, 600), x, y, size, box: { x: W / 2 - iw / 2 - pad, y: H / 2 - ih / 2 - pad, w: iw + 2 * pad, h: ih + 2 * pad } };
    }
    function drawGlyph(g, G, color) {
      g.font = G.font; g.fillStyle = color; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      try { g.direction = 'ltr'; } catch { /* ignore */ }
      g.fillText(G.ch, G.x, G.y);
    }

    // ---- sampling: shape pixels -> exactly N target points ----
    function sample(draw, rtl) {
      const s = W * H > 420000 ? 0.6 : 1;
      const cw = Math.max(1, Math.ceil(W * s)), ch = Math.max(1, Math.ceil(H * s));
      sampler.width = cw; sampler.height = ch;
      sctx.setTransform(s, 0, 0, s, 0, 0);
      sctx.clearRect(0, 0, W, H);
      draw(sctx);
      const data = sctx.getImageData(0, 0, cw, ch).data;
      const pool = [];
      for (let i = 3, p = 0; i < data.length; i += 4, p++) if (data[i] > 110) pool.push(p);
      const pts = new Float32Array(N * 2);
      let minX = Infinity, maxX = -Infinity;
      if (!pool.length) { for (let i = 0; i < N; i++) { pts[2 * i] = W / 2; pts[2 * i + 1] = H / 2; } return { pts, minX: W / 2 - 1, maxX: W / 2 + 1, rtl }; }
      for (let i = 0; i < N; i++) {
        let p;
        if (pool.length >= N) { const j = i + Math.floor(Math.random() * (pool.length - i)); p = pool[j]; pool[j] = pool[i]; pool[i] = p; } else p = pool[Math.floor(Math.random() * pool.length)];
        const x = ((p % cw) + Math.random()) / s, y = (Math.floor(p / cw) + Math.random()) / s;
        pts[2 * i] = x; pts[2 * i + 1] = y;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
      }
      return { pts, minX, maxX: Math.max(maxX, minX + 1), rtl };
    }
    function textShape(i) {
      const k = 't' + i;
      if (!shapes.has(k)) { const L = layoutText(list[i]); shapes.set(k, sample((g) => drawText(g, L, '#fff'), list[i].dir === 'rtl')); }
      return shapes.get(k);
    }
    function glyphShape(gl) {
      const k = 'g' + gl.ch;
      if (!shapes.has(k)) { const G = layoutGlyph(gl); shapes.set(k, sample((g) => drawGlyph(g, G, '#fff'), false)); }
      return shapes.get(k);
    }
    // Sharp renderings, cropped to their box, at device resolution.
    function crispText(i) {
      const k = 't' + i;
      if (!crisp.has(k)) {
        const L = layoutText(list[i]), b = L.box;
        const c = mk(Math.max(1, Math.ceil(b.w * dpr)), Math.max(1, Math.ceil(b.h * dpr))), g = c.getContext('2d');
        g.setTransform(dpr, 0, 0, dpr, -b.x * dpr, -b.y * dpr);
        drawText(g, L, rgba(colors.ink, 1));
        crisp.set(k, { c, b, rtl: list[i].dir === 'rtl' });
      }
      return crisp.get(k);
    }
    function crispGlyph(gl) {
      const k = 'g' + gl.ch;
      if (!crisp.has(k)) {
        const G = layoutGlyph(gl), b = G.box;
        const c = mk(Math.max(1, Math.ceil(b.w * dpr)), Math.max(1, Math.ceil(b.h * dpr))), g = c.getContext('2d');
        g.setTransform(dpr, 0, 0, dpr, -b.x * dpr, -b.y * dpr);
        // An aura only: the letter is drawn far off-canvas and just its blurred shadow lands here,
        // so the shape is carried by the particles, with a faint body underneath.
        const off = 4 * (b.w + b.h);
        g.shadowColor = rgba(colors.glow, colors.dark ? 0.42 : 0.26);
        g.shadowBlur = G.size * 0.12 * dpr;
        g.shadowOffsetX = off * dpr;
        drawGlyph(g, { ...G, x: G.x - off }, '#000');
        g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetX = 0;
        drawGlyph(g, G, rgba(colors.glow, colors.dark ? 0.07 : 0.045));
        crisp.set(k, { c, b });
      }
      return crisp.get(k);
    }

    // ---- particles ----
    function alloc(n) {
      N = n;
      [px, py, ax, ay, bx, by, dl, cu, sz, ph, sp, pa, fb] = Array.from({ length: 13 }, () => new Float32Array(n));
      kd = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        kd[i] = Math.random() < 0.7 ? 1 : 0;               // light : shadow
        // Mostly small sharp points, a few large soft ones for depth (their alpha is scaled down when drawn).
        const big = Math.random() < 0.14;
        sz[i] = kd[i] ? (big ? 1.5 + Math.random() * 1.1 : 0.65 + Math.random() * 0.65) : 1.3 + Math.random() * 1.3;
        ph[i] = Math.random() * Math.PI * 2;
        sp[i] = 0.6 + Math.random() * 0.8;
      }
    }

    // Pair particles with targets in left-to-right order (softened by noise), so the flow stays calm.
    function assign(dst, curlSign, delayFromTarget, rtl) {
      const noise = W * 0.12;
      const order = Array.from({ length: N }, (_, i) => i).map((i) => [px[i] + (Math.random() - 0.5) * noise, i]).sort((a, b) => a[0] - b[0]);
      const torder = Array.from({ length: N }, (_, j) => j).map((j) => [dst.pts[2 * j] + (Math.random() - 0.5) * noise, j]).sort((a, b) => a[0] - b[0]);
      let minX = Infinity, maxX = -Infinity;
      for (let i = 0; i < N; i++) { if (px[i] < minX) minX = px[i]; if (px[i] > maxX) maxX = px[i]; }
      if (delayFromTarget) { minX = dst.minX; maxX = dst.maxX; }
      const span = Math.max(1, maxX - minX);
      for (let k = 0; k < N; k++) {
        const i = order[k][1], j = torder[k][1];
        ax[i] = px[i]; ay[i] = py[i];
        bx[i] = dst.pts[2 * j]; by[i] = dst.pts[2 * j + 1];
        let u = ((delayFromTarget ? bx[i] : ax[i]) - minX) / span;
        if (rtl) u = 1 - u;
        dl[i] = DMAX * clamp(u, 0, 1) + JIT * Math.random();
        cu[i] = curlSign * (0.1 + 0.22 * Math.random()) * S;
      }
    }
    function place(shape) { for (let i = 0; i < N; i++) { px[i] = ax[i] = bx[i] = shape.pts[2 * i]; py[i] = ay[i] = by[i] = shape.pts[2 * i + 1]; } }

    // ---- timeline ----
    const k = clamp((interval - 1200) / (BASE.converge + BASE.glyph + BASE.diverge), 0.5, 1);
    const DUR = { hold: Math.max(1200, interval - (BASE.converge + BASE.glyph + BASE.diverge) * k), converge: BASE.converge * k, glyph: BASE.glyph * k, diverge: BASE.diverge * k };
    const ORDER = ['hold', 'converge', 'glyph', 'diverge'];
    let phase = 'hold', phaseStart = 0, clock = 0, time = 0, speed = 1, glyph = glyphFor(0, list);
    const nextIndex = () => (index + 1) % list.length;

    function enter(ph) {
      phase = ph;
      if (ph === 'converge') { glyph = glyphFor(index, list); assign(glyphShape(glyph), 1, false, list[index].dir === 'rtl'); }
      else if (ph === 'glyph') { for (let i = 0; i < N; i++) { px[i] = bx[i]; py[i] = by[i]; } }
      else if (ph === 'diverge') { const n = nextIndex(); assign(textShape(n), -1, true, list[n].dir === 'rtl'); }
      else if (ph === 'hold') { index = nextIndex(); speed = 1; place(textShape(index)); announce(index); }
    }
    function advance() {
      while (clock - phaseStart >= DUR[phase]) {
        phaseStart += DUR[phase];
        enter(ORDER[(ORDER.indexOf(phase) + 1) % ORDER.length]);
      }
    }

    function resize() {
      dirty = false;
      const r = el.getBoundingClientRect();
      const nd = Math.min(win.devicePixelRatio || 1, 2);
      const nw = Math.round(r.width), nh = Math.round(r.height);
      if (nw === W && nh === H && nd === dpr && colors) return;
      W = nw; H = nh; dpr = nd; S = Math.max(1, Math.min(W, H)); grain = clamp(Math.sqrt(S / 420), 1, 1.35);
      canvas.width = Math.max(1, Math.round(W * dpr)); canvas.height = Math.max(1, Math.round(H * dpr));
      readColors(); makeSprites();
      shapes.clear(); crisp.clear();
      if (!W || !H) return;
      const want = Math.round(clamp((W * H) / 300, 240, 1200));
      if (want !== N) alloc(want);
      // Re-fit the current phase to the new size.
      const src = phase === 'diverge' || phase === 'glyph' ? glyphShape(glyph) : textShape(index);
      place(src);
      if (phase === 'converge') assign(glyphShape(glyph), 1, false, list[index].dir === 'rtl');
      if (phase === 'diverge') { const n = nextIndex(); assign(textShape(n), -1, true, list[n].dir === 'rtl'); }
    }

    // ---- drawing ----
    function drawMasked(item, front, reveal) {
      const { c, b, rtl } = item;
      if (layer.width !== c.width || layer.height !== c.height) { layer.width = c.width; layer.height = c.height; } else lctx.clearRect(0, 0, layer.width, layer.height);
      lctx.globalCompositeOperation = 'source-over';
      lctx.drawImage(c, 0, 0);
      lctx.globalCompositeOperation = 'destination-in';
      const pos = (r) => (rtl ? 1 - r : r) * layer.width;
      const gr = lctx.createLinearGradient(pos(front - FEATHER), 0, pos(front + FEATHER), 0);
      gr.addColorStop(0, `rgba(0,0,0,${reveal ? 1 : 0})`);
      gr.addColorStop(1, `rgba(0,0,0,${reveal ? 0 : 1})`);
      lctx.fillStyle = gr; lctx.fillRect(0, 0, layer.width, layer.height);
      lctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(layer, b.x, b.y, b.w, b.h);
    }
    function drawCrisp(item, alpha) {
      if (alpha <= 0.003) return;
      ctx.globalAlpha = alpha;
      ctx.drawImage(item.c, item.b.x, item.b.y, item.b.w, item.b.h);
      ctx.globalAlpha = 1;
    }

    function draw() {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      const T = clamp((clock - phaseStart) / DUR[phase], 0, 1);

      // Sharp layers: the sentence (whole, dissolving or forming) and the soft glow of the gathered letter.
      if (phase === 'hold') drawCrisp(crispText(index), clamp(time / 900, 0, 1));
      else if (phase === 'converge') {
        drawMasked(crispText(index), T / DMAX, false);
        drawCrisp(crispGlyph(glyph), smooth(0.62, 1, T));
      } else if (phase === 'glyph') drawCrisp(crispGlyph(glyph), 1);
      else {
        drawCrisp(crispGlyph(glyph), 1 - smooth(0, 0.3, T));
        const f = (T - FLIGHT - 0.02) / DMAX;
        if (f > -FEATHER) drawMasked(crispText(nextIndex()), f, true);
      }
      if (phase === 'hold' || !N) return;

      // Particles: move, then draw shadows under lights.
      const breathe = phase === 'glyph' ? 1 : 0;
      for (let i = 0; i < N; i++) {
        let a, x, y, bump = 0;
        if (phase === 'glyph') {
          x = bx[i] + Math.sin(time * 0.0012 * sp[i] + ph[i]) * 1.1 * breathe;
          y = by[i] + Math.cos(time * 0.001 * sp[i] + ph[i] * 1.3) * 1.1 * breathe;
          a = 1;
        } else {
          const lt = clamp((T - dl[i]) / FLIGHT, 0, 1), e = easeInOut(lt);
          const dx = bx[i] - ax[i], dy = by[i] - ay[i], len = Math.hypot(dx, dy) || 1;
          const bow = Math.sin(Math.PI * e) * cu[i] * Math.min(1, len / (0.3 * S));
          x = ax[i] + dx * e - (dy / len) * bow;
          y = ay[i] + dy * e + (dx / len) * bow;
          bump = Math.sin(Math.PI * e);
          a = phase === 'converge' ? (lt > 0 ? smooth(0, 0.07, lt) : 0) : 1 - smooth(0.8, 1, lt);
        }
        px[i] = x; py[i] = y;
        pa[i] = a * (kd[i] ? 0.74 + 0.26 * Math.sin(time * 0.0032 * sp[i] + ph[i]) : 1);
        fb[i] = bump;                                    // light swells a little in flight
      }
      const lightSize = 6.4 * grain, shadowSize = 6 * grain;
      ctx.globalCompositeOperation = 'source-over';
      for (let i = 0; i < N; i++) {
        if (kd[i] || pa[i] < 0.01) continue;
        const s = sz[i] * shadowSize * (1 + 0.25 * fb[i]);
        ctx.globalAlpha = pa[i];
        ctx.drawImage(sprites.shadow, px[i] - s / 2, py[i] - s / 2, s, s);
      }
      ctx.globalCompositeOperation = colors.dark ? 'lighter' : 'source-over';
      for (let i = 0; i < N; i++) {
        if (!kd[i] || pa[i] < 0.01) continue;
        const s = sz[i] * lightSize * (1 + 0.35 * fb[i]);
        ctx.globalAlpha = sz[i] > 1.4 ? pa[i] * 0.45 : pa[i];
        ctx.drawImage(sprites.light, px[i] - s / 2, py[i] - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // ---- loop, visibility, size ----
    let raf = 0, last = null, offscreen = false;
    const running = () => alive && !doc.hidden && !offscreen;
    function frame(now) {
      raf = 0;
      if (!running()) return;
      if (last == null) last = now;
      const dt = Math.min(64, Math.max(0, now - last));
      last = now;
      clock += dt * speed; time += dt;
      if (dirty || Math.min(win.devicePixelRatio || 1, 2) !== dpr) resize();
      if (W && H && N) { advance(); draw(); }
      raf = win.requestAnimationFrame(frame);
    }
    function kick() { if (!raf && running()) { last = null; raf = win.requestAnimationFrame(frame); } }
    const onVis = () => { if (doc.hidden && raf) { win.cancelAnimationFrame(raf); raf = 0; } kick(); };
    doc.addEventListener('visibilitychange', onVis);
    const ro = win.ResizeObserver ? new win.ResizeObserver(() => { dirty = true; kick(); }) : null;
    ro?.observe(el);
    const onResize = () => { dirty = true; };
    if (!ro) win.addEventListener('resize', onResize);
    const io = win.IntersectionObserver ? new win.IntersectionObserver((es) => { offscreen = !es[es.length - 1].isIntersecting; if (offscreen && raf) { win.cancelAnimationFrame(raf); raf = 0; } kick(); }) : null;
    io?.observe(el);
    const scheme = win.matchMedia?.('(prefers-color-scheme: dark)');
    const onScheme = () => { colors = null; dirty = true; };
    scheme?.addEventListener?.('change', onScheme);

    announce(index);
    kick();

    return {
      next() {
        if (phase === 'hold') { phaseStart = clock - DUR.hold; } else speed = 2.5;
        kick();
      },
      state: () => ({ mode: 'canvas', phase, index, t: DUR[phase] ? clamp((clock - phaseStart) / DUR[phase], 0, 1) : 0, glyph: glyph.ch, particles: N }),
      stop() {
        if (raf) win.cancelAnimationFrame(raf);
        raf = 0;
        doc.removeEventListener('visibilitychange', onVis);
        ro?.disconnect(); io?.disconnect();
        if (!ro) win.removeEventListener('resize', onResize);
        scheme?.removeEventListener?.('change', onScheme);
        canvas.remove();
        sampler.width = sampler.height = layer.width = layer.height = 0;
        shapes.clear(); crisp.clear();
        live.style.cssText = '';
      },
    };
  }

  function start() {
    teardown = (wantsReduced() ? null : canvasMode()) || textMode();
  }
  const onMotionPref = () => { if (!alive || reducedMotion != null) return; teardown?.stop(); start(); };
  mq?.addEventListener?.('change', onMotionPref);
  start();

  return {
    next() { if (alive) teardown?.next(); },
    state: () => (alive && teardown ? teardown.state() : { mode: 'off', phase: 'off', index, t: 0 }),
    stop() {
      if (!alive) return;
      alive = false;
      teardown?.stop(); teardown = null;
      mq?.removeEventListener?.('change', onMotionPref);
      live.remove();
      el.replaceChildren(...saved.nodes);
      el.style.position = saved.position || '';
      el.style.minHeight = saved.minHeight || '';
    },
  };
}
