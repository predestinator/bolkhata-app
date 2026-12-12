// The engine in the eight languages added after Hindi, Marathi and English: Bengali, Tamil, Telugu, Gujarati, Kannada,
// Odia, Malayalam, Punjabi. Sentences are written as Google / Apple / Sarvam speech recognition writes them: native
// script, digits often, English and Hindi words mixed in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpret } from '../src/commands.js';
import { senseDeal } from '../src/deal.js';
import { parseUtterance, tokenize, detectLang } from '../src/parser.js';
import { lookupNumberWord, combine } from '../src/numbers.js';
import { translit, nameKey, looseKey, hasIndic, indicScript, toDevanagari } from '../src/translit.js';
import { SEED_CUSTOMERS as C } from '../src/ledger.js';

const I = (s) => interpret(s, C, { uiLang: 'hi' });
const nums = (s) => combine(tokenize(s).map(lookupNumberWord));

// Per language: credit with a name and digits, credit with number words, a payment, balance by customer number,
// a new customer, yes and no, and the seed customer Ramesh Patil (c1) written in the script.
const CASES = {
  bn: {
    credit: 'রমেশকে 200 টাকা ধার', creditWords: 'রমেশকে দুশো টাকা ধার', payment: 'ইমরান 500 টাকা জমা দিয়েছে', balanceNo: '৭ নম্বরের কত বাকি',
    register: ['নতুন খদ্দের সুরেশ', 'সুরেশ'], yes: ['হ্যাঁ', 'ঠিক আছে'], no: ['না', 'বাতিল'], name: 'রমেশ',
  },
  ta: {
    credit: 'ரமேஷுக்கு 200 ரூபாய் கடன்', creditWords: 'ரமேஷுக்கு இருநூறு ரூபாய் கடன்', payment: 'இம்ரான் 500 ரூபாய் கட்டினார்', balanceNo: '7 நம்பர் எவ்வளவு பாக்கி',
    register: ['புது கஸ்டமர் சுரேஷ்', 'சுரேஷ்'], yes: ['சரி', 'ஆமா'], no: ['வேண்டாம்', 'இல்ல'], name: 'ரமேஷ்',
  },
  te: {
    credit: 'రమేష్ కి 200 రూపాయలు అప్పు', creditWords: 'రమేష్‌కి రెండు వందలు అప్పు', payment: 'ఇమ్రాన్ 500 కట్టాడు', balanceNo: '7 నంబర్ ఎంత బాకీ',
    register: ['కొత్త కస్టమర్ సురేష్', 'సురేష్'], yes: ['అవును', 'సరే'], no: ['వద్దు', 'కాదు'], name: 'రమేష్',
  },
  gu: {
    credit: 'રમેશને 200 રૂપિયા ઉધાર', creditWords: 'રમેશને બસો રૂપિયા ઉધાર', payment: 'ઇમરાન 500 રૂપિયા જમા', balanceNo: '7 નંબરના કેટલા બાકી',
    register: ['નવો ગ્રાહક સુરેશ', 'સુરેશ'], yes: ['હા', 'બરાબર'], no: ['ના', 'નહીં'], name: 'રમેશ',
  },
  kn: {
    credit: 'ರಮೇಶ್‌ಗೆ 200 ರೂಪಾಯಿ ಸಾಲ', creditWords: 'ರಮೇಶಿಗೆ ಇನ್ನೂರು ರೂಪಾಯಿ ಸಾಲ', payment: 'ಇಮ್ರಾನ್ 500 ಜಮಾ', balanceNo: '7 ನಂಬರ್ ಎಷ್ಟು ಬಾಕಿ',
    register: ['ಹೊಸ ಗ್ರಾಹಕ ಸುರೇಶ್', 'ಸುರೇಶ್'], yes: ['ಹೌದು', 'ಸರಿ'], no: ['ಬೇಡ', 'ಇಲ್ಲ'], name: 'ರಮೇಶ್',
  },
  or: {
    credit: 'ରମେଶକୁ 200 ଟଙ୍କା ଧାର', creditWords: 'ରମେଶକୁ ଦୁଇଶହ ଟଙ୍କା ଧାର', payment: 'ଇମ୍ରାନ 500 ଟଙ୍କା ଜମା କଲେ', balanceNo: '7 ନମ୍ବର କେତେ ବାକି',
    register: ['ନୂଆ ଗ୍ରାହକ ସୁରେଶ', 'ସୁରେଶ'], yes: ['ହଁ', 'ଠିକ'], no: ['ନା', 'ନାହିଁ'], name: 'ରମେଶ',
  },
  ml: {
    credit: 'രമേശിന് 200 രൂപ കടം', creditWords: 'രമേശിന് ഇരുനൂറ് രൂപ കടം', payment: 'ഇമ്രാൻ 500 രൂപ തന്നു', balanceNo: '7 നമ്പർ എത്ര ബാക്കി',
    register: ['പുതിയ കസ്റ്റമർ സുരേഷ്', 'സുരേഷ്'], yes: ['ശരി', 'അതെ'], no: ['വേണ്ട', 'ഇല്ല'], name: 'രമേശ്',
  },
  pa: {
    credit: 'ਰਮੇਸ਼ ਨੂੰ 200 ਰੁਪਏ ਉਧਾਰ', creditWords: 'ਰਮੇਸ਼ ਨੂੰ ਦੋ ਸੌ ਰੁਪਏ ਉਧਾਰ', payment: 'ਇਮਰਾਨ ਨੇ 500 ਰੁਪਏ ਜਮ੍ਹਾਂ ਕਰਾਏ', balanceNo: '7 ਨੰਬਰ ਦਾ ਕਿੰਨਾ ਬਾਕੀ',
    register: ['ਨਵਾਂ ਗਾਹਕ ਸੁਰੇਸ਼', 'ਸੁਰੇਸ਼'], yes: ['ਹਾਂ', 'ਹਾਂ ਜੀ'], no: ['ਨਹੀਂ', 'ਗਲਤ'], name: 'ਰਮੇਸ਼',
  },
};

