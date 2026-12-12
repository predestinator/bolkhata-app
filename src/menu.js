// Restaurant menus: the demo menu, spoken orders and suggestions for vague asks. Pure, no DOM; runs in JavaScriptCore.
//
//   parseOrder('do masala dosa aur ek filter coffee', DEMO_MENU)
//     -> { lines: [{ itemId: 'dosa_masala', qty: 2 }, { itemId: 'filter_coffee', qty: 1 }], vague: [], done: false, table: null }
//   suggestFromMenu('kuch meetha', DEMO_MENU)  -> ['gulab_jamun', 'rasmalai', 'kheer', 'ice_cream', 'lassi']
//
// An item is found by any of its names (one per language) or aliases, in any script, as a phrase ("mysore masala dosa"
// beats "masala dosa" beats "dosa"). Plural and oblique forms (samose, रोटियां, దోశలు, தோசையும்) and small misspellings
// (biriyani, panir tika) still match. A word that belongs to several items but completes none ("biryani", "paneer")
// is a vague want, answered with those items.
import { tokenize, nativeStem } from './parser.js';
import { looseKey, nameKey, indicScript, hasDevanagari, similarity } from './translit.js';
import { lookupNumberWord, combine, softNumber } from './numbers.js';
import * as L from './lexicon.js';

export const COURSES = ['starter', 'main', 'bread', 'rice', 'dessert', 'drink', 'snack'];

const N = (en, hi, mr, bn, ta, te, gu, kn, or, ml, pa) => ({ en, hi, mr, bn, ta, te, gu, kn, or, ml, pa });
const M = (id, price, course, tags, name, aliases) => ({ id, name, aliases, price, course, tags });

