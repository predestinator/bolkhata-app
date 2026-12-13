#!/usr/bin/env node
// Bundles the web app's language engine (pure ES modules, no DOM) into one classic script for the iOS app,
// which runs it in JavaScriptCore. Parsing stays identical on web and iOS because it is the same code.
//
//   node scripts/bundle-engine.mjs            writes ios/BolKhata/Resources/engine.js, then verifies it
//   node scripts/bundle-engine.mjs --check    exits 1 if the committed bundle is stale (CI)
//   node scripts/bundle-engine.mjs --out PATH  writes somewhere else
//
// How: each module is wrapped in a function, its import/export statements are rewritten into a small module
// registry, and the modules are emitted in dependency order. The bundle exposes globalThis.BolKhataEngine:
// every export of every module (flat), the modules by name, and a JSON bridge `call(name, argsJSON)` that
// Swift uses so results cross the boundary as plain JSON. No dependencies; Node 18+.
//
// Verification runs the bundle in a fresh `vm` context (no DOM, no Node globals) and checks that it exposes
// the API and that interpret / senseDeal / split / replies give exactly the same results as the modules.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const DEFAULT_OUT = path.join(ROOT, 'ios', 'BolKhata', 'Resources', 'engine.js');

// The engine: language understanding, ledger maths, replies, money. DOM modules are refused below.
export const ENTRY = ['deal.js', 'commands.js', 'parser.js', 'numbers.js', 'lexicon.js', 'translit.js', 'categories.js', 'upi.js', 'ledger.js', 'cash.js', 'calendar.js', 'suggest.js', 'langpolicy.js', 'demo.js', 'context.js', 'session.js', 'priors.js'];
const DOM_MODULES = new Set(['app.js', 'ui.js', 'views.js', 'stage.js', 'store.js', 'photos.js', 'voice.js', 'stt.js', 'ondevice.js', 'sound.js', 'morph.js', 'onboard.js', 'icons.js', 'i18n.js', 'ai.js']);

const IDENT = /^[A-Za-z_$][\w$]*$/;

function fail(msg) { console.error(`bundle-engine: ${msg}`); process.exit(1); }

/** Splits "a, b as c" into [{ local, exported }]. */
function specList(body, file) {
  return body.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = s.match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
    if (!m) fail(`${file}: cannot read specifier "${s}"`);
    return { name: m[1], alias: m[2] || m[1] };
  });
}

const modId = (from, spec, file) => {
  if (!spec.startsWith('./')) fail(`${file}: only relative imports inside src/ are supported, got "${spec}"`);
  return path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
};

/** Rewrites one module's import/export statements. Returns { deps, body, exports }. */
export function transform(file, code) {
  const deps = [];
  const exportsList = []; // { exported, local }
  const reexports = []; // { exported, dep, name }
  let body = code;

  // import { a, b as c } from './x.js';   (may span lines)
  body = body.replace(/^[ \t]*import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"];?[ \t]*$/gm, (_, list, spec) => {
    const id = modId(file, spec, file); deps.push(id);
    const parts = specList(list.replace(/\s+/g, ' '), file).map((x) => (x.name === x.alias ? x.name : `${x.name}: ${x.alias}`));
    return `const { ${parts.join(', ')} } = __require(${JSON.stringify(id)});`;
  });
  // import * as N from './x.js';
  body = body.replace(/^[ \t]*import\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s*from\s*['"]([^'"]+)['"];?[ \t]*$/gm, (_, name, spec) => {
    const id = modId(file, spec, file); deps.push(id);
    return `const ${name} = __require(${JSON.stringify(id)});`;
  });
  // import './x.js';
  body = body.replace(/^[ \t]*import\s*['"]([^'"]+)['"];?[ \t]*$/gm, (_, spec) => {
    const id = modId(file, spec, file); deps.push(id);
    return `__require(${JSON.stringify(id)});`;
  });
  if (/^[ \t]*import\b(?!\s*\()/m.test(body)) fail(`${file}: an import form this bundler does not handle (default import?)`);

  // export { a, b as c } from './x.js';
  body = body.replace(/^[ \t]*export\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"];?[ \t]*$/gm, (_, list, spec) => {
    const id = modId(file, spec, file); deps.push(id);
    for (const x of specList(list.replace(/\s+/g, ' '), file)) reexports.push({ exported: x.alias, dep: id, name: x.name });
    return '';
  });
  // export { a, b as c };
  body = body.replace(/^[ \t]*export\s*\{([^}]*)\};?[ \t]*$/gm, (_, list) => {
    for (const x of specList(list.replace(/\s+/g, ' '), file)) exportsList.push({ exported: x.alias, local: x.name });
    return '';
  });
  // export const|let|var|function|async function|class NAME
  body = body.replace(/^([ \t]*)export\s+(const|let|var|function\*?|async\s+function\*?|class)\s+([A-Za-z_$][\w$]*)/gm, (_, ind, kw, name) => {
    exportsList.push({ exported: name, local: name });
    return `${ind}${kw} ${name}`;
  });
  if (/^[ \t]*export\s+default\b/m.test(body)) fail(`${file}: export default is not supported`);
  if (/^[ \t]*export\b/m.test(body)) fail(`${file}: an export form this bundler does not handle`);
  for (const e of exportsList) if (!IDENT.test(e.local)) fail(`${file}: bad export ${e.local}`);
  return { deps: [...new Set(deps)], body, exports: exportsList, reexports };
}

