// Wispr Flow: client-token minting on the server (the key never reaches the browser) and token caching in the client.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer } from '../server.js';
import { wisprToken, _resetToken, WISPR_CLIENT, WISPR_REST } from '../src/stt.js';

const listen = (s) => new Promise((r) => s.listen(0, () => r(`http://localhost:${s.address().port}`)));

test('server mints a short-lived client token with the server key, rate-limits, and never leaks the key', async () => {
  const seen = [];
  const up = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    seen.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b || '{}') });
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ access_token: 'jwt-abc', expires_in: 1800 }));
  });
  const upBase = await listen(up);
  const srv = createServer({ quiet: true, key: 'fl-secret', tokenUrl: `${upBase}/api/v1/dash/generate_access_token`, tokenLimit: 2 });
  const base = await listen(srv);
  try {
    const mint = () => fetch(base + '/api/wispr-token', { method: 'POST' });
    const r = await mint();
    assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
    const j = await r.json(); assert.deepEqual(j, { access_token: 'jwt-abc', expires_in: 1800 });
    assert.equal(seen[0].url, '/api/v1/dash/generate_access_token'); assert.equal(seen[0].auth, 'Bearer fl-secret');
    assert.match(seen[0].body.client_id, /^bolkhata-/); assert.equal(seen[0].body.duration_secs, 3600);
    assert.equal((await mint()).status, 200);
    assert.equal((await mint()).status, 429, 'third mint in 10 minutes from one client is refused');
    assert.equal((await fetch(base + '/api/wispr-token')).status, 405);
    const cfg = await (await fetch(base + '/api/config')).json(); assert.equal(cfg.wispr, true);
    assert.doesNotMatch(JSON.stringify(cfg), /fl-secret/);
  } finally { srv.close(); up.close(); }
  const keyless = createServer({ quiet: true, key: '' }); const kb = await listen(keyless);
  try { assert.equal((await fetch(kb + '/api/wispr-token', { method: 'POST' })).status, 503); } finally { keyless.close(); }
});

test('client caches the token until a minute before expiry, and survives failures', async () => {
  _resetToken();
  let calls = 0;
  const ok = async () => { calls++; return { ok: true, json: async () => ({ access_token: 't' + calls, expires_in: 600 }) }; };
  assert.equal(await wisprToken(ok, 0), 't1');
  assert.equal(await wisprToken(ok, 500_000), 't1', 'still valid');
  assert.equal(await wisprToken(ok, 545_000), 't2', 'renewed inside the last minute');
  _resetToken();
  assert.equal(await wisprToken(async () => ({ ok: false }), 0), null);
  assert.equal(await wisprToken(async () => { throw new Error('offline'); }, 0), null);
  assert.equal(WISPR_CLIENT, 'https://platform-api.wisprflow.ai/api/v1/dash/client_api');
  assert.equal(WISPR_REST, 'https://platform-api.wisprflow.ai/api/v1/dash/api');
});
