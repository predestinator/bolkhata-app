// The pay page's QR encoder (src/qr.js) against published values from the standard and its worked examples, and every
// symbol it makes read back by an independent reader written here from ISO/IEC 18004: function patterns where the
// standard puts them, format and version bits from the standard's tables, Reed-Solomon syndromes all zero, and the
// bytes coming back out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { qrCode, qrSVG, rsGenerator, rsRemainder, formatBits, versionBits, capacity, penalty, MAX_VERSION } from '../src/qr.js';

// ---- GF(256) by log tables (the encoder multiplies bit by bit, so this is a second way to the same field) ----
const EXP = new Array(512), LOG = new Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

// Level M, from the standard's table 9: [blocks, total codewords, data codewords] per group; remainder bits (table 1).
const SPEC_M = { 1: [[1, 26, 16]], 2: [[1, 44, 28]], 3: [[1, 70, 44]], 4: [[2, 50, 32]], 5: [[2, 67, 43]], 6: [[4, 43, 27]], 7: [[4, 49, 31]],
  8: [[2, 60, 38], [2, 61, 39]], 9: [[3, 58, 36], [2, 59, 37]], 10: [[4, 69, 43], [1, 70, 44]] };
const REMAINDER = { 1: 0, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 0, 8: 0, 9: 0, 10: 0 };
const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };
// Format information for level M, masks 0-7 (the standard's annex C table), and version information for 7-10 (annex D).
const FORMAT_M = ['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000'];
const VERSION = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3 };
// Masks with i = row, j = column, as the standard writes them.
const MASK = [(i, j) => (i + j) % 2 === 0, (i) => i % 2 === 0, (i, j) => j % 3 === 0, (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0, (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0, (i, j) => (((i * j) % 3) + ((i + j) % 2)) % 2 === 0];

/** Reads a symbol the way a scanner would, checking the structure on the way. Returns { version, mask, bytes }. */
function read(m) {
  const n = m.length, v = (n - 17) / 4;
  assert.ok(Number.isInteger(v) && v >= 1 && v <= 10, `size ${n}`);
  const at = (row, col) => (m[row][col] ? 1 : 0);
  // finders: 7x7 dark ring, light ring, 3x3 dark core; light separators
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const row = r0 + r, col = c0 + c;
      if (row < 0 || col < 0 || row >= n || col >= n) continue;
      const edge = r === -1 || r === 7 || c === -1 || c === 7;
      const ring = r === 0 || r === 6 || c === 0 || c === 6;
      const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      assert.equal(at(row, col), edge ? 0 : ring || core ? 1 : 0, `finder at ${row},${col}`);
    }
  }
  for (let k = 8; k < n - 8; k++) { assert.equal(at(6, k), k % 2 ? 0 : 1, `timing row ${k}`); assert.equal(at(k, 6), k % 2 ? 0 : 1, `timing col ${k}`); }
  assert.equal(at(n - 8, 8), 1, 'the dark module');
  const centres = [];
  for (const r of ALIGN[v]) for (const c of ALIGN[v]) if (!((r < 9 && c < 9) || (r < 9 && c > n - 9) || (r > n - 9 && c < 9))) centres.push([r, c]);
  for (const [r, c] of centres) for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
    assert.equal(at(r + dr, c + dc), Math.max(Math.abs(dr), Math.abs(dc)) === 1 ? 0 : 1, `alignment ${r},${c}`);
  }
  // format: bit 14 first. Copy 1 along row 8 then up column 8; copy 2 up column 8 from the bottom, then along row 8.
  const f1 = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]].map(([r, c]) => at(r, c)).join('');
  const f2 = [...Array.from({ length: 7 }, (_, k) => [n - 1 - k, 8]), ...Array.from({ length: 8 }, (_, k) => [8, n - 8 + k])].map(([r, c]) => at(r, c)).join('');
  assert.equal(f1, f2, 'both format copies agree');
  const mask = FORMAT_M.indexOf(f1);
  assert.ok(mask >= 0, `format bits ${f1} are level M`);
  if (v >= 7) { // version: 18 bits, bit 0 first, in 6 rows of 3 at the top right and 6 columns of 3 at the bottom left
    let a = 0, b = 0;
    for (let k = 17; k >= 0; k--) { a = (a << 1) | at(Math.floor(k / 3), n - 11 + (k % 3)); b = (b << 1) | at(n - 11 + (k % 3), Math.floor(k / 3)); }
    assert.equal(a, VERSION[v], 'version bits, top right'); assert.equal(b, VERSION[v], 'version bits, bottom left');
  }
  // which modules carry data
  const isFn = (r, c) => (r < 9 && c < 9) || (r < 9 && c >= n - 8) || (r >= n - 8 && c < 9) || r === 6 || c === 6
    || centres.some(([ar, ac]) => Math.abs(r - ar) <= 2 && Math.abs(c - ac) <= 2)
    || (v >= 7 && ((r < 6 && c >= n - 11 && c < n - 8) || (c < 6 && r >= n - 11 && r < n - 8)));
  const groups = SPEC_M[v];
  const total = groups.reduce((s, [b, t]) => s + b * t, 0);
  const bits = [];
  for (let right = n - 1; right > 0; right -= 2) {
    if (right === 6) right--; // the timing column is skipped
    const pair = (n - 1 - (right > 6 ? right : right + 1)) / 2; // 0 for the rightmost column pair, counting left
    for (let k = 0; k < n; k++) {
      const r = pair % 2 === 0 ? n - 1 - k : k; // the rightmost pair is read upwards, then the direction alternates
      for (const c of [right, right - 1]) if (!isFn(r, c)) bits.push(at(r, c) ^ (MASK[mask](r, c) ? 1 : 0));
    }
  }
  assert.equal(bits.length, total * 8 + REMAINDER[v], 'data modules = codewords x 8 + remainder bits');
  const codewords = [];
  for (let k = 0; k < total * 8; k += 8) codewords.push(bits.slice(k, k + 8).reduce((x, y) => (x << 1) | y, 0));
  // de-interleave: data codewords column by column across blocks, then the error correction the same way
  const blocks = groups.flatMap(([b, t, d]) => Array.from({ length: b }, () => ({ t, d, data: [], ec: [] })));
  let p = 0;
  const longest = Math.max(...blocks.map((x) => x.d));
  for (let k = 0; k < longest; k++) for (const x of blocks) if (k < x.d) x.data.push(codewords[p++]);
  const ecLen = blocks[0].t - blocks[0].d;
  for (let k = 0; k < ecLen; k++) for (const x of blocks) x.ec.push(codewords[p++]);
  for (const x of blocks) { // every syndrome S_i = c(a^i), i < ecLen, is zero for a valid codeword
    const c = [...x.data, ...x.ec];
    for (let i = 0; i < ecLen; i++) {
      let s = 0;
      for (const byte of c) s = mul(s, EXP[i]) ^ byte;
      assert.equal(s, 0, `syndrome ${i}`);
    }
  }
  const data = blocks.flatMap((x) => x.data);
  const stream = data.flatMap((byte) => Array.from({ length: 8 }, (_, k) => (byte >> (7 - k)) & 1));
  let q = 0;
  const take = (len) => { let x = 0; for (let k = 0; k < len; k++) x = (x << 1) | stream[q++]; return x; };
  assert.equal(take(4), 0b0100, 'byte mode');
  const count = take(v < 10 ? 8 : 16);
  const bytes = Array.from({ length: count }, () => take(8));
  const rest = stream.length - q;
  assert.equal(take(Math.min(4, rest)), 0, 'terminator');
  while (q % 8) assert.equal(stream[q++], 0, 'zero bits to the byte boundary');
  for (let k = 0; q < stream.length; k++) assert.equal(take(8), k % 2 ? 0x11 : 0xec, 'pad codewords alternate EC 11');
  return { version: v, mask, bytes };
}

