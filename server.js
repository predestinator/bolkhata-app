// Zero-dependency server: serves the static app and keeps the speech keys on the server.
//   Wispr Flow   (WISPR_API_KEY)   /api/wispr-token mints short-lived client tokens, /api/stt proxies transcription.
//   Sarvam AI    (SARVAM_API_KEY)  /api/tts speaks a sentence in an Indian voice, /api/listen transcribes a recording
//                                  and says which language was spoken. Contract (the iOS app calls it too):
//     POST /api/tts     JSON { text: 1-1000 chars, lang: our code }  -> 200 audio/mpeg, strong ETag, private 7-day cache;
//                       304 on If-None-Match; 400 bad input or language; 415 not JSON; 429 rate limit; 503 {error:"no-ai"};
//                       502/504 upstream.
//     POST /api/listen  multipart: audio (file <= 2 MB), lang ("auto" | our code), keyterms (JSON array, <= 50),
//                       english ("1" adds an English translation)  -> 200 { text, lang, aiLang, prob, english? };
//                       400 bad field; 413 too big; 415 not audio; 429; 503 {error:"no-ai"}; 502/504 upstream.
//     GET  /api/config  { server: true, wispr: bool, ai: bool }
// Starts fine with no .env: the app works, Wispr shows "key not set" and the AI voice is simply off.
// Logs are one JSON line per request with lengths, languages, status and timings; never text, audio, names or keys.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LANG, isLang, fromAiTag } from './src/langs.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const PUBLIC = /^\/(index\.html|styles\.css|manifest\.webmanifest|sw\.js|icon\.svg|icons\/[\w.-]+\.png|src\/[\w.-]+\.js|docs\/screenshots\/[\w.-]+\.png)?$/;
const WISPR_HOST = 'https://platform-api.wisprflow.ai';
const SARVAM_HOST = 'https://api.sarvam.ai';
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:",
  `connect-src 'self' data: ${WISPR_HOST} wss://platform-api.wisprflow.ai`, "media-src 'self' blob: data:", "worker-src 'self'", "manifest-src 'self'",
  "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'none'",
].join('; ');
const BASE_HEADERS = {
  'Content-Security-Policy': CSP,
  'Permissions-Policy': 'microphone=(self), camera=(self), screen-wake-lock=(self), geolocation=()',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
};
const JSON_T = 'application/json';
const NO_STORE = { 'Cache-Control': 'no-store' };

// Sarvam: bulbul:v3 speakers (case-sensitive, from the API reference) and the models used.
export const SPEAKERS = new Set(['shubh', 'aditya', 'ritu', 'priya', 'neha', 'rahul', 'pooja', 'rohan', 'simran', 'kavya', 'amit', 'dev',
  'ishita', 'shreya', 'ratan', 'varun', 'manan', 'sumit', 'roopa', 'kabir', 'aayan', 'ashutosh', 'advait', 'anand', 'tanya', 'tarun', 'sunny',
  'mani', 'gokul', 'vijay', 'shruti', 'suhani', 'mohit', 'kavitha', 'rehan', 'soham', 'rupali']);
export const TTS_MODEL = 'bulbul:v3';
export const STT_MODEL = 'saaras:v4';
export const MAX_TTS_CHARS = 1000;
export const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
const MAX_KEYTERMS = 50, MAX_KEYTERM_CHARS = 64;

/** The configured speaker when Sarvam knows it, else its default voice. */
export const pickSpeaker = (s) => { const v = String(s ?? 'ishita').trim().toLowerCase() || 'ishita'; return SPEAKERS.has(v) ? v : 'shubh'; };