/** Reads ENTRY and everything it imports, in dependency order (dependencies first). */
export function collect(entry = ENTRY) {
  const mods = new Map();
  const order = [];
  const state = new Map(); // id -> 'visiting' | 'done'
  const visit = (id, chain) => {
    if (state.get(id) === 'done') return;
    if (state.get(id) === 'visiting') fail(`import cycle: ${[...chain, id].join(' -> ')}`);
    if (DOM_MODULES.has(path.posix.basename(id))) fail(`${chain.at(-1) || 'entry'} imports ${id}, which is a DOM/UI module and cannot run in JavaScriptCore`);
    const file = path.join(SRC, id);
    if (!fs.existsSync(file)) fail(`missing module src/${id}`);
    state.set(id, 'visiting');
    const code = fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
    const t = transform(id, code);
    mods.set(id, { id, code, ...t });
    for (const d of t.deps) visit(d, [...chain, id]);
    state.set(id, 'done');
    order.push(id);
  };
  for (const e of entry) visit(e, []);
  const extra = order.filter((id) => !entry.includes(id));
  if (extra.length) console.warn(`bundle-engine: also bundled (imported by the engine): ${extra.join(', ')}`);
  return order.map((id) => mods.get(id));
}

export function build(entry = ENTRY) {
  const mods = collect(entry);
  const hash = crypto.createHash('sha256');
  hash.update(`bundle-format-2\0`); // bump when the wrapper below changes
  for (const m of mods) hash.update(m.id).update('\0').update(m.code).update('\0');
  const version = hash.digest('hex').slice(0, 12);

  const parts = [];
  parts.push(`// Generated by scripts/bundle-engine.mjs from src/{${mods.map((m) => m.id).join(',')}}. Do not edit.
// Source hash ${version}. The same modules run the web app; the iOS app runs this file in JavaScriptCore.
(function (global) {
'use strict';
// JavaScriptCore has the ECMAScript library but not web APIs. The engine uses one: URLSearchParams (upiLink, payLink).
// This stand-in serializes exactly like the WHATWG application/x-www-form-urlencoded serializer.
const URLSearchParams = global.URLSearchParams || class URLSearchParams {
  constructor(init) {
    this.pairs = [];
    if (init && typeof init === 'object') for (const k of Object.keys(init)) this.pairs.push([String(k), String(init[k])]);
  }
  append(k, v) { this.pairs.push([String(k), String(v)]); }
  toString() {
    const enc = (s) => encodeURIComponent(s).replace(/[!'()~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()).replace(/%20/g, '+');
    return this.pairs.map(([k, v]) => enc(k) + '=' + enc(v)).join('&');
  }
};
const __defs = Object.create(null);
const __cache = Object.create(null);
function __require(id) {
  if (__cache[id]) return __cache[id];
  const def = __defs[id];
  if (!def) throw new Error('BolKhataEngine: module not bundled: ' + id);
  const exports = {};
  __cache[id] = exports;
  def(exports, __require);
  return exports;
}
`);
  for (const m of mods) {
    const getters = m.exports.map((e) => `  Object.defineProperty(exports, ${JSON.stringify(e.exported)}, { enumerable: true, get: () => ${e.local} });`);
    const reexp = m.reexports.map((r) => `  Object.defineProperty(exports, ${JSON.stringify(r.exported)}, { enumerable: true, get: () => __require(${JSON.stringify(r.dep)})[${JSON.stringify(r.name)}] });`);
    parts.push(`// ---- src/${m.id} ----
__defs[${JSON.stringify(m.id)}] = function (exports, __require) {
${[...getters, ...reexp].join('\n')}
${m.body.replace(/\s+$/, '')}
};
`);
  }
  parts.push(`
const modules = {};
const api = {};
const owner = {};
for (const id of ${JSON.stringify(mods.map((m) => m.id))}) {
  const ex = __require(id);
  const name = id.replace(/\\.js$/, '');
  modules[name] = ex;
  for (const k of Object.keys(ex)) {
    // A name exported by two modules keeps the first one in dependency order and stays reachable via modules.
    if (k in api) continue;
    api[k] = ex[k];
    owner[k] = name;
  }
}

// JSON bridge for Swift. Arguments and results cross as JSON, so no JSValue juggling on the native side.
// The string "$customers" as an argument stands for the list last given to useCustomers(), so the live stage
// can sense every interim transcript without re-sending the customer list each time.
let customers = [];
function useCustomers(json) {
  const list = typeof json === 'string' ? JSON.parse(json) : json;
  customers = Array.isArray(list) ? list : [];
  return customers.length;
}
function call(name, argsJSON) {
  try {
    const fn = api[name];
    if (typeof fn !== 'function') throw new Error('no engine function ' + name);
    const args = argsJSON ? JSON.parse(argsJSON) : [];
    if (!Array.isArray(args)) throw new Error('arguments must be a JSON array');
    const out = fn.apply(null, args.map((a) => (a === '$customers' ? customers : a)));
    return out === undefined ? 'null' : JSON.stringify(out);
  } catch (e) {
    return JSON.stringify({ __error: String((e && e.message) || e) });
  }
}
function value(name) {
  if (!(name in api)) return JSON.stringify({ __error: 'no engine value ' + name });
  const v = api[name];
  return JSON.stringify(typeof v === 'function' ? null : v);
}

global.BolKhataEngine = Object.freeze(Object.assign({}, api, {
  modules: Object.freeze(modules),
  owner: Object.freeze(owner),
  version: ${JSON.stringify(version)},
  useCustomers,
  call,
  value,
}));
})(typeof globalThis !== 'undefined' ? globalThis : this);
`);
  return { code: parts.join(''), version, mods };
}

