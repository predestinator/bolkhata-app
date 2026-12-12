// Records the demo video: real app in headless Chrome + recorded voices (edge-tts) -> MP4, 1280x720.
// Speech is simulated: each shopkeeper line is played as audio and the same text goes to window.bolkhata.hear(),
// the function the microphone calls. Needs: app served at URL (static), ffmpeg, edge-tts, playwright-core.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';
const URL = process.env.URL || 'http://localhost:8091/demo/stage.html';
const KIT = process.env.KIT || '/workspace/ships/wispr-voice/video-kit';
const EDGE = process.env.EDGE_TTS || `${KIT}/../tools/venv/bin/edge-tts`;
const OUT = process.env.OUT || '/workspace/ships/wispr-voice/bolkhata-demo-v2.mp4';
const V = { narr: 'en-IN-NeerjaNeural', hi: 'hi-IN-MadhurNeural', mr: 'mr-IN-ManoharNeural', app_hi: 'hi-IN-SwaraNeural', app_mr: 'mr-IN-AarohiNeural', app_en: 'en-IN-NeerjaNeural' };
fs.mkdirSync(`${KIT}/clips`, { recursive: true }); fs.mkdirSync(`${KIT}/raw2`, { recursive: true });
const clip = (text, voice, rate = '+0%') => {
  const f = `${KIT}/clips/${crypto.createHash('md5').update(voice + rate + text).digest('hex').slice(0, 12)}.mp3`;
  if (!fs.existsSync(f)) execFileSync(EDGE, ['--voice', voice, '--rate=' + rate, '--text', text, '--write-media', f], { stdio: 'pipe' });
  return { f, d: parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString()) };
};
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: `${KIT}/raw2`, size: { width: 1280, height: 720 } } });
const page = await ctx.newPage();
const t0 = Date.now(), timeline = [];
const wait = (s) => page.waitForTimeout(Math.round(s * 1000));
const play = async (c, pad = 0.25) => { timeline.push({ f: c.f, t: (Date.now() - t0) / 1000 }); await wait(c.d + pad); };
const app = () => page.frame({ url: /index\.html/ });
await page.goto(URL); await wait(0.6);
await app().evaluate(() => { localStorage.clear(); });
await app().goto(new globalThis.URL('../index.html', URL).href); await wait(0.8);
const S = (step, h) => page.evaluate(([a, b]) => window.stage.set(a, b), [step, h]);
const narr = (t) => play(clip(t, V.narr, '+10%'), 0.1);
let seen = 0;
async function replyNow() {
  const [last, n] = await app().evaluate(() => [window.__spoken.at(-1), window.__spoken.length]);
  if (!last || n === seen) return; seen = n;
  await page.evaluate((t) => window.stage.reply(t), last.text);
  const v = last.lang.startsWith('mr') ? V.app_mr : last.lang.startsWith('en') ? V.app_en : V.app_hi;
  await play(clip(last.text, v, '+15%'), 0.15);
}
async function say(text, voice = V.hi) {
  await page.evaluate((t) => { window.stage.said(t); window.stage.reply(); }, text);
  await play(clip(text, voice, '+10%'), 0);
  await app().evaluate((t) => window.bolkhata.hear(t), text); await wait(0.3);
  await replyNow();
}

await page.evaluate(() => window.stage.title('बोलखाता · BolKhata', 'The udhaar book you just talk to. For kirana and small shops, in Hindi, Marathi and English.'));
await narr('BolKhata. The shop khata you just talk to.');
await wait(0.4);
await page.evaluate(() => window.stage.hideTitle());
await S('Open the app', 'Straight to the dashboard. One big mic.');
await narr('Opens straight to the dashboard. No login, no key.');
await S('1 · Speak an entry', 'Say it the way you already do.');
await say('रमेश भाऊ, दो किलो चावल, एक सौ बीस, उधार में लिख दो');
await say('हाँ');
await wait(0.3);
await S('2 · New customer by voice', 'Every customer gets a short number.');
await say('नया ग्राहक सुरेश पवार, फोन 98765 43210');
await app().click('#rOk'); await wait(0.3); await replyNow();
await S('3 · Use the number', 'No need to spell names.');
await say('सात नंबर का कितना बाकी?');
await S('4 · Marathi too', 'Asks and answers in your language.');
await say('सुनीता ताईंचे किती बाकी आहे?', V.mr);
await S('5 · Week and month', 'A calendar of every rupee, with icons.');
await say('इस हफ़्ते का हिसाब');
await wait(0.5);
await app().click('#calMonthBtn'); await wait(0.6);
await app().evaluate(() => document.querySelector('#calMonth .day.today')?.click()); await wait(0.5);
await app().evaluate(() => window.scrollTo({ top: 430, behavior: 'smooth' })); await wait(1.0);
await S('6 · Remind', 'Reminder with a UPI link, ready for WhatsApp.');
await say('रमेश को याद दिलाओ');
await wait(0.6);
await page.evaluate(() => window.stage.title('Bolo, aur khata ho gaya.', 'Works offline · Hindi, Marathi, English · Wispr Flow speech plugs in with a key · runs with docker compose up, no secrets'));
await narr('Works offline. Bolo, aur khata ho gaya.');
await wait(0.4);
const dur = (Date.now() - t0) / 1000;
await ctx.close(); await browser.close();
const raw = await page.video().path();
fs.writeFileSync(`${KIT}/timeline-v2.json`, JSON.stringify({ raw, dur, timeline }, null, 1));
const inputs = ['-i', raw], filters = [];
timeline.forEach((c, i) => { inputs.push('-i', c.f); const ms = Math.max(0, Math.round(c.t * 1000)); filters.push(`[${i + 1}:a]adelay=${ms}|${ms}[a${i}]`); });
const mix = `${filters.join(';')};${timeline.map((_, i) => `[a${i}]`).join('')}amix=inputs=${timeline.length}:normalize=0,apad[aout]`;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', mix, '-map', '0:v', '-map', '[aout]', '-t', String(Math.min(dur, 175)), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '22', '-r', '30', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', OUT], { stdio: 'inherit' });
console.log('DONE', OUT, dur.toFixed(1) + 's');
