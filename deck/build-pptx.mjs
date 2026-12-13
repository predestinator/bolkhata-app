// Renders deck/content.mjs to deck/BolKhata.pptx with pptxgenjs (a devDependency; the Docker image does not need it).
// Run: npm i (once), then node deck/build-pptx.mjs
// Positions are written in the same 1600 x 900 design space as the web deck: 120 units = 1 inch on LAYOUT_WIDE.
import { fileURLToPath } from 'node:url';
import pptxgen from 'pptxgenjs';
import { SLIDES, COLORS as K, LINKS } from './content.mjs';
import { qrCode } from '../src/qr.js';

const u = (n) => n / 120;
const pt = (px) => Math.round(px * 0.6 * 10) / 10; // 1600 design px = 960 pt across
const FONT = 'Calibri';
const CREAM = 'F5F0E8', CREAM_MUTE = 'C9B8A6', ACCENT_LIGHT = 'E58B68';
const file = (rel) => fileURLToPath(new URL(rel, import.meta.url));

const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE';
pres.title = 'BolKhata: the shop’s khata, spoken';
pres.author = 'Sahil Bhalerao';
pres.theme = { headFontFace: FONT, bodyFontFace: FONT };

const TITLE = { x: u(88), y: u(52), w: u(1424), h: u(80), fontFace: FONT, fontSize: pt(60), bold: true, margin: 0, valign: 'top', align: 'left' };
pres.defineSlideMaster({
  title: 'LIGHT',
  background: { color: K.ground },
  objects: [{ placeholder: { options: { name: 'title', type: 'title', ...TITLE, color: K.ink }, text: '' } }],
  slideNumber: { x: u(1460), y: u(850), w: u(80), h: u(30), fontFace: FONT, fontSize: 10, color: K.mute, align: 'right' },
});
pres.defineSlideMaster({
  title: 'DARK',
  background: { color: K.ink },
  objects: [{ placeholder: { options: { name: 'title', type: 'title', ...TITLE, color: CREAM }, text: '' } }],
});

const text = (slide, value, x, y, w, h, opts = {}) => slide.addText(value, {
  x: u(x), y: u(y), w: u(w), h: u(h), fontFace: FONT, margin: 0, valign: 'top', isTextBox: true, color: K.ink, ...opts,
});
const bullets = (items, size, color = K.ink, gap = 14) => items.map((p, i) => ({
  text: p, options: { bullet: { indent: 18 }, fontSize: size, color, paraSpaceAfter: gap, breakLine: i < items.length - 1 },
}));
const lines = (items, size, color = K.ink, gap = 6) => items.map((p, i) => ({
  text: p, options: { fontSize: size, color, paraSpaceAfter: gap, breakLine: i < items.length - 1 },
}));
const box = (slide, x, y, w, h, fill, line = null, name = 'panel') => slide.addShape(pres.ShapeType.roundRect, {
  x: u(x), y: u(y), w: u(w), h: u(h), rectRadius: 0.12, fill: { color: fill }, line: line ? { color: line, width: 1.5 } : { type: 'none' }, objectName: name,
});

