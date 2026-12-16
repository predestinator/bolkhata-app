// Headless run of the home screen (home.html) at phone size. The card endpoints are stubbed here with sample CardSpecs
// (docs/CARDS.md), so this checks the client alone: the card, picking an option, slide to confirm, the session pill,
// docking it on the left, a tap card becoming a transaction, the swipe-left panel, folders and search, and reload.
// Usage: CHROME=<path to chrome> node test/home-e2e.mjs [--shots <dir>]   (default dir: test-output, gitignored)
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = process.env.PORT || 8098;
const BASE = `http://localhost:${PORT}`;
const CHROME = [process.env.CHROME, process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '', '/usr/bin/google-chrome', '/usr/local/bin/google-chrome'].find((p) => p && fs.existsSync(p));
if (!CHROME) throw new Error('Chrome not found. Set CHROME to the browser path.');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : 'test-output';
fs.mkdirSync(shots, { recursive: true });
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), WISPR_API_KEY: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '' }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));

const silence = path.join(os.tmpdir(), 'bolkhata-home-silence.wav');
{
  const n = 32000, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  fs.writeFileSync(silence, b);
}

// A recognizer that never hears anything (the test types), with the browser API's shape.
const FAKE_SR = () => {
  class FakeSR { constructor() { this.processLocally = false; this.phrases = []; } start() {} stop() { const f = this.onend; this.onend = null; f?.(); } abort() { this.stop(); } }
  FakeSR.available = async () => 'available'; FakeSR.install = async () => true;
  window.SpeechRecognition = FakeSR; window.webkitSpeechRecognition = FakeSR;
};

