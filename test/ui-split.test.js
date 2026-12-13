// v7 home logic without a browser: what the card in the bottom half may do on its own (split.js entryState), the
// countdown that holds while the owner speaks and goes on after, the short undo offer, and the listening session's
// sentence and card states (live.js). No DOM, no network; split.js paints nothing when there is no document.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as SPLIT from '../src/split.js';
import * as LIVE from '../src/live.js';
import { t } from '../src/i18n.js';
import { LANG_LIST } from '../src/langs.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('a card saves by itself only when complete, firm and for a known customer', () => {
  assert.deepEqual(SPLIT.entryState({ type: 'credit', amount: '120', customerId: 'c1' }, true), { missing: null, firm: true, mode: 'count' });
  assert.deepEqual(SPLIT.entryState({ type: 'payment', amount: 500, customerId: 'c3' }, true), { missing: null, firm: true, mode: 'count' });
  assert.deepEqual(SPLIT.entryState({ type: 'credit', amount: '', customerId: 'c1' }, true), { missing: 'amount', firm: false, mode: 'fill' });
  assert.deepEqual(SPLIT.entryState({ type: 'credit', amount: '60', customerId: null, newName: null }, false), { missing: 'customer', firm: false, mode: 'fill' });
  assert.deepEqual(SPLIT.entryState({ type: 'credit', amount: '30', customerId: null, newName: 'Mohan' }, false), { missing: null, firm: false, mode: 'wait' },
    'a new name waits for "haan": a misheard name must not become a customer on its own');
  assert.equal(SPLIT.entryState({ type: 'credit', amount: '0', customerId: 'c1' }, true).missing, 'amount');
  assert.equal(SPLIT.entryState({ type: 'credit', amount: '-5', customerId: 'c1' }, true).missing, 'amount');
});

test('answer size follows its length; the ring shows whole seconds down to 1', () => {
  assert.equal(SPLIT.sayLen('रमेश पाटील का ₹215 बाकी है।'), 's');
  assert.equal(SPLIT.sayLen('x'.repeat(100)), 'm');
  assert.equal(SPLIT.sayLen('x'.repeat(300)), 'l');
  assert.deepEqual([3000, 2999, 2001, 2000, 1, 0].map(SPLIT.secondsLeft), [3, 3, 3, 2, 1, 1]);
});

test('the countdown runs out and saves; held while the owner speaks it does not; it goes on from where it stopped', async () => {
  let saved = 0;
  SPLIT.card('<b>card</b>', { mode: 'count', kind: 'credit' });
  SPLIT.countdown(120, () => saved++);
  assert.equal(SPLIT.countdownState().running, true);
  await sleep(40);
  assert.equal(SPLIT.hold(), true);
  const left = SPLIT.countdownState().left;
  assert.ok(left > 0 && left <= 90, `left ${left}`);
  await sleep(200);
  assert.equal(saved, 0, 'held: not saved');
  assert.equal(SPLIT.countdownState().held, true);
  assert.equal(SPLIT.resume(), true);
  await sleep(left + 60);
  assert.equal(saved, 1, 'saved once after the rest of the ring');
  assert.deepEqual(SPLIT.countdownState(), { running: false, held: false, left: 0 });
  assert.equal(SPLIT.hold(), false, 'nothing to hold');
  assert.equal(SPLIT.resume(), false, 'nothing to resume');
});

test('a new countdown replaces the old one; stopping it saves nothing', async () => {
  let a = 0, b = 0;
  SPLIT.countdown(60, () => a++);
  SPLIT.countdown(60, () => b++);
  await sleep(120);
  assert.deepEqual([a, b], [0, 1]);
  SPLIT.countdown(40, () => a++);
  SPLIT.stopCountdown();
  await sleep(80);
  assert.equal(a, 0);
  SPLIT.clearCard();
});

