// The language registry: codes, script detection and the AI-tag mapping.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANG_LIST, LANG, CODES, isLang, fromAiTag, scriptLang } from '../src/langs.js';

test('the registry lists eleven languages with unique codes and aligned script blocks', () => {
  assert.deepEqual(CODES, ['hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'or', 'ml', 'pa', 'en']);
  assert.equal(new Set(CODES).size, CODES.length);
  for (const l of LANG_LIST) {
    assert.equal(LANG[l.code], l);
    assert.match(l.bcp47, /^[a-z]{2}-IN$/, l.code);
    if (l.block != null) assert.equal(l.block % 0x80, 0, `${l.code} block starts on a 128 boundary`);
  }
  assert.equal(LANG.hi.block, LANG.mr.block, 'Hindi and Marathi share Devanagari');
  assert.equal(LANG.en.block, null);
});

test('isLang knows the codes and nothing else, not even Object.prototype names', () => {
  for (const c of CODES) assert.equal(isLang(c), true, c);
  for (const c of ['xx', '', 'HI', 'od', 'toString', 'constructor', '__proto__', 'hasOwnProperty', undefined, null]) assert.equal(isLang(c), false, String(c));
});

test('fromAiTag maps Sarvam and BCP-47 tags, case-insensitively', () => {
  const cases = [['hi-IN', 'hi'], ['bn-IN', 'bn'], ['mr-IN', 'mr'], ['te-IN', 'te'], ['ta-IN', 'ta'], ['gu-IN', 'gu'], ['kn-IN', 'kn'],
    ['od-IN', 'or'], ['or-IN', 'or'], ['ml-IN', 'ml'], ['pa-IN', 'pa'], ['en-IN', 'en'], ['TA-in', 'ta'], ['OD-IN', 'or']];
  for (const [tag, code] of cases) assert.equal(fromAiTag(tag), code, tag);
  for (const tag of ['', null, undefined, 'xx-IN', 'ur-IN', 'as-IN', 'hi']) assert.equal(fromAiTag(tag), null, String(tag));
});

test('scriptLang reads the script: one sample per language', () => {
  const cases = [
    ['রমেশকে ২০০ টাকা ধার', 'bn'], ['ரமேஷுக்கு 200 ரூபாய் கடன்', 'ta'], ['రమేష్ కి 200 అప్పు', 'te'], ['રમેશને 200 ઉધાર', 'gu'],
    ['ರಮೇಶ್‌ಗೆ 200 ಸಾಲ', 'kn'], ['ରମେଶକୁ 200 ଧାର', 'or'], ['രമേശിന് 200 കടം', 'ml'], ['ਰਮੇਸ਼ ਨੂੰ 200 ਉਧਾਰ', 'pa'],
    ['रमेश को 200 उधार', 'hi'], ['रमेशला 200 उधार', 'hi'], ['Ramesh ko 200 udhaar', 'en'],
  ];
  for (const [text, code] of cases) assert.equal(scriptLang(text), code, text);
});

test('scriptLang: Indic letters beat Latin, the larger script wins, no letters is null', () => {
  assert.equal(scriptLang('রমেশকে 200 udhaar likho'), 'bn', 'code-mixed: the Indic script decides');
  assert.equal(scriptLang('ரமேஷ் ரமேஷ் রমেশ'), 'ta', 'more Tamil letters than Bengali');
  assert.equal(scriptLang('200 ₹ 7, 3.5'), null);
  assert.equal(scriptLang(''), null);
  assert.equal(scriptLang(null), null);
  assert.equal(scriptLang('৭'), 'bn', 'a native digit is in its script block');
  assert.equal(scriptLang('ஃ'), 'ta');
});
