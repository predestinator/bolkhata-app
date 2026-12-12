// The day-end ticket: the "close" command in Hindi, Marathi, English and Hinglish, and the day-end maths with fixed dates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpret } from '../src/commands.js';
import { senseDeal } from '../src/deal.js';
import { EXAMPLES } from '../src/i18n.js';
import * as K from '../src/ledger.js';

const C = K.SEED_CUSTOMERS;
const I = (s, lang = 'hi') => interpret(s, C, { uiLang: lang });

test('close the day: Hinglish, Hindi, Marathi and English phrases', () => {
  const said = {
    hinglish: ['aaj ka hisaab band karo', 'aaj ka hisab band kar do', 'dukaan band', 'dukan band kar do', 'din khatam', 'aaj ka din khatam',
      'hisaab band karo', 'aaj band', 'aaj ka galla band', 'dukaan band karte hain', 'aaj ka hisaab band kar do bhai'],
    hindi: ['आज का हिसाब बंद करो', 'आज का हिसाब बंद कर दो', 'दुकान बंद', 'दिन ख़त्म', 'दिन खत्म हुआ', 'आज के लिए दुकान बंद', 'हिसाब बंद करो'],
    marathi: ['आजचा हिशोब बंद करा', 'दुकान बंद करा', 'दिवस संपला', 'आजचा दिवस संपला', 'आजचा हिशोब बंद'],
    english: ['close the day', 'day end', 'end of day', 'close today', "close today's account", 'shop closed', 'close shop', 'day over'],
  };
  for (const [kind, list] of Object.entries(said)) for (const s of list) assert.equal(I(s).intent, 'close', `${kind}: ${s}`);
  assert.equal(I('आजचा हिशोब बंद करा').lang, 'mr');
  assert.equal(I('दिवस संपला').lang, 'mr');
  assert.equal(I('आज का हिसाब बंद करो').lang, 'hi');
  assert.equal(I('close the day').lang, 'en');
  assert.equal(I('day end', 'en').lang, 'en', 'no language words: the screen language');
});

test('close needs a closing word about the day: other commands stay as they were', () => {
  const was = [
    ['aaj ka hisaab', 'period', 'today'], ['आज का हिसाब', 'period', 'today'], ['आजचा हिशोब', 'period', 'today'],
    ['aaj kitna udhaar gaya', 'period', 'today'], ['is hafte ka hisaab', 'period', 'week'], ['is hafte ka hisaab band karo', 'period', 'week'],
    ['is mahine ka hisaab', 'period', 'month'], ['sabka kitna baaki hai', 'dues'], ['Ramesh ko 200 udhaar', 'entry'],
    ['aaj Ramesh ko 50 udhaar', 'entry'], ['Imran ne 500 jama kiye', 'entry'], ['Ramesh ka hisaab band karo', 'balance'],
    ['7 number ka hisaab band karo', 'balance'], ['Ramesh ko yaad dilao', 'remind'], ['undo', 'undo'], ['haan', 'confirm'], ['nahi', 'cancel'],
  ];
  for (const [s, intent, period] of was) {
    const r = I(s);
    assert.equal(r.intent, intent, s);
    if (period) assert.equal(r.period, period, s);
  }
  for (const s of ['band karo', 'बंद', 'close', 'closing', 'light band karo', 'pankha band kar do', 'dukaan', 'din', 'close Ramesh account', 'Ramesh dukaan band'])
    assert.notEqual(I(s).intent, 'close', s);
  assert.notEqual(I('aaj ka hisaab band karo 500').intent, 'close', 'an amount is a deal, not a day end');
});

test('the live stage senses the day end before the sentence is done', () => {
  const d = senseDeal('aaj ka hisaab band karo', C, { uiLang: 'hi' });
  assert.equal(d.kind, 'close'); assert.equal(d.firm, true);
  assert.equal(senseDeal('aaj ka hisaab', C, { uiLang: 'hi' }).kind, 'period');
});

test('each language offers a day-end example sentence', () => {
  for (const lang of ['hi', 'mr', 'en']) assert.ok(EXAMPLES[lang].some((s) => I(s, lang).intent === 'close'), lang);
});

