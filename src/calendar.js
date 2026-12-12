// Calendar helpers (pure). Weeks start Monday, the usual Indian shop week.
import { dayKey } from './ledger.js';
export function groupByDay(entries) {
  const m = new Map();
  for (const e of entries) {
    const k = dayKey(e.at);
    if (!m.has(k)) m.set(k, { credit: 0, payment: 0, list: [] });
    const g = m.get(k); g.list.push(e); if (e.type === 'credit') g.credit += e.amount; else g.payment += e.amount;
  }
  for (const g of m.values()) g.list.sort((a, b) => b.at.localeCompare(a.at));
  return m;
}
/** 6x7 grid of Dates covering the month of `ref` (Mon-first). */
export function monthGrid(ref) {
  const first = new Date(ref.getFullYear(), ref.getMonth(), 1);
  const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}
export function weekDays(ref) {
  const d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  const start = new Date(d); start.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}
export const sameDay = (a, b) => dayKey(a) === dayKey(b);
