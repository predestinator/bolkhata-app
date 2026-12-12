// The https pay link a reminder carries (src/upi.js, re-exported by ledger.js) and the pay page it opens (src/pay.js):
// the link's encoding, the page's strict reading of its query, and its words in all 11 languages.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../src/ledger.js';
import { upiLink, payLink, reminderPayLink, linkParams, validVpa, validName, validAmount, PAY_BASE } from '../src/upi.js';
import { readPay, payHTML, payQR, rupees, say, STRINGS } from '../src/pay.js';
import { CODES, LANG } from '../src/langs.js';

const shop = 'Shree Ganesh Kirana';
const qs = (o) => '?' + new URLSearchParams(o).toString();
const good = { pa: 'shreeganesh@upi', pn: shop, am: '1240.50', tn: 'BolKhata udhaar', l: 'hi' };

test('payLink: the https page on fly with the deep link\'s params, encoded the same way, then the language', () => {
  assert.equal(PAY_BASE, 'https://bolkhata-in.fly.dev');
  assert.equal(payLink({ vpa: 'shreeganesh@upi', payee: shop, amount: 215, lang: 'mr' }),
    'https://bolkhata-in.fly.dev/pay?pa=shreeganesh%40upi&pn=Shree%20Ganesh%20Kirana&am=215.00&tn=BolKhata%20udhaar&l=mr');
  assert.equal(payLink({ vpa: 'a.b-c_d@ok', payee: "Ram & Sons (Pune)! ~'*", amount: 1240.5, note: 'उधार बाकी', base: 'http://localhost:8080/' }),
    'http://localhost:8080/pay?pa=a.b-c_d%40ok&pn=Ram%20%26%20Sons%20%28Pune%29%21%20%7E%27*&am=1240.50&tn=%E0%A4%89%E0%A4%A7%E0%A4%BE%E0%A4%B0%20%E0%A4%AC%E0%A4%BE%E0%A4%95%E0%A5%80');
  // every param means what it means in the deep link
  const args = { vpa: 'ramesh@oksbi', payee: 'श्री गणेश किराना', amount: 99.9, note: 'udhaar' };
  const up = new URL(upiLink(args).replace('upi://pay', 'https://x/pay')).searchParams, pp = new URL(payLink(args)).searchParams;
  for (const k of ['pa', 'pn', 'am', 'tn']) assert.equal(pp.get(k), up.get(k), k);
  assert.equal(pp.has('l'), false, 'no language unless given');
  assert.equal(pp.has('cu'), false, 'always rupees');
});

test('ledger re-exports the one upiLink and payLink, so the app, iOS and the page build the same links', () => {
  assert.equal(K.upiLink, upiLink);
  assert.equal(K.payLink, payLink);
  assert.equal(upiLink({ vpa: 'shreeganesh@upi', payee: shop, amount: 120 }),
    'upi://pay?pa=shreeganesh%40upi&pn=Shree%20Ganesh%20Kirana&am=120.00&cu=INR&tn=BolKhata%20udhaar');
});

test('the checks: UPI IDs, names and amounts', () => {
  for (const v of ['shreeganesh@upi', 'ramesh@oksbi', 'a.b-c_d@ok', '9876543210@ybl', 'ab@kotak811']) assert.ok(validVpa(v), v);
  for (const v of ['', 'a@upi', 'shreeganesh', '@upi', 'ram esh@upi', 'ramesh@@upi', 'ramesh@1bank', 'ramesh@u', 'r@m@upi', 'रमेश@upi', 'x'.repeat(260) + '@upi', 'x'.repeat(250) + '@' + 'u'.repeat(10), null, 42]) assert.ok(!validVpa(v), String(v));
  for (const n of ['Shree Ganesh Kirana', 'श्री गणेश किराना', 'x'.repeat(60), '  padded  ', 'ಆ್ಯಪ್ ಅಂಗಡಿ']) assert.ok(validName(n), n);
  for (const n of ['', '   ', 'x'.repeat(61), 'a\nb', 'tab\there', 'Shop‮evil', 'a⁦b', 'bell\u0007', undefined]) assert.ok(!validName(n), JSON.stringify(n));
  for (const a of [1, 1.5, 215.5, 1240.35, 1e6]) assert.ok(validAmount(a), String(a));
  for (const a of [0, 0.99, 1e6 + 0.01, -5, NaN, Infinity, 1.005, '120']) assert.ok(!validAmount(a), String(a));
});