// A mid-range Indian restaurant: south Indian tiffin, north Indian mains, breads, rice, sweets and drinks. Prices in ₹.
export const DEMO_MENU = [
  M('idli', 40, 'snack', ['veg', 'light', 'hot', 'south', 'breakfast'],
    N('Idli', 'इडली', 'इडली', 'ইডলি', 'இட்லி', 'ఇడ్లీ', 'ઇડલી', 'ಇಡ್ಲಿ', 'ଇଡ଼ଲି', 'ഇഡ്ഡലി', 'ਇਡਲੀ'),
    ['idly', 'idlee', 'iddli', 'idali', 'idli sambar', 'इडली सांबर', 'इडलियां', 'ఇడ్లి', 'ইডলী', 'ଇଡଲି', 'ഇഡലി']),
  M('medu_vada', 50, 'snack', ['veg', 'fried', 'hot', 'south', 'breakfast'],
    N('Medu Vada', 'मेदू वड़ा', 'मेदू वडा', 'মেদু বড়া', 'மெது வடை', 'మెదు వడ', 'મેંદુ વડા', 'ಉದ್ದಿನ ವಡೆ', 'ମେଦୁ ବଡ଼ା', 'ഉഴുന്നുവട', 'ਮੇਦੂ ਵੜਾ'),
    ['vada', 'wada', 'vadai', 'vade', 'medu wada', 'vada sambar', 'uddina vade', 'ulundu vadai', 'वड़ा', 'वडा', 'वड़े', 'वडे', 'वडा सांबर',
      'உளுந்து வடை', 'வடை', 'వడ', 'వడలు', 'ಮೆದು ವಡೆ', 'ವಡೆ', 'ഉഴുന്ന് വട', 'വട', 'বড়া', 'ବଡ଼ା', 'ਵੜਾ', 'ਵੜੇ', 'વડા']),
  M('dosa_plain', 60, 'snack', ['veg', 'light', 'hot', 'south', 'breakfast'],
    N('Plain Dosa', 'सादा डोसा', 'साधा डोसा', 'প্লেন দোসা', 'சாதா தோசை', 'సాదా దోశ', 'સાદા ઢોસા', 'ಸಾದಾ ದೋಸೆ', 'ସାଦା ଦୋସା', 'പ്ലെയിൻ ദോശ', 'ਸਾਦਾ ਡੋਸਾ'),
    ['dosa', 'dosai', 'dose', 'dhosa', 'thosai', 'sada dosa', 'saada dosa', 'plain dose', 'डोसा', 'दोसा', 'डोसे', 'தோசை', 'దోశ', 'దోసె', 'ದೋಸೆ',
      'ദോശ', 'দোসা', 'ধোসা', 'ঢোসা', 'ઢોસા', 'ડોસા', 'ଦୋସା', 'ਡੋਸਾ', 'ਦੋਸਾ']),
  M('dosa_masala', 80, 'snack', ['veg', 'hot', 'south', 'potato', 'breakfast'],
    N('Masala Dosa', 'मसाला डोसा', 'मसाला डोसा', 'মশলা দোসা', 'மசாலா தோசை', 'మసాలా దోశ', 'મસાલા ઢોસા', 'ಮಸಾಲೆ ದೋಸೆ', 'ମସଲା ଦୋସା', 'മസാല ദോശ', 'ਮਸਾਲਾ ਡੋਸਾ'),
    ['masala dose', 'masaala dosa', 'masal dosa', 'masala dosai', 'masale dose', 'मसाला दोसा', 'মসলা দোসা', 'মাসালা দোসা', 'మసాల దోశ', 'ಮಸಾಲ ದೋಸೆ',
      'મસાલા ડોસા', 'ମସାଲା ଦୋସା', 'ਮਸਾਲਾ ਦੋਸਾ']),
  M('dosa_mysore', 95, 'snack', ['veg', 'spicy', 'hot', 'south', 'potato'],
    N('Mysore Masala Dosa', 'मैसूर मसाला डोसा', 'म्हैसूर मसाला डोसा', 'মাইসোর মশলা দোসা', 'மைசூர் மசாலா தோசை', 'మైసూర్ మసాలా దోశ', 'મૈસુર મસાલા ઢોસા',
      'ಮೈಸೂರು ಮಸಾಲೆ ದೋಸೆ', 'ମହୀଶୂର ମସଲା ଦୋସା', 'മൈസൂർ മസാല ദോശ', 'ਮੈਸੂਰ ਮਸਾਲਾ ਡੋਸਾ'),
    ['mysore dosa', 'mysore masala', 'maisur dosa', 'mysore dose', 'मैसूर डोसा', 'மைசூர் தோசை', 'మైసూర్ దోశ', 'ಮೈಸೂರು ದೋಸೆ', 'മൈസൂർ ദോശ', 'মাইসোর দোসা']),
  M('uttapam', 80, 'snack', ['veg', 'hot', 'south', 'breakfast'],
    N('Onion Uttapam', 'प्याज़ उत्तपम', 'कांदा उत्तपा', 'পেঁয়াজ উত্তাপম', 'வெங்காய ஊத்தப்பம்', 'ఉల్లి ఊతప్పం', 'ડુંગળી ઉત્તપમ', 'ಈರುಳ್ಳಿ ಉತ್ತಪ್ಪ', 'ପିଆଜ ଉତ୍ତପମ',
      'ഉള്ളി ഊത്തപ്പം', 'ਪਿਆਜ਼ ਉੱਤਪਮ'),
    ['uttapam', 'uthappam', 'uttappam', 'oothappam', 'uttapa', 'utappa', 'uttappa', 'onion uthappam', 'उत्तपम', 'उत्तपा', 'उतप्पा', 'ஊத்தப்பம்', 'ఊతప్పం',
      'ఉత్తప్పం', 'ಉತ್ತಪ್ಪ', 'ഊത്തപ്പം', 'উত্তাপম', 'ઉત્તપમ', 'ଉତ୍ତପମ', 'ਉੱਤਪਮ']),
  M('upma', 45, 'snack', ['veg', 'light', 'hot', 'south', 'breakfast'],
    N('Upma', 'उपमा', 'उपीट', 'উপমা', 'உப்புமா', 'ఉప్మా', 'ઉપમા', 'ಉಪ್ಪಿಟ್ಟು', 'ଉପମା', 'ഉപ്പുമാവ്', 'ਉਪਮਾ'),
    ['uppuma', 'uppittu', 'upama', 'uppit', 'upit', 'rava upma', 'उप्पीट', 'ಉಪ್ಮಾ', 'ഉപ്മാവ്', 'ఉప్పుమా']),
  M('poha', 40, 'snack', ['veg', 'light', 'hot', 'breakfast'],
    N('Poha', 'पोहा', 'पोहे', 'চিঁড়ে পোহা', 'அவல் உப்புமா', 'అటుకుల ఉప్మా', 'પૌંઆ', 'ಅವಲಕ್ಕಿ', 'ଚୁଡ଼ା', 'അവൽ', 'ਪੋਹਾ'),
    ['pohe', 'pohaa', 'kanda poha', 'kande pohe', 'batata poha', 'aval', 'avalakki', 'pauva', 'कांदा पोहे', 'পোহা', 'போஹா', 'అటుకులు', 'పోహా', 'પોહા',
      'બટાકા પૌંઆ', 'ಪೋಹಾ', 'ପୋହା', 'പോഹ']),
  M('samosa', 20, 'snack', ['veg', 'fried', 'spicy', 'hot', 'potato'],
    N('Samosa', 'समोसा', 'सामोसा', 'শিঙাড়া', 'சமோசா', 'సమోసా', 'સમોસા', 'ಸಮೋಸ', 'ସିଙ୍ଗଡ଼ା', 'സമൂസ', 'ਸਮੋਸਾ'),
    ['samose', 'samoosa', 'somosa', 'singara', 'shingara', 'singhara', 'समोसे', 'सामोसे', 'সামোসা', 'সিঙ্গারা', 'ସମୋସା', 'ಸಮೋಸಾ', 'സമോസ', 'ਸਮੋਸੇ']),
  M('vada_pav', 25, 'snack', ['veg', 'fried', 'spicy', 'hot', 'potato'],
    N('Vada Pav', 'वड़ा पाव', 'वडा पाव', 'বড়া পাও', 'வடா பாவ்', 'వడా పావ్', 'વડાપાંઉ', 'ವಡಾ ಪಾವ್', 'ବଡ଼ା ପାଓ', 'വട പാവ്', 'ਵੜਾ ਪਾਵ'),
    ['vadapav', 'wada pav', 'wadapav', 'vada pao', 'वडापाव', 'वड़ापाव', 'વડા પાંઉ', 'વડાપાવ']),
  M('pakora', 60, 'snack', ['veg', 'fried', 'spicy', 'hot'],
    N('Onion Pakora', 'प्याज़ पकोड़ा', 'कांदा भजी', 'পেঁয়াজি', 'வெங்காய பக்கோடா', 'ఉల్లిపాయ పకోడీ', 'કાંદા ભજીયા', 'ಈರುಳ್ಳಿ ಪಕೋಡ', 'ପିଆଜି', 'ഉള്ളിവട', 'ਪਿਆਜ਼ ਪਕੌੜੇ'),
    ['pakora', 'pakoda', 'pakode', 'pakore', 'pakodi', 'bhajiya', 'bhajji', 'kanda bhaji', 'onion bhaji', 'pyaz pakoda', 'पकोड़ा', 'पकोड़े', 'पकौड़े', 'भजी',
      'भजिया', 'பக்கோடா', 'பஜ்ஜி', 'పకోడీ', 'పకోడి', 'ಪಕೋಡ', 'ಬಜ್ಜಿ', 'പക്കോട', 'পকোড়া', 'ପକୋଡ଼ି', 'ਪਕੌੜੇ', 'ਪਕੌੜਾ', 'ભજીયા', 'પકોડા']),
  M('paneer_tikka', 220, 'starter', ['veg', 'paneer', 'spicy', 'tandoor', 'north'],
    N('Paneer Tikka', 'पनीर टिक्का', 'पनीर टिक्का', 'পনির টিক্কা', 'பனீர் டிக்கா', 'పనీర్ టిక్కా', 'પનીર ટિક્કા', 'ಪನೀರ್ ಟಿಕ್ಕಾ', 'ପନିର ଟିକ୍କା', 'പനീർ ടിക്ക', 'ਪਨੀਰ ਟਿੱਕਾ'),
    ['panir tikka', 'paneer tika', 'paner tikka']),
  M('chicken_tikka', 260, 'starter', ['nonveg', 'chicken', 'spicy', 'tandoor', 'north'],
    N('Chicken Tikka', 'चिकन टिक्का', 'चिकन टिक्का', 'চিকেন টিক্কা', 'சிக்கன் டிக்கா', 'చికెన్ టిక్కా', 'ચિકન ટિક્કા', 'ಚಿಕನ್ ಟಿಕ್ಕಾ', 'ଚିକେନ ଟିକ୍କା', 'ചിക്കൻ ടിക്ക', 'ਚਿਕਨ ਟਿੱਕਾ'),
    ['chiken tikka', 'chicken tika', 'murgh tikka', 'मुर्ग टिक्का']),
  M('pav_bhaji', 110, 'main', ['veg', 'spicy', 'hot', 'butter'],
    N('Pav Bhaji', 'पाव भाजी', 'पावभाजी', 'পাও ভাজি', 'பாவ் பாஜி', 'పావ్ భాజీ', 'પાંઉભાજી', 'ಪಾವ್ ಭಾಜಿ', 'ପାଓ ଭାଜି', 'പാവ് ബാജി', 'ਪਾਵ ਭਾਜੀ'),
    ['pao bhaji', 'pavbhaji', 'paav bhaji', 'pav baji', 'પાઉં ભાજી', 'પાવભાજી']),
  M('chole_bhature', 120, 'main', ['veg', 'fried', 'spicy', 'hot', 'north'],
    N('Chole Bhature', 'छोले भटूरे', 'छोले भटुरे', 'ছোলে ভাটুরে', 'சோலே பட்டூரே', 'చోలే భటూరే', 'છોલે ભટુરે', 'ಚೋಲೆ ಭಟೂರೆ', 'ଛୋଲେ ଭଟୁରେ', 'ചോലെ ബട്ടൂര', 'ਛੋਲੇ ਭਟੂਰੇ'),
    ['chhole bhature', 'chole bhatura', 'chola bhatura', 'chole', 'chhole', 'bhature', 'bhatura', 'छोले', 'भटूरे', 'ਛੋਲੇ', 'ਭਟੂਰੇ']),
  M('dal_makhani', 180, 'main', ['veg', 'dal', 'rich', 'butter', 'north'],
    N('Dal Makhani', 'दाल मखनी', 'दाल मखनी', 'ডাল মাখানি', 'தால் மக்கனி', 'దాల్ మఖనీ', 'દાલ મખની', 'ದಾಲ್ ಮಖನಿ', 'ଡାଲି ମଖନି', 'ദാൽ മഖനി', 'ਦਾਲ ਮਖਣੀ'),
    ['daal makhani', 'dal makhni', 'dal makhanwala', 'makhani dal', 'kaali dal', 'काली दाल', 'दाल मक्खनी', 'ਦਾਲ ਮੱਖਣੀ']),
  M('dal_tadka', 150, 'main', ['veg', 'dal', 'light'],
    N('Dal Tadka', 'दाल तड़का', 'डाळ तडका', 'ডাল তড়কা', 'தால் தட்கா', 'దాల్ తడ్కా', 'દાળ તડકા', 'ದಾಲ್ ತಡ್ಕಾ', 'ଡାଲି ତଡ଼କା', 'ദാൽ തഡ്ക', 'ਦਾਲ ਤੜਕਾ'),
    ['dal', 'daal', 'daal tadka', 'dal tarka', 'dal fry', 'daal fry', 'yellow dal', 'दाल', 'दाल फ्राई', 'डाळ', 'ডাল', 'தால்', 'பருப்பு', 'దాల్', 'పప్పు',
      'દાળ', 'ದಾಲ್', 'ଡାଲି', 'ദാൽ', 'പരിപ്പ്', 'ਦਾਲ']),
  M('paneer_butter_masala', 230, 'main', ['veg', 'paneer', 'rich', 'butter', 'mild', 'north'],
    N('Paneer Butter Masala', 'पनीर बटर मसाला', 'पनीर बटर मसाला', 'পনির বাটার মশলা', 'பனீர் பட்டர் மசாலா', 'పనీర్ బటర్ మసాలా', 'પનીર બટર મસાલા',
      'ಪನೀರ್ ಬಟರ್ ಮಸಾಲಾ', 'ପନିର ବଟର ମସଲା', 'പനീർ ബട്ടർ മസാല', 'ਪਨੀਰ ਬਟਰ ਮਸਾਲਾ'),
    ['paneer makhani', 'paneer makhanwala', 'butter paneer', 'panir butter masala', 'shahi paneer', 'पनीर मखनी', 'शाही पनीर']),
  M('palak_paneer', 210, 'main', ['veg', 'paneer', 'light', 'north'],
    N('Palak Paneer', 'पालक पनीर', 'पालक पनीर', 'পালক পনির', 'பாலக் பனீர்', 'పాలక్ పనీర్', 'પાલક પનીર', 'ಪಾಲಕ್ ಪನೀರ್', 'ପାଳଙ୍ଗ ପନିର', 'പാലക് പനീർ', 'ਪਾਲਕ ਪਨੀਰ'),
    ['palak panir', 'saag paneer', 'spinach paneer']),
  M('kadai_paneer', 230, 'main', ['veg', 'paneer', 'spicy', 'north'],
    N('Kadai Paneer', 'कड़ाही पनीर', 'कढई पनीर', 'কড়াই পনির', 'கடாய் பனீர்', 'కడాయ్ పనీర్', 'કડાઈ પનીર', 'ಕಡಾಯಿ ಪನೀರ್', 'କଡ଼େଇ ପନିର', 'കടായ് പനീർ', 'ਕੜਾਹੀ ਪਨੀਰ'),
    ['karahi paneer', 'kadhai paneer', 'kadai panir', 'कढ़ाई पनीर', 'कड़ाई पनीर']),
  M('veg_thali', 180, 'main', ['veg', 'meal', 'hot'],
    N('Veg Thali', 'वेज थाली', 'शाकाहारी थाळी', 'নিরামিষ থালি', 'சைவ சாப்பாடு', 'వెజ్ మీల్స్', 'વેજ થાળી', 'ಸಸ್ಯಾಹಾರಿ ಊಟ', 'ଶାକାହାରୀ ଥାଳି', 'വെജ് ഊണ്', 'ਵੈਜ ਥਾਲੀ'),
    ['thali', 'veg thaali', 'meals', 'veg meals', 'south indian meals', 'full meals', 'थाली', 'थाळी', 'मील्स', 'சாப்பாடு', 'மீல்ஸ்', 'మీల్స్', 'భోజనం',
      'ಮೀಲ್ಸ್', 'ಊಟ', 'ഊണ്', 'മീൽസ്', 'থালি', 'থালা', 'થાળી', 'ଥାଳି', 'ਥਾਲੀ']),
  M('butter_chicken', 280, 'main', ['nonveg', 'chicken', 'rich', 'butter', 'mild', 'north'],
    N('Butter Chicken', 'बटर चिकन', 'बटर चिकन', 'বাটার চিকেন', 'பட்டர் சிக்கன்', 'బటర్ చికెన్', 'બટર ચિકન', 'ಬಟರ್ ಚಿಕನ್', 'ବଟର ଚିକେନ', 'ബട്ടർ ചിക്കൻ', 'ਬਟਰ ਚਿਕਨ'),
    ['murgh makhani', 'chicken makhani', 'butter chiken', 'मुर्ग मखनी', 'ਮੁਰਗ ਮਖਣੀ']),
  M('chicken_curry', 250, 'main', ['nonveg', 'chicken', 'spicy', 'hot'],
    N('Chicken Curry', 'चिकन करी', 'चिकन रस्सा', 'মুরগির ঝোল', 'சிக்கன் குழம்பு', 'చికెన్ కూర', 'ચિકન કરી', 'ಚಿಕನ್ ಸಾರು', 'ଚିକେନ ତରକାରୀ', 'ചിക്കൻ കറി', 'ਚਿਕਨ ਕਰੀ'),
    ['chicken masala', 'murgh curry', 'chiken curry', 'chicken kari', 'चिकन मसाला', 'চিকেন কারি', 'சிக்கன் கறி', 'చికెన్ కర్రీ', 'ಚಿಕನ್ ಕರಿ', 'ଚିକେନ କରି']),
  M('biryani_veg', 200, 'rice', ['veg', 'spicy', 'rice', 'hot'],
    N('Veg Biryani', 'वेज बिरयानी', 'व्हेज बिर्याणी', 'ভেজ বিরিয়ানি', 'வெஜ் பிரியாணி', 'వెజ్ బిర్యానీ', 'વેજ બિરયાની', 'ವೆಜ್ ಬಿರಿಯಾನಿ', 'ଭେଜ ବିରିୟାନି', 'വെജ് ബിരിയാണി', 'ਵੈਜ ਬਿਰਯਾਨੀ'),
    ['veg biriyani', 'veg biriani', 'veg briyani', 'vegetable biryani', 'subz biryani', 'sabzi biryani', 'वेज बिरियानी', 'शाकाहारी बिरयानी']),
  M('biryani_chicken', 260, 'rice', ['nonveg', 'chicken', 'spicy', 'rice', 'hot'],
    N('Chicken Biryani', 'चिकन बिरयानी', 'चिकन बिर्याणी', 'চিকেন বিরিয়ানি', 'சிக்கன் பிரியாணி', 'చికెన్ బిర్యానీ', 'ચિકન બિરયાની', 'ಚಿಕನ್ ಬಿರಿಯಾನಿ', 'ଚିକେନ ବିରିୟାନି',
      'ചിക്കൻ ബിരിയാണി', 'ਚਿਕਨ ਬਿਰਯਾਨੀ'),
    ['chicken biriyani', 'chicken biriani', 'chicken briyani', 'murgh biryani', 'चिकन बिरियानी', 'मुर्ग बिरयानी']),
  M('jeera_rice', 130, 'rice', ['veg', 'rice', 'light'],
    N('Jeera Rice', 'जीरा राइस', 'जिरा राईस', 'জিরা রাইস', 'ஜீரா ரைஸ்', 'జీరా రైస్', 'જીરા રાઈસ', 'ಜೀರಾ ರೈಸ್', 'ଜିରା ରାଇସ', 'ജീര റൈസ്', 'ਜੀਰਾ ਰਾਈਸ'),
    ['jira rice', 'zeera rice', 'jeera chawal', 'jeera', 'जीरा चावल', 'जीरा']),
  M('steamed_rice', 90, 'rice', ['veg', 'rice', 'light'],
    N('Steamed Rice', 'सादा चावल', 'साधा भात', 'ভাত', 'சாதம்', 'అన్నం', 'ભાત', 'ಅನ್ನ', 'ଭାତ', 'ചോറ്', 'ਚੌਲ'),
    ['rice', 'plain rice', 'white rice', 'chawal', 'chaval', 'sada chawal', 'bhaat', 'bhat', 'चावल', 'भात', 'राइस', 'சோறு', 'రైస్', 'ರೈಸ್', 'റൈസ്', 'ਚਾਵਲ', 'ରାଇସ']),
  M('curd_rice', 100, 'rice', ['veg', 'rice', 'curd', 'light', 'cold', 'south'],
    N('Curd Rice', 'दही चावल', 'दही भात', 'দই ভাত', 'தயிர் சாதம்', 'పెరుగు అన్నం', 'દહીં ભાત', 'ಮೊಸರನ್ನ', 'ଦହି ଭାତ', 'തൈര് സാദം', 'ਦਹੀਂ ਚੌਲ'),
    ['dahi chawal', 'dahi rice', 'thayir sadam', 'thayir saadam', 'mosaranna', 'perugu annam', 'தயிர் சோறு', 'కర్డ్ రైస్', 'ಕರ್ಡ್ ರೈಸ್', 'തൈര് ചോറ്']),
  M('tandoori_roti', 20, 'bread', ['veg', 'bread', 'tandoor'],
    N('Tandoori Roti', 'तंदूरी रोटी', 'तंदूरी रोटी', 'তন্দুরি রুটি', 'தந்தூரி ரொட்டி', 'తందూరీ రోటీ', 'તંદૂરી રોટી', 'ತಂದೂರಿ ರೊಟ್ಟಿ', 'ତନ୍ଦୁରୀ ରୋଟି', 'തന്തൂരി റൊട്ടി', 'ਤੰਦੂਰੀ ਰੋਟੀ'),
    ['roti', 'tanduri roti', 'tandoor roti', 'रोटी', 'रोटियां', 'ਰੋਟੀ', 'ਰੋਟੀਆਂ', 'রুটি', 'ரொட்டி', 'రోటీ', 'రొట్టె', 'ರೊಟ್ಟಿ', 'റൊട്ടി', 'રોટી', 'ରୋଟି']),
  M('chapati', 15, 'bread', ['veg', 'bread', 'light'],
    N('Chapati', 'चपाती', 'चपाती', 'চাপাটি', 'சப்பாத்தி', 'చపాతీ', 'ચપાટી', 'ಚಪಾತಿ', 'ଚପାତି', 'ചപ്പാത്തി', 'ਚਪਾਤੀ'),
    ['chapathi', 'chappati', 'chapatti', 'phulka', 'fulka', 'poli', 'rotli', 'फुलका', 'पोळी', 'पोळ्या', 'ફુલકા', 'રોટલી']),
  M('butter_naan', 50, 'bread', ['veg', 'bread', 'butter', 'tandoor'],
    N('Butter Naan', 'बटर नान', 'बटर नान', 'বাটার নান', 'பட்டர் நான்', 'బటర్ నాన్', 'બટર નાન', 'ಬಟರ್ ನಾನ್', 'ବଟର ନାନ', 'ബട്ടർ നാൻ', 'ਬਟਰ ਨਾਨ'),
    ['naan', 'nan', 'plain naan', 'butter nan', 'नान', 'ਨਾਨ', 'নান', 'நான்', 'నాన్', 'ನಾನ್', 'നാൻ', 'નાન', 'ନାନ']),
  M('paratha', 40, 'bread', ['veg', 'bread'],
    N('Paratha', 'पराठा', 'पराठा', 'পরোটা', 'பரோட்டா', 'పరాటా', 'પરાઠા', 'ಪರೋಟ', 'ପରଟା', 'പൊറോട്ട', 'ਪਰਾਂਠਾ'),
    ['parantha', 'parotta', 'porotta', 'parata', 'lachha paratha', 'laccha paratha', 'plain paratha', 'kerala parotta', 'malabar parotta', 'पराठे', 'परांठा',
      'परांठे', 'ਪਰੌਂਠਾ', 'ਪਰਾਠਾ', 'పరోటా', 'ಪರೋಟಾ', 'પરોઠા']),
  M('aloo_paratha', 70, 'bread', ['veg', 'bread', 'butter', 'potato', 'hot', 'north', 'breakfast'],
    N('Aloo Paratha', 'आलू पराठा', 'आलू पराठा', 'আলু পরোটা', 'ஆலு பரோட்டா', 'ఆలూ పరాటా', 'આલૂ પરાઠા', 'ಆಲೂ ಪರೋಟ', 'ଆଳୁ ପରଟା', 'ആലു പൊറോട്ട', 'ਆਲੂ ਪਰਾਂਠਾ'),
    ['alu paratha', 'aloo parantha', 'potato paratha', 'आलू परांठा', 'बटाटा पराठा', 'ਆਲੂ ਪਰੌਂਠਾ']),
  M('gulab_jamun', 60, 'dessert', ['veg', 'sweet', 'hot', 'fried'],
    N('Gulab Jamun', 'गुलाब जामुन', 'गुलाबजाम', 'গোলাপ জামুন', 'குலாப் ஜாமூன்', 'గులాబ్ జామూన్', 'ગુલાબ જાંબુ', 'ಗುಲಾಬ್ ಜಾಮೂನ್', 'ଗୁଲାବ ଜାମୁନ', 'ഗുലാബ് ജാമുൻ', 'ਗੁਲਾਬ ਜਾਮਣ'),
    ['gulab jamoon', 'gulabjamun', 'gulab jaman', 'gulab jam', 'jamun', 'गुलाबजामुन', 'गुलाब जाम', 'ਗੁਲਾਬ ਜਾਮੁਨ', 'জামুন', 'গুলাব জামুন', 'ஜாமூன்', 'జామూన్',
      'ಜಾಮೂನ್', 'ജാമുൻ']),
  M('rasmalai', 80, 'dessert', ['veg', 'sweet', 'cold'],
    N('Rasmalai', 'रसमलाई', 'रसमलाई', 'রসমালাই', 'ரசமலாய்', 'రసమలై', 'રસમલાઈ', 'ರಸಮಲಾಯಿ', 'ରସମଲାଇ', 'രസമലായ്', 'ਰਸਮਲਾਈ'),
    ['ras malai', 'rasmalayi', 'rash malai', 'रस मलाई', 'রস মালাই', 'ரச மலாய்', 'రస మలై', 'ರಸ ಮಲಾಯಿ']),
  M('kheer', 70, 'dessert', ['veg', 'sweet'],
    N('Kheer', 'खीर', 'खीर', 'পায়েস', 'பாயசம்', 'పాయసం', 'ખીર', 'ಪಾಯಸ', 'ଖିରି', 'പായസം', 'ਖੀਰ'),
    ['khir', 'payasam', 'payasa', 'payesh', 'payash', 'rice kheer', 'पायसम', 'ଖୀରି', 'পায়েশ']),
  M('ice_cream', 70, 'dessert', ['veg', 'sweet', 'cold'],
    N('Ice Cream', 'आइसक्रीम', 'आईस्क्रीम', 'আইসক্রিম', 'ஐஸ்கிரீம்', 'ఐస్ క్రీమ్', 'આઈસ્ક્રીમ', 'ಐಸ್ ಕ್ರೀಮ್', 'ଆଇସକ୍ରିମ', 'ഐസ്ക്രീം', 'ਆਈਸਕ੍ਰੀਮ'),
    ['icecream', 'aiskrim', 'आइस क्रीम', 'ఐస్క్రీమ్', 'ಐಸ್‌ಕ್ರೀಮ್', 'ஐஸ் கிரீம்', 'আইস ক্রিম', 'ഐസ് ക്രീം']),
  M('filter_coffee', 30, 'drink', ['veg', 'hot', 'south'],
    N('Filter Coffee', 'फ़िल्टर कॉफ़ी', 'फिल्टर कॉफी', 'ফিল্টার কফি', 'ஃபில்டர் காபி', 'ఫిల్టర్ కాఫీ', 'ફિલ્ટર કોફી', 'ಫಿಲ್ಟರ್ ಕಾಫಿ', 'ଫିଲ୍ଟର କଫି', 'ഫിൽട്ടർ കോഫി', 'ਫਿਲਟਰ ਕੌਫੀ'),
    ['coffee', 'kaapi', 'kapi', 'kofi', 'coffi', 'filter kaapi', 'filter kapi', 'कॉफी', 'कॉफ़ी', 'कापी', 'காபி', 'காப்பி', 'பில்டர் காபி', 'కాఫీ', 'ಕಾಫಿ', 'കാപ്പി',
      'കോഫി', 'কফি', 'કોફી', 'କଫି', 'ਕੌਫੀ', 'ਕਾਫੀ']),
  M('masala_chai', 20, 'drink', ['veg', 'hot'],
    N('Masala Chai', 'मसाला चाय', 'मसाला चहा', 'মশলা চা', 'மசாலா டீ', 'మసాలా టీ', 'મસાલા ચા', 'ಮಸಾಲಾ ಟೀ', 'ମସଲା ଚା', 'മസാല ചായ', 'ਮਸਾਲਾ ਚਾਹ'),
    ['chai', 'chay', 'chaai', 'tea', 'chaha', 'cutting', 'cutting chai', 'masala tea', 'चाय', 'चहा', 'कटिंग', 'டீ', 'தேநீர்', 'టీ', 'ಟೀ', 'ಚಹಾ', 'ചായ', 'চা', 'ચા',
      'ଚା', 'ਚਾਹ']),
  M('cold_drink', 40, 'drink', ['veg', 'cold', 'sweet'],
    N('Cold Drink', 'कोल्ड ड्रिंक', 'कोल्ड्रिंक', 'কোল্ড ড্রিংক', 'கூல் டிரிங்க்ஸ்', 'కూల్ డ్రింక్', 'કોલ્ડ ડ્રિંક', 'ಕೂಲ್ ಡ್ರಿಂಕ್', 'କୋଲ୍ଡ ଡ୍ରିଙ୍କ', 'കൂൾ ഡ്രിങ്ക്', 'ਕੋਲਡ ਡਰਿੰਕ'),
    ['cold drinks', 'colddrink', 'soft drink', 'soda', 'cool drink', 'cool drinks', 'coke', 'pepsi', 'thums up', 'thumsup', 'sprite', 'limca', 'fanta', 'mirinda',
      'maaza', 'frooti', 'कोल्डड्रिंक', 'सोडा', 'कोक', 'पेप्सी', 'थम्स अप', 'स्प्राइट', 'கோக்', 'கூல்டிரிங்க்ஸ்', 'కోక్', 'ಕೋಕ್', 'കോക്ക്', 'কোক', 'ঠান্ডা পানীয়', 'કોક',
      'ସଫ୍ଟ ଡ୍ରିଙ୍କ', 'ਕੋਕ']),
  M('lassi', 60, 'drink', ['veg', 'sweet', 'cold', 'curd'],
    N('Lassi', 'लस्सी', 'लस्सी', 'লস্যি', 'லஸ்ஸி', 'లస్సీ', 'લસ્સી', 'ಲಸ್ಸಿ', 'ଲସି', 'ലസ്സി', 'ਲੱਸੀ'),
    ['lasi', 'lassee', 'sweet lassi', 'meethi lassi', 'मीठी लस्सी', 'ਮਿੱਠੀ ਲੱਸੀ', 'লাচ্ছি']),
  M('chaas', 30, 'drink', ['veg', 'cold', 'light', 'curd'],
    N('Buttermilk', 'छाछ', 'ताक', 'ঘোল', 'மோர்', 'మజ్జిగ', 'છાશ', 'ಮಜ್ಜಿಗೆ', 'ଘୋଲ', 'സംഭാരം', 'ਛਾਛ'),
    ['chaas', 'chhaas', 'chhach', 'chaach', 'mattha', 'taak', 'masala chaas', 'majjiga', 'majjige', 'sambharam', 'butter milk', 'मट्ठा', 'मठ्ठा', 'मसाला छाछ',
      'நீர் மோர்', 'மோரு', 'മോര്']),
  M('nimbu_pani', 30, 'drink', ['veg', 'cold', 'light'],
    N('Nimbu Pani', 'नींबू पानी', 'लिंबू सरबत', 'লেবুর জল', 'எலுமிச்சை ஜூஸ்', 'నిమ్మకాయ నీళ్ళు', 'લીંબુ પાણી', 'ನಿಂಬೆ ಪಾನಕ', 'ଲେମ୍ବୁ ପାଣି', 'നാരങ്ങാ വെള്ളം', 'ਨਿੰਬੂ ਪਾਣੀ'),
    ['nimbu', 'nimbu paani', 'nimboo pani', 'neembu pani', 'lemonade', 'lemon water', 'lime juice', 'lemon juice', 'fresh lime', 'shikanji', 'shikanjvi',
      'limbu sarbat', 'निम्बू पानी', 'शिकंजी', 'लिंबू पाणी', 'লেবু জল', 'লেবুর শরবত', 'லெமன் ஜூஸ்', 'எலுமிச்சை சாறு', 'లెమన్ జ్యూస్', 'నిమ్మరసం', 'ಲೆಮನ್ ಜ್ಯೂಸ್',
      'ലെമൺ ജ്യൂസ്', 'നാരങ്ങവെള്ളം', 'ਸ਼ਿਕੰਜਵੀ', 'ଲେମ୍ବୁ ସରବତ', 'લીંબુ શરબત']),
  M('water_bottle', 20, 'drink', ['veg'],
    N('Water Bottle', 'पानी की बोतल', 'पाण्याची बाटली', 'জলের বোতল', 'தண்ணீர் பாட்டில்', 'వాటర్ బాటిల్', 'પાણીની બોટલ', 'ನೀರಿನ ಬಾಟಲ್', 'ପାଣି ବୋତଲ', 'വെള്ളം കുപ്പി',
      'ਪਾਣੀ ਦੀ ਬੋਤਲ'),
    ['water', 'mineral water', 'paani', 'pani', 'pani bottle', 'paani bottle', 'water botal', 'bisleri', 'पानी', 'पानी बोतल', 'बिसलेरी', 'पाणी', 'জল', 'পানি',
      'தண்ணீர்', 'தண்ணி', 'வாட்டர் பாட்டில்', 'నీళ్ళు', 'నీళ్లు', 'నీళ్ల బాటిల్', 'ನೀರು', 'ವಾಟರ್ ಬಾಟಲ್', 'വെള്ളം', 'വാട്ടർ ബോട്ടിൽ', 'પાણી', 'પાણી બોટલ', 'ପାଣି',
      'ਪਾਣੀ']),
];