test('qr: Reed-Solomon matches the worked example (HELLO WORLD, 1-M) and the published generator', () => {
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(rsRemainder(data, rsGenerator(10)), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  // generator for 10 codewords: x^10 + a^251 x^9 + a^67 x^8 + a^46 x^7 + a^61 x^6 + a^118 x^5 + a^70 x^4 + a^64 x^3 + a^94 x^2 + a^32 x + a^45
  assert.deepEqual(rsGenerator(10), [251, 67, 46, 61, 118, 70, 64, 94, 32, 45].map((e) => EXP[e]));
});

test('qr: format and version bits match the standard\'s tables', () => {
  FORMAT_M.forEach((bits, mask) => assert.equal(formatBits(mask).toString(2).padStart(15, '0'), bits, `mask ${mask}`));
  for (const v of [7, 8, 9, 10]) assert.equal(versionBits(v), VERSION[v], `version ${v}`);
});

test('qr: byte capacity at level M for versions 1-10', () => {
  assert.deepEqual(Array.from({ length: MAX_VERSION }, (_, i) => capacity(i + 1)), [14, 26, 42, 62, 84, 106, 122, 152, 180, 213]);
});

test('qr: the penalty rules on a blank symbol, worked by hand', () => {
  // 21x21 all light: rule 1 gives 3 + 16 for each of 42 lines, rule 2 gives 3 for each of 400 2x2 blocks,
  // no finder-like pattern, and rule 4 gives 10 x 9 for 0% dark.
  const blank = Array.from({ length: 21 }, () => new Array(21).fill(false));
  assert.equal(penalty(blank), 42 * 19 + 400 * 3 + 90);
});

const enc = (s) => [...new TextEncoder().encode(s)];

test('qr: every version 1-10 and every mask reads back to the same bytes', () => {
  for (let v = 1; v <= 10; v++) {
    for (const len of [capacity(v), capacity(v) - 1]) {
      const text = 'upi://pay?pa=shreeganesh%40upi&pn=Shree%20Ganesh%20Kirana&am=1240.50&cu=INR&tn=BolKhata%20udhaar'.repeat(3).slice(0, len);
      const fit = len > (v > 1 ? capacity(v - 1) : 0);
      for (let mask = 0; mask < 8; mask++) {
        const q = qrCode(text, { mask, minVersion: v });
        assert.equal(q.version, v); assert.equal(q.size, 17 + 4 * v); assert.equal(q.mask, mask);
        const got = read(q.modules);
        assert.equal(got.mask, mask); assert.deepEqual(got.bytes, enc(text), `v${v} mask ${mask}`);
      }
      if (fit) assert.equal(qrCode(text).version, v, `${len} bytes take version ${v}`);
    }
  }
});

test('qr: UTF-8 text (a Devanagari payee) and the automatic mask', () => {
  for (const text of ['upi://pay?pa=ramesh@oksbi&pn=श्री गणेश किराना&am=95.00', 'A', '', 'ঝ'.repeat(70)]) {
    const q = qrCode(text);
    const got = read(q.modules);
    assert.deepEqual(got.bytes, enc(text), text);
    assert.ok(q.mask >= 0 && q.mask < 8);
    // the chosen mask has the lowest penalty of the eight
    const scores = Array.from({ length: 8 }, (_, k) => penalty(qrCode(text, { mask: k, minVersion: q.version }).modules));
    assert.equal(scores[q.mask], Math.min(...scores), text);
    assert.equal(scores.indexOf(Math.min(...scores)), q.mask, 'ties go to the lower mask');
  }
});

test('qr: too long for version 10 is a RangeError, not a broken code', () => {
  assert.throws(() => qrCode('x'.repeat(214)), RangeError);
  assert.equal(qrCode('x'.repeat(213)).version, 10);
  assert.throws(() => qrCode('x'.repeat(30), { maxVersion: 2 }), RangeError);
});

test('qr: the SVG is one path on a light square with a 4-module quiet zone', () => {
  const q = qrCode('upi://pay?pa=a@b');
  const svg = qrSVG(q, { dark: '#1a120d', light: '#fffcf7', label: 'QR "code" <x>', id: 'payQr' });
  const n = q.size + 8;
  assert.match(svg, new RegExp(`^<svg xmlns="http://www.w3.org/2000/svg" id="payQr" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR &quot;code&quot; &lt;x&gt;">`));
  assert.match(svg, new RegExp(`<rect width="${n}" height="${n}" fill="#fffcf7"/><path fill="#1a120d" d="M4 4h7v1h-7z`), 'top-left finder starts at the quiet zone');
  assert.equal((svg.match(/<path/g) || []).length, 1);
  // the path covers exactly the dark modules
  let dark = 0;
  for (const m of svg.matchAll(/h(\d+)v1h-\1z/g)) dark += Number(m[1]);
  assert.equal(dark, q.modules.flat().filter(Boolean).length);
  assert.match(qrSVG(q), /aria-hidden="true"/);
});
