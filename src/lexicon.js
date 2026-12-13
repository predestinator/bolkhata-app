// Units, items, and function words for kirana speech: Hindi / Marathi / English in Latin and Devanagari, and (NATIVE,
// at the end) Bengali, Tamil, Telugu, Gujarati, Kannada, Odia, Malayalam and Punjabi in their own scripts.
export const UNITS = {
  kg: ['kilo', 'kg', 'kilogram', 'kilos', 'किलो', 'किलोग्राम', 'केजी'],
  g: ['gram', 'grams', 'gm', 'gms', 'ग्राम', 'ग्रॅम'],
  L: ['litre', 'liter', 'litres', 'liters', 'ltr', 'लीटर', 'लिटर'],
  ml: ['ml', 'मिली'],
  packet: ['packet', 'packets', 'pack', 'pkt', 'paket', 'पैकेट', 'पॅकेट', 'पाकीट', 'पुडा', 'पुडे', 'pude', 'puda', 'pudi', 'पुडी'],
  dozen: ['dozen', 'darjan', 'दर्जन', 'डझन', 'dazan'],
  pc: ['piece', 'pieces', 'pc', 'pcs', 'nag', 'नग', 'peese'],
  bottle: ['bottle', 'botal', 'बोतल', 'बाटली', 'batli'],
  box: ['dabba', 'डब्बा', 'डबा', 'box'],
};
export const ITEMS = {
  rice: { hi: 'चावल', mr: 'तांदूळ', en: 'rice', w: ['chawal', 'chaval', 'चावल', 'तांदूळ', 'tandul', 'rice'] },
  atta: { hi: 'आटा', mr: 'पीठ', en: 'atta', w: ['atta', 'aata', 'आटा', 'पीठ', 'peeth', 'gehu', 'गेहूं', 'गहू', 'gahu', 'flour'] },
  dal: { hi: 'दाल', mr: 'डाळ', en: 'dal', w: ['dal', 'daal', 'दाल', 'डाळ', 'lentils', 'toor', 'tur', 'तूर'] },
  sugar: { hi: 'चीनी', mr: 'साखर', en: 'sugar', w: ['cheeni', 'chini', 'shakkar', 'sakhar', 'चीनी', 'शक्कर', 'साखर', 'sugar'] },
  oil: { hi: 'तेल', mr: 'तेल', en: 'oil', w: ['tel', 'तेल', 'oil'] },
  milk: { hi: 'दूध', mr: 'दूध', en: 'milk', w: ['doodh', 'dudh', 'दूध', 'milk'] },
  soap: { hi: 'साबुन', mr: 'साबण', en: 'soap', w: ['sabun', 'saban', 'साबुन', 'साबण', 'soap'] },
  tea: { hi: 'चाय पत्ती', mr: 'चहा पावडर', en: 'tea', w: ['chai', 'chaha', 'चाय', 'चहा', 'chaipatti', 'चायपत्ती', 'tea'] },
  salt: { hi: 'नमक', mr: 'मीठ', en: 'salt', w: ['namak', 'meeth', 'नमक', 'मीठ', 'salt'] },
  eggs: { hi: 'अंडे', mr: 'अंडी', en: 'eggs', w: ['anda', 'ande', 'andi', 'अंडा', 'अंडे', 'अंडी', 'egg', 'eggs'] },
  bread: { hi: 'ब्रेड', mr: 'पाव', en: 'bread', w: ['bread', 'ब्रेड', 'pav', 'पाव'] },
  biscuit: { hi: 'बिस्किट', mr: 'बिस्किट', en: 'biscuit', w: ['biscuit', 'biskit', 'biscuits', 'बिस्किट', 'parle'] },
  maggi: { hi: 'मैगी', mr: 'मॅगी', en: 'Maggi', w: ['maggi', 'magi', 'मैगी', 'मॅगी', 'noodles'] },
  ghee: { hi: 'घी', mr: 'तूप', en: 'ghee', w: ['ghee', 'ghi', 'घी', 'तूप', 'tup'] },
  onion: { hi: 'प्याज', mr: 'कांदा', en: 'onion', w: ['pyaz', 'pyaaz', 'kanda', 'प्याज', 'कांदा', 'कांदे', 'onion', 'onions'] },
  potato: { hi: 'आलू', mr: 'बटाटा', en: 'potato', w: ['aloo', 'alu', 'batata', 'आलू', 'बटाटा', 'बटाटे', 'potato', 'potatoes'] },
  jaggery: { hi: 'गुड़', mr: 'गूळ', en: 'jaggery', w: ['gud', 'gur', 'गुड़', 'गुड', 'गूळ', 'gul', 'jaggery'] },
  besan: { hi: 'बेसन', mr: 'बेसन', en: 'besan', w: ['besan', 'बेसन'] },
  poha: { hi: 'पोहा', mr: 'पोहे', en: 'poha', w: ['poha', 'pohe', 'पोहा', 'पोहे'] },
  detergent: { hi: 'सर्फ', mr: 'सर्फ', en: 'detergent', w: ['surf', 'sarf', 'सर्फ', 'detergent', 'nirma', 'निरमा'] },
  matchbox: { hi: 'माचिस', mr: 'काडेपेटी', en: 'matchbox', w: ['machis', 'maachis', 'माचिस', 'काडेपेटी', 'matchbox'] },
  toothpaste: { hi: 'टूथपेस्ट', mr: 'टूथपेस्ट', en: 'toothpaste', w: ['toothpaste', 'colgate', 'कोलगेट', 'टूथपेस्ट'] },
  paneer: { hi: 'पनीर', mr: 'पनीर', en: 'paneer', w: ['paneer', 'panir', 'पनीर'] },
  curd: { hi: 'दही', mr: 'दही', en: 'curd', w: ['dahi', 'दही', 'curd', 'yogurt'] },
  sooji: { hi: 'सूजी', mr: 'रवा', en: 'sooji', w: ['sooji', 'suji', 'rava', 'rawa', 'सूजी', 'सुजी', 'रवा', 'semolina'] },
  maida: { hi: 'मैदा', mr: 'मैदा', en: 'maida', w: ['maida', 'मैदा'] },
  namkeen: { hi: 'नमकीन', mr: 'फरसाण', en: 'namkeen', w: ['namkeen', 'नमकीन', 'chips', 'चिप्स', 'kurkure', 'कुरकुरे', 'farsan', 'फरसाण', 'chivda', 'चिवडा', 'bhujia', 'भुजिया'] },
  coffee: { hi: 'कॉफी', mr: 'कॉफी', en: 'coffee', w: ['coffee', 'kaafi', 'कॉफी', 'कॉफ़ी'] },
  colddrink: { hi: 'कोल्ड ड्रिंक', mr: 'कोल्ड ड्रिंक', en: 'cold drink', w: ['pepsi', 'coke', 'cola', 'sprite', 'frooti', 'thumsup', 'sharbat', 'शरबत', 'पेप्सी', 'कोक', 'फ्रूटी', 'colddrink', 'softdrink'] },
  shampoo: { hi: 'शैम्पू', mr: 'शाम्पू', en: 'shampoo', w: ['shampoo', 'शैम्पू', 'शाम्पू', 'शेम्पू'] },
  battery: { hi: 'बैटरी', mr: 'बॅटरी', en: 'battery', w: ['battery', 'बैटरी', 'बॅटरी', 'cell', 'सेल'] },
  bulb: { hi: 'बल्ब', mr: 'बल्ब', en: 'bulb', w: ['bulb', 'बल्ब', 'tubelight', 'ट्यूबलाइट', 'led'] },
  recharge: { hi: 'रिचार्ज', mr: 'रिचार्ज', en: 'recharge', w: ['recharge', 'रिचार्ज', 'रीचार्ज', 'sim', 'सिम'] },
  medicine: { hi: 'दवाई', mr: 'औषध', en: 'medicine', w: ['dawai', 'davai', 'dawa', 'dava', 'दवाई', 'दवा', 'औषध', 'aushadh', 'goli', 'गोली', 'गोळी', 'tablet', 'medicine', 'crocin', 'paracetamol', 'syrup', 'सिरप'] },
  kerosene: { hi: 'केरोसिन', mr: 'रॉकेल', en: 'kerosene', w: ['kerosene', 'ghasleet', 'घासलेट', 'केरोसिन', 'rockel', 'रॉकेल', 'cylinder', 'सिलेंडर', 'petrol', 'पेट्रोल', 'diesel', 'डीजल', 'डिझेल'] },
  fertilizer: { hi: 'खाद', mr: 'खत', en: 'fertilizer', w: ['khad', 'खाद', 'खत', 'urea', 'यूरिया', 'युरिया', 'fertilizer', 'beej', 'बीज', 'बियाणे', 'biyane', 'seeds', 'chara', 'चारा', 'khali', 'खली', 'pashuahar', 'feed'] },
  cement: { hi: 'सीमेंट', mr: 'सिमेंट', en: 'hardware', w: ['cement', 'सीमेंट', 'सिमेंट', 'keel', 'कील', 'खिळे', 'khile', 'nails', 'paint', 'पेंट', 'pipe', 'पाइप', 'wire', 'वायर', 'taar', 'तार', 'hardware'] },
  stationery: { hi: 'कॉपी-पेन', mr: 'वही-पेन', en: 'stationery', w: ['pen', 'पेन', 'pencil', 'पेंसिल', 'पेन्सिल', 'notebook', 'vahi', 'वही', 'kapi', 'कॉपी'] },
  vegetables: { hi: 'सब्ज़ी', mr: 'भाजी', en: 'vegetables', w: ['sabzi', 'sabji', 'सब्जी', 'सब्ज़ी', 'भाजी', 'bhaji', 'tamatar', 'टमाटर', 'tomato', 'टोमॅटो', 'mirchi', 'मिर्ची', 'मिरची', 'lahsun', 'लहसुन', 'लसूण', 'adrak', 'अदरक', 'आले', 'dhaniya', 'धनिया'] },
  fruits: { hi: 'फल', mr: 'फळे', en: 'fruits', w: ['kela', 'केला', 'केले', 'केळी', 'banana', 'seb', 'सेब', 'apple', 'phal', 'फल', 'फळ', 'फळे', 'aam', 'आम', 'आंबा', 'santra', 'संतरा'] },
  tobacco: { hi: 'बीड़ी', mr: 'बिडी', en: 'tobacco', w: ['beedi', 'bidi', 'बीड़ी', 'बीडी', 'बिडी', 'cigarette', 'सिगरेट', 'सिगारेट', 'gutkha', 'गुटखा', 'tambaku', 'तंबाकू', 'तंबाखू'] },
  spices: { hi: 'मसाला', mr: 'मसाला', en: 'spices', w: ['masala', 'मसाला', 'haldi', 'हल्दी', 'हळद', 'halad', 'jeera', 'जीरा', 'जिरे', 'rai', 'राई', 'mohri', 'मोहरी'] },
  cash: { hi: 'नकद', mr: 'रोख', en: 'cash', w: ['cash', 'कैश', 'कॅश', 'nakad', 'नकद', 'rokh', 'रोख', 'rokda', 'रोकड़ा'] },
};
const CURRENCY_BASE = ['rs', 'rupaye', 'rupaiye', 'rupay', 'rupee', 'rupees', 'rupya', 'rupiya', 'rupaya', 'rupe', 'inr', 'रुपये', 'रुपए', 'रूपये', 'रुपया', 'रुपयांचे', 'रुपयाचे', 'रु', '₹'];
const CREDIT_BASE = ['udhaar', 'udhar', 'udhari', 'उधार', 'उधारी', 'likh', 'likho', 'likhna', 'लिख', 'लिखो', 'लिखना', 'लिहा', 'लिही', 'liha', 'lihi', 'lihun', 'credit', 'khate', 'khata', 'खाते', 'खाता', 'naave', 'नावे', 'baaki', 'बाकी'];
const PAYMENT_BASE = ['jama', 'जमा', 'paid', 'pay', 'payment', 'bhare', 'bharle', 'bharla', 'भरले', 'भरला', 'भरे', 'mile', 'mila', 'मिले', 'मिला', 'मिळाले', 'milale', 'milale', 'wapas', 'vapas', 'वापस', 'परत', 'parat', 'chukaya', 'chukaye', 'चुकाया', 'चुकाए', 'received', 'returned', 'cleared'];
const GAVE_BASE = ['diye', 'diya', 'dile', 'dila', 'दिए', 'दिये', 'दिया', 'दिले', 'दिला', 'gave'];
const QUERY_BASE = ['kitna', 'kitne', 'kitni', 'kiti', 'किती', 'कितना', 'कितने', 'कितनी', 'balance', 'how', 'much', 'owe', 'owes', 'hisab', 'hisaab', 'हिसाब', 'हिशोब', 'hishob', 'kya'];
const TODAY_BASE = ['aaj', 'आज', 'today'];
const CONFIRM_BASE = ['haan', 'han', 'ha', 'haa', 'हाँ', 'हां', 'हा', 'ho', 'हो', 'yes', 'ok', 'okay', 'theek', 'ठीक', 'thik', 'barobar', 'बरोबर', 'sahi', 'सही', 'confirm', 'save', 'chalega', 'चलेगा', 'chalel', 'चालेल', 'bilkul'];
const CANCEL_BASE = ['nahi', 'nahin', 'नहीं', 'नही', 'nako', 'नको', 'naahi', 'नाही', 'no', 'cancel', 'galat', 'गलत', 'chuk', 'चूक', 'radd', 'रद्द'];
const HONOR_BASE = ['bhau', 'भाऊ', 'bhai', 'भाई', 'ji', 'जी', 'kaka', 'काका', 'kaki', 'काकी', 'tai', 'ताई', 'mavshi', 'मावशी', 'didi', 'दीदी', 'bhaiya', 'bhaiyya', 'भैया', 'dada', 'दादा', 'seth', 'सेठ', 'saheb', 'sahab', 'साहेब', 'साहब', 'anna', 'अण्णा', 'mama', 'मामा', 'mami', 'मामी', 'aaji', 'आजी', 'ajoba', 'आजोबा', 'aunty', 'uncle', 'bai', 'बाई', 'mr', 'mrs', 'shri', 'श्री', 'shrimati'];
export const VERBS_BEFORE_DO = ['likh', 'likho', 'de', 'kar', 'karo', 'rakh', 'daal', 'dal', 'bata', 'bol', 'लिख', 'दे', 'कर', 'रख', 'डाल', 'बता', 'बोल', 'chadha', 'चढ़ा', 'jod', 'जोड़'];
const STOP_BASE = ['ko', 'ka', 'ki', 'ke', 'ne', 'hai', 'he', 'h', 'mein', 'me', 'main', 'mai', 'lo', 'le', 'aur', 'or', 'ani', 'aani', 'and', 'va', 'for', 'of', 'to', 'the', 'a', 'an', 'on', 'in', 'is', 'add', 'write', 'give', 'gave', 'account', 'la', 'na', 'che', 'chi', 'cha', 'chya', 'ahe', 'aahe', 'aahet', 'madhe', 'madhye', 'var', 'kar', 'karo', 'kara', 'karun', 'taka', 'takaa', 'de', 'dena', 'do', 'please', 'plz', 'bhi', 'pan', 'bata', 'batao', 'bol', 'bolo', 'sang', 'sanga', 'sangaa', 'gaya', 'gayi', 'gela', 'geli', 'diya', 'abhi', 'ata', 'aata', 'ho', 'gaye', 'se', 'kal', 'yaa', 'ya', 'uska', 'uske', 'tyacha', 'tyache', 'tichya', 'yanche', 'yanchi', 'saman', 'samaan', 'सामान', 'माल', 'maal', 'total', 'sab', 'mila', 'rakh', 'rakho', 'daal', 'dalo', 'jod', 'jodo', 'chadha', 'chadhao', 'aaya', 'aayi', 'ahe', 'aahe', 'tumhi', 'aap', 'mujhe', 'mala',
  'को', 'का', 'की', 'के', 'ने', 'है', 'हैं', 'में', 'मे', 'लो', 'ले', 'और', 'आणि', 'व', 'ला', 'ना', 'चे', 'ची', 'चा', 'च्या', 'आहे', 'आहेत', 'मध्ये', 'वर', 'कर', 'करो', 'करा', 'करून', 'टाका', 'दे', 'देना', 'दो', 'भी', 'पण', 'बता', 'बताओ', 'बोल', 'बोलो', 'सांग', 'सांगा', 'गया', 'गई', 'गेला', 'गेली', 'अभी', 'आता', 'से', 'कल', 'उसका', 'उसके', 'त्याचे', 'त्याचा', 'यांचे', 'यांची', 'टोटल', 'सब', 'रख', 'रखो', 'डाल', 'डालो', 'जोड़', 'जोड़ो', 'आया', 'आई', 'तुम्ही', 'आप', 'मुझे', 'मला', 'लिए', 'लिये', 'साठी', 'sathi', 'liye', 'liya', 'लिया', 'घेतले', 'ghetle', 'nela', 'नेला', 'le gaya', 'zala', 'झाला', 'jhala', 'hua', 'हुआ', 'ho gaya'];

