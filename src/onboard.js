// Voice onboarding: the app asks for the business details by talking. Pure functions, no DOM.
//
// The profile is a plain object the caller keeps between turns:
//   { lang, shop, owner, vpa, phone, answered: ['lang', ...], skipped: [...], onboarded }
// shop / owner / vpa / phone / lang use the same keys as settings, so the caller can merge them in.
// A skipped step leaves its field out, so a merge keeps whatever was there before.
import { detectLang, tokenize } from './parser.js';
import { lookupNumberWord } from './numbers.js';
import { translit, hasDevanagari, devDigitsToAscii } from './translit.js';

export const STEPS = ['lang', 'shop', 'owner', 'upi', 'done'];

/** True until the owner has finished (or skipped through) onboarding. */
export function needsOnboarding(settings) { return !settings?.onboarded; }

const pick = (lang) => (lang === 'mr' || lang === 'en' ? lang : 'hi');
const T = (lang, o) => o[pick(lang)];
const answeredOf = (p) => (Array.isArray(p?.answered) ? p.answered : []);

/** The first step this profile has not answered or skipped yet. */
export function nextStep(profile = {}) {
  const done = answeredOf(profile);
  return STEPS.find((s) => s !== 'done' && !done.includes(s)) || 'done';
}

// ---- Lines -----------------------------------------------------------------------------------------------------

function summary(p, lang) {
  const { owner, shop } = p;
  if (owner && shop) return T(lang, {
    hi: `नमस्ते ${owner} जी, ${shop} तैयार है। स्क्रीन छूकर बोलिए।`,
    mr: `नमस्कार ${owner} जी, ${shop} तयार आहे. स्क्रीनला स्पर्श करून बोला.`,
    en: `Namaste ${owner} ji, ${shop} is ready. Touch the screen and speak.`,
  });
  if (shop) return T(lang, {
    hi: `नमस्ते, ${shop} तैयार है। स्क्रीन छूकर बोलिए।`,
    mr: `नमस्कार, ${shop} तयार आहे. स्क्रीनला स्पर्श करून बोला.`,
    en: `Namaste, ${shop} is ready. Touch the screen and speak.`,
  });
  if (owner) return T(lang, {
    hi: `नमस्ते ${owner} जी, आपका खाता तैयार है। स्क्रीन छूकर बोलिए।`,
    mr: `नमस्कार ${owner} जी, तुमची वही तयार आहे. स्क्रीनला स्पर्श करून बोला.`,
    en: `Namaste ${owner} ji, your book is ready. Touch the screen and speak.`,
  });
  return T(lang, {
    hi: 'आपका खाता तैयार है। स्क्रीन छूकर बोलिए।',
    mr: 'तुमची वही तयार आहे. स्क्रीनला स्पर्श करून बोला.',
    en: 'Your book is ready. Touch the screen and speak.',
  });
}

function readyLine(p, lang) {
  const name = p.shop;
  return name
    ? T(lang, { hi: `${name} तैयार है`, mr: `${name} तयार आहे`, en: `${name} is ready` })
    : T(lang, { hi: 'खाता तैयार है', mr: 'वही तयार आहे', en: 'Your book is ready' });
}

const Q = {
  lang: {
    say: {
      hi: 'नमस्ते। मैं बोलखाता हूँ, आपकी उधार की कॉपी। अपनी भाषा में कुछ भी बोलिए।',
      mr: 'नमस्कार. मी बोलखाता, तुमची उधारीची वही. तुमच्या भाषेत काहीही बोला.',
      en: 'Namaste. I am BolKhata, your credit book. Say anything in your own language.',
    },
    show: { hi: 'अपनी भाषा में कुछ भी बोलिए', mr: 'तुमच्या भाषेत काहीही बोला', en: 'Say anything in your language' },
  },
  shop: {
    say: {
      hi: 'आपकी दुकान का नाम क्या है? जैसे, श्री गणेश किराना।',
      mr: 'तुमच्या दुकानाचं नाव काय? उदाहरणार्थ, श्री गणेश किराणा.',
      en: 'What is your shop called? For example, Shree Ganesh Kirana.',
    },
    show: { hi: 'दुकान का नाम?', mr: 'दुकानाचं नाव?', en: 'Shop name?' },
  },
  owner: {
    say: { hi: 'और आपका नाम क्या है?', mr: 'आणि तुमचं नाव काय?', en: 'And what is your name?' },
    show: { hi: 'आपका नाम?', mr: 'तुमचं नाव?', en: 'Your name?' },
  },
  upi: {
    say: {
      hi: 'पैसे लेने के लिए अपनी UPI आईडी बोलिए, जैसे रमेश एट ओकेएसबीआई, या अपना फ़ोन नंबर। अभी नहीं तो बोलिए, बाद में।',
      mr: 'पैसे घेण्यासाठी तुमचा UPI आयडी सांगा, जसे रमेश ॲट ओकेएसबीआय, किंवा तुमचा फोन नंबर. आत्ता नको असेल तर म्हणा, नंतर.',
      en: 'For payments, say your UPI ID, like ramesh at oksbi, or your phone number. To do it later, say later.',
    },
    show: { hi: 'UPI आईडी या फ़ोन नंबर?', mr: 'UPI आयडी किंवा फोन नंबर?', en: 'UPI ID or phone number?' },
  },
};

