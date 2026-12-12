// The ledger state: load, save, backup and restore. One live `st` binding shared by every module.
// localStorage holds customers, entries, settings, the menu and orders (small, synchronous, survives offline); photos
// live in IndexedDB. State and backups are v3 (v2 plus menu and orders); v2 data and backups are read and upgraded.
import * as K from './ledger.js';
import { isLang } from './langs.js';
import { COURSES } from './menu.js';

export const LS = 'bolkhata.v2';
const OLD = 'bolkhata.v1';

function read(storage) {
  try { const s = JSON.parse(storage.getItem(LS)); if (s?.customers) return withDefaults(s.v === 2 || s.v === 3 ? s : K.migrate(s)); } catch { /* fall through */ }
  try { const o = JSON.parse(storage.getItem(OLD)); if (o?.customers) return withDefaults(K.migrate(o)); } catch { /* fall through */ }
  return K.freshState();
}
/** v2 or v3 -> v3: settings over the defaults, a menu and an order list (empty for a kirana). */
const withDefaults = (s) => ({ ...s, v: 3, menu: Array.isArray(s.menu) ? s.menu : [], orders: Array.isArray(s.orders) ? s.orders : [],
  settings: { ...K.DEFAULT_SETTINGS, ...(s.settings || {}) } });

const mem = new Map();
const fallbackStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const storage = (() => { try { const s = globalThis.localStorage; s.setItem('bolkhata.probe', '1'); s.removeItem('bolkhata.probe'); return s; } catch { return fallbackStorage; } })();

export let st = read(storage);
let frozen = false; // the demo plays on a copy and must not write

/** Writes the state. Returns false when storage refused it (quota, private mode); the caller tells the user. */
export function save() {
  if (frozen) return true;
  try { storage.setItem(LS, JSON.stringify(st)); return true; } catch { return false; }
}
export function replace(next, { persist = true } = {}) { st = next; if (persist) save(); }
export function freeze(on) { frozen = on; }

/** Checks and normalises a backup file (v2 or v3). Throws with a short reason when it isn't one. Returns a v3 state. */
export function parseBackup(obj) {
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.customers) || !Array.isArray(obj.entries)) throw new Error('not a BolKhata backup');
  if (obj.v != null && !(Number(obj.v) >= 1 && Number(obj.v) <= 3)) throw new Error('backup from a newer BolKhata');
  const nos = new Set(), ids = new Set();
  const customers = obj.customers.map((c, i) => {
    const no = Number(c?.no);
    if (typeof c?.id !== 'string' || !c.id || ids.has(c.id)) throw new Error(`customer ${i + 1}: bad id`);
    if (!Number.isInteger(no) || no < 1 || no > K.MAX_NO || nos.has(no)) throw new Error(`customer ${i + 1}: bad number`);
    if (typeof c.name !== 'string' || !c.name.trim()) throw new Error(`customer ${i + 1}: no name`);
    ids.add(c.id); nos.add(no);
    return { id: c.id, no, name: c.name.trim().slice(0, 80), nameDev: typeof c.nameDev === 'string' ? c.nameDev.slice(0, 80) : null,
      phone: String(c.phone || '').replace(/\D/g, '').slice(-10), lang: isLang(c.lang) ? c.lang : 'hi', ...(c.createdAt ? { createdAt: String(c.createdAt) } : {}),
      ...(c.waOk === true ? { waOk: true, ...(c.waOkAt && !Number.isNaN(Date.parse(c.waOkAt)) ? { waOkAt: new Date(c.waOkAt).toISOString() } : {}) } : {}) };
  });
  const entries = obj.entries.map((e, i) => {
    const amount = Number(e?.amount);
    if (typeof e?.id !== 'string' || !ids.has(e.customerId)) throw new Error(`entry ${i + 1}: unknown customer`);
    if (!['credit', 'payment'].includes(e.type)) throw new Error(`entry ${i + 1}: bad type`);
    if (!(amount > 0) || !Number.isFinite(amount)) throw new Error(`entry ${i + 1}: bad amount`);
    if (Number.isNaN(Date.parse(e.at))) throw new Error(`entry ${i + 1}: bad date`);
    return { id: e.id, customerId: e.customerId, type: e.type, amount: Math.round(amount * 100) / 100, items: Array.isArray(e.items) ? e.items : [],
      note: String(e.note || '').slice(0, 200), raw: String(e.raw || '').slice(0, 300), at: new Date(e.at).toISOString(), cat: typeof e.cat === 'string' ? e.cat : 'other',
      ...(typeof e.orderId === 'string' && e.orderId ? { orderId: e.orderId.slice(0, 60) } : {}) };
  });
  const menu = parseMenu(obj.menu);
  const orders = parseOrders(obj.orders, ids);
  const settings = { ...K.DEFAULT_SETTINGS, ...(obj.settings && typeof obj.settings === 'object' ? obj.settings : {}) };
  const photos = obj.photos && typeof obj.photos === 'object'
    ? Object.fromEntries(Object.entries(obj.photos).filter(([id, url]) => ids.has(id) && /^data:image\/(png|jpeg|webp);base64,/.test(String(url))))
    : {};
  return { state: { v: 3, customers, entries, settings, menu, orders }, photos };
}

