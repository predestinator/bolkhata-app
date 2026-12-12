// The pay page a reminder links to: <host>/pay?pa=<UPI ID>&pn=<payee>&am=<amount>&tn=<note>&l=<language>.
// WhatsApp does not make upi:// links tappable, so reminders carry this https page instead. It opens the UPI app with
// the same deep link the app builds (upi.js upiLink), draws that link as a QR code for paying from another phone, and
// copies the UPI ID. The link holds the shop's payment details only, nothing about the customer, and the page sends
// nothing anywhere: every check below runs here.
import { cashHTML } from './cash.js';
import { icon } from './icons.js';
import { isLang } from './langs.js';
import { qrCode, qrSVG, capacity, MAX_VERSION } from './qr.js';
import { upiLink, validVpa, validName, DEFAULT_NOTE, MIN_AMOUNT, MAX_AMOUNT } from './upi.js';

// The page's words in every language BolKhata speaks (src/langs.js). Kept here, not in i18n.js: the page loads alone.
export const STRINGS = {
  pay: { hi: 'UPI से भुगतान करें', mr: 'UPI ने पैसे भरा', en: 'Pay with UPI', bn: 'UPI দিয়ে টাকা দিন', te: 'UPIతో కట్టండి',
    ta: 'UPI-ல் கட்டுங்கள்', gu: 'UPI થી ચૂકવો', kn: 'UPI ಮೂಲಕ ಕಟ್ಟಿ', or: 'UPI ରେ ଦିଅନ୍ତୁ', ml: 'UPI വഴി അടയ്ക്കൂ', pa: 'UPI ਨਾਲ ਭੁਗਤਾਨ ਕਰੋ' },
  scan: { hi: 'दूसरे फ़ोन से? यह कोड किसी भी UPI ऐप से स्कैन करें।', mr: 'दुसऱ्या फोनवरून? हा कोड कोणत्याही UPI ॲपने स्कॅन करा.',
    en: 'Paying from another phone? Scan this code with any UPI app.', bn: 'অন্য ফোন থেকে? যেকোনো UPI অ্যাপে এই কোড স্ক্যান করুন।',
    te: 'వేరే ఫోన్ నుంచా? ఏ UPI యాప్‌తోనైనా ఈ కోడ్ స్కాన్ చేయండి.', ta: 'வேறு போனிலிருந்தா? எந்த UPI ஆப்பிலும் இந்தக் கோடை ஸ்கேன் செய்யுங்கள்.',
    gu: 'બીજા ફોનથી? કોઈ પણ UPI એપથી આ કોડ સ્કેન કરો.', kn: 'ಬೇರೆ ಫೋನಿನಿಂದಾ? ಯಾವುದೇ UPI ಆ್ಯಪ್‌ನಲ್ಲಿ ಈ ಕೋಡ್ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.',
    or: 'ଅନ୍ୟ ଫୋନରୁ? ଯେକୌଣସି UPI ଆପରେ ଏହି କୋଡ୍ ସ୍କାନ କରନ୍ତୁ।', ml: 'മറ്റൊരു ഫോണിൽ നിന്നാണോ? ഏതെങ്കിലും UPI ആപ്പിൽ ഈ കോഡ് സ്കാൻ ചെയ്യൂ.',
    pa: 'ਦੂਜੇ ਫ਼ੋਨ ਤੋਂ? ਕਿਸੇ ਵੀ UPI ਐਪ ਨਾਲ ਇਹ ਕੋਡ ਸਕੈਨ ਕਰੋ।' },
  qr: { hi: 'इस भुगतान का QR कोड', mr: 'या पेमेंटचा QR कोड', en: 'QR code for this payment', bn: 'এই পেমেন্টের QR কোড', te: 'ఈ పేమెంట్ QR కోడ్',
    ta: 'இந்தப் பேமெண்டின் QR கோடு', gu: 'આ પેમેન્ટનો QR કોડ', kn: 'ಈ ಪೇಮೆಂಟ್‌ನ QR ಕೋಡ್', or: 'ଏହି ପେମେଣ୍ଟର QR କୋଡ୍', ml: 'ഈ പേയ്‌മെന്റിന്റെ QR കോഡ്',
    pa: 'ਇਸ ਭੁਗਤਾਨ ਦਾ QR ਕੋਡ' },
  copy: { hi: 'UPI ID कॉपी करें', mr: 'UPI ID कॉपी करा', en: 'Copy UPI ID', bn: 'UPI ID কপি করুন', te: 'UPI ID కాపీ చేయండి', ta: 'UPI ID-ஐ காப்பி செய்யுங்கள்',
    gu: 'UPI ID કૉપી કરો', kn: 'UPI ID ಕಾಪಿ ಮಾಡಿ', or: 'UPI ID କପି କରନ୍ତୁ', ml: 'UPI ID കോപ്പി ചെയ്യൂ', pa: 'UPI ID ਕਾਪੀ ਕਰੋ' },
  copied: { hi: 'कॉपी हो गया', mr: 'कॉपी झाले', en: 'Copied', bn: 'কপি হয়েছে', te: 'కాపీ అయింది', ta: 'காப்பி ஆனது', gu: 'કૉપી થયું', kn: 'ಕಾಪಿ ಆಯಿತು',
    or: 'କପି ହେଲା', ml: 'കോപ്പി ചെയ്തു', pa: 'ਕਾਪੀ ਹੋ ਗਿਆ' },
  check: { hi: 'पैसे भेजने से पहले देख लें कि UPI ऐप में यही नाम दिखे।', mr: 'पैसे पाठवण्याआधी UPI ॲपमध्ये हेच नाव दिसते का ते पाहा.',
    en: 'Before you pay, check that your UPI app shows this name.', bn: 'টাকা পাঠানোর আগে দেখে নিন UPI অ্যাপে এই নামই দেখাচ্ছে কি না।',
    te: 'డబ్బు పంపే ముందు UPI యాప్‌లో ఇదే పేరు కనిపిస్తోందో చూసుకోండి.', ta: 'பணம் அனுப்பும் முன் UPI ஆப்பில் இதே பெயர் வருகிறதா என்று பாருங்கள்.',
    gu: 'પૈસા મોકલતા પહેલાં જોઈ લો કે UPI એપમાં આ જ નામ દેખાય છે.', kn: 'ಹಣ ಕಳುಹಿಸುವ ಮೊದಲು UPI ಆ್ಯಪ್‌ನಲ್ಲಿ ಇದೇ ಹೆಸರು ಕಾಣುತ್ತಿದೆಯೇ ನೋಡಿ.',
    or: 'ଟଙ୍କା ପଠାଇବା ଆଗରୁ ଦେଖନ୍ତୁ UPI ଆପରେ ଏହି ନାମ ଦେଖାଉଛି କି ନାହିଁ।', ml: 'പണം അയയ്ക്കുന്നതിന് മുമ്പ് UPI ആപ്പിൽ ഇതേ പേര് കാണുന്നുണ്ടോ എന്ന് നോക്കൂ.',
    pa: 'ਪੈਸੇ ਭੇਜਣ ਤੋਂ ਪਹਿਲਾਂ ਵੇਖ ਲਓ ਕਿ UPI ਐਪ ਵਿੱਚ ਇਹੀ ਨਾਮ ਦਿਸਦਾ ਹੈ।' },
  bad: { hi: 'यह भुगतान लिंक सही नहीं है।', mr: 'ही पेमेंट लिंक बरोबर नाही.', en: 'This payment link is not right.', bn: 'এই পেমেন্ট লিংকটা ঠিক নয়।',
    te: 'ఈ పేమెంట్ లింక్ సరిగా లేదు.', ta: 'இந்தப் பேமெண்ட் லிங்க் சரியில்லை.', gu: 'આ પેમેન્ટ લિંક બરાબર નથી.', kn: 'ಈ ಪೇಮೆಂಟ್ ಲಿಂಕ್ ಸರಿಯಿಲ್ಲ.',
    or: 'ଏହି ପେମେଣ୍ଟ ଲିଙ୍କ ଠିକ୍ ନାହିଁ।', ml: 'ഈ പേയ്‌മെന്റ് ലിങ്ക് ശരിയല്ല.', pa: 'ਇਹ ਭੁਗਤਾਨ ਲਿੰਕ ਠੀਕ ਨਹੀਂ ਹੈ।' },
  badHelp: { hi: 'दुकान से नया लिंक माँग लें।', mr: 'दुकानातून नवीन लिंक मागून घ्या.', en: 'Ask the shop for a new one.', bn: 'দোকান থেকে নতুন লিংক চেয়ে নিন।',
    te: 'దుకాణం నుంచి కొత్త లింక్ అడగండి.', ta: 'கடையில் புதிய லிங்க் கேளுங்கள்.', gu: 'દુકાન પાસેથી નવી લિંક માગી લો.', kn: 'ಅಂಗಡಿಯಿಂದ ಹೊಸ ಲಿಂಕ್ ಕೇಳಿ.',
    or: 'ଦୋକାନରୁ ନୂଆ ଲିଙ୍କ ମାଗନ୍ତୁ।', ml: 'കടയിൽ നിന്ന് പുതിയ ലിങ്ക് ചോദിക്കൂ.', pa: 'ਦੁਕਾਨ ਤੋਂ ਨਵਾਂ ਲਿੰਕ ਮੰਗ ਲਓ।' },
};
/** The page's word for key in lang, English when that language has none. */
export const say = (key, lang) => STRINGS[key][lang] ?? STRINGS[key].en;