/** The next question for this profile: say = spoken line, show = the big written line. */
export function question(profile = {}, lang = 'hi') {
  const step = nextStep(profile);
  const L = pick(step === 'lang' ? lang : profile.lang || lang);
  if (step === 'done') return { step, say: summary(profile, L), show: readyLine(profile, L), lang: L };
  let say = Q[step].say[L];
  if (step === 'owner' && profile.shop) say = T(L, { hi: `${profile.shop}। `, mr: `${profile.shop}. `, en: `${profile.shop}. ` }) + say;
  return { step, say, show: Q[step].show[L], lang: L };
}

const R = {
  empty: { hi: 'कुछ सुनाई नहीं दिया। फिर से बोलिए।', mr: 'काही ऐकू आलं नाही. पुन्हा बोला.', en: "I didn't hear anything. Please say it again." },
  skip: { hi: 'ठीक है, बाद में।', mr: 'ठीक आहे, नंतर.', en: 'Okay, later.' },
  skipUpi: { hi: 'ठीक है, UPI बाद में सेटिंग में डाल सकते हैं।', mr: 'ठीक आहे, UPI नंतर सेटिंगमध्ये टाकू शकता.', en: 'Okay, you can add UPI later in Settings.' },
  badShop: { hi: 'दुकान का नाम समझ नहीं आया। बस नाम बोलिए, जैसे श्री गणेश किराना।', mr: 'दुकानाचं नाव समजलं नाही. फक्त नाव सांगा, जसे श्री गणेश किराणा.', en: "I didn't get the shop's name. Just say the name, like Shree Ganesh Kirana." },
  badOwner: { hi: 'नाम समझ नहीं आया। बस अपना नाम बोलिए।', mr: 'नाव समजलं नाही. फक्त तुमचं नाव सांगा.', en: "I didn't get your name. Just say your name." },
  badUpi: { hi: 'UPI आईडी समझ नहीं आई। ऐसे बोलिए: रमेश एट ओकेएसबीआई, या दस अंकों का फ़ोन नंबर। छोड़ना हो तो बोलिए, बाद में।', mr: 'UPI आयडी समजला नाही. असे सांगा: रमेश ॲट ओकेएसबीआय, किंवा दहा अंकी फोन नंबर. नंतर करायचं असेल तर म्हणा, नंतर.', en: "I didn't get the UPI ID. Say it like ramesh at oksbi, or a ten digit phone number. Or say later." },
  badPhone: { hi: 'फ़ोन नंबर में दस अंक चाहिए। फिर से बोलिए।', mr: 'फोन नंबरमध्ये दहा अंक हवेत. पुन्हा सांगा.', en: 'A phone number needs ten digits. Please say it again.' },
  noHandle: { hi: 'एट के बाद वाला हिस्सा नहीं आया। पूरी आईडी फिर से बोलिए, जैसे रमेश एट वाईबीएल।', mr: 'ॲट नंतरचा भाग ऐकू आला नाही. पूर्ण आयडी पुन्हा सांगा, जसे रमेश ॲट वायबीएल.', en: 'I missed the part after "at". Say the whole ID again, like ramesh at ybl.' },
};
const LANG_SET = {
  hi: 'ठीक है, हम हिंदी में बात करेंगे।',
  mr: 'बरं, आपण मराठीत बोलूया.',
  en: "Okay, we'll talk in English.",
};
const shopOk = (name, L) => T(L, { hi: `ठीक है, ${name}।`, mr: `छान, ${name}.`, en: `Got it, ${name}.` });
const ownerOk = (name, L) => T(L, { hi: `नमस्ते ${name} जी।`, mr: `नमस्कार ${name} जी.`, en: `Namaste ${name} ji.` });
const prettyPhone = (p) => `${p.slice(0, 5)} ${p.slice(5)}`;
const vpaOk = (vpa, L) => T(L, { hi: `ठीक है, UPI आईडी ${vpa}।`, mr: `ठीक आहे, UPI आयडी ${vpa}.`, en: `Got it, UPI ID ${vpa}.` });
const phoneOk = (ph, L) => T(L, {
  hi: `ठीक है, फ़ोन नंबर ${prettyPhone(ph)}। UPI आईडी बाद में सेटिंग में डाल सकते हैं।`,
  mr: `ठीक आहे, फोन नंबर ${prettyPhone(ph)}. UPI आयडी नंतर सेटिंगमध्ये टाकू शकता.`,
  en: `Got it, phone ${prettyPhone(ph)}. You can add a UPI ID later in Settings.`,
});