/** The item's name in lang, else English, else its id. */
export function itemName(item, lang = 'en') {
  const n = item?.name;
  if (typeof n === 'string') return n;
  return (n && (n[lang] || n.en || Object.values(n).find(Boolean))) || item?.id || '';
}

/** Price × quantity over order lines; a line's own price (as stored on an order) wins over the menu's. Rounded to paise. */
export function orderTotal(lines, menu = []) {
  const byId = new Map((Array.isArray(menu) ? menu : []).map((it) => [it?.id, it]));
  let sum = 0;
  for (const l of Array.isArray(lines) ? lines : []) {
    const price = Number.isFinite(Number(l?.price)) && l?.price != null ? Number(l.price) : Number(byId.get(l?.itemId)?.price) || 0;
    const qty = Number(l?.qty);
    if (qty > 0) sum += price * qty;
  }
  return Math.round(sum * 100) / 100;
}

// ---------------------------------------------------------------- words

const ks = (arr) => new Set(arr.map(looseKey));
const words = (s) => String(s || '').split(/\s+/).filter(Boolean);
const STOPK = ks(L.STOP);
const VERB_DO = ks(L.VERBS_BEFORE_DO);
// What may sit between a quantity and its item: "do plate idli", "ek glass lassi", "teen piece samosa", "chai wali do".
const FILLER = ks(words(`plate plates glass glasses gilas gilaas cup cups kap piece pieces pc pcs peece bowl katori vati full serving order wala wali wale
  प्लेट गिलास ग्लास कप पीस कटोरी वाटी फुल फुल्ल वाला वाली वाले बाउल
  প্লেট গ্লাস কাপ পিস বাটি ফুল பிளேட் பிளேட்டு ப்ளேட் கிளாஸ் டம்ளர் கப் பீஸ் புல் ప్లేట్ ప్లేట్లు గ్లాస్ గ్లాసు కప్పు కప్ పీస్ ఫుల్
  પ્લેટ ગ્લાસ કપ પીસ ડિશ ફુલ ಪ್ಲೇಟ್ ಗ್ಲಾಸ್ ಲೋಟ ಕಪ್ ಪೀಸ್ ಫುಲ್ ପ୍ଲେଟ ଗ୍ଲାସ କପ ପିସ ଫୁଲ പ്ലേറ്റ് ഗ്ലാസ് കപ്പ് പീസ് ഫുൾ ਪਲੇਟ ਗਲਾਸ ਕੱਪ ਪੀਸ ਫੁੱਲ`).concat(L.UNITS.bottle, L.UNITS.pc));
