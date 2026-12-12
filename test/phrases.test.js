// Shape check for the shopkeeper phrase fixtures. These are expected readings of
// spoken lines, not assertions that the parser already returns them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { scriptLang } from '../src/langs.js';

const LANGS = ['bn', 'te', 'ta', 'gu', 'kn', 'or', 'ml', 'pa'];
const dir = new URL('./fixtures/', import.meta.url);

test('phrase fixtures cover the eight languages and parse', () => {
  const files = readdirSync(dir).filter((f) => f.startsWith('phrases-') && f.endsWith('.json')).sort();
  assert.deepEqual(files, LANGS.map((l) => `phrases-${l}.json`).sort());
  for (const lang of LANGS) {
    const rows = JSON.parse(readFileSync(new URL(`phrases-${lang}.json`, dir), 'utf8'));
    assert.equal(rows.length, 40, lang);
    const says = new Set();
    const counts = { credit: 0, payment: 0, balance: 0, register: 0 };
    for (const row of rows) {
      assert.equal(typeof row.say, 'string');
      assert.ok(row.say.trim(), lang);
      assert.equal(says.has(row.say), false, `${lang} duplicate: ${row.say}`);
      says.add(row.say);
      assert.equal(scriptLang(row.say), lang, row.say);
      if (row.intent === 'entry') {
        assert.ok(row.type === 'credit' || row.type === 'payment', row.say);
        assert.equal(typeof row.amount, 'number');
        assert.ok(row.amount > 0 && Number.isFinite(row.amount), row.say);
        assert.equal(typeof row.name, 'string');
        assert.match(row.name, /^[A-Z][a-z]+$/);
        assert.deepEqual(Object.keys(row), ['say', 'intent', 'type', 'amount', 'name']);
        counts[row.type]++;
      } else if (row.intent === 'balance') {
        const byNo = Object.hasOwn(row, 'no');
        if (byNo) {
          assert.equal(typeof row.no, 'number');
          assert.ok(Number.isInteger(row.no) && row.no >= 1 && row.no <= 999, row.say);
          assert.equal(row.name, undefined);
          assert.deepEqual(Object.keys(row), ['say', 'intent', 'no']);
        } else {
          assert.equal(typeof row.name, 'string');
          assert.match(row.name, /^[A-Z][a-z]+$/);
          assert.deepEqual(Object.keys(row), ['say', 'intent', 'name']);
        }
        counts.balance++;
      } else if (row.intent === 'register') {
        assert.equal(typeof row.name, 'string');
        assert.match(row.name, /^[A-Z][a-z]+$/);
        if (row.phone != null) {
          assert.match(row.phone, /^\d{10}$/);
          assert.deepEqual(Object.keys(row), ['say', 'intent', 'name', 'phone']);
        } else {
          assert.deepEqual(Object.keys(row), ['say', 'intent', 'name']);
        }
        counts.register++;
      } else {
        assert.fail(`${lang}: bad intent ${row.intent}`);
      }
    }
    assert.deepEqual(counts, { credit: 10, payment: 10, balance: 10, register: 10 }, lang);
  }
});
