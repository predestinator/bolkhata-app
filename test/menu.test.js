// Restaurant menus: the demo menu's data, spoken orders in the 11 languages, vague asks, totals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_MENU, COURSES, parseOrder, suggestFromMenu, orderTotal, itemName } from '../src/menu.js';
import { CODES } from '../src/langs.js';

const P = (t, lang) => parseOrder(t, DEMO_MENU, { lang });
const lines = (t, lang) => P(t, lang).lines.map((l) => [l.itemId, l.qty]);

test('demo menu: about 40 items, each named in all 11 languages, priced, with a course and tags', () => {
  assert.ok(DEMO_MENU.length >= 36 && DEMO_MENU.length <= 50, `${DEMO_MENU.length} items`);
  assert.equal(new Set(DEMO_MENU.map((m) => m.id)).size, DEMO_MENU.length, 'unique ids');
  for (const m of DEMO_MENU) {
    for (const l of CODES) assert.ok(m.name[l], `${m.id}: name in ${l}`);
    assert.ok(Number.isFinite(m.price) && m.price > 0, `${m.id}: price`);
    assert.ok(COURSES.includes(m.course), `${m.id}: course ${m.course}`);
    assert.ok(m.tags.includes('veg') !== m.tags.includes('nonveg'), `${m.id}: veg or nonveg`);
    assert.ok(Array.isArray(m.aliases) && m.aliases.length, `${m.id}: aliases`);
  }
  for (const id of ['idli', 'dosa_plain', 'dosa_masala', 'medu_vada', 'uttapam', 'poha', 'paneer_tikka', 'dal_makhani', 'butter_chicken', 'biryani_veg',
    'biryani_chicken', 'tandoori_roti', 'butter_naan', 'paratha', 'jeera_rice', 'gulab_jamun', 'rasmalai', 'kheer', 'filter_coffee', 'masala_chai', 'lassi',
    'nimbu_pani', 'cold_drink', 'water_bottle']) assert.ok(DEMO_MENU.some((m) => m.id === id), id);
  assert.equal(itemName(DEMO_MENU[0], 'ta'), 'இட்லி'); assert.equal(itemName({ id: 'x', name: { en: 'X' } }, 'bn'), 'X');
});

test('every name and alias of every item reads back as that item, once', () => {
  for (const m of DEMO_MENU) for (const f of [...Object.values(m.name), ...m.aliases]) {
    assert.deepEqual(lines(f), [[m.id, 1]], `${m.id}: "${f}"`);
  }
});

test('one order in all 11 languages: two masala dosa and one coffee', () => {
  const want = [['dosa_masala', 2], ['filter_coffee', 1]];
  const said = {
    en: 'two masala dosa and one filter coffee', hi: 'दो मसाला डोसा और एक फ़िल्टर कॉफ़ी', mr: 'दोन मसाला डोसा आणि एक फिल्टर कॉफी',
    bn: 'দুটো মশলা দোসা আর একটা কফি', ta: 'ரெண்டு மசாலா தோசை ஒரு காபி', te: 'రెండు మసాలా దోశలు ఒక కాఫీ', gu: 'બે મસાલા ઢોસા અને એક કોફી',
    kn: 'ಎರಡು ಮಸಾಲೆ ದೋಸೆ ಒಂದು ಕಾಫಿ', or: 'ଦୁଇଟା ମସଲା ଦୋସା ଆଉ ଗୋଟିଏ କଫି', ml: 'രണ്ട് മസാല ദോശ ഒരു കാപ്പി', pa: 'ਦੋ ਮਸਾਲਾ ਡੋਸਾ ਤੇ ਇੱਕ ਕੌਫੀ',
  };
  for (const [lang, s] of Object.entries(said)) assert.deepEqual(lines(s, lang), want, `${lang}: ${s}`);
  assert.deepEqual(lines('do masala dosa aur ek filter coffee'), want, 'romanized Hindi');
});

