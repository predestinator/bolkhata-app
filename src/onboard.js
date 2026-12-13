// Voice onboarding: the app asks for the business details by talking. Pure functions, no DOM.
//
// The profile is a plain object the caller keeps between turns:
//   { lang, shop, owner, vpa, phone, answered: ['lang', ...], skipped: [...], onboarded }
// shop / owner / vpa / phone / lang use the same keys as settings, so the caller can merge them in.
// A skipped step leaves its field out, so a merge keeps whatever was there before.
import { detectLang, tokenize } from './parser.js';
import { lookupNumberWord } from './numbers.js';
import { translit, hasDevanagari, devDigitsToAscii } from './translit.js';
import { isLang, scriptLang } from './langs.js';

export const STEPS = ['lang', 'shop', 'owner', 'upi', 'done'];

/** True until the owner has finished (or skipped through) onboarding. */
export function needsOnboarding(settings) { return !settings?.onboarded; }

const pick = (lang) => (isLang(lang) ? lang : 'hi');
const T = (lang, o) => o[pick(lang)] ?? o.en;
const answeredOf = (p) => (Array.isArray(p?.answered) ? p.answered : []);

/** The first step this profile has not answered or skipped yet. */
export function nextStep(profile = {}) {
  const done = answeredOf(profile);
  return STEPS.find((s) => s !== 'done' && !done.includes(s)) || 'done';
}

// ---- Lines -----------------------------------------------------------------------------------------------------
// Every line in all eleven languages. Names sit before or after a comma so no case ending is glued onto them.

