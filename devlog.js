// Device logs: the iOS app posts structured events after every run (POST /api/log); the owner's tools read them back
// (GET /api/log) with a GitHub token whose login is in LOG_READERS. Memory only: a ring per install, the newest
// installs kept. Error and warning events are also printed to stdout as one JSON line each, so `fly logs` has them.
//
// POST /api/log  { installId, sessionId, build?, device?, events: [{ t, seq, level, evt, data? }] }  -> 204
//   400 bad body; 413 over 64 KB; 415 not JSON; 429 too many batches from one IP (Retry-After).
// GET  /api/log?install=<id>&since=<n>&level=<min>&limit=<k>  Authorization: Bearer <GitHub token>
//   -> 200 { installs: [{ installId, sessionId, build, device, lastSeen, count }], events: [{ n, installId, sessionId, t, seq, level, evt, data }], next }
//   401 no token; 403 not a reader (or LOG_READERS empty); 502 GitHub unreachable.
import crypto from 'node:crypto';

export const LOG_CAPS = { bodyBytes: 65536, events: 200, eventBytes: 4096, perInstall: 5000, installs: 50, readLimit: 2000 };
const LEVELS = ['debug', 'info', 'warn', 'error'];
const ID = /^[A-Za-z0-9._-]{4,64}$/;
const EVT = /^[A-Za-z0-9._:-]{1,64}$/;