// ---------------------------------------------------------------- verification

const SENTENCES = [
  'Ramesh ko 120 udhaar', 'Imran ne 500 jama kiye', 'रमेश को 2 किलो चावल 120 उधार', 'Ramesh bhau, do kilo chawal, ek sau bees, udhaar mein likh do',
  'इमरान ने 500 जमा किए', 'रमेशने तीनशे रुपये भरले', 'Imran paid 500', 'नया ग्राहक सुरेश पवार फोन 98765 43210', 'new customer Anita',
  '7 नंबर को 200 उधार', 'तीन को दो सौ उधार', '7 नंबर का कितना बाकी', 'रमेश को याद दिलाओ', 'रमेशला आठवण करा', 'आज का हिसाब',
  'इस हफ़्ते का हिसाब', 'इस महीने का हिसाब', 'सबका कितना बाकी', 'अनडू', 'मागची नोंद पुसा', 'मोहन को 30 उधार', 'सुनीता को दो किलो आटा उधार',
  'हाँ', 'हो', 'yes', 'नहीं', 'नाही', 'cancel', '90', '7', 'सात', '42 ko 200 udhaar', 'customer 7 balance', 'grahak number 3 ka kitna baaki',
  'saat number wale ko 50 rupaye udhaar', '4 नंबर ने 300 जमा किए', '500 ka recharge Babulal ko', 'naya grahak Raju 300 udhaar',
  'Ramesh ka khata kholo', 'Suresh ka khata kholo', 'reminder bhejo 4 number ko', 'pichli entry hatao', 'Ganesh ko dedh kilo cheeni saade teen sau',
  'Lakshmi tai 2 dozen ande aur ek packet chai 140 likho', 'Meena ji ne do hazaar paanch sau diye', 'help', 'calendar', 'Ramesh',
  'Ramesh ko do kilo', 'Imran ne', 'udhaar', 'kuch bhi nahi samjha', '',
];