// ---------- the eight other languages, in their own scripts ----------
// Words as Google / Apple / Sarvam speech recognition writes them, colloquial forms first, plus the English and Hindi
// loanwords shopkeepers mix in (udhaar, jama, baaki, customer) spelled in the script. Latin "udhaar", "jama", "rupaye"
// inside a native sentence already match the lists above.
//   credit  goods / money given on credit;  due  "baaki / khata" words that mean credit in an entry but balance in a question
//   pay     money received (firm);  gave  "gave" verbs: a payment unless the customer is marked as receiver (dative)
//   to / by  separate words marking the receiver (Hindi "ko") or the giver (Hindi "ne")
//   dative / ergative  the same fused onto the name (রমেশকে, ரமேஷுக்கு, રમેશને; ઇમરાને "Imran (gave)")
//   suffix  other endings stripped when matching a name (genitive, honorific)
//   poss / kaOnly  case words that can follow a customer number ("7-কে 200 ধার", "7-এর কত বাকি"); kaOnly are genitive only
//   ord  ordinal endings after a digit ("7ஆம்", "7వ", "7ನೇ")
export const NATIVE = {
  bn: {
    credit: 'ধার ধারে ধারি উধার উধারি লেখো লেখ লিখে লিখুন লিখো লিখে রাখো ক্রেডিট',
    due: 'বাকি বাকী বাকিতে খাতায় খাতাতে খাতা',
    pay: 'জমা শোধ পরিশোধ ফেরত পেয়েছি পেলাম পেমেন্ট',
    gave: 'দিয়েছে দিয়েছেন দিলেন দিল দিলো দিয়েছি দিলাম দিয়েছিল',
    query: 'কত কতো কতটা ব্যালেন্স হিসাব হিসেব',
    today: 'আজ আজকে আজকের আজকেই',
    week: 'সপ্তাহ সপ্তাহের সপ্তাহে হপ্তা হপ্তার হপ্তায়',
    month: 'মাস মাসের মাসে',
    yes: 'হ্যাঁ হাঁ হ্যা ঠিক আচ্ছা ওকে সেভ একদম সঠিক',
    no: 'না নাহ বাতিল ভুল ক্যানসেল ক্যান্সেল',
    honor: 'দা দাদা দিদি দি বাবু কাকু কাকা কাকিমা মাসি মাসিমা ভাই জি বৌদি সাহেব স্যার ম্যাডাম শ্রী শ্রীমতী',
    stop: 'আর ও এবং এর র কে টা টি করো করুন করে করেছে দাও দিন দিয়ে হবে আছে হয়েছে হলো হল আমার ওর ওনার তার এখন এই ওই জন্য থেকে আমি উনি বলো বলুন রাখো রাখুন নাও একটু প্লিজ চাই মাল জিনিস গেছে নিয়েছে নিল নিলেন নিয়ে তো যে',
    newW: 'নতুন নূতন নয়া', cust: 'খদ্দের গ্রাহক কাস্টমার খরিদ্দার', reg: 'রেজিস্টার নথিভুক্ত',
    numRef: 'নম্বর নম্বরের নম্বরকে নম্বরে নাম্বার নাম্বারের নং', phone: 'ফোন মোবাইল নম্বর নাম্বার',
    remind: 'মনে তাগাদা রিমাইন্ডার মেসেজ হোয়াটসঅ্যাপ', undo: 'মুছে মুছো মোছো আনডু কেটে কাটো সরাও সরিয়ে',
    open: 'খোলো খুলুন খোল দেখাও দেখান', all: 'সবার সকলের সবাই মোট টোটাল সব',
    close: 'বন্ধ শেষ ক্লোজ', day: 'দিন দিনের দোকান দোকানের', hisaab: 'হিসাব হিসেব খাতা', help: 'সাহায্য হেল্প', cal: 'ক্যালেন্ডার',
    verbs: 'করো করুন পাঠাও পাঠান দাও দিন নাম আছে প্লিজ একটু করিয়ে করাও',
    poss: 'কে এর র', kaOnly: 'এর র', to: 'কে', by: '', ord: 'নং তম',
    cur: 'টাকা টাকার টাকায় টাকাটা রুপি', goods: 'জিনিস',
    suffix: 'এর ের র দের বাবু দা দি ভাই জি কাকু', dative: 'কে', ergative: '',
  },
  ta: {
    credit: 'கடன் கடனா கடனாக கடனுக்கு கடனில் எழுது எழுதுங்க எழுதுங்கள் எழுதிக்கோ எழுதிக்கொள் எழுதிக்கோங்க போடு போடுங்க போட்டுக்கோ கிரெடிட்',
    due: 'பாக்கி கணக்குல கணக்கில் அக்கவுண்ட்ல',
    pay: 'வரவு ஜமா கட்டினார் கட்டினாரு கட்டினான் கட்டினாள் கட்டுனாரு கட்டுனாங்க கட்டினாங்க கட்டிட்டாரு கட்டிட்டாங்க செலுத்தினார் செலுத்தினாங்க திருப்பி தந்தார் தந்தாரு தந்தாங்க தந்தான் தந்தாள் பேமெண்ட்',
    gave: 'கொடுத்தார் கொடுத்தாரு கொடுத்தாங்க கொடுத்தான் கொடுத்தாள் குடுத்தார் குடுத்தாரு குடுத்தாங்க குடுத்தான் கொடுத்தேன் குடுத்தேன் கொடுத்திருக்காரு',
    query: 'எவ்வளவு எவ்ளோ எவ்வளோ எத்தனை எம்புட்டு பேலன்ஸ் கணக்கு',
    today: 'இன்று இன்னைக்கு இன்னிக்கு இன்றைய இன்றைக்கு',
    week: 'வாரம் வார வாரத்து வாரத்தோட வாரத்தின் வாரத்துல',
    month: 'மாசம் மாதம் மாச மாத மாசத்து மாதத்தின் மாசத்தோட மாசத்துல',
    yes: 'ஆமா ஆமாம் சரி ஓகே சரிதான் ஆம் கரெக்ட் சேவ்',
    no: 'இல்ல இல்லை வேண்டாம் வேணாம் தப்பு தவறு கேன்சல் ரத்து',
    honor: 'அண்ணா அண்ணே அண்ணன் அக்கா சார் அம்மா ஐயா அய்யா தம்பி மேடம் மாமா பாட்டி தாத்தா திரு திருமதி',
    stop: 'அவர் அவருக்கு அவங்க அவங்களுக்கு இந்த அந்த நான் என் பண்ணு பண்ணுங்க இருக்கு இருக்கா ஆச்சு கொஞ்சம் சொல்லு சொல்லுங்க மற்றும் உம் க்கு கு உக்கு ஓட உடைய சாமான் பொருள் வாங்கினார் வாங்கினாரு வாங்கிட்டு வாங்கினாங்க ல அது இது என்ன தான் மேல',
    newW: 'புது புதிய புதுசா நியூ', cust: 'வாடிக்கையாளர் கஸ்டமர் வாடிக்கையாளரு ஆள்', reg: 'ரெஜிஸ்டர் பதிவு',
    numRef: 'நம்பர் நம்பரு நம்பருக்கு நம்பர்க்கு நம்பரோட எண் நெம்பர்', phone: 'போன் ஃபோன் மொபைல் நம்பர்',
    remind: 'நினைவூட்டு நினைவூட்டல் ஞாபகப்படுத்து ஞாபகம் ரிமைண்டர் மெசேஜ் வாட்ஸ்அப் நினைவு', undo: 'அழி அழிச்சிடு அழிங்க நீக்கு நீக்கிடு அன்டு வெட்டு',
    open: 'திற திறங்க காட்டு காட்டுங்க காமி காமிங்க', all: 'எல்லாரும் எல்லாருக்கும் எல்லாருடைய எல்லோருடைய எல்லாரோட மொத்தம் மொத்த டோட்டல் எல்லா',
    close: 'முடி முடிங்க முடிச்சிடு முடிஞ்சது முடிந்தது மூடு க்ளோஸ்', day: 'நாள் நாளோட கடை கடையை கடைய', hisaab: 'கணக்கு கணக்க கணக்கை', help: 'உதவி ஹெல்ப்', cal: 'காலண்டர் நாள்காட்டி',
    verbs: 'பண்ணு பண்ணுங்க அனுப்பு அனுப்புங்க காட்டு பெயர் பேரு இருக்கு சேர் சேருங்க ப்ளீஸ் கொஞ்சம்',
    poss: 'க்கு கு உக்கு ஓட உடைய இடம்', kaOnly: 'ஓட உடைய', to: 'க்கு கு உக்கு', by: '', ord: 'ஆம் வது ஆவது',
    cur: 'ரூபாய் ரூபா ரூவா ரூபாய்க்கு ரூபாக்கு ரூபாயை ருபாய்', goods: 'சாமான்',
    suffix: 'ஓட ோட உடைய ுடைய இன் ின் அண்ணா அக்கா சார் கிட்ட இடம் ிடம் விடம் யிடம்', dative: 'க்கு ுக்கு உக்கு வுக்கு யுக்கு கு', ergative: '',
  },
  te: {
    credit: 'అప్పు ఉద్దెర ఉద్ధెర ఉద్దర ఉధార్ అరువు రాయి రాయండి రాసుకో రాసుకోండి రాసి క్రెడిట్',
    due: 'బాకీ బాకి ఖాతాలో ఖాతా లెక్కలో',
    pay: 'కట్టాడు కట్టారు కట్టింది చెల్లించాడు చెల్లించారు చెల్లించింది జమ జమా తిరిగి వాపస్ పేమెంట్',
    gave: 'ఇచ్చాడు ఇచ్చారు ఇచ్చింది ఇచ్చాను ఇచ్చిండు ఇచ్చిండ్రు',
    query: 'ఎంత ఎంతా ఎన్ని బ్యాలెన్స్ లెక్క హిసాబు ఎంతుంది',
    today: 'ఈరోజు ఇవాళ ఇయ్యాల నేడు రోజు ఈనాడు',
    week: 'వారం వారము వారంలో వారపు వారానికి',
    month: 'నెల నెలలో నెల్లో నెలకు నెలది',
    yes: 'అవును ఔను సరే సరి ఓకే కరెక్ట్ అలాగే హా సేవ్',
    no: 'వద్దు కాదు లేదు తప్పు క్యాన్సిల్ రద్దు వద్దులే',
    honor: 'గారు అన్న అన్నా అక్క సార్ అమ్మ అయ్యా బాబు తమ్ముడు మామ శ్రీ',
    stop: 'ఈ ఆ అతను ఆమె వాళ్ళు ఆయన ఆయనకు నేను నా చేయి చేయండి చెయ్యి ఉంది ఉన్నాయి అయింది చెప్పు చెప్పండి కొంచెం మరియు ఇంకా కి కు కీ లో ది యొక్క సామాను తీసుకున్నాడు తీసుకున్నారు తీసుకెళ్ళాడు వ కోసం',
    newW: 'కొత్త కొత్తగా న్యూ', cust: 'కస్టమర్ ఖాతాదారు ఖాతాదారుడు గిరాకీ వినియోగదారు', reg: 'రిజిస్టర్ నమోదు',
    numRef: 'నంబర్ నంబరు నెంబర్ నెంబరు నంబర్కి నంబరుకు', phone: 'ఫోన్ మొబైల్ నంబర్ నంబరు నెంబర్',
    remind: 'గుర్తు గుర్తుచేయి గుర్తుచెయ్యి రిమైండర్ మెసేజ్ వాట్సాప్', undo: 'తీసేయి తీసెయ్యి తొలగించు అన్డు కొట్టేయి చెరిపేయి',
    open: 'తెరువు తెరవండి చూపించు చూపించండి చూపు', all: 'అందరి అందరికీ అందరూ అందరిది మొత్తం టోటల్ అన్ని',
    close: 'ముగించు ముగించండి ముగిసింది మూసేయి మూసెయ్యి బంద్ క్లోజ్ అయిపోయింది', day: 'రోజు దినం షాపు అంగడి దుకాణం కొట్టు', hisaab: 'లెక్క లెక్కలు హిసాబు ఖాతా', help: 'సహాయం సాయం హెల్ప్', cal: 'క్యాలెండర్',
    verbs: 'చేయి చేయండి చెయ్యి పంపు పంపండి పంపించు చూపించు పేరు ఉంది ప్లీజ్ కొంచెం కలుపు చేర్చు పెట్టు',
    poss: 'కి కు కీ ది యొక్క', kaOnly: 'ది యొక్క', to: 'కి కు కీ', by: '', ord: 'వ వది',
    cur: 'రూపాయలు రూపాయి రూపాయిలు రూపాయల రూపాయలకు రూపాయిల రూ', goods: 'సామాను',
    suffix: 'ది గారు గారిది లో', dative: 'కి కు కీ గారికి ుకు ికి', ergative: '',
  },
  gu: {
    credit: 'ઉધાર ઉધારે ઉધારી લખો લખી લખજો લખ ક્રેડિટ',
    due: 'બાકી ખાતે ખાતામાં ખાતું',
    pay: 'જમા ચૂકવ્યા ચૂકવ્યું ચૂકવી ચુકવ્યા ભર્યા ભર્યું પાછા મળ્યા મળ્યું પેમેન્ટ',
    gave: 'આપ્યા આપ્યું આપ્યો આપી આપ્યાં દીધા દીધું આપેલા',
    query: 'કેટલા કેટલું કેટલો કેટલી બેલેન્સ હિસાબ',
    today: 'આજ આજે આજનો આજનું આજના આજની',
    week: 'અઠવાડિયું અઠવાડિયા અઠવાડિયાનો અઠવાડિયાનું અઠવાડિયામાં વીક',
    month: 'મહિનો મહિના મહિનાનો મહિનાનું મહિનામાં માસ',
    yes: 'હા હાં બરાબર ઠીક ઓકે સાચું સાચી હો સેવ ચાલશે',
    no: 'ના નહીં નહિ નથી ખોટું રદ કેન્સલ',
    honor: 'ભાઈ ભાઇ બેન બહેન કાકા કાકી જી શેઠ સાહેબ માસી મામા દાદા ભાભી શ્રી',
    stop: 'અને ને નો ની નું છે હતા હતું કરો કરી કરજો દો આપો આ તે મારે હું એનો એના એમના બોલો કહો જરા સામાન માલ માં પર થી લઈ લીધું લીધા ગયા ગયો',
    newW: 'નવો નવા નવું નવી ન્યૂ', cust: 'ગ્રાહક કસ્ટમર ઘરાક', reg: 'રજિસ્ટર નોંધણી',
    numRef: 'નંબર નંબરને નંબરના નંબરનો નંબરનું નંબરની', phone: 'ફોન મોબાઈલ મોબાઇલ નંબર',
    remind: 'યાદ રિમાઇન્ડર રીમાઇન્ડર મેસેજ વોટ્સએપ ઉઘરાણી', undo: 'કાઢી કાઢો હટાવો ભૂંસો ભૂંસી અનડુ અનડૂ ડીલીટ',
    open: 'ખોલો બતાવો દેખાડો', all: 'બધા બધાનું બધાના બધાનો બધું કુલ ટોટલ',
    close: 'બંધ પૂરો પૂરું ખતમ સમાપ્ત', day: 'દિવસ દિવસનો દુકાન', hisaab: 'હિસાબ', help: 'મદદ હેલ્પ', cal: 'કેલેન્ડર',
    verbs: 'કરો કરજો મોકલો બતાવો નામ છે ખાતું જરા પ્લીઝ ઉમેરો અપાવો કરાવો',
    poss: 'ને નો ની નું ના', kaOnly: 'નો ની નું ના', to: 'ને', by: '', ord: 'મો મા',
    cur: 'રૂપિયા રૂપિયો રૂપિયાનો રૂપિયાનું રૂપિયાની રૂપિયાના રૂ', goods: 'સામાન',
    suffix: 'નો ની નું ના ભાઈ ભાઇ બેન જી માં', dative: 'ને', ergative: 'ે એ',
  },
  kn: {
    credit: 'ಸಾಲ ಸಾಲದ ಸಾಲಕ್ಕೆ ಉದ್ರಿ ಉದ್ರೀ ಉಧಾರಿ ಬರೆ ಬರಿ ಬರೆಯಿರಿ ಬರ್ಕೊಳ್ಳಿ ಬರೆದುಕೊಳ್ಳಿ ಕ್ರೆಡಿಟ್',
    due: 'ಬಾಕಿ ಖಾತೆಗೆ ಖಾತೆಯಲ್ಲಿ ಲೆಕ್ಕಕ್ಕೆ',
    pay: 'ಜಮಾ ಕಟ್ಟಿದರು ಕಟ್ಟಿದ ಕಟ್ಟಿದ್ರು ಕಟ್ಟಿದಳು ಕಟ್ಟಿದ್ದಾರೆ ಪಾವತಿ ವಾಪಸ್ ಹಿಂತಿರುಗಿಸಿದರು ಪೇಮೆಂಟ್',
    gave: 'ಕೊಟ್ಟರು ಕೊಟ್ಟ ಕೊಟ್ಟಳು ಕೊಟ್ರು ಕೊಟ್ಟಿದ್ದಾರೆ ಕೊಟ್ಟೆ ಕೊಟ್ಟಿದ್ದೇನೆ ಕೊಟ್ಟನು',
    query: 'ಎಷ್ಟು ಎಷ್ಟಿದೆ ಎಷ್ಟಾಯ್ತು ಬ್ಯಾಲೆನ್ಸ್ ಲೆಕ್ಕ',
    today: 'ಇವತ್ತು ಇಂದು ಇವತ್ತಿನ ಇಂದಿನ ಈವತ್ತು',
    week: 'ವಾರ ವಾರದ ವಾರದಲ್ಲಿ ವಾರಕ್ಕೆ',
    month: 'ತಿಂಗಳು ತಿಂಗಳ ತಿಂಗಳಿನ ತಿಂಗಳಲ್ಲಿ',
    yes: 'ಹೌದು ಸರಿ ಓಕೆ ಆಯ್ತು ಹೂಂ ಹಾ ಸರಿಯಾಗಿದೆ ಕರೆಕ್ಟ್ ಸೇವ್',
    no: 'ಬೇಡ ಇಲ್ಲ ಅಲ್ಲ ತಪ್ಪು ಕ್ಯಾನ್ಸಲ್ ರದ್ದು',
    honor: 'ಅಣ್ಣ ಅಣ್ಣಾ ಅಕ್ಕ ಸಾರ್ ಸರ್ ಅಮ್ಮ ಅವರು ಅಪ್ಪ ಮಾವ ಅಜ್ಜಿ ಶ್ರೀ',
    stop: 'ಮತ್ತು ಅವರಿಗೆ ಅವನು ಅವಳು ಅವನಿಗೆ ಈ ಆ ನಾನು ನನ್ನ ಮಾಡು ಮಾಡಿ ಇದೆ ಆಯಿತು ಹೇಳು ಹೇಳಿ ಸ್ವಲ್ಪ ಸಾಮಾನು ಗೆ ಕ್ಕೆ ದು ರ ಅವರ ನೇ ತಗೊಂಡ್ರು ತೆಗೆದುಕೊಂಡರು ಹಾಕಿ ಹಾಕು',
    newW: 'ಹೊಸ ಹೊಸದಾಗಿ ನ್ಯೂ', cust: 'ಗ್ರಾಹಕ ಗ್ರಾಹಕರು ಕಸ್ಟಮರ್ ಗಿರಾಕಿ', reg: 'ರಿಜಿಸ್ಟರ್ ನೋಂದಣಿ',
    numRef: 'ನಂಬರ್ ನಂಬರ್ಗೆ ನಂಬರಿಗೆ ನಂಬರ ನಂಬರಿನ ನಂಬ್ರ ಸಂಖ್ಯೆ', phone: 'ಫೋನ್ ಮೊಬೈಲ್ ನಂಬರ್',
    remind: 'ನೆನಪಿಸು ನೆನಪಿಸಿ ನೆನಪು ಜ್ಞಾಪಿಸು ರಿಮೈಂಡರ್ ಮೆಸೇಜ್ ವಾಟ್ಸಾಪ್', undo: 'ತೆಗೆ ತೆಗೆಯಿರಿ ತೆಗೆದುಹಾಕು ಅಳಿಸು ಅಳಿಸಿ ಅಂಡು ಡಿಲೀಟ್',
    open: 'ತೆರೆ ತೆರೆಯಿರಿ ತೋರಿಸು ತೋರಿಸಿ', all: 'ಎಲ್ಲರ ಎಲ್ಲಾ ಎಲ್ಲರದು ಒಟ್ಟು ಟೋಟಲ್ ಎಲ್ಲರೂ',
    close: 'ಮುಗಿಸು ಮುಗಿಸಿ ಮುಗಿತು ಮುಗೀತು ಮುಗಿಯಿತು ಬಂದ್ ಕ್ಲೋಸ್ ಮುಚ್ಚು ಮುಚ್ಚಿ', day: 'ದಿನ ದಿನದ ಅಂಗಡಿ', hisaab: 'ಲೆಕ್ಕ ಹಿಸಾಬು', help: 'ಸಹಾಯ ಹೆಲ್ಪ್', cal: 'ಕ್ಯಾಲೆಂಡರ್',
    verbs: 'ಮಾಡು ಮಾಡಿ ಕಳುಹಿಸು ಕಳಿಸಿ ಕಳುಹಿಸಿ ತೋರಿಸು ಹೆಸರು ಇದೆ ಪ್ಲೀಸ್ ಸೇರಿಸಿ ಸೇರಿಸು',
    poss: 'ಗೆ ಕ್ಕೆ ಅವರ ದು ರ', kaOnly: 'ಅವರ ದು ರ', to: 'ಗೆ ಕ್ಕೆ ಗೇ', by: '', ord: 'ನೇ ನೆ',
    cur: 'ರೂಪಾಯಿ ರೂಪಾಯಿಗಳು ರೂಪಾಯಿಯ ರೂಪಾಯಿಗೆ ರೂ ರುಪಾಯಿ', goods: 'ಸಾಮಾನು',
    suffix: 'ಅವರ ಅವರು ಅವರದು ಅಣ್ಣ ರ ದು', dative: 'ಗೆ ಿಗೆ ಕ್ಕೆ ಅವರಿಗೆ ಗೇ ಇಗೆ', ergative: '',
  },
  or: {
    credit: 'ଧାର ଧାରରେ ଉଧାର ଲେଖ ଲେଖିଦିଅ ଲେଖନ୍ତୁ ଲେଖି କ୍ରେଡିଟ',
    due: 'ବାକି ବାକୀ ଖାତାରେ ଖାତା',
    pay: 'ଜମା ଶୁଝିଲେ ଶୁଝିଲା ଫେରାଇଲେ ଫେରସ୍ତ ପାଇଲି ପେମେଣ୍ଟ ପରିଶୋଧ',
    gave: 'ଦେଲେ ଦେଲା ଦେଇଛନ୍ତି ଦେଇଛି ଦେଲି ଦେଇଗଲେ',
    query: 'କେତେ କେତେକ ବାଲାନ୍ସ ହିସାବ',
    today: 'ଆଜି ଆଜିର ଆଜିକା ଆଜିକାର',
    week: 'ସପ୍ତାହ ସପ୍ତାହର ସପ୍ତାହରେ ହପ୍ତା ହପ୍ତାର',
    month: 'ମାସ ମାସର ମାସରେ',
    yes: 'ହଁ ହଉ ଠିକ ଓକେ ସେଭ ଆଚ୍ଛା',
    no: 'ନା ନାହିଁ ଭୁଲ ବାତିଲ କ୍ୟାନସେଲ',
    honor: 'ଭାଇ ଅପା ବାବୁ ନାନୀ ମଉସା ମାଉସୀ ଦାଦା ଜି ସାର ଶ୍ରୀ ଭାଉଜ',
    stop: 'ଆଉ ଓ ଏବଂ ର କୁ ଟି କର କରନ୍ତୁ ଦିଅ ଦିଅନ୍ତୁ ଅଛି ହେଲା ମୋର ତାଙ୍କ ତାଙ୍କୁ ଏହି ସେ ମୁଁ କୁହ କହ ଟିକେ ଜିନିଷ ରେ ନେଲେ ନେଇଛନ୍ତି ଦରକାର',
    newW: 'ନୂଆ ନୂତନ ନ୍ୟୁ', cust: 'ଗ୍ରାହକ କଷ୍ଟମର ଗରାଖ', reg: 'ରେଜିଷ୍ଟର ପଞ୍ଜୀକରଣ',
    numRef: 'ନମ୍ବର ନମ୍ବରକୁ ନମ୍ବରର ନମ୍ବରରେ', phone: 'ଫୋନ ମୋବାଇଲ ନମ୍ବର',
    remind: 'ମନେ ମନେପକାଅ ରିମାଇଣ୍ଡର ମେସେଜ ହ୍ୱାଟସଆପ ତାଗିଦ', undo: 'ହଟାଅ ହଟାନ୍ତୁ ଲିଭାଅ ଅନଡୁ କାଟିଦିଅ ଡିଲିଟ',
    open: 'ଖୋଲ ଖୋଲନ୍ତୁ ଦେଖାଅ ଦେଖାନ୍ତୁ', all: 'ସମସ୍ତ ସମସ୍ତଙ୍କ ସମସ୍ତଙ୍କର ମୋଟ ସବୁ ଟୋଟାଲ',
    close: 'ବନ୍ଦ ଶେଷ କ୍ଲୋଜ', day: 'ଦିନ ଦିନର ଦୋକାନ', hisaab: 'ହିସାବ ଖାତା', help: 'ସାହାଯ୍ୟ ହେଲ୍ପ', cal: 'କ୍ୟାଲେଣ୍ଡର',
    verbs: 'କର କରନ୍ତୁ ପଠାଅ ପଠାନ୍ତୁ ଦେଖାଅ ନାମ ଅଛି ଦିଅ ପକାଅ',
    poss: 'ର କୁ ଙ୍କ ଙ୍କୁ ଙ୍କର', kaOnly: 'ର ଙ୍କ ଙ୍କର', to: 'କୁ ଙ୍କୁ', by: '', ord: 'ତମ',
    cur: 'ଟଙ୍କା ଟଙ୍କାର ଟଙ୍କାରେ ଟଙ୍କାକୁ ଟଙ୍କାଟା ରୁପି', goods: 'ଜିନିଷ',
    suffix: 'ର ଙ୍କ ଙ୍କର ଭାଇ ବାବୁ ଅପା ରେ', dative: 'କୁ ଙ୍କୁ', ergative: '',
  },
  ml: {
    credit: 'കടം കടമായി കടമാക്കി പറ്റ് പറ്റിൽ പറ്റായി എഴുത് എഴുതൂ എഴുതിക്കോ എഴുതി എഴുതിവെക്ക് ക്രെഡിറ്റ്',
    due: 'ബാക്കി കണക്കിൽ അക്കൗണ്ടിൽ',
    pay: 'തന്നു അടച്ചു ജമ ജമാ തിരിച്ചുതന്നു തിരിച്ചു പേയ്മെന്റ് തീർത്തു',
    gave: 'കൊടുത്തു കൊടുത്ത് നൽകി',
    query: 'എത്ര എത്രയാ എത്രയാണ് ബാലൻസ് കണക്ക്',
    today: 'ഇന്ന് ഇന്നത്തെ ഇന്നു',
    week: 'ആഴ്ച ആഴ്ചത്തെ ആഴ്ചയിലെ ആഴ്ചയിൽ വാരം',
    month: 'മാസം മാസത്തെ മാസത്തിലെ മാസത്തിൽ',
    yes: 'അതെ ശരി ഓക്കേ ഓകെ ഉവ്വ് ആ ആം സേവ് ശരിയാണ്',
    no: 'വേണ്ട ഇല്ല അല്ല തെറ്റ് ക്യാൻസൽ റദ്ദ്',
    honor: 'ചേട്ടൻ ചേട്ടാ ചേച്ചി ഇക്ക ഇത്ത സാർ അമ്മ മാമൻ അച്ചായൻ ശ്രീ',
    stop: 'ഉം പിന്നെ അയാൾ അയാൾക്ക് ഈ ഞാൻ എന്റെ ചെയ്യ് ചെയ്യൂ ഉണ്ട് ആയി പറയ് പറയൂ കുറച്ച് സാധനം ന്റെ ക്ക് ന് ഇൽ ൽ വാങ്ങി കൊണ്ടുപോയി',
    newW: 'പുതിയ പുതുതായി ന്യൂ', cust: 'കസ്റ്റമർ ഉപഭോക്താവ് ആള് ആൾ ഇടപാടുകാരൻ', reg: 'രജിസ്റ്റർ',
    numRef: 'നമ്പർ നമ്പര് നമ്പറിന് നമ്പറിന്റെ', phone: 'ഫോൺ മൊബൈൽ നമ്പർ',
    remind: 'ഓർമ്മിപ്പിക്കുക ഓർമിപ്പിക്ക് ഓർമ്മിപ്പിക്ക് ഓർമ്മപ്പെടുത്ത് റിമൈൻഡർ മെസേജ് വാട്സാപ്പ്', undo: 'മായ്ക്ക് മായ്ക്കൂ കളയ് കളയൂ ഒഴിവാക്ക് അൺഡു ഡിലീറ്റ് വെട്ട്',
    open: 'തുറക്ക് തുറക്കൂ കാണിക്ക് കാണിക്കൂ', all: 'എല്ലാവരുടെ എല്ലാവർക്കും എല്ലാം മൊത്തം ആകെ ടോട്ടൽ',
    close: 'അടയ്ക്ക് അടയ്ക്കൂ അടച്ചു കഴിഞ്ഞു ക്ലോസ് നിർത്ത്', day: 'ദിവസം ദിവസത്തെ കട കടയുടെ', hisaab: 'കണക്ക് കണക്കു', help: 'സഹായം ഹെൽപ്', cal: 'കലണ്ടർ',
    verbs: 'ചെയ്യ് ചെയ്യൂ അയക്ക് അയയ്ക്കൂ കാണിക്ക് പേര് ഉണ്ട് ചേർക്ക് ചേർക്കൂ',
    poss: 'ന് ക്ക് ന്റെ ഉടെ ുടെ ഇന്', kaOnly: 'ന്റെ ഉടെ ുടെ', to: 'ന് ക്ക് ഇന്', by: '', ord: 'ാം',
    cur: 'രൂപ രൂപയ്ക്ക് രൂപയുടെ രൂപാ', goods: 'സാധനം',
    suffix: 'ന്റെ ിന്റെ ുടെ യുടെ ചേട്ടൻ ചേച്ചി ഇക്ക ൽ ിൽ', dative: 'ന് ിന് ക്ക് യ്ക്ക് ക്കു ിനു നു', ergative: '',
  },
  pa: {
    credit: 'ਉਧਾਰ ਉਧਾਰੀ ਲਿਖ ਲਿਖੋ ਲਿਖਦੋ ਕ੍ਰੈਡਿਟ',
    due: 'ਬਾਕੀ ਖਾਤੇ ਖਾਤਾ',
    pay: 'ਜਮ੍ਹਾਂ ਜਮਾਂ ਜਮਾ ਜਮ੍ਹਾ ਮਿਲੇ ਮਿਲਿਆ ਵਾਪਸ ਚੁਕਾਏ ਚੁਕਾਇਆ ਭਰੇ ਪੇਮੈਂਟ',
    gave: 'ਦਿੱਤੇ ਦਿੱਤਾ ਦਿੱਤੀ ਦਿਤੇ ਦਿਤਾ',
    query: 'ਕਿੰਨਾ ਕਿੰਨੇ ਕਿੰਨੀ ਕਿਨੇ ਕਿੰਨਾਂ ਬੈਲੇਂਸ ਹਿਸਾਬ',
    today: 'ਅੱਜ ਅਜ',
    week: 'ਹਫ਼ਤਾ ਹਫ਼ਤੇ ਹਫਤਾ ਹਫਤੇ',
    month: 'ਮਹੀਨਾ ਮਹੀਨੇ',
    yes: 'ਹਾਂ ਹਾਂਜੀ ਠੀਕ ਸਹੀ ਓਕੇ ਬਿਲਕੁਲ ਸੇਵ ਚੱਲੇਗਾ',
    no: 'ਨਹੀਂ ਨਾ ਨਹੀ ਗਲਤ ਗ਼ਲਤ ਰੱਦ ਕੈਂਸਲ',
    honor: 'ਜੀ ਭਾਜੀ ਭਾਈ ਵੀਰ ਵੀਰੇ ਭੈਣਜੀ ਭੈਣ ਸਰਦਾਰ ਬਾਈ ਚਾਚਾ ਤਾਇਆ ਮਾਮਾ ਬੀਬੀ ਸ੍ਰੀ ਸ਼੍ਰੀ',
    stop: 'ਅਤੇ ਤੇ ਦਾ ਦੀ ਦੇ ਨੂੰ ਨੇ ਹੈ ਹਨ ਕਰੋ ਕਰ ਦਿਓ ਇਹ ਉਹ ਮੈਂ ਮੇਰਾ ਉਸਦਾ ਉਹਦਾ ਦੱਸੋ ਜ਼ਰਾ ਸਮਾਨ ਵਿੱਚ ਚ ਗਿਆ ਗਏ ਲਿਆ ਲੈ ਲਏ ਤੋਂ ਵੀ',
    newW: 'ਨਵਾਂ ਨਵੀਂ ਨਵੇਂ ਨਵਾ ਨਿਊ', cust: 'ਗਾਹਕ ਗ੍ਰਾਹਕ ਕਸਟਮਰ', reg: 'ਰਜਿਸਟਰ',
    numRef: 'ਨੰਬਰ ਨੰ', phone: 'ਫ਼ੋਨ ਫੋਨ ਮੋਬਾਈਲ ਨੰਬਰ',
    remind: 'ਯਾਦ ਰਿਮਾਈਂਡਰ ਮੈਸੇਜ ਵਟਸਐਪ ਤਕਾਜ਼ਾ', undo: 'ਹਟਾਓ ਹਟਾ ਮਿਟਾਓ ਮਿਟਾ ਅਨਡੂ ਕੱਟੋ ਡਿਲੀਟ',
    open: 'ਖੋਲ੍ਹੋ ਖੋਲੋ ਖੋਲ੍ਹ ਦਿਖਾਓ ਵਿਖਾਓ', all: 'ਸਾਰੇ ਸਾਰਿਆਂ ਸਭ ਸਭਨਾਂ ਕੁੱਲ ਕੁਲ ਟੋਟਲ',
    close: 'ਬੰਦ ਖਤਮ ਖ਼ਤਮ ਸਮਾਪਤ', day: 'ਦਿਨ ਦੁਕਾਨ ਹੱਟੀ', hisaab: 'ਹਿਸਾਬ', help: 'ਮਦਦ ਹੈਲਪ', cal: 'ਕੈਲੰਡਰ',
    verbs: 'ਕਰੋ ਕਰ ਭੇਜੋ ਭੇਜ ਦਿਖਾਓ ਨਾਮ ਨਾਂ ਹੈ ਜ਼ਰਾ ਜੋੜੋ ਕਰਾਓ ਦਿਵਾਓ',
    poss: 'ਦਾ ਦੀ ਦੇ ਨੂੰ ਨੇ ਵਾਲੇ', kaOnly: 'ਦਾ ਦੀ ਦੇ', to: 'ਨੂੰ', by: 'ਨੇ', ord: 'ਵਾਂ ਵੇਂ',
    cur: 'ਰੁਪਏ ਰੁਪਈਏ ਰੁਪਿਆ ਰੁਪਈਆ ਰੁ', goods: 'ਸਮਾਨ',
    suffix: 'ਜੀ ਭਾਜੀ ਦਾ ਦੀ ਦੇ', dative: 'ਨੂੰ', ergative: 'ਨੇ',
  },
};
export const NATIVE_LANGS = Object.keys(NATIVE);
const split = (s) => String(s || '').split(/\s+/).filter(Boolean);
/** One field of NATIVE for one language, as a list ('ta', 'credit' -> ['கடன்', ...]). */
export const nativeOf = (lang, field) => split(NATIVE[lang]?.[field]);
/** One field of NATIVE across all eight languages. */
export const native = (field) => NATIVE_LANGS.flatMap((l) => nativeOf(l, field));
/** The word for "goods" in each language, for a quantity with no item named. */
export const GOODS = { hi: 'सामान', mr: 'सामान', en: 'goods', ...Object.fromEntries(NATIVE_LANGS.map((l) => [l, NATIVE[l].goods])) };

