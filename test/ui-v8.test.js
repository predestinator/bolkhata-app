// v8 pacing and the voice-first setup without a browser (docs/CONTRACTS-v8.md): "haan" and "nahi" for a waiting card in
// all 11 languages, the waiting stack and the calm listening cue (split.js), options that settle instead of flickering
// (live.js steady), the optional 6-second ring, the voice-first questions and the language of the first answer
// (onboard.js), and every new label in every language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as SPLIT from '../src/split.js';
import * as LIVE from '../src/live.js';
import * as O from '../src/onboard.js';
import { t } from '../src/i18n.js';
import { LANG_LIST } from '../src/langs.js';

test('a waiting card hears "haan" and "nahi" in all 11 languages, as whole replies only', () => {
  const save = ['haan', 'haan ji', 'theek hai', 'ho gaya', 'likh do', 'haan likh do', 'save', 'ok save it', 'हाँ', 'ठीक है', 'लिख दो', 'हो गया',
    'yes', 'हो', 'बरोबर', 'হয়ে গেছে', 'হ্যাঁ', 'అవును', 'సరే', 'ஆமாம்', 'சரி', 'હા', 'ಹೌದು', 'ಸರಿ', 'ହଁ', 'ശരി', 'ਹਾਂ', 'ਹਾਂ ਜੀ', 'ठीक है भाई'];
  for (const s of save) assert.equal(SPLIT.replyKind(s), 'save', s);
  const cancel = ['nahi', 'nahi rehne do', 'galat', 'galat hai', 'cancel', 'mat likho', 'नहीं', 'गलत', 'रहने दो', 'no', 'wrong', 'नाही', 'नको',
    'না', 'ভুল', 'వద్దు', 'வேண்டாம்', 'ના', 'ಬೇಡ', 'ନା', 'വേണ്ട', 'ਨਹੀਂ'];
  for (const s of cancel) assert.equal(SPLIT.replyKind(s), 'cancel', s);
  for (const s of ['Ramesh ko 60', 'nahi 60', 'haan nahi', 'ji', 'bas', '', 'likh', 'Ramesh ko pachaas rupaye udhaar likh do'])
    assert.equal(SPLIT.replyKind(s), null, `${s}: a sentence of its own, not a reply`);
});

test('the bottom half: a quiet cue while the owner speaks, cards kept waiting above, the ring only on request (6 s)', () => {
  assert.equal(SPLIT.COUNTDOWN_MS, 6000);
  SPLIT.clearCard(); SPLIT.waiting([]);
  SPLIT.hearing('on');
  assert.equal(SPLIT.snapshot().hear, 'on');
  SPLIT.hearing('read'); assert.equal(SPLIT.hearingState(), 'read');
  SPLIT.hearing('nonsense'); assert.equal(SPLIT.hearingState(), '');
  SPLIT.card('<b>imran</b>', { mode: 'wait', kind: 'payment' });
  SPLIT.waiting([{ key: 'w1', kind: 'entry', html: '<b>lakshmi</b>' }]);
  assert.deepEqual([SPLIT.snapshot().card, SPLIT.snapshot().waiting, SPLIT.countdownState().running], ['wait', 1, false], 'a waiting card has no ring');
  SPLIT.waiting([]); SPLIT.clearCard();
  assert.equal(SPLIT.snapshot().waiting, 0);
});

test('options settle: a chip stays at least 600 ms, a better one of the same kind takes its place, nothing moves', () => {
  const c = (key) => ({ key, html: `<b>${key}</b>` });
  let shown = LIVE.steady([], [c('person:c1'), c('person:c2'), c('amount:200')], 0);
  assert.deepEqual(shown.map((x) => x.key), ['person:c1', 'person:c2', 'amount:200']);
  // the next interim result drops c2 and the amount: c2 is replaced by c3 in its place; the amount lingers
  shown = LIVE.steady(shown, [c('person:c1'), c('person:c3')], 200);
  assert.deepEqual(shown.map((x) => x.key), ['person:c1', 'person:c3', 'amount:200'], 'c3 takes c2\'s place; the amount stays a while');
  assert.equal(shown.find((x) => x.key === 'amount:200').linger, true);
  // order changes in the reading do not move chips already on screen; new ones go after
  shown = LIVE.steady(shown, [c('person:c3'), c('person:c1'), c('kind:credit')], 400);
  assert.deepEqual(shown.map((x) => x.key), ['person:c1', 'person:c3', 'amount:200', 'kind:credit']);
  // after 600 ms on screen the dropped chip goes
  shown = LIVE.steady(shown, [c('person:c3'), c('person:c1'), c('kind:credit')], 650);
  assert.deepEqual(shown.map((x) => x.key), ['person:c1', 'person:c3', 'kind:credit']);
  assert.equal(LIVE.CHIP_MIN_MS, 600);
});

