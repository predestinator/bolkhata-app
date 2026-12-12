// On-device language model fallback (the browser's built-in Prompt API, LanguageModel). Nothing leaves the phone.
// Used only when the rule parser can't read a sentence. The model never writes to the ledger: it rewrites the
// sentence into the app's own plain command form ("Ramesh ko 120 rupaye udhaar"), which then goes through the same
// deterministic parser and the same "is this right?" card as speech. A wrong guess costs one "nahi".
const g = globalThis;
const LM = () => g.LanguageModel || null;

export const KIND = ['credit', 'payment', 'balance', 'register', 'remind', 'undo', 'none'];
export const SCHEMA = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: KIND },
    customer: { type: 'string' },
    number: { type: 'integer' },
    amount: { type: 'number' },
    items: { type: 'string' },
  },
  required: ['kind'],
  additionalProperties: false,
};
export const SYSTEM = `You read one sentence said by the owner of a small shop in India (Hindi, Marathi, English or a mix, any script) and return the ledger action as JSON.
kind: credit = goods or money given on credit (udhaar) to a customer; payment = a customer paid money (jama); balance = asks how much a customer owes; register = add a new customer; remind = send a payment reminder; undo = remove the last entry; none = anything else.
customer: the customer's name, written as in the customer list when it matches one. number: the customer number, only if one was said. amount: rupees as a number, only if said. items: what was given, in a few words.
Never invent a name, number or amount that was not said.`;

// Declared languages must be ones the browser lists as supported, or it aborts the request (Chrome 158 lists
// de, en, es, fr, ja). Hindi and Marathi words still reach the model as input text; it only answers in English JSON.
// If a later browser lists Hindi, add it here as the first option.
const OPTIONS = [
  { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] },
];
let chosen = null, base = null, creating = null;
const refused = new Set(); // options the browser rejected this session (unsupported language, no model): not asked again

/** 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unsupported' */
export async function aiStatus() {
  const M = LM();
  if (typeof M?.availability !== 'function') return 'unsupported';
  for (const o of chosen ? [chosen] : OPTIONS.filter((x) => !refused.has(x))) {
    try {
      const a = String(await M.availability(o));
      if (a !== 'unavailable') { chosen = o; return a; }
      refused.add(o);
    } catch { refused.add(o); }
  }
  return 'unavailable';
}

/** Creates the session, downloading the model if needed. Call from a tap the first time. */
export async function aiPrepare(onProgress) {
  if (base) return base;
  if (creating) return creating;
  const M = LM();
  if (!M) throw new Error('unsupported');
  if (!chosen && (await aiStatus()) === 'unavailable') throw new Error('unavailable');
  creating = M.create({
    ...(chosen || OPTIONS[1]),
    initialPrompts: [{ role: 'system', content: SYSTEM }],
    monitor(m) { m.addEventListener?.('downloadprogress', (e) => onProgress?.(e.loaded)); },
  }).then((s) => (base = s)).finally(() => { creating = null; });
  return creating;
}

export const aiReady = () => !!base;
export function _reset() { chosen = null; base = null; creating = null; refused.clear(); }

const clean = (s, max) => String(s ?? '').replace(/[^\p{L}\p{M}\p{N}\s.]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** The model's fields -> one sentence in the app's command form, or null. */
export function canonical(f) {
  if (!f || typeof f !== 'object' || !KIND.includes(f.kind) || f.kind === 'none') return null;
  if (f.kind === 'undo') return 'undo';
  const who = Number.isInteger(f.number) && f.number > 0 && f.number < 1000 ? `${f.number} number` : clean(f.customer, 40).replace(/\d/g, '').trim();
  if (!who) return null;
  const amt = Number(f.amount) > 0 ? String(Math.round(Number(f.amount) * 100) / 100) : '';
  const items = clean(f.items, 60);
  switch (f.kind) {
    case 'credit': return [who, 'ko', items, amt && `${amt} rupaye`, 'udhaar'].filter(Boolean).join(' ');
    case 'payment': return [who, 'ne', amt && `${amt} rupaye`, 'jama kiye'].filter(Boolean).join(' ');
    case 'balance': return `${who} ka kitna baaki`;
    case 'register': return `naya grahak ${who}`;
    case 'remind': return `${who} ko yaad dilao`;
    default: return null;
  }
}

/** Rewrites one hard sentence. Returns { phrase, fields } or null (no model, timeout, nothing usable). */
export async function aiRewrite(text, { customers = [], timeoutMs = 6000 } = {}) {
  if (!base) {
    if ((await aiStatus()) !== 'available') return null;
    try { await aiPrepare(); } catch { return null; }
  }
  let s = base;
  try { if (typeof base.clone === 'function') s = await base.clone(); } catch { s = base; }
  const list = customers.slice(0, 80).map((c) => `${c.no}: ${c.name}${c.nameDev ? ' / ' + c.nameDev : ''}`).join('\n');
  try {
    const signal = g.AbortSignal?.timeout ? AbortSignal.timeout(timeoutMs) : undefined;
    const out = await s.prompt(`Customer list:\n${list || '(none)'}\n\nThe shop owner said: "${clean(text, 300)}"`, { responseConstraint: SCHEMA, signal });
    const fields = JSON.parse(String(out).replace(/^```(?:json)?|```$/g, '').trim());
    const phrase = canonical(fields);
    return phrase ? { phrase, fields } : null;
  } catch { return null; }
  finally { if (s !== base) try { s.destroy?.(); } catch {} }
}