test('quantities: before or after the item, plates and glasses, half portions, plural and oblique forms', () => {
  assert.deepEqual(lines('ek plate idli aur do vada'), [['idli', 1], ['medu_vada', 2]]);
  assert.deepEqual(lines('தோசை ரெண்டு காபி ஒண்ணு', 'ta'), [['dosa_plain', 2], ['filter_coffee', 1]], 'Tamil puts the count after');
  assert.deepEqual(lines('chai teen, samosa do'), [['masala_chai', 3], ['samosa', 2]]);
  assert.deepEqual(lines('butter chicken aur butter naan do'), [['butter_chicken', 1], ['butter_naan', 2]]);
  assert.deepEqual(lines('half plate chicken biryani'), [['biryani_chicken', 0.5]]);
  assert.deepEqual(lines('veg biryani half'), [['biryani_veg', 0.5]]);
  assert.deepEqual(lines('do glass lassi'), [['lassi', 2]]);
  assert.deepEqual(lines('2 samose'), [['samosa', 2]]);
  assert.deepEqual(lines('रोटियां चार'), [['tandoori_roti', 4]]);
  assert.deepEqual(lines('তিনটে সিঙাড়া', 'bn'), [['samosa', 3]]);
  assert.deepEqual(lines('தோசையும் காபியும்', 'ta'), [['dosa_plain', 1], ['filter_coffee', 1]]);
  assert.deepEqual(lines('ek dal aur do roti'), [['dal_tadka', 1], ['tandoori_roti', 2]]);
  assert.deepEqual(lines('ரெண்டு நான்', 'ta'), [['butter_naan', 2]], 'நான் after a count is naan');
  assert.deepEqual(lines('நான் ரெண்டு தோசை கேட்டேன்', 'ta'), [['dosa_plain', 2]], 'நான் alone is "I"');
  assert.deepEqual(lines('do chai de do'), [['masala_chai', 2]], 'the final "de do" is the verb');
  assert.deepEqual(lines('do you have masala dosa', 'en'), [['dosa_masala', 1]], 'English "do" is not two');
  assert.deepEqual(lines('do chai aur do chai'), [['masala_chai', 4]], 'the same item twice adds up');
});

test('longest name wins; small slips still match', () => {
  assert.deepEqual(lines('mysore masala dosa'), [['dosa_mysore', 1]]);
  assert.deepEqual(lines('masala dosa'), [['dosa_masala', 1]]);
  assert.deepEqual(lines('dosa'), [['dosa_plain', 1]]);
  assert.deepEqual(lines('nimbu pani'), [['nimbu_pani', 1]]);
  assert.deepEqual(lines('ek pani ki bottle'), [['water_bottle', 1]]);
  assert.deepEqual(lines('panir tika do'), [['paneer_tikka', 2]]);
  assert.deepEqual(lines('thayir sadam'), [['curd_rice', 1]]);
});

test('table number and done', () => {
  for (const [s, lang] of [['table 4 do chai'], ['4 number table pe do chai'], ['table number 4 do chai'], ['टेबल नंबर चार दो चाय', 'hi'], ['चार नंबर टेबल दो चाय', 'hi'],
    ['4ஆம் நம்பர் டேபிள் ரெண்டு டீ', 'ta']]) {
    const r = P(s, lang);
    assert.equal(r.table, 4, s); assert.deepEqual(r.lines.map((l) => [l.itemId, l.qty]), [['masala_chai', 2]], s);
  }
  for (const s of ['bas', "that's all", 'itna hi', 'bas itna', 'बस', 'அவ்வளவுதான்', 'ಸಾಕು', 'ਬੱਸ']) assert.equal(P(s).done, true, s);
  const r = P('ek plate idli bas');
  assert.equal(r.done, true); assert.deepEqual(r.lines, [{ itemId: 'idli', qty: 1 }]);
  assert.equal(P('do chai').done, false); assert.equal(P('do chai').table, null);
  assert.deepEqual(P(''), { lines: [], vague: [], done: false, table: null });
});