test('voice-first setup: at most three questions, short lines, the language question only when unclear', () => {
  for (const { code } of LANG_LIST) {
    let p = { lang: code, answered: ['lang'] };
    const q1 = O.voiceQuestion({ ...p, asked: 0 }, code);
    assert.equal(q1.step, 'shop'); assert.ok(q1.say.length > q1.show.length, `${code} shop: show is shorter`);
    assert.doesNotMatch(q1.say + q1.show, /!|—/, 'no exclamation marks or em dashes');
    p = { ...p, answered: ['lang', 'shop'], shop: 'X' };
    assert.equal(O.voiceQuestion({ ...p, asked: 1 }, code).step, 'owner');
    p = { ...p, answered: ['lang', 'shop', 'owner'] };
    const q3 = O.voiceQuestion({ ...p, asked: 2 }, code);
    assert.equal(q3.step, 'upi'); assert.ok(q3.say.length <= 120, `${code} upi is short (${q3.say.length})`);
    assert.equal(O.voiceQuestion({ ...p, asked: 3 }, code).step, 'done', 'never a fourth question');
    assert.ok(O.redoLine(code).length > 0);
    const unsure = O.voiceQuestion({ lang: code, answered: ['shop'], needLang: true, asked: 1 }, code);
    assert.equal(unsure.step, 'lang');
  }
  assert.match(O.voiceQuestion({ lang: 'hi', answered: ['lang'] }, 'hi').say, /^नमस्ते, मैं बोलखाता हूँ। आपकी दुकान का नाम क्या है\?$/);
});

test('the first answer picks the language: sure from a script, a named language, words or the AI; unsure otherwise', () => {
  const g = (text, o) => O.langGuess(text, o);
  assert.deepEqual(g('முருகன் ஸ்டோர்ஸ்', { current: 'hi' }), { lang: 'ta', sure: true });
  assert.deepEqual(g('my shop is Sharma General Store', { current: 'hi' }), { lang: 'en', sure: true });
  assert.deepEqual(g('मी सुनीता, साई किराणा', { current: 'hi' }), { lang: 'mr', sure: true });
  assert.deepEqual(g('श्री गणेश किराना', { current: 'hi' }), { lang: 'hi', sure: true }, 'plain Devanagari keeps Hindi');
  assert.deepEqual(g('श्री गणेश किराना', { current: 'ta' }), { lang: 'hi', sure: false }, 'from Tamil, plain Devanagari is unclear');
  assert.deepEqual(g('Ganesh Store', { current: 'kn' }), { lang: 'en', sure: false });
  assert.deepEqual(g('anything', { current: 'hi', aiLang: 'bn', aiProb: 0.9 }), { lang: 'bn', sure: true }, 'the AI listener\'s detection');
  assert.deepEqual(g('तमिल', { current: 'hi' }), { lang: 'ta', sure: true }, 'a language named');
  assert.deepEqual(O.heardValue({ vpa: 'a@ybl' }, 'upi'), { key: 'upi', value: 'a@ybl' });
  assert.deepEqual(O.heardValue({ phone: '9876543210' }, 'upi'), { key: 'shopPhone', value: '98765 43210' });
  assert.equal(O.heardValue({}, 'shop'), null);
});

test('v8 labels exist in every language, in that language, without exclamation marks', () => {
  for (const k of ['kwaiting', 'autoSave', 'autoSaveNote', 'obStart', 'obHint', 'obLater', 'obNoMic']) {
    for (const { code } of LANG_LIST) {
      const v = t(k, code);
      assert.ok(v && v !== k, `${k} in ${code}`);
      assert.ok(!/[!！]/.test(v), `${k} in ${code} has no exclamation mark`);
      assert.ok(!/ — /.test(v), `${k} in ${code} has no dash aside`);
      if (code !== 'en') assert.notEqual(v, t(k, 'en'), `${k} in ${code} is not English`);
    }
  }
});
