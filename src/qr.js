// QR codes for the pay page, written from the standard (ISO/IEC 18004): byte mode, error correction level M,
// versions 1 to 10 (up to 213 bytes, enough for a UPI link), the mask picked by the standard's penalty rules.
// No dependencies and no DOM, so it runs in the browser and in node --test alike.

// Version -> [error correction codewords per block, [blocks, data codewords per block], ...] for level M.
const BLOCKS_M = [null,
  [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]],
  [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]]];
// Version -> centre rows/columns of the alignment patterns.
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
export const MAX_VERSION = 10;

/** Data codewords in a level-M symbol of version v. */
export const dataCodewords = (v) => BLOCKS_M[v].slice(1).reduce((s, [n, k]) => s + n * k, 0);
/** Bytes a level-M symbol of version v holds in byte mode (4-bit mode, 8- or 16-bit count). */
export const capacity = (v) => Math.floor((dataCodewords(v) * 8 - 4 - (v < 10 ? 8 : 16)) / 8);

// ---- Reed-Solomon over GF(256), primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 ----
function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z;
}
/** Generator polynomial of the given degree, (x - a^0)(x - a^1)..., leading 1 dropped, highest power first. */
export function rsGenerator(degree) {
  const g = new Array(degree).fill(0);
  g[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) { g[j] = gfMul(g[j], root); if (j + 1 < degree) g[j] ^= g[j + 1]; }
    root = gfMul(root, 2);
  }
  return g;
}
/** Error correction codewords for data: the remainder of data(x)·x^n divided by the generator. */
export function rsRemainder(data, generator) {
  const r = new Array(generator.length).fill(0);
  for (const b of data) {
    const f = b ^ r.shift();
    r.push(0);
    for (let i = 0; i < generator.length; i++) r[i] ^= gfMul(generator[i], f);
  }
  return r;
}

/** The 15 format bits for level M and a mask (BCH(15,5), then XOR 101010000010010). */
export function formatBits(mask) {
  const data = (0b00 << 3) | mask; // level M is 00
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}
/** The 18 version bits (BCH(18,6)), drawn from version 7 up. */
export function versionBits(v) {
  let rem = v;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (v << 12) | rem;
}

/** Mode, count, bytes, terminator and pad codewords, cut into data codewords. */
function dataStream(bytes, v) {
  const bits = [];
  const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const cap = dataCodewords(v) * 8;
  put(0, Math.min(4, cap - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  return out;
}

/** Splits the data into blocks, adds each block's error correction, and interleaves them column by column. */
export function interleave(data, v) {
  const [ecLen, ...groups] = BLOCKS_M[v];
  const gen = rsGenerator(ecLen);
  const blocks = [];
  let k = 0;
  for (const [n, len] of groups) for (let i = 0; i < n; i++) { const d = data.slice(k, (k += len)); blocks.push({ d, e: rsRemainder(d, gen) }); }
  const out = [];
  const longest = Math.max(...blocks.map((b) => b.d.length));
  for (let i = 0; i < longest; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ecLen; i++) for (const b of blocks) out.push(b.e[i]);
  return out;
}

// Masks by number, (x, y) = (column, row).
const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x, y) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** The finder, timing and alignment patterns, the dark module and the version bits; format areas reserved. */
function functionPatterns(v) {
  const n = v * 4 + 17;
  const dark = Array.from({ length: n }, () => new Array(n).fill(false));
  const fixed = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (x, y, d) => { dark[y][x] = d; fixed[y][x] = true; };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); } // timing
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      const ring = Math.max(Math.abs(dx), Math.abs(dy));
      set(x, y, ring !== 2 && ring !== 4); // 3x3 core, light ring, dark ring, light separator
    }
  }
  const al = ALIGN[v], last = al.length - 1;
  for (let i = 0; i <= last; i++) for (let j = 0; j <= last; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue; // under a finder
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  drawFormat(set, n, 0);
  if (v >= 7) {
    const bits = versionBits(v);
    for (let i = 0; i < 18; i++) {
      const d = ((bits >>> i) & 1) === 1, a = n - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, d); set(b, a, d);
    }
  }
  return { n, dark, fixed };
}

function drawFormat(set, n, mask) {
  const bits = formatBits(mask);
  const bit = (i) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
  set(8, n - 8, true); // the dark module
}