// Units and common goods in the eight languages: [unit or item key, words...]. Item names show in that language.
const NATIVE_UNITS = {
  kg: 'কেজি কিলো கிலோ కిలో కేజీ કિલો ಕಿಲೋ ಕೆಜಿ କିଲୋ କେଜି കിലോ ਕਿੱਲੋ ਕਿਲੋ',
  g: 'গ্রাম கிராம் గ్రాము గ్రాములు ગ્રામ ಗ್ರಾಂ ଗ୍ରାମ ഗ്രാം ਗ੍ਰਾਮ',
  L: 'লিটার லிட்டர் లీటర్ లీటరు લિટર ಲೀಟರ್ ଲିଟର ലിറ്റർ ਲੀਟਰ',
  packet: 'প্যাকেট பாக்கெட் ప్యాకెట్ પેકેટ ಪ್ಯಾಕೆಟ್ ପ୍ୟାକେଟ പാക്കറ്റ് ਪੈਕਟ ਪੈਕੇਟ',
  dozen: 'ডজন டஜன் డజను డజన్ ડઝન ಡಜನ್ ଡଜନ ഡസൻ ਦਰਜਨ',
  pc: 'টা টি பீஸ் పీస్ નંગ ಪೀಸ್ ଟା പീസ് ਪੀਸ',
  bottle: 'বোতল பாட்டில் బాటిల్ બોટલ ಬಾಟಲ್ ବୋତଲ കുപ്പി ਬੋਤਲ',
};
for (const [u, ws] of Object.entries(NATIVE_UNITS)) UNITS[u].push(...split(ws));
// item key -> { lang: 'name other spellings' }
const NATIVE_ITEMS = {
  rice: { bn: 'চাল', ta: 'அரிசி', te: 'బియ్యం', gu: 'ચોખા', kn: 'ಅಕ್ಕಿ', or: 'ଚାଉଳ', ml: 'അരി', pa: 'ਚੌਲ ਚਾਵਲ' },
  sugar: { bn: 'চিনি', ta: 'சர்க்கரை சீனி', te: 'చక్కెర పంచదార', gu: 'ખાંડ', kn: 'ಸಕ್ಕರೆ', or: 'ଚିନି', ml: 'പഞ്ചസാര', pa: 'ਖੰਡ ਚੀਨੀ' },
  oil: { bn: 'তেল', ta: 'எண்ணெய்', te: 'నూనె', gu: 'તેલ', kn: 'ಎಣ್ಣೆ', or: 'ତେଲ', ml: 'എണ്ണ', pa: 'ਤੇਲ' },
  atta: { bn: 'আটা', ta: 'ஆட்டா மாவு', te: 'పిండి ఆటా', gu: 'લોટ આટો', kn: 'ಹಿಟ್ಟು ಆಟಾ', or: 'ଅଟା', ml: 'ആട്ട', pa: 'ਆਟਾ' },
  dal: { bn: 'ডাল', ta: 'பருப்பு', te: 'పప్పు', gu: 'દાળ', kn: 'ಬೇಳೆ', or: 'ଡାଲି', ml: 'പരിപ്പ്', pa: 'ਦਾਲ' },
  milk: { bn: 'দুধ', ta: 'பால்', te: 'పాలు', gu: 'દૂધ', kn: 'ಹಾಲು', or: 'କ୍ଷୀର ଦୁଧ', ml: 'പാൽ', pa: 'ਦੁੱਧ' },
  salt: { bn: 'নুন লবণ', ta: 'உப்பு', te: 'ఉప్పు', gu: 'મીઠું', kn: 'ಉಪ್ಪು', or: 'ଲୁଣ', ml: 'ഉപ്പ്', pa: 'ਲੂਣ ਨਮਕ' },
  tea: { bn: 'চা', ta: 'டீ டீத்தூள்', te: 'టీ టీపొడి', gu: 'ચા', kn: 'ಟೀ ಚಹಾ', or: 'ଚା', ml: 'ചായ ചായപ്പൊടി', pa: 'ਚਾਹ ਚਾਹਪੱਤੀ' },
  soap: { bn: 'সাবান', ta: 'சோப்பு', te: 'సబ్బు', gu: 'સાબુ', kn: 'ಸೋಪು', or: 'ସାବୁନ', ml: 'സോപ്പ്', pa: 'ਸਾਬਣ' },
  eggs: { bn: 'ডিম', ta: 'முட்டை', te: 'గుడ్లు గుడ్డు', gu: 'ઈંડા', kn: 'ಮೊಟ್ಟೆ', or: 'ଅଣ୍ଡା', ml: 'മുട്ട', pa: 'ਆਂਡੇ' },
};
for (const [k, byLang] of Object.entries(NATIVE_ITEMS)) for (const [l, ws] of Object.entries(byLang)) {
  const list = split(ws);
  ITEMS[k][l] = list[0];
  ITEMS[k].w.push(...list);
}

