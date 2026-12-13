// Renders deck/content.mjs to deck/index.html: one self-contained page (inline CSS; deck.js is a file because
// the server's CSP allows scripts from 'self' only). Run: node deck/build-html.mjs
import { writeFileSync } from 'node:fs';
import { SLIDES, COLORS as K } from './content.mjs';
import { qrCode, qrSVG } from '../src/qr.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (v, of) => `${((v / of) * 100).toFixed(3)}%`;
const list = (items, cls = '') => `<ul class="${cls}">${items.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`;

const render = {
  title: (s) => `
    <div class="title-grid">
      <div>
        <h1 class="brand">${esc(s.title)}</h1>
        <p class="sub">${esc(s.sub)}</p>
        <p class="line">${esc(s.line)}</p>
        <p class="big-link"><a href="${esc(s.link)}">${esc(s.linkText)}</a></p>
      </div>
      <div class="qr">${qrSVG(qrCode(s.link), { quiet: 2, dark: `#${K.ink}`, light: '#fff', label: `QR code for ${s.link}` })}</div>
    </div>
    <p class="foot">${esc(s.foot)}</p>`,
  problem: (s) => `
    <h2>${esc(s.title)}</h2>
    <div class="problem-grid">
      <div><p class="huge">${esc(s.big)}</p><p class="huge-label">${esc(s.bigLabel)}</p><p class="source">${esc(s.source)}</p></div>
      ${list(s.points, 'points')}
    </div>`,
  flow: (s) => `
    <h2>${esc(s.title)}</h2>
    <ol class="flow">${s.steps.map((st) => `<li><h3>${esc(st.head)}</h3><p>${esc(st.body)}</p></li>`).join('')}</ol>
    <div class="also"><h3>${esc(s.alsoHead)}</h3>${list(s.also)}</div>`,
  shots: (s) => `
    <h2>${esc(s.title)}</h2>
    <p class="lede">${esc(s.lede)}</p>
    <div class="shots">${s.shots.map((sh) => `<figure><img src="${esc(sh.file)}" alt="${esc(sh.alt)}" width="1206" height="2622" loading="lazy"><figcaption>${esc(sh.caption)}</figcaption></figure>`).join('')}</div>`,
  two: (s) => `
    <h2>${esc(s.title)}</h2>
    <div class="two">
      <div class="panel"><h3>${esc(s.left.head)}</h3>${list(s.left.points, 'points')}</div>
      <div><h3>${esc(s.right.head)}</h3>${list(s.right.points, 'points small')}</div>
    </div>`,
  diagram: (s) => `
    <h2>${esc(s.title)}</h2>
    <svg class="arrows" viewBox="0 0 1600 900" aria-hidden="true">
      <defs><marker id="head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#${K.accent}"/></marker></defs>
      ${s.arrows.map((a) => `<line x1="${a.from[0]}" y1="${a.from[1]}" x2="${a.to[0]}" y2="${a.to[1]}" stroke="#${K.accent}" stroke-width="4" marker-end="url(#head)"/>`).join('')}
    </svg>
    ${s.boxes.map((b) => `<div class="box box-${b.id}" style="left:${pct(b.x, 1600)};top:${pct(b.y, 900)};width:${pct(b.w, 1600)};height:${pct(b.h, 900)}"><h3>${esc(b.head)}</h3><p>${esc(b.body)}</p></div>`).join('')}
    <ul class="diagram-notes">${s.footnotes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`,
  table: (s) => `
    <h2>${esc(s.title)}</h2>
    <table class="stack"><tbody>${s.rows.map(([a, b]) => `<tr><th scope="row">${esc(a)}</th><td>${esc(b)}</td></tr>`).join('')}</tbody></table>`,
  usp: (s) => `
    <h2>${esc(s.title)}</h2>
    <div class="usp">${s.items.map((it) => `<div><h3>${esc(it.head)}</h3><p>${esc(it.body)}</p></div>`).join('')}</div>`,
  numbers: (s) => `
    <h2>${esc(s.title)}</h2>
    <dl class="stats">${s.stats.map((st) => `<div><dt>${esc(st.n)}</dt><dd>${esc(st.label)}</dd></div>`).join('')}</dl>`,
  links: (s) => `
    <h2>${esc(s.title)}</h2>
    <dl class="links">${s.links.map((l) => `<div><dt>${esc(l.label)}</dt><dd><a href="${esc(l.href)}">${esc(l.text)}</a></dd></div>`).join('')}</dl>
    <p class="builder">${esc(s.builder)}</p>
    <p><a class="download" href="${esc(s.download.href)}" download>${esc(s.download.text)}</a></p>`,
};

const dark = new Set(['title', 'links']);
const slides = SLIDES.map((s, i) => `
<section class="slide s-${s.type}${dark.has(s.type) ? ' dark' : ''}" id="s${i + 1}" aria-label="Slide ${i + 1} of ${SLIDES.length}">
  <div class="in">${render[s.type](s)}</div>
</section>`).join('');

const css = `
:root { --ground:#${K.ground}; --paper:#${K.paper}; --sunk:#${K.sunk}; --line:#${K.line}; --ink:#${K.ink}; --mute:#${K.mute};
  --accent:#${K.accent}; --credit:#${K.credit}; --payment:#${K.payment}; --accent-light:#E58B68; --cream:#F5F0E8; --cream-mute:#C9B8A6;
  color-scheme: light; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #1A1411; }
body { font-family: "Noto Sans", "Segoe UI", system-ui, -apple-system, Roboto, "Nirmala UI", sans-serif; color: var(--ink);
  -webkit-text-size-adjust: 100%; }
.deck { display: grid; gap: 24px; justify-items: center; padding: 24px 0; }
.slide { --u: calc(100cqw / 1600); container-type: size; width: min(100vw, calc(100svh * 16 / 9)); aspect-ratio: 16 / 9;
  background: var(--ground); overflow: hidden; position: relative; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.slide.dark { background: var(--ink); color: var(--cream); }
.in { position: absolute; inset: 0; padding: calc(64 * var(--u)) calc(88 * var(--u)); }
h1, h2, h3, p, ul, ol, dl, dd, figure { margin: 0; }
h2 { font-size: calc(60 * var(--u)); line-height: 1.1; font-weight: 750; letter-spacing: -0.01em; margin-bottom: calc(40 * var(--u)); }
h3 { font-size: calc(34 * var(--u)); line-height: 1.2; font-weight: 700; }
a { color: inherit; text-underline-offset: 0.12em; text-decoration-thickness: 0.06em; }
ul { padding: 0; list-style: none; }
.points li { font-size: calc(32 * var(--u)); line-height: 1.35; padding-left: calc(34 * var(--u)); position: relative; }
.points li + li { margin-top: calc(24 * var(--u)); }
.points li::before { content: ""; position: absolute; left: 0; top: 0.55em; width: calc(12 * var(--u)); height: calc(12 * var(--u)); border-radius: 50%; background: var(--accent); }
.points.small li { font-size: calc(28 * var(--u)); }
.points.small li + li { margin-top: calc(16 * var(--u)); }

/* 1 title */
.title-grid { display: grid; grid-template-columns: 1fr auto; gap: calc(80 * var(--u)); align-items: center; height: calc(680 * var(--u)); }
.brand { font-size: calc(160 * var(--u)); line-height: 1; font-weight: 800; letter-spacing: -0.02em; }
.sub { font-size: calc(54 * var(--u)); margin-top: calc(24 * var(--u)); font-weight: 600; }
.line { font-size: calc(42 * var(--u)); margin-top: calc(12 * var(--u)); color: var(--accent-light); }
.big-link { font-size: calc(68 * var(--u)); font-weight: 750; margin-top: calc(64 * var(--u)); }
.qr { width: calc(330 * var(--u)); background: #fff; border-radius: calc(16 * var(--u)); padding: calc(18 * var(--u)); }
.qr svg { display: block; width: 100%; height: auto; }
.foot { font-size: calc(24 * var(--u)); color: var(--cream-mute); }

/* 2 problem */
.problem-grid { display: grid; grid-template-columns: calc(560 * var(--u)) 1fr; gap: calc(88 * var(--u)); align-items: start; margin-top: calc(40 * var(--u)); }
.huge { font-size: calc(200 * var(--u)); line-height: 0.95; font-weight: 800; color: var(--credit); letter-spacing: -0.02em; }
.huge-label { font-size: calc(30 * var(--u)); line-height: 1.35; margin-top: calc(20 * var(--u)); color: var(--mute); }

.source { font-size: calc(22 * var(--u)); line-height: 1.35; margin-top: calc(28 * var(--u)); color: var(--mute); }

/* 3 flow */
.flow { list-style: none; padding: 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: calc(48 * var(--u)); counter-reset: step; }
.flow li { counter-increment: step; background: var(--paper); border: 1px solid var(--line); border-radius: calc(16 * var(--u)); padding: calc(32 * var(--u)); }
.flow h3 { font-size: calc(40 * var(--u)); }
.flow h3::before { content: counter(step) ". "; color: var(--accent); }
.flow p { font-size: calc(28 * var(--u)); line-height: 1.4; margin-top: calc(14 * var(--u)); }
.also { margin-top: calc(48 * var(--u)); }
.also h3 { font-size: calc(30 * var(--u)); color: var(--mute); font-weight: 600; margin-bottom: calc(12 * var(--u)); }
.also li { font-size: calc(30 * var(--u)); line-height: 1.45; }

/* 4 shots */
.s-shots .in { padding-top: calc(52 * var(--u)); }
.s-shots h2 { margin-bottom: calc(10 * var(--u)); }
.lede { font-size: calc(30 * var(--u)); color: var(--mute); }
.shots { display: grid; grid-template-columns: repeat(4, calc(262 * var(--u))); justify-content: space-between; margin-top: calc(28 * var(--u)); }
.shots img { display: block; width: 100%; height: auto; border-radius: calc(26 * var(--u)); border: 1px solid var(--line); background: var(--paper); }
.shots figcaption { font-size: calc(24 * var(--u)); line-height: 1.3; margin-top: calc(12 * var(--u)); }

/* 5 two */
.two { display: grid; grid-template-columns: calc(560 * var(--u)) 1fr; gap: calc(64 * var(--u)); align-items: start; }
.two h3 { margin-bottom: calc(24 * var(--u)); }
.panel { background: var(--sunk); border-radius: calc(16 * var(--u)); padding: calc(36 * var(--u)); }

/* 6 diagram */
.arrows { position: absolute; inset: 0; width: 100%; height: 100%; }
.box { position: absolute; background: var(--paper); border: 2px solid var(--line); border-radius: calc(14 * var(--u)); padding: calc(20 * var(--u)) calc(24 * var(--u)); }
.box h3 { font-size: calc(27 * var(--u)); line-height: 1.2; }
.box p { font-size: calc(22 * var(--u)); line-height: 1.35; color: var(--mute); margin-top: calc(8 * var(--u)); }
.box-llm, .box-stt { border-color: var(--accent); }
.diagram-notes { position: absolute; left: calc(960 * var(--u)); top: calc(600 * var(--u)); width: calc(560 * var(--u)); }
.diagram-notes li { font-size: calc(24 * var(--u)); line-height: 1.4; color: var(--mute); }
.diagram-notes li + li { margin-top: calc(12 * var(--u)); }

/* 7 table */
.stack { border-collapse: collapse; width: 100%; }
.stack th, .stack td { text-align: left; vertical-align: top; padding: calc(18 * var(--u)) 0; border-bottom: 1px solid var(--line); line-height: 1.35; }
.stack tr:last-child th, .stack tr:last-child td { border-bottom: 0; }
.stack th { width: calc(300 * var(--u)); font-size: calc(28 * var(--u)); color: var(--accent); font-weight: 700; padding-right: calc(24 * var(--u)); }
.stack td { font-size: calc(28 * var(--u)); }

/* 8 usp */
.usp { display: grid; grid-template-columns: 1fr 1fr; gap: calc(52 * var(--u)) calc(88 * var(--u)); }
.usp h3 { font-size: calc(38 * var(--u)); }
.usp p { font-size: calc(28 * var(--u)); line-height: 1.4; margin-top: calc(12 * var(--u)); }

/* 9 numbers */
.stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: calc(56 * var(--u)) calc(72 * var(--u)); margin: 0; }
.stats dt { font-size: calc(104 * var(--u)); line-height: 1; font-weight: 800; color: var(--accent); letter-spacing: -0.02em; }
.stats dd { font-size: calc(25 * var(--u)); line-height: 1.35; margin-top: calc(14 * var(--u)); color: var(--ink); }

/* 10 links */
.links { margin: 0; display: grid; gap: calc(36 * var(--u)); }
.links dt { font-size: calc(28 * var(--u)); color: var(--cream-mute); }
.links dd { font-size: calc(54 * var(--u)); font-weight: 700; margin-top: calc(4 * var(--u)); }
.builder { font-size: calc(32 * var(--u)); margin-top: calc(52 * var(--u)); }
.download { display: inline-block; margin-top: calc(32 * var(--u)); font-size: calc(32 * var(--u)); font-weight: 700; text-decoration: none;
  background: var(--accent); color: #FFF8F0; padding: calc(18 * var(--u)) calc(32 * var(--u)); border-radius: calc(12 * var(--u)); }
.download:focus-visible, a:focus-visible { outline: 3px solid var(--accent-light); outline-offset: 4px; }

/* One slide at a time when deck.js runs; without it the slides stack and scroll. */
.js body { overflow: hidden; }
.js .deck { height: 100svh; place-items: center; padding: 0; touch-action: pan-y pinch-zoom; }
.js .slide { display: none; grid-area: 1 / 1; }
.js .slide.on { display: block; }
.count { position: fixed; right: 16px; bottom: 10px; margin: 0; font: 14px/1 system-ui, sans-serif; color: #C9B8A6; }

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
<meta name="description" content="BolKhata, a voice-first ledger and order app for Indian shops. Competition deck: live link, stack, APIs, what is different.">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<style>${css}
</style>
<script src="deck.js" defer></script>
</head>
<body>
<main class="deck">${slides}
</main>
</body>
</html>
`;

writeFileSync(new URL('./index.html', import.meta.url), html);
console.log(`deck/index.html: ${SLIDES.length} slides, ${html.length} bytes`);
