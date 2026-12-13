// Renders layout.mjs to deck/BolKhata.pptx with pptxgenjs (a devDependency; the Docker image does not need it).
// Run: npm i (once), then node deck/build-pptx.mjs (or npm run deck for both formats).
// 1600 design px = 13.333 in (LAYOUT_WIDE), so 120 px = 1 in and 1 px of type = 0.6 pt.
import { fileURLToPath } from 'node:url';
import pptxgen from 'pptxgenjs';
import { slides } from './layout.mjs';
import { COLORS as K } from './content.mjs';
import { qrCode } from '../src/qr.js';

const u = (n) => n / 120;
const pt = (px) => Math.round(px * 0.6 * 10) / 10;
const FONT = 'Calibri';
const file = (rel) => fileURLToPath(new URL(rel, import.meta.url));

const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE';
pres.title = 'BolKhata: the shop’s khata, spoken';
pres.author = 'Sahil Bhalerao';
pres.theme = { headFontFace: FONT, bodyFontFace: FONT };
pres.defineSlideMaster({ title: 'LIGHT', background: { color: K.ground } });
pres.defineSlideMaster({ title: 'DARK', background: { color: K.ink } });

function addText(slide, e) {
  const runs = [];
  e.paras.forEach((p, i) => {
    const rs = typeof p === 'string' ? [{ text: p }] : p;
    rs.forEach((r, j) => runs.push({
      text: r.text,
      options: {
        ...(r.color ? { color: r.color } : {}),
        ...(r.weight ? { bold: r.weight >= 600 } : {}),
        ...(r.link && !e.button ? { hyperlink: { url: r.linkAbs || r.link } } : {}),
        ...(r.underline ? { underline: { style: 'sng' } } : {}),
        ...(r.mono ? { fontFace: 'Consolas', fontSize: pt(e.size * 0.9) } : {}),
        ...(e.gap && i < e.paras.length - 1 ? { paraSpaceAfter: pt(e.gap) } : {}),
        ...(j === rs.length - 1 && i < e.paras.length - 1 ? { breakLine: true } : {}),
      },
    }));
  });
  const opts = {
    x: u(e.x), y: u(e.y), w: u(e.w), h: u(e.h), fontFace: FONT, fontSize: pt(e.size), bold: e.weight >= 600, color: e.color,
    italic: !!e.italic, align: e.align || 'left', valign: e.valign || 'top', margin: 0, isTextBox: true, lineSpacingMultiple: Math.round((e.lh / 1.2) * 100) / 100, // PowerPoint multiplies the font's own line height (about 1.2 em for Calibri)
    fit: 'none', wrap: true,
  };
  if (e.fill) {
    slide.addShape(pres.ShapeType.roundRect, { x: opts.x, y: opts.y, w: opts.w, h: opts.h, rectRadius: u(e.r || 0), fill: { color: e.fill }, line: { type: 'none' }, objectName: 'Button',
      // The link sits on the button shape so PowerPoint does not underline the label.
      ...(e.button ? { hyperlink: { url: e.paras[0][0].linkAbs || e.paras[0][0].link } } : {}) });
  }
  slide.addText(runs, opts);
}

const render = {
  text: addText,
  rect: (slide, e) => slide.addShape(e.r ? pres.ShapeType.roundRect : pres.ShapeType.rect, {
    x: u(e.x), y: u(e.y), w: u(e.w), h: u(e.h), ...(e.r ? { rectRadius: u(e.r) } : {}),
    fill: e.fill ? { color: e.fill } : { type: 'none' },
    line: e.line ? { color: e.line, width: pt(e.lineWidth || 1), ...(e.dash ? { dashType: 'dash' } : {}) } : { type: 'none' },
  }),
  circle: (slide, e) => slide.addShape(pres.ShapeType.ellipse, { x: u(e.x), y: u(e.y), w: u(e.w), h: u(e.h), fill: { color: e.fill }, line: { type: 'none' } }),
  line: (slide, e) => slide.addShape(pres.ShapeType.line, {
    x: u(Math.min(e.x1, e.x2)), y: u(Math.min(e.y1, e.y2)), w: u(Math.abs(e.x2 - e.x1)), h: u(Math.abs(e.y2 - e.y1)),
    flipH: e.x2 < e.x1, flipV: e.y2 < e.y1,
    line: { color: e.color, width: pt(e.width), ...(e.dash ? { dashType: 'dash' } : {}), ...(e.arrow ? { endArrowType: 'triangle' } : {}) },
  }),
  img: (slide, e) => {
    // Full image size at this width, then crop the band [crop[0], crop[1]] of its height.
    const fullH = (e.w * 2622) / 1206;
    slide.addImage({ path: file(e.file), x: u(e.x), y: u(e.y), w: u(e.w), h: u(fullH), altText: e.alt,
      sizing: { type: 'crop', x: 0, y: u(fullH * e.crop[0]), w: u(e.w), h: u(e.h) } });
  },
  qr: (slide, e) => {
    const qr = qrCode(e.text), pad = 18, cell = (e.w - pad * 2) / qr.size;
    slide.addShape(pres.ShapeType.roundRect, { x: u(e.x), y: u(e.y), w: u(e.w), h: u(e.h), rectRadius: u(16), fill: { color: 'FFFFFF' }, line: { type: 'none' }, objectName: 'QR code' });
    qr.modules.forEach((row, y) => {
      for (let x = 0; x < qr.size; x++) {
        if (!row[x]) continue;
        let w = 1;
        while (x + w < qr.size && row[x + w]) w++;
        slide.addShape(pres.ShapeType.rect, { x: u(e.x + pad + x * cell), y: u(e.y + pad + y * cell), w: u(w * cell), h: u(cell), fill: { color: K.ink }, line: { type: 'none' } });
        x += w - 1;
      }
    });
  },
};

for (const s of slides()) {
  const slide = pres.addSlide({ masterName: s.dark ? 'DARK' : 'LIGHT' });
  // Lines first so boxes and circles sit on top of them.
  for (const e of s.els.filter((x) => x.t === 'line')) render.line(slide, e);
  for (const e of s.els.filter((x) => x.t !== 'line')) render[e.t](slide, e);
  if (s.notes) slide.addNotes(s.notes);
}

await pres.writeFile({ fileName: file('./BolKhata.pptx') });
console.log('deck/BolKhata.pptx written');
