// When to switch the app to the spoken language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { langDecision } from '../src/langpolicy.js';

test('Tamil letters switch at once', () => {
  assert.deepEqual(langDecision([{ lang: 'ta', prob: 1, ms: 400, source: 'script' }], { current: 'hi', fallback: 'hi' }),
    { lang: 'ta', confirmed: true, switch: true, reason: 'script' });
});

test('AI evidence at 0.9 after 2.5 s switches; before 2 s it waits', () => {
  assert.deepEqual(langDecision([{ lang: 'bn', prob: 0.9, ms: 2500, source: 'ai' }], { current: 'hi', fallback: 'hi' }),
    { lang: 'bn', confirmed: true, switch: true, reason: 'ai' });
  assert.deepEqual(langDecision([{ lang: 'bn', prob: 0.9, ms: 1500, source: 'ai' }], { current: 'hi', fallback: 'hi' }),
    { lang: 'hi', confirmed: false, switch: false, reason: 'waiting' });
});

test('AI evidence at 0.6 does not switch', () => {
  const d = langDecision([{ lang: 'bn', prob: 0.6, ms: 3000, source: 'ai' }], { current: 'hi', fallback: 'hi' });
  assert.deepEqual(d, { lang: 'hi', confirmed: false, switch: false, reason: 'waiting' });
  assert.equal(langDecision([{ lang: 'bn', prob: 0.6, ms: 3000, source: 'ai' }], { current: 'hi', minProb: 0.5 }).lang, 'bn', 'minProb is an option');
});

test('nothing confident by the end of the sentence: the fallback (the owner\'s language, else English)', () => {
  const weak = [{ lang: 'bn', prob: 0.6, ms: 3000, source: 'ai' }, { lang: 'hi', source: 'words' }];
  assert.deepEqual(langDecision(weak, { current: 'ta', fallback: 'mr', final: true }), { lang: 'mr', confirmed: false, switch: true, reason: 'fallback' });
  assert.deepEqual(langDecision(weak, { current: 'ta', final: true }), { lang: 'en', confirmed: false, switch: true, reason: 'fallback' });
  assert.deepEqual(langDecision([], { current: 'mr', fallback: 'mr', final: true }), { lang: 'mr', confirmed: false, switch: false, reason: 'fallback' });
});

test('the same language as now: confirmed, no switch', () => {
  assert.deepEqual(langDecision([{ lang: 'hi', prob: 0.95, ms: 3000, source: 'ai' }], { current: 'hi', fallback: 'en' }),
    { lang: 'hi', confirmed: true, switch: false, reason: 'ai' });
  assert.equal(langDecision([{ lang: 'ta', source: 'script' }], { current: 'ta' }).switch, false);
});

test('words need two agreeing sentences; a newer decisive reading beats older words, newer words beat an older one', () => {
  assert.equal(langDecision([{ lang: 'mr', source: 'words' }], { current: 'hi' }).confirmed, false);
  assert.deepEqual(langDecision([{ lang: 'mr', source: 'words' }, { lang: 'mr', source: 'words' }], { current: 'hi' }),
    { lang: 'mr', confirmed: true, switch: true, reason: 'words' });
  assert.equal(langDecision([{ lang: 'mr', source: 'words' }, { lang: 'hi', source: 'words' }], { current: 'en' }).confirmed, false);
  assert.equal(langDecision([{ lang: 'hi', source: 'words' }, { lang: 'hi', source: 'words' }, { lang: 'ta', source: 'script' }], { current: 'hi' }).lang, 'ta');
  assert.equal(langDecision([{ lang: 'ta', source: 'script' }, { lang: 'hi', source: 'words' }, { lang: 'hi', source: 'words' }], { current: 'ta' }).lang, 'hi');
  assert.equal(langDecision([{ lang: 'ta', source: 'script' }, { lang: 'bn', prob: 0.92, ms: 2600, source: 'ai' }], { current: 'hi' }).lang, 'bn', 'newest decisive wins');
  assert.equal(langDecision([{ lang: 'hi', prob: 1, source: 'script' }], { current: 'en', final: true }).reason, 'fallback', 'Devanagari alone does not tell hi from mr');
});

test('bad input is ignored, never thrown on', () => {
  assert.deepEqual(langDecision(null, {}), { lang: 'en', confirmed: false, switch: false, reason: 'waiting' });
  assert.equal(langDecision([{ lang: 'xx', prob: 1, ms: 9000, source: 'ai' }, null], { current: 'hi' }).reason, 'waiting');
});
