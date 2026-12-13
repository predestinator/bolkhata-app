import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDevLog, cleanBatch, cleanEvent, LOG_CAPS } from '../devlog.js';

const req = (method, { body, auth } = {}) => {
  const listeners = {};
  const r = { method, headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
    on(ev, fn) { listeners[ev] = fn; return r; } };
  setImmediate(() => { if (body !== undefined) listeners.data?.(Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))); listeners.end?.(); });
  return r;
};
const url = (q = '') => new URL('http://x/api/log' + q);
const gh = (login) => async () => ({ ok: true, status: 200, json: async () => ({ login }) });
const batch = (n = 2, level = 'info') => ({ installId: 'inst-0001', sessionId: 'sess-1', build: '42', device: 'iPhone15,4',
  events: Array.from({ length: n }, (_, i) => ({ t: 1e12 + i, seq: i, level, evt: 'stream.final', data: { text: 'हाँ' } })) });

test('post stores events; a reader in LOG_READERS gets them back with a cursor', async () => {
  const lines = [];
  const d = createDevLog({ readers: ['Predestinator'], githubFetch: gh('predestinator'), out: (l) => lines.push(l) });
  assert.equal((await d.handle(req('POST', { body: batch(3) }), url())).status, 204);
  const r = await d.handle(req('GET', { auth: 'tok' }), url());
  assert.equal(r.status, 200);
  const j = JSON.parse(r.body);
  assert.equal(j.events.length, 3); assert.equal(j.events[0].data.text, 'हाँ'); assert.equal(j.next, 3);
  assert.equal(j.installs[0].installId, 'inst-0001'); assert.equal(j.installs[0].count, 3);
  const again = JSON.parse((await d.handle(req('GET', { auth: 'tok' }), url('?since=3'))).body);
  assert.equal(again.events.length, 0);
  assert.equal(lines.length, 0, 'info events are not printed');
});

test('error events print one JSON line; level filter', async () => {
  const lines = [];
  const d = createDevLog({ readers: ['predestinator'], githubFetch: gh('predestinator'), out: (l) => lines.push(l) });
  await d.handle(req('POST', { body: batch(1, 'error') }), url());
  await d.handle(req('POST', { body: batch(2, 'debug') }), url());
  assert.equal(lines.length, 1); assert.equal(JSON.parse(lines[0]).devlog, 'error');
  const j = JSON.parse((await d.handle(req('GET', { auth: 't' }), url('?level=warn'))).body);
  assert.equal(j.events.length, 1);
});

test('reading needs a token of a listed login; empty readers turn reading off', async () => {
  const d = createDevLog({ readers: ['predestinator'], githubFetch: gh('someone') });
  assert.equal((await d.handle(req('GET'), url())).status, 401);
  assert.equal((await d.handle(req('GET', { auth: 't' }), url())).status, 403);
  const off = createDevLog({ readers: [], githubFetch: gh('predestinator') });
  assert.equal((await off.handle(req('GET', { auth: 't' }), url())).status, 403);
  const down = createDevLog({ readers: ['predestinator'], githubFetch: async () => { throw new Error('net'); } });
  assert.equal((await down.handle(req('GET', { auth: 't' }), url())).status, 502);
});

test('bad batches are refused; oversized data is replaced by a note', async () => {
  assert.ok(cleanBatch({}).error);
  assert.ok(cleanBatch({ ...batch(), installId: 'x' }).error);
  assert.ok(cleanBatch({ ...batch(), events: [] }).error);
  assert.ok(cleanBatch({ ...batch(LOG_CAPS.events + 1) }).error);
  assert.equal(cleanEvent({ t: 1, seq: 0, evt: 'bad evt!' }), null);
  const big = cleanEvent({ t: 1, seq: 0, evt: 'x', data: { s: 'a'.repeat(LOG_CAPS.eventBytes + 10) } });
  assert.equal(big.data.truncated, true);
  const d = createDevLog({ readers: [] });
  assert.equal((await d.handle(req('POST', { body: '{' }), url())).status, 400);
  assert.equal((await d.handle(req('POST', { body: 'x'.repeat(LOG_CAPS.bodyBytes + 1) }), url())).status, 413);
});

test('posts are rate-limited per IP', async () => {
  const d = createDevLog({ readers: [], postLimit: 1 });
  assert.equal((await d.handle(req('POST', { body: batch() }), url(), { ip: 'a' })).status, 204);
  const r = await d.handle(req('POST', { body: batch() }), url(), { ip: 'a' });
  assert.equal(r.status, 429); assert.ok(r.headers['Retry-After']);
});
