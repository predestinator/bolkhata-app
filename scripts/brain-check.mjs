// The brain check: the voice-qa script's sentences through live /api/read (Gemini) and src/session.js (the deal
// rules), on the demo book. No phone, no audio: when this passes and the phone fails, the bug is in the app glue.
// node scripts/brain-check.mjs [base-url]
import { createSession } from '../src/session.js';
import { SEED_CUSTOMERS } from '../src/ledger.js';
const BASE = process.argv[2] || 'https://bolkhata-in.fly.dev';
const lines = ['रमेश को दो किलो चावल एक सौ बीस उधार', 'हाँ', 'रमेश को', 'दो सौ उधार', 'नहीं, ढाई सौ', 'हाँ', 'इमरान ने पाँच सौ दिए', 'हाँ', 'एक सौ बीस उधार', 'मीना', 'नहीं'];
const s = createSession({ customers: SEED_CUSTOMERS, entries: [], business: 'kirana', lang: 'hi' });
const customerList = SEED_CUSTOMERS.map(({ id, no, name, nameDev }) => ({ id, no, name, nameDev }));
let seq = 0, at = Date.now();
for (const text of lines) {
  const context = { ...s.context(), customerList, business: 'kirana', lang: 'hi' };
  const r = await (await fetch(`${BASE}/api/read`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, lang: 'hi', final: true, context }) })).json();
  at += 4000;
  const snap = s.apply({ ...r, seq: ++seq, final: true }, { text, at });
  const w = snap.slots?.who; const sl = snap.slots || {};
  console.log(`${text.padEnd(28)} → read ${r.intent}/${r.kind}/${r.whoId}/${r.amount} | ${snap.state} who=${w?.name || w?.newName || '-'} ${sl.kind?.value || '-'} ₹${sl.amount?.value ?? '-'} ${snap.guard || ''} ${snap.saved ? 'SAVED ' + snap.saved.customerId + ' ' + snap.saved.type + ' ' + snap.saved.amount : ''} ev=${(snap.events || []).join(',')}`);
}
