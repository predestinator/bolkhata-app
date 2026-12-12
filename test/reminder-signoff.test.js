// The reminder ends with the owner's name and the shop phone, so the customer knows who wrote and whom to call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_CUSTOMERS, reminderText, upiLink, payLink, prettyPhone, signOff } from '../src/ledger.js';

const [ramesh] = SEED_CUSTOMERS;
const link = upiLink({ vpa: 'shreeganesh@upi', payee: 'Shree Ganesh Kirana', amount: 215 });

test('prettyPhone writes Indian mobiles as 5 + 5 digits', () => {
  assert.equal(prettyPhone('9876543210'), '98765 43210');
  assert.equal(prettyPhone('+91 98765-43210'), '98765 43210');
  assert.equal(prettyPhone('09876543210'), '98765 43210');
  assert.equal(prettyPhone('  022 2345 678 '), '022 2345 678');
  assert.equal(prettyPhone(''), '');
  assert.equal(prettyPhone(undefined), '');
});

test('signOff names the owner and the shop phone on a new line', () => {
  assert.equal(signOff({ owner: 'Sahil', phone: '9876543210' }), '\n— Sahil, 98765 43210');
  assert.equal(signOff({ owner: 'सुनील' }), '\n— सुनील');
  assert.equal(signOff({ phone: '9876543210' }), '\n— 98765 43210');
  assert.equal(signOff({ owner: '  ', phone: '' }), '');
  assert.equal(signOff(), '');
});

test('reminderText without a sender reads exactly as before', () => {
  const plain = reminderText(ramesh, 215, 'Shree Ganesh Kirana', link);
  assert.equal(reminderText(ramesh, 215, 'Shree Ganesh Kirana', link, {}), plain);
  assert.equal(reminderText(ramesh, 215, 'Shree Ganesh Kirana', link, null), plain);
  assert.doesNotMatch(plain, /—/);
});

test('reminderText signs off in every language and carries the https pay link in the customer\'s language', () => {
  for (const lang of ['hi', 'mr', 'en']) {
    const t = reminderText({ ...ramesh, lang }, 215, 'Shree Ganesh Kirana', link, { owner: 'Sahil', phone: '9876543210' });
    assert.match(t, /₹215/);
    const pay = payLink({ vpa: 'shreeganesh@upi', payee: 'Shree Ganesh Kirana', amount: 215, lang });
    assert.ok(t.includes(` ${pay} `), `${lang}: pay link kept whole: ${t}`);
    assert.ok(!t.includes('upi://'), `${lang}: no raw upi:// link`);
    assert.ok(t.endsWith('\n— Sahil, 98765 43210'), `${lang}: signed`);
  }
});

test('reminderText without UPI still signs off', () => {
  const t = reminderText({ ...ramesh, lang: 'en' }, 90, 'Shree Ganesh Kirana', '', { owner: 'Sahil' });
  assert.match(t, /pay at the shop/);
  assert.ok(t.endsWith('— Sahil'));
});