/** Codewords into the free modules: two columns at a time from the right, up then down, skipping the timing column. */
function placeData(dark, fixed, n, codes) {
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < n; vert++) {
      const y = upward ? n - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        if (fixed[y][x]) continue;
        if (i < codes.length * 8) dark[y][x] = ((codes[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
    }
  }
}

/** The standard's penalty score: long runs, 2x2 blocks, finder-like patterns, and dark/light imbalance. */
export function penalty(m) {
  const n = m.length;
  let score = 0;
  const line = (get) => {
    let color = false, run = 0;
    const hist = [0, 0, 0, 0, 0, 0, 0];
    const push = (len) => { if (hist[0] === 0) len += n; hist.pop(); hist.unshift(len); };
    const finders = () => {
      const k = hist[1];
      const core = k > 0 && hist[2] === k && hist[3] === k * 3 && hist[4] === k && hist[5] === k;
      return (core && hist[0] >= k * 4 && hist[6] >= k ? 1 : 0) + (core && hist[6] >= k * 4 && hist[0] >= k ? 1 : 0);
    };
    for (let i = 0; i < n; i++) {
      if (get(i) === color) {
        run++;
        if (run === 5) score += 3; else if (run > 5) score++;
      } else {
        push(run);
        if (!color) score += finders() * 40;
        color = get(i); run = 1;
      }
    }
    if (color) { push(run); run = 0; }
    push(run + n);
    score += finders() * 40;
  };
  for (let y = 0; y < n; y++) line((x) => m[y][x]);
  for (let x = 0; x < n; x++) line((y) => m[y][x]);
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
    const c = m[y][x];
    if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) score += 3;
  }
  let darkCount = 0;
  for (const row of m) for (const c of row) if (c) darkCount++;
  const total = n * n;
  score += (Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1) * 10;
  return score;
}

const utf8 = (s) => (typeof s === 'string' ? new TextEncoder().encode(s) : Uint8Array.from(s));

/**
 * The QR symbol for text (a string, sent as UTF-8, or bytes): { version, size, mask, modules } where modules[y][x]
 * is true for a dark module. The smallest version from minVersion that fits; mask -1 picks the lowest penalty.
 * Throws a RangeError when the data needs more than version maxVersion (at most 10).
 */
export function qrCode(text, { minVersion = 1, maxVersion = MAX_VERSION, mask = -1 } = {}) {
  const bytes = utf8(text);
  const top = Math.min(maxVersion, MAX_VERSION);
  let v = Math.max(1, minVersion);
  while (v <= top && bytes.length > capacity(v)) v++;
  if (v > top) throw new RangeError(`QR: ${bytes.length} bytes do not fit version ${top} (at most ${capacity(top)})`);
  const codes = interleave(dataStream(bytes, v), v);
  const { n, dark, fixed } = functionPatterns(v);
  placeData(dark, fixed, n, codes);
  const masked = (k) => {
    const m = dark.map((row, y) => row.map((d, x) => (fixed[y][x] ? d : d !== MASKS[k](x, y))));
    drawFormat((x, y, d) => { m[y][x] = d; }, n, k);
    return m;
  };
  let best = mask, modules = null;
  if (best >= 0 && best < 8) modules = masked(best);
  else {
    let low = Infinity;
    for (let k = 0; k < 8; k++) { const m = masked(k), p = penalty(m); if (p < low) { low = p; best = k; modules = m; } }
  }
  return { version: v, size: n, mask: best, modules };
}

const escAttr = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The symbol as an SVG string: one path of dark runs on a light square with a quiet zone (4 modules by the standard). */
export function qrSVG(qr, { quiet = 4, dark = '#000', light = '#fff', label = '', id = '' } = {}) {
  const n = qr.size + quiet * 2;
  let d = '';
  qr.modules.forEach((row, y) => {
    for (let x = 0; x < qr.size; x++) {
      if (!row[x]) continue;
      let w = 1;
      while (x + w < qr.size && row[x + w]) w++;
      d += `M${x + quiet} ${y + quiet}h${w}v1h-${w}z`;
      x += w - 1;
    }
  });
  const a11y = label ? ` role="img" aria-label="${escAttr(label)}"` : ' aria-hidden="true"';
  return `<svg xmlns="http://www.w3.org/2000/svg"${id ? ` id="${escAttr(id)}"` : ''} viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"${a11y}>`
    + `<rect width="${n}" height="${n}" fill="${escAttr(light)}"/><path fill="${escAttr(dark)}" d="${d}"/></svg>`;
}
