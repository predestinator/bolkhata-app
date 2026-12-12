import { test } from 'node:test';
import assert from 'node:assert/strict';
import { split, sum, cashHTML, padHTML, pieceHTML, DENOMS, DENOM } from '../src/cash.js';

test('amounts split into the notes and coins a shopkeeper would hand over', () => {
  const s = (a) => split(a).stacks.map((x) => `${x.n}x${x.v}`).join(' ');
  assert.equal(s(120), '1x100 1x20');
  assert.equal(s(1240), '2x500 1x200 2x20');
  assert.equal(s(95), '1x50 2x20 1x5');
  assert.equal(s(8), '1x5 1x2 1x1');
  assert.equal(s(0), '');
  assert.equal(split(12000).stacks[0].n, 24);
  assert.equal(split(99.5).paise, 50);
  assert.equal(split(-5).pieces, 0);
  assert.equal(split('abc').pieces, 0);
  for (const a of [1, 7, 49, 388, 1999, 25075]) assert.equal(sum(split(a).stacks), a, `round trip ${a}`);
});

test('denominations: largest first, notes sized by their real width, coins last', () => {
  assert.deepEqual(DENOMS.map((d) => d.v), [500, 200, 100, 50, 20, 10, 5, 2, 1]);
  const notes = DENOMS.filter((d) => d.kind === 'note');
  for (let i = 1; i < notes.length; i++) assert.ok(notes[i - 1].mm > notes[i].mm, 'bigger value, wider note');
  assert.equal(DENOM[100].fill, '#b9a7d9');
});

test('HTML: stacks carry a count, the group has a readable label, the pad has every piece', () => {
  const h = cashHTML(1240);
  assert.match(h, /role="img" aria-label="₹1,240"/);
  assert.match(h, /data-v="500" data-n="2"><b>500<\/b><i>×2<\/i>/);
  assert.doesNotMatch(pieceHTML(DENOM[10]), /×/);
  assert.match(cashHTML(0), /cash empty/);
  assert.match(cashHTML(10.5), /50p/);
  assert.match(cashHTML(5, { label: 'paanch "rupaye"' }), /aria-label="paanch &quot;rupaye&quot;"/);
  assert.equal((padHTML().match(/<button/g) || []).length, 9);
});
