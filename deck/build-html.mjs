// Renders layout.mjs to deck/index.html: one page, inline CSS (deck.js is a file because the server's CSP allows
// scripts from 'self' only), images from img/. Run: node deck/build-html.mjs (or npm run deck for both formats).
import { writeFileSync } from 'node:fs';
import { slides, W, H } from './layout.mjs';
import { COLORS as K } from './content.mjs';
import { qrCode, qrSVG } from '../src/qr.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const u = (n) => `calc(${+n.toFixed(2)} * var(--u))`;
const box = (e) => `left:${u(e.x)};top:${u(e.y)};width:${u(e.w)};height:${u(e.h)}`;

function run(r, e) {
  const style = [r.color && `color:#${r.color}`, r.weight && `font-weight:${r.weight}`, r.mono && 'font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;font-size:0.9em'].filter(Boolean).join(';');
  const inner = esc(r.text);
  if (r.link) return `<a href="${esc(r.link)}"${e.button ? ' download' : ''}${style ? ` style="${style}"` : ''}>${inner}</a>`;
  return style ? `<span style="${style}">${inner}</span>` : inner;
}

function textEl(e) {
  const tag = e.tag || 'p';
  const paras = e.paras.map((p) => (typeof p === 'string' ? esc(p) : p.map((r) => run(r, e)).join('')));
  const css = [box(e), `font-size:${u(e.size)}`, `font-weight:${e.weight}`, `color:#${e.color}`, `line-height:${e.lh}`,
    e.align && `text-align:${e.align}`, e.tracking && `letter-spacing:${e.tracking}em`, e.italic && 'font-style:italic',
    e.valign && `justify-content:${{ top: 'flex-start', middle: 'center', bottom: 'flex-end' }[e.valign]}`,
    e.fill && `background:#${e.fill}`, e.r && `border-radius:${u(e.r)}`, e.gap && `--gap:${u(e.gap)}`].filter(Boolean).join(';');
  // Each paragraph is one flex item, so runs inside it (bold lead, link) stay inline.
  const body = paras.map((p) => `<span class="para">${p}</span>`).join('');
  return `<${tag} class="el text${e.size >= 48 ? ' big' : ''}${e.button ? ' button' : ''}" style="${css}">${body}</${tag}>`;
}

const render = {
  text: textEl,
  rect: (e) => `<div class="el" aria-hidden="true" style="${box(e)};${e.fill ? `background:#${e.fill};` : ''}${e.line ? `border:${u(e.lineWidth || 1)} ${e.dash ? 'dashed' : 'solid'} #${e.line};` : ''}border-radius:${u(e.r || 0)}"></div>`,
  circle: (e) => `<div class="el" aria-hidden="true" style="${box(e)};background:#${e.fill};border-radius:50%"></div>`,
  img: (e) => `<div class="el shot" style="${box(e)}"><img src="${esc(e.file)}" alt="${esc(e.alt)}" style="transform:translateY(-${(e.crop[0] * 100).toFixed(3)}%)"></div>`,
  qr: (e) => `<div class="el qr" style="${box(e)}">${qrSVG(qrCode(e.text), { quiet: 2, dark: `#${K.ink}`, light: '#fff', label: `QR code for ${e.text}` })}</div>`,
  line: () => '',
};

function lines(els) {
  const ls = els.filter((e) => e.t === 'line');
  if (!ls.length) return '';
  const colors = [...new Set(ls.filter((l) => l.arrow).map((l) => l.color))];
  return `<svg class="el lines" viewBox="0 0 ${W} ${H}" aria-hidden="true"><defs>${colors.map((c) =>
    `<marker id="a${c}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="#${c}"/></marker>`).join('')}</defs>`
    + ls.map((l) => `<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke="#${l.color}" stroke-width="${l.width}"${l.dash ? ' stroke-dasharray="10 8"' : ''}${l.arrow ? ` marker-end="url(#a${l.color})"` : ''}/>`).join('')
    + '</svg>';
}

const all = slides();
const body = all.map((s, i) => `
<section class="slide${s.dark ? ' dark' : ''}" id="s${i + 1}" aria-label="${i + 1} of ${all.length}: ${esc(s.title)}">
${lines(s.els)}${s.els.map((e) => render[e.t](e)).join('\n')}
</section>`).join('');

const css = `
* { box-sizing: border-box; }
html, body { margin: 0; background: #1A1411; }
body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Nirmala UI", sans-serif; -webkit-text-size-adjust: 100%; }
.deck { display: grid; gap: 24px; justify-items: center; padding: 24px 0; }
.slide { --u: calc(100cqw / ${W}); container-type: size; position: relative; overflow: hidden; width: min(100vw, calc(100svh * 16 / 9));
  aspect-ratio: 16 / 9; background: #${K.ground}; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.slide.dark { background: #${K.ink}; }
.el { position: absolute; margin: 0; }
.text { display: flex; flex-direction: column; text-wrap: pretty; }
.text.big { text-wrap: balance; }
.para + .para { margin-top: var(--gap); }
.para { display: block; }
.text a { color: inherit; text-underline-offset: 0.12em; text-decoration-thickness: 0.06em; }
.button a { text-decoration: none; }
a:focus-visible { outline: 3px solid #${K.accentLight}; outline-offset: 6px; border-radius: 4px; }
.lines { inset: 0; width: 100%; height: 100%; }
.shot { overflow: hidden; }
.shot img { display: block; width: 100%; height: auto; }
.qr { background: #fff; border-radius: calc(16 * var(--u)); padding: calc(18 * var(--u)); }
.qr svg { display: block; width: 100%; height: 100%; }
.js body { overflow: hidden; }
.js .deck { height: 100svh; place-items: center; padding: 0; touch-action: pan-y pinch-zoom; }
.js .slide { display: none; grid-area: 1 / 1; }
.js .slide.on { display: block; }
.count { position: fixed; right: 16px; bottom: 10px; margin: 0; font: 14px/1 system-ui, sans-serif; color: #${K.creamMute}; }
@page { size: 13.333in 7.5in; margin: 0; }
@media print {
  html, body, .js body { background: none; overflow: visible; }
  .deck, .js .deck { display: block; height: auto; padding: 0; }
  .slide, .js .slide { display: block; width: 13.333in; height: 7.5in; aspect-ratio: auto; break-after: page; }
  .count { display: none; }
}`;

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>BolKhata: the shop’s khata, spoken</title>
<meta name="description" content="BolKhata, a voice-first ledger and order app for Indian shops. How the voice loop works, where it goes next, the stack and the live link.">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<style>${css}
</style>
<script src="deck.js" defer></script>
</head>
<body>
<main class="deck">${body}
</main>
</body>
</html>
`;

writeFileSync(new URL('./index.html', import.meta.url), html);
console.log(`deck/index.html: ${all.length} slides, ${html.length} bytes`);
