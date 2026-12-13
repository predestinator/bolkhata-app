// Places content.mjs on a 1600 x 900 slide as plain elements (text, rect, circle, line, img, qr). Both renderers draw
// exactly these, so the web deck and the PowerPoint match. Sizes are design px; the renderers scale them.
import { SLIDES, COLORS as K, SHOT } from './content.mjs';

export const W = 1600, H = 900;
const PAD = 88, INNER = W - 2 * PAD;

const text = (x, y, w, h, paras, o = {}) => ({ t: 'text', x, y, w, h, paras: Array.isArray(paras) ? paras : [paras], size: 30, weight: 400, color: K.ink, lh: 1.3, gap: 0, ...o });
const rect = (x, y, w, h, o = {}) => ({ t: 'rect', x, y, w, h, r: 0, ...o });
const circle = (x, y, d, o = {}) => ({ t: 'circle', x, y, w: d, h: d, ...o });
const line = (x1, y1, x2, y2, o = {}) => ({ t: 'line', x1, y1, x2, y2, color: K.accent, width: 4, ...o });
const shotH = (w, crop) => Math.round((w * SHOT.h * (crop[1] - crop[0])) / SHOT.w);
const shotW = (h, crop) => Math.round((h * SHOT.w) / (SHOT.h * (crop[1] - crop[0])));
const img = (shot, x, y, w) => ({ t: 'img', x, y, w, h: shotH(w, shot.crop), file: shot.file, alt: shot.alt, crop: shot.crop });
const heading = (s, o = {}) => text(PAD, 60, INNER, 84, s.title, { tag: 'h2', size: 60, weight: 700, lh: 1.1, tracking: -0.015, ...o });