test('reminderPayLink: a deep link becomes the pay page in the customer\'s language; nothing payable gives ""', () => {
  const link = upiLink({ vpa: 'shreeganesh@upi', payee: shop, amount: 215 });
  assert.equal(reminderPayLink(link, 'ta'), payLink({ vpa: 'shreeganesh@upi', payee: shop, amount: 215, lang: 'ta' }));
  assert.equal(reminderPayLink(link, 'ta', 'https://pay.example.in'), 'https://pay.example.in/pay?pa=shreeganesh%40upi&pn=Shree%20Ganesh%20Kirana&am=215.00&tn=BolKhata%20udhaar&l=ta');
  const https = payLink({ vpa: 'shreeganesh@upi', payee: shop, amount: 215, lang: 'hi' });
  assert.equal(reminderPayLink(https, 'en'), https, 'an https pay link is kept as it is');
  assert.equal(reminderPayLink('https://bolkhata-in.fly.dev/pay?pa=&pn=x'), '');
  const long = 'Shree Ganesh Kirana and General Stores, Main Road, Near the Bus Stand';
  assert.equal(new URL(reminderPayLink(upiLink({ vpa: 'a.b@ok', payee: long, amount: 50 }))).searchParams.get('pn'), [...long].slice(0, 60).join(''), 'long names cut to 60');
  for (const bad of ['', null, 'upi://pay?pn=x&am=5', upiLink({ vpa: '', payee: shop, amount: 215 }), upiLink({ vpa: 'bad id@upi', payee: shop, amount: 215 }),
    upiLink({ vpa: 'a.b@ok', payee: shop, amount: 0 }), upiLink({ vpa: 'a.b@ok', payee: shop, amount: 2e6 }), upiLink({ vpa: 'a.b@ok', payee: '  ', amount: 5 }),
    'upi://pay?pa=a.b%40ok&pn=%E0%A4&am=5.00', 'javascript:alert(1)', 'tel:123']) {
    assert.equal(reminderPayLink(bad, 'hi'), '', String(bad));
  }
});

test('linkParams reads a query without URLSearchParams (JavaScriptCore has none)', () => {
  assert.deepEqual({ ...linkParams('upi://pay?pa=a%40b&pn=Ram%20%26%20Co&pn=second&x&am=5+0#frag') }, { pa: 'a@b', pn: 'Ram & Co', x: '', am: '5 0' });
  assert.deepEqual({ ...linkParams('no query') }, {});
  assert.equal(Object.getPrototypeOf(linkParams('?__proto__=1')), null, 'no prototype to pollute');
});

test('the reminder text carries the pay link in the customer\'s own language, or asks at the shop', () => {
  const link = upiLink({ vpa: 'shreeganesh@upi', payee: shop, amount: 215 });
  for (const lang of CODES) {
    const c = { ...K.SEED_CUSTOMERS[0], lang };
    const t = K.reminderText(c, 215, shop, link);
    const [url] = t.match(/https:\/\/\S+/) || [];
    assert.ok(url, `${lang}: a link`);
    const r = readPay(new URL(url).search);
    assert.equal(r.ok, true, `${lang}: the page accepts it`);
    assert.deepEqual([r.lang, r.vpa, r.payee, r.amount], [lang, 'shreeganesh@upi', shop, 215]);
  }
  assert.match(K.reminderText({ ...K.SEED_CUSTOMERS[0], lang: 'xx' }, 215, shop, link), /&l=en /, 'an unknown language links the English page');
  assert.match(K.reminderText({ ...K.SEED_CUSTOMERS[0], lang: 'en' }, 0, shop, upiLink({ vpa: 'shreeganesh@upi', payee: shop, amount: 0 })), /pay at the shop/, 'no link to a page that would refuse ₹0');
});