// A fixed shop on Saturday 12 December 2026, 8:30 pm local time.
const NOW = new Date(2026, 11, 12, 20, 30);
const at = (d, h, m = 0, s = 0, ms = 0) => new Date(2026, 11, d, h, m, s, ms).toISOString();
const PEOPLE = Array.from({ length: 10 }, (_, i) => ({ id: 'p' + (i + 1), no: i + 1, name: `Person ${i + 1}`, nameDev: i % 2 ? null : `व्यक्ति ${i + 1}`, phone: '', lang: 'hi' }));
function shopDay() {
  let n = 0;
  const e = (customerId, type, amount, when) => ({ id: 'x' + ++n, customerId, type, amount, items: [], note: '', raw: '', at: when });
  return [
    e('p1', 'credit', 500, at(11, 18)), // yesterday
    e('p2', 'payment', 100, at(11, 23, 59, 59, 999)), // the last moment of yesterday
    e('p4', 'credit', 50, at(12, 0)), // the first moment of today
    e('p1', 'credit', 120, at(12, 9)), e('p1', 'credit', 80, at(12, 11)), e('p3', 'credit', 300, at(12, 13)), e('p5', 'credit', 75.5, at(12, 16)),
    ...PEOPLE.map((p, i) => e(p.id, 'payment', 10 * (i + 1), at(12, 17, i))),
    e('p2', 'payment', 15, at(12, 19)),
    e('p1', 'credit', 999, at(13, 8)), // tomorrow: not part of today's close
  ];
}

test('dayEnd: totals, counts and the change in dues for one day, midnight to midnight', () => {
  const s = K.dayEnd(PEOPLE, shopDay(), NOW);
  assert.equal(s.date, '2026-12-12');
  assert.deepEqual(s.credit, { total: 625.5, count: 5 });
  assert.deepEqual(s.payment, { total: 565, count: 11 });
  assert.equal(s.count, 16);
  assert.equal(s.net, 60.5);
});

test('dayEnd: who paid (biggest first, at most 8, repeat payers added up) and who took the most credit (top 3)', () => {
  const s = K.dayEnd(PEOPLE, shopDay(), NOW);
  assert.deepEqual(s.payers.map((p) => [p.no, p.amount]), [[10, 100], [9, 90], [8, 80], [7, 70], [6, 60], [5, 50], [4, 40], [2, 35]]);
  assert.equal(s.payerCount, 10);
  assert.equal(s.payers.find((p) => p.no === 2).count, 2);
  assert.deepEqual(s.takers.map((p) => [p.no, p.amount, p.count]), [[3, 300, 1], [1, 200, 2], [5, 75.5, 1]]);
  assert.equal(s.takerCount, 4);
  assert.deepEqual(Object.keys(s.payers[0]).sort(), ['amount', 'count', 'id', 'name', 'nameDev', 'no']);
  assert.equal(s.takers[0].nameDev, 'व्यक्ति 3');
});

test('dayEnd: dues outstanding at the close count every entry up to the end of the day, advances left out', () => {
  const s = K.dayEnd(PEOPLE, shopDay(), NOW);
  // p1 500+120+80-10, p3 300-30, p4 50-40, p5 75.5-50; p2 and p6..p10 are in advance
  assert.equal(s.due, 690 + 270 + 10 + 25.5);
  assert.equal(s.dueCount, 4);
});

test('dayEnd changes nothing and is plain JSON', () => {
  const es = shopDay(), cs = structuredClone(PEOPLE), before = structuredClone(es);
  const s = K.dayEnd(cs, es, NOW);
  assert.deepEqual(es, before); assert.deepEqual(cs, PEOPLE);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
});

