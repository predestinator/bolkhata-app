// WhatsApp Cloud API on the server against a local fake of graph.facebook.com: POST /api/whatsapp/send (the exact Graph
// request, validation, limits, the daily cap, idempotency, Meta's errors), the webhook (verification, signatures,
// delivery statuses, STOP opt-outs), /api/config, and that no phone number, parameter, wamid or secret reaches a log
// line. Then the browser helper src/whatsapp.js: its template bodies against the server table and docs/OPS.md, the
// messages it builds, and sendTemplate against the real server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer, cleanWhatsApp, e164, graphMessage, isStopWord, secondsToIstMidnight, WA_TEMPLATES, WA_LANGS, WA_CAPS } from '../server.js';
import * as WA from '../src/whatsapp.js';
import * as K from '../src/ledger.js';

const TOKEN = 'EAAG-WA-TOKEN-SECRET-5521', PHONE_ID = '555000111222333', SECRET = 'app-secret-WA-7781', VERIFY = 'verify-WA-tok-3390';
const PHONE = '919876543210', LOCAL = '9876543210';
const B64_PHONE = Buffer.from(PHONE).toString('base64'); // how a wamid carries the number
const P = {
  order_confirmation: ['Ramesh Patil', 'Shree Ganesh Kirana (98765 00000)', '2 Masala Dosa, 1 Chai', '₹140'],
  bill_receipt: ['Ramesh Patil', 'Shree Ganesh Kirana (98765 00000)', '₹120 credit (2 kg rice), 12 December', '₹1,250'],
  payment_reminder: ['रमेश पाटील', 'Shree Ganesh Kirana (98765 00000)', '₹1,250', 'UPI से shreeganesh@upi पर'],
};
const WORDS = [...new Set(Object.values(P).flat())];
const T0 = Date.parse('2026-12-12T10:00:00Z');
const listen = (s) => new Promise((r) => s.listen(0, () => r(`http://localhost:${s.address().port}`)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sign = (b, secret = SECRET) => 'sha256=' + crypto.createHmac('sha256', secret).update(b).digest('hex');
const wamidFor = (to) => 'wamid.' + Buffer.concat([Buffer.from([0x1c, 0x18, to.length]), Buffer.from(to), Buffer.from([0x15, 2, 0, 0x11, 0x18, 0x12]), crypto.randomBytes(9)]).toString('base64');
const hookBody = ({ statuses = [], messages = [] } = {}) => ({ object: 'whatsapp_business_account', entry: [{ id: 'WABA', changes: [{ field: 'messages',
  value: { messaging_product: 'whatsapp', metadata: { phone_number_id: PHONE_ID }, contacts: messages.map((m) => ({ wa_id: m.from })), messages, statuses } }] }] });
const said = (from, body) => ({ from, id: 'wamid.in' + crypto.randomBytes(6).toString('hex'), timestamp: '1765530000', type: 'text', text: { body } });
const status = (id, s, ts = 1765530000, extra = {}) => ({ id, status: s, timestamp: String(ts), recipient_id: PHONE, ...extra });

function fakeGraph() {
  const s = http.createServer(async (req, res) => {
    const parts = []; for await (const c of req) parts.push(c);
    const call = { method: req.method, url: req.url, auth: req.headers.authorization, type: req.headers['content-type'], body: JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') };
    s.calls.push(call);
    await sleep(s.delay);
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (s.fail) return json(s.fail.status, { error: { message: `(#${s.fail.code}) Recipient phone number ${call.body.to} not in allowed list`, type: 'OAuthException', code: s.fail.code, error_subcode: 2494010, fbtrace_id: 'AxYz' } });
    const id = wamidFor(call.body.to); s.ids.push(id);
    json(200, { messaging_product: 'whatsapp', contacts: [{ input: call.body.to, wa_id: call.body.to }], messages: [{ id, message_status: 'accepted' }] });
  });
  return Object.assign(s, { calls: [], ids: [], delay: 5, fail: null });
}

async function rig(opts = {}) {
  const up = fakeGraph(), upBase = await listen(up);
  const lines = [], bodies = [];
  const clock = { t: opts.at ?? T0 };
  const srv = createServer({ key: '', sarvamKey: '', geminiKey: '', waToken: TOKEN, waPhoneId: PHONE_ID, waVerifyToken: VERIFY, waAppSecret: SECRET,
    waGraphBase: upBase, waGraphVersion: '', waDailyCap: '', waOptOutFile: '', logger: (o) => lines.push(JSON.stringify(o)), now: () => clock.t, ...opts });
  const base = await listen(srv);
  const keepBody = async (res) => { bodies.push(await res.clone().text()); return res; };
  const send = (body, headers = {}) => fetch(base + '/api/whatsapp/send', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body) }).then(keepBody);
  const msg = (template = 'payment_reminder', over = {}) => ({ to: '98765 43210', template, lang: 'hi', params: P[template], ...over });
  const hook = (payload, { sig, raw } = {}) => {
    const b = raw ?? JSON.stringify(payload);
    return fetch(base + '/api/whatsapp/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(sig === null ? {} : { 'X-Hub-Signature-256': sig ?? sign(b) }) }, body: b });
  };
  const get = (p) => fetch(base + p).then(keepBody);
  /** No number, parameter, wamid or secret in any log line; no number or Meta message in any response. */
  const clean = () => {
    for (const l of lines) {
      for (const bad of [LOCAL, B64_PHONE, TOKEN, SECRET, VERIFY, ...WORDS, ...up.ids]) assert.ok(!l.includes(bad), `log line has "${bad}": ${l}`);
    }
    for (const b of bodies) { assert.ok(!b.includes(LOCAL) || b.includes('wamid.'), `response has the number: ${b}`); assert.doesNotMatch(b, /allowed list|OAuthException|fbtrace/); }
  };
  return { up, srv, base, lines, send, msg, hook, get, clean, clock, logs: () => lines.map((l) => JSON.parse(l)), close: () => { srv.close(); up.close(); } };
}

// ---------- send ----------
test('send: the exact Graph request (template, language, params in order), a normalized number, the wamid back', async () => {
  const r = await rig();
  try {
    const res = await r.send(r.msg());
    assert.equal(res.status, 200); assert.equal(res.headers.get('cache-control'), 'no-store');
    const j = await res.json();
    assert.equal(j.ok, true); assert.equal(j.id, r.up.ids[0]);
    const c = r.up.calls[0];
    assert.equal(c.method, 'POST'); assert.equal(c.url, `/v23.0/${PHONE_ID}/messages`); assert.equal(c.auth, `Bearer ${TOKEN}`); assert.match(c.type, /^application\/json/);
    assert.deepEqual(c.body, { messaging_product: 'whatsapp', recipient_type: 'individual', to: PHONE, type: 'template',
      template: { name: 'payment_reminder', language: { code: 'hi' }, components: [{ type: 'body', parameters: P.payment_reminder.map((text) => ({ type: 'text', text })) }] } });
    for (const [to, lang, want, code] of [['+91 98765-43210', 'ta', PHONE, 'en'], ['09876543210', 'mr', PHONE, 'mr'], ['0091 (98765) 43210', 'en', PHONE, 'en'], ['+44 7911 123456', 'bn', '447911123456', 'en']]) {
      assert.equal((await r.send(r.msg('bill_receipt', { to, lang }))).status, 200, to);
      const b = r.up.calls.at(-1).body;
      assert.equal(b.to, want, to); assert.equal(b.template.language.code, code, `${lang}: other app languages get English`); assert.equal(b.template.name, 'bill_receipt');
    }
    const log = r.logs().find((l) => l.path === '/api/whatsapp/send' && l.status === 200);
    assert.equal(log.template, 'payment_reminder'); assert.equal(log.lang, 'hi'); assert.equal(log.params, 4); assert.equal(log.upstream, 200);
    assert.equal(typeof log.ms, 'number'); assert.equal(typeof log.upstreamMs, 'number'); assert.match(log.wamid, /^[\w-]{12}$/);
    r.clean();
  } finally { r.close(); }
  const v = await rig({ waGraphVersion: 'v24.0' });
  try { await v.send(v.msg()); assert.equal(v.up.calls[0].url, `/v24.0/${PHONE_ID}/messages`); } finally { v.close(); }
  const bad = await rig({ waGraphVersion: 'latest' });
  try { await bad.send(bad.msg()); assert.equal(bad.up.calls[0].url, `/v23.0/${PHONE_ID}/messages`, 'a malformed version falls back'); } finally { bad.close(); }
});

test('send: strict validation, 400 with the field named and nothing sent to Meta; 405, 415, 413, 503', async () => {
  const r = await rig();
  try {
    const four = P.bill_receipt;
    const cases = [
      [{ ...r.msg(), to: '12345' }, /to must be/], [{ ...r.msg(), to: '+0123456789012' }, /to must be/], [{ ...r.msg(), to: 'call me' }, /to must be/],
      [{ ...r.msg(), to: '1234567890123456' }, /to must be/], [{ ...r.msg(), to: 9876543210 }, /to must be/], [{ ...r.msg(), template: 'promo' }, /template must be one of/],
      [{ ...r.msg(), lang: 'xx' }, /unsupported lang/], [{ ...r.msg(), lang: undefined }, /unsupported lang/], [{ ...r.msg(), params: four.slice(0, 3) }, /takes 4 params/],
      [{ ...r.msg(), params: 'x' }, /takes 4 params/], [{ ...r.msg(), params: ['', ...four.slice(1)] }, /params\[0\] must be 1-300/],
      [{ ...r.msg(), params: [...four.slice(0, 3), '   '] }, /params\[3\] must be 1-300/], [{ ...r.msg(), params: ['x'.repeat(301), ...four.slice(1)] }, /params\[0\] must be 1-300/],
      [{ ...r.msg(), params: ['two\nlines', ...four.slice(1)] }, /newlines/], [{ ...r.msg(), params: [four[0], 'a\tb', four[2], four[3]] }, /params\[1\].*tabs/],
      [{ ...r.msg(), params: [four[0], four[1], 'line' + String.fromCharCode(0x2028) + 'sep', four[3]] }, /params\[2\].*newlines/],
      [{ ...r.msg(), params: [four[0], 'five     spaces', four[2], four[3]] }, /4 spaces/], [{ ...r.msg(), params: [four[0], 7, four[2], four[3]] }, /params\[1\] must be a string/],
      [{ ...r.msg(), params: ['x'.repeat(300), 'y'.repeat(300), 'z'.repeat(300), 'w'] }, /total at most 800/], [{ ...r.msg(), button: 'pay/123' }, /has no button/],
      [[1, 2], /JSON object/], ['not json', /bad JSON/],
    ];
    for (const [body, want] of cases) {
      const res = await r.send(body);
      assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
      const j = await res.json(); assert.equal(j.ok, false); assert.equal(j.error, 'bad input'); assert.match(j.detail, want);
    }
    assert.equal((await r.send(r.msg(), { 'Idempotency-Key': 'has space' })).status, 400);
    assert.equal((await r.send(r.msg(), { 'Idempotency-Key': 'k'.repeat(256) })).status, 400);
    assert.equal((await fetch(r.base + '/api/whatsapp/send')).status, 405);
    assert.equal((await fetch(r.base + '/api/whatsapp/send', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' })).status, 415);
    assert.equal((await r.send(JSON.stringify({ ...r.msg(), pad: 'x'.repeat(17000) }))).status, 413);
    assert.equal((await fetch(r.base + '/api/whatsapp/nope')).status, 404);
    assert.equal(r.up.calls.length, 0, 'nothing reached Meta');
    r.clean();
  } finally { r.close(); }
  for (const over of [{ waToken: '' }, { waPhoneId: '' }, { waPhoneId: 'not-digits' }]) {
    const n = await rig(over);
    try {
      const res = await n.send(n.msg());
      assert.equal(res.status, 503); assert.deepEqual(await res.json(), { ok: false, error: 'not-configured' });
      assert.equal((await (await fetch(n.base + '/api/config')).json()).whatsapp, false, JSON.stringify(over));
    } finally { n.close(); }
  }
});

test('send: a template approved with a URL button needs `button` and gets the button component', async () => {
  const r = await rig({ waTemplates: { ...WA_TEMPLATES, payment_reminder: { ...WA_TEMPLATES.payment_reminder, button: true } } });
  try {
    assert.equal((await r.send(r.msg('payment_reminder', { button: 'pay/abc-123?am=1250' }))).status, 200);
    assert.deepEqual(r.up.calls[0].body.template.components[1], { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: 'pay/abc-123?am=1250' }] });
    assert.equal(r.up.calls[0].body.template.components.length, 2);
    for (const button of [undefined, '', 'has space', 'x'.repeat(201)]) assert.equal((await r.send(r.msg('payment_reminder', { button }))).status, 400, String(button));
    assert.equal((await r.send(r.msg('bill_receipt'))).status, 200, 'the others have none');
    assert.equal(r.up.calls.at(-1).body.template.components.length, 1);
  } finally { r.close(); }
  assert.deepEqual(graphMessage({ to: PHONE, template: 'x', lang: 'en', params: ['a'] }).template.components, [{ type: 'body', parameters: [{ type: 'text', text: 'a' }] }]);
});

test('send: Meta errors become 502 with its code only, slow-downs 429, a timeout 504, an unreachable Graph 502', async () => {
  const r = await rig({ waTimeoutMs: 150 });
  try {
    r.up.fail = { status: 400, code: 131030 };
    let res = await r.send(r.msg());
    assert.equal(res.status, 502); assert.deepEqual(await res.json(), { ok: false, error: 'upstream', code: 131030 });
    const log = r.logs().find((l) => l.status === 502);
    assert.equal(log.upstream, 400); assert.equal(log.upstreamCode, 131030); assert.equal(log.upstreamSubcode, 2494010);
    for (const [st, code] of [[400, 130429], [400, 131056], [429, 4], [400, 80007]]) {
      r.up.fail = { status: st, code };
      res = await r.send(r.msg());
      assert.equal(res.status, 429, String(code)); assert.equal(res.headers.get('retry-after'), '60');
      assert.deepEqual(await res.json(), { ok: false, error: 'limit', scope: 'meta', code });
    }
    r.up.fail = null; r.up.delay = 400;
    res = await r.send(r.msg());
    assert.equal(res.status, 504); assert.deepEqual(await res.json(), { ok: false, error: 'upstream-timeout' });
    r.clean();
  } finally { r.close(); }
  const gone = await rig({ waGraphBase: 'http://127.0.0.1:9' });
  try {
    const res = await gone.send(gone.msg());
    assert.equal(res.status, 502); assert.deepEqual(await res.json(), { ok: false, error: 'upstream' });
    assert.ok(gone.logs().find((l) => l.status === 502).upstreamError);
  } finally { gone.close(); }
});

// ---------- limits ----------
test('limits: per client IP per 10 minutes, and a daily cap per server that resets at midnight in Asia/Kolkata', async () => {
  const r = await rig({ waLimit: 3 });
  try {
    for (let i = 0; i < 3; i++) assert.equal((await r.send(r.msg())).status, 200);
    const res = await r.send(r.msg());
    assert.equal(res.status, 429); assert.equal(res.headers.get('retry-after'), '600'); assert.deepEqual(await res.json(), { ok: false, error: 'limit', scope: 'ip' });
    assert.equal(r.up.calls.length, 3, 'the limited send never reached Meta');
    r.clock.t += 600001;
    assert.equal((await r.send(r.msg())).status, 200, 'a new window');
  } finally { r.close(); }
  const at = Date.parse('2026-12-12T18:00:00Z'); // 23:30 in India
  const d = await rig({ waDailyCap: 2, at });
  try {
    for (let i = 0; i < 2; i++) assert.equal((await d.send(d.msg())).status, 200);
    const res = await d.send(d.msg());
    assert.equal(res.status, 429); assert.equal(res.headers.get('retry-after'), '1800', 'until midnight IST');
    assert.deepEqual(await res.json(), { ok: false, error: 'limit', scope: 'daily' });
    assert.deepEqual((await (await d.get('/api/whatsapp/status')).json()).today, { sends: 2, cap: 2 });
    d.clock.t += 1800 * 1000;
    assert.equal((await d.send(d.msg())).status, 200, 'a new day in India');
    assert.equal(d.up.calls.length, 3);
  } finally { d.close(); }
  const off = await rig({ waDailyCap: '0' });
  try { assert.equal((await off.send(off.msg())).status, 429, 'a cap of 0 stops sending'); assert.equal(off.up.calls.length, 0); } finally { off.close(); }
  assert.equal(secondsToIstMidnight(Date.parse('2026-12-12T18:29:59Z')), 1);
  assert.equal(secondsToIstMidnight(Date.parse('2026-12-12T18:30:00Z')), 86400);
});

// ---------- idempotency ----------
test('idempotency: a repeat with the same key gets the first answer and sends nothing; another body is 422; 24 h; limits are not kept', async () => {
  const r = await rig({ waLimit: 4 });
  try {
    const first = await r.send(r.msg(), { 'Idempotency-Key': 'k-1' });
    const again = await r.send(r.msg(), { 'Idempotency-Key': 'k-1' });
    assert.equal(again.status, 200); assert.equal(again.headers.get('idempotent-replayed'), 'true'); assert.equal(first.headers.get('idempotent-replayed'), null);
    assert.deepEqual(await again.json(), await first.json());
    assert.equal(r.up.calls.length, 1);
    const other = await r.send(r.msg('payment_reminder', { lang: 'en' }), { 'Idempotency-Key': 'k-1' });
    assert.equal(other.status, 422); assert.deepEqual(await other.json(), { ok: false, error: 'idempotency-key-reused' });
    r.up.delay = 120;
    const [a, b] = await Promise.all([r.send(r.msg(), { 'Idempotency-Key': 'k-2' }), r.send(r.msg(), { 'Idempotency-Key': 'k-2' })]);
    assert.deepEqual(await a.json(), await b.json(), 'two at once: one send, one answer');
    assert.equal(r.up.calls.length, 2);
    r.up.delay = 5;
    r.up.fail = { status: 400, code: 132001 };
    assert.equal((await r.send(r.msg(), { 'Idempotency-Key': 'k-3' })).status, 502);
    r.up.fail = null;
    const kept = await r.send(r.msg(), { 'Idempotency-Key': 'k-3' });
    assert.equal(kept.status, 502, 'once Meta was asked, the answer stands'); assert.equal(kept.headers.get('idempotent-replayed'), 'true');
    assert.equal(r.up.calls.length, 3);
    assert.equal((await r.send(r.msg(), { 'Idempotency-Key': 'k-4' })).status, 200); // 4th send from this IP
    assert.equal((await r.send(r.msg(), { 'Idempotency-Key': 'k-5' })).status, 429);
    r.clock.t += 600001;
    assert.equal((await r.send(r.msg(), { 'Idempotency-Key': 'k-5' })).status, 200, 'a refused send is not kept: the same key works later');
    r.clock.t += 86400001;
    const later = await r.send(r.msg(), { 'Idempotency-Key': 'k-1' });
    assert.equal(later.status, 200); assert.equal(later.headers.get('idempotent-replayed'), null, 'after 24 h the key is new');
    assert.equal(r.up.calls.length, 6);
    assert.ok(r.logs().some((l) => l.idem === 'replay'));
    r.clean();
  } finally { r.close(); }
});

// ---------- webhook ----------
test('webhook GET: Meta verification echoes the challenge only with the right token', async () => {
  const r = await rig();
  try {
    const q = (o) => r.base + '/api/whatsapp/webhook?' + new URLSearchParams(o);
    const ok = await fetch(q({ 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY, 'hub.challenge': '1158201444' }));
    assert.equal(ok.status, 200); assert.match(ok.headers.get('content-type'), /^text\/plain/); assert.equal(await ok.text(), '1158201444');
    for (const o of [{ 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': '1' }, { 'hub.mode': 'unsubscribe', 'hub.verify_token': VERIFY, 'hub.challenge': '1' },
      { 'hub.mode': 'subscribe', 'hub.challenge': '1' }, { 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY }, { 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY, 'hub.challenge': '<b> x' }]) {
      assert.equal((await fetch(q(o))).status, 403, JSON.stringify(o));
    }
    assert.deepEqual(r.logs().filter((l) => l.path === '/api/whatsapp/webhook').map((l) => l.verified), [true, false, false, false, false, false]);
    assert.equal((await fetch(r.base + '/api/whatsapp/webhook', { method: 'PUT' })).status, 405);
    r.clean();
  } finally { r.close(); }
  const none = await rig({ waVerifyToken: '' });
  try { assert.equal((await fetch(none.base + '/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=&hub.challenge=1')).status, 403); } finally { none.close(); }
});

test('webhook POST: X-Hub-Signature-256 over the raw body; 401 when wrong, 413 over 1 MB, 200 at once when right', async () => {
  const r = await rig();
  try {
    const body = JSON.stringify(hookBody());
    const ok = await r.hook(null, { raw: body });
    assert.equal(ok.status, 200); assert.equal(await ok.text(), 'ok');
    for (const sig of [sign(body, 'other-secret'), null, 'sha1=' + 'a'.repeat(40), 'sha256=zz', sign(body).toUpperCase().replace('SHA256', 'sha256').slice(0, -1)]) {
      assert.equal((await r.hook(null, { raw: body, sig })).status, 401, String(sig));
    }
    assert.equal((await r.hook(null, { raw: body.replace('WABA', 'WABB'), sig: sign(body) })).status, 401, 'a changed body');
    assert.equal((await r.hook(null, { raw: '{"x":"' + 'y'.repeat(1024 * 1024) + '"}' })).status, 413);
    assert.equal((await r.hook(null, { raw: 'not json' })).status, 200, 'signed but unreadable: 200 so Meta does not retry');
    assert.equal((await r.hook(null, { raw: body, sig: sign(body).toUpperCase().replace('SHA256=', 'sha256=') })).status, 200, 'hex in either case');
  } finally { r.close(); }
  const none = await rig({ waAppSecret: '' });
  try { assert.equal((await none.hook(hookBody())).status, 503); } finally { none.close(); }
});

test('webhook statuses: each message keeps its furthest status; counts; GET /api/whatsapp/status/:id; the id never in a log', async () => {
  const r = await rig();
  try {
    const id = (await (await r.send(r.msg())).json()).id;
    const other = 'wamid.' + Buffer.from('another message id').toString('base64');
    const look = async (x) => { const res = await r.get('/api/whatsapp/status/' + encodeURIComponent(x)); return { code: res.status, body: await res.json() }; };
    assert.equal((await look(id)).code, 404, 'nothing heard yet');
    await r.hook(hookBody({ statuses: [status(id, 'sent', 1765530000), status(id, 'delivered', 1765530005)] }));
    assert.deepEqual(await look(id), { code: 200, body: { status: 'delivered', at: '2025-12-12T09:00:05.000Z' } });
    await r.hook(hookBody({ statuses: [status(id, 'read', 1765530060)] }));
    await r.hook(hookBody({ statuses: [status(id, 'delivered', 1765530005), status(id, 'read', 1765530060)] })); // late and resent
    assert.equal((await look(id)).body.status, 'read');
    await r.hook(hookBody({ statuses: [status(other, 'failed', 1765530100, { errors: [{ code: 131026, title: 'Message undeliverable' }] }), status(other, 'bogus')] }));
    assert.deepEqual((await look(other)).body, { status: 'failed', at: '2025-12-12T09:01:40.000Z', code: 131026 });
    assert.equal((await look('wamid.unknownmessage')).code, 404);
    assert.equal((await look('x')).code, 400);
    const sum = await (await r.get('/api/whatsapp/status')).json();
    assert.deepEqual(sum.counts, { sent: 1, delivered: 1, read: 1, failed: 1 }); assert.deepEqual(sum.today, { sends: 1, cap: 200 }); assert.equal(sum.optOuts, 0);
    const logs = r.logs().filter((l) => String(l.path).startsWith('/api/whatsapp/status/'));
    assert.ok(logs.length >= 5 && logs.every((l) => l.path === '/api/whatsapp/status/:id'));
    assert.deepEqual(r.logs().filter((l) => l.path === '/api/whatsapp/webhook').map((l) => l.statuses), [2, 1, 0, 1]);
    r.clean();
  } finally { r.close(); }
});

test('webhook STOP: the sender is opted out (hashed, never stored raw) and later sends to that number are 409', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-wa-'));
  const file = path.join(dir, 'optout.txt');
  const r = await rig({ waOptOutFile: file });
  try {
    assert.equal((await r.send(r.msg())).status, 200);
    await r.hook(hookBody({ messages: [said(PHONE, 'Thanks, will pay'), said('919800000001', 'bus stop pe milte hai')] }));
    assert.equal((await r.send(r.msg())).status, 200, 'not a STOP');
    const res = await r.hook(hookBody({ messages: [said(PHONE, ' STOP. ')] }));
    assert.equal(res.status, 200);
    const no = await r.send(r.msg('bill_receipt', { to: '+91 98765 43210', lang: 'en' }));
    assert.equal(no.status, 409); assert.deepEqual(await no.json(), { ok: false, error: 'opted-out' });
    assert.equal(r.up.calls.length, 2, 'Meta never asked');
    const words = [['919800000002', 'रोको'], ['919800000003', 'थांबवा'], ['919800000004', 'Unsubscribe']];
    await r.hook(hookBody({ messages: [...words.map(([f, w]) => said(f, w)), { from: '919800000005', type: 'button', button: { text: 'Stop', payload: 'stop' } }] }));
    for (const [f] of [...words, ['919800000005']]) assert.equal((await r.send(r.msg('payment_reminder', { to: f.slice(2) }))).status, 409, f);
    assert.equal((await r.send(r.msg('payment_reminder', { to: '9800000001' }))).status, 200, 'other numbers still get messages');
    assert.equal((await (await r.get('/api/whatsapp/status')).json()).optOuts, 5);
    assert.deepEqual(r.logs().filter((l) => l.path === '/api/whatsapp/webhook').map((l) => l.optOuts), [0, 1, 4]);
    let saved = '';
    for (let i = 0; i < 50 && saved.split('\n').filter(Boolean).length < 5; i++) { await sleep(10); saved = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''; }
    const rows = saved.split('\n').filter(Boolean);
    assert.equal(rows.length, 5); assert.ok(rows.every((l) => /^[0-9a-f]{64}$/.test(l)), 'hashes only');
    assert.ok(!saved.includes(LOCAL) && !saved.includes('98000000'), 'no number in the file');
    r.clean();
  } finally { r.close(); }
  const again = await rig({ waOptOutFile: file });
  try { assert.equal((await again.send(again.msg())).status, 409, 'a restart remembers'); } finally { again.close(); }
  const rotated = await rig({ waOptOutFile: file, waAppSecret: 'a-new-secret' });
  try { assert.equal((await rotated.send(rotated.msg())).status, 200, 'a new app secret forgets (documented)'); } finally { rotated.close(); }
  fs.rmSync(dir, { recursive: true, force: true });
  for (const w of ['stop', 'STOP', 'Stop!', '"stop"', 'रोको', 'रोको।', 'थांबवा', 'unsubscribe']) assert.equal(isStopWord(w), true, w);
  for (const w of ['stop it', 'please stop', 'stopped', '', null, 'रुको']) assert.equal(isStopWord(w), false, String(w));
});

test('config: whatsapp is true with a token and a phone number id; never echoes either', async () => {
  const r = await rig();
  try {
    const cfg = await (await fetch(r.base + '/api/config')).json();
    assert.equal(cfg.whatsapp, true); assert.doesNotMatch(JSON.stringify(cfg), new RegExp(`${TOKEN}|${PHONE_ID}`));
  } finally { r.close(); }
  const off = createServer({ quiet: true, waToken: '', waPhoneId: '' }); const ob = await listen(off);
  try { assert.equal((await (await fetch(ob + '/api/config')).json()).whatsapp, false); } finally { off.close(); }
});

test('e164: the ways people write numbers', () => {
  for (const [v, want] of [['9876543210', PHONE], ['98765 43210', PHONE], ['+91-98765-43210', PHONE], ['(0) 98765 43210', PHONE], ['09876543210', PHONE],
    ['0091 98765 43210', PHONE], ['919876543210', PHONE], ['+1 (415) 555-0100', '14155550100'], ['+447911123456', '447911123456'],
    ['12345', null], ['+0012345678', null], ['98765x43210', null], ['', null], [null, null], [9876543210, null], ['1'.repeat(16), null]]) {
    assert.equal(e164(v), want, String(v));
  }
});

// ---------- the browser helper ----------
test('client: template bodies match the server table, Meta rules, and docs/OPS.md word for word', () => {
  const ops = fs.readFileSync(new URL('../docs/OPS.md', import.meta.url), 'utf8');
  assert.deepEqual(Object.keys(WA.BODIES).sort(), Object.keys(WA_TEMPLATES).sort());
  assert.deepEqual(WA.WA_LANGS, WA_LANGS);
  for (const [name, t] of Object.entries(WA_TEMPLATES)) for (const lang of WA_LANGS) {
    const body = WA.BODIES[name][lang];
    const vars = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
    assert.deepEqual(vars, t.vars.map((_, i) => i + 1), `${name} ${lang}: {{1}}..{{${t.vars.length}}} in order, once each`);
    assert.doesNotMatch(body, /^\s*\{\{|\}\}\s*$/, `${name} ${lang}: no variable at the start or the end`);
    assert.doesNotMatch(body, /\}\}\s*\{\{/, `${name} ${lang}: no two variables side by side`);
    assert.ok(body.replace(/\{\{\d+\}\}/g, '').length + WA_CAPS.paramsChars <= 1024, `${name} ${lang}: fits Meta's 1024 characters`);
    assert.doesNotMatch(body, /!/, 'plain, no exclamation marks');
    assert.ok(ops.includes(`| \`${name}\` | \`${lang}\` | ${body} |`), `docs/OPS.md has ${name} ${lang} word for word`);
    for (const v of t.vars) assert.ok(ops.includes(v), `docs/OPS.md names "${v}"`);
  }
});

test('client: the messages it builds pass the server checks and read as the template', () => {
  const ramesh = { ...K.SEED_CUSTOMERS[0], phone: '98765 43210' };
  const shop = WA.shopOf({ shop: 'Shree Ganesh Kirana', phone: '9876500000', vpa: 'shreeganesh@upi' });
  const today = '2026-12-12T09:00:00.000Z';
  for (const lang of ['hi', 'mr', 'en', 'ta', undefined]) {
    const c = { ...ramesh, lang };
    for (const m of [WA.reminderMessage(c, 1250, shop), WA.reminderMessage(c, -40, WA.shopOf({})), WA.orderMessage({ total: 140 }, c, shop, (l) => (l === 'en' ? '2 Masala Dosa, 1 Chai' : '2 मसाला डोसा, 1 चाय')),
      WA.billMessage({ type: 'credit', amount: 120, note: '2 kg rice', at: today }, c, 1250, shop), WA.billMessage({ type: 'payment', amount: 500, at: today }, c, 750, shop)]) {
      const ok = cleanWhatsApp(m);
      assert.ok(!ok.error, `${m.template} ${lang}: ${ok.error}`);
      assert.equal(ok.to, PHONE); assert.equal(m.lang, WA.waLang(lang || 'hi'));
      assert.equal(m.text, WA.fill(m.template, m.lang, m.params)); assert.doesNotMatch(m.text, /\{\{|undefined|null/);
    }
  }
  const en = { ...ramesh, lang: 'en' };
  assert.deepEqual(WA.reminderMessage(en, 1250, shop).params, ['Ramesh Patil', 'Shree Ganesh Kirana (98765 00000)', '₹1,250', 'by UPI to shreeganesh@upi']);
  assert.equal(WA.reminderMessage(en, 1250, WA.shopOf({ shop: 'Gupta Stores' })).text,
    'Hello Ramesh Patil, this is a payment reminder from Gupta Stores. Your pending balance is ₹1,250. You can pay at the shop. Thank you.');
  assert.deepEqual(WA.reminderMessage({ ...ramesh, lang: 'hi' }, 1250, shop).params.slice(0, 1), ['रमेश पाटील'], 'the name in Devanagari for hi');
  assert.equal(WA.billMessage({ type: 'credit', amount: 120, note: '2 kg rice', at: today }, en, 1250, shop).params[2], '₹120 credit (2 kg rice), 12 December');
  assert.equal(WA.billMessage({ type: 'payment', amount: 500, at: today }, { ...ramesh, lang: 'mr' }, 750, shop).params[2], '₹500 जमा, 12 डिसेंबर', 'Latin digits like the amounts');
  const messy = { ...en, name: 'Ramesh\n\tPatil      ji' };
  const m = WA.billMessage({ type: 'credit', amount: 5, note: 'tea\nand     sugar'.repeat(30), at: today }, messy, 5, WA.shopOf({ shop: 'A\tB' }));
  assert.ok(!cleanWhatsApp(m).error, 'newlines, tabs and long runs of spaces are cleaned away');
  assert.equal(m.params[0], 'Ramesh Patil ji'); assert.equal(m.params[1], 'A B');
  assert.equal(WA.cleanParam(''), '-'); assert.equal(WA.cleanParam('x'.repeat(400)).length, 300);
  for (const p of ['98765 43210', '+91 98765 43210', '09876543210', '0091 98765 43210', '+44 7911 123456']) { assert.equal(WA.hasPhone({ phone: p }), true, p); assert.ok(e164(p), p); }
  for (const p of ['', '12345', undefined]) assert.equal(WA.hasPhone({ phone: p }), false, String(p));
  assert.deepEqual(WA.shopOf({ owner: 'Sunil' }), { shop: 'Sunil', phone: '', vpa: '' });
});

test('client: sendTemplate sends an Idempotency-Key, maps answers, stays offline when offline; canSend follows config', async () => {
  const r = await rig();
  const realFetch = globalThis.fetch;
  const navDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const setOnline = (on) => Object.defineProperty(globalThis, 'navigator', { value: { onLine: on }, configurable: true, writable: true });
  const sent = [];
  globalThis.fetch = (url, init = {}) => { sent.push({ url: String(url), init }); return realFetch(new URL(String(url), r.base + '/'), init); };
  try {
    setOnline(true);
    const msg = WA.reminderMessage({ ...K.SEED_CUSTOMERS[0], phone: '98765 43210', lang: 'en' }, 1250, WA.shopOf({ shop: 'Gupta Stores' }));
    const key = WA.newKey();
    const a = await WA.sendTemplate(msg, { key });
    assert.equal(a.ok, true); assert.match(a.id, /^wamid\./);
    assert.equal(sent[0].url, 'api/whatsapp/send'); assert.equal(sent[0].init.headers['Idempotency-Key'], key);
    assert.deepEqual(JSON.parse(sent[0].init.body), { to: msg.to, template: 'payment_reminder', lang: 'en', params: msg.params }, 'text stays on the phone');
    assert.deepEqual(await WA.sendTemplate(msg, { key }), a, 'a second tap: same answer');
    assert.equal(r.up.calls.length, 1);
    await r.hook(hookBody({ messages: [said(PHONE, 'stop')] }));
    assert.deepEqual(await WA.sendTemplate(msg), { ok: false, error: 'opted-out', status: 409 });
    assert.deepEqual(await WA.sendTemplate({ ...msg, params: [] }), { ok: false, error: 'bad input', status: 400 });
    setOnline(false);
    const n = sent.length;
    assert.deepEqual(await WA.sendTemplate(msg), { ok: false, error: 'offline', status: 0 }); assert.equal(sent.length, n, 'nothing sent offline');
    setOnline(true);
    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    assert.deepEqual(await WA.sendTemplate(msg), { ok: false, error: 'network', status: 0 });
    globalThis.fetch = (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    assert.deepEqual(await WA.sendTemplate(msg, { timeoutMs: 30 }), { ok: false, error: 'timeout', status: 0 });
    assert.match(WA.newKey(), /^[\w-]{32,36}$/); assert.notEqual(WA.newKey(), WA.newKey());

    assert.equal(WA.useConfig({ whatsapp: true }), true); assert.equal(WA.configured(), true); assert.equal(WA.canSend(), true);
    assert.equal(WA.useConfig({ whatsapp: true, ai: true }), false, 'unchanged');
    setOnline(false); assert.equal(WA.canSend(), false, 'offline: the wa.me link'); setOnline(true);
    assert.equal(WA.useConfig({ server: true }), true); assert.equal(WA.configured(), false); assert.equal(WA.canSend(), false);
  } finally {
    globalThis.fetch = realFetch;
    if (navDesc) Object.defineProperty(globalThis, 'navigator', navDesc); else delete globalThis.navigator;
    WA.useConfig(null);
    r.close();
  }
});
