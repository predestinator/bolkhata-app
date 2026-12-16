// Server headers and caching, backup validation, and the pitch demo script. No browser, no network beyond localhost.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server.js';

let srv, base;
before(async () => { srv = createServer({ quiet: true }); await new Promise((r) => srv.listen(0, r)); base = `http://localhost:${srv.address().port}`; });
after(() => srv.close());

test('static files: strict headers, ETag and 304, HEAD, no directory escape', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'.*connect-src 'self' data: https:\/\/platform-api\.wisprflow\.ai/);
  assert.match(r.headers.get('permissions-policy'), /microphone=\(self\), camera=\(self\)/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(r.headers.get('x-request-id'));
  const tag = r.headers.get('etag'); assert.match(tag, /^"[\w-]{20}"$/);
  assert.equal((await fetch(base + '/', { headers: { 'If-None-Match': tag } })).status, 304);
  const h = await fetch(base + '/styles.css', { method: 'HEAD' });
  assert.equal(h.status, 200); assert.equal(await h.text(), ''); assert.match(h.headers.get('cache-control'), /max-age/);
  assert.equal((await fetch(base + '/src/deal.js')).status, 200);
  for (const p of ['/server.js', '/package.json', '/src/../server.js', '/%2e%2e/server.js', '/.env']) assert.equal((await fetch(base + p)).status, 404, p);
  assert.equal((await fetch(base + '/', { method: 'POST' })).status, 405);
});

test('API: health, config, and the speech proxy refuses cleanly without a key', async () => {
  assert.equal(await (await fetch(base + '/healthz')).text(), 'ok');
  assert.deepEqual(await (await fetch(base + '/api/config')).json(), { server: true, wispr: false, ai: false, gemini: false, tts: false, whatsapp: false, stream: false, hold: false, cards: true });
  assert.equal((await fetch(base + '/api/stt')).status, 405);
  const r = await fetch(base + '/api/stt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 503); assert.deepEqual(await r.json(), { detail: 'key not set' });
});

test('speech proxy: forwards to Wispr with the server key, never echoes it, maps upstream failures', async () => {
  const upstream = createUpstream();
  await new Promise((r) => upstream.listen(0, r));
  const keyed = createServer({ quiet: true, key: 'sk-test', wisprUrl: `http://localhost:${upstream.address().port}/api` });
  await new Promise((r) => keyed.listen(0, r));
  const url = `http://localhost:${keyed.address().port}/api/stt`;
  try {
    const ok = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ audio: 'AAA', language: ['hi'] }) });
    assert.equal(ok.status, 200); assert.deepEqual(await ok.json(), { text: 'रमेश को 200 उधार', detected_language: 'hi' });
    assert.equal(upstream.seen.auth, 'Bearer sk-test'); assert.equal(upstream.seen.body.audio, 'AAA');
    assert.equal((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' })).status, 415);
    upstream.fail = true;
    const bad = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(bad.status, 502); assert.doesNotMatch(await bad.text(), /sk-test/);
  } finally { keyed.close(); upstream.close(); }
});

import http from 'node:http';
function createUpstream() {
  const s = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    s.seen = { auth: req.headers.authorization, body: JSON.parse(body || '{}') };
    if (s.fail) { res.writeHead(500, { 'Content-Type': 'application/json' }); return res.end('{"detail":"upstream broke"}'); }
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ text: 'रमेश को 200 उधार', detected_language: 'hi' }));
  });
  return s;
}

// ---------- backups ----------
const { parseBackup } = await import('../src/store.js');
const K = await import('../src/ledger.js');

test('backup: a real export restores; anything else is refused with a reason', () => {
  const st = K.freshState();
  const { state, photos } = parseBackup({ ...JSON.parse(JSON.stringify(st)), photos: { c1: 'data:image/webp;base64,AAAA', zz: 'data:image/webp;base64,AAAA', c2: 'javascript:alert(1)' } });
  assert.equal(state.customers.length, 7); assert.equal(state.entries.length, st.entries.length);
  assert.deepEqual(Object.keys(photos), ['c1'], 'photos only for known customers, only image data URLs');
  assert.equal(state.settings.touchSpeak, true, 'missing settings get defaults');
  const bad = (o, re) => assert.throws(() => parseBackup(o), re);
  bad({ hello: 1 }, /not a BolKhata backup/);
  bad({ customers: [{ id: 'a', no: 1, name: 'A' }, { id: 'b', no: 1, name: 'B' }], entries: [] }, /bad number/);
  bad({ customers: [{ id: 'a', no: 1000, name: 'A' }], entries: [] }, /bad number/);
  bad({ customers: [{ id: 'a', no: 1, name: ' ' }], entries: [] }, /no name/);
  bad({ customers: [{ id: 'a', no: 1, name: 'A' }], entries: [{ id: 'e', customerId: 'x', type: 'credit', amount: 5, at: '2026-01-01' }] }, /unknown customer/);
  bad({ customers: [{ id: 'a', no: 1, name: 'A' }], entries: [{ id: 'e', customerId: 'a', type: 'gift', amount: 5, at: '2026-01-01' }] }, /bad type/);
  bad({ customers: [{ id: 'a', no: 1, name: 'A' }], entries: [{ id: 'e', customerId: 'a', type: 'credit', amount: -5, at: '2026-01-01' }] }, /bad amount/);
  bad({ customers: [{ id: 'a', no: 1, name: 'A' }], entries: [{ id: 'e', customerId: 'a', type: 'credit', amount: 5, at: 'soon' }] }, /bad date/);
});

// ---------- pitch demo ----------
test('every line of the demo, in every language, does what the demo expects', async () => {
  const { interpret } = await import('../src/commands.js');
  const src = (await import('node:fs')).readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const DEMO = Function(`return ${src.slice(src.indexOf('export const DEMO = ') + 20, src.indexOf('};', src.indexOf('export const DEMO = ')) + 1)}`)();
  const want = ['entry', 'confirm', 'entry', 'confirm', 'register', 'confirm', 'entry', 'confirm', 'dues', 'remind'];
  const C = [...K.SEED_CUSTOMERS, { id: 'cs', no: 8, name: 'Suresh Pawar', nameDev: 'सुरेश पवार' }];
  for (const lang of ['hi', 'mr', 'en']) DEMO[lang].forEach((line, i) => {
    const r = interpret(line, C, { uiLang: lang });
    assert.equal(r.intent, want[i], `${lang}: ${line}`);
    if (r.intent === 'entry') assert.ok(r.customer && r.amount > 0, `${lang}: ${line} has who and how much`);
  });
  assert.equal(interpret(DEMO.hi[2], C).type, 'payment'); assert.equal(interpret(DEMO.mr[2], C, { uiLang: 'mr' }).type, 'payment');
});