for (const [lang, k] of Object.entries(CASES)) {
  test(`${lang}: credit with a name and digits`, () => {
    const r = I(k.credit);
    assert.equal(r.intent, 'entry', k.credit); assert.equal(r.type, 'credit'); assert.equal(r.amount, 200);
    assert.equal(r.customer?.id, 'c1'); assert.equal(r.lang, lang);
  });
  test(`${lang}: credit with number words`, () => {
    const r = I(k.creditWords);
    assert.equal(r.intent, 'entry', k.creditWords); assert.equal(r.type, 'credit'); assert.equal(r.amount, 200);
    assert.equal(r.customer?.id, 'c1'); assert.equal(r.lang, lang);
  });
  test(`${lang}: payment received`, () => {
    const r = I(k.payment);
    assert.equal(r.intent, 'entry', k.payment); assert.equal(r.type, 'payment'); assert.equal(r.amount, 500);
    assert.equal(r.customer?.id, 'c3'); assert.equal(r.lang, lang);
    const d = senseDeal(k.payment, C);
    assert.equal(d.kind, 'payment'); assert.equal(d.firm, true); assert.equal(d.lang, lang);
  });
  test(`${lang}: balance by customer number`, () => {
    const r = I(k.balanceNo);
    assert.equal(r.intent, 'balance', k.balanceNo); assert.equal(r.customer?.no, 7); assert.equal(r.lang, lang);
    assert.equal(senseDeal(k.balanceNo, C).kind, 'balance');
  });
  test(`${lang}: new customer, romanized for the name and kept as said`, () => {
    const [said, native] = k.register;
    const r = I(said);
    assert.equal(r.intent, 'register', said); assert.equal(r.name, 'Suresh'); assert.equal(r.nameDev, native); assert.equal(r.lang, lang);
  });
  test(`${lang}: yes and no`, () => {
    for (const w of k.yes) { const r = I(w); assert.equal(r.intent, 'confirm', w); assert.equal(r.lang, lang); }
    for (const w of k.no) { const r = I(w); assert.equal(r.intent, 'cancel', w); assert.equal(r.lang, lang); }
  });
  test(`${lang}: the seed customer's name in the script matches Ramesh`, () => {
    assert.equal(nameKey(k.name), nameKey('Ramesh'), `${k.name} -> ${translit(k.name)}`);
    const r = parseUtterance(`${k.name} 50 udhaar`, C);
    assert.equal(r.customer.id, 'c1'); assert.equal(r.customer.isNew, false); assert.equal(r.lang, lang);
  });
}