test('after a save, undo is offered for a short while; a new card replaces the offer', async () => {
  SPLIT.clearCard();
  SPLIT.offerUndo(60);
  assert.equal(SPLIT.undoOpen(), true);
  assert.equal(SPLIT.snapshot().undo, true);
  await sleep(90);
  assert.equal(SPLIT.undoOpen(), false, 'gone after its time');
  SPLIT.offerUndo(1000);
  SPLIT.card('<b>next</b>', { mode: 'count' });
  assert.equal(SPLIT.undoOpen(), false, 'a card takes the bottom half');
  SPLIT.clearCard();
  SPLIT.offerUndo(1000);
  SPLIT.card('<b>draft</b>', { mode: 'preview' });
  assert.equal(SPLIT.undoOpen(), true, 'a draft while speaking does not take it away');
  SPLIT.clearCard(); SPLIT.clearUndo();
});

test('the top half: an answer, a question for the card, back to the card or to idle', async () => {
  SPLIT.clearCard();
  SPLIT.say('रमेश पाटील का ₹215 बाकी है।', { kind: 'answer', ms: 40 });
  assert.equal(SPLIT.snapshot().say, 'answer');
  await sleep(70);
  assert.equal(SPLIT.topMode(), 'idle', 'no card: back to idle');
  SPLIT.card('<b>c</b>', { mode: 'fill' });
  SPLIT.ask('किस ग्राहक का?');
  assert.deepEqual([SPLIT.topMode(), SPLIT.asking()], ['live', 'किस ग्राहक का?']);
  SPLIT.say('रद्द किया।', { kind: 'note', ms: 30 });
  await sleep(60);
  assert.equal(SPLIT.topMode(), 'live', 'a card waits: back to it');
  SPLIT.understand('<b>k</b>', '<i>s</i>', { kind: 'credit', firm: true });
  assert.equal(SPLIT.asking(), null, 'a new understanding replaces the question');
  SPLIT.clearCard(); SPLIT.top('idle');
});

test('the listening session: a sentence is active between begin and end; a card keeps its options until cleared', () => {
  LIVE.init({ listening: () => true });
  LIVE.begin();
  assert.equal(LIVE.isActive(), true);
  LIVE.toggle('person:c3');
  LIVE.end();
  assert.equal(LIVE.isActive(), false);
  assert.deepEqual(LIVE.hints(), {});
  LIVE.settle('Ramesh ko 120 udhaar', { customerId: 'c1', kind: 'credit', amount: 120 });
  assert.deepEqual(LIVE.cardValues(), { customerId: 'c1', kind: 'credit', amount: 120, items: undefined });
  assert.equal(LIVE.isActive(), false, 'settled: chips change the card, not the hints');
  LIVE.begin();
  assert.equal(LIVE.isActive(), true, 'speaking again');
  LIVE.end();
  assert.equal(LIVE.cardValues(), null, 'the sentence that follows is read on its own');
  LIVE.settle('x', { kind: 'order', items: [{ id: 'idli', qty: 2 }] });
  assert.deepEqual(LIVE.cardValues().items, [{ id: 'idli', qty: 2 }]);
  LIVE.clearCard();
  assert.equal(LIVE.cardValues(), null);
});

test('v7 labels exist in every language, in that language, without exclamation marks', () => {
  const keys = ['micPause', 'micResume', 'cueOn', 'cuePaused', 'cueOff', 'tapSave', 'tapFill', 'who', 'cantAnswer', 'cantAnswerOffline', 'orderMore',
    'splitTop', 'splitBottom', 'undoLast', 'kquestion', 'listenAlways'];
  for (const k of keys) {
    for (const { code } of LANG_LIST) {
      const v = t(k, code);
      assert.ok(v && v !== k, `${k} in ${code}`);
      assert.ok(!/[!！]/.test(v), `${k} in ${code} has no exclamation mark`);
      assert.ok(!/ — /.test(v), `${k} in ${code} has no dash aside`);
      if (code !== 'en') assert.notEqual(v, t(k, 'en'), `${k} in ${code} is not English`);
    }
  }
});
