// Newer browser APIs, tested against fakes of their documented shapes. No browser, no network.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as OD from '../src/ondevice.js';
import * as AI from '../src/ai.js';
import { browserProvider, scriptProvider, pickProvider } from '../src/stt.js';
import { interpret } from '../src/commands.js';
import { SEED_CUSTOMERS as C } from '../src/ledger.js';

const g = globalThis;
beforeEach(() => { delete g.SpeechRecognition; delete g.webkitSpeechRecognition; delete g.SpeechRecognitionPhrase; delete g.LanguageModel; AI._reset(); g.window = g; });

class Phrase { constructor(phrase, boost) { this.phrase = phrase; this.boost = boost; } }
function fakeSR({ available = 'available', withLocal = true, withPhrases = true, legacy = false } = {}) {
  const made = [];
  class SR {
    constructor() { made.push(this); if (withLocal) this.processLocally = false; if (withPhrases) this.phrases = []; }
    start() { this.started = true; }
    stop() { this.onend?.(); }
    emit(texts, isFinal = false) { this.onresult?.({ results: texts.map((t) => Object.assign([{ transcript: t }], { isFinal })) }); }
  }
  if (legacy) { SR.availableOnDevice = async () => available; SR.installOnDevice = async () => true; }
  else { SR.available = async (o) => { SR.asked = o; return available; }; SR.install = async (o) => { SR.installed = o; return true; }; }
  SR.made = made;
  return SR;
}

test('on-device speech: availability and install with the current and the older API names', async () => {
  assert.equal(await OD.localSpeech('hi-IN'), 'unsupported');
  g.SpeechRecognition = fakeSR({ available: 'downloadable' });
  assert.equal(await OD.localSpeech('hi-IN'), 'downloadable');
  assert.deepEqual(g.SpeechRecognition.asked, { langs: ['hi-IN'], processLocally: true });
  assert.equal(await OD.installLocalSpeech('hi-IN'), true);
  assert.deepEqual(g.SpeechRecognition.installed, { langs: ['hi-IN'], processLocally: true });
  delete g.SpeechRecognition; g.webkitSpeechRecognition = fakeSR({ legacy: true });
  assert.equal(await OD.localSpeech('mr-IN'), 'available');
  assert.equal(await OD.installLocalSpeech('mr-IN'), true);
  g.webkitSpeechRecognition = class { static available() { throw new Error('boom'); } };
  assert.equal(await OD.localSpeech('hi-IN'), 'unavailable');
});

test('recognizer: on-device switch, phrase biasing, and graceful absence', () => {
  g.SpeechRecognitionPhrase = Phrase;
  const rec = { processLocally: false, phrases: [] };
  assert.equal(OD.makeLocal(rec), true); assert.equal(rec.processLocally, true);
  const old = { mode: '' }; assert.equal(OD.makeLocal(old), true); assert.equal(old.mode, 'ondevice-only');
  assert.equal(OD.makeLocal({}), false);
  assert.equal(OD.biasPhrases(rec, ['Ramesh Patil', 'रमेश पाटील', 'Ramesh Patil', '']), 2);
  assert.equal(rec.phrases[0].boost, 3);
  delete g.SpeechRecognitionPhrase;
  assert.equal(OD.biasPhrases({ phrases: [] }, ['x']), 0);
});

test('browser provider: local mode + names as phrases + interim then final', async () => {
  g.SpeechRecognitionPhrase = Phrase;
  g.SpeechRecognition = fakeSR();
  const p = browserProvider({ local: true });
  const got = { interim: [], final: null, ended: false };
  p.start({ lang: 'hi-IN', hints: ['Ramesh Patil', 'Imran Shaikh'], onInterim: (t) => got.interim.push(t), onFinal: (t) => (got.final = t), onEnd: () => (got.ended = true) });
  const rec = g.SpeechRecognition.made[0];
  assert.equal(rec.processLocally, true); assert.equal(rec.lang, 'hi-IN'); assert.equal(rec.phrases.length, 2); assert.equal(p.local, true);
  rec.emit(['Ramesh ko']); rec.emit(['Ramesh ko 200 udhaar'], true); rec.onend();
  assert.deepEqual(got.interim, ['Ramesh ko', 'Ramesh ko 200 udhaar']);
  assert.equal(got.final, 'Ramesh ko 200 udhaar'); assert.equal(got.ended, true);
});

test('browser provider retries once without phrases when the recognizer refuses them', () => {
  g.SpeechRecognitionPhrase = Phrase;
  g.SpeechRecognition = fakeSR();
  const p = browserProvider({ local: true });
  let ends = 0;
  p.start({ lang: 'hi-IN', hints: ['Ramesh'], onEnd: () => ends++ });
  const first = g.SpeechRecognition.made[0];
  first.onerror({ error: 'phrases-not-supported' }); first.onend();
  assert.equal(ends, 0, 'the retry is internal');
  const second = g.SpeechRecognition.made[1];
  assert.ok(second, 'started again'); assert.equal(second.phrases.length, 0, 'without phrases');
  second.onend(); assert.equal(ends, 1);
});

test('auto picks on-device first, then Wispr, then browser', () => {
  assert.equal(pickProvider('auto', { wispr: false }, 'available').id, 'local');
  assert.equal(pickProvider('auto', { wispr: true }, 'downloadable').id, 'wispr');
  assert.equal(pickProvider('auto', { wispr: false }, 'unsupported').id, 'browser');
  assert.equal(pickProvider('browser', { wispr: true }, 'available').id, 'browser');
  assert.equal(pickProvider('local', {}, 'unsupported').id, 'local');
});