test('every seed customer is found from every script, surname included', () => {
  const names = {
    c2: ['সুনীতা', 'சுனிதா', 'సునీత', 'સુનીતા', 'ಸುನೀತಾ', 'ସୁନୀତା', 'സുനിത', 'ਸੁਨੀਤਾ'],
    c3: ['ইমরান', 'இம்ரான்', 'ఇమ్రాన్', 'ઇમરાન', 'ಇಮ್ರಾನ್', 'ଇମ୍ରାନ', 'ഇമ്രാൻ', 'ਇਮਰਾਨ'],
    c4: ['গণেশ', 'கணேஷ்', 'గణేష్', 'ગણેશ', 'ಗಣೇಶ್', 'ଗଣେଶ', 'ഗണേഷ്', 'ਗਣੇਸ਼'],
    c5: ['মীনা', 'மீனா', 'మీనా', 'મીના', 'ಮೀನಾ', 'ମୀନା', 'മീന', 'ਮੀਨਾ'],
    c6: ['বাবুলাল', 'பாபுலால்', 'బాబులాల్', 'બાબુલાલ', 'ಬಾಬುಲಾಲ್', 'ବାବୁଲାଲ', 'ബാബുലാൽ', 'ਬਾਬੂਲਾਲ'],
    c7: ['লক্ষ্মী', 'லட்சுமி', 'లక్ష్మి', 'લક્ષ્મી', 'ಲಕ್ಷ್ಮಿ', 'ଲକ୍ଷ୍ମୀ', 'ലക്ഷ്മി', 'ਲਕਸ਼ਮੀ'],
    c1: ['পাটিল', 'பாட்டீல்', 'పాటిల్', 'પાટીલ', 'ಪಾಟೀಲ್', 'ପାଟିଲ', 'പാട്ടീൽ', 'ਪਾਟਿਲ'],
  };
  for (const [id, list] of Object.entries(names)) for (const w of list) {
    const r = parseUtterance(`${w} 50 udhaar`, C);
    assert.equal(r.customer?.id, id, `${w} (${translit(w)})`);
  }
});

