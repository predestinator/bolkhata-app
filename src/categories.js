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
  { id: 'payment', icon: 'hand-coins', color: '#15803d', label: { en: 'Payment', hi: 'जमा', mr: 'जमा' }, items: [], words: [] },
  { id: 'other', icon: 'shopping-basket', color: '#475569', label: { en: 'Other', hi: 'अन्य', mr: 'इतर' }, items: [], words: [] },
];
export const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
const ITEM_CAT = new Map();
const WORD_CAT = new Map();
for (const c of CATEGORIES) {
  c.items.forEach((k) => { ITEM_CAT.set(k, c.id); (ITEMS[k]?.w || []).forEach((w) => WORD_CAT.set(looseKey(w), c.id)); });
  c.words.forEach((w) => WORD_CAT.set(looseKey(w), c.id));
}
// Parsed items count double. Ties go to the first match.
export function categorize(entry = {}) {
  const votes = new Map();
  const vote = (id, w = 1) => id && votes.set(id, (votes.get(id) || 0) + w);
  for (const it of entry.items || []) vote(ITEM_CAT.get(it.key), 2);
  for (const t of tokenize(`${entry.note || ''} ${votes.size ? '' : entry.raw || ''}`)) vote(WORD_CAT.get(looseKey(t)));
  if (votes.size) return [...votes.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return entry.type === 'payment' ? 'payment' : 'other';
}
export const catLabel = (id, lang = 'en') => (CAT[id] || CAT.other).label[lang] || (CAT[id] || CAT.other).label.en;