function rateLimiter(limit, windowMs) {
  const hits = new Map();
  return (who, now = Date.now()) => {
    let h = hits.get(who);
    if (!h || h.reset <= now) {
      if (hits.size > 10000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
      h = { n: 0, reset: now + windowMs }; hits.set(who, h);
    }
    if (h.n >= limit) return Math.max(1, Math.ceil((h.reset - now) / 1000));
    h.n++; return 0;
  };
}

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0; let over = false;
    req.on('data', (c) => { n += c.length; if (n > max) { over = true; return; } chunks.push(c); });
    req.on('end', () => resolve(over ? null : Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);

/** One posted event, checked; null when it is not one. data over the cap is replaced by a note of its size. */
export function cleanEvent(e) {
  if (!e || typeof e !== 'object') return null;
  const t = Number(e.t), seq = Number(e.seq);
  if (!Number.isFinite(t) || !Number.isInteger(seq) || seq < 0) return null;
  const level = LEVELS.includes(e.level) ? e.level : 'info';
  if (typeof e.evt !== 'string' || !EVT.test(e.evt)) return null;
  let data = e.data && typeof e.data === 'object' && !Array.isArray(e.data) ? e.data : {};
  const bytes = Buffer.byteLength(JSON.stringify(data));
  if (bytes > LOG_CAPS.eventBytes) data = { truncated: true, bytes, head: JSON.stringify(data).slice(0, 1000) };
  return { t, seq, level, evt: e.evt, data };
}

/** A posted batch, checked: { installId, sessionId, build, device, events } or { error }. */
export function cleanBatch(body) {
  if (!body || typeof body !== 'object') return { error: 'body must be an object' };
  if (typeof body.installId !== 'string' || !ID.test(body.installId)) return { error: 'installId' };
  if (typeof body.sessionId !== 'string' || !ID.test(body.sessionId)) return { error: 'sessionId' };
  if (!Array.isArray(body.events) || body.events.length === 0 || body.events.length > LOG_CAPS.events) return { error: `events: 1-${LOG_CAPS.events}` };
  const events = body.events.map(cleanEvent).filter(Boolean);
  if (!events.length) return { error: 'no valid events' };
  return { installId: body.installId, sessionId: body.sessionId, build: str(body.build, 64), device: str(body.device, 64), events };
}

/**
 * The device log service. readers: GitHub logins allowed to read (empty: reading is off). githubFetch: fetch for
 * https://api.github.com/user (tests pass a fake). out: where warn/error lines go (stdout by default).
 */
export function createDevLog({ readers = [], githubFetch = fetch, out = (line) => process.stdout.write(line + '\n'),
  postLimit = 600, windowMs = 600000, now = () => Date.now() } = {}) {
  const allowed = new Set(readers.map((r) => r.trim().toLowerCase()).filter(Boolean));
  const installs = new Map(); // installId -> { installId, sessionId, build, device, lastSeen, events: [] } (insertion order = LRU)
  let n = 0;
  const postTake = rateLimiter(postLimit, windowMs);
  const tokens = new Map(); // sha256(token) -> { login, until }

  function store(b) {
    let x = installs.get(b.installId);
    if (x) installs.delete(b.installId);
    else x = { installId: b.installId, events: [] };
    Object.assign(x, { sessionId: b.sessionId, build: b.build ?? x.build ?? null, device: b.device ?? x.device ?? null, lastSeen: now() });
    installs.set(b.installId, x);
    while (installs.size > LOG_CAPS.installs) installs.delete(installs.keys().next().value);
    for (const e of b.events) {
      const ev = { n: ++n, installId: b.installId, sessionId: b.sessionId, ...e };
      x.events.push(ev);
      if (e.level === 'error' || e.level === 'warn') out(JSON.stringify({ devlog: ev.level, install: b.installId.slice(0, 8), session: b.sessionId, evt: ev.evt, t: ev.t, data: ev.data }));
    }
    if (x.events.length > LOG_CAPS.perInstall) x.events.splice(0, x.events.length - LOG_CAPS.perInstall);
  }

  async function reader(req) {
    const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ''));
    if (!m) return { status: 401 };
    if (!allowed.size) return { status: 403 };
    const key = crypto.createHash('sha256').update(m[1]).digest('hex');
    const hit = tokens.get(key);
    if (hit && hit.until > now()) return allowed.has(hit.login) ? { login: hit.login } : { status: 403 };
    let r;
    try {
      r = await githubFetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${m[1]}`, Accept: 'application/vnd.github+json',
        'User-Agent': 'bolkhata-devlog' }, signal: AbortSignal.timeout(5000) });
    } catch { return { status: 502 }; }
    if (r.status === 401) return { status: 401 };
    if (!r.ok) return { status: 502 };
    const login = String((await r.json().catch(() => ({})))?.login || '').toLowerCase();
    if (tokens.size > 1000) tokens.clear();
    tokens.set(key, { login, until: now() + 600000 });
    return allowed.has(login) ? { login } : { status: 403 };
  }

  /** A reply for the server to send: { status, body (JSON text or undefined), headers }. */
  const json = (_res, status, body, extra = {}) => ({ status, body: body === undefined ? undefined : JSON.stringify(body), headers: extra });

  /** Handles /api/log: resolves the reply { status, body, headers }; meta gets the request's log fields. */
  async function handle(req, url, { ip = '?', meta = {} } = {}) {
    if (req.method === 'POST') {
      if (!String(req.headers['content-type'] || '').startsWith('application/json')) return json(null, 415, { error: 'JSON only' });
      const wait = postTake(ip);
      if (wait) return json(null, 429, { error: 'rate-limited' }, { 'Retry-After': String(wait) });
      const buf = await readBody(req, LOG_CAPS.bodyBytes);
      if (!buf) return json(null, 413, { error: 'too large' });
      let body; try { body = JSON.parse(buf.toString('utf8')); } catch { return json(null, 400, { error: 'bad JSON' }); }
      const b = cleanBatch(body);
      if (b.error) return json(null, 400, { error: b.error });
      store(b);
      Object.assign(meta, { install: b.installId.slice(0, 8), events: b.events.length, errors: b.events.filter((e) => e.level === 'error').length });
      return json(null, 204);
    }
    if (req.method === 'GET') {
      const who = await reader(req);
      if (who.status) return json(null, who.status, { error: who.status === 401 ? 'GitHub token required' : who.status === 403 ? 'not a reader' : 'GitHub unreachable' },
        who.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {});
      meta.reader = who.login;
      const since = Number(url.searchParams.get('since')) || 0;
      const min = Math.max(0, LEVELS.indexOf(url.searchParams.get('level') || 'debug'));
      const limit = Math.min(LOG_CAPS.readLimit, Math.max(1, Number(url.searchParams.get('limit')) || 500));
      const only = url.searchParams.get('install');
      const pool = only ? (installs.get(only)?.events || []) : [...installs.values()].flatMap((x) => x.events).sort((a, b) => a.n - b.n);
      const events = pool.filter((e) => e.n > since && LEVELS.indexOf(e.level) >= min).slice(-limit);
      return json(null, 200, {
        installs: [...installs.values()].reverse().map(({ events: ev, ...x }) => ({ ...x, count: ev.length })),
        events, next: events.length ? events[events.length - 1].n : since,
      });
    }
    return json(null, 405, { error: 'GET or POST' }, { Allow: 'GET, POST' });
  }

  return { handle, size: () => n };
}