const log = (o) => process.stdout.write(JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n');

/** Fixed-window counter per client. take() returns 0 when allowed, else the seconds until the window resets. */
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

/** Least-recently-used byte cache bounded by entry count and total bytes. */
export function lruCache(maxEntries, maxBytes) {
  const m = new Map(); let bytes = 0;
  return {
    get(k) { const v = m.get(k); if (v) { m.delete(k); m.set(k, v); } return v; },
    set(k, v) {
      if (v.length > maxBytes / 4) return; // one long answer must not flush the short phrases
      if (m.has(k)) { bytes -= m.get(k).length; m.delete(k); }
      m.set(k, v); bytes += v.length;
      while (m.size > maxEntries || bytes > maxBytes) { const [ok, ov] = m.entries().next().value; m.delete(ok); bytes -= ov.length; }
    },
    get size() { return m.size; },
    get bytes() { return bytes; },
  };
}

/** The container of an audio upload judged by its first bytes (declared types are not trusted). */
export function sniffAudio(b) {
  if (!b || b.length < 12) return null;
  const s = (a, z) => b.toString('latin1', a, z);
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { type: 'audio/webm', ext: 'webm' };
  if (s(0, 4) === 'OggS') return { type: 'audio/ogg', ext: 'ogg' };
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WAVE') return { type: 'audio/wav', ext: 'wav' };
  if (s(4, 8) === 'ftyp') return { type: 'audio/mp4', ext: 'm4a' };
  if (s(0, 3) === 'ID3') return { type: 'audio/mpeg', ext: 'mp3' };
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return { type: 'audio/aac', ext: 'aac' };  // ADTS, layer 00
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06)) return { type: 'audio/mpeg', ext: 'mp3' }; // MPEG frame sync
  return null;
}

/** Customer names for the recognizer: strings only, trimmed, at most 50 of at most 64 characters. null if not an array. */
export function cleanKeyterms(v) {
  if (!Array.isArray(v)) return null;
  const out = [], seen = new Set();
  for (const x of v) {
    if (typeof x !== 'string') continue;
    const s = x.replace(/\s+/g, ' ').trim().slice(0, MAX_KEYTERM_CHARS);
    if (s && !seen.has(s.toLowerCase())) { seen.add(s.toLowerCase()); out.push(s); }
    if (out.length >= MAX_KEYTERMS) break;
  }
  return out;
}

const etagMatches = (header, etag) => !!header && String(header).split(',').some((t) => { t = t.trim(); return t === '*' || t.replace(/^W\//, '') === etag; });

/** Reads a request body up to max bytes. Resolves null when it is larger (the rest is discarded). */
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > max) { req.resume(); return resolve(null); }
    const parts = []; let size = 0, over = false;
    req.on('data', (c) => { if (over) return; size += c.length; if (size > max) { over = true; parts.length = 0; resolve(null); } else parts.push(c); });
    req.on('end', () => { if (!over) resolve(Buffer.concat(parts)); });
    req.on('error', reject);
  });
}

class UpstreamError extends Error {
  constructor(status, body) { super('upstream ' + status); this.upstream = status; this.code = String(body?.error?.code || '').slice(0, 40) || undefined; }
}