const str = (x, n) => String(x ?? '').trim().slice(0, n);
const money = (x) => { const n = Number(x); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };
/** Menu items: id, a name (one per language, or a single string), price, course, aliases and tags. */
function parseMenu(list) {
  if (list == null) return [];
  if (!Array.isArray(list)) throw new Error('menu: not a list');
  const ids = new Set();
  return list.map((m, i) => {
    const id = str(m?.id, 60);
    if (!id || ids.has(id)) throw new Error(`menu item ${i + 1}: bad id`);
    const names = typeof m.name === 'string' ? { en: m.name } : m.name && typeof m.name === 'object' ? m.name : {};
    const name = Object.fromEntries(Object.entries(names).filter(([l, v]) => isLang(l) && typeof v === 'string' && v.trim()).map(([l, v]) => [l, str(v, 80)]));
    if (!Object.keys(name).length) throw new Error(`menu item ${i + 1}: no name`);
    const price = money(m.price);
    if (price == null) throw new Error(`menu item ${i + 1}: bad price`);
    ids.add(id);
    const words = (a, n) => (Array.isArray(a) ? a : []).filter((x) => typeof x === 'string' && x.trim()).slice(0, n).map((x) => str(x, 80));
    return { id, name, aliases: words(m.aliases, 60), price, course: COURSES.includes(m.course) ? m.course : 'main', tags: words(m.tags, 20) };
  });
}
/** Orders: lines at the price they were ordered at (an item since taken off the menu stays); a khata order names a known customer. */
function parseOrders(list, customerIds) {
  if (list == null) return [];
  if (!Array.isArray(list)) throw new Error('orders: not a list');
  const ids = new Set();
  return list.map((o, i) => {
    const id = str(o?.id, 60);
    if (!id || ids.has(id)) throw new Error(`order ${i + 1}: bad id`);
    if (Number.isNaN(Date.parse(o.at))) throw new Error(`order ${i + 1}: bad date`);
    if (!['open', 'paid', 'khata'].includes(o.status)) throw new Error(`order ${i + 1}: bad status`);
    const customerId = o.customerId == null || o.customerId === '' ? null : String(o.customerId);
    if (customerId && !customerIds.has(customerId)) throw new Error(`order ${i + 1}: unknown customer`);
    if (o.status === 'khata' && !customerId) throw new Error(`order ${i + 1}: khata without a customer`);
    const lines = (Array.isArray(o.lines) ? o.lines : []).map((l, j) => {
      const qty = Number(l?.qty), price = money(l?.price);
      const itemId = str(l?.itemId, 60);
      if (!itemId || !(qty > 0) || !Number.isFinite(qty) || price == null) throw new Error(`order ${i + 1}: bad line ${j + 1}`);
      return { itemId, qty: Math.round(qty * 100) / 100, price };
    });
    const table = o.table == null || o.table === '' ? null : Number(o.table);
    ids.add(id);
    return { id, at: new Date(o.at).toISOString(), table: Number.isInteger(table) && table > 0 ? table : null, lines,
      total: Math.round(lines.reduce((s, l) => s + l.qty * l.price, 0) * 100) / 100, status: o.status, customerId,
      ...(typeof o.paidBy === 'string' ? { paidBy: str(o.paidBy, 20) } : {}),
      ...(typeof o.entryId === 'string' && o.entryId ? { entryId: str(o.entryId, 60) } : {}),
      ...(o.paidAt && !Number.isNaN(Date.parse(o.paidAt)) ? { paidAt: new Date(o.paidAt).toISOString() } : {}) };
  });
}

export function backupBlob(photos = {}) {
  return new Blob([JSON.stringify({ ...withDefaults(st), photos, exportedAt: new Date().toISOString(), app: 'bolkhata' }, null, 1)], { type: 'application/json' });
}