async function verify(code, version) {
  const ctx = vm.createContext({});
  vm.runInContext(code, ctx, { filename: 'engine.js' });
  const E = ctx.BolKhataEngine;
  const need = ['interpret', 'senseDeal', 'settle', 'split', 'balanceOf', 'parseUtterance', 'categorize', 'balanceReply', 'savedReply',
    'entryQuestion', 'notUnderstood', 'seedEntries', 'SEED_CUSTOMERS', 'DENOMS', 'CATEGORIES', 'call', 'useCustomers', 'value'];
  const missing = need.filter((k) => E?.[k] === undefined);
  if (missing.length) throw new Error(`bundle does not expose: ${missing.join(', ')}`);
  if (E.version !== version) throw new Error('version mismatch');

  const imp = (f) => import(pathToFileURL(path.join(SRC, f)).href);
  const [cmd, deal, cash, ledger, parser, cats] = await Promise.all(['commands.js', 'deal.js', 'cash.js', 'ledger.js', 'parser.js', 'categories.js'].map(imp));
  const C = ledger.SEED_CUSTOMERS;
  let examples = [];
  try { examples = Object.values((await imp('i18n.js')).EXAMPLES || {}).flat(); } catch { /* optional */ }
  const J = (x) => JSON.stringify(x);
  let checks = 0;
  const same = (label, a, b) => { checks++; if (J(a) !== J(b)) throw new Error(`${label}\n  modules: ${J(a)}\n  bundle:  ${J(b)}`); };

  E.useCustomers(J(C));
  for (const s of [...SENTENCES, ...examples]) {
    for (const uiLang of ['hi', 'mr', 'en']) {
      for (const list of [C, []]) {
        same(`interpret(${J(s)}, ${list.length} customers, ${uiLang})`, cmd.interpret(s, list, { uiLang }), E.interpret(s, JSON.parse(J(list)), { uiLang }));
        same(`senseDeal(${J(s)}, ${list.length} customers, ${uiLang})`, deal.senseDeal(s, list, { uiLang }), E.senseDeal(s, JSON.parse(J(list)), { uiLang }));
      }
      // through the JSON bridge, as Swift calls it
      same(`call interpret ${J(s)} ${uiLang}`, cmd.interpret(s, C, { uiLang }), JSON.parse(E.call('interpret', J([s, '$customers', { uiLang }]))));
    }
    const p = (x) => { const o = { ...x }; delete o.date; return o; };
    same(`parseUtterance(${J(s)})`, p(parser.parseUtterance(s, C)), p(JSON.parse(E.call('parseUtterance', J([s, '$customers'])))));
  }
  for (const a of [0, 1, 7, 99, 120, 1240, 2888, 15000.5, 0.75]) same(`split(${a})`, cash.split(a), JSON.parse(E.call('split', J([a]))));
  const seed = ledger.seedEntries(Date.UTC(2026, 11, 12, 12));
  same('seedEntries', seed, JSON.parse(E.call('seedEntries', J([Date.UTC(2026, 11, 12, 12)]))));
  for (const c of C) {
    const b = ledger.balanceOf(seed, c.id);
    same(`balanceOf ${c.id}`, b, JSON.parse(E.call('balanceOf', J([seed, c.id]))));
    for (const lang of ['hi', 'mr', 'en']) {
      same(`balanceReply ${c.id} ${lang}`, ledger.balanceReply(c, b, lang), JSON.parse(E.call('balanceReply', J([c, b, lang]))));
      same(`entryQuestion ${c.id} ${lang}`, ledger.entryQuestion({ type: 'credit', amount: 120 }, c, false, lang), JSON.parse(E.call('entryQuestion', J([{ type: 'credit', amount: 120 }, c, false, lang]))));
    }
  }
  // web APIs the engine needs, through the stand-ins (a fresh vm context has no URLSearchParams, like JavaScriptCore)
  for (const [vpa, payee, amount, note] of [['shreeganesh@upi', 'Shree Ganesh Kirana', 120, undefined], ["a.b-c_d@ok", "Ram & Sons (Pune)! ~'*", 1240.5, 'उधार बाकी']]) {
    const args = { vpa, payee, amount, ...(note ? { note } : {}) };
    same(`upiLink ${payee}`, ledger.upiLink(args), JSON.parse(E.call('upiLink', J([args]))));
    const link = ledger.upiLink(args);
    for (const lang of ['', 'ta']) same(`payLink ${payee} ${lang}`, ledger.payLink({ ...args, lang }), JSON.parse(E.call('payLink', J([{ ...args, lang }]))));
    same(`reminderPayLink ${payee}`, ledger.reminderText(C[0], amount, payee, link).match(/https:\S+/)?.[0], JSON.parse(E.call('reminderPayLink', J([link, C[0].lang]))));
    for (const c of C.slice(0, 3)) {
      same(`reminderText ${c.id}`, ledger.reminderText(c, amount, payee, link), JSON.parse(E.call('reminderText', J([c, amount, payee, link]))));
      const from = { owner: 'Sahil', phone: '+91 98765-43210' };
      same(`reminderText signed ${c.id}`, ledger.reminderText(c, amount, payee, link, from), JSON.parse(E.call('reminderText', J([c, amount, payee, link, from]))));
      same(`whatsappLink ${c.id}`, ledger.whatsappLink(c.phone, payee), JSON.parse(E.call('whatsappLink', J([c.phone, payee]))));
    }
  }
  same('categorize', cats.categorize({ type: 'credit', items: [{ key: 'rice' }] }), JSON.parse(E.call('categorize', J([{ type: 'credit', items: [{ key: 'rice' }] }]))));
  const err = JSON.parse(E.call('nope', '[]'));
  if (!err.__error) throw new Error('bridge did not report an unknown function');

  // the two sentences the iOS unit tests check
  const r1 = JSON.parse(E.call('interpret', J(['Ramesh ko 120 udhaar', [], { uiLang: 'hi' }])));
  const r2 = JSON.parse(E.call('interpret', J(['Imran ne 500 jama kiye', [], { uiLang: 'hi' }])));
  if (!(r1.intent === 'entry' && r1.type === 'credit' && r1.amount === 120)) throw new Error('Ramesh ko 120 udhaar is not credit 120: ' + J(r1));
  if (!(r2.intent === 'entry' && r2.type === 'payment' && r2.amount === 500)) throw new Error('Imran ne 500 jama kiye is not payment 500: ' + J(r2));
  return checks;
}

// ---------------------------------------------------------------- CLI

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const out = outIdx >= 0 ? path.resolve(args[outIdx + 1]) : DEFAULT_OUT;
  const { code, version, mods } = build();
  try {
    const checks = await verify(code, version);
    console.log(`bundle-engine: verified ${checks} results identical to the modules`);
  } catch (e) {
    fail(`verification failed: ${e.message}`);
  }
  if (args.includes('--check')) {
    const current = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
    if (current !== code) fail(`${path.relative(ROOT, out)} is stale; run node scripts/bundle-engine.mjs`);
    console.log(`bundle-engine: ${path.relative(ROOT, out)} is up to date (${version})`);
  } else {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, code);
    console.log(`bundle-engine: wrote ${path.relative(ROOT, out)} (${mods.length} modules, ${(code.length / 1024).toFixed(1)} KB, ${version})`);
  }
}