// The word lists the parser and commands use: Hindi / Marathi / English plus the eight languages.
// Currency words; 'ka'/'का'/'चा' only count as currency directly after a number ("120 ka").
export const CURRENCY_STRICT = [...CURRENCY_BASE, ...native('cur')];
export const CURRENCY = [...CURRENCY_STRICT, 'ka', 'चा', 'का'];
export const CREDIT_WORDS = [...CREDIT_BASE, ...native('credit'), ...native('due')];
/** Credit words that are also "balance / account" words: they make an entry credit but are not a firm deal cue. */
export const SOFT_CREDIT = ['baaki', 'बाकी', 'khate', 'khata', 'खाते', 'खाता', ...native('due')];
export const PAYMENT_WORDS = [...PAYMENT_BASE, ...native('pay')];
export const GAVE_WORDS = [...GAVE_BASE, ...native('gave')];
export const QUERY_WORDS = [...QUERY_BASE, ...native('query')];
export const TODAY_WORDS = [...TODAY_BASE, ...native('today')];
export const CONFIRM_WORDS = [...CONFIRM_BASE, ...native('yes')];
export const CANCEL_WORDS = [...CANCEL_BASE, ...native('no')];
export const HONORIFICS = [...HONOR_BASE, ...native('honor')];
export const STOP = [...STOP_BASE, ...native('stop')];

