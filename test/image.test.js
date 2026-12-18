// The Fly image copies files one by one. A page the server routes to, or a file that page links, must be in that list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function imageOf(dockerfile) {
  const files = new Set();
  const dirs = [];
  for (const raw of dockerfile.split('\n')) {
    const line = raw.trim();
    if (!line.startsWith('COPY ')) continue;
    const parts = line.slice(5).trim().split(/\s+/);
    const dest = parts.pop();
    const sources = parts;
    if (sources.length === 1 && dest !== './' && dest !== '.' && !dest.endsWith('/')) {
      dirs.push(dest.replace(/^\.\//, '').replace(/\/$/, ''));
      continue;
    }
    const dir = dest.replace(/^\.\//, '').replace(/\/$/, '');
    for (const src of sources) files.add(dir ? `${dir}/${src.split('/').pop()}` : src.split('/').pop());
  }
  const has = (rel) => files.has(rel) || dirs.some((d) => rel === d || rel.startsWith(`${d}/`));
  return { has };
}

function linked(page, html) {
  const dir = path.posix.dirname(page);
  return [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map((m) => m[1])
    .filter((r) => r && !r.startsWith('http') && !r.startsWith('#') && !r.startsWith('data:') && !r.startsWith('//'))
    .map((r) => {
      const rel = r.startsWith('/') ? r.slice(1) : path.posix.normalize(path.posix.join(dir === '.' ? '' : dir, r.split('?')[0]));
      return rel.replace(/^\.\//, '');
    })
    .filter((rel) => path.posix.extname(rel)); // /app and /deck/ are routes, not files in the image
}

test('every page the server routes to is copied into the image', () => {
  const docker = readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
  const server = readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const image = imageOf(docker);
  const at = server.lastIndexOf('const page =');
  const route = server.slice(at, at + 600);
  const pages = [...route.matchAll(/'([^']+\.html)'/g)].map((m) => m[1]);
  assert.ok(pages.includes('studio.html'), 'the voice surface route should name studio.html');
  const need = new Set(pages);
  for (const page of pages) {
    const html = readFileSync(path.join(ROOT, page), 'utf8');
    for (const ref of linked(page, html)) need.add(ref);
  }
  const missing = [...need].filter((rel) => !image.has(rel));
  assert.deepEqual(missing, [], `Dockerfile does not copy ${missing.join(', ')}`);
});
