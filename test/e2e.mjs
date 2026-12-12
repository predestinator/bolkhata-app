// Headless end-to-end run of the real app in Chrome. No keys, no network beyond localhost.
// The microphone and the on-device model are replaced by fakes with the browser APIs' shapes (SpeechRecognition with
// processLocally/phrases/available/install, LanguageModel with availability/create/prompt), so the real mic path, the
// live deal stage and the AI fallback all run. window.bolkhata.hear() sends text through the same handleText().
// Usage: CHROME=<path to chrome> node test/e2e.mjs [--shots docs/screenshots]
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const PORT = process.env.PORT || 8099;
const URL = process.env.URL || `http://localhost:${PORT}/`;
const CHROME = process.env.CHROME || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const srv = process.env.URL ? null : spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), WISPR_API_KEY: '', SARVAM_API_KEY: '', GEMINI_API_KEY: '', WHATSAPP_TOKEN: '', WHATSAPP_PHONE_NUMBER_ID: '', WHATSAPP_WABA_ID: '', WHATSAPP_VERIFY_TOKEN: '', WHATSAPP_APP_SECRET: '' }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));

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
  window.__say = (text, isFinal = false) => window.__lastRec.onresult({ results: [Object.assign([{ transcript: text }], { isFinal })] });
  window.__end = () => window.__lastRec.stop();
  const session = { prompt: async () => JSON.stringify(window.__aiReply || { kind: 'none' }), clone: async () => session, destroy() {} };
  window.LanguageModel = { availability: async () => 'available', create: async () => session };
};

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const errors = [];
const watch = (page) => { page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text())); };
/** Opens the app as a shop that has already been set up: the first run shows onboarding, which is marked done here. */
async function boot(p, { check } = {}) {
  await p.goto(URL); await p.waitForSelector('#onboard[open], #punch');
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
const done = [];
const step = (name) => done.push(name);

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'hi-IN', acceptDownloads: true });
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
      await op.waitForFunction(() => !document.querySelector('#onboard').open); await op.waitForSelector('#punch');
      const os = await op.evaluate(() => window.bolkhata.state());
      assert.equal(os.settings.onboarded, true);
      assert.equal(os.customers.length + os.entries.length, 0, 'a real shop starts with an empty ledger');
      if (asked) {
        assert.match(os.settings.shop, /गणेश/); assert.match(os.settings.owner, /रमेश/); assert.equal(os.settings.vpa, 'ramesh@oksbi');
        assert.equal(await op.textContent('#shopName'), os.settings.shop);
      }
      await op.reload(); await op.waitForSelector('#punch'); assert.equal(await op.locator('#onboard[open]').count(), 0, 'onboarding stays done');
      step(`onboarding (${asked} questions)`);
    } finally { await oc.close(); }
  }
  
    await page.goto(URL); await page.evaluate(() => localStorage.clear()); await boot(page);
  await page.evaluate(() => { window.bolkhata.state().settings.speak = false; }); // replies are still logged in __spoken
  const shot = async (n, o = {}) => { if (!shots) return; await page.waitForTimeout(350); await page.screenshot({ path: `${shots}/${n}.png`, ...o }); };
  const hear = async (t) => { await page.evaluate((x) => window.bolkhata.hear(x), t); await page.waitForTimeout(150); };
  const spoken = () => page.evaluate(() => window.__spoken.at(-1)?.text);
  const pickLang = async (code) => { await page.click('#langBtn'); await page.click(`#sheet [data-lang=${code}]`); await page.waitForFunction((c) => document.documentElement.lang === c, code); };
  const S = () => page.evaluate(() => window.bolkhata.state());
  const bal = (no) => page.evaluate((no) => { const s = window.bolkhata.state(); const c = s.customers.find((x) => x.no === no); return s.entries.filter((e) => e.customerId === c.id).reduce((a, e) => a + (e.type === 'credit' ? e.amount : -e.amount), 0); }, no);
  const stageKind = () => page.evaluate(() => ({ kind: document.querySelector('#stage').dataset.kind, firm: document.querySelector('#stage').dataset.firm, mode: document.querySelector('#stage').dataset.mode }));
  /** Starts listening with a tap on the big button, unless the app is already listening (it listens again after a question). */
  const micOn = async () => { if (!(await page.evaluate(() => window.bolkhata.voice().listening))) await page.click('#punch', { position: { x: 30, y: 30 } }); };
  const todayCount = () => page.evaluate(() => { const d = new Date().toDateString(); return window.bolkhata.state().entries.filter((e) => new Date(e.at).toDateString() === d).length; });

  // 1. Home is one big button: today's money in a quiet line, the greeting, a touch-and-speak picture. Faces live on Customers.
  assert.ok(await page.locator('#punch').isVisible());
  const box = await page.locator('#punch').boundingBox();
  assert.ok(box.height > 844 * 0.6 && box.width > 390 * 0.85, `the button fills the screen (${Math.round(box.width)}x${Math.round(box.height)})`);
  assert.match(await page.textContent('#tDue'), /^₹[\d,]+$/); assert.match(await page.textContent('#tCredit'), /^₹/); assert.match(await page.textContent('#tPaid'), /^₹/);
  assert.ok(await page.locator('#punch .tap-art .tap-hand').count(), 'the cue is a picture');
  assert.ok((await page.locator('#greet').innerHTML()).length > 0, 'greeting mounted');
  assert.equal(await page.locator('#demoBar').isVisible(), false);
  assert.equal(await page.locator('.dock #mic').isVisible(), false, 'no second mic on home');
  await shot('01-dashboard');
  await page.click('[data-go=customers]'); await page.waitForSelector('#custList');
  assert.equal(await page.locator('#custList .ftile[data-cust]').count(), 7);
  assert.ok(await page.locator('#dueCard .cash .money.note').count() > 0, 'total due drawn as notes');
  await shot('18-customers');
  await page.click('#brand'); await page.waitForSelector('#punch'); step('one-button home + customers');

  // 2. Microphone path: tap anywhere, on-device recognizer, names biased, the ticket is written while speaking
  await page.click('#punch', { position: { x: 30, y: 30 } });
  assert.equal(await page.evaluate(() => window.bolkhata.voice().provider), 'local');
  assert.equal(await page.getAttribute('#punch', 'aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => window.__lastRec.processLocally), true, 'processLocally set');
  assert.ok(await page.evaluate(() => window.__lastRec.phrases.length) >= 7, 'customer names sent as phrases');
  assert.deepEqual(await page.evaluate(() => window.__asked), { langs: ['hi-IN'], processLocally: true });
  await page.evaluate(() => window.__say('Meena ko do kilo'));
  assert.deepEqual(await stageKind(), { kind: 'credit', firm: '', mode: 'live' });
  assert.equal(await page.locator('#stScene .face .fno').textContent(), '5', 'her face appears before the verb');
  await page.evaluate(() => window.__say('Meena ko do kilo cheeni nabbe rupaye udhaar', true));
  assert.deepEqual(await stageKind(), { kind: 'credit', firm: '1', mode: 'live' });
  assert.equal(await page.locator('#stScene .st-amt').textContent(), '₹90');
  assert.equal(await page.locator('#stScene .money[data-v="50"]').count(), 1);
  await shot('10-live-stage-credit');
  const m0 = await bal(5);
  await page.evaluate(() => window.__end()); await page.waitForSelector('#check');
  assert.equal(await page.textContent('#cAmt'), '₹90'); assert.equal(await page.textContent('#eNo'), '5');
  assert.equal(await page.isVisible('.dock'), true); assert.equal(await page.evaluate(() => document.querySelector('.top').inert), true, 'bars out of reach behind the halves');
  await hear('haan'); await page.waitForSelector('#custHero'); assert.equal(await bal(5), m0 + 90);
  assert.equal(await page.locator('.printwrap .printed').count(), 1, 'the ticket is printed');
  step('mic: on-device + phrases + live ticket + haan');

  // 2a. Suggestions while speaking: a rail of chips appears on the first interim words without moving the ticket; tapping a
  //     face pins it as a hint (visibly), listening goes on, and the final reading uses it. A second tap unpins.
  {
    await page.evaluate(() => window.bolkhata.go('home')); await page.waitForSelector('#punch');
    await micOn();
    await page.evaluate(() => window.__say('do sau rupaye'));
    await page.waitForSelector('#rail .hint');
    const rail = await page.locator('#rail').boundingBox();
    assert.ok(rail.height >= 120 && rail.height <= 132, `the rail has a fixed height (${rail.height})`);
    const sizes = await page.$$eval('#rail .hint', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; }));
    assert.ok(sizes.every(([w, h]) => w >= 48 && h >= 48), 'every chip is a 48 px touch target');
    assert.ok(await page.locator('#rail .h-person').count() >= 1 && await page.locator('#rail .h-person').count() <= 3, 'up to 3 faces');
    assert.equal(await page.locator('#rail [data-hint="amount:200"]').count(), 1, 'the heard amount is offered');
    const paper0 = await page.locator('#stage .paper').boundingBox();
    const key = await page.getAttribute('#rail .h-person', 'data-hint');
    const pinned = key.split(':')[1];
    await page.click(`#rail [data-hint="${key}"]`);
    assert.equal(await page.getAttribute(`#rail [data-hint="${key}"]`, 'aria-pressed'), 'true', 'the face is pinned');
    assert.equal(await page.locator(`#rail [data-hint="${key}"] .pinmark`).count(), 1, 'pinned is visible, not colour alone');
    assert.equal(await page.evaluate(() => window.bolkhata.voice().listening), true, 'listening goes on');
    assert.deepEqual(await page.evaluate(() => window.bolkhata.hints()), { customerId: pinned });
    await page.click(`#rail [data-hint="${key}"]`);
    assert.equal(await page.getAttribute(`#rail [data-hint="${key}"]`, 'aria-pressed'), 'false', 'a second tap unpins');
    await page.click(`#rail [data-hint="${key}"]`);
    await page.evaluate(() => window.__say('do sau rupaye udhaar likh do'));
    const paper1 = await page.locator('#stage .paper').boundingBox();
    assert.ok(Math.abs(paper1.y - paper0.y) < 1 && Math.abs(paper1.height - paper0.height) < 1, 'the live ticket does not move while chips and words change');
    assert.equal(await page.locator(`#rail [data-hint="${key}"][aria-pressed=true]`).count(), 1, 'a pinned chip stays');
    await shot('24-suggestion-rail');
    await page.evaluate(() => window.__say('do sau rupaye udhaar likh do', true)); await page.evaluate(() => window.__end());
    await page.waitForSelector('#check');
    const who = (await S()).customers.find((c) => c.id === pinned);
    assert.equal(await page.textContent('#eNo'), String(who.no), 'the final reading used the pinned face');
    assert.equal(await page.textContent('#cAmt'), '₹200');
    assert.equal(await page.locator('#rail .hint').count(), 0, 'hints are spent');
    await hear('nahi'); await page.waitForSelector('#punch');
    step('suggestion chips: rail on interim, pin a face, final uses it');
  }

  // 2b. Tap the live ticket to take it now: no end of sentence needed, straight to the two halves.
  {
    await micOn();
    await page.evaluate(() => window.__say('Lakshmi ko chaalis rupaye udhaar'));
    await page.waitForFunction(() => document.querySelector('#stage').dataset.mode === 'live' && document.querySelector('#stage .st-amt'));
    assert.equal(await page.getAttribute('#stage .paper', 'role'), 'button');
    await page.click('#stage .paper');
    await page.waitForSelector('#check');
    assert.equal(await page.textContent('#eNo'), '7'); assert.equal(await page.textContent('#cAmt'), '₹40');
    assert.equal(await page.evaluate(() => window.__recs.at(-2)?.started), true, 'the sentence was cut short, then the app listens for haan');
    await hear('nahi'); await page.waitForSelector('#punch');
    step('tap the live ticket to accept early');
  }

  // 3. Streamed payment: green, "ne" read as payment before the verb; "nahi" cancels
  const s1 = page.evaluate(() => window.bolkhata.stream('Imran ne paanch sau jama kiye', 160)).catch((e) => e);
  await page.waitForFunction(() => document.querySelector('#heard')?.textContent === 'Imran ne');
  assert.equal((await stageKind()).kind, 'payment');
  await page.waitForFunction(() => document.querySelector('#stage').dataset.firm === '1');
  await shot('11-live-stage-payment');
  await s1; await page.waitForSelector('#check.k-payment');
  await hear('nahi'); await page.waitForSelector('#punch'); step('stream: payment + nahi');

  // 4. Spoken entry -> two halves -> tap the ticket to change it -> "haan" (Hinglish); saved as a printed ticket
  const r0 = await bal(1);
  await hear('Ramesh bhau, do kilo chawal, ek sau bees, udhaar mein likh do'); await page.waitForSelector('#check');
  assert.equal(await page.textContent('#cAmt'), '₹120'); assert.equal(await page.textContent('#eNo'), '1');
  assert.match(await page.textContent('#cNote'), /2 kg चावल/); assert.match(await page.getAttribute('#check .what .cat', 'title'), /राशन/);
  assert.match(await spoken(), /रमेश पाटील, ₹120 उधार। सही है\?/);
  assert.equal(await page.locator('#cCash .money').count(), 2, '₹100 + ₹20 on the ticket');
  const halves = await page.evaluate(() => ['#noHalf', '#yesHalf'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.width, r.height]; }));
  for (const [w, h] of halves) assert.ok(w >= 389 && Math.abs(h - 422) < 2, `each half is half the screen (${w}x${h})`);
  await shot('02-voice-entry');
  await page.click('#ticket'); await page.waitForSelector('#entryForm');
  assert.equal(await page.inputValue('#eAmt'), '120'); assert.ok(await page.isVisible('#askBox')); assert.ok(await page.isVisible('#ePad'));
  await shot('19-edit-card');
  await hear('haan'); await page.waitForSelector('#custHero');
  assert.equal(await bal(1), r0 + 120); assert.match(await spoken(), new RegExp(`उधार लिखा। अब बाकी ₹${r0 + 120}।`));
  assert.equal(await page.textContent('#ledger .row .tno'), String(await todayCount()), 'ticket number = entries of the day');
  assert.match(await page.textContent('#reply'), /उधार लिखा/, 'the reply is written as well as spoken');
  await page.waitForTimeout(1300);
  await shot('03-saved-ledger'); step('voice entry + edit from the ticket');

  // 5. Notes pad: build ₹120 by tapping notes, take one back, save by tapping
  await page.click('[data-new-entry=credit]'); await page.waitForSelector('#ePad');
  for (const v of [100, 20, 20]) await page.click(`#ePad [data-note="${v}"]`);
  assert.equal(await page.inputValue('#eAmt'), '140');
  await page.click('#eTray .money[data-v="20"]'); assert.equal(await page.inputValue('#eAmt'), '120');
  await shot('12-notes-pad');
  await page.click('#okBtn'); await page.waitForSelector('#custHero'); assert.equal(await bal(1), r0 + 240); step('notes pad');

  // 6. Face photo from the camera input, kept across reloads (IndexedDB)
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#custHero [data-photo]')]);
  await fc.setFiles({ name: 'face.png', mimeType: 'image/png', buffer: fs.readFileSync('icons/icon-192.png') });
  await page.waitForSelector('#custHero .face img');
  const ramesh = (await S()).customers.find((c) => c.no === 1).id;
  await page.reload(); await page.waitForSelector('#custHero .face img'); step('photo');
  await page.evaluate(() => { window.bolkhata.state().settings.speak = false; });

  // 7. Customer picker by faces on the card (no customer said: the full card opens)
  await page.evaluate(() => window.bolkhata.go('home')); await page.waitForSelector('#tDue');
  await hear('udhaar 60'); await page.waitForSelector('#entryForm');
  await page.click('#ePick'); await page.waitForSelector('#pickList');
  await page.click(`#pickList [data-pick="${(await S()).customers.find((c) => c.no === 7).id}"]`);
  await page.waitForFunction(() => document.querySelector('#eNo')?.textContent === '7');
  await page.click('#eCancel'); await page.waitForSelector('#punch'); step('picker');

  // 8. Typed path: keyboard toggle, search by number, typed sentence through the same parser, save on the green half
  await page.click('#kbBtn'); await page.fill('#q', '7'); await page.waitForSelector('#results .ftile');
  assert.match(await page.textContent('#results'), /लक्ष्मी/);
  await shot('04-search-number');
  await page.press('#q', 'Enter'); await page.waitForFunction(() => document.querySelector('#custHero .fno')?.textContent === '7');
  await page.click('#kbBtn'); await page.fill('#q', '3 ko 150 udhaar'); await page.press('#q', 'Enter'); await page.waitForSelector('#check');
  assert.equal(await page.textContent('#eNo'), '3'); assert.equal(await page.textContent('#cAmt'), '₹150');
  const r3 = await bal(3); await page.click('#yesHalf'); await page.waitForSelector('#custHero'); assert.equal(await bal(3), r3 + 150); step('typing + green half');

  // 9. Register by voice -> number 8 on the halves; entry and balance by number
  await hear('naya grahak Suresh Pawar phone 98765 43210'); await page.waitForSelector('#check.k-register');
  assert.equal(await page.textContent('#rNo'), '8'); assert.equal(await page.textContent('#cName'), 'Suresh Pawar'); assert.equal(await page.textContent('#cPhone'), '9876543210');
  await shot('05-register-voice');
  await hear('haan'); await page.waitForSelector('#custHero'); assert.match(await spoken(), /Suresh Pawar को नंबर 8 मिला/);
  await hear('8 number ko 50 rupaye udhaar'); await page.waitForSelector('#check'); assert.equal(await page.textContent('#eNo'), '8');
  await hear('haan'); await page.waitForSelector('#custHero'); assert.equal(await bal(8), 50);
  await hear('8 number ka kitna baaki'); assert.match(await spoken(), /Suresh Pawar का ₹50 बाकी है/);
  await shot('06-balance-by-number'); step('register + by number');

  // 10. Unknown name -> quick register; undo removes both; missing amount follow-up; red half cancels
  await hear('Mohan ko 30 udhaar'); await page.waitForSelector('#check');
  assert.equal(await page.textContent('#eNo'), '9'); assert.match(await page.textContent('#eCustHint'), /नया ग्राहक बनेगा/);
  await hear('haan'); await page.waitForSelector('#custHero'); assert.equal((await S()).customers.length, 9);
  await hear('undo'); assert.equal((await S()).customers.length, 8); assert.match(await spoken(), /पिछली एंट्री हटा दी/);
  await hear('Sunita tai ko do kilo atta udhaar'); await page.waitForSelector('#entryForm'); assert.match(await spoken(), /कितने रुपये/);
  await hear('90'); await page.waitForSelector('#check'); assert.equal(await page.textContent('#cAmt'), '₹90');
  await hear('haan'); await page.waitForSelector('#custHero');
  const before10 = (await S()).entries.length;
  await hear('Ganesh ko 15 udhaar'); await page.waitForSelector('#check'); await page.click('#noHalf'); await page.waitForSelector('#punch');
  assert.equal((await S()).entries.length, before10, 'red half saves nothing'); step('quick register + undo + follow-up + red half');

  // 11. On-device AI: a sentence the rules can't read is rewritten into a command, then checked as usual
  await page.evaluate(() => { window.__aiReply = { kind: 'credit', customer: 'Lakshmi Naik', amount: 70, items: 'kela' }; });
  await hear('arre bhai suno toh'); await page.waitForSelector('#check');
  assert.equal(await page.textContent('#eNo'), '7'); assert.equal(await page.textContent('#cAmt'), '₹70');
  assert.equal(await page.textContent('#heard'), 'arre bhai suno toh', 'shows what was said, not the rewrite');
  await hear('nahi'); await page.evaluate(() => { window.__aiReply = null; }); step('on-device AI fallback');

  // 12. Hands-free: the recognizer restarts by itself; a tap stops the loop. Space is the big button too.
  await page.waitForSelector('#punch');
  await page.evaluate(() => { window.bolkhata.state().settings.handsFree = true; });
  await page.click('#punch'); const n0 = await page.evaluate(() => window.__recs.length);
  await page.evaluate(() => window.__end()); await page.waitForFunction((n) => window.__recs.length > n, n0, { timeout: 3000 });
  await page.click('#punch'); const n1 = await page.evaluate(() => window.__recs.length); await page.waitForTimeout(700);
  assert.equal(await page.evaluate(() => window.__recs.length), n1, 'stopped after tap');
  await page.evaluate(() => { window.bolkhata.state().settings.handsFree = false; document.activeElement?.blur(); });
  await page.keyboard.press('Space'); assert.equal(await page.evaluate(() => window.bolkhata.voice().listening), true, 'Space starts listening');
  await page.keyboard.press('Space'); assert.equal(await page.evaluate(() => window.bolkhata.voice().listening), false, 'Space stops');
  step('hands-free loop + Space');

  // 13. Calendar, reminder with UPI + WhatsApp + share, dues, Marathi, English
  await hear('is hafte ka hisaab'); await page.waitForSelector('#calWeek'); assert.match(await spoken(), /इस हफ़्ते ₹[\d,]+ उधार गया/);
  assert.equal(await page.locator('#calWeek .wrow').count(), 7); await page.waitForSelector('#dayList .row');
  await shot('07-calendar-week');
  await hear('is mahine ka hisaab'); await page.waitForSelector('#calMonth'); assert.equal(await page.locator('#calMonth .day').count(), 42);
  await page.locator('#calMonth .day.today').click(); await page.waitForSelector('#dayList .row');
  await shot('08-calendar-month');
  const was = await page.evaluate(() => { const s = window.bolkhata.state().settings; const w = { owner: s.owner, phone: s.phone }; s.owner = 'सुनील'; s.phone = '9876543210'; return w; });
  await hear('Ramesh ko yaad dilao'); await page.waitForSelector('#remText');
  // signed by the owner, with the shop phone, on its own line in the sheet and in the WhatsApp text
  assert.ok((await page.textContent('#remText')).endsWith('\n— सुनील, 98765 43210'), 'reminder signed by the owner');
  assert.ok(decodeURIComponent((await page.getAttribute('#remWa', 'href')).split('text=')[1]).endsWith('\n— सुनील, 98765 43210'), 'WhatsApp text signed');
  assert.match(await page.textContent('#remText'), /नमस्कार रमेश पाटील/);
  assert.match(await page.textContent('#upiLink'), new RegExp(`^upi://pay\\?pa=shreeganesh%40upi&pn=Shree%20Ganesh%20Kirana&am=${r0 + 240}\\.00`));
  // the text carries the https pay page in Ramesh's language: WhatsApp does not make upi:// tappable
  assert.ok((await page.textContent('#remText')).includes(` https://bolkhata-in.fly.dev/pay?pa=shreeganesh%40upi&pn=Shree%20Ganesh%20Kirana&am=${r0 + 240}.00&tn=BolKhata%20udhaar&l=mr `), 'the reminder links the pay page');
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
  assert.match(await spoken(), /[ঀ-৿]/, 'the reply is in Bengali');
  await hear('no');
  await pickLang('hi');
  step('languages: follow the speaker, AI english fallback, picker');

  // 13c. Language confirmation: the AI listener's guess (voice.js onLangHeard) is named quietly while it is unsure, then
  //      the whole app switches once it is sure and the recognizer restarts in that language. A language heard but never
  //      confirmed by the end of the sentence gives way to the owner's default language.
  {
    await page.evaluate(() => window.bolkhata.go('home')); await page.waitForSelector('#punch');
    await micOn();
    await page.evaluate(() => window.__say('Ramesh'));
    await page.evaluate(() => window.bolkhata.langHeard({ lang: 'ta', prob: 0.55, ms: 2500 }));
    assert.equal(await page.getAttribute('#langNote', 'data-state'), 'wait');
    assert.equal(await page.textContent('#langNote'), 'தமிழ்', 'the language is named in its own script');
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'hi', 'not switched while unsure');
    assert.equal(await page.locator('dialog[open]').count(), 0, 'no modal');
    await shot('25-language-confirming');
    const recs0 = await page.evaluate(() => window.__recs.length);
    await page.evaluate(() => window.bolkhata.langHeard({ lang: 'ta', prob: 0.91, ms: 2600 }));
    await page.waitForFunction(() => document.documentElement.lang === 'ta');
    assert.equal(await page.evaluate(() => window.bolkhata.voice().listening), true, 'still listening after the switch');
    assert.ok(await page.evaluate((n) => window.__recs.length > n && window.__lastRec.lang === 'ta-IN', recs0), 'the recognizer restarted in Tamil');
    assert.equal(await page.getAttribute('#langNote', 'data-state'), 'done');
    await page.evaluate(() => window.__end()); await page.waitForTimeout(150);
    if (await page.locator('#check').count()) await page.click('#noHalf');
    await pickLang('hi');
    await page.evaluate(() => { window.bolkhata.state().settings.defaultLang = 'en'; window.bolkhata.go('home'); }); await page.waitForSelector('#punch');
    await micOn();
    await page.evaluate(() => window.bolkhata.langHeard({ lang: 'bn', prob: 0.5, ms: 2600 }));
    await page.evaluate(() => window.__say('achha theek hai', true)); await page.evaluate(() => window.__end());
    await page.waitForFunction(() => document.documentElement.lang === 'en');
    assert.equal(await page.textContent('[data-go=customers] span:last-child'), 'Customers', 'unconfirmed: the default language (English)');
    await page.evaluate(() => { window.bolkhata.state().settings.defaultLang = 'hi'; });
    await pickLang('hi');
    step('language confirmation: named while unsure, switch + restart when sure, default when never sure');
  }

  // 13b. Day end: two more payments, then "aaj ka hisaab band karo" prints today's receipt, spoken and written; nothing changes
  for (const t of ['Imran ne 500 jama kiye', 'Meena ne 100 jama kiye']) { await hear(t); await page.waitForSelector('#check.k-payment'); await hear('haan'); await page.waitForSelector('#custHero'); }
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
  await page.click('#brand'); await page.waitForSelector('#punch'); step('day end receipt');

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
    await page.click('#brand'); await page.waitForSelector('#punch'); step('day end by touch from home');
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
  await hear('Ganesh ko 10 udhaar'); await page.waitForSelector('#check'); await hear('haan'); await page.waitForSelector('#custHero');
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
  await page.waitForSelector('#stage[data-kind=credit][data-mode=live]');
  await page.waitForSelector('#check');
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

    await hear('do masala dosa aur ek filter coffee'); await page.waitForSelector('#orderTk');
    orderId = await page.evaluate(() => location.hash.split('/')[2]);
    let o = (await S()).orders.find((x) => x.id === orderId);
    assert.deepEqual(o.lines.map((l) => [l.itemId, l.qty]), [['dosa_masala', 2], ['filter_coffee', 1]]);
    assert.equal(await page.locator('#oLines .oline').count(), 2);
    await hear('kuch meetha'); await page.waitForSelector('.vague .dcard');
    assert.match(await page.textContent('.vague .vq'), /kuch meetha/);
    await shot('28-order-vague');
    const pick = await page.getAttribute('.vague .dcard', 'data-add');
    await page.click(`.vague [data-add="${pick}"]`);
    await page.waitForFunction((id) => document.querySelector(`#oLines [data-line="${id}"]`), pick);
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
    await hear('ek masala chai'); await page.waitForSelector('#orderTk');
    const kId = await page.evaluate(() => location.hash.split('/')[2]);
    await page.click('#oKhata'); await page.waitForSelector('#pickList');
    const cId = await page.getAttribute('#pickList [data-pick]', 'data-pick');
    await page.click(`#pickList [data-pick="${cId}"]`); await page.waitForSelector('#orderList');
    const s2 = await S(), k = s2.orders.find((x) => x.id === kId);
    assert.equal(k.status, 'khata'); assert.equal(k.customerId, cId);
    assert.equal(s2.entries.length, e0 + 1); assert.deepEqual([s2.entries.at(-1).type, s2.entries.at(-1).amount, s2.entries.at(-1).customerId], ['credit', k.total, cId]);

    // hands-free: sentences add to the order being taken until "bas"; the next sentence starts a new ticket
    await page.evaluate(() => { window.bolkhata.state().settings.handsFree = true; });
    await hear('ek samosa'); await page.waitForSelector('#orderTk');
    const hId = await page.evaluate(() => location.hash.split('/')[2]);
    await hear('do lassi');
    await hear('bas');
    const h = (await S()).orders.find((x) => x.id === hId);
    assert.deepEqual(h.lines.map((l) => l.itemId).sort(), ['lassi', 'samosa'].sort(), 'both sentences on one order');
    await hear('ek idli');
    assert.notEqual(await page.evaluate(() => location.hash.split('/')[2]), hId, 'after "bas" a new order starts');
    await page.evaluate(() => { window.bolkhata.state().settings.handsFree = false; });
    step('restaurant: menu edit, spoken order, vague ask → card, ±, table, paid, khata, hands-free until bas');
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
    await page.click('#obSkip'); await page.waitForSelector('#punch');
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
    // the settings sheet, then the restaurant screens, in every language at the narrowest and widest sizes
    await p.evaluate(() => (location.hash = '')); await p.waitForSelector('#punch');
    await p.click('#setBtn'); await p.waitForSelector('#sConnect');
    assert.equal(await p.evaluate(() => { const d = document.querySelector('#sheet'); return d.scrollWidth - d.clientWidth; }), 0, `settings fit at ${w}px`);
    await p.keyboard.press('Escape');
    await p.evaluate(() => window.bolkhata.loadDemo('restaurant')); await p.waitForSelector('#orderList');
    await p.evaluate(() => { window.bolkhata.state().settings.speak = false; return window.bolkhata.hear('do masala dosa aur ek filter coffee'); }); await p.waitForSelector('#orderTk');
    await p.evaluate(() => window.bolkhata.hear('kuch meetha')); await p.waitForSelector('.vague .dcard');
    const oid = await p.evaluate(() => location.hash.split('/')[2]);
    for (const lang of w === 390 ? ['hi'] : ['hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'or', 'ml', 'pa', 'en']) {
      await p.evaluate((l) => window.bolkhata.lang(l), lang);
      for (const r of ['', '#/menu', `#/order/${oid}`]) {
        await p.evaluate((h) => (location.hash = h), r); await p.waitForTimeout(120);
        assert.equal(await noSideways(p), 0, `no sideways scroll at ${w}px restaurant ${r || 'home'} in ${lang}`);
        if (!r) assert.ok(await dockOk(p), `dock tabs whole and 48 px at ${w}px restaurant home in ${lang}`);
      }
    }
    await p.evaluate(() => window.bolkhata.lang('hi'));
    if (tag === 'desktop' && shots) {
      await p.evaluate((id) => (location.hash = `#/order/${id}`), oid); await p.waitForTimeout(500); await p.screenshot({ path: `${shots}/33-desktop-order.png` });
      await p.evaluate(() => (location.hash = '#/menu')); await p.waitForTimeout(500); await p.screenshot({ path: `${shots}/34-desktop-menu.png` });
    }
    await p.evaluate(() => window.bolkhata.loadDemo('kirana')); await p.waitForSelector('#tDue');
    await p.evaluate(() => (location.hash = '')); await p.waitForSelector('#punch');
    if (reduced) assert.ok((await p.textContent('#greet')).trim().length > 0, 'reduced motion: the greeting is plain text');
    if (tag && shots) { await p.waitForTimeout(1600); await p.screenshot({ path: `${shots}/${tag === 'dark' ? '13-dark-home' : '14-desktop-home'}.png` }); }
    if (tag && shots) {
      await p.click('#punch', { position: { x: 30, y: 30 } }); await p.evaluate(() => window.__say('Meena ko do sau'));
      await p.waitForSelector('#rail .hint'); await p.waitForTimeout(400);
      await p.screenshot({ path: `${shots}/${tag === 'dark' ? '35-dark-rail' : '36-desktop-rail'}.png` });
      await p.evaluate(() => window.__end()); await p.waitForTimeout(200);
      if (await p.locator('#check').count()) await p.click('#noHalf');
      await p.waitForSelector('#punch');
    }
    await p.evaluate(() => { window.bolkhata.state().settings.speak = false; return window.bolkhata.hear('Ramesh ko do kilo chawal 120 udhaar'); }); await p.waitForSelector('#check');
    assert.equal(await noSideways(p), 0, `no sideways scroll at ${w}px check`);
    const t = await p.locator('#ticket').boundingBox();
    assert.ok(t.x >= 0 && t.x + t.width <= w && t.y >= 0 && t.y + t.height <= h, `ticket fits at ${w}px`);
    if (tag && shots) { await p.waitForTimeout(500); await p.screenshot({ path: `${shots}/${tag === 'dark' ? '17-dark-check' : '16-desktop-check'}.png` }); }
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