const HALF = ks(['half', 'haf', 'haaf', 'हाफ', 'हाफ़', 'হাফ', 'ஹாஃப்', 'హాఫ్', 'હાફ', 'ಹಾಫ್', 'ହାଫ', 'ഹാഫ്', 'ਹਾਫ']);
const isHalf = (t) => HALF.has(looseKey(t)) || softNumber(t) === 0.5;
const TABLE = ks(words('table tabel tebal tebul टेबल टेबिल टेबुल मेज़ मेज টেবিল டேபிள் டேபிள టేబుల్ ટેબલ ಟೇಬಲ್ ଟେବୁଲ ଟେବଲ ടേബിൾ ਟੇਬਲ ਮੇਜ਼'));
const NUMREF = ks(['number', 'nambar', 'numbar', 'no', 'num', 'नंबर', 'नम्बर', 'नं', 'क्रमांक', ...L.native('numRef')]);
const ORD = ks(L.native('ord'));
// Words around a vague ask that are not the want itself: "kuch meetha", "something like paneer", "paneer jaisa".
const MARKER = ks(words(`kuch kuchh koi something anything some any like jaisa jaisi jaise type kind kahitari kaahi
  कुछ कोई जैसा जैसी जैसे टाइप काहीतरी काही কিছু কোনো মতো ஏதாவது ஏதாச்சும் மாதிரி ఏదైనా లాంటి ಏನಾದರೂ ಏನಾದ್ರೂ ಅಂಥ എന്തെങ്കിലും പോലെ
  કંઈક કંઇક જેવું କିଛି ଭଳି ਕੁਝ ਕੋਈ ਵਰਗਾ`));