export function createServer({ key = process.env.WISPR_API_KEY || '', wisprUrl = process.env.WISPR_API_URL || `${WISPR_HOST}/api/v1/dash/api`,
  tokenUrl = process.env.WISPR_TOKEN_URL || `${WISPR_HOST}/api/v1/dash/generate_access_token`, quiet = false, tokenLimit = 30,
  sarvamKey = String(process.env.SARVAM_API_KEY || '').trim(), sarvamBase = process.env.SARVAM_API_URL || SARVAM_HOST,
  ttsSpeaker = process.env.SARVAM_SPEAKER, ttsLimit = 120, listenLimit = 120, aiWindowMs = 600000,
  ttsCacheEntries = 300, ttsCacheBytes = 20e6, sarvamTimeoutMs = null, logger = log } = {}) {
  const etags = new Map(); // path -> { mtimeMs, size, etag }
  // Minted Wispr client tokens cost money if abused: at most tokenLimit per client IP per 10 minutes.
  const mintTake = rateLimiter(tokenLimit, 600000);
  // Sarvam costs per call: synthesis (cache misses only) and transcription are limited per client IP.
  const ttsTake = rateLimiter(ttsLimit, aiWindowMs), listenTake = rateLimiter(listenLimit, aiWindowMs);
  const speaker = pickSpeaker(ttsSpeaker);
  const ttsCache = lruCache(ttsCacheEntries, ttsCacheBytes);
  const inflight = new Map(); // cache key -> Promise, so a prefetch and the real request pay once
  const timeouts = { tts: sarvamTimeoutMs ?? 10000, stt: sarvamTimeoutMs ?? 20000 };
  const clientIp = (req) => String(req.headers['fly-client-ip'] || req.socket.remoteAddress || '?');

  async function sarvam(pathname, init, ms) {
    const t = performance.now();
    const r = await fetch(sarvamBase + pathname, { ...init, headers: { ...(init.headers || {}), 'api-subscription-key': sarvamKey }, signal: AbortSignal.timeout(ms) });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new UpstreamError(r.status, j);
    return { j, ms: Math.round(performance.now() - t) };
  }

  async function synthesize(aiLang, text) {
    const { j, ms } = await sarvam('/text-to-speech', { method: 'POST', headers: { 'Content-Type': JSON_T },
      body: JSON.stringify({ text, language_code: aiLang, model: TTS_MODEL, speaker, speech_sample_rate: 22050, output_audio_codec: 'mp3' }) }, timeouts.tts);
    const audio = typeof j?.audios?.[0] === 'string' ? Buffer.from(j.audios[0], 'base64') : null;
    if (!audio?.length) throw new UpstreamError(200, { error: { code: 'no-audio' } });
    return { audio, ms };
  }

  function transcribe(bytes, kind, aiLang, keyterms, mode) {
    const fd = new FormData();
    fd.append('file', new Blob([bytes], { type: kind.type }), `audio.${kind.ext}`);
    fd.append('model', STT_MODEL); fd.append('mode', mode); fd.append('language_code', aiLang);
    if (keyterms.length) fd.append('keyterms', JSON.stringify(keyterms));
    return sarvam('/speech-to-text', { method: 'POST', body: fd }, timeouts.stt);
  }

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
    const meta = {}; // per-request log fields: lengths, languages, cache state, upstream timing. Never content.
    const send = (code, body, type = JSON_T, extra = {}) => {
      res.writeHead(code, { ...BASE_HEADERS, 'Content-Type': type, 'X-Request-Id': id, ...extra });
      res.end(req.method === 'HEAD' ? undefined : body);
      if (!quiet) logger({ id, method: req.method, path: url.pathname, status: code, ms: Math.round(performance.now() - t0), ...meta });
    };
    const fail = (e) => {
      const status = e?.name === 'TimeoutError' ? 504 : 502;
      Object.assign(meta, { upstream: e?.upstream ?? null, ...(e?.code ? { upstreamCode: e.code } : {}) });
      if (!(e instanceof UpstreamError) && e?.name !== 'TimeoutError') meta.upstreamError = String(e?.cause?.code || e?.name || 'error').slice(0, 40);
      return send(status, JSON.stringify({ error: status === 504 ? 'upstream-timeout' : 'upstream' }), JSON_T, NO_STORE);
    };
    try {
      if (url.pathname === '/healthz') return send(200, 'ok', 'text/plain; charset=utf-8', NO_STORE);
      if (url.pathname === '/api/config') return send(200, JSON.stringify({ server: true, wispr: !!key, ai: !!sarvamKey }), JSON_T, NO_STORE);
      if (url.pathname === '/api/wispr-token') {
        // Short-lived Wispr client token (JWT) so the browser talks to Wispr directly without ever holding the API key.
        if (req.method !== 'POST') return send(405, JSON.stringify({ detail: 'POST only' }), JSON_T, { Allow: 'POST' });
        if (!key) return send(503, JSON.stringify({ detail: 'key not set' }));
        if (mintTake(clientIp(req))) return send(429, JSON.stringify({ detail: 'too many tokens' }), JSON_T, { 'Retry-After': '600' });
        try {
          const r = await fetch(tokenUrl, { method: 'POST', headers: { 'Content-Type': JSON_T, Authorization: `Bearer ${key}` },
            body: JSON.stringify({ client_id: `bolkhata-${crypto.randomUUID().slice(0, 12)}`, duration_secs: 3600 }), signal: AbortSignal.timeout(10000) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok || !j.access_token) return send(502, JSON.stringify({ detail: 'token mint failed' }));
          return send(200, JSON.stringify({ access_token: j.access_token, expires_in: Number(j.expires_in) || 3600 }), JSON_T, NO_STORE);
        } catch (e) { return send(e?.name === 'TimeoutError' ? 504 : 502, JSON.stringify({ detail: 'Wispr unreachable' })); }
      }
      if (url.pathname === '/api/stt') {
        if (req.method !== 'POST') return send(405, JSON.stringify({ detail: 'POST only' }), JSON_T, { Allow: 'POST' });
        if (!key) return send(503, JSON.stringify({ detail: 'key not set' }));
        if (!String(req.headers['content-type'] || '').startsWith(JSON_T)) return send(415, JSON.stringify({ detail: 'JSON only' }));
        const body = await readBody(req, 26e6);
        if (!body) return send(413, JSON.stringify({ detail: 'audio too large' }));
        try {
          const r = await fetch(wisprUrl, { method: 'POST', headers: { 'Content-Type': JSON_T, Authorization: `Bearer ${key}` }, body, signal: AbortSignal.timeout(20000) });
          const j = await r.json().catch(() => ({}));
          return send(r.ok ? 200 : r.status >= 500 ? 502 : r.status, JSON.stringify(r.ok ? { text: j.text || '', detected_language: j.detected_language || null } : { detail: j.detail || 'Wispr error' }), JSON_T, NO_STORE);
        } catch (e) { return send(e?.name === 'TimeoutError' ? 504 : 502, JSON.stringify({ detail: 'Wispr unreachable' })); }
      }
      if (url.pathname === '/api/tts') {
        if (req.method !== 'POST') return send(405, JSON.stringify({ error: 'POST only' }), JSON_T, { Allow: 'POST' });
        if (!sarvamKey) return send(503, JSON.stringify({ error: 'no-ai' }), JSON_T, NO_STORE);
        if (!String(req.headers['content-type'] || '').startsWith(JSON_T)) return send(415, JSON.stringify({ error: 'JSON only' }));
        const buf = await readBody(req, 16384);
        if (!buf) return send(413, JSON.stringify({ error: 'too large' }));
        let body; try { body = JSON.parse(buf.toString('utf8')); } catch { return send(400, JSON.stringify({ error: 'bad JSON' })); }
        const text = typeof body?.text === 'string' ? body.text.replace(/\s+/g, ' ').trim() : '';
        const code = typeof body?.lang === 'string' ? body.lang : '';
        if (!text || text.length > MAX_TTS_CHARS) return send(400, JSON.stringify({ error: `text must be 1-${MAX_TTS_CHARS} characters` }));
        const aiLang = isLang(code) ? LANG[code].ai : null;
        if (!aiLang) return send(400, JSON.stringify({ error: 'unsupported lang' }));
        Object.assign(meta, { lang: code, chars: text.length });
        const ck = crypto.createHash('sha256').update(`${TTS_MODEL}\n${speaker}\n${aiLang}\n${text}`).digest('base64url');
        const headers = { ETag: `"${ck.slice(0, 32)}"`, 'Cache-Control': 'private, max-age=604800' };
        // The tag names the input (model, voice, language, text), so a client holding it already has this sentence.
        if (etagMatches(req.headers['if-none-match'], headers.ETag)) { meta.cache = 'revalidated'; return send(304, undefined, 'audio/mpeg', headers); }
        let audio = ttsCache.get(ck);
        meta.cache = audio ? 'hit' : 'miss';
        if (!audio) {
          let job = inflight.get(ck);
          if (job) meta.cache = 'joined';
          else {
            const wait = ttsTake(clientIp(req));
            if (wait) return send(429, JSON.stringify({ error: 'rate-limited' }), JSON_T, { 'Retry-After': String(wait) });
            job = synthesize(aiLang, text).then((x) => { ttsCache.set(ck, x.audio); return x; }).finally(() => inflight.delete(ck));
            inflight.set(ck, job);
          }
          try { const x = await job; audio = x.audio; meta.upstreamMs = x.ms; } catch (e) { return fail(e); }
        }
        meta.bytes = audio.length;
        return send(200, audio, 'audio/mpeg', { ...headers, 'Content-Length': String(audio.length), 'X-Cache': meta.cache === 'hit' ? 'hit' : 'miss' });
      }
      if (url.pathname === '/api/listen') {
        if (req.method !== 'POST') return send(405, JSON.stringify({ error: 'POST only' }), JSON_T, { Allow: 'POST' });
        if (!sarvamKey) return send(503, JSON.stringify({ error: 'no-ai' }), JSON_T, NO_STORE);
        const ct = String(req.headers['content-type'] || '');
        if (!/^multipart\/form-data;.*boundary=/i.test(ct)) return send(415, JSON.stringify({ error: 'multipart/form-data only' }));
        const buf = await readBody(req, MAX_AUDIO_BYTES + 65536);
        if (!buf) return send(413, JSON.stringify({ error: 'audio too large' }));
        let form; try { form = await new Response(buf, { headers: { 'Content-Type': ct } }).formData(); } catch { return send(400, JSON.stringify({ error: 'bad form' })); }
        const file = form.get('audio');
        if (!file || typeof file === 'string') return send(400, JSON.stringify({ error: 'audio missing' }));
        if (file.size > MAX_AUDIO_BYTES) return send(413, JSON.stringify({ error: 'audio too large' }));
        const bytes = Buffer.from(await file.arrayBuffer());
        const kind = sniffAudio(bytes);
        if (!kind) return send(415, JSON.stringify({ error: 'not audio' }));
        const want = String(form.get('lang') ?? 'auto').trim() || 'auto';
        const aiLang = want === 'auto' ? 'unknown' : isLang(want) ? LANG[want].ai : null;
        if (!aiLang) return send(400, JSON.stringify({ error: 'unsupported lang' }));
        let keyterms = [];
        const kt = form.get('keyterms');
        if (kt != null && kt !== '') {
          try { keyterms = cleanKeyterms(JSON.parse(String(kt))); } catch { keyterms = null; }
          if (!keyterms) return send(400, JSON.stringify({ error: 'keyterms must be a JSON array of strings' }));
        }
        const english = String(form.get('english') ?? '') === '1';
        Object.assign(meta, { audioBytes: bytes.length, audioType: kind.type, lang: want, keyterms: keyterms.length, english });
        const wait = listenTake(clientIp(req));
        if (wait) return send(429, JSON.stringify({ error: 'rate-limited' }), JSON_T, { 'Retry-After': String(wait) });
        const [tr, en] = await Promise.allSettled([
          transcribe(bytes, kind, aiLang, keyterms, 'transcribe'),
          english ? transcribe(bytes, kind, aiLang, keyterms, 'translate') : Promise.resolve(null),
        ]);
        if (tr.status === 'rejected') return fail(tr.reason);
        const j = tr.value.j || {};
        const detected = typeof j.language_code === 'string' && j.language_code ? j.language_code : null;
        const out = { text: typeof j.transcript === 'string' ? j.transcript.trim() : '', lang: fromAiTag(detected), aiLang: detected,
          prob: Number.isFinite(j.language_probability) ? j.language_probability : null };
        if (english) out.english = en.status === 'fulfilled' && typeof en.value?.j?.transcript === 'string' ? en.value.j.transcript.trim() : null;
        Object.assign(meta, { heardLang: detected, textChars: out.text.length, upstreamMs: tr.value.ms,
          ...(english ? { englishChars: out.english?.length ?? null, ...(en.status === 'rejected' ? { englishUpstream: en.reason?.upstream ?? null } : {}) } : {}) });
        return send(200, JSON.stringify(out), JSON_T, NO_STORE);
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
      if (!quiet) logger({ id, level: 'error', path: url.pathname, error: String(e?.stack || e) });
      if (res.headersSent) return res.end();
      return send(500, JSON.stringify({ detail: 'internal error' }));
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const port = Number(process.env.PORT || 8080);
  const server = createServer();
  server.listen(port, () => log({ msg: `BolKhata on http://localhost:${port}`, wispr: process.env.WISPR_API_KEY ? 'set' : 'not set',
    ai: process.env.SARVAM_API_KEY ? 'set' : 'not set', speaker: pickSpeaker(process.env.SARVAM_SPEAKER) }));
  const stop = (sig) => { log({ msg: 'shutting down', sig }); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
