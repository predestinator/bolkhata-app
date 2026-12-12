// Picks a category and icon for an entry from its parsed items, then from words in the note.
import { looseKey } from './translit.js';
import { tokenize } from './parser.js';
import { ITEMS } from './lexicon.js';

// id, Lucide icon, colour, labels, item keys, extra keywords (any script)
export const CATEGORIES = [
  { id: 'staples', icon: 'wheat', color: '#b7791f', label: { en: 'Ration', hi: 'राशन', mr: 'किराणा' }, items: ['rice', 'atta', 'dal', 'besan', 'poha', 'sooji', 'maida', 'sugar', 'salt', 'jaggery'], words: ['ration', 'राशन', 'kirana', 'किराणा', 'anaj', 'अनाज', 'dhanya', 'धान्य', 'महिन्याचा'] },
  { id: 'spices', icon: 'flame', color: '#c2410c', label: { en: 'Spices', hi: 'मसाले', mr: 'मसाले' }, items: ['spices'], words: [] },
  { id: 'dairy', icon: 'milk', color: '#2563eb', label: { en: 'Dairy', hi: 'दूध-दही', mr: 'दूध-दही' }, items: ['milk', 'ghee', 'paneer', 'curd'], words: ['butter', 'makhan', 'मक्खन', 'लोणी'] },
  { id: 'eggs', icon: 'egg', color: '#a16207', label: { en: 'Eggs', hi: 'अंडे', mr: 'अंडी' }, items: ['eggs'], words: [] },
  { id: 'oil', icon: 'droplet', color: '#ca8a04', label: { en: 'Oil', hi: 'तेल', mr: 'तेल' }, items: ['oil'], words: [] },
  { id: 'veg', icon: 'carrot', color: '#16a34a', label: { en: 'Vegetables', hi: 'सब्ज़ी', mr: 'भाजी' }, items: ['vegetables', 'onion', 'potato'], words: [] },
  { id: 'fruit', icon: 'apple', color: '#dc2626', label: { en: 'Fruit', hi: 'फल', mr: 'फळे' }, items: ['fruits'], words: [] },
  { id: 'snacks', icon: 'cookie', color: '#9a3412', label: { en: 'Snacks', hi: 'नाश्ता', mr: 'खाऊ' }, items: ['biscuit', 'maggi', 'namkeen'], words: ['chocolate', 'चॉकलेट', 'toffee', 'टॉफी', 'goli'] },
  { id: 'drinks', icon: 'coffee', color: '#7c2d12', label: { en: 'Tea & drinks', hi: 'चाय-पेय', mr: 'चहा-पेय' }, items: ['tea', 'coffee', 'colddrink'], words: ['water', 'पानी', 'bisleri'] },
  { id: 'bakery', icon: 'croissant', color: '#b45309', label: { en: 'Bakery', hi: 'बेकरी', mr: 'बेकरी' }, items: ['bread'], words: ['cake', 'केक', 'rusk', 'टोस्ट', 'toast', 'khari'] },
  { id: 'home', icon: 'spray-can', color: '#0891b2', label: { en: 'Household', hi: 'घरेलू', mr: 'घरगुती' }, items: ['soap', 'detergent', 'matchbox'], words: ['phenyl', 'फिनाइल', 'jhadu', 'झाड़ू', 'झाडू', 'agarbatti', 'अगरबत्ती', 'candle', 'मोमबत्ती'] },
  { id: 'care', icon: 'sparkles', color: '#db2777', label: { en: 'Personal care', hi: 'साज-सफ़ाई', mr: 'सौंदर्य' }, items: ['toothpaste', 'shampoo'], words: ['cream', 'क्रीम', 'powder', 'पाउडर', 'razor', 'blade', 'ब्लेड', 'kangi', 'कंघी'] },
  { id: 'medicine', icon: 'pill', color: '#e11d48', label: { en: 'Medicine', hi: 'दवाई', mr: 'औषध' }, items: ['medicine'], words: ['doctor', 'डॉक्टर', 'bandage', 'पट्टी'] },
  { id: 'recharge', icon: 'smartphone', color: '#4f46e5', label: { en: 'Recharge', hi: 'रिचार्ज', mr: 'रिचार्ज' }, items: ['recharge'], words: ['jio', 'airtel', 'bsnl', 'data', 'डेटा', 'dth', 'talktime'] },
  { id: 'electric', icon: 'lightbulb', color: '#eab308', label: { en: 'Electrical', hi: 'बिजली सामान', mr: 'इलेक्ट्रिक' }, items: ['battery', 'bulb'], words: ['switch', 'स्विच', 'charger', 'चार्जर', 'torch', 'टॉर्च'] },
  { id: 'hardware', icon: 'hammer', color: '#57534e', label: { en: 'Hardware', hi: 'हार्डवेयर', mr: 'हार्डवेअर' }, items: ['cement'], words: ['screw', 'पेंच', 'lock', 'ताला', 'kulup', 'कुलूप', 'rope', 'रस्सी', 'दोरी'] },
  { id: 'stationery', icon: 'pencil', color: '#0d9488', label: { en: 'Stationery', hi: 'स्टेशनरी', mr: 'स्टेशनरी' }, items: ['stationery'], words: ['rubber', 'रबर', 'eraser', 'scale', 'स्केल'] },
  { id: 'tobacco', icon: 'cigarette', color: '#78716c', label: { en: 'Paan & bidi', hi: 'पान-बीड़ी', mr: 'पान-बिडी' }, items: ['tobacco'], words: [] },
  { id: 'fuel', icon: 'fuel', color: '#ea580c', label: { en: 'Fuel & gas', hi: 'ईंधन-गैस', mr: 'इंधन-गॅस' }, items: ['kerosene'], words: ['gas', 'गैस', 'गॅस', 'lpg', 'koyla', 'कोयला', 'लकडी', 'lakdi'] },
  { id: 'farm', icon: 'sprout', color: '#15803d', label: { en: 'Farm', hi: 'खेती', mr: 'शेती' }, items: ['fertilizer'], words: ['kheti', 'खेती', 'शेती', 'dawa', 'spray', 'स्प्रे', 'pesticide'] },
  { id: 'cash', icon: 'banknote', color: '#166534', label: { en: 'Cash', hi: 'नकद', mr: 'रोख' }, items: ['cash'], words: ['loan', 'लोन', 'karz', 'कर्ज', 'karj'] },
  // A restaurant order put on a customer's khata (the entry carries orderId). Icon: receipt, the bill.
  { id: 'meal', icon: 'receipt', color: '#b45309', label: { en: 'Food order', hi: 'खाना', mr: 'जेवण' }, items: [], words: [] },
  { id: 'payment', icon: 'hand-coins', color: '#15803d', label: { en: 'Payment', hi: 'जमा', mr: 'जमा' }, items: [], words: [] },
  { id: 'other', icon: 'shopping-basket', color: '#475569', label: { en: 'Other', hi: 'अन्य', mr: 'इतर' }, items: [], words: [] },
];
// Labels in the other eight languages, merged into each category's label. A language left out falls back to English.
const MORE_LABELS = {
  staples: { bn: 'মুদি', te: 'కిరాణా', ta: 'மளிகை', gu: 'કરિયાણું', kn: 'ದಿನಸಿ', or: 'ରାସନ', ml: 'പലചരക്ക്', pa: 'ਰਾਸ਼ਨ' },
  spices: { bn: 'মশলা', te: 'మసాలా', ta: 'மசாலா', gu: 'મસાલા', kn: 'ಮಸಾಲೆ', or: 'ମସଲା', ml: 'മസാല', pa: 'ਮਸਾਲੇ' },
  dairy: { bn: 'দুধ-দই', te: 'పాలు-పెరుగు', ta: 'பால்-தயிர்', gu: 'દૂધ-દહીં', kn: 'ಹಾಲು-ಮೊಸರು', or: 'କ୍ଷୀର-ଦହି', ml: 'പാൽ-തൈര്', pa: 'ਦੁੱਧ-ਦਹੀਂ' },
  eggs: { bn: 'ডিম', te: 'గుడ్లు', ta: 'முட்டை', gu: 'ઈંડાં', kn: 'ಮೊಟ್ಟೆ', or: 'ଅଣ୍ଡା', ml: 'മുട്ട', pa: 'ਆਂਡੇ' },
  oil: { bn: 'তেল', te: 'నూనె', ta: 'எண்ணெய்', gu: 'તેલ', kn: 'ಎಣ್ಣೆ', or: 'ତେଲ', ml: 'എണ്ണ', pa: 'ਤੇਲ' },
  veg: { bn: 'সবজি', te: 'కూరగాయలు', ta: 'காய்கறி', gu: 'શાકભાજી', kn: 'ತರಕಾರಿ', or: 'ପରିବା', ml: 'പച്ചക്കറി', pa: 'ਸਬਜ਼ੀ' },
  fruit: { bn: 'ফল', te: 'పండ్లు', ta: 'பழம்', gu: 'ફળ', kn: 'ಹಣ್ಣು', or: 'ଫଳ', ml: 'പഴം', pa: 'ਫਲ' },
  snacks: { bn: 'জলখাবার', te: 'చిరుతిండి', ta: 'தின்பண்டம்', gu: 'નાસ્તો', kn: 'ತಿಂಡಿ', or: 'ଜଳଖିଆ', ml: 'പലഹാരം', pa: 'ਨਮਕੀਨ-ਬਿਸਕੁਟ' },
  drinks: { bn: 'চা-পানীয়', te: 'టీ-పానీయాలు', ta: 'டீ-பானம்', gu: 'ચા-પીણાં', kn: 'ಚಹಾ-ಪಾನೀಯ', or: 'ଚା-ପାନୀୟ', ml: 'ചായ-പാനീയം', pa: 'ਚਾਹ-ਠੰਢਾ' },
  bakery: { bn: 'বেকারি', te: 'బేకరీ', ta: 'பேக்கரி', gu: 'બેકરી', kn: 'ಬೇಕರಿ', or: 'ବେକେରୀ', ml: 'ബേക്കറി', pa: 'ਬੇਕਰੀ' },
  home: { bn: 'ঘরের জিনিস', te: 'ఇంటి సామాను', ta: 'வீட்டுப் பொருள்', gu: 'ઘરવખરી', kn: 'ಮನೆ ಸಾಮಾನು', or: 'ଘର ଜିନିଷ', ml: 'വീട്ടുസാധനം', pa: 'ਘਰੇਲੂ' },
  care: { bn: 'সাজগোজ', te: 'సౌందర్య సామాను', ta: 'அழகுப் பொருள்', gu: 'સૌંદર્ય', kn: 'ಸೌಂದರ್ಯ', or: 'ପ୍ରସାଧନ', ml: 'സൗന്ദര്യം', pa: 'ਸਾਜ-ਸਫ਼ਾਈ' },
  medicine: { bn: 'ওষুধ', te: 'మందులు', ta: 'மருந்து', gu: 'દવા', kn: 'ಔಷಧ', or: 'ଔଷଧ', ml: 'മരുന്ന്', pa: 'ਦਵਾਈ' },
  recharge: { bn: 'রিচার্জ', te: 'రీఛార్జ్', ta: 'ரீசார்ஜ்', gu: 'રિચાર્જ', kn: 'ರೀಚಾರ್ಜ್', or: 'ରିଚାର୍ଜ', ml: 'റീചാർജ്', pa: 'ਰੀਚਾਰਜ' },
  electric: { bn: 'ইলেকট্রিক', te: 'ఎలక్ట్రికల్', ta: 'மின்சாதனம்', gu: 'ઇલેક્ટ્રિક', kn: 'ಎಲೆಕ್ಟ್ರಿಕಲ್', or: 'ଇଲେକ୍ଟ୍ରିକ', ml: 'ഇലക്ട്രിക്കൽ', pa: 'ਬਿਜਲੀ ਸਾਮਾਨ' },
  hardware: { bn: 'হার্ডওয়্যার', te: 'హార్డ్‌వేర్', ta: 'ஹார்ட்வேர்', gu: 'હાર્ડવેર', kn: 'ಹಾರ್ಡ್‌ವೇರ್', or: 'ହାର୍ଡୱେର', ml: 'ഹാർഡ്‌വെയർ', pa: 'ਹਾਰਡਵੇਅਰ' },
  stationery: { bn: 'স্টেশনারি', te: 'స్టేషనరీ', ta: 'எழுதுபொருள்', gu: 'સ્ટેશનરી', kn: 'ಸ್ಟೇಷನರಿ', or: 'ଷ୍ଟେସନାରୀ', ml: 'സ്റ്റേഷനറി', pa: 'ਸਟੇਸ਼ਨਰੀ' },
  tobacco: { bn: 'পান-বিড়ি', te: 'పాన్-బీడీ', ta: 'பான்-பீடி', gu: 'પાન-બીડી', kn: 'ಪಾನ್-ಬೀಡಿ', or: 'ପାନ-ବିଡ଼ି', ml: 'മുറുക്കാൻ-ബീഡി', pa: 'ਪਾਨ-ਬੀੜੀ' },
  fuel: { bn: 'জ্বালানি-গ্যাস', te: 'ఇంధనం-గ్యాస్', ta: 'எரிபொருள்-கேஸ்', gu: 'ઇંધણ-ગેસ', kn: 'ಇಂಧನ-ಗ್ಯಾಸ್', or: 'ଇନ୍ଧନ-ଗ୍ୟାସ', ml: 'ഇന്ധനം-ഗ്യാസ്', pa: 'ਬਾਲਣ-ਗੈਸ' },
  farm: { bn: 'চাষবাস', te: 'వ్యవసాయం', ta: 'விவசாயம்', gu: 'ખેતી', kn: 'ಕೃಷಿ', or: 'ଚାଷ', ml: 'കൃഷി', pa: 'ਖੇਤੀ' },
  cash: { bn: 'নগদ', te: 'నగదు', ta: 'ரொக்கம்', gu: 'રોકડ', kn: 'ನಗದು', or: 'ନଗଦ', ml: 'രൊക്കം', pa: 'ਨਕਦ' },
  meal: { bn: 'খাবার', te: 'భోజనం', ta: 'உணவு', gu: 'ભોજન', kn: 'ಊಟ', or: 'ଖାଦ୍ୟ', ml: 'ഭക്ഷണം', pa: 'ਖਾਣਾ' },
  payment: { bn: 'জমা', te: 'జమ', ta: 'வரவு', gu: 'જમા', kn: 'ಜಮಾ', or: 'ଜମା', ml: 'വരവ്', pa: 'ਜਮ੍ਹਾ' },
  other: { bn: 'অন্যান্য', te: 'ఇతర', ta: 'மற்றவை', gu: 'અન્ય', kn: 'ಇತರೆ', or: 'ଅନ୍ୟ', ml: 'മറ്റുള്ളവ', pa: 'ਹੋਰ' },
};
for (const c of CATEGORIES) Object.assign(c.label, MORE_LABELS[c.id] || {});
export const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
const ITEM_CAT = new Map();
const WORD_CAT = new Map();
for (const c of CATEGORIES) {
  c.items.forEach((k) => { ITEM_CAT.set(k, c.id); (ITEMS[k]?.w || []).forEach((w) => WORD_CAT.set(looseKey(w), c.id)); });
  c.words.forEach((w) => WORD_CAT.set(looseKey(w), c.id));
}
// Parsed items count double. Ties go to the first match.
export function categorize(entry = {}) {
  if (entry.orderId && entry.type !== 'payment') return 'meal';
  const votes = new Map();
  const vote = (id, w = 1) => id && votes.set(id, (votes.get(id) || 0) + w);
  for (const it of entry.items || []) vote(ITEM_CAT.get(it.key), 2);
  for (const t of tokenize(`${entry.note || ''} ${votes.size ? '' : entry.raw || ''}`)) vote(WORD_CAT.get(looseKey(t)));
  if (votes.size) return [...votes.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return entry.type === 'payment' ? 'payment' : 'other';
}
export const catLabel = (id, lang = 'en') => (CAT[id] || CAT.other).label[lang] || (CAT[id] || CAT.other).label.en;