// "bas", "that's all", "itna hi": the order is complete.
const DONE = [
  'bas', 'bass', 'basss', 'enough', 'done', 'बस', 'बस्स', 'पुरे', 'इतकंच', 'एवढंच', 'itkach', 'evdhach', 'ব্যস', 'ব্যাস', 'বাস', 'போதும்', 'அவ்வளவுதான்', 'అంతే',
  'చాలు', 'ಸಾಕು', 'ಅಷ್ಟೇ', 'മതി', 'ബസ്', 'બસ', 'ବାସ୍', 'ବସ୍', 'ਬੱਸ', 'ਬਸ',
  "that's all", 'thats all', 'that is all', "that's it", 'thats it', 'that is it', 'nothing else', 'nothing more', 'itna hi', 'itnaa hi', 'bas itna', 'bas itna hi',
  'aur kuch nahi', 'aur kuchh nahi', 'इतना ही', 'बस इतना', 'और कुछ नहीं', 'इतकेच', 'आणखी काही नको', 'এইটুকুই', 'আর কিছু না', 'அவ்வளவு தான்', 'வேற எதுவும் வேண்டாம்',
  'వేరే ఏమీ వద్దు', 'ಅಷ್ಟು ಸಾಕು', 'ಬೇರೆ ಏನೂ ಬೇಡ', 'അത്ര മതി', 'അത്രയേ ഉള്ളൂ', 'આટલું જ', 'બસ આટલું', 'ଏତିକି', 'ଏତିକି ବାସ୍', 'ਇੰਨਾ ਹੀ', 'ਬਸ ਇੰਨਾ',
];
// Vague wants: a tag or a course, with the courses that answer it first ("kuch thanda" -> drinks before desserts).
const WANTS = {
  sweet: { tag: 'sweet', first: ['dessert', 'drink'], w: ['meetha', 'mitha', 'meethi', 'meethe', 'mithai', 'sweet', 'sweets', 'dessert', 'desserts', 'मीठा', 'मीठी', 'मीठे',
    'मिठाई', 'गोड', 'गोडं', 'মিষ্টি', 'মিষ্টান্ন', 'இனிப்பு', 'ஸ்வீட்', 'తీపి', 'స్వీట్', 'ಸಿಹಿ', 'ಸ್ವೀಟ್', 'മധുരം', 'സ്വീറ്റ്', 'ગળ્યું', 'મીઠાઈ', 'ମିଠା', 'ମିଠେଇ', 'ਮਿੱਠਾ', 'ਮਿੱਠੀ', 'ਮਿਠਾਈ'] },
  cold: { tag: 'cold', first: ['drink', 'dessert'], w: ['thanda', 'thandi', 'thande', 'cold', 'chilled', 'cool', 'ठंडा', 'ठंडी', 'ठंडे', 'ठण्डा', 'थंड', 'थंडगार', 'ঠান্ডা',
    'ঠাণ্ডা', 'குளிர்ச்சியா', 'ஜில்லுனு', 'கூல்', 'చల్లని', 'చల్లగా', 'కూల్', 'ತಣ್ಣಗೆ', 'ತಂಪು', 'ಕೂಲ್', 'തണുത്ത', 'തണുപ്പ്', 'കൂൾ', 'ઠંડું', 'ઠંડુ', 'ઠંડી', 'ଥଣ୍ଡା', 'ਠੰਢਾ', 'ਠੰਡਾ', 'ਠੰਡੀ'] },
  hot: { tag: 'hot', first: ['drink', 'snack'], w: ['garam', 'garma', 'hot', 'गरम', 'গরম', 'சூடா', 'சூடான', 'వేడి', 'ಬಿಸಿ', 'ചൂട്', 'ചൂടുള്ള', 'ગરમ', 'ଗରମ', 'ਗਰਮ'] },
  spicy: { tag: 'spicy', first: [], w: ['teekha', 'tikha', 'teekhi', 'tikhi', 'teekhe', 'spicy', 'chatpata', 'chatpati', 'masaledar', 'kaaram', 'karam', 'khara', 'jhal', 'jhaal',
    'तीखा', 'तीखी', 'तीखे', 'तिखट', 'चटपटा', 'चटपटी', 'मसालेदार', 'ঝাল', 'চটপটে', 'காரம்', 'காரமா', 'காரமான', 'కారం', 'కారంగా', 'ఘాటు', 'ಖಾರ', 'ಖಾರವಾದ', 'എരിവ്', 'എരിവുള്ള',
    'તીખું', 'તીખી', 'ରାଗ', 'ਤਿੱਖਾ', 'ਮਸਾਲੇਦਾਰ', 'ਚਟਪਟਾ'] },
  light: { tag: 'light', first: [], w: ['halka', 'halki', 'halke', 'light', 'हल्का', 'हल्की', 'हल्के', 'हलका', 'हलकं', 'হালকা', 'লাইট', 'லைட்', 'லேசான', 'తేలిక', 'తేలికగా', 'లైట్',
    'ಲಘು', 'ಲೈಟ್', 'ಹಗುರ', 'ലൈറ്റ്', 'ലഘു', 'હલકું', 'હળવું', 'ହାଲୁକା', 'ਹਲਕਾ', 'ਹਲਕੀ'] },
  veg: { tag: 'veg', first: [], w: ['veg', 'vegetarian', 'shakahari', 'शाकाहारी', 'वेज', 'নিরামিষ', 'ভেজ', 'சைவம்', 'வெஜ்', 'శాకాహారం', 'వెజ్', 'ಸಸ್ಯಾಹಾರಿ', 'ವೆಜ್', 'വെജ്',
    'സസ്യാഹാരം', 'શાકાહારી', 'વેજ', 'ଶାକାହାରୀ', 'ନିରାମିଷ', 'ਸ਼ਾਕਾਹਾਰੀ', 'ਵੈਜ'] },
  nonveg: { tag: 'nonveg', first: [], w: ['nonveg', 'non veg', 'non vegetarian', 'mansahari', 'मांसाहारी', 'नॉनवेज', 'नॉन वेज', 'আমিষ', 'அசைவம்', 'మాంసాహారం', 'నాన్ వెజ్',
    'ಮಾಂಸಾಹಾರಿ', 'നോൺ വെജ്', 'માંસાહારી', 'ଆମିଷ', 'ਮਾਸਾਹਾਰੀ'] },
  fried: { tag: 'fried', first: [], w: ['fried', 'crispy', 'tala', 'tali', 'kurkura', 'तला', 'तली', 'कुरकुरा', 'ভাজা', 'பொரித்த', 'వేయించిన', 'ಕರಿದ', 'പൊരിച്ച', 'તળેલું', 'ଭଜା', 'ਤਲਿਆ'] },
  drink: { course: 'drink', first: [], w: ['drink', 'drinks', 'beverage', 'peene', 'pine', 'peena', 'पीने', 'पीना', 'पेय', 'ड्रिंक', 'পানীয়', 'ড্রিংক', 'குடிக்க', 'பானம்',
    'తాగడానికి', 'డ్రింక్', 'ಕುಡಿಯಲು', 'ಡ್ರಿಂಕ್', 'കുടിക്കാൻ', 'ഡ്രിങ്ക്', 'પીવા', 'પીણું', 'ପିଇବା', 'ପାନୀୟ', 'ਪੀਣ', 'ਡਰਿੰਕ'] },
  snack: { course: 'snack', first: [], w: ['nashta', 'naashta', 'breakfast', 'tiffin', 'snack', 'snacks', 'नाश्ता', 'नाष्टा', 'टिफिन', 'জলখাবার', 'নাস্তা', 'டிபன்', 'சிற்றுண்டி',
    'టిఫిన్', 'ఫలహారం', 'ಟಿಫಿನ್', 'ತಿಂಡಿ', 'ടിഫിൻ', 'പലഹാരം', 'નાસ્તો', 'ଜଳଖିଆ', 'ନାସ୍ତା', 'ਨਾਸ਼ਤਾ'] },
  starter: { course: 'starter', first: [], w: ['starter', 'starters', 'appetizer', 'स्टार्टर'] },
  main: { course: 'main', first: [], w: ['main course', 'sabzi', 'sabji', 'curry', 'gravy', 'सब्ज़ी', 'सब्जी', 'करी', 'கறி', 'కూర', 'ಸಾರು', 'കറി', 'তরকারি', 'શાક', 'ତରକାରୀ', 'ਸਬਜ਼ੀ'] },
  bread: { course: 'bread', first: [], w: ['bread', 'breads', 'ब्रेड'] },
};

