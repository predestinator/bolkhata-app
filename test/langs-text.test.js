// Every word the app shows or speaks exists in every language of src/langs.js, in that language's own script.
// Covers the UI labels (i18n.js), the spoken and shared replies (ledger.js), category names (categories.js) and the
// onboarding conversation (onboard.js), including recognising a language named in any language or script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANG_LIST, LANG, CODES } from '../src/langs.js';
import { t, KEYS, EXAMPLES, LANGS, STT_TAG } from '../src/i18n.js';
import * as K from '../src/ledger.js';
import { CATEGORIES, catLabel } from '../src/categories.js';
import * as O from '../src/onboard.js';

const NEW = ['bn', 'te', 'ta', 'gu', 'kn', 'or', 'ml', 'pa'];
const blockOf = (cp) => ((cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a) ? 'latin'
  : cp >= 0x0900 && cp <= 0x0d7f && cp !== 0x0964 && cp !== 0x0965 ? 0x0900 + Math.floor((cp - 0x0900) / 0x80) * 0x80 : null);
/** Letters per script block in s ('latin' or the block's first code point). Dandas are shared, so not counted. */
function scripts(s) {
  const n = new Map();
  for (const ch of String(s)) { const b = blockOf(ch.codePointAt(0)); if (b != null) n.set(b, (n.get(b) || 0) + 1); }
  return n;
}
/** s is a real line in lang: non-empty, no leaked placeholders, own-script letters, and no letters of another Indic script. */
function inScript(s, lang, label) {
  assert.equal(typeof s, 'string', `${label}: not a string`);
  assert.ok(s.trim().length, `${label}: empty`);
  assert.doesNotMatch(s, /undefined|NaN|\[object|\bnull\b/, `${label}: leaked placeholder: ${s}`);
  const n = scripts(s);
  const indic = [...n.keys()].filter((b) => b !== 'latin');
  if (lang === 'en') { assert.equal(indic.length, 0, `${label}: Indic letters in English: ${s}`); return; }
  const own = LANG[lang].block;
  assert.ok(n.get(own) > 0, `${label}: no ${LANG[lang].english} letters: ${s}`);
  assert.deepEqual(indic.filter((b) => b !== own), [], `${label}: another script in ${lang}: ${s}`);
}

const shop = 'Shree Ganesh Kirana';
const link = K.upiLink({ vpa: 'shreeganesh@upi', payee: shop, amount: 215 });
const ramesh = { ...K.SEED_CUSTOMERS[0] };                    // Latin name + Devanagari nameDev
const imran = { ...K.SEED_CUSTOMERS[2] };
const dayOf = (over) => ({ date: '2026-12-12', credit: { total: 625.5, count: 3 }, payment: { total: 565, count: 2 }, count: 5, net: 60.5,
  payers: [{ id: 'c1', no: 1, name: 'Ramesh Patil', nameDev: 'रमेश पाटील', amount: 300, count: 1 }], payerCount: 9,
  takers: [{ id: 'c3', no: 3, name: 'Imran Shaikh', nameDev: 'इमरान शेख', amount: 600, count: 1 }], takerCount: 1, due: 995.5, dueCount: 4, ...over });

test('i18n: LANGS and STT_TAG come from src/langs.js, every language included', () => {
  assert.deepEqual(Object.keys(LANGS), CODES);
  for (const l of LANG_LIST) { assert.equal(LANGS[l.code], l.short); assert.equal(STT_TAG[l.code], l.bcp47); }
});

test('i18n: every label in every language, in its own script; the eight new ones never fall back to Hindi or English', () => {
  assert.ok(KEYS.length > 100);
  for (const key of KEYS) {
    const universal = !scripts(t(key, 'hi')).has(0x0900);   // "SMS": Latin in every language
    for (const lang of CODES) {
      const s = t(key, lang);
      if (universal) { assert.ok(s.trim(), `${key} ${lang}`); continue; }
      inScript(s, lang, `t(${key}, ${lang})`);
      if (NEW.includes(lang)) { assert.notEqual(s, t(key, 'hi'), `${key} ${lang}: Hindi`); assert.notEqual(s, t(key, 'en'), `${key} ${lang}: English`); }
    }
  }
});

test('i18n: a missing language falls back to English, a missing key to the key itself', () => {
  assert.equal(t('home', 'xx'), 'Home');
  assert.equal(t('customers', 'ur'), 'Customers');
  assert.equal(t('no-such-key', 'ta'), 'no-such-key');
});

test('i18n: the dock labels fit about 9 characters at 390 px', () => {
  for (const lang of CODES) for (const key of ['customers', 'calendar']) assert.ok(t(key, lang).length <= 9, `${key} ${lang}: ${t(key, lang)}`);
});

test('i18n: the talk-back and language-switch labels exist in every language', () => {
  for (const key of ['voiceMode', 'vmAuto', 'vmAI', 'vmDevice', 'vmText', 'vmUsing', 'noGoodVoice', 'aiListen', 'langSwitched']) {
    assert.ok(KEYS.includes(key), key);
    for (const lang of CODES) inScript(t(key, lang), lang, `${key} ${lang}`);
  }
});

test('i18n: eight example sentences per language, in its script', () => {
  assert.deepEqual(Object.keys(EXAMPLES).sort(), [...CODES].sort());
  for (const lang of CODES) {
    assert.equal(EXAMPLES[lang].length, 8, lang);
    EXAMPLES[lang].forEach((s, i) => inScript(s, lang, `EXAMPLES.${lang}[${i}]`));
  }
});

test('categories: every label in every language; a missing language falls back to English', () => {
  for (const c of CATEGORIES) {
    for (const lang of CODES) inScript(catLabel(c.id, lang), lang, `catLabel(${c.id}, ${lang})`);
    assert.equal(catLabel(c.id, 'xx'), c.label.en);
  }
});

test('ledger: every reply, in every language, in its script, with Indian money', () => {
  for (const lang of CODES) {
    const c = { ...ramesh, lang };
    const R = (label, s) => inScript(s, lang, `${label} ${lang}`);
    const owes = K.balanceReply(c, 1240, lang);
    R('balanceReply owes', owes); assert.ok(owes.includes('₹1,240'), owes);
    R('balanceReply advance', K.balanceReply(c, -50, lang)); R('balanceReply clear', K.balanceReply(c, 0, lang));
    for (const kind of ['today', 'week', 'month']) R(`periodReply ${kind}`, K.periodReply(kind, { credit: 124000, payment: 300 }, lang));
    assert.ok(K.periodReply('week', { credit: 124000, payment: 300 }, lang).includes('₹1,24,000'), 'Indian grouping');
    R('duesReply', K.duesReply([{ c, bal: 1240 }, { c: imran, bal: 100 }], lang)); R('duesReply empty', K.duesReply([], lang));
    R('dayEndReply none', K.dayEndReply(dayOf({ count: 0 }), lang));
    for (const net of [60.5, -60.5, 0]) R(`dayEndReply net ${net}`, K.dayEndReply(dayOf({ net }), lang));
    const w = K.dayEndWords(lang);
    for (const [k, v] of Object.entries(w)) R(`dayEndWords.${k}`, typeof v === 'function' ? v(k === 'n' ? 1 : 3) : v);
    R('dayEndWords.n(2)', w.n(2));
    R('dayEndText', K.dayEndText(dayOf({}), shop, lang));
    R('savedReply credit', K.savedReply({ type: 'credit', amount: 120 }, c, lang));
    R('savedReply payment', K.savedReply({ type: 'payment', amount: 500 }, c, lang));
    R('entryQuestion', K.entryQuestion({ type: 'credit', amount: 120 }, c, false, lang));
    R('entryQuestion new', K.entryQuestion({ type: 'payment', amount: 120 }, { ...c, no: 8 }, true, lang));
    R('registerQuestion', K.registerQuestion('Suresh Pawar', 8, lang));
    R('registeredReply', K.registeredReply(c, lang));
    R('notFoundReply', K.notFoundReply(42, lang));
    R('unknownNameReply', K.unknownNameReply('Suresh', 8, lang));
    R('nowDueReply', K.nowDueReply(500, lang));
    R('askAmount', K.askAmount(lang)); R('askCustomer', K.askCustomer(lang)); R('cancelledReply', K.cancelledReply(lang));
    R('undoReply ok', K.undoReply(true, lang)); R('undoReply none', K.undoReply(false, lang));
    R('remindReply', K.remindReply(c, 215, lang)); R('openReply', K.openReply(c, 215, lang));
    R('notUnderstood', K.notUnderstood(lang)); R('helpReply', K.helpReply(lang));
    R('entrySpeech credit', K.entrySpeech({ at: '2026-12-12T10:00:00', type: 'credit', amount: 120, note: '' }, c, lang));
    R('entrySpeech payment', K.entrySpeech({ at: '2026-12-12T10:00:00', type: 'payment', amount: 120, note: '' }, c, lang));
  }
});

test('ledger: Devanagari names only in Hindi and Marathi; other scripts get the Latin name', () => {
  for (const lang of CODES) {
    const s = K.balanceReply(ramesh, 10, lang);
    if (lang === 'hi' || lang === 'mr') assert.ok(s.includes('रमेश पाटील'), s);
    else assert.ok(s.includes('Ramesh Patil') && !s.includes('रमेश'), `${lang}: ${s}`);
  }
  const tamilName = { ...ramesh, name: 'ரமேஷ்', nameDev: null };          // a name stored in the customer's own script
  assert.ok(K.balanceReply(tamilName, 10, 'ta').startsWith('ரமேஷ்,'));
});

test('ledger: an unknown language falls back to English, not Hindi', () => {
  assert.equal(K.balanceReply(ramesh, 10, 'xx'), K.balanceReply(ramesh, 10, 'en'));
  assert.equal(K.helpReply('ur'), K.helpReply('en'));
  assert.equal(K.dayEndWords('xx'), K.dayEndWords('en'));
  assert.equal(K.reminderText({ ...ramesh, lang: 'xx' }, 215, shop, link), K.reminderText({ ...ramesh, lang: 'en' }, 215, shop, link));
});

test('ledger: the customer reminder carries the pay link and the sign-off in every language, and asks at the shop without UPI', () => {
  for (const lang of CODES) {
    const c = { ...ramesh, lang };
    const withUpi = K.reminderText(c, 215, shop, link, { owner: 'Sahil', phone: '9876543210' });
    inScript(withUpi, lang, `reminderText ${lang}`);
    const pay = K.payLink({ vpa: 'shreeganesh@upi', payee: shop, amount: 215, lang });
    assert.ok(withUpi.includes(` ${pay} `), `${lang}: pay link in the customer's language, kept whole, set off by spaces`);
    assert.ok(withUpi.includes('₹215') && withUpi.includes(shop), lang);
    assert.ok(withUpi.endsWith('\n— Sahil, 98765 43210'), `${lang}: signed`);
    const noUpi = K.reminderText(c, 215, shop, '', { owner: 'Sahil' });
    inScript(noUpi, lang, `reminderText no UPI ${lang}`);
    assert.ok(!/upi:\/\/|https:/.test(noUpi) && noUpi.endsWith('\n— Sahil'), lang);
    const blankVpa = K.reminderText(c, 215, shop, K.upiLink({ vpa: '', payee: shop, amount: 215 }));
    assert.ok(!/upi:\/\/|https:/.test(blankVpa), `${lang}: a link with no payee counts as no UPI`);
  }
});

test('onboard: every question and line in every language, in its script; show is shorter than say', () => {
  for (const lang of CODES) {
    let p = { answered: [] };
    for (const step of ['lang', 'shop', 'owner', 'upi', 'done']) {
      const q = O.question({ ...p, lang: step === 'lang' ? undefined : lang }, lang);
      assert.equal(q.step, step); assert.equal(q.lang, lang);
      inScript(q.say, lang, `${lang} ${step} say`); inScript(q.show, lang, `${lang} ${step} show`);
      assert.ok(q.show.length < q.say.length, `${lang} ${step}: show is the shorter line`);
      assert.doesNotMatch(q.say + q.show, /!|—/, 'no exclamation marks or em dashes');
      if (step !== 'done') p = { ...p, answered: [...p.answered, step] };
    }
    const base = { lang, answered: ['lang'] };
    for (const step of ['shop', 'owner', 'upi']) {
      const r = O.answer(base, step, '  ');
      assert.equal(r.ok, false); inScript(r.reply, lang, `${lang} ${step} empty`);
      inScript(O.answer(base, step, 'skip').reply, lang, `${lang} ${step} skip`);
    }
    inScript(O.answer(base, 'shop', '!!').reply, lang, `${lang} bad shop`);
    inScript(O.answer(base, 'upi', 'hmm').reply, lang, `${lang} bad upi`);
    inScript(O.answer(base, 'upi', '98765').reply, lang, `${lang} bad phone`);
    inScript(O.answer(base, 'upi', 'ramesh at').reply, lang, `${lang} no handle`);
    inScript(O.answer(base, 'upi', '9876543210').reply, lang, `${lang} phone ok`);
    inScript(O.answer(base, 'upi', 'ramesh@ybl').reply, lang, `${lang} vpa ok`);
    for (const prof of [{}, { owner: 'Ramesh' }, { shop }, { owner: 'Ramesh', shop }]) {
      inScript(O.answer({ ...base, ...prof }, 'done').reply, lang, `${lang} done ${Object.keys(prof)}`);
      inScript(O.question({ ...base, ...prof, answered: ['lang', 'shop', 'owner', 'upi'] }, lang).show, lang, `${lang} ready line`);
    }
  }
});

test('onboard: a language named in any language or script, or the script the answer is spoken in', () => {
  const cases = [
    ['Tamil', 'ta'], ['tamil mein', 'ta'], ['தமிழ்', 'ta'], ['मुझे तमिल में बात करनी है', 'ta'],
    ['বাংলা', 'bn'], ['bangla', 'bn'], ['Bengali please', 'bn'], ['telugu lo', 'te'], ['తెలుగులో', 'te'],
    ['ગુજરાતી', 'gu'], ['gujarati', 'gu'], ['kannada', 'kn'], ['ಕನ್ನಡದಲ್ಲಿ ಮಾತಾಡಿ', 'kn'],
    ['odia', 'or'], ['oriya', 'or'], ['ଓଡ଼ିଆ', 'or'], ['malayalam', 'ml'], ['മലയാളത്തിൽ', 'ml'], ['punjabi', 'pa'], ['ਪੰਜਾਬੀ', 'pa'],
    // no name: the script decides
    ['வணக்கம்', 'ta'], ['নমস্কার', 'bn'], ['నమస్కారం', 'te'], ['નમસ્તે', 'gu'], ['ನಮಸ್ಕಾರ', 'kn'], ['ନମସ୍କାର', 'or'], ['നമസ്കാരം', 'ml'], ['ਸਤ ਸ੍ਰੀ ਅਕਾਲ', 'pa'],
    // a greeting written down by a Hindi or English recognizer
    ['सत श्री अकाल जी', 'pa'], ['वणक्कम', 'ta'], ['kem cho', 'gu'],
    // the first three languages still work, and a named language beats the script it is said in
    ['नमस्ते', 'hi'], ['मराठी', 'mr'], ['English please', 'en'], ['ఇంగ్లీష్', 'en'], ['ਹਿੰਦੀ ਵਿੱਚ', 'hi'], ['السلام علیکم', 'hi'],
  ];
  for (const [said, want] of cases) assert.equal(O.langFromSpeech(said), want, said);
  for (const lang of NEW) {
    const r = O.answer({}, 'lang', LANG[lang].name, 'hi');
    assert.equal(r.profile.lang, lang); inScript(r.reply, lang, `lang set ${lang}`);
  }
});

test('onboard: a full Tamil run and a Bengali run with a skip', () => {
  const run = (answers, uiLang) => {
    let p = {};
    for (const said of answers) { const q = O.question(p, uiLang); const r = O.answer(p, q.step, said, uiLang); assert.ok(r.ok, `${q.step}: ${said}: ${r.reply}`); p = r.profile; }
    return { p, last: O.question(p, uiLang) };
  };
  const ta = run(['தமிழ்', 'என் கடையின் பெயர் முருகன் ஸ்டோர்ஸ்', 'என் பெயர் ரமேஷ்', 'ரமேஷ் அட் ஓகேஎஸ்பிஐ'], 'hi');
  assert.equal(ta.p.lang, 'ta'); assert.equal(ta.p.shop, 'முருகன் ஸ்டோர்ஸ்'); assert.equal(ta.p.owner, 'ரமேஷ்'); assert.equal(ta.p.vpa, 'ramesh@oksbi');
  assert.equal(ta.last.say, 'வணக்கம் ரமேஷ், முருகன் ஸ்டோர்ஸ் தயார். திரையைத் தொட்டுப் பேசுங்கள்.');
  const bn = run(['বাংলা', 'আমার দোকানের নাম মা লক্ষ্মী স্টোর্স', 'আমার নাম রমেশ', 'পরে'], 'en');
  assert.equal(bn.p.lang, 'bn'); assert.equal(bn.p.shop, 'মা লক্ষ্মী স্টোর্স'); assert.equal(bn.p.owner, 'রমেশ');
  assert.deepEqual(bn.p.skipped, ['upi']); assert.equal(bn.p.vpa, undefined);
});

test('onboard: shop and owner names come out clean in the new languages', () => {
  const shops = [
    ['আমার দোকানের নাম মা লক্ষ্মী স্টোর্স', 'মা লক্ষ্মী স্টোর্স'], ['నా దుకాణం పేరు శ్రీ లక్ష్మి కిరాణా', 'శ్రీ లక్ష్మి కిరాణా'],
    ['என் கடையின் பெயர் முருகன் ஸ்டோர்ஸ்', 'முருகன் ஸ்டோர்ஸ்'], ['முருகன் ஸ்டோர்ஸ் என் கடையின் பெயர்', 'முருகன் ஸ்டோர்ஸ்'],
    ['મારી દુકાનનું નામ જય અંબે સ્ટોર્સ છે', 'જય અંબે સ્ટોર્સ'], ['ನನ್ನ ಅಂಗಡಿಯ ಹೆಸರು ಶ್ರೀ ಮಂಜುನಾಥ ಸ್ಟೋರ್ಸ್', 'ಶ್ರೀ ಮಂಜುನಾಥ ಸ್ಟೋರ್ಸ್'],
    ['ମୋ ଦୋକାନର ନାମ ଜୟ ଜଗନ୍ନାଥ ଷ୍ଟୋର୍ସ', 'ଜୟ ଜଗନ୍ନାଥ ଷ୍ଟୋର୍ସ'], ['എന്റെ കടയുടെ പേര് ശ്രീ ദുർഗ സ്റ്റോഴ്സ് ആണ്', 'ശ്രീ ദുർഗ സ്റ്റോഴ്സ്'],
    ['ਮੇਰੀ ਦੁਕਾਨ ਦਾ ਨਾਮ ਸ਼ਰਮਾ ਕਰਿਆਨਾ ਸਟੋਰ ਹੈ', 'ਸ਼ਰਮਾ ਕਰਿਆਨਾ ਸਟੋਰ'],
  ];
  for (const [said, want] of shops) assert.equal(O.extractNames(said, 'shop').shop, want, said);
  const owners = [['আমার নাম রমেশ দা', 'রমেশ'], ['నేను రమేష్', 'రమేష్'], ['என் பெயர் ரமேஷ்', 'ரமேஷ்'], ['ನನ್ನ ಹೆಸರು ರಮೇಶ್', 'ರಮೇಶ್'],
    ['എന്റെ പേര് രമേശ്', 'രമേശ്'], ['ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਮੈਂ ਰਮੇਸ਼ ਹਾਂ', 'ਰਮੇਸ਼']];
  for (const [said, want] of owners) assert.equal(O.extractNames(said, 'owner').owner, want, said);
});

test('onboard: later / no in the new languages skips; UPI IDs and phone numbers spoken in their scripts', () => {
  for (const said of ['পরে', 'తర్వాత', 'பிறகு', 'પછી', 'ಆಮೇಲೆ', 'ପରେ', 'പിന്നെ', 'ਬਾਅਦ ਵਿੱਚ', 'UPI இல்லை', 'এখন না']) assert.ok(O.isSkip(said, 'upi'), said);
  for (const said of ['ரமேஷ்', '9876543210']) assert.equal(O.isSkip(said, 'upi'), false, said);
  const upi = [
    ['ரமேஷ் அட் ஓகேஎஸ்பிஐ', 'ramesh@oksbi'], ['என் UPI ஐடி ரமேஷ் அட் ஒய்பிஎல்', 'ramesh@ybl'], ['রমেশ অ্যাট ওয়াইবিএল', 'ramesh@ybl'],
    ['రమేష్ ఎట్ వైబీఎల్', 'ramesh@ybl'], ['ರಮೇಶ್ ಅಟ್ ಪೇಟಿಎಂ', 'ramesh@paytm'], ['രമേശ് അറ്റ് ഓക്കെഎസ്ബിഐ', 'ramesh@oksbi'],
    ['ਰਮੇਸ਼ ਐਟ ਓਕੇਐਸਬੀਆਈ', 'ramesh@oksbi'], ['રમેશ એટ વાયબીએલ', 'ramesh@ybl'], ['ରମେଶ ଆଟ୍ ୱାଇବିଏଲ୍', 'ramesh@ybl'],
  ];
  for (const [said, vpa] of upi) assert.equal(O.parseUpi(said).vpa, vpa, said);
  assert.deepEqual(O.parseUpi('৯৮৭৬৫৪৩২১০'), { vpa: '', phone: '9876543210' }, 'Bengali digits');
  assert.deepEqual(O.parseUpi('9876543210 பேடிஎம்'), { vpa: '9876543210@paytm', phone: '9876543210' });
});
