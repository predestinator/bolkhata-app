// Units, items, and function words for kirana speech (Hindi / Marathi / English, both scripts).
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
export const CURRENCY = ['rs', 'rupaye', 'rupaiye', 'rupay', 'rupee', 'rupees', 'rupya', 'rupiya', 'rupaya', 'rupe', 'inr', 'रुपये', 'रुपए', 'रूपये', 'रुपया', 'रुपयांचे', 'रुपयाचे', 'रु', '₹', 'ka', 'चा', 'का'];
// 'ka'/'का'/'चा' only count as currency directly after a number ("120 ka").
export const CURRENCY_STRICT = CURRENCY.slice(0, -3);
export const CREDIT_WORDS = ['udhaar', 'udhar', 'udhari', 'उधार', 'उधारी', 'likh', 'likho', 'likhna', 'लिख', 'लिखो', 'लिखना', 'लिहा', 'लिही', 'liha', 'lihi', 'lihun', 'credit', 'khate', 'khata', 'खाते', 'खाता', 'naave', 'नावे', 'baaki', 'बाकी'];
export const PAYMENT_WORDS = ['jama', 'जमा', 'paid', 'pay', 'payment', 'bhare', 'bharle', 'bharla', 'भरले', 'भरला', 'भरे', 'mile', 'mila', 'मिले', 'मिला', 'मिळाले', 'milale', 'milale', 'wapas', 'vapas', 'वापस', 'परत', 'parat', 'chukaya', 'chukaye', 'चुकाया', 'चुकाए', 'received', 'returned', 'cleared'];
export const GAVE_WORDS = ['diye', 'diya', 'dile', 'dila', 'दिए', 'दिये', 'दिया', 'दिले', 'दिला', 'gave'];
export const QUERY_WORDS = ['kitna', 'kitne', 'kitni', 'kiti', 'किती', 'कितना', 'कितने', 'कितनी', 'balance', 'how', 'much', 'owe', 'owes', 'hisab', 'hisaab', 'हिसाब', 'हिशोब', 'hishob', 'kya'];
export const TODAY_WORDS = ['aaj', 'आज', 'today'];
export const CONFIRM_WORDS = ['haan', 'han', 'ha', 'haa', 'हाँ', 'हां', 'हा', 'ho', 'हो', 'yes', 'ok', 'okay', 'theek', 'ठीक', 'thik', 'barobar', 'बरोबर', 'sahi', 'सही', 'confirm', 'save', 'chalega', 'चलेगा', 'chalel', 'चालेल', 'bilkul'];
export const CANCEL_WORDS = ['nahi', 'nahin', 'नहीं', 'नही', 'nako', 'नको', 'naahi', 'नाही', 'no', 'cancel', 'galat', 'गलत', 'chuk', 'चूक', 'radd', 'रद्द'];
export const HONORIFICS = ['bhau', 'भाऊ', 'bhai', 'भाई', 'ji', 'जी', 'kaka', 'काका', 'kaki', 'काकी', 'tai', 'ताई', 'mavshi', 'मावशी', 'didi', 'दीदी', 'bhaiya', 'bhaiyya', 'भैया', 'dada', 'दादा', 'seth', 'सेठ', 'saheb', 'sahab', 'साहेब', 'साहब', 'anna', 'अण्णा', 'mama', 'मामा', 'mami', 'मामी', 'aaji', 'आजी', 'ajoba', 'आजोबा', 'aunty', 'uncle', 'bai', 'बाई', 'mr', 'mrs', 'shri', 'श्री', 'shrimati'];
export const VERBS_BEFORE_DO = ['likh', 'likho', 'de', 'kar', 'karo', 'rakh', 'daal', 'dal', 'bata', 'bol', 'लिख', 'दे', 'कर', 'रख', 'डाल', 'बता', 'बोल', 'chadha', 'चढ़ा', 'jod', 'जोड़'];
export const STOP = ['ko', 'ka', 'ki', 'ke', 'ne', 'hai', 'he', 'h', 'mein', 'me', 'main', 'mai', 'lo', 'le', 'aur', 'or', 'ani', 'aani', 'and', 'va', 'for', 'of', 'to', 'the', 'a', 'an', 'on', 'in', 'is', 'add', 'write', 'give', 'gave', 'account', 'la', 'na', 'che', 'chi', 'cha', 'chya', 'ahe', 'aahe', 'aahet', 'madhe', 'madhye', 'var', 'kar', 'karo', 'kara', 'karun', 'taka', 'takaa', 'de', 'dena', 'do', 'please', 'plz', 'bhi', 'pan', 'bata', 'batao', 'bol', 'bolo', 'sang', 'sanga', 'sangaa', 'gaya', 'gayi', 'gela', 'geli', 'diya', 'abhi', 'ata', 'aata', 'ho', 'gaye', 'se', 'kal', 'yaa', 'ya', 'uska', 'uske', 'tyacha', 'tyache', 'tichya', 'yanche', 'yanchi', 'saman', 'samaan', 'सामान', 'माल', 'maal', 'total', 'sab', 'mila', 'rakh', 'rakho', 'daal', 'dalo', 'jod', 'jodo', 'chadha', 'chadhao', 'aaya', 'aayi', 'ahe', 'aahe', 'tumhi', 'aap', 'mujhe', 'mala',
  'को', 'का', 'की', 'के', 'ने', 'है', 'हैं', 'में', 'मे', 'लो', 'ले', 'और', 'आणि', 'व', 'ला', 'ना', 'चे', 'ची', 'चा', 'च्या', 'आहे', 'आहेत', 'मध्ये', 'वर', 'कर', 'करो', 'करा', 'करून', 'टाका', 'दे', 'देना', 'दो', 'भी', 'पण', 'बता', 'बताओ', 'बोल', 'बोलो', 'सांग', 'सांगा', 'गया', 'गई', 'गेला', 'गेली', 'अभी', 'आता', 'से', 'कल', 'उसका', 'उसके', 'त्याचे', 'त्याचा', 'यांचे', 'यांची', 'टोटल', 'सब', 'रख', 'रखो', 'डाल', 'डालो', 'जोड़', 'जोड़ो', 'आया', 'आई', 'तुम्ही', 'आप', 'मुझे', 'मला', 'लिए', 'लिये', 'साठी', 'sathi', 'liye', 'liya', 'लिया', 'घेतले', 'ghetle', 'nela', 'नेला', 'le gaya', 'zala', 'झाला', 'jhala', 'hua', 'हुआ', 'ho gaya'];
