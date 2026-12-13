// Headless end-to-end run of the real app in Chrome. No keys, no network beyond localhost.
// The microphone and the on-device model are replaced by fakes with the browser APIs' shapes (SpeechRecognition with
// processLocally/phrases/available/install, LanguageModel with availability/create/prompt), so the real continuous
// listening session (voice.js), the two halves of home and the AI fallback all run. The mic is a silent fake device, so
// a sentence ends the way it does on a phone with a quiet room: about 1.2 s after the last new word (voice.js VAD).
// window.__say() is the recognizer writing words; window.bolkhata.stream() plays a sentence word by word through the same
// hooks (onInterim, then onUtterance); window.bolkhata.hear() is one finished sentence (onUtterance).
// Usage: CHROME=<path to chrome> node test/e2e.mjs [--shots docs/screenshots]
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = process.env.PORT || 8099;
const URL = process.env.URL || `http://localhost:${PORT}/`;
const CHROME = process.env.CHROME || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const srv = process.env.URL ? null : spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), WISPR_API_KEY: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '', WHATSAPP_TOKEN: '', WHATSAPP_PHONE_NUMBER_ID: '', WHATSAPP_WABA_ID: '', WHATSAPP_VERIFY_TOKEN: '', WHATSAPP_APP_SECRET: '' }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));

// A silent microphone: 2 s of 16 kHz mono zeros, looped by Chrome's fake capture device.
const silence = path.join(os.tmpdir(), 'bolkhata-e2e-silence.wav');
{
  const n = 32000, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  fs.writeFileSync(silence, b);
}