const render = {
  title(slide, s) {
    text(slide, s.title, 88, 110, 960, 180, { fontSize: pt(160), bold: true, color: CREAM });
    text(slide, s.sub, 88, 300, 960, 70, { fontSize: pt(54), bold: true, color: CREAM });
    text(slide, s.line, 88, 380, 960, 60, { fontSize: pt(42), color: ACCENT_LIGHT });
    text(slide, [{ text: s.linkText, options: { hyperlink: { url: s.link }, color: CREAM, underline: { style: 'sng' } } }], 88, 520, 1000, 90, { fontSize: pt(68), bold: true });
    text(slide, s.foot, 88, 800, 1000, 40, { fontSize: pt(24), color: CREAM_MUTE });
    // QR as runs of dark squares on white (no image library needed).
    const qr = qrCode(s.link), size = 330, pad = 18, cell = (size - pad * 2) / qr.size, x0 = 1182, y0 = 190;
    box(slide, x0, y0, size, size, 'FFFFFF', null, 'QR background');
    qr.modules.forEach((row, y) => {
      for (let x = 0; x < qr.size; x++) {
        if (!row[x]) continue;
        let w = 1;
        while (x + w < qr.size && row[x + w]) w++;
        slide.addShape(pres.ShapeType.rect, { x: u(x0 + pad + x * cell), y: u(y0 + pad + y * cell), w: u(w * cell), h: u(cell),
          fill: { color: K.ink }, line: { type: 'none' }, objectName: `QR ${y}-${x}` });
        x += w - 1;
      }
    });
  },
  problem(slide, s) {
    text(slide, s.big, 88, 180, 560, 200, { fontSize: pt(200), bold: true, color: K.credit });
    text(slide, s.bigLabel, 88, 400, 560, 160, { fontSize: pt(30), color: K.mute });
    text(slide, s.source, 88, 548, 560, 80, { fontSize: pt(22), color: K.mute });
    text(slide, bullets(s.points, pt(32), K.ink, 18), 736, 190, 776, 560);
  },
  flow(slide, s) {
    const w = (1424 - 2 * 48) / 3;
    s.steps.forEach((st, i) => {
      const x = 88 + i * (w + 48);
      box(slide, x, 170, w, 330, K.paper, K.line, `Step ${i + 1}`);
      text(slide, [{ text: `${i + 1}. `, options: { color: K.accent } }, { text: st.head }], x + 32, 202, w - 64, 56, { fontSize: pt(40), bold: true });
      text(slide, st.body, x + 32, 268, w - 64, 220, { fontSize: pt(28) });
    });
    text(slide, s.alsoHead, 88, 550, 1424, 44, { fontSize: pt(30), bold: true, color: K.mute });
    text(slide, lines(s.also, pt(30)), 88, 600, 1424, 220);
  },
  shots(slide, s) {
    text(slide, s.lede, 88, 134, 1424, 44, { fontSize: pt(30), color: K.mute });
    const w = 262, h = Math.round(w * 2622 / 1206), gap = (1424 - 4 * w) / 3;
    s.shots.forEach((sh, i) => {
      const x = 88 + i * (w + gap);
      slide.addImage({ path: file(sh.file), x: u(x), y: u(196), w: u(w), h: u(h), altText: sh.alt, rounding: false });
      text(slide, sh.caption, x, 196 + h + 12, w + 40, 80, { fontSize: pt(24) });
    });
  },
  two(slide, s) {
    box(slide, 88, 172, 560, 560, K.sunk, null, 'At the counter');
    text(slide, s.left.head, 124, 208, 488, 50, { fontSize: pt(34), bold: true });
    text(slide, bullets(s.left.points, pt(32), K.ink, 18), 124, 276, 488, 440);
    text(slide, s.right.head, 712, 172, 800, 50, { fontSize: pt(34), bold: true });
    text(slide, bullets(s.right.points, pt(28), K.ink, 10), 712, 240, 800, 600);
  },
  diagram(slide, s) {
    for (const b of s.boxes) {
      box(slide, b.x, b.y, b.w, b.h, K.paper, b.id === 'stt' || b.id === 'llm' ? K.accent : K.line, b.head);
      text(slide, [{ text: b.head, options: { fontSize: pt(27), bold: true, breakLine: true } }, { text: b.body, options: { fontSize: pt(22), color: K.mute } }],
        b.x + 24, b.y + 20, b.w - 48, b.h - 40);
    }
    for (const a of s.arrows) {
      const [x1, y1] = a.from, [x2, y2] = a.to;
      slide.addShape(pres.ShapeType.line, { x: u(Math.min(x1, x2)), y: u(Math.min(y1, y2)), w: u(Math.abs(x2 - x1)), h: u(Math.abs(y2 - y1)),
        flipH: x2 < x1, flipV: y2 < y1, line: { color: K.accent, width: 3, endArrowType: 'triangle' } });
    }
    text(slide, lines(s.footnotes, pt(24), K.mute, 8), 960, 600, 560, 200);
  },
  table(slide, s) {
    const none = { type: 'none' }, rule = { type: 'solid', pt: 1, color: K.line };
    slide.addTable(s.rows.map(([a, b], i) => {
      const border = [none, none, i < s.rows.length - 1 ? rule : none, none];
      return [
        { text: a, options: { bold: true, color: K.accent, border } },
        { text: b, options: { color: K.ink, border } },
      ];
    }), { x: u(88), y: u(170), w: u(1424), colW: [u(300), u(1124)], fontFace: FONT, fontSize: pt(28), valign: 'top', margin: [8, 0, 8, 0] });
  },
  usp(slide, s) {
    const w = (1424 - 88) / 2;
    s.items.forEach((it, i) => {
      const x = 88 + (i % 2) * (w + 88), y = 170 + Math.floor(i / 2) * 300;
      text(slide, it.head, x, y, w, 56, { fontSize: pt(38), bold: true });
      text(slide, it.body, x, y + 66, w, 200, { fontSize: pt(28) });
    });
  },
  numbers(slide, s) {
    const w = (1424 - 2 * 72) / 3;
    s.stats.forEach((st, i) => {
      const x = 88 + (i % 3) * (w + 72), y = 170 + Math.floor(i / 3) * 320;
      text(slide, st.n, x, y, w, 110, { fontSize: pt(104), bold: true, color: K.accent });
      text(slide, st.label, x, y + 124, w, 150, { fontSize: pt(25) });
    });
  },
  links(slide, s) {
    s.links.forEach((l, i) => {
      const y = 170 + i * 140;
      text(slide, l.label, 88, y, 1424, 40, { fontSize: pt(28), color: CREAM_MUTE });
      text(slide, [{ text: l.text, options: { hyperlink: { url: l.href }, color: CREAM, underline: { style: 'sng' } } }], 88, y + 44, 1424, 80, { fontSize: pt(54), bold: true });
    });
    text(slide, s.builder, 88, 620, 1424, 50, { fontSize: pt(32), color: CREAM });
  },
};

const DARK = new Set(['title', 'links']);
for (const s of SLIDES) {
  const slide = pres.addSlide({ masterName: DARK.has(s.type) ? 'DARK' : 'LIGHT' });
  if (s.type !== 'title') slide.addText(s.title, { placeholder: 'title' });
  render[s.type](slide, s);
  if (typeof s.notes === 'string') slide.addNotes(s.notes);
}

const out = file('./BolKhata.pptx');
await pres.writeFile({ fileName: out });
console.log(`deck/BolKhata.pptx: ${SLIDES.length} slides (web version: ${LINKS.deck})`);
