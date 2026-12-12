#!/usr/bin/env node
// Release BolKhata's web app and server from this machine: test, then deploy to fly.io on Fly's remote builder,
// then check the live site. No hosted CI involved.
//
//   npm run ship                 unit tests, e2e, engine bundle check, deploy, live check
//   npm run ship -- --skip-e2e   when the e2e already ran on this exact tree
//   npm run ship -- --dry-run    everything except the deploy
//
// Fly login: a config folder of its own, so this machine's other fly logins are untouched. Set it up once with
//   $env:FLY_CONFIG_DIR = 'C:\Agentic\BK\.git\fly'; & 'C:\Users\ADMIN\.fly\bin\flyctl.exe' auth login
// (sign in as the BolKhata fly account). Override with FLY_CONFIG_DIR / FLY_APP / FLYCTL if needed.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const APP = process.env.FLY_APP || /^app\s*=\s*"([^"]+)"/m.exec(readFileSync(path.join(ROOT, 'fly.toml'), 'utf8'))?.[1];
const BASE = `https://${APP}.fly.dev`;
const FLY_CONFIG_DIR = process.env.FLY_CONFIG_DIR || path.join(ROOT, '.git', 'fly');
const FLYCTL = process.env.FLYCTL || [path.join(homedir(), '.fly', 'bin', process.platform === 'win32' ? 'flyctl.exe' : 'flyctl'), 'flyctl'].find((p) => p === 'flyctl' || existsSync(p));

const say = (m) => console.log(`\x1b[1m==>\x1b[0m ${m}`);
const fail = (m) => { console.error(`\x1b[31merror:\x1b[0m ${m}`); process.exit(1); };
function run(cmd, argv, { env = {}, quiet = false } = {}) {
  const r = spawnSync(cmd, argv, { cwd: ROOT, stdio: quiet ? 'pipe' : 'inherit', env: { ...process.env, ...env }, encoding: 'utf8' });
  if (r.error) fail(`${cmd}: ${r.error.message}`);
  return r;
}
const git = (...a) => run('git', a, { quiet: true }).stdout.trim();

if (!APP) fail('no fly app name (fly.toml app = "..." or FLY_APP).');
const dirty = git('status', '--porcelain');
if (dirty && !args.has('--allow-dirty')) fail(`uncommitted changes; commit first (or --allow-dirty):\n${dirty}`);
const head = git('rev-parse', '--short', 'HEAD');
say(`Releasing ${head} to ${APP}`);

say('Unit tests');
if (run(process.execPath, ['--test', '--test-concurrency=1', ...git('ls-files', 'test/*.test.js').split('\n').filter(Boolean)]).status !== 0) fail('unit tests failed');

say('Engine bundle for the iOS app is current');
if (run(process.execPath, ['scripts/bundle-engine.mjs', '--check']).status !== 0) fail('ios/BolKhata/Resources/engine.js is stale: run node scripts/bundle-engine.mjs and commit');

if (!args.has('--skip-e2e')) {
  say('End-to-end (Chrome)');
  const env = { WISPR_API_KEY: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '', WHATSAPP_TOKEN: '', WHATSAPP_PHONE_NUMBER_ID: '' };
  if (run(process.execPath, ['test/e2e.mjs'], { env }).status !== 0) fail('e2e failed');
}

if (args.has('--dry-run')) { say('Dry run: not deploying.'); process.exit(0); }

say('Fly login');
const who = run(FLYCTL, ['auth', 'whoami'], { env: { FLY_CONFIG_DIR }, quiet: true });
if (who.status !== 0) fail(`not signed in to fly in ${FLY_CONFIG_DIR}. Run once in a terminal:\n  $env:FLY_CONFIG_DIR = '${FLY_CONFIG_DIR}'; & '${FLYCTL}' auth login`);
console.log(`    as ${who.stdout.trim()}`);

const before = await fetch(`${BASE}/sw.js`).then((r) => r.text()).catch(() => '');
say('Deploying (Fly remote builder)');
if (run(FLYCTL, ['deploy', '--remote-only', '--app', APP, '--strategy', 'rolling', '--wait-timeout', '300'], { env: { FLY_CONFIG_DIR } }).status !== 0) fail('fly deploy failed');

say('Live check');
const health = await fetch(`${BASE}/healthz`).then((r) => r.status).catch(() => 0);
const cfg = await fetch(`${BASE}/api/config`).then((r) => r.json()).catch(() => null);
const after = await fetch(`${BASE}/sw.js`).then((r) => r.text()).catch(() => '');
const ver = /const C = '([^']+)'/.exec(after)?.[1];
if (health !== 200) fail(`/healthz answered ${health}`);
if (!cfg?.server) fail('/api/config did not answer');
console.log(`    healthz 200 · config ${JSON.stringify(cfg)} · offline cache ${ver}${before === after ? ' (app shell unchanged)' : ''}`);
say(`Live at ${BASE} (${head})`);