test('dayEnd on the demo ledger matches the seed rows of the day and the dues list', () => {
  const es = K.seedEntries(NOW.getTime());
  const s = K.dayEnd(C, es, NOW);
  assert.deepEqual(s.credit, { total: 45, count: 1 }); assert.deepEqual(s.payment, { total: 200, count: 1 }); assert.equal(s.net, -155);
  assert.deepEqual(s.payers.map((p) => p.id), ['c7']); assert.deepEqual(s.takers.map((p) => p.id), ['c6']);
  const dl = K.dues(C, es);
  assert.equal(s.due, dl.reduce((a, x) => a + x.bal, 0)); assert.equal(s.dueCount, dl.length);
  const t = K.totals(es, ...Object.values(K.periodRange('today', NOW)));
  assert.equal(s.credit.total, t.credit); assert.equal(s.payment.total, t.payment); assert.equal(s.count, t.count);
});

test('dayEnd on a quiet day and an empty shop', () => {
  const quiet = K.dayEnd(PEOPLE, shopDay(), new Date(2026, 11, 10, 12));
  assert.deepEqual([quiet.credit, quiet.payment, quiet.net, quiet.payers, quiet.takers, quiet.due], [{ total: 0, count: 0 }, { total: 0, count: 0 }, 0, [], [], 0]);
  const none = K.dayEnd([], [], NOW);
  assert.equal(none.count, 0); assert.equal(none.dueCount, 0);
  assert.equal(K.dayEndReply(none, 'hi'), 'आज कोई एंट्री नहीं हुई। कुल बाकी ₹0।');
  assert.equal(K.dayEndReply(none, 'en'), 'No entries today. Total due ₹0.');
});

test('dayEndReply: one short summary in Hindi, Marathi and English', () => {
  const s = K.dayEnd(PEOPLE, shopDay(), NOW);
  assert.equal(K.dayEndReply(s, 'hi'), 'आज का हिसाब: ₹625.5 उधार गया, ₹565 जमा आया। बाकी ₹60.5 बढ़ा। कुल बाकी ₹995.5।');
  assert.equal(K.dayEndReply(s, 'mr'), 'आजचा हिशोब: ₹625.5 उधार गेले, ₹565 जमा झाले. बाकी ₹60.5 ने वाढली. एकूण बाकी ₹995.5.');
  assert.equal(K.dayEndReply(s, 'en'), 'Today: ₹625.5 given on credit, ₹565 received. Dues up ₹60.5. Total due ₹995.5.');
  assert.match(K.dayEndReply({ ...s, net: -40 }, 'hi'), /बाकी ₹40 घटा।/);
  assert.match(K.dayEndReply({ ...s, net: 0 }, 'en'), /Dues unchanged\./);
});

test('dayEndText: plain text to share, in the shop owner\'s language', () => {
  const s = K.dayEnd(PEOPLE, shopDay(), NOW);
  const en = K.dayEndText(s, 'Shree Ganesh Kirana', 'en');
  assert.match(en, /^Shree Ganesh Kirana\nDay end, 12 December 2026\n/);
  assert.match(en, /Credit given: ₹625\.5 \(5 entries\)/); assert.match(en, /Received: ₹565 \(11 entries\)/); assert.match(en, /Dues up: ₹60\.5/);
  assert.match(en, /Paid today:\n10\. Person 10: ₹100\n9\. Person 9: ₹90/); assert.match(en, /\n2 more\n/);
  assert.match(en, /Most credit today:\n3\. Person 3: ₹300\n1\. Person 1: ₹200\n5\. Person 5: ₹75\.5/);
  assert.match(en, /Total due: ₹995\.5 \(4 customers\)$/);
  assert.doesNotMatch(en, /[<>]/);
  const hi = K.dayEndText(s, 'श्री गणेश किराना', 'hi');
  assert.match(hi, /^श्री गणेश किराना\nदिन का हिसाब, /); assert.match(hi, /3\. व्यक्ति 3: ₹300/); assert.match(hi, /कुल बाकी: ₹995\.5 \(4 ग्राहक\)$/);
  const mr = K.dayEndText(K.dayEnd(C, K.seedEntries(NOW.getTime()), NOW), 'दुकान', 'mr');
  assert.match(mr, /उधार दिले: ₹45 \(1 नोंद\)/); assert.match(mr, /7\. लक्ष्मी नाईक: ₹200/);
});
