// Money as people hold it: an amount becomes the Indian notes and coins that make it up.
// Someone who can't read numbers still knows a lavender ₹100 from a grey ₹500, so every amount on screen
// can be shown as stacks of notes, and amounts can be built by tapping notes.
// Colours and sizes follow the RBI Mahatma Gandhi (New) series, drawn as plain shapes, not facsimiles.

export const DENOMS = [
  { v: 500, kind: 'note', mm: 150, fill: '#b2ada2', ink: '#2f2d28' }, // stone grey
  { v: 200, kind: 'note', mm: 146, fill: '#efb33b', ink: '#3f2900' }, // bright yellow
  { v: 100, kind: 'note', mm: 142, fill: '#b9a7d9', ink: '#2a1f4d' }, // lavender
  { v: 50, kind: 'note', mm: 135, fill: '#78cad9', ink: '#0a3740' }, // fluorescent blue
  { v: 20, kind: 'note', mm: 129, fill: '#cad56f', ink: '#2f360a' }, // greenish yellow
  { v: 10, kind: 'note', mm: 123, fill: '#b0744e', ink: '#fff4e8' }, // chocolate brown
  { v: 5, kind: 'coin', mm: 25, fill: '#d5b452', ink: '#382b00' }, // nickel brass
  { v: 2, kind: 'coin', mm: 23, fill: '#cdd1d6', ink: '#262a30' }, // steel
  { v: 1, kind: 'coin', mm: 20, fill: '#cdd1d6', ink: '#262a30' },
];
export const DENOM = Object.fromEntries(DENOMS.map((d) => [d.v, d]));

/** Greedy split into notes and coins: 1240 -> 2×500, 1×200, 2×20. Paise are returned apart, rounded to whole paise. */
export function split(amount) {
  const total = Math.max(0, Math.round(Number(amount) * 100) / 100 || 0);
  let rupees = Math.floor(total);
  const paise = Math.round((total - rupees) * 100);
  const stacks = [];
  for (const d of DENOMS) {
    const n = Math.floor(rupees / d.v);
    if (n) { stacks.push({ ...d, n }); rupees -= n * d.v; }
  }
  return { stacks, paise, pieces: stacks.reduce((s, x) => s + x.n, 0) };
}

/** Sum of stacks, the inverse of split(). */
export const sum = (stacks) => stacks.reduce((s, x) => s + x.v * x.n, 0);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** One note or coin, optionally a stack of n. Width follows the real size so a ₹500 looks bigger than a ₹10. */
export function pieceHTML(d, n = 1, attrs = '') {
  const style = `--fill:${d.fill};--ink:${d.ink};--mm:${d.mm}`;
  return `<span class="money ${d.kind}" style="${style}" data-v="${d.v}" data-n="${n}"${attrs ? " " + attrs : ""}><b>${d.v}</b>${n > 1 ? `<i>×${n}</i>` : ''}</span>`;
}

/** The whole amount as stacks. label is read by screen readers (the visual is aria-hidden). */
export function cashHTML(amount, { label = '', cls = '' } = {}) {
  const { stacks, paise } = split(amount);
  const aria = label || '₹' + Number(amount || 0).toLocaleString('en-IN');
  if (!stacks.length && !paise) return `<span class="cash empty${cls ? " " + cls : ""}" role="img" aria-label="${esc(aria)}"></span>`;
  return `<span class="cash${cls ? " " + cls : ""}" role="img" aria-label="${esc(aria)}">${stacks.map((s) => pieceHTML(s, s.n)).join('')}${paise ? `<span class="money paise">${paise}p</span>` : ''}</span>`;
}

/** The tap-to-add tray: one of each note and coin. */
export function padHTML(attr = 'data-note') {
  return DENOMS.map((d) => `<button type="button" class="padbtn" ${attr}="${d.v}" aria-label="+ ₹${d.v}">${pieceHTML(d)}</button>`).join('');
}