// ---------------------------------------------------------------- phrases

/** A set of phrases keyed by their first word, longest first: { first -> [{ keys, len, vals: Set }] }. */
function phraseSet() { return new Map(); }
function addPhrase(set, keys, val) {
  if (!keys.length) return;
  const list = set.get(keys[0]) || [];
  let p = list.find((x) => x.len === keys.length && x.keys.every((k, i) => k === keys[i]));
  if (!p) { p = { keys, len: keys.length, vals: new Set() }; list.push(p); list.sort((a, b) => b.len - a.len); set.set(keys[0], list); }
  p.vals.add(val);
}
/** The longest phrase starting at token i whose words are all among the tokens' keys and none already taken. */
function longest(set, T, i, taken, single = true) {
  let best = null;
  for (const k of T[i].cands) {
    for (const p of set.get(k) || []) {
      if (best && p.len <= best.len) break;
      if (p.len === 1 && !single) continue;
      if (i + p.len > T.length) continue;
      let ok = true;
      for (let j = 1; j < p.len && ok; j++) ok = !taken.has(i + j) && T[i + j].cands.includes(p.keys[j]);
      if (ok) best = p;
    }
  }
  return best;
}
const keysOf = (s) => tokenize(s).map(looseKey);
const DONE_SET = phraseSet(); DONE.forEach((p) => addPhrase(DONE_SET, keysOf(p), 'done'));
const WANT_SET = phraseSet();
for (const [want, d] of Object.entries(WANTS)) for (const p of d.w) addPhrase(WANT_SET, keysOf(p), want);
// Words that are never an item, so never a near-miss of one ("meetha" is not "mattha", "wala" is not "wada").
const NOT_ITEM = new Set([...FILLER, ...HALF, ...TABLE, ...NUMREF, ...MARKER, ...Object.values(WANTS).flatMap((d) => d.w.flatMap(keysOf)), ...[...DONE_SET.values()].flat().flatMap((p) => p.keys)]);
const notItem = (x) => x.cands.some((k) => NOT_ITEM.has(k)) || isHalf(x.t);

// ---------------------------------------------------------------- word forms

// Plural, oblique and "and" endings fused onto a word in the scripts that do that (தோசையும் காபியும், దోశలు, ದೋಸೆಗಳು).
const FORM_SUFFIX = {
  ta: ['களும்', 'யும்', 'வும்', 'உம்', 'ும்', 'கள்'], ml: ['കളും', 'യും', 'വും', 'ഉം', 'ും', 'കൾ'], te: ['లను', 'లు', 'ను', 'యూ', 'వూ'],
  kn: ['ಗಳನ್ನು', 'ಗಳು', 'ನ್ನು', 'ಯೂ', 'ವೂ'], bn: ['গুলো', 'গুলি', 'টা', 'টি', 'টো', 'ে'], or: ['ଗୁଡ଼ିକ', 'ଟା', 'ଟି', 'ରେ'], gu: ['ઓ', 'માં'], pa: ['ਆਂ'],
};
const VIRAMA_AT = { ta: '்', te: '్', kn: '್', ml: '്' };
const isSign = (ch) => { const c = ch.charCodeAt(0) & 0x7F; return c >= 0x3E && c <= 0x4C; };
function forms(t) {
  const out = [t];
  const sc = indicScript(t);
  if (sc) {
    const st = nativeStem(t); if (st !== t) out.push(st);
    for (const s of FORM_SUFFIX[sc] || []) if (t.length > s.length + 1 && t.endsWith(s)) {
      const v = t.slice(0, -s.length);
      out.push(VIRAMA_AT[sc] && isSign(s[0]) ? v + VIRAMA_AT[sc] : v);
    }
    if (sc === 'pa' && t.endsWith('ੇ')) out.push(t.slice(0, -1) + 'ਾ');
  } else if (hasDevanagari(t)) {
    if (t.length > 3 && /ि(यां|याँ|यों)$/.test(t)) out.push(t.replace(/ि(यां|याँ|यों)$/, 'ी'));
    if (t.length > 3 && /(ों|ें)$/.test(t)) out.push(t.slice(0, -2) + 'ा', t.slice(0, -2));
    if (t.length > 2 && t.endsWith('े')) out.push(t.slice(0, -1) + 'ा');
    if (t.length > 2 && t.endsWith('ा')) out.push(t.slice(0, -1) + 'े');
  } else if (/^[a-z]{4,}$/.test(t)) {
    if (/iy(aa|a|o)n$/.test(t)) out.push(t.replace(/iy(aa|a|o)n$/, 'i'));
    if (t.endsWith('on')) out.push(t.slice(0, -2) + 'a');
    if (t.endsWith('e')) out.push(t.slice(0, -1) + 'a');
    if (t.endsWith('a')) out.push(t.slice(0, -1) + 'e');
    if (t.endsWith('es')) out.push(t.slice(0, -2));
    if (t.endsWith('s')) out.push(t.slice(0, -1));
  }
  return out;
}
const FORM_MEMO = new Map();
/** Looser keys of a token and of its plural / oblique / case forms. Memoized: interim transcripts repeat their words. */
function candKeys(t) {
  let c = FORM_MEMO.get(t);
  if (c) return c;
  c = [...new Set(forms(t).map(looseKey).filter(Boolean))];
  if (FORM_MEMO.size > 5000) FORM_MEMO.clear();
  FORM_MEMO.set(t, c);
  return c;
}