const FAKES = () => {
  window.__recs = [];
  class FakeSR {
    constructor() { this.processLocally = false; this.phrases = []; window.__recs.push(this); }
    start() { this.started = true; window.__lastRec = this; }
    stop() { const f = this.onend; this.onend = null; f?.(); }
    abort() { this.stop(); }
  }
  FakeSR.available = async (o) => { window.__asked = o; return window.__localState || 'available'; };
  FakeSR.install = async () => true;
  window.SpeechRecognition = FakeSR; window.webkitSpeechRecognition = FakeSR;
  window.SpeechRecognitionPhrase = class { constructor(p, b) { this.phrase = p; this.boost = b; } };
  // Like a continuous recognizer: results pile up; a result still being written is replaced, a final one stays.
  window.__say = (text, isFinal = false) => {
    const r = window.__lastRec, res = (r.__res ||= []), item = Object.assign([{ transcript: text }], { isFinal });
    if (res.length && !res.at(-1).isFinal) res[res.length - 1] = item; else res.push(item);
    r.onresult({ resultIndex: res.length - 1, results: res.slice() });
  };
  window.__end = () => window.__lastRec.stop();
  const session = { prompt: async () => JSON.stringify(window.__aiReply || { kind: 'none' }), clone: async () => session, destroy() {} };
  window.LanguageModel = { availability: async () => 'available', create: async () => session };
};

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${silence}`] });
const errors = [];
// The server here has no AI key, so api/ask answers 503 on purpose (the app then says it cannot answer): not an error.
const watch = (page) => { page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && !(m.location()?.url || '').endsWith('/api/ask') && errors.push('console: ' + m.text())); };
/** Opens the app as a shop that has already been set up: the first run shows onboarding, which is marked done here. */
async function boot(p, { check } = {}) {
  await p.goto(URL); await p.waitForSelector('#onboard[open], #split');
  if (await p.locator('#onboard[open]').count()) {
    await check?.();
    await p.evaluate(() => { const s = window.bolkhata.state(); s.settings.onboarded = true; localStorage.setItem('bolkhata.v2', JSON.stringify(s)); });
    await p.reload();
  }
  await p.waitForSelector('#tDue');
}
const noSideways = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
/** Every dock tab on screen is a 48 px target with its whole label (none cut off with an ellipsis). */
const dockOk = (p) => p.evaluate(() => [...document.querySelectorAll('.dock .nav')].filter((b) => b.offsetParent)
  .every((b) => { const t = b.querySelector('span:last-child'), r = b.getBoundingClientRect(); return t.scrollWidth <= t.clientWidth && r.width >= 48 && r.height >= 48; }));
/** Where the two halves of home and the card slot are: they must never move or change size. */
const halves = (p) => p.evaluate(() => ['#spTop', '#spBot', '#spBot .sp-stack', '#spRow'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(','); }).join(' | '));
const split = (p) => p.evaluate(() => window.bolkhata.split());
const done = [];
const step = (name) => done.push(name);

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'hi-IN', acceptDownloads: true, permissions: ['microphone'] });
await ctx.addInitScript(FAKES);
const page = await ctx.newPage(); watch(page);
try {
  // 0. First run: full-screen onboarding asks for the shop by talking, then a real shop starts with an empty ledger.
  //    Works against the stub (finishes at once) and against the real onboard.js (asks lang, shop, owner, UPI).
  {
    const oc = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'hi-IN' });
    await oc.addInitScript(FAKES);
    const op = await oc.newPage(); watch(op);
    try {
      await op.goto(URL); await op.waitForSelector('#onboard[open]');
      assert.ok(await op.locator('#obPunch').isVisible(), 'the whole screen is the start button');
      assert.ok(await op.locator('#obSkip').isVisible(), 'skip is visible');
      for (const id of ['#obFresh', '#obDemoK', '#obDemoR']) assert.ok(await op.locator(id).isVisible(), `${id} on the first screen`);
      await op.evaluate(() => { window.bolkhata.state().settings.speak = false; });
      if (shots) { await op.waitForTimeout(1600); await op.screenshot({ path: `${shots}/00-onboarding.png` }); }
      await op.click('#obPunch');
      const ANSWERS = { lang: 'हिंदी', shop: 'श्री गणेश किराना', owner: 'रमेश', upi: 'ramesh@oksbi' };
      let asked = 0;
      for (let i = 0; i < 10; i++) {
        const ob = await op.evaluate(() => window.bolkhata.onboarding());
        if (!ob) break;
        if (!ob.step) { await op.waitForTimeout(100); continue; }
        asked++;
        assert.ok((await op.textContent('#obShow')).length > 0, 'the question is written large');
        if (asked === 2 && shots) { await op.waitForTimeout(300); await op.screenshot({ path: `${shots}/15-onboarding-question.png` }); }
        await op.evaluate((t) => window.bolkhata.hear(t), ANSWERS[ob.step] || 'बाद में');
        await op.waitForTimeout(120);
      }
      if (await op.evaluate(() => !!window.bolkhata.onboarding())) await op.click('#obSkip');
      await op.waitForFunction(() => !document.querySelector('#onboard').open); await op.waitForSelector('#split');
      const os = await op.evaluate(() => window.bolkhata.state());
      assert.equal(os.settings.onboarded, true);
      assert.equal(os.customers.length + os.entries.length, 0, 'a real shop starts with an empty ledger');
      if (asked) {
        assert.match(os.settings.shop, /गणेश/); assert.match(os.settings.owner, /रमेश/); assert.equal(os.settings.vpa, 'ramesh@oksbi');
        assert.equal(await op.textContent('#shopName'), os.settings.shop);
      }
      await op.reload(); await op.waitForSelector('#split'); assert.equal(await op.locator('#onboard[open]').count(), 0, 'onboarding stays done');
      step(`onboarding (${asked} questions)`);
    } finally { await oc.close(); }
  }

  await page.goto(URL); await page.evaluate(() => localStorage.clear()); await boot(page);
  await page.evaluate(() => { window.bolkhata.state().settings.speak = false; }); // replies are still logged in __spoken
  const shot = async (n, o = {}) => { if (!shots) return; await page.waitForTimeout(350); await page.screenshot({ path: `${shots}/${n}.png`, ...o }); };
  const hear = async (t, meta) => { await page.evaluate(([x, m]) => window.bolkhata.hear(x, m), [t, meta]); await page.waitForTimeout(150); };
  const say = (t, fin = false) => page.evaluate(([x, f]) => window.__say(x, f), [t, fin]);
  const spoken = () => page.evaluate(() => window.__spoken.at(-1)?.text);
  const pickLang = async (code) => { await page.click('#langBtn'); await page.click(`#sheet [data-lang=${code}]`); await page.waitForFunction((c) => document.documentElement.lang === c, code); };
  const S = () => page.evaluate(() => window.bolkhata.state());
  const bal = (no) => page.evaluate((no) => { const s = window.bolkhata.state(); const c = s.customers.find((x) => x.no === no); return s.entries.filter((e) => e.customerId === c.id).reduce((a, e) => a + (e.type === 'credit' ? e.amount : -e.amount), 0); }, no);
  const entries = async () => (await S()).entries.length;
  const todayCount = () => page.evaluate(() => { const d = new Date().toDateString(); return window.bolkhata.state().entries.filter((e) => new Date(e.at).toDateString() === d).length; });
  /** The card in the bottom half is in this mode ('count', 'wait', 'fill', 'preview', 'order') or gone (null). */
  const card = (mode) => page.waitForFunction((m) => window.bolkhata.split().card === m, mode, { timeout: 6000 });
  const listening = () => page.evaluate(() => window.bolkhata.listening());
  const home = async () => { await page.evaluate(() => window.bolkhata.go('home')); await page.waitForSelector('#split'); };

  // 1. Home is two halves: on top today's money and the greeting, below a calm "speak" cue. It listens by itself once the
  //    microphone is allowed: no tap starts a sentence. Faces live on Customers.
  {
    assert.ok(await page.locator('#split').isVisible());
    const [top, bot] = await page.evaluate(() => ['#spTop', '#spBot'].map((s) => document.querySelector(s).getBoundingClientRect().height));
    assert.ok(top > bot && top / (top + bot) > 0.5 && top / (top + bot) < 0.6, `top about 55% (${Math.round(top)} / ${Math.round(bot)})`);
    assert.match(await page.textContent('#tDue'), /^₹[\d,]+$/); assert.match(await page.textContent('#tCredit'), /^₹/); assert.match(await page.textContent('#tPaid'), /^₹/);
    assert.ok((await page.locator('#greet').innerHTML()).length > 0, 'greeting mounted');
    assert.equal(await page.locator('#demoBar').isVisible(), false);
    assert.equal(await page.locator('.dock #mic').isVisible(), false, 'no second mic on home');
    await page.waitForFunction(() => window.bolkhata.listening().state === 'on');
    assert.equal(await page.getAttribute('#spMic', 'data-state'), 'on', 'the quiet mic shows it is listening');
    assert.equal(await page.textContent('#spCue'), 'बोलिए, मैं सुन रहा हूँ');
    assert.deepEqual(await split(page), { top: 'idle', say: null, ask: null, card: null, kind: null, mic: 'on', undo: false, countdown: { running: false, held: false, left: 0 } });
    await shot('01-dashboard'); await shot('40-split-idle');
    await page.click('[data-go=customers]'); await page.waitForSelector('#custList');
    assert.equal(await page.locator('#custList .ftile[data-cust]').count(), 7);
    assert.ok(await page.locator('#dueCard .cash .money.note').count() > 0, 'total due drawn as notes');
    await page.waitForFunction(() => window.bolkhata.listening().state === 'paused', null, { timeout: 3000 });
    await shot('18-customers');
    await page.click('#brand'); await page.waitForSelector('#split');
    await page.waitForFunction(() => window.bolkhata.listening().state === 'on', null, { timeout: 3000 });
    step('two-half home, listening by itself, rests on other screens');
  }

  // 2. The microphone path: the on-device recognizer with the customers' names as phrases. While the owner speaks the top
  //    half shows what is understood and the bottom half a draft card; nothing is saved from words still coming in. The
  //    sentence ends at the endpoint (about 1.2 s with no new words); the card's ring runs; "haan" saves at once.
  {
    assert.equal(await page.evaluate(() => window.__lastRec.processLocally), true, 'processLocally set');
    assert.ok(await page.evaluate(() => window.__lastRec.phrases.length) >= 7, 'customer names sent as phrases');
    assert.deepEqual(await page.evaluate(() => window.__asked), { langs: ['hi-IN'], processLocally: true });
    const box0 = await halves(page);
    const m0 = await bal(5), n0 = await entries();
    await say('Meena ko do kilo');
    await page.waitForFunction(() => window.bolkhata.split().top === 'live');
    assert.equal(await page.getAttribute('#spTop', 'data-kind'), 'credit');
    assert.equal(await page.getAttribute('#spTop', 'data-firm'), '', 'not firm before the deal word');
    assert.equal(await page.locator('#spScene .face .fno').textContent(), '5', 'her face appears before the verb');
    assert.equal((await split(page)).card, 'preview', 'a draft card below');
    await say('Meena ko do kilo cheeni nabbe rupaye udhaar', true);
    assert.equal(await page.getAttribute('#spTop', 'data-firm'), '1');
    assert.equal(await page.locator('#spScene .st-amt').textContent(), '₹90');
    assert.equal(await page.locator('#spScene .money[data-v="50"]').count(), 1);
    assert.equal(await entries(), n0, 'nothing saved while speaking');
    await shot('10-live-stage-credit'); await shot('41-split-speaking');
    assert.equal(await halves(page), box0, 'the halves do not move while speaking');
    await card('count');
    assert.equal(await page.textContent('#cAmt'), '₹90'); assert.equal(await page.textContent('#eNo'), '5');
    assert.equal(await page.locator('#spCard .cdring:not([hidden]) .ring-n').count(), 1, 'the countdown ring');
    assert.equal(await page.locator('#spCancel').count(), 1, 'cancel is there');
    const x = await page.locator('#spCancel').boundingBox();
    assert.ok(x.width >= 64 && x.height >= 64, `cancel is a 64 px target (${x.width}x${x.height})`);
    assert.equal(await halves(page), box0, 'the halves do not move when the card comes');
    await shot('42-split-card');
    await hear('haan');
    await card(null);
    assert.equal(await bal(5), m0 + 90);
    assert.equal(await page.locator('.printwrap .printed').count(), 1, 'the ticket is printed');
    assert.equal((await split(page)).undo, true, 'undo is offered');
    assert.match(await page.textContent('#spSay'), /मीना देशमुख के खाते में ₹90 उधार लिखा/, 'what was saved, written on top');
    assert.equal(await halves(page), box0, 'the halves do not move after the save');
    step('mic: on-device + phrases, understanding on top, draft card, endpoint, ring, haan');
  }

  // 2a. Options while speaking: a row of chips appears on the first words without moving anything; tapping a face pins it
  //     as a hint (visibly) and listening goes on; the sentence's reading uses it. Once the card waits, the same chips
  //     change the card: another face, another amount.
  {
    await page.evaluate(() => { window.bolkhata.vad.endSilenceMs = 3000; }); // time to tap between words on a slow machine
    try {
      await say('do sau rupaye');
      await page.waitForSelector('#rail .hint');
      const rail = await page.locator('#rail').boundingBox();
      assert.ok(rail.height >= 120 && rail.height <= 132, `the rail has a fixed height (${rail.height})`);
      const sizes = await page.$$eval('#rail .hint', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; }));
      assert.ok(sizes.every(([w, h]) => w >= 48 && h >= 48), 'every chip is a 48 px touch target');
      assert.ok(await page.locator('#rail .h-person').count() >= 1 && await page.locator('#rail .h-person').count() <= 3, 'up to 3 faces');
      assert.equal(await page.locator('#rail [data-hint="amount:200"]').count(), 1, 'the heard amount is offered');
      const box0 = await halves(page);
      const key = await page.getAttribute('#rail .h-person', 'data-hint');
      const pinned = key.split(':')[1];
      await page.click(`#rail [data-hint="${key}"]`);
      assert.equal(await page.getAttribute(`#rail [data-hint="${key}"]`, 'aria-pressed'), 'true', 'the face is pinned');
      assert.equal(await page.locator(`#rail [data-hint="${key}"] .pinmark`).count(), 1, 'pinned is visible, not colour alone');
      assert.equal((await listening()).state, 'on', 'listening goes on');
      assert.deepEqual(await page.evaluate(() => window.bolkhata.hints()), { customerId: pinned });
      await page.click(`#rail [data-hint="${key}"]`);
      assert.equal(await page.getAttribute(`#rail [data-hint="${key}"]`, 'aria-pressed'), 'false', 'a second tap unpins');
      await page.click(`#rail [data-hint="${key}"]`);
      await say('do sau rupaye udhaar likh do', true);
      assert.equal(await halves(page), box0, 'nothing moves while chips and words change');
      assert.equal(await page.locator(`#rail [data-hint="${key}"][aria-pressed=true]`).count(), 1, 'a pinned chip stays');
      await shot('24-suggestion-rail');
      await card('count');
      const who = (await S()).customers.find((c) => c.id === pinned);
      assert.equal(await page.textContent('#eNo'), String(who.no), 'the reading used the pinned face');
      assert.equal(await page.textContent('#cAmt'), '₹200');
      assert.deepEqual(await page.evaluate(() => window.bolkhata.hints()), {}, 'hints are spent');
      assert.equal(await page.getAttribute(`#rail [data-hint="person:${pinned}"]`, 'aria-pressed'), 'true', 'the chip that is on the card is marked');
      const other = await page.getAttribute('#rail .h-person[aria-pressed=false]', 'data-hint');
      await page.click(`#rail [data-hint="${other}"]`);
      await card('count');
      assert.equal(await page.textContent('#eNo'), String((await S()).customers.find((c) => c.id === other.split(':')[1]).no), 'a face on top changes the card');
      assert.equal(await halves(page), box0);
      await hear('nahi'); await card(null);
      assert.match(await page.textContent('#spSay'), /रद्द किया/);
    } finally { await page.evaluate(() => { window.bolkhata.vad.endSilenceMs = 1200; }); }
    step('options: chips while speaking, pin a face, reading uses it, chips change the waiting card');
  }

  // 2b. The draft card can be taken while the words are still coming: a tap ends the sentence now (voice.js endSentence),
  //     then it is read as usual. The x cancels.
  {
    const n0 = await entries();
    await say('Lakshmi ko chaalis rupaye udhaar');
    await card('preview');
    await page.click('#spTicket');
    await card('count');
    assert.equal(await page.textContent('#eNo'), '7'); assert.equal(await page.textContent('#cAmt'), '₹40');
    await page.click('#spCancel'); await card(null);
    assert.equal(await entries(), n0, 'the x saves nothing');
    step('tap the draft card to end the sentence; x cancels');
  }

  // 3. A streamed payment (speech-like, word by word): green, "ne" read as payment before the verb; the ring runs out and it
  //    saves by itself; the visible undo takes it back. Then "nahi" cancels another before its ring runs out.
  {
    const box0 = await halves(page);
    const i0 = await bal(3), n0 = await entries();
    const s1 = page.evaluate(() => window.bolkhata.stream('Imran ne paanch sau jama kiye', 160)).catch((e) => e);
    await page.waitForFunction(() => window.bolkhata.sense()?.kind === 'payment');
    assert.equal(await page.getAttribute('#spTop', 'data-kind'), 'payment');
    await page.waitForFunction(() => document.querySelector('#spTop').dataset.firm === '1');
    await shot('11-live-stage-payment');
    await s1; await card('count');
    assert.equal(await page.locator('#spTicket.k-payment').count(), 1);
    assert.equal(await halves(page), box0);
    await card(null); // about 3 s later: saved by itself
    assert.equal(await entries(), n0 + 1, 'saved after the countdown');
    assert.equal(await bal(3), i0 - 500);
    assert.ok(await page.locator('#spUndo').isVisible(), 'a visible undo');
    await page.click('#spUndo');
    await page.waitForFunction((n) => window.bolkhata.state().entries.length === n, n0);
    assert.match(await spoken(), /पिछली एंट्री हटा दी/);
    await page.waitForFunction(() => !document.querySelector('#spUndo'));
    await page.evaluate(() => window.bolkhata.stream('Imran ne paanch sau jama kiye', 40));
    await card('count'); await hear('nahi'); await card(null);
    assert.equal(await entries(), n0, '"nahi" saved nothing');
    assert.equal(await halves(page), box0);
    step('stream: payment saves after the ring, undo button, nahi cancels');
  }

  // 4. The ring waits while the owner speaks: "haan" said over a counting card is heard, and saves at once. Spoken
  //    "galat" right after a save takes it back.
  {
    const r0 = await bal(1);
    await hear('Ramesh bhau, do kilo chawal, ek sau bees, udhaar mein likh do'); await card('count');
    assert.equal(await page.textContent('#cAmt'), '₹120'); assert.equal(await page.textContent('#eNo'), '1');
    assert.match(await page.textContent('#cNote'), /2 kg चावल/); assert.match(await page.getAttribute('#spTicket .what .cat', 'title'), /राशन/);
    assert.equal(await page.locator('#cCash .money').count(), 2, '₹100 + ₹20 on the ticket');
    await page.evaluate(() => { window.bolkhata.vad.endSilenceMs = 6000; }); // a long "haaan": the endpoint comes late
    try {
      await say('haan');
      await page.waitForFunction(() => window.bolkhata.split().countdown.held, null, { timeout: 2000 });
      await page.waitForTimeout(3500);
      assert.equal(await bal(1), r0, 'held while speaking: not saved by the ring');
      assert.equal((await split(page)).countdown.held, true);
      await page.evaluate(() => window.bolkhata.endSentence());
      await card(null); // the end of the sentence: "haan" saves
    } finally { await page.evaluate(() => { window.bolkhata.vad.endSilenceMs = 1200; }); }
    assert.equal(await bal(1), r0 + 120); assert.match(await spoken(), new RegExp(`उधार लिखा। अब बाकी ₹${r0 + 120}।`));
    await hear('Ramesh ko 5 rupaye udhaar'); await card('count'); await hear('haan'); await card(null);
    assert.equal(await bal(1), r0 + 125);
    await hear('galat'); await page.waitForFunction((b) => { const s = window.bolkhata.state(); const c = s.customers.find((x) => x.no === 1); return s.entries.filter((e) => e.customerId === c.id).reduce((a, e) => a + (e.type === 'credit' ? e.amount : -e.amount), 0) === b; }, r0 + 120);
    assert.match(await spoken(), /पिछली एंट्री हटा दी/);
    await page.click('[data-go=customers]'); await page.click(`#custList [data-cust="${(await S()).customers.find((c) => c.no === 1).id}"]`); await page.waitForSelector('#custHero');
    assert.equal(await page.textContent('#ledger .row .tno'), String(await todayCount()), 'ticket number = entries of the day');
    await page.waitForTimeout(1300);
    await shot('03-saved-ledger'); step('ring holds while speaking, haan over it, galat undoes');
  }

  // 5. Notes pad: build ₹120 by tapping notes, take one back, save by tapping
  const r0 = await bal(1);
  await page.click('[data-new-entry=credit]'); await page.waitForSelector('#ePad');
  for (const v of [100, 20, 20]) await page.click(`#ePad [data-note="${v}"]`);
  assert.equal(await page.inputValue('#eAmt'), '140');
  await page.click('#eTray .money[data-v="20"]'); assert.equal(await page.inputValue('#eAmt'), '120');
  await shot('12-notes-pad');
  await page.click('#okBtn'); await page.waitForSelector('#custHero'); assert.equal(await bal(1), r0 + 120); step('notes pad');

  // 6. Face photo from the camera input, kept across reloads (IndexedDB)
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#custHero [data-photo]')]);
  await fc.setFiles({ name: 'face.png', mimeType: 'image/png', buffer: fs.readFileSync('icons/icon-192.png') });
  await page.waitForSelector('#custHero .face img');
  const ramesh = (await S()).customers.find((c) => c.no === 1).id;
  await page.reload(); await page.waitForSelector('#custHero .face img'); step('photo');
  await page.evaluate(() => { window.bolkhata.state().settings.speak = false; });

  // 7. Something missing: the card shows the gap and one short question is written on top (and spoken); the faces to pick
  //    from are the options under it, and the next sentence fills it. Tapping a card that is missing something opens the
  //    full card, where the face can be picked by tapping.
  {
    await home();
    await hear('udhaar 60'); await card('fill');
    assert.match((await split(page)).ask, /किस ग्राहक का/, 'one short question on top');
    assert.match(await spoken(), /किस ग्राहक का/, 'and spoken');
    assert.equal(await page.textContent('#cName'), 'कौन?');
    assert.ok(await page.locator('#rail .h-person').count() >= 1, 'faces to pick from under the question');
    await shot('48-split-question');
    await hear('Lakshmi'); await card('count');
    assert.equal(await page.textContent('#eNo'), '7', 'the next sentence filled it'); assert.equal(await page.textContent('#cAmt'), '₹60');
    await hear('nahi'); await card(null);
    await hear('udhaar 60'); await card('fill');
    await page.click('#spTicket'); await page.waitForSelector('#entryForm');
    await page.click('#ePick'); await page.waitForSelector('#pickList');
    await page.click(`#pickList [data-pick="${(await S()).customers.find((c) => c.no === 7).id}"]`);
    await page.waitForFunction(() => document.querySelector('#eNo')?.textContent === '7');
    await page.click('#eCancel'); await page.waitForSelector('#split'); await card(null);
    step('incomplete: question on top, filled by the next sentence; picker on the full card');
  }

  // 8. Typed path: keyboard toggle, search by number, a typed sentence through the same path, saved with a tap on the card
  await page.click('#kbBtn'); await page.fill('#q', '7'); await page.waitForSelector('#results .ftile');
  assert.match(await page.textContent('#results'), /लक्ष्मी/);
  await shot('04-search-number');
  await page.press('#q', 'Enter'); await page.waitForFunction(() => document.querySelector('#custHero .fno')?.textContent === '7');
  await page.click('#kbBtn'); await page.fill('#q', '3 ko 150 udhaar'); await page.press('#q', 'Enter'); await page.waitForSelector('#split'); await card('count');
  assert.equal(await page.textContent('#eNo'), '3'); assert.equal(await page.textContent('#cAmt'), '₹150');
  const r3 = await bal(3); await page.click('#spTicket'); await card(null); assert.equal(await bal(3), r3 + 150); step('typing + tap the card to save');

  // 9. Register by voice -> number 8 on the card; entry and balance by number. A balance is answered on top, large.
  await hear('naya grahak Suresh Pawar phone 98765 43210'); await card('count');
  assert.equal(await page.locator('#spTicket.k-register').count(), 1);
  assert.equal(await page.textContent('#rNo'), '8'); assert.equal(await page.textContent('#cName'), 'Suresh Pawar'); assert.equal(await page.textContent('#cPhone'), '9876543210');
  await shot('05-register-voice');
  await hear('haan'); await card(null); assert.match(await spoken(), /Suresh Pawar को नंबर 8 मिला/);
  await hear('8 number ko 50 rupaye udhaar'); await card('count'); assert.equal(await page.textContent('#eNo'), '8');
  await hear('haan'); await card(null); assert.equal(await bal(8), 50);
  await hear('8 number ka kitna baaki'); assert.match(await spoken(), /Suresh Pawar का ₹50 बाकी है/);
  assert.equal((await split(page)).say, 'answer');
  assert.match(await page.textContent('#spSay .sp-text'), /Suresh Pawar का ₹50 बाकी है/);
  assert.equal(await page.locator('#spSay .face').count(), 1, 'the face with the answer');
  await shot('06-balance-by-number'); step('register + by number + balance on top');

  // 10. Unknown name: the card waits for "haan" (a new customer is never made by the ring alone); undo removes both; a
  //     missing amount is asked and filled; the x cancels.
  await hear('Mohan ko 30 udhaar'); await card('wait');
  assert.equal(await page.textContent('#eNo'), '9'); assert.match(await page.textContent('#eCustHint'), /नया ग्राहक बनेगा/);
  await page.waitForTimeout(3300); assert.equal((await S()).customers.length, 8, 'no ring: not saved by itself');
  await hear('haan'); await card(null); assert.equal((await S()).customers.length, 9);
  await hear('undo'); assert.equal((await S()).customers.length, 8); assert.match(await spoken(), /पिछली एंट्री हटा दी/);
  await hear('Sunita tai ko do kilo atta udhaar'); await card('fill'); assert.match(await spoken(), /कितने रुपये/);
  assert.equal(await page.textContent('#cAmt'), '₹ ?');
  await hear('90'); await card('count'); assert.equal(await page.textContent('#cAmt'), '₹90');
  await hear('haan'); await card(null);
  const before10 = (await S()).entries.length;
  await hear('Ganesh ko 15 udhaar'); await card('count'); await page.click('#spCancel'); await card(null);
  await page.waitForTimeout(3200);
  assert.equal((await S()).entries.length, before10, 'cancel saves nothing'); step('new name waits for haan + undo + amount asked + x');

  // 11. On-device AI: a sentence the rules can't read is rewritten into a command, then shown as usual
  await page.evaluate(() => { window.__aiReply = { kind: 'credit', customer: 'Lakshmi Naik', amount: 70, items: 'kela' }; });
  await hear('arre bhai suno toh'); await card('count');
  assert.equal(await page.textContent('#eNo'), '7'); assert.equal(await page.textContent('#cAmt'), '₹70');
  await hear('nahi'); await card(null); await page.evaluate(() => { window.__aiReply = null; }); step('on-device AI fallback');

  // 12. Hands-free: a tap on the top half pauses (the quiet mic shows it), another resumes; Space does the same; the
  //     recognizer ending by itself never stops listening.
  {
    const n0 = await page.evaluate(() => window.__recs.length);
    await page.evaluate(() => window.__end());
    await page.waitForFunction((n) => window.__recs.length > n, n0, { timeout: 3000 });
    assert.equal((await listening()).state, 'on', 'the recognizer restarted silently');
    await page.click('#spTop', { position: { x: 200, y: 200 } });
    await page.waitForFunction(() => window.bolkhata.listening().state === 'paused');
    assert.equal(await page.getAttribute('#spMic', 'data-state'), 'paused');
    assert.equal(await page.textContent('#spCue'), 'सुनना रुका है। ऊपर छूकर फिर शुरू करें');
    await shot('49-split-paused');
    await page.click('#spTop', { position: { x: 200, y: 200 } });
    await page.waitForFunction(() => window.bolkhata.listening().state === 'on');
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Space'); await page.waitForFunction(() => window.bolkhata.listening().state === 'paused');
    await page.keyboard.press('Space'); await page.waitForFunction(() => window.bolkhata.listening().state === 'on');
    step('hands-free: tap the top half or Space to pause and resume; silent recognizer restarts');
  }

  // 12a. A question no rule answers goes to ask() (/api/ask, faked here): the answer is shown large on top and spoken, with
  //      no card. Offline or without the server's AI, the app says plainly it cannot answer.
  {
    const q = 'kya mujhe kal doodh mangwana chahiye?';
    assert.equal((await page.evaluate((x) => window.bolkhata.interpret(x), q)).intent, 'question');
    let asked = null;
    await page.route('**/api/ask', async (r) => { asked = JSON.parse(r.request().postData()); await new Promise((res) => setTimeout(res, 300)); await r.fulfill({ json: { answer: 'हाँ, कल 10 लीटर दूध मँगवा लीजिए। पिछले हफ़्ते रोज़ 8 लीटर बिका।', lang: 'hi' } }); });
    const box0 = await halves(page);
    await hear(q);
    await page.waitForFunction(() => window.bolkhata.split().say === 'answer', null, { timeout: 5000 });
    assert.equal(asked.question, q); assert.equal(asked.lang, 'hi'); assert.ok(asked.context, 'the shop\'s numbers go with it');
    assert.match(await page.textContent('#spSay'), /कल 10 लीटर दूध/);
    assert.match(await spoken(), /कल 10 लीटर दूध/);
    assert.equal((await split(page)).card, null, 'no card for a question');
    assert.equal(await halves(page), box0);
    await shot('43-split-answer');
    await page.unroute('**/api/ask');
    await hear('GST kya hota hai?'); // the server has no AI key here (503)
    await page.waitForFunction(() => /जवाब अभी नहीं दे सकता/.test(document.querySelector('#spSay').textContent), null, { timeout: 15000 });
    assert.match(await spoken(), /जवाब अभी नहीं दे सकता/);
    step('a question: ask() answers on top and aloud; no answer said plainly');
  }

  // 13. Calendar, reminder with UPI + WhatsApp + share, dues, Marathi, English
  await hear('is hafte ka hisaab'); assert.match(await spoken(), /इस हफ़्ते ₹[\d,]+ उधार गया/);
  assert.match(await page.textContent('#spSay .sp-text'), /इस हफ़्ते ₹[\d,]+ उधार गया/, 'the totals answered on top');
  await page.click('#spSay .sp-go'); await page.waitForSelector('#calWeek');
  assert.equal(await page.locator('#calWeek .wrow').count(), 7); await page.waitForSelector('#dayList .row');
  await shot('07-calendar-week');
  await hear('is mahine ka hisaab'); await page.click('#spSay .sp-go'); await page.waitForSelector('#calMonth'); assert.equal(await page.locator('#calMonth .day').count(), 42);
  await page.locator('#calMonth .day.today').click(); await page.waitForSelector('#dayList .row');
  await shot('08-calendar-month');
  const was = await page.evaluate(() => { const s = window.bolkhata.state().settings; const w = { owner: s.owner, phone: s.phone }; s.owner = 'सुनील'; s.phone = '9876543210'; return w; });
  const rb = await bal(1);
  await hear('Ramesh ko yaad dilao'); await page.waitForSelector('#remText');
  // signed by the owner, with the shop phone, on its own line in the sheet and in the WhatsApp text
  assert.ok((await page.textContent('#remText')).endsWith('\n— सुनील, 98765 43210'), 'reminder signed by the owner');
  assert.ok(decodeURIComponent((await page.getAttribute('#remWa', 'href')).split('text=')[1]).endsWith('\n— सुनील, 98765 43210'), 'WhatsApp text signed');
  assert.match(await page.textContent('#remText'), /नमस्कार रमेश पाटील/);
  assert.match(await page.textContent('#upiLink'), new RegExp(`^upi://pay\\?pa=shreeganesh%40upi&pn=Shree%20Ganesh%20Kirana&am=${rb}\\.00`));
  // the text carries the https pay page in Ramesh's language: WhatsApp does not make upi:// tappable
  assert.ok((await page.textContent('#remText')).includes(` https://bolkhata-in.fly.dev/pay?pa=shreeganesh%40upi&pn=Shree%20Ganesh%20Kirana&am=${rb}.00&tn=BolKhata%20udhaar&l=mr `), 'the reminder links the pay page');
  assert.match(await page.getAttribute('#remWa', 'href'), /^https:\/\/wa\.me\/919800000001\?text=/);
  assert.ok(await page.locator('#remShare').isVisible());
  await shot('09-reminder');
  await page.click('#sheet [data-close]');
  await page.evaluate((w) => Object.assign(window.bolkhata.state().settings, w), was);
  await hear('sabka kitna baaki hai'); assert.match(await spoken(), /^कुल ₹[\d,]+ बाकी है, 8 ग्राहकों पर/);
  await hear('सुनीता ताईंचे किती बाकी आहे'); assert.match(await spoken(), /सुनीता जाधव यांचे ₹\d+ बाकी आहे/);
  await pickLang('en'); assert.equal(await page.textContent('[data-go=customers] span:last-child'), 'Customers');
  await hear('How much does Meena owe'); assert.match(await spoken(), /Meena Deshmukh owes ₹\d+/);
  await pickLang('hi'); step('calendar, reminder, dues, mr, en');

  // 13d. The pay page a reminder links to: the button opens the UPI deep link, the QR code holds that link, the amount is
  //      drawn big, the UPI ID copies; a link it cannot pay shows a plain error and nothing to pay with. Until the server
  //      routes /pay to pay.html, the test serves the file itself under the server's own security headers.
  {
    const U = globalThis.URL, payPath = new U('pay', URL).pathname;
    const pc = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['clipboard-read', 'clipboard-write'] });
    const pp = await pc.newPage(); watch(pp);
    const routed = (await fetch(new U('pay', URL))).status === 200;
    if (!routed) {
      const h = (await fetch(URL)).headers;
      const headers = { 'content-type': 'text/html; charset=utf-8' };
      for (const k of ['content-security-policy', 'permissions-policy', 'x-content-type-options', 'referrer-policy', 'cross-origin-opener-policy']) if (h.get(k)) headers[k] = h.get(k);
      await pp.route((u) => u.pathname === payPath, (r) => r.fulfill({ status: 200, headers, body: fs.readFileSync('pay.html') }));
      console.log('note: the server does not route /pay yet, so the e2e serves pay.html itself');
    }
    try {
      const UPI = await import('../src/upi.js'), QR = await import('../src/qr.js');
      const pay = { vpa: 'shreeganesh@upi', payee: 'Shree Ganesh Kirana', amount: 1240.5 };
      await pp.goto(UPI.payLink({ ...pay, lang: 'hi', base: URL })); await pp.waitForSelector('#pay[data-state=ok]');
      const deep = UPI.upiLink(pay);
      assert.equal(await pp.getAttribute('#payBtn', 'href'), deep, 'the button opens the UPI deep link');
      assert.equal(await pp.textContent('#payAmt'), '₹1,240.50');
      assert.equal(await pp.textContent('#payee'), 'Shree Ganesh Kirana');
      assert.equal(await pp.evaluate(() => document.documentElement.lang), 'hi');
      assert.ok(await pp.locator('.pay-cash .money.note').count() >= 3, 'the amount as notes');
      const d = QR.qrSVG(QR.qrCode(deep)).match(/ d="([^"]+)"/)[1];
      assert.equal(await pp.getAttribute('svg#payQr path', 'd'), d, 'the QR code holds the deep link');
      const btn = await pp.locator('#payBtn').boundingBox();
      assert.ok(btn.height >= 48 && btn.width >= 280, `one large button (${btn.width}x${btn.height})`);
      await pp.click('#payCopy');
      await pp.waitForFunction(() => document.querySelector('#payStatus').textContent.length > 0);
      assert.equal(await pp.evaluate(() => navigator.clipboard.readText()), 'shreeganesh@upi', 'the UPI ID is copied');
      assert.equal(await noSideways(pp), 0);
      if (shots) {
        await pp.waitForTimeout(1200); await pp.screenshot({ path: `${shots}/37-pay.png`, fullPage: true });
        await pp.setViewportSize({ width: 1280, height: 860 }); await pp.waitForTimeout(300); await pp.screenshot({ path: `${shots}/38-pay-desktop.png` });
        await pp.setViewportSize({ width: 390, height: 844 });
      }
      await pp.goto(new U('pay?pa=not-an-id&pn=Shree&am=0&l=ta', URL).href); await pp.waitForSelector('#pay[data-state=bad]');
      assert.equal(await pp.getAttribute('#pay', 'data-errors'), 'pa am');
      assert.equal(await pp.textContent('#payBad'), 'இந்தப் பேமெண்ட் லிங்க் சரியில்லை.');
      assert.equal(await pp.locator('#payBtn, #payQr, #payCopy').count(), 0, 'nothing to pay with');
      if (shots) await pp.screenshot({ path: `${shots}/39-pay-error.png` });
      step(`pay page: deep link, QR, amount, copy, plain error${routed ? '' : ' (pay.html served by the test)'}`);
    } finally { await pc.close(); }
  }

  // 13a. Languages: the app follows the speaker. A sentence in Tamil script switches the whole app to Tamil at once;
  //      the AI listener's detection (Bengali, p 0.92) does the same, and its English copy lands a sentence the native
  //      rules miss, with the reply in Bengali. The picker shows all 11 languages in their own scripts.
  await page.click('#langBtn'); await page.waitForSelector('#sheet .langgrid');
  assert.equal(await page.locator('#sheet .langgrid [data-lang]').count(), 11, 'all 11 languages in the picker');
  await shot('21-language-picker');
  await page.click('#sheet [data-close]'); await page.waitForFunction(() => !document.querySelector('#sheet').open);
  await hear('ரமேஷ் எவ்வளவு பாக்கி');
  await page.waitForFunction(() => document.documentElement.lang === 'ta');
  assert.match(await page.textContent('#langBtn'), /த/);
  assert.match(await page.textContent('[data-go=customers] span:last-child'), /[஀-௿]/, 'Tamil labels');
  await shot('22-tamil-home');
  await hear('ঝঝঝ', { lang: 'bn', prob: 0.92, english: 'Give Ramesh 200 rupees credit' });
  await page.waitForFunction(() => document.documentElement.lang === 'bn');
  await card('count');
  assert.match(await page.textContent('#spTicket .kw'), /[ঀ-৿]/, 'the card is in Bengali');
  assert.equal(await page.textContent('#cAmt'), '₹200');
  await hear('no'); await card(null);
  await pickLang('hi');
  step('languages: follow the speaker, AI english fallback, picker');

  // 13c. Language confirmation: the AI listener's guess (voice.js onLangHeard) is named quietly while it is unsure, then
  //      the whole app switches once it is sure and the recognizer restarts in that language. A language heard but never
  //      confirmed by the end of the sentence gives way to the owner's default language.
  {
    await home();
    await page.evaluate(() => { window.bolkhata.vad.endSilenceMs = 8000; }); // one long sentence
    try {
      await say('Ramesh');
      await page.evaluate(() => window.bolkhata.langHeard({ lang: 'ta', prob: 0.55, ms: 2500 }));
      assert.equal(await page.getAttribute('#langNote', 'data-state'), 'wait');
      assert.equal(await page.textContent('#langNote'), 'தமிழ்', 'the language is named in its own script');
      assert.equal(await page.evaluate(() => document.documentElement.lang), 'hi', 'not switched while unsure');
      assert.equal(await page.locator('dialog[open]').count(), 0, 'no modal');
      await shot('25-language-confirming');
      const recs0 = await page.evaluate(() => window.__recs.length);
      await page.evaluate(() => window.bolkhata.langHeard({ lang: 'ta', prob: 0.91, ms: 2600 }));
      await page.waitForFunction(() => document.documentElement.lang === 'ta');
      assert.equal((await listening()).state, 'on', 'still listening after the switch');
      await page.waitForFunction((n) => window.__recs.length > n && window.__lastRec.lang === 'ta-IN', recs0, { timeout: 3000 });
      assert.equal(await page.getAttribute('#langNote', 'data-state'), 'done');
      // a pause lets go of the sentence being said
      await page.evaluate(() => window.bolkhata.toggleListening()); await page.waitForFunction(() => window.bolkhata.listening().state === 'paused');
      await page.evaluate(() => window.bolkhata.toggleListening()); await page.waitForFunction(() => window.bolkhata.listening().state === 'on');
    } finally { await page.evaluate(() => { window.bolkhata.vad.endSilenceMs = 1200; }); }
    assert.equal((await split(page)).card, null);
    await pickLang('hi');
    await page.evaluate(() => { window.bolkhata.state().settings.defaultLang = 'en'; }); await home();
    await page.waitForFunction(() => window.bolkhata.listening().state === 'on');
    await say('achha'); // the AI's guess comes while the sentence is being said
    await page.evaluate(() => window.bolkhata.langHeard({ lang: 'bn', prob: 0.5, ms: 2600 }));
    await say('achha theek hai', true);
    await page.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: 6000 }); // the endpoint settles it
    assert.equal(await page.textContent('[data-go=customers] span:last-child'), 'Customers', 'unconfirmed: the default language (English)');
    await page.evaluate(() => { window.bolkhata.state().settings.defaultLang = 'hi'; });
    await pickLang('hi');
    step('language confirmation: named while unsure, switch + restart when sure, default when never sure');
  }

  // 13b. Day end: two more payments, then "aaj ka hisaab band karo" prints today's receipt, spoken and written; nothing changes
  for (const t of ['Imran ne 500 jama kiye', 'Meena ne 100 jama kiye']) { await hear(t); await card('count'); assert.equal(await page.locator('#spTicket.k-payment').count(), 1); await hear('haan'); await card(null); }
  const want = await page.evaluate(() => {
    const s = window.bolkhata.state(), d = new Date().toDateString(), payers = new Set();
    let credit = 0, payment = 0;
    for (const e of s.entries) if (new Date(e.at).toDateString() === d) { if (e.type === 'credit') credit += e.amount; else { payment += e.amount; payers.add(e.customerId); } }
    const due = s.customers.reduce((a, c) => a + Math.max(0, s.entries.filter((e) => e.customerId === c.id).reduce((x, e) => x + (e.type === 'credit' ? e.amount : -e.amount), 0)), 0);
    return { credit, payment, payers: Math.min(8, payers.size), due };
  });
  const inr = (n) => '₹' + n.toLocaleString('en-IN');
  const ledger0 = JSON.stringify((await S()).entries);
  await hear('aaj ka hisaab band karo'); await page.waitForSelector('#dayEnd');
  assert.equal(await page.textContent('#deCredit'), inr(want.credit)); assert.equal(await page.textContent('#dePaid'), inr(want.payment));
  assert.equal(await page.textContent('#deDue'), inr(want.due));
  assert.ok(want.payers >= 2); assert.equal(await page.locator('#dePayers [data-cust]').count(), want.payers, 'a face for each payer');
  assert.match(await spoken(), new RegExp(`^आज का हिसाब: ${inr(want.credit)} उधार गया, ${inr(want.payment)} जमा आया।`));
  assert.equal(await page.textContent('#deSay'), await spoken(), 'written as well as spoken');
  assert.match(decodeURIComponent(await page.getAttribute('#deWa', 'href')), /^https:\/\/wa\.me\/\?text=Shree Ganesh Kirana\nदिन का हिसाब, /);
  assert.match(decodeURIComponent(await page.getAttribute('#deWa', 'href')), new RegExp(`कुल बाकी: ${inr(want.due)}`));
  assert.ok(await page.locator('#deShare').isVisible());
  assert.equal(JSON.stringify((await S()).entries), ledger0, 'the day end changes nothing');
  assert.equal(await noSideways(page), 0);
  // a tall viewport, so the whole receipt shows with the dock where it belongs
  if (shots) { await page.setViewportSize({ width: 390, height: 1640 }); await page.waitForTimeout(1300); await page.screenshot({ path: `${shots}/20-day-end.png` }); await page.setViewportSize({ width: 390, height: 844 }); }
  await page.click('#brand'); await page.waitForSelector('#split'); step('day end receipt');

  // 13e. A touch way into the day end, for owners who do not know the phrase: the dock's middle on home.
  {
    const nd = await page.locator('#navDay').boundingBox();
    assert.ok(nd && nd.width >= 48 && nd.height >= 48, `the day-end control is a 48 px target (${nd?.width}x${nd?.height})`);
    assert.equal(await page.textContent('#navDay span:last-child'), 'दिन का हिसाब');
    assert.ok(await dockOk(page));
    await page.click('#navDay'); await page.waitForSelector('#dayEnd');
    assert.equal(await page.textContent('#deDue'), inr(want.due));
    assert.equal(await page.locator('#navDay').isVisible(), false, 'only on home');
    assert.equal(await page.locator('.dock #mic').isVisible(), true, 'the mic is back in the middle');
    assert.equal(JSON.stringify((await S()).entries), ledger0, 'nothing changes');
    await page.click('#brand'); await page.waitForSelector('#split'); step('day end by touch from home');
  }

  // 14. Settings: shop profile, statuses for on-device speech and AI; backup out and back in, photos included
  await page.click('#setBtn'); await page.waitForSelector('#sDone');
  assert.equal(await page.inputValue('#sShop'), 'Shree Ganesh Kirana'); assert.ok(await page.isVisible('#sOwner')); assert.ok(await page.isVisible('#sSound'));
  assert.ok(await page.locator('#sheet [data-say]').count() >= 5, 'example sentences to try');
  await page.waitForFunction(() => document.querySelector('#sLocal')?.dataset.state === 'available' && document.querySelector('#sAI')?.dataset.state === 'available');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#sExport')]);
  const backup = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  assert.equal(backup.customers.length, 8); assert.match(backup.photos[ramesh], /^data:image\/webp;base64,/);
  await page.click('#sDone');
  await hear('Ganesh ko 10 udhaar'); await card('count'); await hear('haan'); await card(null);
  assert.equal((await S()).entries.length, backup.entries.length + 1);
  await page.click('#setBtn'); await page.setInputFiles('#sImport', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.waitForSelector('#tDue'); assert.equal((await S()).entries.length, backup.entries.length, 'restored');
  await page.click('#setBtn'); await page.setInputFiles('#sImport', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await page.waitForFunction(() => /बैकअप नहीं/.test(document.querySelector('#toast').textContent)); await page.keyboard.press('Escape');
  step('settings + backup round trip + bad file refused');

  // 15. Demo plays on a copy: the ticket is written, halves appear, then the real data is back untouched
  const before = JSON.stringify(await S());
  await page.evaluate(() => { window.__demoDone = false; window.bolkhata.demo({ speed: 5 }).then(() => (window.__demoDone = true)); });
  await page.waitForSelector('#demoBar:not([hidden])');
  await page.waitForSelector('#spTop[data-kind=credit][data-mode=live]');
  await page.waitForSelector('#spTicket[data-mode=count]');
  await page.waitForFunction(() => window.__demoDone, null, { timeout: 60000 });
  assert.equal(JSON.stringify(await S()), before, 'demo left the ledger as it was');
  assert.equal(await page.locator('#demoBar').isVisible(), false); step('demo sandbox');

  // 16. Persistence and offline (service worker)
  const count = (await S()).entries.length;
  await page.goto(URL); await page.waitForSelector('#tDue'); assert.equal((await S()).entries.length, count, 'survives reload');
  await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(500);
  await ctx.setOffline(true); await page.reload(); await page.waitForSelector('#tDue'); await page.goto(URL + '#/calendar'); await page.waitForSelector('#calMonth'); await ctx.setOffline(false);
  step('reload + offline');

  // 18. Restaurant demo: the menu, a spoken order fills the ticket, a vague ask offers dish cards, add one, total, paid.
  //     Then a second order goes on a customer's khata (a credit entry), and hands-free sentences add to one order until "bas".
  let orderId = null;
  {
    await page.click('#setBtn'); await page.waitForSelector('#sDemoR');
    await page.click('#sDemoR');
    if (await page.locator('#cfYes').count()) await page.click('#cfYes');
    await page.waitForSelector('#orderList');
    await page.evaluate(() => { window.bolkhata.state().settings.speak = false; });
    assert.equal(await page.evaluate(() => document.body.dataset.biz), 'restaurant');
    assert.equal(await page.getAttribute('#nav2', 'data-go'), 'menu', 'the menu is in the dock');
    await shot('26-restaurant-home');
    assert.ok(await page.locator('#navDay').isVisible(), 'the day end is one tap away for a restaurant too');
    await page.click('#navDay'); await page.waitForSelector('#dayEnd');
    await page.click('#brand'); await page.waitForSelector('#orderList');
    await page.click('#nav2'); await page.waitForSelector('.page.menu .mrow');
    assert.ok(await page.locator('.page.menu .course').count() >= 4, 'dishes by course');
    assert.ok(await page.locator('.page.menu .vm.veg').count() > 0 && await page.locator('.page.menu .vm.nonveg').count() > 0, 'veg and non-veg marks');
    await shot('27-menu');
    // change a price, add a dish
    const first = await page.getAttribute('.page.menu .mrow', 'data-item');
    await page.click(`.page.menu [data-item="${first}"]`); await page.waitForSelector('#dishForm');
    await page.fill('#dPrice', '55'); await page.click('#dSave'); await page.waitForFunction(() => !document.querySelector('#sheet').open);
    assert.equal((await S()).menu.find((m) => m.id === first).price, 55);
    await page.click('#mAdd'); await page.waitForSelector('#dishForm');
    await page.fill('#dName', 'Kesar Kulfi'); await page.fill('#dPrice', '70'); await page.selectOption('#dCourse', 'dessert'); await page.click('#dSave');
    await page.waitForFunction(() => !document.querySelector('#sheet').open);
    assert.ok((await S()).menu.some((m) => m.name.en === 'Kesar Kulfi' && m.price === 70 && m.course === 'dessert'));
    await page.click('#brand'); await page.waitForSelector('#orderList');

    await hear('do masala dosa aur ek filter coffee'); await card('count');
    assert.equal(await page.locator('#spTicket.otk #cLines .cl.new').count(), 2, 'the dishes just heard, marked');
    await hear('haan'); await card('order');
    orderId = await page.evaluate(() => window.bolkhata.state().orders.at(-1).id);
    let o = (await S()).orders.find((x) => x.id === orderId);
    assert.equal(o.status, 'open');
    assert.deepEqual(o.lines.map((l) => [l.itemId, l.qty]), [['dosa_masala', 2], ['filter_coffee', 1]]);
    assert.equal(await page.locator('#spRow .sp-act').count(), 4, 'cash, UPI, khata and table on the row');
    await hear('kuch meetha'); await page.waitForFunction(() => window.bolkhata.split().ask);
    assert.equal((await split(page)).ask, 'डिश जोड़ें', 'a short prompt on top, the dishes that fit under it; never the words heard');
    await page.waitForSelector('#rail .h-item');
    await shot('28-order-vague');
    const pick = (await page.getAttribute('#rail .h-item', 'data-hint')).split(':')[1];
    await page.click(`#rail [data-hint="item:${pick}"]`); await card('count');
    await hear('haan'); await card('order');
    assert.ok((await S()).orders.find((x) => x.id === orderId).lines.some((l) => l.itemId === pick), 'the dish picked on top went on the order');
    await shot('50-split-order');
    await page.click('#spTicket'); await page.waitForSelector('#orderTk'); // the open order's own screen: − and +, table, payment
    await page.click('#oLines [data-inc="filter_coffee"]');
    o = (await S()).orders.find((x) => x.id === orderId);
    assert.equal(o.lines.find((l) => l.itemId === 'filter_coffee').qty, 2);
    const want = o.lines.reduce((a, l) => a + l.qty * l.price, 0);
    assert.equal(o.total, want); assert.equal(await page.textContent('#oTotal'), '₹' + want.toLocaleString('en-IN'));
    await page.click('#oTable'); await page.click('#tableGrid [data-table="4"]'); await page.waitForFunction(() => !document.querySelector('#sheet').open);
    assert.match(await page.textContent('#orderTk .kw'), /4/);
    await shot('29-order');
    await page.click('#oCash'); await page.waitForSelector('#orderList');
    o = (await S()).orders.find((x) => x.id === orderId);
    assert.equal(o.status, 'paid'); assert.equal(o.paidBy, 'cash'); assert.equal(o.table, 4);
    assert.equal(await page.locator(`#orderList [data-order="${orderId}"].k-in`).count(), 1, 'paid, on today\'s list');

    // on khata
    const e0 = (await S()).entries.length;
    await hear('ek masala chai'); await card('count'); await hear('haan'); await card('order');
    const kId = await page.evaluate(() => window.bolkhata.state().orders.at(-1).id);
    await page.click('#spKhata'); await page.waitForSelector('#pickList');
    const cId = await page.getAttribute('#pickList [data-pick]', 'data-pick');
    await page.click(`#pickList [data-pick="${cId}"]`);
    await card(null);
    const s2 = await S(), k = s2.orders.find((x) => x.id === kId);
    assert.equal(k.status, 'khata'); assert.equal(k.customerId, cId);
    assert.equal(s2.entries.length, e0 + 1); assert.deepEqual([s2.entries.at(-1).type, s2.entries.at(-1).amount, s2.entries.at(-1).customerId], ['credit', k.total, cId]);

    // hands-free: sentences add to the order being taken until "bas"; the next sentence starts a new ticket
    await hear('ek samosa'); await card('count');
    await hear('do lassi');
    await hear('bas'); await card(null);
    const h = (await S()).orders.at(-1);
    assert.deepEqual(h.lines.map((l) => l.itemId).sort(), ['lassi', 'samosa'].sort(), 'both sentences on one order');
    assert.equal(h.status, 'open', '"bas" closes the ticket; it waits on the list to be paid');
    await hear('ek idli'); await card('count'); await hear('haan'); await card('order');
    assert.notEqual(await page.evaluate(() => window.bolkhata.state().orders.at(-1).id), h.id, 'after "bas" a new order starts');
    step('restaurant: menu edit, spoken order on the card, vague ask on top, ±, table, paid, khata, open until bas');
  }

  // 19. Settings: Connect (API, automations, POS) says "Coming soon" in plain text; Start fresh erases everything.
  {
    await page.click('#setBtn'); await page.waitForSelector('#sConnect');
    assert.equal(await page.locator('#sConnect li').count(), 3);
    assert.match(await page.textContent('#sConnect'), /BolKhata API/);
    assert.match(await page.textContent('#sConnect'), /Petpooja, Posist, Square, Shopify POS, Vyapar, Tally/);
    const soon = await page.$$eval('#sConnect .soon', (els) => els.map((e) => { const c = getComputedStyle(e); return [e.textContent, c.textTransform, c.letterSpacing, c.backgroundColor]; }));
    assert.equal(soon.length, 3);
    for (const [txt, tf, ls, bg] of soon) { assert.equal(txt, 'जल्द आ रहा है'); assert.equal(tf, 'none'); assert.ok(ls === 'normal' || ls === '0px'); assert.equal(bg, 'rgba(0, 0, 0, 0)', 'plain text, no pill'); }
    assert.equal(await page.locator('#sConnect .chip, #sConnect button').count(), 0, 'nothing to tap yet');
    assert.ok(await page.locator('input[name=biz][value=restaurant]').isChecked());
    assert.equal(await page.inputValue('#sDefLang'), 'hi');
    if (shots) { await page.locator('#sConnect').scrollIntoViewIfNeeded(); await page.waitForTimeout(250); await page.screenshot({ path: `${shots}/30-settings-connect.png` }); }
    await page.click('#sFresh'); await page.waitForSelector('#cfYes');
    await page.click('#cfYes'); await page.waitForSelector('#onboard[open]');
    const fresh = await S();
    assert.deepEqual([fresh.customers.length, fresh.entries.length, fresh.orders.length, fresh.menu.length, fresh.settings.onboarded], [0, 0, 0, 0, false]);
    assert.equal(await page.evaluate(() => document.querySelectorAll('.face img').length), 0, 'photos gone');
    await page.click('#obSkip'); await page.waitForSelector('#split');
    step('settings: Connect in plain text, start fresh');
  }

  // 17. Layout: no sideways scroll at 320, 390 and 1280 px, light and dark, reduced motion; onboarding and the halves too
  for (const [w, h, scheme, tag, reduced] of [[320, 640, 'light', null, true], [390, 844, 'dark', 'dark', false], [1280, 860, 'light', 'desktop', false]]) {
    const c = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, reducedMotion: reduced ? 'reduce' : 'no-preference', locale: 'hi-IN', deviceScaleFactor: shots ? 2 : 1 });
    await c.addInitScript(FAKES);
    const p = await c.newPage(); watch(p);
    await boot(p, { check: async () => {
      // every onboarding step in every language: nothing sideways, nothing spilling out of the big button
      for (const lang of ['hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'or', 'ml', 'pa', 'en']) {
        await p.evaluate((l) => window.bolkhata.lang(l), lang);
        for (const st of ['hello', 'lang', 'shop', 'owner', 'upi']) {
          await p.evaluate((s) => window.bolkhata.obPreview(s, { reply: s === 'hello' ? '' : 'ठीक है, हम हिंदी में बात करेंगे। Okay, we will talk in English.', heard: 'श्री गणेश किराना स्टोर्स, मेन रोड' }), st);
          assert.equal(await noSideways(p), 0, `no sideways scroll at ${w}px onboarding ${st} in ${lang}`);
          const spill = await p.evaluate(() => { const b = document.querySelector('#obPunch'); return b.scrollHeight - b.clientHeight; });
          assert.ok(spill <= 1, `onboarding ${st} in ${lang} at ${w}px fits its box (${spill})`);
          if (shots && w === 390 && st === 'shop' && ['hi', 'ml'].includes(lang)) { await p.waitForTimeout(300); await p.screenshot({ path: `${shots}/31-onboarding-${lang}-${w}.png` }); }
          if (shots && w === 1280 && st === 'hello' && lang === 'hi') { await p.waitForTimeout(1200); await p.screenshot({ path: `${shots}/32-onboarding-desktop.png` }); }
        }
      }
      await p.evaluate(() => window.bolkhata.lang('hi'));
    } });
    for (const r of ['', '#/customers', '#/calendar/week', '#/register', `#/customer/${ramesh}`, '#/dayend']) {
      await p.evaluate((h) => (location.hash = h), r); await p.waitForTimeout(200);
      assert.equal(await noSideways(p), 0, `no sideways scroll at ${w}px ${r || 'home'}`);
      if (!r) assert.ok(await dockOk(p), `dock tabs whole and 48 px at ${w}px home`);
    }
    if (w !== 390) { // every language at the narrowest and the widest size: long words (Malayalam, Tamil) must wrap, not scroll
      for (const lang of ['bn', 'mr', 'te', 'ta', 'gu', 'kn', 'or', 'ml', 'pa', 'en']) {
        await p.evaluate((l) => window.bolkhata.lang(l), lang);
        for (const r of ['', '#/customers', '#/calendar/week', '#/register', `#/customer/${ramesh}`, '#/dayend']) {
          await p.evaluate((h) => (location.hash = h), r); await p.waitForTimeout(120);
          assert.equal(await noSideways(p), 0, `no sideways scroll at ${w}px ${r || 'home'} in ${lang}`);
          if (!r) assert.ok(await dockOk(p), `dock tabs whole and 48 px at ${w}px home in ${lang}`);
        }
        if (w === 1280 && lang === 'ta' && shots) { await p.evaluate(() => (location.hash = '')); await p.waitForTimeout(1600); await p.screenshot({ path: `${shots}/23-desktop-tamil.png` }); }
      }
      await p.evaluate(() => window.bolkhata.lang('hi'));
    }
    // The two halves never move or change size, in every language (every one at the narrowest and widest sizes): idle,
    // words coming in, the card, an answer. The card fits its half; nothing scrolls sideways.
    {
      const { EXAMPLES } = await import('../src/i18n.js');
      await p.evaluate(() => { window.bolkhata.state().settings.speak = false; });
      for (const lang of w === 390 ? ['hi'] : ['hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'or', 'ml', 'pa', 'en']) {
        await p.evaluate((l) => window.bolkhata.lang(l), lang);
        await p.evaluate(() => (location.hash = '')); await p.waitForSelector('#split'); await p.waitForTimeout(250);
        const b0 = await halves(p);
        const [entry, ask] = EXAMPLES[lang];
        await p.evaluate((x) => window.bolkhata.interim(x), entry.split(' ').slice(0, 3).join(' '));
        await p.waitForTimeout(250);
        assert.equal(await halves(p), b0, `halves stay while speaking at ${w}px in ${lang}`);
        await p.evaluate((x) => window.bolkhata.hear(x), entry);
        await p.waitForFunction(() => ['count', 'fill', 'wait'].includes(window.bolkhata.split().card));
        await p.waitForTimeout(250);
        assert.equal(await halves(p), b0, `halves stay with the card at ${w}px in ${lang}`);
        const fit = await p.evaluate(() => { const b = document.querySelector('#spBot').getBoundingClientRect(), t = document.querySelector('#spTicket').getBoundingClientRect(), k = document.querySelector('#spTicket');
          return { inside: t.left >= b.left - 0.5 && t.right <= b.right + 0.5 && t.top >= b.top - 0.5 && t.bottom <= b.bottom + 0.5, spill: k.scrollWidth - k.clientWidth }; });
        assert.ok(fit.inside, `the card fits its half at ${w}px in ${lang}`);
        const rowOk = await p.evaluate(() => { const r = document.querySelector('#spRow').getBoundingClientRect(); return [...document.querySelectorAll('#spRow > *')].every((el) => { const b = el.getBoundingClientRect(); return b.top >= r.top - 0.5 && b.bottom <= r.bottom + 0.5 && b.right <= r.right + 0.5; }); });
        assert.ok(rowOk, `cancel and its hint stay in their row at ${w}px in ${lang}`);
        assert.ok(fit.spill <= 1, `nothing spills out of the card at ${w}px in ${lang} (${fit.spill})`);
        assert.equal(await noSideways(p), 0, `no sideways scroll with the card at ${w}px in ${lang}`);
        if (shots && lang === 'hi' && w === 1280) { await p.waitForTimeout(400); await p.screenshot({ path: `${shots}/16-desktop-check.png` }); }
        if (shots && lang === 'ml' && w === 320) { await p.waitForTimeout(400); await p.screenshot({ path: `${shots}/51-split-card-ml-320.png` }); }
        await p.click('#spCancel'); await p.waitForFunction(() => window.bolkhata.split().card === null);
        await p.evaluate((x) => window.bolkhata.hear(x), ask);
        await p.waitForFunction(() => window.bolkhata.split().say !== null && window.bolkhata.split().say !== 'thinking', null, { timeout: 15000 });
        assert.equal(await halves(p), b0, `halves stay with an answer at ${w}px in ${lang}`);
        assert.equal(await noSideways(p), 0, `no sideways scroll with an answer at ${w}px in ${lang}`);
        if (shots && lang === 'hi' && w === 1280) { await p.waitForTimeout(400); await p.screenshot({ path: `${shots}/47-desktop-answer.png` }); }
      }
      await p.evaluate(() => window.bolkhata.lang('hi'));
    }
    // the settings sheet, then the restaurant screens, in every language at the narrowest and widest sizes
    await p.evaluate(() => (location.hash = '')); await p.waitForSelector('#split');
    await p.click('#setBtn'); await p.waitForSelector('#sConnect');
    assert.equal(await p.evaluate(() => { const d = document.querySelector('#sheet'); return d.scrollWidth - d.clientWidth; }), 0, `settings fit at ${w}px`);
    await p.keyboard.press('Escape');
    await p.evaluate(() => window.bolkhata.loadDemo('restaurant')); await p.waitForSelector('#orderList');
    await p.evaluate(() => { window.bolkhata.state().settings.speak = false; return window.bolkhata.hear('do masala dosa aur ek filter coffee'); });
    await p.waitForFunction(() => window.bolkhata.split().card === 'count');
    await p.evaluate(() => window.bolkhata.hear('haan')); await p.waitForFunction(() => window.bolkhata.split().card === 'order');
    await p.evaluate(() => window.bolkhata.hear('kuch meetha')); await p.waitForFunction(() => window.bolkhata.split().ask);
    const oid = await p.evaluate(() => window.bolkhata.state().orders.at(-1).id);
    for (const lang of w === 390 ? ['hi'] : ['hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'or', 'ml', 'pa', 'en']) {
      await p.evaluate((l) => window.bolkhata.lang(l), lang);
      for (const r of ['', '#/menu', `#/order/${oid}`]) {
        await p.evaluate((h) => (location.hash = h), r); await p.waitForTimeout(120);
        assert.equal(await noSideways(p), 0, `no sideways scroll at ${w}px restaurant ${r || 'home'} in ${lang}`);
        if (!r) assert.ok(await dockOk(p), `dock tabs whole and 48 px at ${w}px restaurant home in ${lang}`);
        if (!r) { // the open order on the card, cash, UPI, khata and table in its row, whole in every language
          await p.waitForFunction(() => window.bolkhata.split().card === 'order');
          const ok = await p.evaluate(() => { const row = document.querySelector('#spRow').getBoundingClientRect(), bot = document.querySelector('#spBot').getBoundingClientRect(), t = document.querySelector('#spTicket').getBoundingClientRect();
            const acts = [...document.querySelectorAll('#spRow .sp-act')];
            return acts.length === 4 && acts.every((b) => { const x = b.getBoundingClientRect(); return x.top >= row.top - 0.5 && x.bottom <= row.bottom + 0.5 && b.scrollHeight <= b.clientHeight + 1 && b.scrollWidth <= b.clientWidth + 1; }) && t.bottom <= bot.bottom + 0.5; });
          assert.ok(ok, `the order card and its row fit at ${w}px in ${lang}`);
        }
      }
    }
    await p.evaluate(() => window.bolkhata.lang('hi'));
    if (tag === 'desktop' && shots) {
      await p.evaluate((id) => (location.hash = `#/order/${id}`), oid); await p.waitForTimeout(500); await p.screenshot({ path: `${shots}/33-desktop-order.png` });
      await p.evaluate(() => (location.hash = '#/menu')); await p.waitForTimeout(500); await p.screenshot({ path: `${shots}/34-desktop-menu.png` });
    }
    await p.evaluate(() => window.bolkhata.loadDemo('kirana')); await p.waitForSelector('#tDue');
    await p.evaluate(() => (location.hash = '')); await p.waitForSelector('#split');
    if (reduced) assert.ok((await p.textContent('#greet')).trim().length > 0, 'reduced motion: the greeting is plain text');
    if (tag && shots) { await p.waitForTimeout(1600); await p.screenshot({ path: `${shots}/${tag === 'dark' ? '13-dark-home' : '14-desktop-home'}.png` }); }
    if (tag && shots) {
      await p.evaluate(() => window.bolkhata.interim('Meena ko do sau'));
      await p.waitForSelector('#rail .hint'); await p.waitForTimeout(400);
      await p.screenshot({ path: `${shots}/${tag === 'dark' ? '35-dark-rail' : '36-desktop-rail'}.png` });
    }
    await p.evaluate(() => { window.bolkhata.state().settings.speak = false; return window.bolkhata.hear('Ramesh ko do kilo chawal 120 udhaar'); });
    await p.waitForFunction(() => window.bolkhata.split().card === 'count');
    assert.equal(await noSideways(p), 0, `no sideways scroll at ${w}px with the card`);
    const t = await p.locator('#spTicket').boundingBox();
    assert.ok(t.x >= 0 && t.x + t.width <= w && t.y >= 0 && t.y + t.height <= h, `the card fits at ${w}px`);
    if (tag === 'dark' && shots) { await p.waitForTimeout(500); await p.screenshot({ path: `${shots}/17-dark-check.png` }); }
    await c.close();
  }
  step('layout 320/390/1280, light/dark, reduced motion');

  assert.deepEqual(errors, []);
  console.log(`E2E OK (${done.length} groups): ${done.join('; ')}; 0 page or console errors`);
} catch (e) {
  if (shots) await page.screenshot({ path: `${shots}/zz-failure.png` }).catch(() => {});
  console.error('E2E FAILED after:', done.join('; ') || '(nothing)');
  if (errors.length) console.error('page errors:', errors);
  throw e;
} finally { await browser.close(); srv?.kill(); }