test('vague wants: a word several items share, a taste, an ingredient', () => {
  const v = (s, lang) => P(s, lang).vague;
  assert.deepEqual(v('ek biryani'), [{ want: 'biryani', suggestions: ['biryani_veg', 'biryani_chicken'], qty: 1 }]);
  assert.deepEqual(v('do half biryani')[0].qty, 1);
  assert.deepEqual(v('kuch meetha')[0].suggestions.slice(0, 4), ['gulab_jamun', 'rasmalai', 'kheer', 'ice_cream']);
  assert.equal(v('kuch meetha')[0].want, 'sweet');
  assert.deepEqual(v('like paneer'), [{ want: 'paneer', suggestions: ['paneer_tikka', 'paneer_butter_masala', 'palak_paneer', 'kadai_paneer'] }]);
  const two = v('ek thanda aur kuch teekha');
  assert.deepEqual(two.map((x) => x.want), ['cold', 'spicy']); assert.equal(two[0].suggestions[0], 'cold_drink');
  assert.deepEqual(v('something sweet and cold')[0].suggestions.slice(0, 2), ['rasmalai', 'ice_cream']);
  const mixed = P('something spicy and a lassi');
  assert.deepEqual(mixed.lines, [{ itemId: 'lassi', qty: 1 }]); assert.equal(mixed.vague[0].want, 'spicy');
  assert.deepEqual(v('do masala dosa'), [], 'nothing vague in a clear order');
});

test('suggestFromMenu: sweet, cold, spicy, light and "like paneer" in several languages', () => {
  const S = (t, o) => suggestFromMenu(t, DEMO_MENU, o);
  const sweets = ['gulab_jamun', 'rasmalai', 'kheer', 'ice_cream'];
  for (const t of ['kuch meetha', 'something sweet', 'মিষ্টি', 'मिठाई', 'இனிப்பு', 'ಸಿಹಿ']) assert.deepEqual(S(t).slice(0, 4), sweets, t);
  assert.equal(S('thanda')[0], 'cold_drink'); assert.equal(S('cold')[0], 'cold_drink'); assert.equal(S('ঠান্ডা')[0], 'cold_drink');
  for (const t of ['something spicy', 'teekha', 'kaaram', 'காரம்']) assert.ok(S(t).every((id) => DEMO_MENU.find((m) => m.id === id).tags.includes('spicy')), t);
  assert.ok(S('halka kuch').every((id) => DEMO_MENU.find((m) => m.id === id).tags.includes('light')));
  assert.deepEqual(S('like paneer'), ['paneer_tikka', 'paneer_butter_masala', 'palak_paneer', 'kadai_paneer']);
  assert.deepEqual(S('paneer jaisa kuch'), S('like paneer'));
  assert.equal(S('kuch meetha', { limit: 2 }).length, 2);
  assert.deepEqual(S('Ramesh'), []); assert.deepEqual(S(''), []); assert.deepEqual(S('kuch meetha', { limit: 3 }), sweets.slice(0, 3));
});

test('orderTotal: menu price × qty; a stored line price wins; halves', () => {
  assert.equal(orderTotal([{ itemId: 'dosa_masala', qty: 2 }, { itemId: 'filter_coffee', qty: 1 }], DEMO_MENU), 190);
  assert.equal(orderTotal([{ itemId: 'dosa_masala', qty: 2, price: 75 }], DEMO_MENU), 150);
  assert.equal(orderTotal([{ itemId: 'biryani_chicken', qty: 0.5 }], DEMO_MENU), 130);
  assert.equal(orderTotal([{ itemId: 'nope', qty: 3 }], DEMO_MENU), 0);
  assert.equal(orderTotal([], DEMO_MENU), 0); assert.equal(orderTotal(null), 0);
});

test('a menu of the owner\'s own works too, and edits in place are picked up', () => {
  const menu = [{ id: 'thali', name: { en: 'Special Thali', hi: 'स्पेशल थाली' }, aliases: ['thali'], price: 150, course: 'main', tags: ['veg'] }];
  assert.deepEqual(parseOrder('do thali', menu).lines, [{ itemId: 'thali', qty: 2 }]);
  menu.push({ id: 'chai', name: { en: 'Tea' }, aliases: ['chai'], price: 10, course: 'drink', tags: ['veg', 'hot'] });
  assert.deepEqual(parseOrder('do thali ek chai', menu).lines, [{ itemId: 'thali', qty: 2 }, { itemId: 'chai', qty: 1 }]);
  assert.deepEqual(parseOrder('do chai', []), { lines: [], vague: [], done: false, table: null });
});