// ---------------------------------------------------------------- the menu index

const EMPTY = { items: new Map(), order: new Map(), phrases: phraseSet(), tokenItems: new Map(), latin: new Map(), latinKeys: [], fuzzy: new Map(), n: 0 };
const addTo = (m, k, v) => { let s = m.get(k); if (!s) m.set(k, (s = new Set())); s.add(v); };
const strs = (x) => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : [x]).filter((s) => typeof s === 'string' && s.trim());

function build(menu) {
  const idx = { items: new Map(), order: new Map(), phrases: phraseSet(), tokenItems: new Map(), latin: new Map(), latinKeys: [], fuzzy: new Map(), n: menu.length };
  menu.forEach((it, i) => {
    if (!it || typeof it.id !== 'string' || idx.items.has(it.id)) return;
    idx.items.set(it.id, it); idx.order.set(it.id, i);
    for (const f of new Set([...strs(it.name), ...strs(it.aliases)])) {
      const toks = tokenize(f);
      if (!toks.length) continue;
      const keys = toks.map(looseKey);
      addPhrase(idx.phrases, keys, it.id);
      toks.forEach((t, j) => {
        addTo(idx.tokenItems, keys[j], it.id);
        const nk = nameKey(t);
        if (nk.length >= 3) addTo(idx.latin, nk, keys[j]);
      });
    }
  });
  idx.latinKeys = [...idx.latin.keys()];
  return idx;
}
// FNV-1a over what matching depends on, so an edited menu (same array, changed in place) is re-indexed.
function signature(menu) {
  let h = 0x811c9dc5;
  const mix = (s) => { s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } h ^= 0x1f; };
  for (const it of menu) {
    if (!it) continue;
    mix(it.id); mix(it.price); mix(it.course);
    for (const s of strs(it.name)) mix(s);
    for (const s of strs(it.aliases)) mix(s);
    for (const s of strs(it.tags)) mix(s);
  }
  return (h >>> 0).toString(36) + ':' + menu.length;
}
const INDEX = new Map(); // signature -> index, a few menus at most
function indexOf(menu) {
  if (!Array.isArray(menu) || !menu.length) return EMPTY;
  const sig = signature(menu);
  let idx = INDEX.get(sig);
  if (!idx) { if (INDEX.size > 8) INDEX.clear(); idx = build(menu); INDEX.set(sig, idx); }
  return idx;
}

/** Index keys a token may stand for when its own spelling is in no item: the same sound in another script, or one slip. */
function fuzzyKeys(idx, t) {
  if (idx.fuzzy.has(t)) return idx.fuzzy.get(t);
  const out = new Set();
  const nk = nameKey(t);
  if (nk.length >= 3) {
    for (const k of idx.latin.get(nk) || []) out.add(k);
    if (!out.size && nk.length >= 5) {
      let best = 0, keys = [];
      for (const lk of idx.latinKeys) {
        if (Math.abs(lk.length - nk.length) > 2 || lk[0] !== nk[0] && lk[1] !== nk[1]) continue;
        const s = similarity(nk, lk);
        if (s > best) { best = s; keys = [lk]; } else if (s === best) keys.push(lk);
      }
      if (best >= (nk.length >= 6 ? 0.78 : 0.8)) for (const lk of keys) for (const k of idx.latin.get(lk)) out.add(k);
    }
  }
  const list = [...out];
  if (idx.fuzzy.size > 3000) idx.fuzzy.clear();
  idx.fuzzy.set(t, list);
  return list;
}

// ---------------------------------------------------------------- reading an order

const POST_NUMBER = new Set(['ta', 'te', 'kn', 'ml']); // "dosa rendu, coffee onnu": the count may follow the item
const blank = () => ({ lines: [], vague: [], done: false, table: null });

/**
 * Reads an order and says which words it used. Internal: interpret() and suggest() need the spans; parseOrder() is the
 * public face. -> { lines: [{ itemId, qty, said, fuzzy }], vague: [{ want, suggestions, qty? }], done, table, used: Set, tableSpan: Set }
 */
