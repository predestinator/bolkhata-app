// The ledger state: load, save, backup and restore. One live `st` binding shared by every module.
// localStorage holds customers, entries and settings (small, synchronous, survives offline); photos live in IndexedDB.
import * as K from './ledger.js';

export const LS = 'bolkhata.v2';
const OLD = 'bolkhata.v1';

function read(storage) {
  try { const s = JSON.parse(storage.getItem(LS)); if (s?.customers) return s.v === 2 ? withDefaults(s) : K.migrate(s); } catch { /* fall through */ }
  try { const o = JSON.parse(storage.getItem(OLD)); if (o?.customers) return K.migrate(o); } catch { /* fall through */ }
  return K.freshState();
}
const withDefaults = (s) => ({ ...s, settings: { ...K.DEFAULT_SETTINGS, ...(s.settings || {}) } });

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

/** Checks and normalises a backup file. Throws with a short reason when it isn't one. */
export function parseBackup(obj) {
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.customers) || !Array.isArray(obj.entries)) throw new Error('not a BolKhata backup');
  const nos = new Set(), ids = new Set();
  const customers = obj.customers.map((c, i) => {
    const no = Number(c?.no);
    if (typeof c?.id !== 'string' || !c.id || ids.has(c.id)) throw new Error(`customer ${i + 1}: bad id`);
    if (!Number.isInteger(no) || no < 1 || no > K.MAX_NO || nos.has(no)) throw new Error(`customer ${i + 1}: bad number`);
    if (typeof c.name !== 'string' || !c.name.trim()) throw new Error(`customer ${i + 1}: no name`);
    ids.add(c.id); nos.add(no);
    return { id: c.id, no, name: c.name.trim().slice(0, 80), nameDev: typeof c.nameDev === 'string' ? c.nameDev.slice(0, 80) : null,
      phone: String(c.phone || '').replace(/\D/g, '').slice(-10), lang: ['hi', 'mr', 'en'].includes(c.lang) ? c.lang : 'hi', ...(c.createdAt ? { createdAt: String(c.createdAt) } : {}) };
  });
  const entries = obj.entries.map((e, i) => {
    const amount = Number(e?.amount);
    if (typeof e?.id !== 'string' || !ids.has(e.customerId)) throw new Error(`entry ${i + 1}: unknown customer`);
    if (!['credit', 'payment'].includes(e.type)) throw new Error(`entry ${i + 1}: bad type`);
    if (!(amount > 0) || !Number.isFinite(amount)) throw new Error(`entry ${i + 1}: bad amount`);
    if (Number.isNaN(Date.parse(e.at))) throw new Error(`entry ${i + 1}: bad date`);
    return { id: e.id, customerId: e.customerId, type: e.type, amount: Math.round(amount * 100) / 100, items: Array.isArray(e.items) ? e.items : [],
      note: String(e.note || '').slice(0, 200), raw: String(e.raw || '').slice(0, 300), at: new Date(e.at).toISOString(), cat: typeof e.cat === 'string' ? e.cat : 'other' };
  });
  const settings = { ...K.DEFAULT_SETTINGS, ...(obj.settings && typeof obj.settings === 'object' ? obj.settings : {}) };
  const photos = obj.photos && typeof obj.photos === 'object'
    ? Object.fromEntries(Object.entries(obj.photos).filter(([id, url]) => ids.has(id) && /^data:image\/(png|jpeg|webp);base64,/.test(String(url))))
    : {};
  return { state: { v: 2, customers, entries, settings }, photos };
}

export function backupBlob(photos = {}) {
  return new Blob([JSON.stringify({ ...st, photos, exportedAt: new Date().toISOString(), app: 'bolkhata' }, null, 1)], { type: 'application/json' });
}