// ---------- questions (intent 'question' in commands.js) ----------
// A sentence that asks something but is no command goes to the AI (src/ask.js). Per language, as recognizers write it:
//   ask   question words: how much, what, who, when, why, where, which, how, and yes/no particles (kya, কি, ਕੀ)
//   who   who / whose / when / why / where / which: never part of a ledger command, so they make a question even of a
//         sentence that has an amount in it ("Ramesh ne 500 kab diye")
//   lead  words that ask only as the first word ("should I ...", Bengali কে "who", which elsewhere is the case ending)
// Left out on purpose: Hindi "is" (this), "are" (hey), "kaha" (said), Marathi "का" (Hindi genitive), Latin "kadhi"
// (the dish), English "do" (Hindi two) and "may" (the month).
export const QUESTIONS = {
  hi: {
    ask: 'kya kitna kitne kitni kaun kaunsa kaunsi kaunse kab kaise kaisa kaisi kyun kyon kyu kahan kahaan kidhar kis kiska kiski kiske kisne kisko kise '
      + 'क्या कितना कितने कितनी कौन कौनसा कौनसी कौनसे कब कैसे कैसा कैसी क्यों क्यूं क्यूँ कहाँ कहां किधर किस किसका किसकी किसके किसने किसको किसे',
    who: 'kaun kaunsa kaunsi kaunse kab kyun kyon kyu kahan kahaan kidhar kiska kiski kiske kisne kisko kise '
      + 'कौन कौनसा कौनसी कौनसे कब क्यों क्यूं क्यूँ कहाँ कहां किधर किसका किसकी किसके किसने किसको किसे',
  },
  mr: {
    ask: 'kiti kon kona konacha konache konachi konala kay kaay kuthe kasa kashi kase konta konti konte kevha '
      + 'किती कोण कोणी कोणाचा कोणाचे कोणाची कोणाला कोणता कोणती कोणते काय कुठे कसा कशी कसे केव्हा कधी',
    who: 'kon kona konacha konache konachi konala kuthe konta konti konte kevha कोण कोणी कोणाचा कोणाचे कोणाची कोणाला कोणता कोणती कोणते कुठे केव्हा कधी',
  },
  en: {
    ask: 'how what who whom whose when why which where',
    who: 'who whom whose when why which where',
    lead: 'should can could does did will would shall has have',
  },
  bn: { ask: 'কত কতো কতটা কী কি কেন কোথায় কখন কেমন কেমনে কোন কোনটা কার কাকে কারা কিসের কীভাবে', who: 'কার কাকে কারা কখন কেন কোথায় কোন কোনটা', lead: 'কে' },
  ta: { ask: 'எவ்வளவு எவ்ளோ எவ்வளோ எத்தனை எம்புட்டு யார் யாரு யாருக்கு யாருடைய யாரோட எப்போது எப்போ எப்ப ஏன் எங்கே எப்படி என்ன எது எந்த',
    who: 'யார் யாரு யாருக்கு யாருடைய யாரோட எப்போது எப்போ எப்ப ஏன் எங்கே எது எந்த' },
  te: { ask: 'ఎంత ఎంతా ఎన్ని ఎవరు ఎవరి ఎవరికి ఎవరిది ఎప్పుడు ఎందుకు ఎక్కడ ఎలా ఏమిటి ఏంటి ఏమి ఏది ఏ', who: 'ఎవరు ఎవరి ఎవరికి ఎవరిది ఎప్పుడు ఎందుకు ఎక్కడ ఏది' },
  gu: { ask: 'કેટલું કેટલા કેટલો કેટલી કોણ કોને કોનું કોના કોની ક્યારે કેમ ક્યાં કેવી કેવું શું કયું કયા કઈ', who: 'કોણ કોને કોનું કોના કોની ક્યારે કેમ ક્યાં કયું કયા કઈ' },
  kn: { ask: 'ಎಷ್ಟು ಎಷ್ಟಿದೆ ಯಾರು ಯಾರ ಯಾರಿಗೆ ಯಾರದು ಯಾವಾಗ ಏಕೆ ಯಾಕೆ ಎಲ್ಲಿ ಹೇಗೆ ಏನು ಯಾವ ಯಾವುದು', who: 'ಯಾರು ಯಾರ ಯಾರಿಗೆ ಯಾರದು ಯಾವಾಗ ಏಕೆ ಯಾಕೆ ಎಲ್ಲಿ ಯಾವ ಯಾವುದು' },
  or: { ask: 'କେତେ କିଏ କାହାର କାହାକୁ କାହା କେବେ କାହିଁକି କେଉଁଠି କେମିତି କଣ କି କେଉଁ', who: 'କିଏ କାହାର କାହାକୁ କାହା କେବେ କାହିଁକି କେଉଁଠି କେଉଁ' },
  ml: { ask: 'എത്ര എത്രയാ എത്രയാണ് ആര് ആർ ആരാണ് ആരുടെ ആർക്ക് ആരെ എപ്പോൾ എപ്പോഴാണ് എന്തുകൊണ്ട് എവിടെ എങ്ങനെ എന്ത് എന്താണ് ഏത് ഏതാണ്',
    who: 'ആര് ആർ ആരാണ് ആരുടെ ആർക്ക് ആരെ എപ്പോൾ എപ്പോഴാണ് എന്തുകൊണ്ട് എവിടെ ഏത് ഏതാണ്' },
  pa: { ask: 'ਕਿੰਨਾ ਕਿੰਨੇ ਕਿੰਨੀ ਕਿਨੇ ਕੌਣ ਕਿਸਦਾ ਕਿਸਦੀ ਕਿਸਨੂੰ ਕਿਸ ਕਦੋਂ ਕਿਉਂ ਕਿੱਥੇ ਕਿਵੇਂ ਕੀ ਕਿਹੜਾ ਕਿਹੜੀ ਕਿਹੜੇ', who: 'ਕੌਣ ਕਿਸਦਾ ਕਿਸਦੀ ਕਿਸਨੂੰ ਕਿਸ ਕਦੋਂ ਕਿਉਂ ਕਿੱਥੇ ਕਿਹੜਾ ਕਿਹੜੀ ਕਿਹੜੇ' },
};
const qOf = (field) => Object.values(QUESTIONS).flatMap((q) => split(q[field]));
/** Every question word (ask and who) in the 11 languages. */
export const QUESTION_WORDS = [...qOf('ask'), ...qOf('who')];
/** Who / whose / when / why / where / which in the 11 languages. */
export const QUESTION_WHO = qOf('who');
/** Words that ask only as the first word of a sentence. */
export const QUESTION_LEAD = qOf('lead');
/**
 * Words that make a question without a known customer a balance question all the same ("kitna baaki hai?" asks whose):
 * due, balance, hisaab, in every language.
 */
export const BALANCE_WORDS = ['baaki', 'baki', 'बाकी', 'balance', 'बैलेंस', 'owe', 'owes', 'owed', 'due', 'dues', 'hisaab', 'hisab', 'hishob', 'हिसाब', 'हिशोब', 'हिशेब',
  'ব্যালেন্স', 'பேலன்ஸ்', 'బ్యాలెన్స్', 'બેલેન્સ', 'ಬ್ಯಾಲೆನ್ಸ್', 'ବାଲାନ୍ସ', 'ബാലൻസ്', 'ਬੈਲੇਂਸ', ...native('due'), ...native('hisaab')];