export function readOrder(text, menu, opts = {}) {
  const out = { ...blank(), used: new Set(), tableSpan: new Set() };
  const toks = tokenize(text);
  if (!toks.length) return out;
  const idx = indexOf(menu);
  const lang = opts.lang || null;
  const T = toks.map((t) => {
    const k = looseKey(t);
    const n = lookupNumberWord(t);
    const isDo = k === 'do' || k === 'दो';
    return { t, k, cands: candKeys(t), stop: STOPK.has(k), digit: /^\d/.test(t), num: n && !(STOPK.has(k) && !isDo) && !(lang === 'en' && isDo) ? n : null };
  });
  // a lone "do" after a verb is the verb ("de do", "kar do"), not two
  T.forEach((x, i) => { if (x.num && (x.k === 'do' || x.k === 'दो') && i > 0 && VERB_DO.has(T[i - 1].k) && !(T[i + 1] && T[i + 1].num)) x.num = null; });
  const taken = out.used;
  const take = (a, b) => { for (let i = a; i <= b; i++) taken.add(i); };
  // A number: digits alone ("4", "2 hazaar"), or a run of number words ("ek sau bees"); "table 4 do chai" is 4, then 2.
  const groupAt = (i) => {
    if (!T[i] || !T[i].num || taken.has(i)) return null;
    const parts = [T[i].num];
    let j = i + 1;
    for (; j < T.length && T[j].num && !taken.has(j); j++) {
      if (T[j].digit || (T[j - 1].digit && T[j].num.kind !== 'mult')) break;
      // two plain numbers make one only as tens and units (இருபத்தி ஐந்து 25); "चार दो" is 4, then 2
      const p = T[j - 1].num, q = T[j].num;
      if (p.kind === 'num' && q.kind === 'num' && !(p.value >= 20 && p.value % 10 === 0 && q.value < 10)) break;
      parts.push(T[j].num);
    }
    return { start: i, end: j - 1, value: combine(parts) };
  };

  // 1. "bas", "that's all"
  for (let i = 0; i < T.length; i++) {
    if (taken.has(i)) continue;
    const p = longest(DONE_SET, T, i, taken);
    if (p) { out.done = true; take(i, i + p.len - 1); i += p.len - 1; }
  }
  // 2. table: "table 4", "table number 4", "4 number table", "चार नंबर टेबल", "4ஆம் நம்பர் டேபிள்"
  const tableNo = (g) => g && Number.isInteger(g.value) && g.value >= 1 && g.value <= 999;
  // "table number 4" and "4 number table" first, then bare "table 4" and "4 table" ("चार नंबर टेबल दो चाय": table 4, two teas)
  const fwd = (i, ref) => {
    let j = i + 1;
    if (ref) { if (!(T[j] && NUMREF.has(T[j].k))) return null; j++; }
    const g = groupAt(j);
    return tableNo(g) ? { from: i, to: g.end, value: g.value } : null;
  };
  const back = (i, ref) => {
    let j = i - 1;
    if (ref) { if (!(T[j] && NUMREF.has(T[j].k))) return null; j--; if (T[j] && ORD.has(T[j].k)) j--; }
    if (!(T[j] && T[j].num) || taken.has(j)) return null;
    let s0 = j;
    while (s0 - 1 >= 0 && T[s0 - 1].num && !T[s0].digit && !T[s0 - 1].digit && !taken.has(s0 - 1)) s0--;
    for (; s0 <= j; s0++) { const g = groupAt(s0); if (tableNo(g) && g.end === j) return { from: s0, to: i, value: g.value }; }
    return null;
  };
  const tables = T.map((x, i) => (!taken.has(i) && x.cands.some((k) => TABLE.has(k)) ? i : -1)).filter((i) => i >= 0);
  for (const how of [(i) => fwd(i, true), (i) => back(i, true), (i) => fwd(i, false), (i) => back(i, false)]) {
    const hit = tables.map(how).find(Boolean);
    if (hit) { out.table = hit.value; for (let x = hit.from; x <= hit.to; x++) { taken.add(x); out.tableSpan.add(x); } break; }
  }
  // 3. items, longest phrase first. A word in no item may still be one in another script or with a slip (fuzzy).
  //    A stop word or number word alone never starts an item ("चा", "நான்", "do"), unless a count sits next to it ("ek dal").
  for (const x of T) {
    if (x.stop || x.num || notItem(x) || x.cands.some((k) => idx.tokenItems.has(k))) continue;
    const fk = fuzzyKeys(idx, x.t);
    if (fk.length) { x.cands = x.cands.concat(fk); x.fz = true; }
  }
  const found = []; // { start, end, ids: Set, fuzzy, qty, said, half }
  for (let i = 0; i < T.length; i++) {
    if (taken.has(i) || T[i].num) continue;
    const counted = T.length === 1 || (T[i - 1] && (T[i - 1].num || FILLER.has(T[i - 1].k))); // "ek dal", "ரெண்டு நான்" (நான் is also "I")
    const p = longest(idx.phrases, T, i, taken, !T[i].stop || !!counted);
    if (!p) continue;
    found.push({ start: i, end: i + p.len - 1, ids: p.vals, fuzzy: T.slice(i, i + p.len).some((x) => x.fz), qty: null });
    take(i, i + p.len - 1); i += p.len - 1;
  }
  // 4. quantities: each number counts the item right after it or right before it (fillers such as "plate" between)
  const groups = [];
  for (let i = 0; i < T.length; i++) { const g = groupAt(i); if (g) { groups.push(g); i = g.end; } }
  const filler = (i) => !taken.has(i) && (FILLER.has(T[i].k) || isHalf(T[i].t));
  const nextItem = (b) => { let j = b + 1; while (j < T.length && filler(j)) j++; return found.find((f) => f.start === j) || null; };
  const prevItem = (a) => { let j = a - 1; while (j >= 0 && filler(j)) j--; return found.find((f) => f.end === j) || null; };
  const post = POST_NUMBER.has(lang) || POST_NUMBER.has(indicScript(text));
  let style = null; // 'pre' once a count came before its item, 'post' once after
  for (const g of groups) {
    const P = prevItem(g.start), Q = nextItem(g.end);
    const pFree = !!P && P.qty == null, qFree = !!Q && Q.qty == null;
    let to = null;
    if (pFree && qFree) {
      const numberAfterQ = groups.some((h) => h.start > Q.end && prevItem(h.start) === Q);
      to = style === 'pre' ? Q : style === 'post' ? P : numberAfterQ || post ? P : Q;
    } else to = qFree ? Q : pFree ? P : null;
    if (!to) continue;
    style = to === Q ? 'pre' : 'post';
    to.qty = g.value; to.said = true;
    take(g.start, g.end);
    const [a, b] = to === Q ? [g.end + 1, Q.start - 1] : [P.end + 1, g.start - 1];
    for (let j = a; j <= b; j++) { if (isHalf(T[j].t)) to.half = true; taken.add(j); }
  }
  // "half plate biryani", "half biryani", "biryani half": half a portion, with or without a count
  const halfAt = (j) => j >= 0 && j < T.length && !taken.has(j) && isHalf(T[j].t);
  for (const f of found) {
    if (f.half) continue;
    if (halfAt(f.start - 1)) { f.half = true; taken.add(f.start - 1); }
    else if (f.start >= 2 && !taken.has(f.start - 1) && FILLER.has(T[f.start - 1].k) && halfAt(f.start - 2)) { f.half = true; taken.add(f.start - 1); taken.add(f.start - 2); }
    else if (halfAt(f.end + 1)) { f.half = true; taken.add(f.end + 1); }
  }
  // 5. lines; a phrase that fits several items (overlapping data) is a vague want
  const lines = new Map();
  for (const f of found) {
    const qty = Math.round((f.qty ?? 1) * (f.half ? 0.5 : 1) * 100) / 100;
    if (f.ids.size > 1) { out.vague.push({ want: T.slice(f.start, f.end + 1).map((x) => x.t).join(' '), suggestions: rank(idx, [...f.ids]), ...(f.said ? { qty } : {}) }); continue; }
    const id = [...f.ids][0];
    const l = lines.get(id);
    if (l) { l.qty = Math.round((l.qty + qty) * 100) / 100; l.said = l.said || !!f.said; l.fuzzy = l.fuzzy && f.fuzzy; }
    else lines.set(id, { itemId: id, qty, said: !!f.said, fuzzy: f.fuzzy });
  }
  out.lines = [...lines.values()];
  // 6. vague wants among the words left: "kuch meetha", "something spicy", "like paneer", "ek biryani"
  let seg = null;
  const flush = () => {
    if (!seg) return;
    const s = wantsToItems(idx, seg.wants);
    if (s.length) out.vague.push({ want: seg.label.join('+'), suggestions: s, ...(seg.qty != null ? { qty: seg.qty } : {}) });
    seg = null;
  };
  for (let i = 0; i < T.length; i++) {
    if (taken.has(i)) { if (found.some((f) => f.start === i)) flush(); continue; }
    const w = longest(WANT_SET, T, i, taken);
    let want = null, len = 1;
    if (w) { want = { kind: 'want', key: [...w.vals][0] }; len = w.len; }
    else if (!T[i].stop && !T[i].num && !notItem(T[i])) {
      const hit = T[i].cands.find((k) => idx.tokenItems.has(k));
      if (hit) want = { kind: 'word', key: hit, label: T[i].t };
    }
    if (!want) { if (seg && seg.wants.length && MARKER.has(T[i].k)) flush(); continue; } // "ek thanda aur kuch teekha": two asks
    if (!seg) {
      seg = { wants: [], label: [], qty: null };
      // "ek paneer", "do biryani", "do half biryani": the count goes with the want
      let j = i - 1, half = false;
      while (j >= 0 && !taken.has(j) && (FILLER.has(T[j].k) || isHalf(T[j].t))) { half = half || isHalf(T[j].t); j--; }
      const g = groups.find((h) => h.end === j && !taken.has(h.start));
      if (g || half) { seg.qty = Math.round((g ? g.value : 1) * (half ? 0.5 : 1) * 100) / 100; take(g ? g.start : j + 1, i - 1); }
    }
    seg.wants.push(want); seg.label.push(want.kind === 'want' ? want.key : want.label);
    take(i, i + len - 1); i += len - 1;
  }
  flush();
  return out;
}

/** Items answering a set of wants, best first: more wants met, then the courses a want prefers, then menu order. */
function wantsToItems(idx, wants, limit = 5) {
  const first = [...new Set(wants.flatMap((w) => (w.kind === 'want' ? WANTS[w.key].first : [])))];
  const scored = [];
  for (const [id, it] of idx.items) {
    let score = 0;
    for (const w of wants) {
      if (w.kind === 'want') {
        const d = WANTS[w.key];
        if ((d.tag && (it.tags || []).includes(d.tag)) || (d.course && it.course === d.course)) score++;
      } else if (idx.tokenItems.get(w.key)?.has(id) || (it.tags || []).some((tg) => looseKey(tg) === w.key)) score++;
    }
    if (score) scored.push({ id, score, pref: first.includes(it.course) ? first.indexOf(it.course) : first.length, at: idx.order.get(id) });
  }
  scored.sort((a, b) => b.score - a.score || a.pref - b.pref || a.at - b.at);
  return scored.slice(0, limit).map((x) => x.id);
}
const rank = (idx, ids) => ids.sort((a, b) => idx.order.get(a) - idx.order.get(b));

/**
 * A spoken order: items with quantities in any of the 11 languages, "aur / and / ani / আর / மற்றும்" between them,
 * plural and oblique forms, "ek plate", "half", "table 4" / "4 number table", and "bas / that's all / itna hi" for done.
 * Words that fit several items or a taste ("kuch meetha", "biryani", "like paneer") come back as vague wants.
 */
export function parseOrder(text, menu, opts = {}) {
  const r = readOrder(text, menu, opts);
  return { lines: r.lines.map((l) => ({ itemId: l.itemId, qty: l.qty })), vague: r.vague, done: r.done, table: r.table };
}

/** Menu items for a vague ask: "kuch meetha" / "something sweet" / "মিষ্টি" -> sweets, "thanda" -> cold drinks, "like paneer" -> paneer dishes. */
export function suggestFromMenu(text, menu, opts = {}) {
  const limit = opts.limit > 0 ? Math.floor(opts.limit) : 5;
  const toks = tokenize(text);
  if (!toks.length || !Array.isArray(menu) || !menu.length) return [];
  const idx = indexOf(menu);
  const T = toks.map((t) => ({ t, k: looseKey(t), cands: candKeys(t) }));
  const wants = [], taken = new Set();
  for (let i = 0; i < T.length; i++) {
    const w = longest(WANT_SET, T, i, taken);
    if (w) { wants.push({ kind: 'want', key: [...w.vals][0] }); i += w.len - 1; continue; }
    if (STOPK.has(T[i].k) || lookupNumberWord(T[i].t) || notItem(T[i])) continue;
    let hit = T[i].cands.find((k) => idx.tokenItems.has(k));
    if (!hit) hit = fuzzyKeys(idx, T[i].t)[0];
    if (hit) wants.push({ kind: 'word', key: hit });
  }
  return wants.length ? wantsToItems(idx, wants, limit) : [];
}

/** The menu index (internal, for suggest.js): items by id and menu order. */
export function menuIndex(menu) { const idx = indexOf(menu); return { items: idx.items, order: idx.order }; }