const layouts = {
  title: (s) => [
    text(PAD, 116, 980, 180, s.title, { tag: 'h1', size: 168, weight: 700, color: K.cream, lh: 1, tracking: -0.03 }),
    text(PAD, 318, 980, 72, s.sub, { size: 56, weight: 700, color: K.cream, lh: 1.15, tracking: -0.01 }),
    text(PAD, 398, 980, 60, s.line, { size: 42, color: K.accentLight }),
    text(PAD, 560, 1000, 96, [[{ text: s.linkText, link: s.link, underline: true }]], { size: 72, weight: 700, color: K.cream, lh: 1.1, tracking: -0.01 }),
    text(PAD, 676, 1000, 44, s.ios, { size: 28, color: K.accentLight, lh: 1.25 }),
    text(PAD, 806, 1100, 40, s.foot, { size: 24, color: K.creamMute }),
    { t: 'qr', x: 1182, y: 200, w: 330, h: 330, text: s.link },
  ],
  insight: (s) => [
    text(PAD, 250, 700, 170, s.title, { tag: 'h2', size: 68, weight: 700, lh: 1.1, tracking: -0.015 }),
    text(PAD, 440, 700, 84, s.second, { size: 68, color: K.mute, lh: 1.1, tracking: -0.015 }),
    text(860, 170, 652, 110, s.spoken, { size: 42, weight: 700, color: K.accent, lh: 1.2, align: 'center', valign: 'bottom' }),
    line(1186, 300, 1186, 384, { arrow: true }),
    img(s.shot, 860, 404, 652),
  ],
  loop: (s) => {
    const sw = 290, gap = (INNER - 4 * sw) / 3, xs = [0, 1, 2, 3].map((i) => PAD + i * (sw + gap)), cy = 400;
    const out = [heading(s)];
    // Hear: a drawn waveform.
    const bars = [30, 70, 130, 60, 180, 110, 250, 160, 290, 130, 210, 80, 160, 56, 100, 40, 22];
    const bw = 10, bgap = (sw - bars.length * bw) / (bars.length - 1);
    bars.forEach((h, i) => out.push(rect(xs[0] + i * (bw + bgap), cy - h / 2, bw, h, { fill: K.accent, r: 5, decorative: true })));
    // Words.
    out.push(text(xs[1], cy - 150, sw, 300, s.words, { size: 40, lh: 1.25, valign: 'middle', italic: true }));
    // Read: the structure Gemini returns.
    s.reading.forEach(([k, v], i) => {
      out.push(text(xs[2], cy - 140 + i * 96, sw, 30, k, { size: 24, color: K.mute, lh: 1.2 }));
      out.push(text(xs[2], cy - 110 + i * 96, sw, 48, v, { size: 36, weight: 700, lh: 1.2 }));
    });
    // Decide: the card.
    const cx = xs[3];
    out.push(rect(cx, cy - 150, sw, 300, { fill: K.paper, line: K.line, lineWidth: 2, r: 16, decorative: true }));
    out.push(circle(cx + 26, cy - 124, 64, { fill: K.accent }));
    out.push(text(cx + 26, cy - 124, 64, 64, s.card.initial, { size: 32, weight: 700, color: K.onAccent, align: 'center', valign: 'middle', lh: 1 }));
    out.push(text(cx + 104, cy - 124, sw - 120, 64, s.card.name, { size: 27, weight: 700, valign: 'middle', lh: 1.15 }));
    out.push(text(cx + 26, cy - 40, sw - 52, 110, s.card.amount, { size: 96, weight: 700, color: K.accent, lh: 1, tracking: -0.02 }));
    out.push(text(cx + 26, cy + 86, sw - 52, 40, s.card.note, { size: 24, color: K.mute }));
    for (let i = 0; i < 3; i++) out.push(line(xs[i] + sw + 16, cy, xs[i + 1] - 16, cy, { arrow: true }));
    s.stations.forEach((st, i) => {
      out.push(text(xs[i], 600, sw, 46, st.head, { tag: 'h3', size: 36, weight: 700, lh: 1.2 }));
      out.push(text(xs[i], 652, sw, 130, st.body, { size: 25, color: K.mute, lh: 1.35 }));
    });
    return out;
  },
  feature: (s) => {
    const iw = 720, tw = INNER - iw - 72, right = s.side === 'right';
    const ix = right ? W - PAD - iw : PAD, tx = right ? PAD : PAD + iw + 72, ih = shotH(iw, s.shot.crop);
    const iy = Math.round((H - ih) / 2) + 50;
    return [
      heading(s, { x: tx, w: tw }),
      text(tx, 196, tw, 640, s.paras, { size: 34, lh: 1.3, gap: 30 }),
      text(ix, iy - 84, iw, 64, s.spoken, { size: 42, weight: 700, color: K.accent, lh: 1.2, align: 'center', valign: 'bottom' }),
      img(s.shot, ix, iy, iw),
    ];
  },
  feeling: (s) => {
    const ih = 600, iw = shotW(ih, s.shots[0].crop), x2 = W - PAD - iw, x1 = x2 - 48 - iw, y = 190;
    const tw = x1 - 72 - PAD;
    return [
      heading(s, { w: tw }),
      text(PAD, 196, tw, 640, s.paras, { size: 29, lh: 1.32, gap: 24 }),
      img(s.shots[0], x1, y, iw), rect(x1, y, iw, ih, { line: K.line, lineWidth: 1.5, decorative: true }),
      img(s.shots[1], x2, y, iw), rect(x2, y, iw, ih, { line: K.line, lineWidth: 1.5, decorative: true }),
    ];
  },
  numbers: (s) => {
    const gap = 64, cw = (INNER - 3 * gap) / 4;
    return [
      heading(s),
      ...s.stats.flatMap((st, i) => [
        text(PAD + i * (cw + gap), 250, cw, 130, st.n, { size: 104, weight: 700, color: K.accent, lh: 1, tracking: -0.03 }),
        text(PAD + i * (cw + gap), 400, cw, 200, st.label, { size: 27, lh: 1.35 }),
      ]),
      text(PAD, 700, INNER, 90, s.foot, { size: 30, color: K.mute, lh: 1.35 }),
    ];
  },
  map: (s) => {
    const cx = 800, cy = 510, r = 124, nw = 380;
    const nowH = 124, nowGap = 46, nowTop = cy - (3 * nowH + 2 * nowGap) / 2;
    const nextH = 86, nextGap = 22, nextTop = cy - (5 * nextH + 4 * nextGap) / 2;
    const out = [heading(s)];
    s.now.forEach((_, i) => out.push(line(cx, cy, PAD + nw, nowTop + i * (nowH + nowGap) + nowH / 2, { width: 3 })));
    s.next.forEach((_, i) => out.push(line(cx, cy, W - PAD - nw, nextTop + i * (nextH + nextGap) + nextH / 2, { width: 2.5, color: K.lineStrong, dash: true })));
    out.push(circle(cx - r, cy - r, 2 * r, { fill: K.accent }));
    out.push(text(cx - r, cy - 40, 2 * r, 48, s.core.head, { size: 36, weight: 700, color: K.onAccent, align: 'center', lh: 1.1 }));
    out.push(text(cx - r, cy + 12, 2 * r, 34, s.core.body, { size: 23, color: K.onAccent, align: 'center' }));
    out.push(text(PAD, nowTop - 52, nw, 36, s.nowHead, { size: 26, color: K.mute }));
    s.now.forEach((n, i) => {
      const y = nowTop + i * (nowH + nowGap);
      out.push(rect(PAD, y, nw, nowH, { fill: K.paper, line: K.accent, lineWidth: 2, r: 16, decorative: true }));
      out.push(text(PAD + 26, y + 22, nw - 52, 42, n.head, { size: 28, weight: 700, lh: 1.2 }));
      out.push(text(PAD + 26, y + 70, nw - 52, 34, n.body, { size: 23, color: K.mute, lh: 1.2 }));
    });
    out.push(text(W - PAD - nw, nextTop - 52, nw, 36, s.nextHead, { size: 26, color: K.mute }));
    s.next.forEach((n, i) => {
      const y = nextTop + i * (nextH + nextGap);
      out.push(rect(W - PAD - nw, y, nw, nextH, { line: K.mute, lineWidth: 1.5, dash: true, r: 16, decorative: true }));
      out.push(text(W - PAD - nw + 26, y, nw - 52, nextH, n, { size: 27, valign: 'middle', lh: 1.15 }));
    });
    out.push(text(cx - 300, cy + r + 56, 600, 50, s.foot, { size: 32, weight: 700, align: 'center', lh: 1.2 }));
    return out;
  },
  table: (s) => {
    const top = 184, rh = 88, out = [heading(s)];
    s.rows.forEach(([a, b], i) => {
      const y = top + i * rh;
      if (i) out.push(line(PAD, y, W - PAD, y, { color: K.line, width: 1.5 }));
      out.push(text(PAD, y, 300, rh, a, { size: 29, weight: 700, color: K.accent, valign: 'middle', lh: 1.2 }));
      out.push(text(PAD + 320, y, INNER - 320, rh, b, { size: 29, valign: 'middle', lh: 1.25 }));
    });
    return out;
  },
  statement: (s) => [
    heading(s, { color: K.mute, size: 36, weight: 400, tracking: 0 }),
    text(PAD, 200, INNER, 600, s.paras.map((p, i) => [{ text: p, color: i === 1 ? K.mute : i === 2 ? K.accent : K.ink }]),
      { size: 62, weight: 700, lh: 1.12, gap: 40, tracking: -0.015 }),
  ],
  principles: (s) => [
    text(PAD, 120, INNER, 260, s.title, { tag: 'h2', size: 76, weight: 700, lh: 1.08, tracking: -0.02 }),
    ...s.items.flatMap(([lead, rest], i) => [
      text(PAD, 470 + i * 84, INNER, 60, [[{ text: lead + ' ', weight: 700 }, { text: rest, color: K.mute }]], { size: 34, lh: 1.25 }),
    ]),
  ],
  closing: (s) => [
    text(PAD, 190, 1300, 340, s.title, { tag: 'h2', size: 80, weight: 700, color: K.cream, lh: 1.08, tracking: -0.02 }),
    text(PAD, 500, 1300, 140, s.second, { size: 50, color: K.accentLight, lh: 1.15, tracking: -0.01 }),
  ],
  install: (s) => [
    heading(s),
    text(PAD, 176, INNER, 470, s.steps.map((st, i) => [{ text: `${i + 1}   `, color: K.accent, weight: 700 }, ...st]), { size: 29, lh: 1.3, gap: 22 }),
    text(PAD, 566, INNER, 50, [s.shortcut], { size: 27, lh: 1.3 }),
    text(PAD, 650, INNER, 100, s.foot, { size: 25, color: K.mute, lh: 1.35 }),
  ],
  market: (s) => [
    heading(s),
    text(PAD, 180, 860, 560, s.paras, { size: 28, lh: 1.32, gap: 22 }),
    text(1020, 190, 492, 100, s.big, { size: 84, weight: 700, color: K.accent, lh: 1, tracking: -0.02 }),
    text(1020, 296, 492, 80, s.bigLabel, { size: 26, lh: 1.3 }),
    text(1020, 430, 492, 80, s.small, { size: 60, weight: 700, lh: 1, tracking: -0.02 }),
    text(1020, 506, 492, 80, s.smallLabel, { size: 24, color: K.mute, lh: 1.3 }),
    text(PAD, 770, INNER, 80, s.evidence, { size: 25, color: K.mute, lh: 1.35 }),
  ],
  compare: (s) => [
    heading(s),
    rect(PAD, 184, 680, 360, { fill: K.paper, line: K.line, lineWidth: 1.5, r: 16, decorative: true }),
    text(PAD + 36, 214, 608, 46, s.leftHead, { size: 34, weight: 700, color: K.mute }),
    text(PAD + 36, 280, 608, 250, s.left, { size: 28, lh: 1.32, gap: 20, color: K.mute }),
    rect(832, 184, 680, 360, { fill: K.paper, line: K.accent, lineWidth: 2.5, r: 16, decorative: true }),
    text(868, 214, 608, 46, s.rightHead, { size: 34, weight: 700, color: K.accent }),
    text(868, 280, 608, 250, s.right, { size: 30, weight: 700, lh: 1.28, gap: 20 }),
    text(PAD, 610, INNER, 120, [s.why], { size: 34, lh: 1.3 }),
  ],
  moat: (s) => [
    heading(s),
    text(PAD, 186, 820, 600, s.paras, { size: 30, lh: 1.32, gap: 28 }),
    text(1000, 186, 512, 44, s.sideHead, { size: 30, weight: 700, color: K.accent }),
    text(1000, 244, 512, 520, s.side, { size: 26, lh: 1.35, gap: 18 }),
  ],
  built: (s) => [
    heading(s),
    text(PAD, 150, INNER, 44, s.sub, { size: 30, color: K.mute }),
    text(PAD, 224, 900, 520, s.paras, { size: 25, lh: 1.32, gap: 16 }),
    text(1060, 224, 452, 40, s.sideHead, { size: 26, weight: 700, color: K.mute }),
    text(1060, 272, 452, 460, s.side, { size: 23, lh: 1.32, gap: 14 }),
    text(PAD, 780, INNER, 60, s.flow, { size: 32, weight: 700, color: K.accent, lh: 1.2 }),
  ],
  risks: (s) => {
    const top = 196, rh = 98, out = [heading(s),
      text(PAD, 150, 330, 34, 'Risk', { size: 23, color: K.mute }),
      text(PAD + 360, 150, INNER - 360, 34, 'Fallback', { size: 23, color: K.mute })];
    s.rows.forEach(([a, b], i) => {
      const y = top + i * rh;
      out.push(line(PAD, y, W - PAD, y, { color: K.line, width: 1.5 }));
      out.push(text(PAD, y, 330, rh, a, { size: 25, weight: 700, valign: 'middle', lh: 1.2, color: i === s.rows.length - 1 ? K.accent : K.ink }));
      out.push(text(PAD + 360, y, INNER - 360, rh, b, { size: 24, valign: 'middle', lh: 1.3 }));
    });
    return out;
  },
  close: (s) => [
    heading(s, { color: K.cream }),
    ...s.links.flatMap((l, i) => [
      text(PAD, 192 + i * 140, INNER, 38, l.label, { size: 27, color: K.creamMute }),
      text(PAD, 232 + i * 140, INNER, 80, [[{ text: l.text, link: l.href, underline: true }]], { size: 56, weight: 700, color: K.cream, lh: 1.15, tracking: -0.01 }),
    ]),
    text(PAD, 612, INNER, 46, s.builder, { size: 32, color: K.cream }),
    text(PAD, 664, INNER, 44, s.ios, { size: 28, color: K.accentLight, lh: 1.25 }),
    text(PAD, 740, 420, 84, [[{ text: s.download.text, link: s.download.href, linkAbs: s.download.abs }]],
      { size: 32, weight: 700, color: K.onAccent, fill: K.accent, r: 14, align: 'center', valign: 'middle', button: true }),
  ],
};

const DARK = new Set(['title', 'closing', 'close']);
export const slides = () => SLIDES.map((s) => ({ type: s.type, title: s.title, dark: DARK.has(s.type), notes: s.notes || '', els: layouts[s.type](s) }));