test('commands in every language: remind, undo, periods, dues, day close, balance by name', () => {
  const cases = [
    ['রমেশকে মনে করিয়ে দাও', 'remind', 'c1'], ['শেষ এন্ট্রি মুছে দাও', 'undo'], ['আজকের হিসাব', 'period', 'today'], ['এই সপ্তাহের হিসাব', 'period', 'week'],
    ['এই মাসের হিসাব', 'period', 'month'], ['সবার কত বাকি', 'dues'], ['আজকের হিসাব বন্ধ করো', 'close'], ['রমেশের কত বাকি', 'balance', 'c1'],
    ['ரமேஷுக்கு நினைவூட்டு', 'remind', 'c1'], ['கடைசி என்ட்ரி அழி', 'undo'], ['இன்னைக்கு கணக்கு', 'period', 'today'], ['இந்த வாரம் கணக்கு', 'period', 'week'],
    ['இந்த மாசம் கணக்கு', 'period', 'month'], ['எல்லாருக்கும் மொத்த பாக்கி எவ்வளவு', 'dues'], ['இன்னைக்கு கணக்கு முடி', 'close'], ['ரமேஷ் கணக்கு எவ்வளவு', 'balance', 'c1'],
    ['రమేష్ కి గుర్తు చేయి', 'remind', 'c1'], ['చివరి ఎంట్రీ తీసేయి', 'undo'], ['ఈరోజు లెక్క', 'period', 'today'], ['ఈ వారం లెక్క', 'period', 'week'],
    ['ఈ నెల లెక్క', 'period', 'month'], ['అందరి మొత్తం బాకీ ఎంత', 'dues'], ['ఈరోజు లెక్క ముగించు', 'close'], ['రమేష్ బాకీ ఎంత', 'balance', 'c1'],
    ['રમેશને યાદ અપાવો', 'remind', 'c1'], ['છેલ્લી એન્ટ્રી કાઢી નાખો', 'undo'], ['આજનો હિસાબ', 'period', 'today'], ['આ અઠવાડિયાનો હિસાબ', 'period', 'week'],
    ['આ મહિનાનો હિસાબ', 'period', 'month'], ['બધાના કેટલા બાકી', 'dues'], ['આજનો હિસાબ બંધ કરો', 'close'], ['રમેશના કેટલા બાકી', 'balance', 'c1'],
    ['ರಮೇಶ್‌ಗೆ ನೆನಪಿಸಿ', 'remind', 'c1'], ['ಕೊನೆಯ ಎಂಟ್ರಿ ಅಳಿಸಿ', 'undo'], ['ಇವತ್ತಿನ ಲೆಕ್ಕ', 'period', 'today'], ['ಈ ವಾರದ ಲೆಕ್ಕ', 'period', 'week'],
    ['ಈ ತಿಂಗಳ ಲೆಕ್ಕ', 'period', 'month'], ['ಎಲ್ಲರ ಒಟ್ಟು ಬಾಕಿ ಎಷ್ಟು', 'dues'], ['ಇವತ್ತಿನ ಲೆಕ್ಕ ಮುಗಿಸಿ', 'close'], ['ರಮೇಶ್ ಬಾಕಿ ಎಷ್ಟು', 'balance', 'c1'],
    ['ରମେଶଙ୍କୁ ମନେ ପକାଇଦିଅ', 'remind', 'c1'], ['ଶେଷ ଏଣ୍ଟ୍ରି ହଟାଅ', 'undo'], ['ଆଜିର ହିସାବ', 'period', 'today'], ['ଏହି ସପ୍ତାହର ହିସାବ', 'period', 'week'],
    ['ଏହି ମାସର ହିସାବ', 'period', 'month'], ['ସମସ୍ତଙ୍କ କେତେ ବାକି', 'dues'], ['ଆଜିର ହିସାବ ବନ୍ଦ କର', 'close'], ['ରମେଶର କେତେ ବାକି', 'balance', 'c1'],
    ['രമേശിന് ഓർമ്മിപ്പിക്ക്', 'remind', 'c1'], ['അവസാനത്തെ എൻട്രി മായ്ക്ക്', 'undo'], ['ഇന്നത്തെ കണക്ക്', 'period', 'today'], ['ഈ ആഴ്ചത്തെ കണക്ക്', 'period', 'week'],
    ['ഈ മാസത്തെ കണക്ക്', 'period', 'month'], ['എല്ലാവരുടെ മൊത്തം ബാക്കി എത്ര', 'dues'], ['ഇന്നത്തെ കണക്ക് അടയ്ക്ക്', 'close'], ['രമേശിന്റെ ബാക്കി എത്ര', 'balance', 'c1'],
    ['ਰਮੇਸ਼ ਨੂੰ ਯਾਦ ਕਰਾਓ', 'remind', 'c1'], ['ਪਿਛਲੀ ਐਂਟਰੀ ਹਟਾਓ', 'undo'], ['ਅੱਜ ਦਾ ਹਿਸਾਬ', 'period', 'today'], ['ਇਸ ਹਫ਼ਤੇ ਦਾ ਹਿਸਾਬ', 'period', 'week'],
    ['ਇਸ ਮਹੀਨੇ ਦਾ ਹਿਸਾਬ', 'period', 'month'], ['ਸਾਰਿਆਂ ਦਾ ਕਿੰਨਾ ਬਾਕੀ', 'dues'], ['ਅੱਜ ਦਾ ਹਿਸਾਬ ਬੰਦ ਕਰੋ', 'close'], ['ਰਮੇਸ਼ ਦਾ ਕਿੰਨਾ ਬਾਕੀ', 'balance', 'c1'],
  ];
  for (const [s, intent, extra] of cases) {
    const r = I(s);
    assert.equal(r.intent, intent, s);
    assert.equal(r.lang, indicScript(s), `${s}: lang`);
    if (intent === 'period') assert.equal(r.period, extra, s);
    else if (extra) assert.equal(r.customer?.id, extra, s);
  }
});