// ---- Word sets -------------------------------------------------------------------------------------------------

// Comparison key: NFC, lower case, chandrabindu as anusvara, no nukta, no joiners, no dots or apostrophes.
const key = (w) => String(w).normalize('NFC').toLowerCase().replace(/\u0901/g, '\u0902').replace(/[\u093C\u200C\u200D]/g, '')
  .replace(/[.'’]/g, '');
const set = (s) => new Set(s.split(/\s+/).filter(Boolean).map(key));

const POSS = set(`मेरा मेरी मेरे हमारा हमारी हमारे अपना अपनी अपने माझा माझी माझे माझं माझ्या माझ आमचा आमची आमचे आमचं आमच्या
  mera meri mere hamara hamari hamare apna apni apne maza mazi maze maz majha majhi majhe mazha mazya majhya amcha amchi amche amchya
  my our mine`);
const PRON = set(`मैं मै हम मी आम्ही यह ये ही हे हा ते main mai hum mi amhi i im i'm we myself this it its it's yeh ye`);
const COPULA = set(`है हैं हूं हूँ हो था थी थे आहे आहेत आहोत hai hain hoon hun hu tha thi aahe ahe ahet is am are was be`);
const CASE = set(`का की के चा ची चे चं च्या ला ka ki ke cha chi che chya of s`);
const MARK = set(`नाम नाव नांव नेम naam nam naav naw name named called call कहते म्हणतात`);
const SHOPW = set(`दुकान दुकाना दुकानका दुकानकी दुकानाचं दुकानाचे दुकानाचा दुकानाची दुकानाच्या दुकानचं दुकानचे शॉप शॉपचं धंधा dukan dukaan dukkan dukanka dukaanka dukanacha dukanache dukancha shop shops business`);
const SOFT = set(`तो बस अच्छा हाँ हां जी-हाँ ठीक अरे वो वह जो कि तर बरं बर असं असे ऐसा ऐसे नमस्ते नमस्कार ok okay so well um umm uh er hmm ah oh yes yeah haan han accha acha achha toh bas arey arre namaste namaskar hello hi hey the a an like such`);
const OWNER_TAIL = set(`बोल रहा रही बोलतोय बोलतेय बोलते बोलतो बोलत बोलती speaking here talking`);
const HONOR = set(`जी जि साहब साहेब सर भाऊ ताई भैया भाई सेठ श्री श्रीमती सौ ji jee sahab saheb saab sir bhau tai bhaiya bhai seth shri shree sri smt mr mrs ms miss`);
const ARTICLE_AMBIG_SHOP = set(`main mai i`);   // "Main Road Stores": not a pronoun when it names a shop
const PERSON = set(`मैं मै मी हम आम्ही main mai i im i'm myself we hum amhi`);
const CONJ = set(`और aur and आणि ani तथा एवं , ।`);

const SKIP_STRONG = set(`skip later baad बाद नंतर nantar नहीं नही nahi nahin nai नाही no nope none नको nako pass छोड़ो छोड़िए छोडो chhodo chodo रहने rehne rahne not dont don't`);
const SKIP_AUX = set(`में mein me mai दो do दीजिए दीजिये बताऊंगा बताऊँगा बताऊंगी बताऊँगी बताता बताती बताना बताएंगे बताएँगे बताऊं bataunga batata bata batana batayenge
  देंगे देता देती देना सांगतो सांगते सांगेन सांगू सांगायचं सांगायचे करेंगे karenge करूंगा करूँगा करेन करू करा will tell you ill i'll add it now
  अभी abhi आता आत्ता मग फिर phir कभी बादमें baadmein पास have has got do थोड़ी देर please प्लीज़ प्लीज sorry चाहता चाहती चाहिए chahta chahiye want
  यार yaar`);
const TOPIC = {
  shop: set('दुकान नाम नाव shop name naam dukan dukaan'),
  owner: set('नाम नाव name naam'),
  upi: set('upi यूपीआई यूपीआय यूपीआइ आईडी आयडी id number नंबर phone फ़ोन फोन mobile मोबाइल मोबाईल'),
};

// ---- Names -----------------------------------------------------------------------------------------------------

// Split into words, keeping internal dots and ampersands ("S.K.", "A&B"); clause punctuation becomes its own token.
function words(text) {
  return String(text || '').normalize('NFC').replace(/[।॥,;!?]/g, (m) => ` ${m === '।' || m === '॥' ? '।' : ','} `)
    .replace(/["“”‘’()[\]{}]/g, ' ').split(/\s+/)
    .map((w) => (w === ',' || w === '।' ? w : w.replace(/^[^\p{L}\p{N}]+/u, '').replace(/[^\p{L}\p{M}\p{N}&]+$/u, (m) => (/\.\S*\./.test(w) ? '.' : ''))))
    .filter(Boolean);
}

function isShopWord(k) { return SHOPW.has(k) || /^दुकान/.test(k) || /^duk+aa?n/.test(k); }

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

const LANG_NAMES = [
  ['mr', set('\u092E\u0930\u093E\u0920\u0940 \u092E\u0930\u093E\u0920\u0940\u0924 \u092E\u0930\u093E\u0920\u0940\u092E\u0927\u094D\u092F\u0947 \u092E\u0930\u093E\u0920\u0940\u0924\u0942\u0928 marathi marathit')],
  ['hi', set('\u0939\u093F\u0902\u0926\u0940 \u0939\u093F\u0928\u094D\u0926\u0940 \u0939\u093F\u0902\u0926\u0940\u092E\u0927\u094D\u092F\u0947 hindi')],
  ['en', set('english \u0907\u0902\u0917\u094D\u0932\u093F\u0936 \u0907\u0902\u0917\u094D\u0930\u091C\u0940 \u0907\u0902\u0917\u094D\u0930\u091C\u0940\u0924 \u0905\u0902\u0917\u094D\u0930\u0947\u091C\u0940 \u0905\u0902\u0917\u094D\u0930\u0947\u091C\u093C\u0940 angrezi angreji inglish')],
];
const MR_WORDS = set(`मी माझं माझे माझा माझी माझ्या आहे आहेत नाव काय कसं कसे बोला हो नाही नको आम्ही तुम्ही आपण आणि पण झालं छान बरं मला तुमचं येते सांगा
  mi maza majha mazha maze majhe mazi aahe ahe nav naav mala kay kasa amhi tumhi aani pan chhan bara`);
const HI_WORDS = set(`मैं मेरा मेरी मेरे है हैं हूँ हूं नाम क्या हम आप और लेकिन अच्छा ठीक नमस्ते नहीं बोलिए जी
  main mera meri mere hai hain hoon hun naam kya aap aur lekin accha acha theek namaste nahin bhai`);
const EN_WORDS = set(`i am my name is hello hi the this speak okay good morning evening yes please want we can you it's i'm shop`);

const DRAVIDIAN = /[\u0B80-\u0D7F]/;                       // Tamil, Telugu, Kannada, Malayalam
const NORTH_OTHER = /[\u0980-\u0B7F\u0600-\u06FF]/;        // Bengali, Gurmukhi, Gujarati, Odia, Urdu

/** Which of the app's languages to use, from anything the person said. */
export function langFromSpeech(text, fallback = 'hi') {
  const toks = tokenize(text);
  const ks = toks.map(key);
  for (const k of ks) for (const [lang, names] of LANG_NAMES) if (names.has(k)) return lang;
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
  // Scripts the app does not speak yet: Hindi is the closer bridge in the north, English in the south.
  if (DRAVIDIAN.test(text)) return 'en';
  if (NORTH_OTHER.test(text)) return 'hi';
  return pick(fallback);
}

// ---- UPI -------------------------------------------------------------------------------------------------------

const AT_WORDS = set('at एट ऍट ॲट अॅट ऐट');
const DOT_WORDS = set('dot डॉट डोट point पॉइंट पॉईंट');
const US_WORDS = set('underscore अंडरस्कोर');
const DASH_WORDS = set('dash hyphen डैश हाइफ़न हायफन');
const UPI_WORDS = set('upi यूपीआई यूपीआय यूपीआइ युपीआई');
const LABEL_WORDS = set('id आईडी आयडी नंबर number no phone फ़ोन फोन mobile मोबाइल मोबाईल');
// Words that end the ID's local part when reading backwards from "at".
const LOCAL_STOP = new Set([...POSS, ...COPULA, ...PRON, ...SOFT, ...HONOR, ...UPI_WORDS, ...LABEL_WORDS, ...CASE,
  ...set('पर par pe वर var on please प्लीज प्लीज़ लिखो लिख likho likh लिहा liha और aur and आणि')]);
// Words that end the handle when reading forward from "at". Narrower: spelled letters ("i", "be", "ok") must pass.
const HANDLE_STOP = new Set([...COPULA, ...POSS, ...LABEL_WORDS, ...set(`please प्लीज प्लीज़ और aur and आणि लिखो likho लिख likh लिहा liha लिखिए
  कर karo करो करा लो lo पर par वर var sir सर thanks thank धन्यवाद शुक्रिया`)].filter((k) => !['i', 'be', 'no'].includes(k)));
const TAIL_HONOR = set('जी ji jee');

// Well-known handles, so "ok sbi", "वाई बी एल", "पेटीएम" come out right and a handle said without "at" is still found.
export const KNOWN_HANDLES = new Set(['ybl', 'ibl', 'axl', 'oksbi', 'okhdfcbank', 'okicici', 'okaxis', 'paytm', 'ptsbi', 'pthdfc', 'ptaxis', 'ptyes',
  'apl', 'yapl', 'rapl', 'upi', 'sbi', 'icici', 'hdfcbank', 'axisbank', 'kotak', 'jio', 'fbl', 'idfcbank', 'pnb', 'barodampay', 'boi',
  'cnrb', 'unionbank', 'indus', 'yesbank', 'airtel', 'freecharge', 'naviaxis', 'superyes', 'jupiteraxis', 'waaxis', 'wahdfcbank', 'wasbi', 'waicici']);

// Letter names as Indian speakers say them, in Devanagari, plus a few whole words that turn up in handles.
const DEV_PIECES = Object.entries({
  a: 'ए', b: 'बी', c: 'सी', d: 'डी', e: 'ई', f: 'एफ एफ़', g: 'जी', h: 'एच', i: 'आई आय आइ', j: 'जे', k: 'के', l: 'एल', m: 'एम',
  n: 'एन', o: 'ओ', p: 'पी', q: 'क्यू', r: 'आर', s: 'एस', t: 'टी', u: 'यू यु', v: 'वी', w: 'डब्ल्यू डबल्यू', x: 'एक्स', y: 'वाई वाय', z: 'जेड ज़ेड झेड',
  ok: 'ओके', bank: 'बैंक बँक', pay: 'पे', axis: 'एक्सिस ॲक्सिस', kotak: 'कोटक', paytm: 'पेटीएम', jio: 'जियो', yes: 'यस येस',
  airtel: 'एयरटेल', baroda: 'बड़ौदा बडोदा', union: 'यूनियन युनियन', indus: 'इंडस',
}).flatMap(([lat, devs]) => devs.split(' ').map((d) => [d.normalize('NFC'), lat])).sort((x, y) => y[0].length - x[0].length);

// Spoken letter names in Latin script, read only after "at".
const LATIN_LETTERS = Object.fromEntries(Object.entries({
  ok: 'okay okey', b: 'bee be', c: 'see sea', d: 'dee', f: 'ef eff', g: 'gee', h: 'aitch etch', i: 'eye', j: 'jay',
  k: 'kay', l: 'el ell', m: 'em', n: 'en', o: 'oh', p: 'pee pea', q: 'cue queue', r: 'aar', s: 'ess es', t: 'tee tea', u: 'you yu',
  v: 'vee', x: 'ex', y: 'why wy wai', z: 'zed zee',
}).flatMap(([lat, ws]) => ws.split(' ').map((w) => [w, lat])));

/** A Devanagari word made only of letter names -> Latin letters (ओकेएसबीआई -> oksbi); otherwise null. */
function segmentDev(word) {
  const w = word.normalize('NFC').replace(/[\u200C\u200D]/g, '');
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
  let s = devDigitsToAscii(String(text || '')).normalize('NFC').toLowerCase().replace(/[\u200C\u200D]/g, '');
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
export function parseUpi(text) {
  const toks = upiTokens(text);
  if (!toks.length) return { error: 'upi' };
  const at = toks.indexOf('@');
  if (at >= 0) {
    const local = localPart(toks.slice(0, at));
    const handle = handlePart(toks.slice(at + 1));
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
  const last = lastTok && !isDigits(lastTok) ? handlePart([lastTok]) : '';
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