// "<greeting> <name>" as each language says it to the owner: ji where it is natural, garu in Telugu, nothing extra elsewhere.
const hello = (name, L) => T(L, name ? {
  hi: `नमस्ते ${name} जी`, mr: `नमस्कार ${name} जी`, en: `Namaste ${name} ji`, bn: `নমস্কার ${name}`, te: `నమస్కారం ${name} గారు`,
  ta: `வணக்கம் ${name}`, gu: `નમસ્તે ${name}`, kn: `ನಮಸ್ಕಾರ ${name}`, or: `ନମସ୍କାର ${name}`, ml: `നമസ്കാരം ${name}`, pa: `ਸਤ ਸ੍ਰੀ ਅਕਾਲ ${name} ਜੀ`,
} : { hi: 'नमस्ते', mr: 'नमस्कार', en: 'Namaste', bn: 'নমস্কার', te: 'నమస్కారం', ta: 'வணக்கம்', gu: 'નમસ્તે', kn: 'ನಮಸ್ಕಾರ', or: 'ନମସ୍କାର', ml: 'നമസ്കാരം', pa: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ' });
const TOUCH = {
  hi: 'स्क्रीन छूकर बोलिए।', mr: 'स्क्रीनला स्पर्श करून बोला.', en: 'Touch the screen and speak.', bn: 'স্ক্রিন ছুঁয়ে বলুন।', te: 'స్క్రీన్ తాకి చెప్పండి.',
  ta: 'திரையைத் தொட்டுப் பேசுங்கள்.', gu: 'સ્ક્રીન અડીને બોલો.', kn: 'ಸ್ಕ್ರೀನ್ ಮುಟ್ಟಿ ಹೇಳಿ.', or: 'ସ୍କ୍ରିନ୍ ଛୁଇଁ କୁହନ୍ତୁ।', ml: 'സ്ക്രീനിൽ തൊട്ട് പറയൂ.', pa: 'ਸਕ੍ਰੀਨ ਛੂਹ ਕੇ ਬੋਲੋ।',
};
// "<shop> is ready" and "your book is ready", with and without the sentence end.
const shopReady = (shop, L) => T(L, {
  hi: `${shop} तैयार है`, mr: `${shop} तयार आहे`, en: `${shop} is ready`, bn: `${shop} তৈরি`, te: `${shop} సిద్ధం`, ta: `${shop} தயார்`,
  gu: `${shop} તૈયાર છે`, kn: `${shop} ಸಿದ್ಧ`, or: `${shop} ପ୍ରସ୍ତୁତ`, ml: `${shop} തയ്യാർ`, pa: `${shop} ਤਿਆਰ ਹੈ`,
});
const BOOK_READY = {
  hi: 'खाता तैयार है', mr: 'वही तयार आहे', en: 'Your book is ready', bn: 'খাতা তৈরি', te: 'ఖాతా సిద్ధం', ta: 'கணக்குப் புத்தகம் தயார்',
  gu: 'ખાતું તૈયાર છે', kn: 'ಖಾತೆ ಸಿದ್ಧ', or: 'ଖାତା ପ୍ରସ୍ତୁତ', ml: 'കണക്കുപുസ്തകം തയ്യാർ', pa: 'ਖਾਤਾ ਤਿਆਰ ਹੈ',
};
const YOUR_BOOK_READY = {
  hi: 'आपका खाता तैयार है', mr: 'तुमची वही तयार आहे', en: 'your book is ready', bn: 'আপনার খাতা তৈরি', te: 'మీ ఖాతా సిద్ధం', ta: 'உங்கள் கணக்குப் புத்தகம் தயார்',
  gu: 'તમારું ખાતું તૈયાર છે', kn: 'ನಿಮ್ಮ ಖಾತೆ ಸಿದ್ಧ', or: 'ଆପଣଙ୍କ ଖାତା ପ୍ରସ୍ତୁତ', ml: 'നിങ്ങളുടെ കണക്കുപുസ്തകം തയ്യാർ', pa: 'ਤੁਹਾਡਾ ਖਾਤਾ ਤਿਆਰ ਹੈ',
};
const DANDA = new Set(['hi', 'bn', 'or', 'pa']);
const end = (L) => (DANDA.has(L) ? '।' : '.');

function summary(p, lang) {
  const { owner, shop } = p;
  const L = pick(lang);
  const touch = T(L, TOUCH);
  if (shop) return `${hello(owner, L)}, ${shopReady(shop, L)}${end(L)} ${touch}`;
  if (owner) return `${hello(owner, L)}, ${T(L, YOUR_BOOK_READY)}${end(L)} ${touch}`;
  const book = T(L, YOUR_BOOK_READY);
  return `${book[0].toUpperCase()}${book.slice(1)}${end(L)} ${touch}`;
}

function readyLine(p, lang) {
  return p.shop ? shopReady(p.shop, lang) : T(lang, BOOK_READY);
}

const Q = {
  lang: {
    say: {
      hi: 'नमस्ते। मैं बोलखाता हूँ, आपकी उधार की कॉपी। अपनी भाषा में कुछ भी बोलिए।',
      mr: 'नमस्कार. मी बोलखाता, तुमची उधारीची वही. तुमच्या भाषेत काहीही बोला.',
      en: 'Namaste. I am BolKhata, your credit book. Say anything in your own language.',
      bn: 'নমস্কার। আমি বোলখাতা, আপনার ধারের খাতা। নিজের ভাষায় যা খুশি বলুন।',
      te: 'నమస్కారం. నేను బోల్‌ఖాతా, మీ అప్పుల ఖాతా. మీ భాషలో ఏదైనా చెప్పండి.',
      ta: 'வணக்கம். நான் போல்காதா, உங்கள் கடன் கணக்குப் புத்தகம். உங்கள் மொழியில் எதையாவது பேசுங்கள்.',
      gu: 'નમસ્તે. હું બોલખાતા છું, તમારો ઉધારનો ચોપડો. તમારી ભાષામાં કંઈ પણ બોલો.',
      kn: 'ನಮಸ್ಕಾರ. ನಾನು ಬೋಲ್‌ಖಾತಾ, ನಿಮ್ಮ ಸಾಲದ ಪುಸ್ತಕ. ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲಿ ಏನಾದರೂ ಹೇಳಿ.',
      or: 'ନମସ୍କାର। ମୁଁ ବୋଲଖାତା, ଆପଣଙ୍କ ଧାର ଖାତା। ନିଜ ଭାଷାରେ ଯାହା ଖୁସି କୁହନ୍ତୁ।',
      ml: 'നമസ്കാരം. ഞാൻ ബോൽഖാതാ, നിങ്ങളുടെ കടം എഴുതുന്ന പുസ്തകം. നിങ്ങളുടെ ഭാഷയിൽ എന്തെങ്കിലും പറയൂ.',
      pa: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ। ਮੈਂ ਬੋਲਖਾਤਾ ਹਾਂ, ਤੁਹਾਡੀ ਉਧਾਰ ਦੀ ਕਾਪੀ। ਆਪਣੀ ਭਾਸ਼ਾ ਵਿੱਚ ਕੁਝ ਵੀ ਬੋਲੋ।',
    },
    show: {
      hi: 'अपनी भाषा में कुछ भी बोलिए', mr: 'तुमच्या भाषेत काहीही बोला', en: 'Say anything in your language', bn: 'নিজের ভাষায় যা খুশি বলুন',
      te: 'మీ భాషలో ఏదైనా చెప్పండి', ta: 'உங்கள் மொழியில் பேசுங்கள்', gu: 'તમારી ભાષામાં કંઈ પણ બોલો', kn: 'ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲಿ ಏನಾದರೂ ಹೇಳಿ',
      or: 'ନିଜ ଭାଷାରେ କିଛି କୁହନ୍ତୁ', ml: 'നിങ്ങളുടെ ഭാഷയിൽ പറയൂ', pa: 'ਆਪਣੀ ਭਾਸ਼ਾ ਵਿੱਚ ਕੁਝ ਵੀ ਬੋਲੋ',
    },
  },
  shop: {
    say: {
      hi: 'आपकी दुकान का नाम क्या है? जैसे, श्री गणेश किराना।',
      mr: 'तुमच्या दुकानाचं नाव काय? उदाहरणार्थ, श्री गणेश किराणा.',
      en: 'What is your shop called? For example, Shree Ganesh Kirana.',
      bn: 'আপনার দোকানের নাম কী? যেমন, মা লক্ষ্মী স্টোর্স।',
      te: 'మీ దుకాణం పేరు ఏమిటి? ఉదాహరణకు, శ్రీ లక్ష్మి కిరాణా.',
      ta: 'உங்கள் கடையின் பெயர் என்ன? மாதிரி, ஸ்ரீ முருகன் ஸ்டோர்ஸ்.',
      gu: 'તમારી દુકાનનું નામ શું છે? જેમ કે, જય અંબે સ્ટોર્સ.',
      kn: 'ನಿಮ್ಮ ಅಂಗಡಿಯ ಹೆಸರೇನು? ಉದಾಹರಣೆಗೆ, ಶ್ರೀ ಮಂಜುನಾಥ ಸ್ಟೋರ್ಸ್.',
      or: "ଆପଣଙ୍କ ଦୋକାନର ନାମ କ'ଣ? ଯେମିତି, ଜୟ ଜଗନ୍ନାଥ ଷ୍ଟୋର୍ସ।",
      ml: 'നിങ്ങളുടെ കടയുടെ പേര് എന്താണ്? ഉദാഹരണത്തിന്, ശ്രീ ദുർഗ സ്റ്റോഴ്സ്.',
      pa: 'ਤੁਹਾਡੀ ਦੁਕਾਨ ਦਾ ਨਾਮ ਕੀ ਹੈ? ਜਿਵੇਂ, ਸ਼ਰਮਾ ਕਰਿਆਨਾ ਸਟੋਰ।',
    },
    show: {
      hi: 'दुकान का नाम?', mr: 'दुकानाचं नाव?', en: 'Shop name?', bn: 'দোকানের নাম?', te: 'దుకాణం పేరు?', ta: 'கடையின் பெயர்?',
      gu: 'દુકાનનું નામ?', kn: 'ಅಂಗಡಿಯ ಹೆಸರು?', or: 'ଦୋକାନର ନାମ?', ml: 'കടയുടെ പേര്?', pa: 'ਦੁਕਾਨ ਦਾ ਨਾਮ?',
    },
  },
  owner: {
    say: {
      hi: 'और आपका नाम क्या है?', mr: 'आणि तुमचं नाव काय?', en: 'And what is your name?', bn: 'আর আপনার নাম কী?', te: 'మరి మీ పేరు ఏమిటి?',
      ta: 'உங்கள் பெயர் என்ன?', gu: 'અને તમારું નામ શું છે?', kn: 'ನಿಮ್ಮ ಹೆಸರೇನು?', or: "ଆଉ ଆପଣଙ୍କ ନାମ କ'ଣ?", ml: 'നിങ്ങളുടെ പേര് എന്താണ്?',
      pa: 'ਅਤੇ ਤੁਹਾਡਾ ਨਾਮ ਕੀ ਹੈ?',
    },
    show: {
      hi: 'आपका नाम?', mr: 'तुमचं नाव?', en: 'Your name?', bn: 'আপনার নাম?', te: 'మీ పేరు?', ta: 'உங்கள் பெயர்?', gu: 'તમારું નામ?',
      kn: 'ನಿಮ್ಮ ಹೆಸರು?', or: 'ଆପଣଙ୍କ ନାମ?', ml: 'നിങ്ങളുടെ പേര്?', pa: 'ਤੁਹਾਡਾ ਨਾਮ?',
    },
  },
  upi: {
    say: {
      hi: 'पैसे लेने के लिए अपनी UPI आईडी बोलिए, जैसे रमेश एट ओकेएसबीआई, या अपना फ़ोन नंबर। अभी नहीं तो बोलिए, बाद में।',
      mr: 'पैसे घेण्यासाठी तुमचा UPI आयडी सांगा, जसे रमेश ॲट ओकेएसबीआय, किंवा तुमचा फोन नंबर. आत्ता नको असेल तर म्हणा, नंतर.',
      en: 'For payments, say your UPI ID, like ramesh at oksbi, or your phone number. To do it later, say later.',
      bn: 'টাকা নেওয়ার জন্য আপনার UPI আইডি বলুন, যেমন রমেশ অ্যাট ওকেএসবিআই, বা আপনার ফোন নম্বর। এখন না হলে বলুন, পরে।',
      te: 'డబ్బులు తీసుకోవడానికి మీ UPI ఐడీ చెప్పండి, ఉదాహరణకు రమేష్ ఎట్ ఓకేఎస్‌బీఐ, లేదా మీ ఫోన్ నంబర్. ఇప్పుడు వద్దంటే, తర్వాత అనండి.',
      ta: 'பணம் பெற உங்கள் UPI ஐடியைச் சொல்லுங்கள், மாதிரி ரமேஷ் அட் ஓகேஎஸ்பிஐ, அல்லது உங்கள் போன் நம்பர். இப்போது வேண்டாம் என்றால், பிறகு என்று சொல்லுங்கள்.',
      gu: 'પૈસા લેવા માટે તમારો UPI આઈડી બોલો, જેમ કે રમેશ એટ ઓકેએસબીઆઈ, અથવા તમારો ફોન નંબર. હમણાં નહીં તો બોલો, પછી.',
      kn: 'ಹಣ ಪಡೆಯಲು ನಿಮ್ಮ UPI ಐಡಿ ಹೇಳಿ, ಉದಾಹರಣೆಗೆ ರಮೇಶ್ ಅಟ್ ಓಕೆಎಸ್‌ಬಿಐ, ಅಥವಾ ನಿಮ್ಮ ಫೋನ್ ನಂಬರ್. ಈಗ ಬೇಡವಾದರೆ, ಆಮೇಲೆ ಎನ್ನಿ.',
      or: 'ଟଙ୍କା ନେବା ପାଇଁ ଆପଣଙ୍କ UPI ଆଇଡି କୁହନ୍ତୁ, ଯେମିତି ରମେଶ ଆଟ୍ ଓକେଏସବିଆଇ, କିମ୍ବା ଆପଣଙ୍କ ଫୋନ୍ ନମ୍ବର। ଏବେ ନୁହେଁ ତ କୁହନ୍ତୁ, ପରେ।',
      ml: 'പണം വാങ്ങാൻ നിങ്ങളുടെ UPI ഐഡി പറയൂ, ഉദാഹരണത്തിന് രമേശ് അറ്റ് ഓക്കെഎസ്ബിഐ, അല്ലെങ്കിൽ നിങ്ങളുടെ ഫോൺ നമ്പർ. ഇപ്പോൾ വേണ്ടെങ്കിൽ, പിന്നെ എന്ന് പറയൂ.',
      pa: 'ਪੈਸੇ ਲੈਣ ਲਈ ਆਪਣੀ UPI ਆਈਡੀ ਬੋਲੋ, ਜਿਵੇਂ ਰਮੇਸ਼ ਐਟ ਓਕੇਐਸਬੀਆਈ, ਜਾਂ ਆਪਣਾ ਫ਼ੋਨ ਨੰਬਰ। ਹੁਣ ਨਹੀਂ ਤਾਂ ਬੋਲੋ, ਬਾਅਦ ਵਿੱਚ।',
    },
    show: {
      hi: 'UPI आईडी या फ़ोन नंबर?', mr: 'UPI आयडी किंवा फोन नंबर?', en: 'UPI ID or phone number?', bn: 'UPI আইডি বা ফোন নম্বর?',
      te: 'UPI ఐడీ లేదా ఫోన్ నంబర్?', ta: 'UPI ஐடி அல்லது போன் நம்பர்?', gu: 'UPI આઈડી અથવા ફોન નંબર?', kn: 'UPI ಐಡಿ ಅಥವಾ ಫೋನ್ ನಂಬರ್?',
      or: 'UPI ଆଇଡି କିମ୍ବା ଫୋନ୍ ନମ୍ବର?', ml: 'UPI ഐഡി അല്ലെങ്കിൽ ഫോൺ നമ്പർ?', pa: 'UPI ਆਈਡੀ ਜਾਂ ਫ਼ੋਨ ਨੰਬਰ?',
    },
  },
};

/** The next question for this profile: say = spoken line, show = the big written line. */
export function question(profile = {}, lang = 'hi') {
  const step = nextStep(profile);
  const L = pick(step === 'lang' ? lang : profile.lang || lang);
  if (step === 'done') return { step, say: summary(profile, L), show: readyLine(profile, L), lang: L };
  let say = T(L, Q[step].say);
  if (step === 'owner' && profile.shop) say = `${profile.shop}${end(L)} ${say}`;
  return { step, say, show: T(L, Q[step].show), lang: L };
}

const R = {
  empty: {
    hi: 'कुछ सुनाई नहीं दिया। फिर से बोलिए।', mr: 'काही ऐकू आलं नाही. पुन्हा बोला.', en: "I didn't hear anything. Please say it again.",
    bn: 'কিছু শুনতে পেলাম না। আবার বলুন।', te: 'ఏమీ వినిపించలేదు. మళ్ళీ చెప్పండి.', ta: 'எதுவும் கேட்கவில்லை. மீண்டும் சொல்லுங்கள்.',
    gu: 'કંઈ સંભળાયું નહીં. ફરી બોલો.', kn: 'ಏನೂ ಕೇಳಿಸಲಿಲ್ಲ. ಮತ್ತೆ ಹೇಳಿ.', or: 'କିଛି ଶୁଭିଲା ନାହିଁ। ପୁଣି କୁହନ୍ତୁ।', ml: 'ഒന്നും കേട്ടില്ല. വീണ്ടും പറയൂ.',
    pa: 'ਕੁਝ ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ। ਫਿਰ ਬੋਲੋ।',
  },
  skip: {
    hi: 'ठीक है, बाद में।', mr: 'ठीक आहे, नंतर.', en: 'Okay, later.', bn: 'ঠিক আছে, পরে।', te: 'సరే, తర్వాత.', ta: 'சரி, பிறகு.', gu: 'સારું, પછી.',
    kn: 'ಸರಿ, ಆಮೇಲೆ.', or: 'ଠିକ୍ ଅଛି, ପରେ।', ml: 'ശരി, പിന്നെ.', pa: 'ਠੀਕ ਹੈ, ਬਾਅਦ ਵਿੱਚ।',
  },
  skipUpi: {
    hi: 'ठीक है, UPI बाद में सेटिंग में डाल सकते हैं।', mr: 'ठीक आहे, UPI नंतर सेटिंगमध्ये टाकू शकता.', en: 'Okay, you can add UPI later in Settings.',
    bn: 'ঠিক আছে, UPI পরে সেটিং-এ দিতে পারবেন।', te: 'సరే, UPI తర్వాత సెట్టింగ్స్‌లో పెట్టవచ్చు.', ta: 'சரி, UPI-ஐ பிறகு அமைப்புகளில் சேர்க்கலாம்.',
    gu: 'સારું, UPI પછી સેટિંગમાં નાખી શકો છો.', kn: 'ಸರಿ, UPI ಅನ್ನು ಆಮೇಲೆ ಸೆಟ್ಟಿಂಗ್ಸ್‌ನಲ್ಲಿ ಹಾಕಬಹುದು.', or: 'ଠିକ୍ ଅଛି, UPI ପରେ ସେଟିଂରେ ଦେଇପାରିବେ।',
    ml: 'ശരി, UPI പിന്നീട് സെറ്റിംഗ്സിൽ ചേർക്കാം.', pa: 'ਠੀਕ ਹੈ, UPI ਬਾਅਦ ਵਿੱਚ ਸੈਟਿੰਗ ਵਿੱਚ ਪਾ ਸਕਦੇ ਹੋ।',
  },
  badShop: {
    hi: 'दुकान का नाम समझ नहीं आया। बस नाम बोलिए, जैसे श्री गणेश किराना।', mr: 'दुकानाचं नाव समजलं नाही. फक्त नाव सांगा, जसे श्री गणेश किराणा.',
    en: "I didn't get the shop's name. Just say the name, like Shree Ganesh Kirana.",
    bn: 'দোকানের নাম বুঝতে পারিনি। শুধু নামটা বলুন, যেমন মা লক্ষ্মী স্টোর্স।',
    te: 'దుకాణం పేరు అర్థం కాలేదు. పేరు మాత్రమే చెప్పండి, ఉదాహరణకు శ్రీ లక్ష్మి కిరాణా.',
    ta: 'கடையின் பெயர் புரியவில்லை. பெயரை மட்டும் சொல்லுங்கள், மாதிரி ஸ்ரீ முருகன் ஸ்டோர்ஸ்.',
    gu: 'દુકાનનું નામ સમજાયું નહીં. ફક્ત નામ બોલો, જેમ કે જય અંબે સ્ટોર્સ.',
    kn: 'ಅಂಗಡಿಯ ಹೆಸರು ಅರ್ಥ ಆಗಲಿಲ್ಲ. ಹೆಸರು ಮಾತ್ರ ಹೇಳಿ, ಉದಾಹರಣೆಗೆ ಶ್ರೀ ಮಂಜುನಾಥ ಸ್ಟೋರ್ಸ್.',
    or: 'ଦୋକାନର ନାମ ବୁଝିପାରିଲି ନାହିଁ। କେବଳ ନାମଟି କୁହନ୍ତୁ, ଯେମିତି ଜୟ ଜଗନ୍ନାଥ ଷ୍ଟୋର୍ସ।',
    ml: 'കടയുടെ പേര് മനസ്സിലായില്ല. പേര് മാത്രം പറയൂ, ഉദാഹരണത്തിന് ശ്രീ ദുർഗ സ്റ്റോഴ്സ്.',
    pa: 'ਦੁਕਾਨ ਦਾ ਨਾਮ ਸਮਝ ਨਹੀਂ ਆਇਆ। ਬਸ ਨਾਮ ਬੋਲੋ, ਜਿਵੇਂ ਸ਼ਰਮਾ ਕਰਿਆਨਾ ਸਟੋਰ।',
  },
  badOwner: {
    hi: 'नाम समझ नहीं आया। बस अपना नाम बोलिए।', mr: 'नाव समजलं नाही. फक्त तुमचं नाव सांगा.', en: "I didn't get your name. Just say your name.",
    bn: 'নামটা বুঝতে পারিনি। শুধু আপনার নাম বলুন।', te: 'పేరు అర్థం కాలేదు. మీ పేరు మాత్రమే చెప్పండి.', ta: 'பெயர் புரியவில்லை. உங்கள் பெயரை மட்டும் சொல்லுங்கள்.',
    gu: 'નામ સમજાયું નહીં. ફક્ત તમારું નામ બોલો.', kn: 'ಹೆಸರು ಅರ್ಥ ಆಗಲಿಲ್ಲ. ನಿಮ್ಮ ಹೆಸರು ಮಾತ್ರ ಹೇಳಿ.', or: 'ନାମ ବୁଝିପାରିଲି ନାହିଁ। କେବଳ ଆପଣଙ୍କ ନାମ କୁହନ୍ତୁ।',
    ml: 'പേര് മനസ്സിലായില്ല. നിങ്ങളുടെ പേര് മാത്രം പറയൂ.', pa: 'ਨਾਮ ਸਮਝ ਨਹੀਂ ਆਇਆ। ਬਸ ਆਪਣਾ ਨਾਮ ਬੋਲੋ।',
  },
  badUpi: {
    hi: 'UPI आईडी समझ नहीं आई। ऐसे बोलिए: रमेश एट ओकेएसबीआई, या दस अंकों का फ़ोन नंबर। छोड़ना हो तो बोलिए, बाद में।',
    mr: 'UPI आयडी समजला नाही. असे सांगा: रमेश ॲट ओकेएसबीआय, किंवा दहा अंकी फोन नंबर. नंतर करायचं असेल तर म्हणा, नंतर.',
    en: "I didn't get the UPI ID. Say it like ramesh at oksbi, or a ten digit phone number. Or say later.",
    bn: 'UPI আইডি বুঝতে পারিনি। এভাবে বলুন: রমেশ অ্যাট ওকেএসবিআই, বা দশ সংখ্যার ফোন নম্বর। বাদ দিতে চাইলে বলুন, পরে।',
    te: 'UPI ఐడీ అర్థం కాలేదు. ఇలా చెప్పండి: రమేష్ ఎట్ ఓకేఎస్‌బీఐ, లేదా పది అంకెల ఫోన్ నంబర్. వదిలేయాలంటే, తర్వాత అనండి.',
    ta: 'UPI ஐடி புரியவில்லை. இப்படிச் சொல்லுங்கள்: ரமேஷ் அட் ஓகேஎஸ்பிஐ, அல்லது பத்து டிஜிட் போன் நம்பர். தவிர்க்க, பிறகு என்று சொல்லுங்கள்.',
    gu: 'UPI આઈડી સમજાયો નહીં. આ રીતે બોલો: રમેશ એટ ઓકેએસબીઆઈ, અથવા દસ આંકડાનો ફોન નંબર. છોડવું હોય તો બોલો, પછી.',
    kn: 'UPI ಐಡಿ ಅರ್ಥ ಆಗಲಿಲ್ಲ. ಹೀಗೆ ಹೇಳಿ: ರಮೇಶ್ ಅಟ್ ಓಕೆಎಸ್‌ಬಿಐ, ಅಥವಾ ಹತ್ತು ಅಂಕಿಯ ಫೋನ್ ನಂಬರ್. ಬಿಡಬೇಕಾದರೆ, ಆಮೇಲೆ ಎನ್ನಿ.',
    or: 'UPI ଆଇଡି ବୁଝିପାରିଲି ନାହିଁ। ଏମିତି କୁହନ୍ତୁ: ରମେଶ ଆଟ୍ ଓକେଏସବିଆଇ, କିମ୍ବା ଦଶ ଡିଜିଟର ଫୋନ୍ ନମ୍ବର। ଛାଡ଼ିବାକୁ ହେଲେ କୁହନ୍ତୁ, ପରେ।',
    ml: 'UPI ഐഡി മനസ്സിലായില്ല. ഇങ്ങനെ പറയൂ: രമേശ് അറ്റ് ഓക്കെഎസ്ബിഐ, അല്ലെങ്കിൽ പത്ത് അക്ക ഫോൺ നമ്പർ. ഒഴിവാക്കാൻ, പിന്നെ എന്ന് പറയൂ.',
    pa: 'UPI ਆਈਡੀ ਸਮਝ ਨਹੀਂ ਆਈ। ਇੰਝ ਬੋਲੋ: ਰਮੇਸ਼ ਐਟ ਓਕੇਐਸਬੀਆਈ, ਜਾਂ ਦਸ ਡਿਜਿਟ ਦਾ ਫ਼ੋਨ ਨੰਬਰ। ਛੱਡਣਾ ਹੋਵੇ ਤਾਂ ਬੋਲੋ, ਬਾਅਦ ਵਿੱਚ।',
  },
  badPhone: {
    hi: 'फ़ोन नंबर में दस अंक चाहिए। फिर से बोलिए।', mr: 'फोन नंबरमध्ये दहा अंक हवेत. पुन्हा सांगा.', en: 'A phone number needs ten digits. Please say it again.',
    bn: 'ফোন নম্বরে দশটা সংখ্যা লাগে। আবার বলুন।', te: 'ఫోన్ నంబర్‌లో పది అంకెలు ఉండాలి. మళ్ళీ చెప్పండి.', ta: 'போன் நம்பரில் பத்து டிஜிட் வேண்டும். மீண்டும் சொல்லுங்கள்.',
    gu: 'ફોન નંબરમાં દસ આંકડા જોઈએ. ફરી બોલો.', kn: 'ಫೋನ್ ನಂಬರ್‌ನಲ್ಲಿ ಹತ್ತು ಅಂಕಿ ಇರಬೇಕು. ಮತ್ತೆ ಹೇಳಿ.', or: 'ଫୋନ୍ ନମ୍ବରରେ ଦଶଟି ଡିଜିଟ ଦରକାର। ପୁଣି କୁହନ୍ତୁ।',
    ml: 'ഫോൺ നമ്പറിൽ പത്ത് അക്കം വേണം. വീണ്ടും പറയൂ.', pa: 'ਫ਼ੋਨ ਨੰਬਰ ਵਿੱਚ ਦਸ ਡਿਜਿਟ ਚਾਹੀਦੇ ਹਨ। ਫਿਰ ਬੋਲੋ।',
  },
  noHandle: {
    hi: 'एट के बाद वाला हिस्सा नहीं आया। पूरी आईडी फिर से बोलिए, जैसे रमेश एट वाईबीएल।',
    mr: 'ॲट नंतरचा भाग ऐकू आला नाही. पूर्ण आयडी पुन्हा सांगा, जसे रमेश ॲट वायबीएल.',
    en: 'I missed the part after "at". Say the whole ID again, like ramesh at ybl.',
    bn: 'অ্যাট-এর পরের অংশটা শুনতে পাইনি। পুরো আইডি আবার বলুন, যেমন রমেশ অ্যাট ওয়াইবিএল।',
    te: 'ఎట్ తర్వాతి భాగం వినిపించలేదు. పూర్తి ఐడీ మళ్ళీ చెప్పండి, ఉదాహరణకు రమేష్ ఎట్ వైబీఎల్.',
    ta: 'அட் பிறகு வரும் பகுதி கேட்கவில்லை. முழு ஐடியை மீண்டும் சொல்லுங்கள், மாதிரி ரமேஷ் அட் ஒய்பிஎல்.',
    gu: 'એટ પછીનો ભાગ સંભળાયો નહીં. આખો આઈડી ફરી બોલો, જેમ કે રમેશ એટ વાયબીએલ.',
    kn: 'ಅಟ್ ನಂತರದ ಭಾಗ ಕೇಳಿಸಲಿಲ್ಲ. ಪೂರ್ತಿ ಐಡಿ ಮತ್ತೆ ಹೇಳಿ, ಉದಾಹರಣೆಗೆ ರಮೇಶ್ ಅಟ್ ವೈಬಿಎಲ್.',
    or: 'ଆଟ୍ ପରର ଅଂଶ ଶୁଭିଲା ନାହିଁ। ପୁରା ଆଇଡି ପୁଣି କୁହନ୍ତୁ, ଯେମିତି ରମେଶ ଆଟ୍ ୱାଇବିଏଲ୍।',
    ml: 'അറ്റ് കഴിഞ്ഞുള്ള ഭാഗം കേട്ടില്ല. മുഴുവൻ ഐഡി വീണ്ടും പറയൂ, ഉദാഹരണത്തിന് രമേശ് അറ്റ് വൈബിഎൽ.',
    pa: 'ਐਟ ਤੋਂ ਬਾਅਦ ਵਾਲਾ ਹਿੱਸਾ ਨਹੀਂ ਸੁਣਿਆ। ਪੂਰੀ ਆਈਡੀ ਫਿਰ ਬੋਲੋ, ਜਿਵੇਂ ਰਮੇਸ਼ ਐਟ ਵਾਈਬੀਐਲ।',
  },
};
const LANG_SET = {
  hi: 'ठीक है, हम हिंदी में बात करेंगे।',
  mr: 'बरं, आपण मराठीत बोलूया.',
  en: "Okay, we'll talk in English.",
  bn: 'ঠিক আছে, আমরা বাংলায় কথা বলব।',
  te: 'సరే, మనం తెలుగులో మాట్లాడుకుందాం.',
  ta: 'சரி, நாம் தமிழில் பேசலாம்.',
  gu: 'સારું, આપણે ગુજરાતીમાં વાત કરીશું.',
  kn: 'ಸರಿ, ನಾವು ಕನ್ನಡದಲ್ಲಿ ಮಾತನಾಡೋಣ.',
  or: 'ଠିକ୍ ଅଛି, ଆମେ ଓଡ଼ିଆରେ କଥା ହେବା।',
  ml: 'ശരി, നമുക്ക് മലയാളത്തിൽ സംസാരിക്കാം.',
  pa: 'ਠੀਕ ਹੈ, ਅਸੀਂ ਪੰਜਾਬੀ ਵਿੱਚ ਗੱਲ ਕਰਾਂਗੇ।',
};
const shopOk = (name, L) => T(L, {
  hi: `ठीक है, ${name}।`, mr: `छान, ${name}.`, en: `Got it, ${name}.`, bn: `ঠিক আছে, ${name}।`, te: `సరే, ${name}.`, ta: `சரி, ${name}.`,
  gu: `સારું, ${name}.`, kn: `ಸರಿ, ${name}.`, or: `ଠିକ୍ ଅଛି, ${name}।`, ml: `ശരി, ${name}.`, pa: `ਠੀਕ ਹੈ, ${name}।`,
});
const ownerOk = (name, L) => `${hello(name, L)}${end(L)}`;
const prettyPhone = (p) => `${p.slice(0, 5)} ${p.slice(5)}`;
const vpaOk = (vpa, L) => T(L, {
  hi: `ठीक है, UPI आईडी ${vpa}।`, mr: `ठीक आहे, UPI आयडी ${vpa}.`, en: `Got it, UPI ID ${vpa}.`, bn: `ঠিক আছে, UPI আইডি ${vpa}।`,
  te: `సరే, UPI ఐడీ ${vpa}.`, ta: `சரி, UPI ஐடி ${vpa}.`, gu: `સારું, UPI આઈડી ${vpa}.`, kn: `ಸರಿ, UPI ಐಡಿ ${vpa}.`, or: `ଠିକ୍ ଅଛି, UPI ଆଇଡି ${vpa}।`,
  ml: `ശരി, UPI ഐഡി ${vpa}.`, pa: `ਠੀਕ ਹੈ, UPI ਆਈਡੀ ${vpa}।`,
});
const phoneOk = (ph, L) => { const p = prettyPhone(ph); return T(L, {
  hi: `ठीक है, फ़ोन नंबर ${p}। UPI आईडी बाद में सेटिंग में डाल सकते हैं।`,
  mr: `ठीक आहे, फोन नंबर ${p}. UPI आयडी नंतर सेटिंगमध्ये टाकू शकता.`,
  en: `Got it, phone ${p}. You can add a UPI ID later in Settings.`,
  bn: `ঠিক আছে, ফোন নম্বর ${p}। UPI আইডি পরে সেটিং-এ দিতে পারবেন।`,
  te: `సరే, ఫోన్ నంబర్ ${p}. UPI ఐడీ తర్వాత సెట్టింగ్స్‌లో పెట్టవచ్చు.`,
  ta: `சரி, போன் நம்பர் ${p}. UPI ஐடியை பிறகு அமைப்புகளில் சேர்க்கலாம்.`,
  gu: `સારું, ફોન નંબર ${p}. UPI આઈડી પછી સેટિંગમાં નાખી શકો છો.`,
  kn: `ಸರಿ, ಫೋನ್ ನಂಬರ್ ${p}. UPI ಐಡಿ ಆಮೇಲೆ ಸೆಟ್ಟಿಂಗ್ಸ್‌ನಲ್ಲಿ ಹಾಕಬಹುದು.`,
  or: `ଠିକ୍ ଅଛି, ଫୋନ୍ ନମ୍ବର ${p}। UPI ଆଇଡି ପରେ ସେଟିଂରେ ଦେଇପାରିବେ।`,
  ml: `ശരി, ഫോൺ നമ്പർ ${p}. UPI ഐഡി പിന്നീട് സെറ്റിംഗ്സിൽ ചേർക്കാം.`,
  pa: `ਠੀਕ ਹੈ, ਫ਼ੋਨ ਨੰਬਰ ${p}। UPI ਆਈਡੀ ਬਾਅਦ ਵਿੱਚ ਸੈਟਿੰਗ ਵਿੱਚ ਪਾ ਸਕਦੇ ਹੋ।`,
}); };

// ---- Word sets -------------------------------------------------------------------------------------------------

// Comparison key: NFC, lower case, chandrabindu as anusvara, no nukta (any Indic script), no joiners, no dots or apostrophes.
const key = (w) => String(w).normalize('NFC').toLowerCase().replace(/\u0901/g, '\u0902').replace(/[\u093C\u09BC\u0A3C\u0ABC\u0B3C\u0CBC\u200C\u200D]/g, '')
  .replace(/[.'’]/g, '');
const set = (s) => new Set(s.split(/\s+/).filter(Boolean).map(key));

const POSS = set(`मेरा मेरी मेरे हमारा हमारी हमारे अपना अपनी अपने माझा माझी माझे माझं माझ्या माझ आमचा आमची आमचे आमचं आमच्या
  mera meri mere hamara hamari hamare apna apni apne maza mazi maze maz majha majhi majhe mazha mazya majhya amcha amchi amche amchya
  my our mine
  আমার আমাদের నా మా మన என் எங்கள் என்னுடைய எங்க મારી મારો મારું મારા અમારી અમારો અમારું અમારા ನನ್ನ ನಮ್ಮ ମୋର ମୋ ଆମର ଆମ എന്റെ ഞങ്ങളുടെ നമ്മുടെ ਮੇਰਾ ਮੇਰੀ ਮੇਰੇ ਸਾਡਾ ਸਾਡੀ ਸਾਡੇ`);
const PRON = set(`मैं मै हम मी आम्ही यह ये ही हे हा ते main mai hum mi amhi i im i'm we myself this it its it's yeh ye
  আমি আমরা এটা నేను మేము இது நான் நாங்கள் હું અમે આ ನಾನು ನಾವು ಇದು ମୁଁ ଆମେ ଏହା ഞാൻ ഞങ്ങൾ ഇത് ਮੈਂ ਅਸੀਂ ਇਹ`);
const COPULA = set(`है हैं हूं हूँ हो था थी थे आहे आहेत आहोत hai hain hoon hun hu tha thi aahe ahe ahet is am are was be
  হল হলো ఉంది ஆகும் છે છું ಇದೆ ಆಗಿದೆ ଅଛି ଅଟେ ଅଟନ୍ତି ആണ് എന്നാണ് ആകുന്നു ਹੈ ਹਾਂ ਹਨ`);
const CASE = set(`का की के चा ची चे चं च्या ला ka ki ke cha chi che chya of s
  નું નો ની ਦਾ ਦੀ ਦੇ`);
const MARK = set(`नाम नाव नांव नेम naam nam naav naw name named called call कहते म्हणतात
  নাম పేరు பெயர் பேரு பேர் નામ ಹೆಸರು ନାମ ନାଁ പേര് പേരു ਨਾਮ ਨਾਂ`);
const SHOPW = set(`दुकान दुकाना दुकानका दुकानकी दुकानाचं दुकानाचे दुकानाचा दुकानाची दुकानाच्या दुकानचं दुकानचे शॉप शॉपचं धंधा dukan dukaan dukkan dukanka dukaanka dukanacha dukanache dukancha shop shops business
  দোকান দোকানের দোকানটার দোকানটির దుకాణం దుకాణము షాపు షాప్ అంగడి కొట్టు கடை கடையின் கடையோட கடைப் கடையுடைய ஷாப் દુકાન દુકાનનું દુકાનનો ಅಂಗಡಿ ಅಂಗಡಿಯ ಶಾಪ್ ଦୋକାନ ଦୋକାନର കട കടയുടെ ഷോപ്പ് ഷോപ്പിന്റെ ਦੁਕਾਨ`);
const SOFT = set(`तो बस अच्छा हाँ हां जी-हाँ ठीक अरे वो वह जो कि तर बरं बर असं असे ऐसा ऐसे नमस्ते नमस्कार ok okay so well um umm uh er hmm ah oh yes yeah haan han accha acha achha toh bas arey arre namaste namaskar hello hi hey the a an like such
  নমস্কার হ্যাঁ আচ্ছা তো నమస్కారం నమస్తే అవును సరే అండి வணக்கம் ஆமாம் சரி நமஸ்காரம் નમસ્તે હા સારું કેમ છો ನಮಸ್ಕಾರ ಹೌದು ಸರಿ ନମସ୍କାର ହଁ ଠିକ ନମସ୍ତେ നമസ്കാരം അതെ ശരി ਸਤ ਅਕਾਲ ਹਾਂਜੀ ਠੀਕ`);
const OWNER_TAIL = set(`बोल रहा रही बोलतोय बोलतेय बोलते बोलतो बोलत बोलती speaking here talking`);
const HONOR = set(`जी जि साहब साहेब सर भाऊ ताई भैया भाई सेठ श्री श्रीमती सौ ji jee sahab saheb saab sir bhau tai bhaiya bhai seth shri shree sri smt mr mrs ms miss
  বাবু দা দাদা দিদি শ্রী শ্রীমতী గారు అన్న శ్రీ அண்ணா ஐயா ஸ்ரீ திரு ભાઈ બેન શેઠ શ્રી ಅಣ್ಣ ಅವರು ಶ್ರೀ ବାବୁ ଭାଇ ଶ୍ରୀ ചേട്ടൻ ചേച്ചി ശ്രീ ਜੀ ਸਰਦਾਰ ਵੀਰ ਭਾਜੀ ਸ੍ਰੀ`);
const ARTICLE_AMBIG_SHOP = set(`main mai i`);   // "Main Road Stores": not a pronoun when it names a shop
const PERSON = set(`मैं मै मी हम आम्ही main mai i im i'm myself we hum amhi
  আমি আমরা నేను మేము நான் நாங்கள் હું અમે ನಾನು ನಾವು ମୁଁ ଆମେ ഞാൻ ഞങ്ങൾ ਮੈਂ ਅਸੀਂ`);
const CONJ = set(`और aur and आणि ani तथा एवं , ।
  আর এবং మరియు மற்றும் અને ಮತ್ತು ଓ ଏବଂ ਅਤੇ`);

const SKIP_STRONG = set(`skip later baad बाद नंतर nantar नहीं नही nahi nahin nai नाही no nope none नको nako pass छोड़ो छोड़िए छोडो chhodo chodo रहने rehne rahne not dont don't
  পরে না নেই বাদ తర్వాత తరువాత వద్దు లేదు பிறகு அப்புறம் அப்பறம் வேண்டாம் இல்லை પછી ના નથી નહીં ಆಮೇಲೆ ನಂತರ ಬೇಡ ಇಲ್ಲ ପରେ ନା ନାହିଁ പിന്നെ പിന്നീട് വേണ്ട ഇല്ല ਬਾਅਦ ਨਹੀਂ ਨਾ`);
const SKIP_AUX = set(`में mein me mai दो do दीजिए दीजिये बताऊंगा बताऊँगा बताऊंगी बताऊँगी बताता बताती बताना बताएंगे बताएँगे बताऊं bataunga batata bata batana batayenge
  देंगे देता देती देना सांगतो सांगते सांगेन सांगू सांगायचं सांगायचे करेंगे karenge करूंगा करूँगा करेन करू करा will tell you ill i'll add it now
  अभी abhi आता आत्ता मग फिर phir कभी बादमें baadmein पास have has got do थोड़ी देर please प्लीज़ प्लीज sorry चाहता चाहती चाहिए chahta chahiye want
  यार yaar
  এখন দেব দিন দাও বলব ఇప్పుడు చెప్తాను చెబుతాను ఇస్తాను இப்போ இப்போது சொல்றேன் சொல்கிறேன் தருகிறேன் હમણાં હમણા અત્યારે કહીશ આપીશ ಈಗ ಹೇಳುತ್ತೇನೆ ಕೊಡುತ್ತೇನೆ ଏବେ କହିବି ଦେବି ഇപ്പോൾ പറയാം തരാം ਵਿੱਚ ਹੁਣ ਦੱਸਾਂਗਾ ਦੇਵਾਂਗਾ ਫਿਰ`);
const TOPIC = {
  shop: set(`दुकान नाम नाव shop name naam dukan dukaan
    দোকান নাম దుకాణం పేరు கடை பெயர் દુકાન નામ ಅಂಗಡಿ ಹೆಸರು ଦୋକାନ ନାମ കട പേര് ਦੁਕਾਨ ਨਾਮ`),
  owner: set('नाम नाव name naam নাম పేరు பெயர் નામ ಹೆಸರು ନାମ പേര് ਨਾਮ'),
  upi: set(`upi यूपीआई यूपीआय यूपीआइ आईडी आयडी id number नंबर phone फ़ोन फोन mobile मोबाइल मोबाईल
    আইডি নম্বর ফোন ఐడీ నంబర్ ఫోన్ ஐடி நம்பர் போன் આઈડી નંબર ફોન ಐಡಿ ನಂಬರ್ ಫೋನ್ ଆଇଡି ନମ୍ବର ଫୋନ୍ ഐഡി നമ്പർ ഫോൺ ਆਈਡੀ ਨੰਬਰ ਫ਼ੋਨ`),
};

// ---- Names -----------------------------------------------------------------------------------------------------

// Split into words, keeping internal dots and ampersands ("S.K.", "A&B"); clause punctuation becomes its own token.
function words(text) {
  return String(text || '').normalize('NFC').replace(/[।॥,;!?]/g, (m) => ` ${m === '।' || m === '॥' ? '।' : ','} `)
    .replace(/["“”‘’()[\]{}]/g, ' ').split(/\s+/)
    .map((w) => (w === ',' || w === '।' ? w : w.replace(/^[^\p{L}\p{N}]+/u, '').replace(/[^\p{L}\p{M}\p{N}&]+$/u, (m) => (/\.\S*\./.test(w) ? '.' : ''))))
    .filter(Boolean);
}

// "shop" with a case ending glued on: दुकानाचं, দোকানের, દુકાનનું, ଦୋକାନର, ਦੁਕਾਨ..., దుకాణంలో, ಅಂಗಡಿಯ, கடையின்.
const SHOP_STEM = /^(दुकान|duk+aa?n|দোকান|દુકાન|ଦୋକାନ|ਦੁਕਾਨ|దుకాణ|ಅಂಗಡಿ|கடையி|கடையோ)/;
function isShopWord(k) { return SHOPW.has(k) || SHOP_STEM.test(k); }

function clauseKind(toks) {
  const ks = toks.map(key);
  if (ks.some(isShopWord)) return 'shop';
  if (ks.some((k) => PERSON.has(k))) return 'owner';
  if (ks.some((k) => MARK.has(k)) && ks.some((k) => POSS.has(k))) return 'owner';
  return null;
}

// "मेरा नाम रमेश है और दुकान का नाम गणेश किराना" -> two clauses. Only split when both sides say what they are,
// so "Sharma and Sons" stays one name.
function clauses(toks) {
  const parts = [];
  let cur = [];
  for (const t of toks) {
    if (CONJ.has(key(t))) { if (cur.length) parts.push(cur); cur = []; } else cur.push(t);
  }
  if (cur.length) parts.push(cur);
  const kinds = parts.map(clauseKind);
  const known = kinds.filter(Boolean);
  if (parts.length > 1 && known.length >= 2 && new Set(known).size > 1) return parts.map((p, i) => ({ toks: p, kind: kinds[i] }));
  return [{ toks: toks.filter((t) => t !== ',' && t !== '।'), kind: clauseKind(toks) }];
}

function leadSet(kind) {
  return (k) => POSS.has(k) || (PRON.has(k) && !(kind === 'shop' && ARTICLE_AMBIG_SHOP.has(k))) || COPULA.has(k) || CASE.has(k)
    || MARK.has(k) || SOFT.has(k) || (kind === 'shop' && isShopWord(k)) || (kind === 'owner' && HONOR.has(k));
}

function trimEdges(toks, kind) {
  const lead = leadSet(kind);
  let a = 0, b = toks.length;
  while (a < b && lead(key(toks[a]))) a++;
  let poppedCase = false;
  while (b > a) {
    const k = key(toks[b - 1]);
    const prev = b - 2 >= a ? key(toks[b - 2]) : '';
    if (COPULA.has(k) || SOFT.has(k) || MARK.has(k) || POSS.has(k) || (PRON.has(k) && !ARTICLE_AMBIG_SHOP.has(k))) { b--; continue; }
    if (CASE.has(k)) { b--; poppedCase = true; continue; }
    if (kind === 'owner' && (HONOR.has(k) || OWNER_TAIL.has(k))) { b--; continue; }
    if (isShopWord(k) && (poppedCase || POSS.has(prev) || kind === 'owner')) { b--; continue; }
    break;
  }
  return toks.slice(a, b);
}

function cleanClause(toks, kind) {
  const ks = toks.map(key);
  const mi = ks.findIndex((k) => MARK.has(k));
  let core;
  if (mi >= 0) {
    core = trimEdges(toks.slice(mi + 1), kind);
    if (!core.length) core = trimEdges(toks.slice(0, mi), kind);
  } else core = trimEdges(toks, kind);
  if (kind === 'owner') while (core.length && HONOR.has(key(core[0]))) core.shift();
  return core;
}

const SMALL = new Set(['and', 'of', 'the', 'n', '&']);
function tidy(core) {
  return core.map((w, i) => (/^[a-z][a-z.'&-]*$/.test(w) && !(i > 0 && SMALL.has(w)) ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
}

const MAX_WORDS = { shop: 8, owner: 5 };
function validName(core, kind) {
  if (!core.length || core.length > MAX_WORDS[kind]) return null;
  const s = tidy(core).replace(/\s+/g, ' ').trim();
  if ([...s].length < 2 || s.length > 60) return null;
  if (kind === 'owner' ? !/\p{L}/u.test(s) : !/[\p{L}\p{N}]/u.test(s)) return null;
  return s;
}

/** Pull the shop name and/or the owner's name out of one answer. primary = the kind being asked for. */
export function extractNames(text, primary = 'shop') {
  const cl = clauses(words(text));
  const out = {};
  const mine = cl.find((c) => c.kind === primary) || cl.find((c) => !c.kind) || (cl.length === 1 ? cl[0] : null);
  if (mine) { const v = validName(cleanClause(mine.toks, primary), primary); if (v) out[primary] = v; }
  const otherKind = primary === 'shop' ? 'owner' : 'shop';
  const other = cl.length > 1 ? cl.find((c) => c !== mine && c.kind === otherKind) : null;
  if (other) { const v = validName(cleanClause(other.toks, otherKind), otherKind); if (v) out[otherKind] = v; }
  return out;
}

// ---- Skip ------------------------------------------------------------------------------------------------------

/** "skip", "baad mein", "नंतर", "नहीं", "UPI नहीं है", "अभी नहीं" ... with nothing else of substance. */
export function isSkip(text, step = 'shop') {
  const toks = words(text).filter((t) => t !== ',' && t !== '।').map(key);
  if (!toks.length || step === 'lang') return false;
  const topic = TOPIC[step] || new Set();
  let strong = 0;
  for (const k of toks) {
    if (SKIP_STRONG.has(k)) { strong++; continue; }
    if (SKIP_AUX.has(k) || topic.has(k) || POSS.has(k) || PRON.has(k) || COPULA.has(k) || CASE.has(k) || SOFT.has(k) || HONOR.has(k)) continue;
    return false;                                  // something of substance: a name, a number, an ID
  }
  return strong > 0;
}

// ---- Language --------------------------------------------------------------------------------------------------

// A language named in any script, with the case endings people add ("tamil mein", "తెలుగులో", "ગુજરાતીમાં").
// Checked before anything else, so "मुझे तमिल में बात करनी है" picks Tamil although it is said in Hindi.
const LANG_NAMES = [
  ['mr', set('\u092E\u0930\u093E\u0920\u0940 \u092E\u0930\u093E\u0920\u0940\u0924 \u092E\u0930\u093E\u0920\u0940\u092E\u0927\u094D\u092F\u0947 \u092E\u0930\u093E\u0920\u0940\u0924\u0942\u0928 marathi marathit মারাঠি మరాఠీ மராத்தி મરાઠી ಮರಾಠಿ ମରାଠୀ മറാത്തി ਮਰਾਠੀ')],
  ['hi', set('\u0939\u093F\u0902\u0926\u0940 \u0939\u093F\u0928\u094D\u0926\u0940 \u0939\u093F\u0902\u0926\u0940\u092E\u0927\u094D\u092F\u0947 hindi হিন্দি హిందీ இந்தி ஹிந்தி હિન્દી હિંદી ಹಿಂದಿ ହିନ୍ଦୀ ഹിന്ദി ਹਿੰਦੀ')],
  ['en', set('english \u0907\u0902\u0917\u094D\u0932\u093F\u0936 \u0907\u0902\u0917\u094D\u0930\u091C\u0940 \u0907\u0902\u0917\u094D\u0930\u091C\u0940\u0924 \u0905\u0902\u0917\u094D\u0930\u0947\u091C\u0940 \u0905\u0902\u0917\u094D\u0930\u0947\u091C\u093C\u0940 angrezi angreji inglish ইংরেজি ইংলিশ ఇంగ్లీష్ ఆంగ్లం ஆங்கிலம் இங்கிலீஷ் અંગ્રેજી ઇંગ્લિશ ಇಂಗ್ಲಿಷ್ ಇಂಗ್ಲೀಷ್ ଇଂରାଜୀ ଇଂଲିଶ ഇംഗ്ലീഷ് ਅੰਗਰੇਜ਼ੀ ਇੰਗਲਿਸ਼')],
  ['bn', set('bangla bengali bangali বাংলা বাংলায় বাংলাতে বাঙালি বেঙ্গলি बंगाली बांग्ला बाङ्ला')],
  ['te', set('telugu telegu తెలుగు తెలుగులో तेलुगु तेलुगू तेलगु')],
  ['ta', set('tamil tamizh thamizh thamil தமிழ் தமிழில் तमिल')],
  ['gu', set('gujarati gujrati ગુજરાતી ગુજરાતીમાં गुजराती')],
  ['kn', set('kannada kannad ಕನ್ನಡ ಕನ್ನಡದಲ್ಲಿ ಕನ್ನಡದಲ್ಲೇ कन्नड़ कन्नडा')],
  ['or', set('odia oriya odiya ଓଡ଼ିଆ ଓଡିଆ ଓଡ଼ିଆରେ ଓଡିଆରେ ओड़िया ओडिया उड़िया उडिया ओरिया')],
  ['ml', set('malayalam malyalam മലയാളം മലയാളത്തിൽ मलयालम')],
  ['pa', set('punjabi panjabi ਪੰਜਾਬੀ ਪੰਜਾਬੀਚ पंजाबी')],
];
// Greetings that give a language away even when a Hindi or English recognizer wrote them down.
const GREETINGS = [
  ['ta', / (वणक्कम|vanakk?am|vannakk?am) /],
  ['pa', / (सत|sat) (श्री|स्री|सिरी|sri|shri|shree|siri) (अकाल|akal|akaal) /],
  ['gu', / (केम|kem) (छो|cho|chho) /],
  ['bn', / (नमोस्कार|नोमोस्कार|nomoskar|nomoshkar|nomoskaar) /],
];
const MR_WORDS = set(`मी माझं माझे माझा माझी माझ्या आहे आहेत नाव काय कसं कसे बोला हो नाही नको आम्ही तुम्ही आपण आणि पण झालं छान बरं मला तुमचं येते सांगा
  mi maza majha mazha maze majhe mazi aahe ahe nav naav mala kay kasa amhi tumhi aani pan chhan bara`);
const HI_WORDS = set(`मैं मेरा मेरी मेरे है हैं हूँ हूं नाम क्या हम आप और लेकिन अच्छा ठीक नमस्ते नहीं बोलिए जी
  main mera meri mere hai hain hoon hun naam kya aap aur lekin accha acha theek namaste nahin bhai`);
const EN_WORDS = set(`i am my name is hello hi the this speak okay good morning evening yes please want we can you it's i'm shop`);

/** Which of the app's languages to use, from anything the person said. */
export function langFromSpeech(text, fallback = 'hi') {
  const toks = tokenize(text);
  const ks = toks.map(key);
  for (const k of ks) for (const [lang, names] of LANG_NAMES) if (names.has(k)) return lang;
  // Said in Bengali, Tamil, Gurmukhi... script: the script is the language. (Devanagari and Latin need the words below.)
  const script = scriptLang(text);
  if (script && script !== 'hi' && script !== 'en') return script;
  const flat = ` ${ks.join(' ')} `;
  for (const [lang, re] of GREETINGS) if (re.test(flat)) return lang;
  const count = (s) => ks.reduce((n, k) => n + (s.has(k) ? 1 : 0), 0);
  if (hasDevanagari(text)) {
    const mr = count(MR_WORDS), hi = count(HI_WORDS);
    if (mr !== hi) return mr > hi ? 'mr' : 'hi';
    return detectLang(text, toks, 'hi');
  }
  if (/[a-z]/i.test(text)) {
    const en = count(EN_WORDS), hi = count(HI_WORDS), mr = count(MR_WORDS);
    if (en || hi || mr) {
      if (mr > hi && mr > en) return 'mr';
      if (hi > en || (hi && hi === en)) return 'hi';
      return 'en';
    }
    return detectLang(text, toks, 'en');
  }
  if (/[\u0600-\u06FF]/.test(text)) return 'hi';          // Urdu script: Hindi is the closest language the app speaks
  return pick(fallback);
}

// ---- UPI -------------------------------------------------------------------------------------------------------

// Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada and Malayalam keep Devanagari's letter order (the ISCII
// layout), so a fixed offset maps them onto Devanagari and one UPI reader serves every Indic script. The fixes cover
// letters Devanagari lacks (short e and o, Tamil and Malayalam r, l and n) and Malayalam's standalone final consonants.
const PRE_FOLD = [[/\u0D31\u0D4D\u0D31/g, '\u0D1F\u0D4D\u0D1F'], [/\u0D28\u0D4D\u0D31/g, '\u0D28\u0D4D\u0D1F'], [/\u0BB1\u0BCD\u0BB1/g, '\u0B9F\u0BCD\u0B9F'],
  [/\u0D7A/g, '\u0D23\u0D4D'], [/\u0D7B/g, '\u0D28\u0D4D'], [/\u0D7C/g, '\u0D30\u0D4D'], [/\u0D7D/g, '\u0D32\u0D4D'], [/\u0D7E/g, '\u0D33\u0D4D'], [/\u0D7F/g, '\u0D15\u0D4D'],
  [/\u09CE/g, '\u09A4\u09CD'], [/\u0B71/g, '\u0B35']];
const AFTER_FOLD = { '\u090E': '\u090F', '\u0912': '\u0913', '\u0946': '\u0947', '\u094A': '\u094B', '\u0929': '\u0928', '\u0931': '\u0930', '\u0933': '\u0932',
  '\u0934': '\u0932', '\u095F': '\u092F', '\u0970': '\u0902', '\u0971': '', '\u0955': '', '\u0956': '' };
/**
 * Text in another Indic script, written in Devanagari letters: ரமேஷ் -> रमेष, ওকেএসবিআই -> ओकेएसबिआइ. Others pass through.
 * Letter for letter on purpose: translit.js toDevanagari reads names by sound (Tamil க between vowels becomes ग), which
 * would turn a spelled-out ஓகே (OK) into ओगे.
 */
export function foldIndic(text) {
  let t = String(text || '').normalize('NFC');
  if (!/[\u0980-\u0D7F]/.test(t)) return t;
  for (const [re, to] of PRE_FOLD) t = t.replace(re, to);
  let out = '';
  for (const ch of t) {
    const cp = ch.codePointAt(0);
    if (cp < 0x0980 || cp > 0x0D7F) { out += ch; continue; }
    const dev = String.fromCodePoint(0x0900 + ((cp - 0x0900) % 0x80));
    out += AFTER_FOLD[dev] ?? dev;
  }
  return out.normalize('NFC').replace(/\u094D(?![\u0900-\u097F])/g, '');   // a word-final virama (Tamil pulli) is the bare consonant
}

// The Devanagari forms include what foldIndic makes of the word in the other scripts (அட் -> अट, অ্যাট -> अ्याट).
const AT_WORDS = set('at एट ऍट ॲट अॅट ऐट अट आट अ्याट अट्ट');
const DOT_WORDS = set('dot डॉट डोट point पॉइंट पॉईंट डट डाट टाट डोट्ट');
const US_WORDS = set('underscore अंडरस्कोर');
const DASH_WORDS = set('dash hyphen डैश हाइफ़न हायफन');
const UPI_WORDS = set('upi यूपीआई यूपीआय यूपीआइ युपीआई युपिऐ यूपीऐ इउपिआइ युपिआइ');
const LABEL_WORDS = set('id आईडी आयडी नंबर number no phone फ़ोन फोन mobile मोबाइल मोबाईल ऐटि ऐडी ऐडि आइडि नम्पर नम्बर पोन फोण');
// Words that end the ID's local part when reading backwards from "at".
const LOCAL_STOP = new Set([...POSS, ...COPULA, ...PRON, ...SOFT, ...HONOR, ...UPI_WORDS, ...LABEL_WORDS, ...CASE,
  ...set('पर par pe वर var on please प्लीज प्लीज़ लिखो लिख likho likh लिहा liha और aur and आणि')]
  .flatMap((k) => [k, key(foldIndic(k))]));
// Words that end the handle when reading forward from "at". Narrower: spelled letters ("i", "be", "ok") must pass.
const HANDLE_STOP = new Set([...COPULA, ...POSS, ...LABEL_WORDS, ...set(`please प्लीज प्लीज़ और aur and आणि लिखो likho लिख likh लिहा liha लिखिए
  कर karo करो करा लो lo पर par वर var sir सर thanks thank धन्यवाद शुक्रिया`)].filter((k) => !['i', 'be', 'no'].includes(k)));
const TAIL_HONOR = set('जी ji jee');

// Well-known handles, so "ok sbi", "वाई बी एल", "पेटीएम" come out right and a handle said without "at" is still found.
export const KNOWN_HANDLES = new Set(['ybl', 'ibl', 'axl', 'oksbi', 'okhdfcbank', 'okicici', 'okaxis', 'paytm', 'ptsbi', 'pthdfc', 'ptaxis', 'ptyes',
  'apl', 'yapl', 'rapl', 'upi', 'sbi', 'icici', 'hdfcbank', 'axisbank', 'kotak', 'jio', 'fbl', 'idfcbank', 'pnb', 'barodampay', 'boi',
  'cnrb', 'unionbank', 'indus', 'yesbank', 'airtel', 'freecharge', 'naviaxis', 'superyes', 'jupiteraxis', 'waaxis', 'wahdfcbank', 'wasbi', 'waicici']);

// Letter names compare without virama, nukta and the short/long i and u difference: Tamil writes பி (pi) for B.
const letterKey = (w) => w.normalize('NFC').replace(/[\u200C\u200D\u094D\u093C]/g, '').replace(/\u093F/g, '\u0940').replace(/\u0941/g, '\u0942');
// Letter names as Indian speakers say them, in Devanagari, plus a few whole words that turn up in handles.
const DEV_PIECES = Object.entries({
  a: 'ए', b: 'बी', c: 'सी', d: 'डी', e: 'ई', f: 'एफ एफ़', g: 'जी', h: 'एच', i: 'आई आय आइ', j: 'जे', k: 'के', l: 'एल', m: 'एम',
  n: 'एन', o: 'ओ', p: 'पी', q: 'क्यू', r: 'आर', s: 'एस', t: 'टी', u: 'यू यु', v: 'वी', w: 'डब्ल्यू डबल्यू', x: 'एक्स', y: 'वाई वाय वाइ', z: 'जेड ज़ेड झेड',
  // as the other scripts say them, after foldIndic: Dravidian ai for I, vai / oy / oyai for Y, Malayalam okke for OK,
  // Punjabi ais / ail for S / L, Kannada and Telugu em (with anusvara) for M
  i2: 'ऐ', y2: 'वै ओय ओयाइ ओयाई', ok2: 'ओक्के', s2: 'ऐस', l2: 'ऐल', f2: 'ऐफ', m2: 'ऐम एं', n2: 'ऐन', h2: 'ऐच', x2: 'ऐक्स', paytm2: 'पेटीएं',
  ok: 'ओके', bank: 'बैंक बँक', pay: 'पे', axis: 'एक्सिस ॲक्सिस', kotak: 'कोटक', paytm: 'पेटीएम', jio: 'जियो', yes: 'यस येस',
  airtel: 'एयरटेल', baroda: 'बड़ौदा बडोदा', union: 'यूनियन युनियन', indus: 'इंडस',
}).flatMap(([lat, devs]) => devs.split(' ').map((d) => [letterKey(d), lat.replace(/2$/, '')])).sort((x, y) => y[0].length - x[0].length);

// Spoken letter names in Latin script, read only after "at".
const LATIN_LETTERS = Object.fromEntries(Object.entries({
  ok: 'okay okey', b: 'bee be', c: 'see sea', d: 'dee', f: 'ef eff', g: 'gee', h: 'aitch etch', i: 'eye', j: 'jay',
  k: 'kay', l: 'el ell', m: 'em', n: 'en', o: 'oh', p: 'pee pea', q: 'cue queue', r: 'aar', s: 'ess es', t: 'tee tea', u: 'you yu',
  v: 'vee', x: 'ex', y: 'why wy wai', z: 'zed zee',
}).flatMap(([lat, ws]) => ws.split(' ').map((w) => [w, lat])));

/** A Devanagari word made only of letter names -> Latin letters (ओकेएसबीआई -> oksbi); otherwise null. */
function segmentDev(word) {
  const w = letterKey(word);
  const best = new Array(w.length + 1).fill(null);
  best[0] = '';
  for (let i = 0; i < w.length; i++) {
    if (best[i] == null) continue;
    for (const [dev, lat] of DEV_PIECES) if (w.startsWith(dev, i) && best[i + dev.length] == null) best[i + dev.length] = best[i] + lat;
  }
  return best[w.length];
}

const CONS_RE = /[\u0915-\u0939\u0958-\u095F]/, MATRA_RE = /[\u093E-\u094C\u0962\u0963]/, INDEP_RE = /[\u0904-\u0914\u0960\u0961\u0972]/;
const VIRAMA = '\u094D', NUKTA = '\u093C';

/** Devanagari name to a plain Latin spelling for an ID: रमेश -> ramesh, सुनीता -> sunita, इमरान -> imran, नरेंद्र -> narendra. */
export function romanize(word) {
  const w = String(word || '').normalize('NFC').replace(/[\u200C\u200D]/g, '');
  if (!hasDevanagari(w)) return w.toLowerCase().replace(/[^a-z0-9]/g, '');
  const s = [...w];
  const units = [];                    // { c, v } : consonant (+nukta) with matra, '' for virama, null for the inherent vowel
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (CONS_RE.test(ch)) {
      let c = ch;
      if (s[i + 1] === NUKTA) { c += NUKTA; i++; }
      const nx = s[i + 1];
      if (nx === VIRAMA) { units.push({ c, v: '' }); i++; } else if (nx && MATRA_RE.test(nx)) { units.push({ c, v: nx }); i++; } else units.push({ c, v: null });
    } else if (INDEP_RE.test(ch)) units.push({ c: '', v: ch });
    else units.push({ c: '', v: '', raw: ch });                       // anusvara, visarga, digits: a coda, not a vowel
  }
  const vowelled = (u) => !!u && !u.raw && (u.v === null ? !u.drop : u.v !== '');
  // Schwa deletion, right to left: drop the inherent vowel at the end of the word (unless after a cluster)
  // and in V C _ C V (इमरान -> imran, कमला -> kamla).
  for (let i = units.length - 1; i >= 1; i--) {
    const u = units[i];
    if (!u.c || u.v !== null) continue;
    if (i === units.length - 1) { if (units[i - 1].v !== '') u.drop = true; continue; }
    const nx = units[i + 1];
    if (vowelled(units[i - 1]) && nx.c && vowelled(nx)) u.drop = true;
  }
  const dev = units.map((u, i) => {
    if (u.raw !== undefined) return u.raw;
    if (u.v === '') return u.c + VIRAMA;
    if (u.v !== null) return u.c + u.v;
    return u.c + (u.drop ? VIRAMA : i === units.length - 1 ? '\u093E' : '');
  }).join('');
  return translit(dev).toLowerCase().replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/[^a-z0-9]/g, '');
}

const ZERO = set('zero शून्य शुन्य sunya shunya sifar सिफ़र सिफर ज़ीरो जीरो झिरो');
const TEENS = { thirteen: 13, fourteen: 14, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const REPEAT = { double: 2, triple: 3, डबल: 2, ट्रिपल: 3 };
const isDigits = (t) => /^\d+$/.test(t);

// One token as digits: "98765" -> "98765", "नौ" -> "9", "zero" -> "0", "अट्ठानवे" -> "98". null if not a number.
function digitsOf(tok) {
  const k = key(tok);
  if (isDigits(k)) return k;
  if (ZERO.has(k)) return '0';
  if (TEENS[k]) return String(TEENS[k]);
  const n = lookupNumberWord(tok);
  if (n && n.kind === 'num' && Number.isInteger(n.value) && n.value > 0 && n.value < 100 && !n.compound) return String(n.value);
  return null;
}

// Runs of number tokens: "98765 43210", "nine eight seven ...", "double nine", "ninety eight seventy six", "नौ आठ सात ...".
// A lone number word ("लिख दो") is not a run.
function numberRuns(toks) {
  const runs = [];
  let cur = null;
  const open = () => (cur = cur || { text: '', digitsOnly: '', words: 0 });
  const flush = () => { if (cur && (cur.digitsOnly || cur.words >= 2)) runs.push(cur); cur = null; };
  for (let i = 0; i < toks.length; i++) {
    const t = key(toks[i]);
    const nextD = i + 1 < toks.length ? digitsOf(toks[i + 1]) : null;
    if (REPEAT[t] && nextD && nextD.length === 1) { open(); cur.text += nextD.repeat(REPEAT[t]); cur.words += 2; i++; continue; }
    const d = digitsOf(toks[i]);
    if (d == null) { flush(); continue; }
    open();
    if (isDigits(t)) { cur.text += d; cur.digitsOnly += d; continue; }
    cur.words++;
    // English tens then a unit: "ninety eight" -> 98, not 908.
    if (d.length === 2 && d.endsWith('0') && nextD && nextD.length === 1 && nextD !== '0' && !isDigits(key(toks[i + 1]))) {
      cur.text += d[0] + nextD; cur.words++; i++; continue;
    }
    cur.text += d;
  }
  flush();
  return runs;
}

function asPhone(digits) {
  let d = String(digits || '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

function upiTokens(text) {
  // Number words in another script become digits before folding ("ஒன்பது" would not survive as Devanagari).
  const raw = String(text || '').split(/(\s+)/).map((w) => (/[\u0980-\u0D7F]/.test(w) && digitsOf(w) != null ? digitsOf(w) : w)).join('');
  let s = devDigitsToAscii(foldIndic(raw)).normalize('NFC').toLowerCase().replace(/[\u200C\u200D]/g, '');
  s = s.replace(/@/g, ' @ ')
    .replace(/\bat\s*the\s*rate(\s*of)?\b/g, ' @ ').replace(/\battherate\b/g, ' @ ')
    .replace(/(एट|ऍट|ॲट|अॅट|ऐट)\s*(द|दि|दी)\s*रेट(\s*ऑफ़?)?/g, ' @ ')
    .replace(/(\d)\s*-\s*(?=\d)/g, '$1');                             // 98765-43210
  return s.replace(/[,;:!?।॥"“”‘’()+]+/g, ' ').split(/\s+/)
    .map((t) => t.replace(/^[._-]+|[._-]+$/g, ''))
    .filter(Boolean)
    .map((t) => { const k = key(t); return AT_WORDS.has(k) ? '@' : DOT_WORDS.has(k) ? '.' : US_WORDS.has(k) ? '_' : DASH_WORDS.has(k) ? '-' : t; });
}

const SEP = new Set(['.', '_', '-']);

// The ID's local part: the words right before "@", read backwards until a filler word.
function localPart(toks) {
  const picked = [];
  for (let i = toks.length - 1; i >= 0; i--) {
    if (!SEP.has(toks[i]) && LOCAL_STOP.has(key(toks[i]))) break;
    picked.unshift(toks[i]);
  }
  const spokenDigits = picked.filter((t) => !isDigits(t) && digitsOf(t) != null).length;
  return picked.map((t) => {
    if (SEP.has(t) || isDigits(t)) return t;
    if (spokenDigits >= 2 && digitsOf(t) != null) return digitsOf(t);   // "ramesh one two three" -> ramesh123; "ramesh das" stays
    return hasDevanagari(t) ? romanize(t) : t.toLowerCase().replace(/[^a-z0-9._-]/g, '');
  }).join('').replace(/^[._-]+|[._-]+$/g, '');
}

// The handle: words after "@" until a filler word. Spelled letters and Devanagari letter names are joined.
function handlePart(toks) {
  let out = '';
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], k = key(t);
    if (t === '@' || HANDLE_STOP.has(k)) break;
    if (TAIL_HONOR.has(k) && i === toks.length - 1 && out) break;     // "... वाईबीएल जी"
    if (UPI_WORDS.has(k)) { out += 'upi'; continue; }
    if (hasDevanagari(t)) { out += segmentDev(t) ?? romanize(t); continue; }
    out += LATIN_LETTERS[k] ?? k.replace(/[^a-z0-9.]/g, '');
  }
  return out.replace(/^\.+|\.+$/g, '');
}

const LOCAL_RE = /^[a-z0-9][a-z0-9._-]{1,254}$/;
const HANDLE_RE = /^[a-z][a-z0-9]{1,63}$/;
/** name@handle shape, as NPCI allows it: letters, digits, dot, dash, underscore before @; letters and digits after. */
export const isVpa = (s) => { const m = /^([^@\s]+)@([^@\s]+)$/.exec(String(s || '')); return !!m && LOCAL_RE.test(m[1]) && HANDLE_RE.test(m[2]); };

/**
 * Read a spoken or typed UPI answer.
 * -> { vpa, phone? } on success (vpa '' when only a phone was given and UPI was not mentioned),
 *    or { error: 'upi' | 'phone' | 'handle' }.
 */
// Tamil has one letter for p and b, t and d, k and g; another script can blur them too. When a handle read from those
// scripts is not a known one, take the known handle it matches once voicing is ignored (okspi -> oksbi, ypl -> ybl).
const devoice = (h) => h.replace(/b/g, 'p').replace(/d/g, 't').replace(/g/g, 'k');
function repairHandle(handle, foreign) {
  if (!foreign || KNOWN_HANDLES.has(handle)) return handle;
  const hits = [...KNOWN_HANDLES].filter((k) => devoice(k) === devoice(handle));
  return hits.length === 1 ? hits[0] : handle;
}

export function parseUpi(text) {
  const foreign = /[\u0980-\u0D7F]/.test(String(text || ''));
  const toks = upiTokens(text);
  if (!toks.length) return { error: 'upi' };
  const at = toks.indexOf('@');
  if (at >= 0) {
    const local = localPart(toks.slice(0, at));
    const handle = repairHandle(handlePart(toks.slice(at + 1)), foreign);
    if (!local) return { error: 'upi' };
    if (!handle) return { error: 'handle' };
    const vpa = `${local}@${handle}`;
    if (!isVpa(vpa)) return { error: 'upi' };
    const phone = asPhone(local);
    return phone ? { vpa, phone } : { vpa };
  }
  const mentionsUpi = toks.some((t) => UPI_WORDS.has(key(t)));
  const runs = numberRuns(toks);
  const phone = runs.map((r) => asPhone(r.text) || asPhone(r.digitsOnly)).find(Boolean) || asPhone(runs.map((r) => r.text).join(''));
  // A handle said without "at": "9876543210 paytm", "ramesh oksbi".
  const content = toks.filter((t) => !LOCAL_STOP.has(key(t)));
  const lastTok = content[content.length - 1];
  const last = lastTok && !isDigits(lastTok) ? repairHandle(handlePart([lastTok]), foreign) : '';
  const handleAtEnd = KNOWN_HANDLES.has(last) && last !== 'upi';
  if (phone) {
    if (handleAtEnd) return { vpa: `${phone}@${last}`, phone };
    return { vpa: mentionsUpi ? `${phone}@upi` : '', phone };     // the number is the UPI ID only if they said so
  }
  if (runs.some((r) => r.text.length >= 6)) return { error: 'phone' };
  if (content.length >= 2 && handleAtEnd) {
    const local = localPart(content.slice(0, -1));
    const vpa = `${local}@${last}`;
    if (local && isVpa(vpa)) return { vpa };
  }
  return { error: 'upi' };
}

// ---- Answer ----------------------------------------------------------------------------------------------------

function withStep(profile, step, patch = {}, skipped = false) {
  const answered = [...new Set([...answeredOf(profile), step])];
  const next = { ...profile, ...patch, answered };
  if (skipped) next.skipped = [...new Set([...(profile.skipped || []), step])];
  if (nextStep(next) === 'done') next.onboarded = true;
  return next;
}

/** Reads one spoken/typed answer for step. ok=false means ask again; reply is spoken and shown. */
export function answer(profile = {}, step = 'done', text = '', lang = 'hi') {
  profile = profile || {};
  const said = String(text ?? '').trim();
  if (step === 'lang') {
    const L0 = pick(lang);
    if (!said) return { profile, ok: false, reply: R.empty[L0] };
    const L = langFromSpeech(said, L0);
    return { profile: withStep(profile, 'lang', { lang: L }), ok: true, reply: LANG_SET[L] };
  }
  const L = pick(profile.lang || lang);
  if (step === 'done') {
    const p = { ...profile, onboarded: true, answered: [...new Set([...answeredOf(profile), ...STEPS.slice(0, -1)])] };
    return { profile: p, ok: true, reply: summary(p, L) };
  }
  if (!STEPS.includes(step)) return { profile, ok: false, reply: '' };
  if (!said) return { profile, ok: false, reply: R.empty[L] };
  if (isSkip(said, step)) return { profile: withStep(profile, step, {}, true), ok: true, reply: (step === 'upi' ? R.skipUpi : R.skip)[L] };

  if (step === 'shop' || step === 'owner') {
    const found = extractNames(said, step);
    if (!found[step]) return { profile, ok: false, reply: (step === 'shop' ? R.badShop : R.badOwner)[L] };
    let p = withStep(profile, step, { [step]: found[step] });
    const replies = [step === 'shop' ? shopOk(found.shop, L) : ownerOk(found.owner, L)];
    const other = step === 'shop' ? 'owner' : 'shop';
    if (found[other] && !answeredOf(p).includes(other)) {
      p = withStep(p, other, { [other]: found[other] });
      replies.push(other === 'shop' ? shopOk(found.shop, L) : ownerOk(found.owner, L));
    }
    return { profile: p, ok: true, reply: replies.join(' ') };
  }

  // upi
  const r = parseUpi(said);
  if (r.error) return { profile, ok: false, reply: (r.error === 'phone' ? R.badPhone : r.error === 'handle' ? R.noHandle : R.badUpi)[L] };
  const patch = { vpa: r.vpa };
  if (r.phone) patch.phone = r.phone;
  return { profile: withStep(profile, 'upi', patch), ok: true, reply: r.vpa ? vpaOk(r.vpa, L) : phoneOk(r.phone, L) };
}

// ---- Voice first (v8, docs/CONTRACTS-v8.md "Onboarding") ---------------------------------------------------------
// The app asks by itself and listens by itself. The first answer is the shop's name, and its language picks the app's
// language; the language question comes only when that is unclear. At most three questions: shop, owner, and UPI or
// phone (optional, "later" by default). Each answer is read back in one line (answer().reply) on the way to the next
// question; "galat" redoes the one before, "baad mein" skips. The lines here are short: they are spoken.

/** The steps of the voice-first setup, in order. 'lang' is asked only when the first answer's language is unclear. */
export const VOICE_STEPS = ['shop', 'owner', 'upi'];
export const MAX_QUESTIONS = 3;

const VQ = {
  hello: {
    hi: 'नमस्ते, मैं बोलखाता हूँ।', mr: 'नमस्कार, मी बोलखाता.', en: 'Namaste, I am BolKhata.', bn: 'নমস্কার, আমি বোলখাতা।', te: 'నమస్కారం, నేను బోల్‌ఖాతా.',
    ta: 'வணக்கம், நான் போல்காதா.', gu: 'નમસ્તે, હું બોલખાતા છું.', kn: 'ನಮಸ್ಕಾರ, ನಾನು ಬೋಲ್‌ಖಾತಾ.', or: 'ନମସ୍କାର, ମୁଁ ବୋଲଖାତା।', ml: 'നമസ്കാരം, ഞാൻ ബോൽഖാതാ.',
    pa: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਮੈਂ ਬੋਲਖਾਤਾ ਹਾਂ।',
  },
  shop: {
    hi: 'आपकी दुकान का नाम क्या है?', mr: 'तुमच्या दुकानाचं नाव काय?', en: 'What is your shop called?', bn: 'আপনার দোকানের নাম কী?', te: 'మీ దుకాణం పేరు ఏమిటి?',
    ta: 'உங்கள் கடையின் பெயர் என்ன?', gu: 'તમારી દુકાનનું નામ શું છે?', kn: 'ನಿಮ್ಮ ಅಂಗಡಿಯ ಹೆಸರೇನು?', or: "ଆପଣଙ୍କ ଦୋକାନର ନାମ କ'ଣ?", ml: 'നിങ്ങളുടെ കടയുടെ പേര് എന്താണ്?',
    pa: 'ਤੁਹਾਡੀ ਦੁਕਾਨ ਦਾ ਨਾਮ ਕੀ ਹੈ?',
  },
  upi: {
    hi: 'पैसे लेने के लिए UPI आईडी या फ़ोन नंबर? अभी नहीं तो बोलिए, बाद में।', mr: 'पैसे घेण्यासाठी UPI आयडी किंवा फोन नंबर? आत्ता नको तर म्हणा, नंतर.',
    en: 'A UPI ID or phone number for payments? Or say later.', bn: 'টাকা নেওয়ার জন্য UPI আইডি বা ফোন নম্বর? না হলে বলুন, পরে।',
    te: 'డబ్బుల కోసం UPI ఐడీ లేదా ఫోన్ నంబర్? లేకపోతే, తర్వాత అనండి.', ta: 'பணம் பெற UPI ஐடி அல்லது போன் நம்பர்? இல்லையென்றால், பிறகு என்று சொல்லுங்கள்.',
    gu: 'પૈસા માટે UPI આઈડી કે ફોન નંબર? નહીં તો બોલો, પછી.', kn: 'ಹಣಕ್ಕಾಗಿ UPI ಐಡಿ ಅಥವಾ ಫೋನ್ ನಂಬರ್? ಇಲ್ಲದಿದ್ದರೆ, ಆಮೇಲೆ ಎನ್ನಿ.',
    or: 'ଟଙ୍କା ପାଇଁ UPI ଆଇଡି କିମ୍ବା ଫୋନ୍ ନମ୍ବର? ନହେଲେ କୁହନ୍ତୁ, ପରେ।', ml: 'പണത്തിന് UPI ഐഡി അല്ലെങ്കിൽ ഫോൺ നമ്പർ? ഇല്ലെങ്കിൽ, പിന്നെ എന്ന് പറയൂ.',
    pa: 'ਪੈਸਿਆਂ ਲਈ UPI ਆਈਡੀ ਜਾਂ ਫ਼ੋਨ ਨੰਬਰ? ਨਹੀਂ ਤਾਂ ਬੋਲੋ, ਬਾਅਦ ਵਿੱਚ।',
  },
  lang: {
    hi: 'किस भाषा में बात करें?', mr: 'कोणत्या भाषेत बोलूया?', en: 'Which language shall we talk in?', bn: 'কোন ভাষায় কথা বলব?', te: 'ఏ భాషలో మాట్లాడుకుందాం?',
    ta: 'எந்த மொழியில் பேசலாம்?', gu: 'કઈ ભાષામાં વાત કરીએ?', kn: 'ಯಾವ ಭಾಷೆಯಲ್ಲಿ ಮಾತಾಡೋಣ?', or: 'କେଉଁ ଭାଷାରେ କଥା ହେବା?', ml: 'ഏത് ഭാഷയിൽ സംസാരിക്കാം?',
    pa: 'ਕਿਹੜੀ ਭਾਸ਼ਾ ਵਿੱਚ ਗੱਲ ਕਰੀਏ?',
  },
  redo: {
    hi: 'ठीक है, फिर से।', mr: 'ठीक आहे, पुन्हा.', en: 'Okay, once more.', bn: 'ঠিক আছে, আবার।', te: 'సరే, మళ్ళీ.', ta: 'சரி, மீண்டும்.',
    gu: 'સારું, ફરીથી.', kn: 'ಸರಿ, ಮತ್ತೊಮ್ಮೆ.', or: 'ଠିକ୍ ଅଛି, ପୁଣି ଥରେ।', ml: 'ശരി, ഒന്നുകൂടി.', pa: 'ਠੀਕ ਹੈ, ਫਿਰ ਤੋਂ।',
  },
};

/**
 * The next voice-first question. profile.answered lists the steps done (or skipped); profile.asked counts the questions
 * already put; profile.needLang asks the language next. Returns { step, say, show, lang }: say is spoken (short), show
 * is written large. step 'done' when the setup is over (all answered, or MAX_QUESTIONS asked).
 */
export function voiceQuestion(profile = {}, lang = 'hi') {
  const done = answeredOf(profile), asked = profile.asked || 0;
  const L = pick(profile.lang || lang);
  const step = profile.needLang && !done.includes('lang') ? 'lang' : VOICE_STEPS.find((s) => !done.includes(s)) || 'done';
  if (step === 'done' || asked >= MAX_QUESTIONS) return { step: 'done', say: summary(profile, L), show: readyLine(profile, L), lang: L };
  if (step === 'lang') return { step, say: T(L, VQ.lang), show: T(L, VQ.lang), lang: L };
  const say = step === 'owner' ? T(L, Q.owner.say) : T(L, VQ[step]);
  return { step, say: asked === 0 && step === 'shop' ? `${T(L, VQ.hello)} ${say}` : say, show: T(L, Q[step].show), lang: L };
}
/** "Okay, once more." in lang: said before a question is asked again. */
export const redoLine = (lang) => T(lang, VQ.redo);

/**
 * The language of the first answer, and whether it is clear. A language named, a script of its own, a greeting, or
 * marker words decide it (sure); the AI listener's own detection decides it at 0.7 or more. Plain Devanagari or Latin
 * with nothing to tell keeps a close current language (Hindi or Marathi; Hindi or English) as sure; anything else is
 * unsure and the language question is asked.
 */
export function langGuess(text, { current = 'hi', aiLang = null, aiProb = null } = {}) {
  const cur = pick(current);
  if (isLang(aiLang) && (aiProb ?? 0) >= 0.7) return { lang: aiLang, sure: true };
  const said = String(text ?? '').trim();
  if (!said) return { lang: cur, sure: false };
  const toks = tokenize(said), ks = toks.map(key);
  for (const k of ks) for (const [l, names] of LANG_NAMES) if (names.has(k)) return { lang: l, sure: true };
  const script = scriptLang(said);
  if (script && script !== 'hi' && script !== 'en') return { lang: script, sure: true };
  const flat = ` ${ks.join(' ')} `;
  for (const [l, re] of GREETINGS) if (re.test(flat)) return { lang: l, sure: true };
  const count = (s) => ks.reduce((n, k) => n + (s.has(k) ? 1 : 0), 0);
  if (hasDevanagari(said)) {
    const mr = count(MR_WORDS), hi = count(HI_WORDS);
    if (mr !== hi) return { lang: mr > hi ? 'mr' : 'hi', sure: true };
    return ['hi', 'mr'].includes(cur) ? { lang: cur, sure: true } : { lang: 'hi', sure: false };
  }
  if (/[a-z]/i.test(said)) {
    const en = count(EN_WORDS), hi = count(HI_WORDS), mr = count(MR_WORDS);
    if (mr > hi && mr > en) return { lang: 'mr', sure: true };
    if (hi && hi >= en) return { lang: 'hi', sure: true };
    if (en) return { lang: 'en', sure: true };
    return ['hi', 'en', 'mr'].includes(cur) ? { lang: cur, sure: true } : { lang: 'en', sure: false };
  }
  return { lang: cur, sure: false };
}

/** The value an answered step holds, for the card under the question: { label: settings key, value } or null. */
export function heardValue(profile = {}, step = 'shop') {
  if (step === 'shop') return profile.shop ? { key: 'shop', value: profile.shop } : null;
  if (step === 'owner') return profile.owner ? { key: 'owner', value: profile.owner } : null;
  if (step === 'upi') return profile.vpa ? { key: 'upi', value: profile.vpa } : profile.phone ? { key: 'shopPhone', value: prettyPhone(profile.phone) } : null;
  if (step === 'lang') return profile.lang ? { key: 'language', value: profile.lang } : null;
  return null;
}