const TRAIN = {
  id: 'ctest1', kind: 'train', category: 'travel', lang: 'en', heard: 'railway ticket from Haryana to Madhya Pradesh',
  title: 'Train to Madhya Pradesh', subtitle: 'Haryana → Madhya Pradesh · Tomorrow', icon: 'train',
  fields: [{ label: 'From', value: 'Ambala Cantt' }, { label: 'To', value: 'Bhopal Jn' }, { label: 'When', value: 'Tomorrow' }, { label: 'Passengers', value: '1' }],
  options: [
    { id: 'o1', title: 'Shatabdi Express 12002', detail: '06:10 → 14:40 · Chair car', price: 1240 },
    { id: 'o2', title: 'Malwa Express 12920', detail: '16:25 → 09:05 · Sleeper', price: 610 },
    { id: 'o3', title: 'Sachkhand Express 12716', detail: '21:50 → 15:30 · 3A', price: 1580 },
  ],
  pick: 0, total: 1240, action: { label: 'Book ticket', confirm: 'slide' },
  session: { label: 'Train', icon: 'train', steps: [{ text: 'Booking seat', ms: 1500 }, { text: 'PNR 4521 · Coach C3', ms: 1500 }, { text: 'Train leaves tomorrow 06:10', ms: 600000 }] },
  slots: { from: 'Haryana', to: 'Madhya Pradesh', when: 'tomorrow' },
};
const FOOD = {
  id: 'ctest2', kind: 'food', category: 'food', lang: 'en', heard: 'one chicken biryani', title: 'Chicken biryani', subtitle: 'Paradise · 30 min', icon: 'food',
  fields: [{ label: 'Qty', value: '1' }], options: [], pick: 0, total: 320, action: { label: 'Order', confirm: 'tap' }, session: null,
};

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${silence}`] });
const errors = [];
const posts = [];
let failed = false;
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: false });
  await ctx.addInitScript(FAKE_SR);
  await ctx.route('**/api/card', async (route) => {
    const body = JSON.parse(route.request().postData());
    posts.push(body);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ card: /biryani/i.test(body.text) ? FOOD : TRAIN, source: 'model', tokens: { in: 700, out: 40 } }) });
  });
  await ctx.route('**/api/find', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ category: 'food', words: ['biryani'] }) }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '/');
  await page.waitForSelector('#mic');
  assert.equal(await page.locator('script[src="src/home.js"]').count(), 1, '/ serves the home screen');
  await page.screenshot({ path: path.join(shots, 'home-1-idle.png') });

  // Type the sentence.
  await page.click('#keys');
  await page.fill('#typed', 'railway ticket from Haryana to Madhya Pradesh');
  await page.press('#typed', 'Enter');
  await page.waitForSelector('.card[data-mode="pending"]');
  assert.equal(posts[0].text, 'railway ticket from Haryana to Madhya Pradesh');
  assert.equal(await page.textContent('#cardTitle'), 'Train to Madhya Pradesh');
  assert.equal(await page.locator('.fields div').count(), 4);
  assert.equal(await page.locator('.opt').count(), 3);
  assert.equal(await page.getAttribute('.opt[data-pick="0"]', 'aria-checked'), 'true');
  assert.match(await page.textContent('.total strong'), /1,240/);
  assert.equal(await page.locator('.card-head .ico svg').count(), 1, 'the icon key maps to an inline SVG');
  await page.click('.opt[data-pick="1"]');
  assert.equal(await page.getAttribute('.opt[data-pick="1"]', 'aria-checked'), 'true');
  assert.match(await page.textContent('.total strong'), /610/);
  await page.screenshot({ path: path.join(shots, 'home-2-card.png') });

  // A follow-up sends prior with the card's kind and slots.
  await page.fill('#typed', 'make it sleeper class');
  await page.press('#typed', 'Enter');
  await page.waitForSelector('.opt[data-pick="0"][aria-checked="true"]'); // the new card replaced the edited one
  assert.deepEqual(posts[1].prior, { kind: 'train', slots: TRAIN.slots });

  // Slide to confirm: a tap alone does nothing; a full drag confirms.
  const thumb = await page.locator('.slide-thumb').boundingBox();
  const track = await page.locator('.slide').boundingBox();
  await page.mouse.click(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
  assert.equal(await page.locator('.rail .pill').count(), 0, 'a tap on the thumb does not confirm');
  await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(thumb.x + thumb.width / 2 + (track.width * i) / 10, thumb.y + thumb.height / 2);
  await page.mouse.up();
  await page.waitForSelector('.rail .pill');
  assert.match(await page.textContent('.rail .pill .pt'), /Booking seat/);
  await page.waitForFunction(() => /PNR/.test(document.querySelector('.rail .pill .pt').textContent), null, { timeout: 4000 });
  assert.match(await page.textContent('#said'), /PNR 4521/, 'the step change is announced');
  await page.screenshot({ path: path.join(shots, 'home-3-pill.png') });

  // Drag the pill to the left edge: it docks.
  const pill = await page.locator('.rail .pill').boundingBox();
  await page.mouse.move(pill.x + pill.width / 2, pill.y + pill.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(pill.x + pill.width / 2 - ((pill.x + pill.width / 2 - 30) * i) / 10, pill.y + pill.height / 2 + 30 * i);
  await page.mouse.up();
  await page.waitForSelector('.dock .pill');
  assert.equal(await page.locator('.rail .pill').count(), 0);
  // Tap the docked pill: its card opens.
  await page.click('.dock .pill');
  await page.waitForSelector('.card[data-mode="view"]');
  await page.screenshot({ path: path.join(shots, 'home-4-docked.png') });

  // A tap-confirm card without a session becomes a transaction.
  await page.fill('#typed', 'one chicken biryani');
  await page.press('#typed', 'Enter');
  await page.waitForSelector('.card[data-mode="pending"] [data-confirm]');
  await page.click('[data-confirm]');
  await page.waitForSelector('.card[data-mode="done"]');
  const db = await page.evaluate(() => window.bolkhata.cards());
  assert.equal(db.tx.length, 1);
  assert.equal(db.sessions.length, 1);
  assert.equal(db.sessions[0].dock, true);

  // Survives a reload: the docked pill is back, still on its step.
  await page.reload();
  await page.waitForSelector('.dock .pill');
  assert.match(await page.textContent('.dock .pill .sr'), /Train leaves tomorrow/);

  // Swipe left opens the panel.
  await page.mouse.move(320, 420);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(320 - i * 25, 422);
  await page.mouse.up();
  await page.waitForSelector('#panel[open]');
  assert.equal(await page.locator('#active .pill').count(), 1);
  assert.equal(await page.locator('.folder').count(), 1);
  assert.equal(await page.textContent('.folder[data-cat="food"] summary [data-n]'), '1');
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(shots, 'home-5-panel.png') });
  await page.fill('#q', 'nothing like this');
  assert.equal(await page.locator('.folder:not([hidden])').count(), 0, 'local filter hides folders with no match');
  await page.fill('#q', 'paradise');
  await page.press('#q', 'Enter');
  await page.waitForSelector('.folder.hit[data-cat="food"][open]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, 'home-6-search.png') });
  assert.equal(await page.locator('.meme').count(), 1);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#panel').open);

  // Edge handle opens it too (keyboard), and the voice yes/no path: "nahi" dismisses a waiting card.
  await page.focus('#edge');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#panel[open]');
  await page.keyboard.press('Escape');
  await page.click('#keys');
  await page.fill('#typed', 'railway ticket from Haryana to Madhya Pradesh');
  await page.press('#typed', 'Enter');
  await page.waitForSelector('.card[data-mode="pending"]');
  await page.fill('#typed', 'nahi');
  await page.press('#typed', 'Enter');
  await page.waitForSelector('#idle');
  await page.fill('#typed', 'railway ticket from Haryana to Madhya Pradesh');
  await page.press('#typed', 'Enter');
  await page.waitForSelector('.card[data-mode="pending"]');
  await page.fill('#typed', 'haan book karo');
  await page.press('#typed', 'Enter');
  await page.waitForFunction(() => window.bolkhata.cards().sessions.length === 2);

  // Dark mode, for the record.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: path.join(shots, 'home-7-dark.png') });

  // A fallback: /api/card missing (404) shows the words in a note card.
  await ctx.unroute('**/api/card');
  await page.fill('#typed', 'call Ramesh at five');
  await page.press('#typed', 'Enter');
  await page.waitForFunction(() => document.querySelector('#cardTitle')?.textContent === 'call Ramesh at five');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'no sideways scroll');
  assert.deepEqual(errors, []);
  console.log('home e2e: ok. Screenshots in', path.resolve(shots));
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser.close();
  srv.kill();
}
process.exit(failed ? 1 : 0);