// Rupees with at most two decimals, written plainly: no sign, exponent, grouping commas or leading zeros.
const AMOUNT = /^(0|[1-9]\d{0,6})(\.\d{1,2})?$/;
const ONCE = ['pa', 'pn', 'am', 'tn', 'cu'];

/**
 * Reads the page's query. { ok: true, lang, vpa, payee, amount, note } when it is a payment the page can show, else
 * { ok: false, lang, errors } naming the bad params. A param given twice is refused, so no two readers can disagree
 * on whom to pay. An unknown or missing l means English; unknown params are ignored.
 */
export function readPay(search) {
  const q = new URLSearchParams(search);
  const l = q.get('l');
  const lang = isLang(l) ? l : 'en';
  const bad = new Set(ONCE.filter((k) => q.getAll(k).length > 1));
  const vpa = q.get('pa') ?? '';
  if (!validVpa(vpa)) bad.add('pa');
  const payee = (q.get('pn') ?? '').trim();
  if (!validName(payee)) bad.add('pn');
  const am = q.get('am') ?? '';
  const amount = AMOUNT.test(am) ? Number(am) : NaN;
  if (!(amount >= MIN_AMOUNT && amount <= MAX_AMOUNT)) bad.add('am');
  const tn = (q.get('tn') ?? '').trim();
  if (tn && !validName(tn)) bad.add('tn');
  if (q.has('cu') && q.get('cu') !== 'INR') bad.add('cu');
  if (bad.size) return { ok: false, lang, errors: ONCE.filter((k) => bad.has(k)) };
  return { ok: true, lang, vpa, payee, amount, note: tn || DEFAULT_NOTE };
}