test('native digits of every script become numbers', () => {
  assert.deepEqual(tokenize('৭ ௧௨ ౩ ੪ ૫ ೬ ୭ ൮ ९'), ['7', '12', '3', '4', '5', '6', '7', '8', '9']);
  assert.deepEqual(tokenize('রমেশকে ২০০টাকা'), ['রমেশকে', '200', 'টাকা']);
  assert.equal(I('৭').customer?.no, 7);
  assert.equal(I('സുനിതയ്ക്ക് ൧൨൦ രൂപ കടം').amount, 120);
});

test('number words and compounds in every language', () => {
  const cases = [
    ['দুশো', 200], ['সাড়ে তিনশো', 350], ['দেড়শো', 150], ['দুই হাজার পাঁচশো', 2500], ['পঁচাত্তর', 75], ['চব্বিশ', 24], ['ছাব্বিশ', 26],
    ['இருநூறு', 200], ['இருநூற்று ஐம்பது', 250], ['ரெண்டாயிரத்து ஐநூறு', 2500], ['ரெண்டு ஆயிரம்', 2000], ['நூத்தி அம்பது', 150],
    ['రెండు వందలు', 200], ['రెండు వందల యాభై', 250], ['నూట యాభై', 150], ['రెండు వేల ఐదు వందలు', 2500], ['ఇరవై ఐదు', 25], ['పాతిక', 25],
    ['બસો', 200], ['સાડા ત્રણસો', 350], ['દોઢસો', 150], ['પચ્ચીસ', 25], ['અઢી હજાર', 2500],
    ['ಇನ್ನೂರು', 200], ['ಎರಡು ಸಾವಿರದ ಐನೂರು', 2500], ['ನೂರ ಐವತ್ತು', 150], ['ಎರಡೂವರೆ', 2.5],
    ['ଦୁଇଶହ', 200], ['ଦୁଇ ଶହ', 200], ['ପଚାଶ', 50], ['ଅଢ଼େଇ ହଜାର', 2500], ['ନଅ', 9],
    ['ഇരുനൂറ്', 200], ['രണ്ടായിരത്തി അഞ്ഞൂറ്', 2500], ['നൂറ്റി അമ്പത്', 150], ['ഒന്നര', 1.5],
    ['ਦੋ ਸੌ', 200], ['ਸਾਢੇ ਤਿੰਨ ਸੌ', 350], ['ਢਾਈ ਹਜ਼ਾਰ', 2500], ['ਪੰਜਾਹ', 50], ['ਪੱਚੀ', 25],
    ['साडे तीनशे', 350], ['दोनशे पन्नास', 250],
  ];
  for (const [s, v] of cases) assert.equal(nums(s), v, s);
});

