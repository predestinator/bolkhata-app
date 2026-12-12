// Zero-dependency server: serves the static app and (optionally) proxies speech to Wispr Flow so the API key stays
// on the server. Starts fine with no .env: the app works and the Wispr engine shows "key not set".
// The app also runs from any static host (GitHub Pages); this server adds the key proxy, strict headers and logs.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const PUBLIC = /^\/(index\.html|styles\.css|manifest\.webmanifest|sw\.js|icon\.svg|icons\/[\w.-]+\.png|src\/[\w.-]+\.js|docs\/screenshots\/[\w.-]+\.png)?$/;
const WISPR_HOST = 'https://platform-api.wisprflow.ai';
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:",
  `connect-src 'self' data: ${WISPR_HOST} wss://platform-api.wisprflow.ai`, "media-src 'self' blob:", "worker-src 'self'", "manifest-src 'self'",
  "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'none'",
].join('; ');
const BASE_HEADERS = {
  'Content-Security-Policy': CSP,
  'Permissions-Policy': 'microphone=(self), camera=(self), screen-wake-lock=(self), geolocation=()',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

const log = (o) => process.stdout.write(JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n');

export function createServer({ key = process.env.WISPR_API_KEY || '', wisprUrl = process.env.WISPR_API_URL || `${WISPR_HOST}/api/v1/dash/api`,
  tokenUrl = process.env.WISPR_TOKEN_URL || `${WISPR_HOST}/api/v1/dash/generate_access_token`, quiet = false, tokenLimit = 30 } = {}) {
  const etags = new Map(); // path -> { mtimeMs, size, etag }
  // Minted Wispr client tokens cost money if abused: at most tokenLimit per client IP per 10 minutes.
  const mints = new Map();
  const allowMint = (ip) => {
    const now = Date.now(), m = mints.get(ip);
    if (!m || m.reset < now) { mints.set(ip, { n: 1, reset: now + 600000 }); return true; }
    return ++m.n <= tokenLimit;
  };
  async function fileInfo(file) {
    const s = await fs.stat(file);
    const hit = etags.get(file);
    if (hit && hit.mtimeMs === s.mtimeMs && hit.size === s.size) return hit;
    const buf = await fs.readFile(file);
    const info = { mtimeMs: s.mtimeMs, size: s.size, etag: `"${crypto.createHash('sha1').update(buf).digest('base64url').slice(0, 20)}"`, buf };
    etags.set(file, info);
    return info;
  }
  return http.createServer(async (req, res) => {
    const id = String(req.headers['x-request-id'] || crypto.randomUUID()).slice(0, 64);
    const t0 = performance.now();
    const url = new URL(req.url, 'http://x');
    const send = (code, body, type = 'application/json', extra = {}) => {
      res.writeHead(code, { ...BASE_HEADERS, 'Content-Type': type, 'X-Request-Id': id, ...extra });
      res.end(req.method === 'HEAD' ? undefined : body);
      if (!quiet) log({ id, method: req.method, path: url.pathname, status: code, ms: Math.round(performance.now() - t0) });
    };
    try {
      if (url.pathname === '/healthz') return send(200, 'ok', 'text/plain; charset=utf-8', { 'Cache-Control': 'no-store' });
      if (url.pathname === '/api/config') return send(200, JSON.stringify({ server: true, wispr: !!key }), 'application/json', { 'Cache-Control': 'no-store' });
      if (url.pathname === '/api/wispr-token') {
        // Short-lived Wispr client token (JWT) so the browser talks to Wispr directly without ever holding the API key.
        if (req.method !== 'POST') return send(405, JSON.stringify({ detail: 'POST only' }), 'application/json', { Allow: 'POST' });
        if (!key) return send(503, JSON.stringify({ detail: 'key not set' }));
        const ip = String(req.headers['fly-client-ip'] || req.socket.remoteAddress || '?');
        if (!allowMint(ip)) return send(429, JSON.stringify({ detail: 'too many tokens' }), 'application/json', { 'Retry-After': '600' });
        try {
          const r = await fetch(tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
            body: JSON.stringify({ client_id: `bolkhata-${crypto.randomUUID().slice(0, 12)}`, duration_secs: 3600 }), signal: AbortSignal.timeout(10000) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok || !j.access_token) return send(502, JSON.stringify({ detail: 'token mint failed' }));
          return send(200, JSON.stringify({ access_token: j.access_token, expires_in: Number(j.expires_in) || 3600 }), 'application/json', { 'Cache-Control': 'no-store' });
        } catch (e) { return send(e?.name === 'TimeoutError' ? 504 : 502, JSON.stringify({ detail: 'Wispr unreachable' })); }
      }
      if (url.pathname === '/api/stt') {
        if (req.method !== 'POST') return send(405, JSON.stringify({ detail: 'POST only' }), 'application/json', { Allow: 'POST' });
        if (!key) return send(503, JSON.stringify({ detail: 'key not set' }));
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(415, JSON.stringify({ detail: 'JSON only' }));
        let size = 0; const parts = [];
        for await (const c of req) { size += c.length; if (size > 26e6) return send(413, JSON.stringify({ detail: 'audio too large' })); parts.push(c); }
        try {
          const r = await fetch(wisprUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: Buffer.concat(parts), signal: AbortSignal.timeout(20000) });
          const j = await r.json().catch(() => ({}));
          return send(r.ok ? 200 : r.status >= 500 ? 502 : r.status, JSON.stringify(r.ok ? { text: j.text || '', detected_language: j.detected_language || null } : { detail: j.detail || 'Wispr error' }), 'application/json', { 'Cache-Control': 'no-store' });
        } catch (e) { return send(e?.name === 'TimeoutError' ? 504 : 502, JSON.stringify({ detail: 'Wispr unreachable' })); }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'method not allowed', 'text/plain; charset=utf-8', { Allow: 'GET, HEAD' });
      if (!PUBLIC.test(url.pathname)) return send(404, 'not found', 'text/plain; charset=utf-8');
      const file = path.join(ROOT, url.pathname === '/' ? 'index.html' : url.pathname);
      let info;
      try { info = await fileInfo(file); } catch { return send(404, 'not found', 'text/plain; charset=utf-8'); }
      // HTML and the service worker revalidate every time so updates land; everything else is versioned by the SW cache.
      const cache = /\.(html|js|webmanifest)$/.test(file) || url.pathname === '/' ? 'no-cache' : 'public, max-age=86400';
      const headers = { ETag: info.etag, 'Cache-Control': cache };
      if (req.headers['if-none-match'] === info.etag) return send(304, undefined, TYPES[path.extname(file)] || 'application/octet-stream', headers);
      return send(200, info.buf, TYPES[path.extname(file)] || 'application/octet-stream', headers);
    } catch (e) {
      if (!quiet) log({ id, level: 'error', path: url.pathname, error: String(e?.stack || e) });
      return send(500, JSON.stringify({ detail: 'internal error' }));
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const port = Number(process.env.PORT || 8080);
  const server = createServer();
  server.listen(port, () => log({ msg: `BolKhata on http://localhost:${port}`, wispr: process.env.WISPR_API_KEY ? 'set' : 'not set' }));
  const stop = (sig) => { log({ msg: 'shutting down', sig }); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