test('script provider speaks a sentence word by word, and can be stopped', async () => {
  const seen = [];
  await new Promise((done) => scriptProvider('Imran ne 500 jama', { wordMs: 2, holdMs: 2 }).start({ onInterim: (t) => seen.push(t), onFinal: (t) => seen.push('=' + t), onEnd: done }));
  assert.deepEqual(seen, ['Imran', 'Imran ne', 'Imran ne 500', 'Imran ne 500 jama', '=Imran ne 500 jama']);
  let ended = 0, finals = 0;
  const p = scriptProvider('a b c', { wordMs: 50 });
  p.start({ onFinal: () => finals++, onEnd: () => ended++ });
  p.stop(); p.stop();
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(ended, 1); assert.equal(finals, 0);
});

test('wake lock, vibration, share, persistence degrade to no-ops', async () => {
  assert.equal(OD.buzz([10]), false);
  assert.equal(await OD.shareText({ text: 'x' }), 'unsupported');
  assert.equal(await OD.persistStorage(), false);
  assert.equal(await OD.keepAwake(true), false);
  assert.equal(OD.awake(), false);
});

// ---------- on-device language model ----------
function fakeLM({ availability = 'available', reply = {} } = {}) {
  const log = { created: null, prompts: [] };
  class Session {
    async prompt(text, opts) { log.prompts.push({ text, opts }); return typeof reply === 'function' ? reply(text) : JSON.stringify(reply); }
    async clone() { return new Session(); }
    destroy() { log.destroyed = (log.destroyed || 0) + 1; }
  }
  g.LanguageModel = {
    async availability(o) { log.asked = o; return availability; },
    async create(o) { log.created = o; return new Session(); },
  };
  return log;
}

test('model status: unsupported, available (declaring only languages Chrome accepts), downloadable, cached refusal', async () => {
  assert.equal(await AI.aiStatus(), 'unsupported');
  const log = fakeLM();
  assert.equal(await AI.aiStatus(), 'available');
  assert.deepEqual(log.asked.expectedInputs[0].languages, ['en']);
  AI._reset(); let calls = 0;
  g.LanguageModel = { async availability() { calls++; return 'unavailable'; } };
  assert.equal(await AI.aiStatus(), 'unavailable'); assert.equal(await AI.aiStatus(), 'unavailable');
  assert.equal(calls, 1, 'a refused option is not asked again this session');
  AI._reset(); fakeLM({ availability: 'downloadable' });
  assert.equal(await AI.aiStatus(), 'downloadable');
  assert.equal(await AI.aiRewrite('anything'), null, 'never downloads on its own');
});

test('model output becomes a plain command that the rule parser then reads', () => {
  const cases = [
    [{ kind: 'credit', customer: 'Ramesh', amount: 120, items: '2 kg rice' }, 'Ramesh ko 2 kg rice 120 rupaye udhaar', 'entry'],
    [{ kind: 'payment', number: 3, amount: 500 }, '3 number ne 500 rupaye jama kiye', 'entry'],
    [{ kind: 'balance', customer: 'Sunita' }, 'Sunita ka kitna baaki', 'balance'],
    [{ kind: 'register', customer: 'Anil' }, 'naya grahak Anil', 'register'],
    [{ kind: 'remind', customer: 'Meena' }, 'Meena ko yaad dilao', 'remind'],
    [{ kind: 'undo' }, 'undo', 'undo'],
  ];
  for (const [f, phrase, intent] of cases) {
    assert.equal(AI.canonical(f), phrase);
    assert.equal(interpret(phrase, C).intent, intent, phrase);
  }
  const e = interpret(AI.canonical(cases[0][0]), C);
  assert.equal(e.customer.no, 1); assert.equal(e.amount, 120); assert.equal(e.type, 'credit');
  assert.equal(interpret(AI.canonical(cases[1][0]), C).type, 'payment');
  assert.equal(AI.canonical({ kind: 'none' }), null);
  assert.equal(AI.canonical({ kind: 'credit' }), null, 'no customer, no command');
  assert.equal(AI.canonical({ kind: 'credit', customer: 'R<script>', amount: -5 }), 'R script ko udhaar');
  assert.equal(AI.canonical({ kind: 'hack' }), null);
  assert.equal(AI.canonical(null), null);
});

test('rewrite: one prompt with the schema and the customer list, on a throwaway clone', async () => {
  const log = fakeLM({ reply: { kind: 'credit', customer: 'Ramesh Patil', amount: 60, items: 'sugar' } });
  const r = await AI.aiRewrite('woh Ramesh wale ko saath ka cheeni de diya', { customers: C });
  assert.equal(r.phrase, 'Ramesh Patil ko sugar 60 rupaye udhaar');
  assert.equal(log.created.initialPrompts[0].role, 'system');
  assert.deepEqual(log.prompts[0].opts.responseConstraint, AI.SCHEMA);
  assert.match(log.prompts[0].text, /1: Ramesh Patil \/ रमेश पाटील/);
  assert.equal(log.destroyed, 1);
  AI._reset(); fakeLM({ reply: () => 'not json' });
  assert.equal(await AI.aiRewrite('x'), null);
  AI._reset(); fakeLM({ reply: () => '```json\n{"kind":"undo"}\n```' });
  assert.equal((await AI.aiRewrite('pichla hata do')).phrase, 'undo');
});