test('readPay: a good query', () => {
  assert.deepEqual(readPay(qs(good)), { ok: true, lang: 'hi', vpa: 'shreeganesh@upi', payee: shop, amount: 1240.5, note: 'BolKhata udhaar' });
  assert.equal(readPay(qs({ ...good, am: '120' })).amount, 120);
  assert.equal(readPay(qs({ ...good, am: '1000000.00' })).ok, true);
  assert.equal(readPay(qs({ ...good, tn: '' })).note, 'BolKhata udhaar', 'no note: the app\'s note');
  assert.equal(readPay(qs({ ...good, pn: '  Ganesh  ' })).payee, 'Ganesh');
  assert.equal(readPay(qs({ ...good, cu: 'INR', utm_source: 'x' })).ok, true, 'cu=INR and unknown params are fine');
  const { tn, ...noNote } = good; void tn;
  assert.equal(readPay(qs(noNote)).ok, true);
  // a link straight from payLink, Devanagari payee and note included
  assert.equal(readPay(new URL(payLink({ vpa: 'ramesh@oksbi', payee: 'श्री गणेश किराना', amount: 95, note: 'उधार', lang: 'mr' })).search).payee, 'श्री गणेश किराना');
});

test('readPay: language from l, English otherwise', () => {
  for (const l of CODES) assert.equal(readPay(qs({ ...good, l })).lang, l);
  for (const l of ['', 'xx', 'HI', 'hi-IN', 'ur']) assert.equal(readPay(qs({ ...good, l })).lang, 'en', l);
  const { l, ...noLang } = good; void l;
  assert.equal(readPay(qs(noLang)).lang, 'en');
  assert.equal(readPay('?l=ta').lang, 'ta', 'a bad payment keeps its language for the error');
});

test('readPay: refuses what it cannot pay, naming the params', () => {
  const bad = (o) => readPay(typeof o === 'string' ? o : qs({ ...good, ...o }));
  assert.deepEqual(bad('').errors, ['pa', 'pn', 'am']);
  assert.deepEqual(bad('?').errors, ['pa', 'pn', 'am']);
  for (const pa of ['', 'shreeganesh', 'a b@upi', 'x@1', '<script>@upi']) assert.deepEqual(bad({ pa }).errors, ['pa'], pa);
  for (const pn of ['', '   ', 'x'.repeat(61), 'Shop‮evil', 'line\nbreak']) assert.deepEqual(bad({ pn }).errors, ['pn'], JSON.stringify(pn));
  for (const am of ['', '0', '0.99', '0.50', '1000000.01', '2000000', '-5', '+5', '1e3', '12.345', '1,240', '012', '12.', '.5', ' 5', 'NaN', 'Infinity', '0x10'])
    assert.deepEqual(bad({ am }).errors, ['am'], am);
  assert.deepEqual(bad({ tn: 'x'.repeat(61) }).errors, ['tn']);
  assert.deepEqual(bad({ cu: 'USD' }).errors, ['cu']);
  const twice = qs(good) + '&pa=thief@ybl';
  assert.deepEqual(readPay(twice).errors, ['pa'], 'a second pa is refused, not guessed between');
  assert.deepEqual(readPay(qs(good) + '&am=1').errors, ['am']);
  for (const r of [bad({ pa: '' }), bad({ am: '0' })]) { assert.equal(r.ok, false); assert.equal(r.lang, 'hi'); assert.equal('vpa' in r, false, 'nothing to pay from a bad query'); }
});