test('half and quarter count only before a unit', () => {
  const r = parseUtterance('রমেশকে আধা কেজি চিনি 30 টাকা ধার', C);
  assert.equal(r.items[0].key, 'sugar'); assert.equal(r.items[0].qty, 0.5); assert.equal(r.items[0].unit, 'kg'); assert.equal(r.amount, 30);
  assert.equal(r.items[0].name, 'চিনি', 'goods are named in the speaker\'s language');
  const t = parseUtterance('லட்சுமிக்கு 2 கிலோ அரிசி 120 ரூபாய் கடன்', C);
  assert.deepEqual(t.items.map((i) => [i.key, i.qty, i.unit, i.name]), [['rice', 2, 'kg', 'அரிசி']]);
  assert.equal(t.customer.id, 'c7'); assert.equal(t.amount, 120);
});

test('who gave: case endings decide credit or payment, and the live stage shows it before the verb', () => {
  // Gujarati: ઇમરાને "Imran (gave)" vs ઇમરાનને "to Imran", the same "gave" verb
  assert.equal(I('ઇમરાને 500 રૂપિયા આપ્યા').type, 'payment');
  assert.equal(I('ઇમરાનને 500 રૂપિયા આપ્યા').type, 'credit');
  assert.equal(senseDeal('ઇમરાને', C).kind, 'payment');
  assert.equal(senseDeal('ઇમરાનને', C).kind, 'credit');
  // "gave" with no receiver is a payment; with a dative ending it is credit
  assert.equal(I('இம்ரான் 500 ரூபாய் கொடுத்தார்').type, 'payment');
  assert.equal(I('ఇమ్రాన్ 500 రూపాయలు ఇచ్చాడు').type, 'payment');
  assert.equal(I('ಇಮ್ರಾನ್ 500 ರೂಪಾಯಿ ಕೊಟ್ಟರು').type, 'payment');
  assert.equal(I('ଇମ୍ରାନ 500 ଟଙ୍କା ଦେଲେ').type, 'payment');
  assert.equal(I('ਇਮਰਾਨ ਨੇ 500 ਰੁਪਏ ਦਿੱਤੇ').type, 'payment');
  assert.equal(I('ইমরান পাঁচশো টাকা দিল').type, 'payment');
  // a receiver ending on the name alone already reads as credit
  for (const s of ['রমেশকে', 'ரமேஷுக்கு', 'ರಮೇಶಿಗೆ', 'ରମେଶକୁ', 'രമേശിന്']) {
    const d = senseDeal(s, C);
    assert.equal(d.kind, 'credit', s); assert.equal(d.firm, false, s); assert.equal(d.customer?.no, 1, s);
  }
  const s = 'রমেশকে দুশো টাকা ধার'.split(' ').map((_, i, w) => senseDeal(w.slice(0, i + 1).join(' '), C));
  assert.ok(s.every((d) => d.kind === 'credit'));
  assert.equal(s[1].amount, 200); assert.equal(s[3].firm, true);
});

test('Telugu వెయ్యి: 1000 before rupees, the verb "put" at the end', () => {
  assert.equal(I('రమేష్ కి వెయ్యి రూపాయలు అప్పు').amount, 1000);
  assert.equal(I('రమేష్ కి 500 ఉద్దెర వెయ్యి').amount, 500);
});

test('code-mixed: Latin udhaar / jama inside a native sentence, and the Hindi path unchanged', () => {
  const a = I('রমেশকে 200 udhaar'); assert.equal(a.type, 'credit'); assert.equal(a.customer.id, 'c1'); assert.equal(a.lang, 'bn');
  const b = I('ரமேஷ் 500 jama'); assert.equal(b.type, 'payment'); assert.equal(b.lang, 'ta');
  const c = I('Ramesh ko 200 udhaar'); assert.equal(c.type, 'credit'); assert.equal(c.lang, 'hi');
  assert.equal(detectLang('रमेशचे किती बाकी आहे'), 'mr');
  assert.equal(detectLang('ਰਮੇਸ਼ ਨੂੰ 200'), 'pa');
  assert.equal(detectLang('200', undefined, 'kn'), 'kn', 'no words: the UI language');
});