/**
 * The QR code of the payment's deep link as { href, svg }. The encoder stops at version 10 (213 bytes) and a
 * %-encoded Indian-script letter takes 9 bytes, so a link too long is tried without its note, the one optional part,
 * then with the payee name cut short (the UPI app shows the bank's name for the ID anyway). null when even the ID alone
 * does not fit, and the page shows no code.
 */
export function payQR(p, label = '') {
  const bare = (x) => upiLink(x).replace(/&tn=[^&]*$/, '');
  const name = [...p.payee];
  const tries = [upiLink(p), bare(p)];
  for (let k = name.length - 1; k >= 1; k--) tries.push(bare({ ...p, payee: name.slice(0, k).join('').trim() || name[0] }));
  const href = tries.find((h) => new TextEncoder().encode(h).length <= capacity(MAX_VERSION));
  if (!href) return null;
  // Dark brown on cream: the shop's colours with the contrast scanners need, in dark mode too.
  return { href, svg: qrSVG(qrCode(href), { dark: '#1a120d', light: '#fffcf7', label, id: 'payQr' }) };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** ₹1,240 or ₹215.50, Indian grouping. */
export const rupees = (n) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const holes = '<i class="hole" aria-hidden="true"></i><i class="hole two" aria-hidden="true"></i>';

/** The page for a read query: a payment slip with the button, the QR code and the copy button, or a plain error. */
export function payHTML(r) {
  const T = (k) => esc(say(k, r.lang));
  if (!r.ok) {
    return `<article class="receipt k-close pay-tk" aria-labelledby="payBad">
  <header class="rc-head">${holes}${icon('store', 'rc-ic')}<h1 id="payBad">${T('bad')}</h1></header>
  <div class="rc-body"><p class="pay-help">${T('badHelp')}</p></div>
</article>`;
  }
  const amt = rupees(r.amount);
  const href = upiLink(r);
  const qr = payQR(r, say('qr', r.lang));
  return `<article class="receipt k-close printing pay-tk" aria-labelledby="payee">
  <header class="rc-head">${holes}${icon('store', 'rc-ic')}<h1 id="payee">${esc(r.payee)}</h1><span class="rc-shop" id="payVpa">${esc(r.vpa)}</span></header>
  <div class="rc-body">
    <p class="pay-amt"><b id="payAmt">${esc(amt)}</b></p>
    <div class="pay-cash" aria-hidden="true">${cashHTML(r.amount)}</div>
    <a class="btn ink pay-go" id="payBtn" href="${esc(href)}">${icon('indian-rupee')}<span>${T('pay')}</span></a>
  </div>
</article>
<section class="pay-alt">
  ${qr ? `<figure class="pay-qr">${qr.svg}<figcaption>${T('scan')}</figcaption></figure>` : ''}
  <button type="button" class="btn quiet pay-copy" id="payCopy">${icon('copy')}<span>${T('copy')}</span></button>
  <p class="pay-check">${T('check')}</p>
  <p class="vh" role="status" id="payStatus"></p>
</section>`;
}

/** Renders the page into #pay for the query in search and wires the copy button. Returns what readPay read. */
export function mountPay(doc, search) {
  const r = readPay(search);
  const root = doc.getElementById('pay');
  doc.documentElement.lang = r.lang;
  doc.title = r.ok ? `${r.payee} · ${rupees(r.amount)}` : say('bad', r.lang);
  root.dataset.state = r.ok ? 'ok' : 'bad';
  if (!r.ok) root.dataset.errors = r.errors.join(' ');
  root.innerHTML = payHTML(r);
  const btn = doc.getElementById('payCopy');
  if (btn) {
    let timer = 0;
    btn.onclick = async () => {
      let copied = false;
      try { await navigator.clipboard.writeText(r.vpa); copied = true; } catch { /* no clipboard here: select the ID so it can be copied by hand */ }
      if (!copied) {
        const range = doc.createRange();
        range.selectNodeContents(doc.getElementById('payVpa'));
        const sel = doc.getSelection();
        sel.removeAllRanges(); sel.addRange(range);
        return;
      }
      btn.dataset.done = '';
      btn.innerHTML = `${icon('check')}<span>${esc(say('copied', r.lang))}</span>`;
      doc.getElementById('payStatus').textContent = say('copied', r.lang);
      clearTimeout(timer);
      timer = setTimeout(() => { delete btn.dataset.done; btn.innerHTML = `${icon('copy')}<span>${esc(say('copy', r.lang))}</span>`; }, 2500);
    };
  }
  return r;
}

if (typeof document !== 'undefined' && document.getElementById('pay')) mountPay(document, location.search);