test('the page: the deep link on the button, the amount drawn big, the QR code, names escaped', () => {
  const r = readPay(qs({ ...good, pn: 'Ram <b>&</b> "Sons"' }));
  const html = payHTML(r);
  const href = upiLink({ vpa: 'shreeganesh@upi', payee: 'Ram <b>&</b> "Sons"', amount: 1240.5, note: 'BolKhata udhaar' });
  assert.ok(html.includes(`id="payBtn" href="${href.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`), 'the button opens the deep link');
  assert.match(html, /<b id="payAmt">₹1,240.50<\/b>/);
  assert.match(html, /<h1 id="payee">Ram &lt;b&gt;&amp;&lt;\/b&gt; &quot;Sons&quot;<\/h1>/);
  assert.ok(!html.includes('<b>&</b>'), 'no markup from the link');
  assert.match(html, /<svg [^>]*id="payQr"[^>]*role="img" aria-label="इस भुगतान का QR कोड"/);
  assert.match(html, /class="money note"/, 'the notes');
  assert.match(html, /UPI से भुगतान करें/);
  const err = payHTML(readPay('?l=ta&am=5'));
  assert.match(err, /id="payBad">இந்தப் பேமெண்ட் லிங்க் சரியில்லை\.</);
  assert.ok(!/payBtn|payQr|payCopy/.test(err), 'nothing to pay with on the error');
  assert.equal(rupees(1240), '₹1,240'); assert.equal(rupees(215.5), '₹215.50'); assert.equal(rupees(100000), '₹1,00,000');
});

test('the page\'s QR code holds the deep link; a link too long for version 10 drops the note, then shortens the name', () => {
  const p = { vpa: 'shreeganesh@upi', payee: shop, amount: 215, note: 'BolKhata udhaar' };
  assert.equal(payQR(p).href, upiLink(p));
  const bytes = (s) => new TextEncoder().encode(s).length;
  const mid = { ...p, payee: 'श्री गणेश किराना' }; // a %-encoded Devanagari letter is 9 bytes
  assert.ok(bytes(upiLink(mid)) <= 213 ? payQR(mid).href === upiLink(mid) : payQR(mid).href === upiLink(mid).replace(/&tn=.*$/, ''));
  const long = { ...p, payee: 'श्री गणेश किराना जनरल स्टोर्स मेन रोड' };
  const q = payQR(long);
  const pn = new URL(q.href.replace('upi://pay', 'https://x/pay')).searchParams;
  assert.equal(pn.has('tn'), false, 'note dropped');
  assert.ok(long.payee.startsWith(pn.get('pn')) && pn.get('pn').length < long.payee.length, 'name cut short');
  assert.deepEqual([pn.get('pa'), pn.get('am'), pn.get('cu')], ['shreeganesh@upi', '215.00', 'INR'], 'who and how much never change');
  assert.ok(bytes(q.href) <= 213 && bytes(q.href) > 200, 'cut only as far as needed');
  assert.match(q.svg, /^<svg [^>]*viewBox="0 0 65 65"/, 'version 10: 57 modules and the quiet zone');
  assert.equal(payQR({ ...p, vpa: 'x'.repeat(200) + '@upi' }), null, 'no code rather than a broken one');
});

test('the page\'s words exist in all 11 languages, each in its own script', () => {
  for (const [key, table] of Object.entries(STRINGS)) {
    assert.deepEqual(Object.keys(table).sort(), [...CODES].sort(), key);
    for (const lang of CODES) {
      const s = say(key, lang);
      assert.ok(s.trim(), `${key} ${lang}`);
      assert.doesNotMatch(s, /!/, `${key} ${lang}: no exclamation marks`);
      const blocks = new Set([...s].map((ch) => ch.codePointAt(0)).filter((cp) => cp >= 0x0900 && cp <= 0x0d7f && cp !== 0x0964 && cp !== 0x0965).map((cp) => 0x0900 + Math.floor((cp - 0x0900) / 0x80) * 0x80));
      if (lang === 'en') assert.equal(blocks.size, 0, `${key} en: Latin only`);
      else assert.deepEqual([...blocks], [LANG[lang].block], `${key} ${lang}: its own script only`);
      if (lang !== 'en' && lang !== 'hi' && lang !== 'mr') assert.notEqual(s, say(key, 'hi'), `${key} ${lang}: not Hindi`);
    }
  }
  assert.equal(say('pay', 'xx'), 'Pay with UPI');
});
