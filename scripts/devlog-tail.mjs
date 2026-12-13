// Reads the device logs the iOS app posts to /api/log, using this repo's GitHub sign-in (gh) as the reader's identity.
// node scripts/devlog-tail.mjs [--follow] [--level warn] [--since N] [--install ID] [--base URL]
import { execFileSync } from 'node:child_process';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const base = arg('--base', 'https://bolkhata-in.fly.dev');
const follow = process.argv.includes('--follow');
const token = execFileSync('gh', ['auth', 'token'], { env: { ...process.env, GH_CONFIG_DIR: process.env.GH_CONFIG_DIR || new URL('../.git/gh', import.meta.url).pathname.replace(/^\/(\w:)/, '$1') } }).toString().trim();
let since = Number(arg('--since', 0));
const fmt = (e) => {
  const t = new Date(e.t).toISOString().slice(11, 23);
  const d = Object.entries(e.data || {}).map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`).join(' ');
  return `${t} ${e.level.padEnd(5)} ${e.evt.padEnd(18)} ${d}`.slice(0, 400);
};
for (;;) {
  const q = new URLSearchParams({ since: String(since), level: arg('--level', 'debug'), limit: '2000', ...(arg('--install') ? { install: arg('--install') } : {}) });
  const r = await fetch(`${base}/api/log?${q}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) { console.error(`HTTP ${r.status}: ${await r.text()}`); process.exit(1); }
  const j = await r.json();
  if (since === 0) for (const i of j.installs) console.log(`# install ${i.installId} session ${i.sessionId} build ${i.build} ${i.device} events ${i.count} last ${new Date(i.lastSeen).toISOString()}`);
  for (const e of j.events) console.log(fmt(e));
  since = j.next;
  if (!follow) break;
  await new Promise((res) => setTimeout(res, 2000));
}
