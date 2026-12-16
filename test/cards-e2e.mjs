// End to end against the real server (no stubs): the words go to POST /api/card. Without keys the server uses its local
// fallback; with GEMINI_API_KEY set it uses Decisions + Flash-Lite. Checks the railway ticket (Hindi and English) and the taxi
// cases at phone width: a semantic card (never one row per word), slide to confirm, the session pill, docking, the panel.
// Usage: node test/cards-e2e.mjs [--base https://…] [--shots dir]
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const PORT = 8097;
const BASE = arg('--base', `http://localhost:${PORT}`);
const shots = arg('--shots', 'test-output');
fs.mkdirSync(shots, { recursive: true });
const CHROME = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p));
const srv = BASE.startsWith('http://localhost') ? spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' }) : null;
if (srv) await new Promise((r) => setTimeout(r, 800));

const FAKE_SR = () => {
  class FakeSR { start() {} stop() { const f = this.onend; this.onend = null; f?.(); } abort() { this.stop(); } }
  FakeSR.available = async () => 'available'; FakeSR.install = async () => true;
  window.SpeechRecognition = FakeSR; window.webkitSpeechRecognition = FakeSR;
};

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const errors = [];
const replies = [];
let failed = false;
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(FAKE_SR);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', async (r) => { if (r.url().endsWith('/api/card')) replies.push(await r.json().catch(() => null)); });
  await page.goto(BASE + '/');
  await page.waitForSelector('#mic');
  await page.click('#keys');
  const say = async (text) => {
    const n = replies.length;
    await page.fill('#typed', text);
    await page.press('#typed', 'Enter');
    await page.waitForFunction((k) => window.__n !== k, null, { timeout: 100 }).catch(() => {});
    for (let i = 0; i < 100 && replies.length === n; i++) await page.waitForTimeout(100);
    await page.waitForTimeout(400);
    return replies.at(-1);
  };
  const fieldText = async () => (await page.locator('.fields').innerText()).replace(/\s+/g, ' ');

  // 1. The screenshot case: Hindi railway ticket.
  let r = await say('हरियाणा से मध्य प्रदेश की रेलवे टिकट');
  assert.equal(r.card.kind, 'train', 'Hindi railway sentence is a train card');
  let f = await fieldText();
  assert.match(f, /हरियाणा/); assert.match(f, /मध्य प्रदेश/);
  assert.ok((await page.locator('.fields > div').count()) <= 6, 'semantic fields, never one per word');
  assert.equal(await page.locator('.opt').count(), 3, 'three trains to pick from');
  console.log('train (hi):', r.source, r.card.title, '|', r.card.subtitle, '| tokens', JSON.stringify(r.tokens));
  await page.screenshot({ path: path.join(shots, 'e2e-1-train-hi.png') });

  // 2. English railway ticket, then book it with slide to confirm.
  r = await say('railway ticket from Haryana to Madhya Pradesh');
  assert.equal(r.card.kind, 'train');
  f = await fieldText();
  assert.match(f, /Haryana/i); assert.match(f, /Madhya Pradesh/i);
  console.log('train (en):', r.source, r.card.title, '|', r.card.subtitle);
  const slideTo = async () => {
    const thumb = await page.locator('.slide-thumb').boundingBox();
    const track = await page.locator('.slide').boundingBox();
    await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(thumb.x + thumb.width / 2 + (track.width * i) / 12, thumb.y + thumb.height / 2);
    await page.mouse.up();
  };
  await slideTo();
  await page.waitForSelector('.rail .pill');
  console.log('train pill:', (await page.locator('.rail .pill').first().innerText()).replace(/\s+/g, ' '));
  await page.screenshot({ path: path.join(shots, 'e2e-2-train-booked.png') });

  // 3. Taxi.
  r = await say('ghar ke liye taxi bulao');
  assert.equal(r.card.kind, 'ride', 'taxi is a ride card');
  assert.equal(await page.locator('.opt').count(), 3, 'Auto, Mini, Sedan');
  console.log('ride:', r.source, r.card.title, '|', r.card.subtitle);
  await page.screenshot({ path: path.join(shots, 'e2e-3-taxi.png') });
  // A follow-up changes the same card.
  r = await say('sedan kar do');
  assert.equal(r.card.kind, 'ride', 'follow-up keeps the ride');
  console.log('ride follow-up pick:', r.card.options[r.card.pick]?.title);
  await slideTo();
  await page.waitForFunction(() => document.querySelectorAll('.rail .pill, .dock .pill').length >= 2, null, { timeout: 5000 });
  await page.waitForTimeout(3000);
  console.log('cab pill:', (await page.locator('.rail .pill').last().innerText()).replace(/\s+/g, ' '));
  await page.screenshot({ path: path.join(shots, 'e2e-4-taxi-pill.png') });

  // 4. Dock the cab pill on the left.
  const pill = await page.locator('.rail .pill').last().boundingBox();
  await page.mouse.move(pill.x + pill.width / 2, pill.y + pill.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(pill.x + pill.width / 2 - ((pill.x + pill.width / 2 - 20) * i) / 12, pill.y + pill.height / 2 + 20 * i);
  await page.mouse.up();
  await page.waitForSelector('.dock .pill');
  await page.screenshot({ path: path.join(shots, 'e2e-5-docked.png') });

  // 5. Udhaar still writes the khata.
  r = await say('Ramesh ko 200 udhaar');
  console.log('udhaar:', r.source, r.card.kind, r.card.title, JSON.stringify(r.card.ledger || null));
  assert.ok(['udhaar', 'payment'].includes(r.card.kind));

  // 6. Swipe left: active sessions and folders.
  await page.mouse.move(380, 420); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(380 - 25 * i, 422);
  await page.mouse.up();
  await page.waitForTimeout(600);
  const panel = (await page.locator('dialog').first().innerText()).replace(/\s+/g, ' ');
  console.log('panel:', panel.slice(0, 260));
  assert.match(panel, /coming soon/i);
  await page.screenshot({ path: path.join(shots, 'e2e-6-panel.png') });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert.equal(overflow, false, 'no sideways scroll');
  assert.deepEqual(errors, []);
  console.log('PASS');
} catch (e) {
  failed = true;
  console.error('FAIL', e.message);
  try { const p = browser.contexts()[0]?.pages()[0]; if (p) await p.screenshot({ path: path.join(shots, 'e2e-fail.png') }); } catch {}
} finally {
  await browser.close();
  srv?.kill();
  process.exit(failed ? 1 : 0);
}
