#!/usr/bin/env node
// Makes the iOS app icon from the web app's icon, so both stay the same picture.
//   node ios/scripts/make-icon.mjs [src.png] [out.png]
// Defaults: icons/icon-512.png -> ios/BolKhata/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png
// iOS wants one 1024x1024 opaque PNG (the system draws the rounded mask). This scales the source up with
// bilinear filtering and flattens transparent corners onto the icon's own edge colour. No dependencies.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.resolve(process.argv[2] || path.join(ROOT, 'icons', 'icon-512.png'));
const OUT = path.resolve(process.argv[3] || path.join(ROOT, 'ios', 'BolKhata', 'Resources', 'Assets.xcassets', 'AppIcon.appiconset', 'AppIcon-1024.png'));
const SIZE = 1024;

function fail(m) { console.error(`make-icon: ${m}`); process.exit(1); }

function decode(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) fail('not a PNG');
  let off = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), kind = buf.toString('ascii', off + 4, off + 8), data = buf.subarray(off + 8, off + 8 + len);
    if (kind === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; interlace = data[12]; }
    else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'IEND') break;
    off += 12 + len;
  }
  if (depth !== 8 || ![2, 6].includes(type) || interlace) fail(`unsupported PNG (depth ${depth}, colour type ${type}, interlace ${interlace}); use 8-bit RGB or RGBA`);
  const bpp = type === 6 ? 4 : 3, stride = w * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? line[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      line[x] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      px[i] = line[x * bpp]; px[i + 1] = line[x * bpp + 1]; px[i + 2] = line[x * bpp + 2]; px[i + 3] = bpp === 4 ? line[x * bpp + 3] : 255;
    }
    prev = line;
  }
  return { w, h, px };
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (b) => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(kind, data) {
  const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(kind, 4, 'ascii');
  const tail = Buffer.alloc(4); tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}
function encodeRGB(w, h, rgb) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const { w, h, px } = decode(fs.readFileSync(SRC));
// Background: the first opaque pixel walking down the middle column from the top edge.
let bg = [0, 0, 0];
for (let y = 0; y < h; y++) { const i = (y * w + (w >> 1)) * 4; if (px[i + 3] > 250) { bg = [px[i], px[i + 1], px[i + 2]]; break; } }
const at = (x, y, c) => px[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4 + c];
const out = Buffer.alloc(SIZE * SIZE * 3);
for (let y = 0; y < SIZE; y++) {
  const sy = ((y + 0.5) * h) / SIZE - 0.5, y0 = Math.floor(sy), fy = sy - y0;
  for (let x = 0; x < SIZE; x++) {
    const sx = ((x + 0.5) * w) / SIZE - 0.5, x0 = Math.floor(sx), fx = sx - x0;
    const sample = (c) => (at(x0, y0, c) * (1 - fx) + at(x0 + 1, y0, c) * fx) * (1 - fy) + (at(x0, y0 + 1, c) * (1 - fx) + at(x0 + 1, y0 + 1, c) * fx) * fy;
    // premultiplied interpolation so transparent edges don't bleed dark fringes
    const a = sample(3) / 255;
    for (let c = 0; c < 3; c++) {
      const pm = ((at(x0, y0, c) * at(x0, y0, 3) * (1 - fx) + at(x0 + 1, y0, c) * at(x0 + 1, y0, 3) * fx) * (1 - fy)
        + (at(x0, y0 + 1, c) * at(x0, y0 + 1, 3) * (1 - fx) + at(x0 + 1, y0 + 1, c) * at(x0 + 1, y0 + 1, 3) * fx) * fy) / 255;
      out[(y * SIZE + x) * 3 + c] = Math.round(Math.min(255, pm + bg[c] * (1 - a)));
    }
  }
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, encodeRGB(SIZE, SIZE, out));
console.log(`make-icon: ${path.relative(ROOT, SRC)} (${w}x${h}) -> ${path.relative(ROOT, OUT)} (${SIZE}x${SIZE}, opaque, edge colour rgb(${bg.join(',')}))`);