test('words of different languages never collide, even when they sound alike', () => {
  assert.notEqual(looseKey('টাকা'), looseKey('टाका'), 'Bengali "money" vs Marathi "put"');
  assert.notEqual(looseKey('চব্বিশ'), looseKey('ছাব্বিশ'));
  assert.notEqual(looseKey('ନଅ'), looseKey('ନା'));
  assert.equal(I('ନା').intent, 'cancel');
  assert.equal(I('ନଅ').customer?.no, undefined, 'nine: no customer 9 in the seed list');
  assert.equal(I('ନଅ').intent, 'notfound');
});

test('new customer names drop case endings, rupees and goods (all languages, Hindi too)', () => {
  const a = I('নতুন খদ্দের সুরেশকে 300 টাকা ধার');
  assert.equal(a.name, 'Suresh'); assert.equal(a.nameDev, 'সুরেশ'); assert.deepEqual([a.entry.type, a.entry.amount], ['credit', 300]);
  assert.equal(I('naya grahak Raju 300 rupaye udhaar').name, 'Raju');
  assert.equal(I('naya grahak Raju 2 kilo chawal 120 udhaar').name, 'Raju');
  const b = I('சுரேஷுக்கு 300 ரூபாய் கடன்');
  assert.equal(b.intent, 'entry'); assert.equal(b.customer, null); assert.equal(b.guessName, 'சுரேஷ்'); assert.equal(b.guessDev, 'சுரேஷ்');
});

test('transliteration rules per script', () => {
  const cases = [
    ['রমেশ', 'ramesh'], ['ரமேஷ்', 'ramesh'], ['రమేష్', 'ramesh'], ['રમેશ', 'ramesh'], ['ರಮೇಶ್', 'ramesh'], ['ରମେଶ', 'ramesh'], ['രമേശ്', 'ramesh'], ['ਰਮੇਸ਼', 'ramesh'],
    ['லட்சுமி', 'lakshumi'], ['பாபுலால்', 'paabulaal'], ['வெற்றி', 'vetri'], ['ஒன்று', 'ondru'], ['தமிழ்', 'tamizh'], ['பாட்டீல்', 'paatteel'], // Tamil
    ['ഇമ്രാൻ', 'imraan'], ['വെറ്റില', 'vettila'], ['എന്റെ', 'ente'], ['മലയാളം', 'malayaalam'], // Malayalam chillus, ṟṟ, nṟ, final anusvara
    ['సునీత', 'suneeta'], ['ವೆಂಕಟೇಶ್', 'venkatesh'], // Dravidian final vowel kept, anusvara before k is n
    ['যাদব', 'jaadab'], ['বিদ্যা', 'bidyaa'], ['ময়না', 'mayanaa'], // Bengali য is j, ya-phala and য় are y
    ['ଯାଦବ', 'jaadab'], ['ଜୟ', 'jay'], // Odia ଯ / ୟ
    ['ਸੱਤ', 'sat'], ['ਸ਼ਾਮ', 'shaam'], ['ਪੰਜ', 'panj'], ['ਖ਼ਾਨ', 'khaan'], // Gurmukhi addak, nukta, tippi
  ];
  for (const [w, lat] of cases) assert.equal(translit(w), lat, w);
  assert.equal(nameKey('தமிழ்'), nameKey('Tamil'), 'ழ meets l');
  assert.equal(hasIndic('ரமேஷ்'), true); assert.equal(hasIndic('Ramesh'), false); assert.equal(hasIndic('रमेश'), true);
  assert.equal(indicScript('रमेश ரமேஷ்'), 'ta'); assert.equal(indicScript('रमेश'), null);
  assert.equal(toDevanagari('ரமேஷ்'), 'रमेष्');
});
