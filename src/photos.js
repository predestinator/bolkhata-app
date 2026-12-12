// Customer face photos, kept on the phone in IndexedDB (not localStorage, which is small and string-only).
// A face is the fastest way to find a customer for someone who can't read names.
const DB = 'bolkhata', STORE = 'photos';
const urls = new Map(); // customer id -> object URL
let dbp = null;

function db() {
  if (!globalThis.indexedDB) return Promise.reject(new Error('no IndexedDB'));
  return (dbp ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { dbp = null; reject(r.error); };
  }));
}
async function run(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode), req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
}

export const photoURL = (id) => urls.get(id) || null;

/** Loads every stored photo into memory as object URLs. Missing IndexedDB just means no photos. */
export async function loadPhotos() {
  try {
    const keys = await run('readonly', (s) => s.getAllKeys());
    const blobs = await run('readonly', (s) => s.getAll());
    keys.forEach((k, i) => { if (blobs[i] instanceof Blob) urls.set(k, URL.createObjectURL(blobs[i])); });
  } catch { /* private mode or blocked storage */ }
  return urls.size;
}

export async function setPhoto(id, blob) {
  await run('readwrite', (s) => s.put(blob, id));
  const old = urls.get(id); if (old) URL.revokeObjectURL(old);
  urls.set(id, URL.createObjectURL(blob));
}
export async function removePhoto(id) {
  try { await run('readwrite', (s) => s.delete(id)); } catch { /* nothing stored */ }
  const old = urls.get(id); if (old) URL.revokeObjectURL(old);
  urls.delete(id);
}

/** Centre-crops a camera picture to a small square (default 192 px) and re-encodes it, so a face costs ~10 KB. */
export async function shrink(file, size = 192) {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const sx = (bmp.width - side) / 2, sy = (bmp.height - side) / 2;
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(size, size) : Object.assign(document.createElement('canvas'), { width: size, height: size });
  canvas.getContext('2d').drawImage(bmp, sx, sy, side, side, 0, 0, size, size);
  bmp.close?.();
  if (canvas.convertToBlob) return canvas.convertToBlob({ type: 'image/webp', quality: 0.82 });
  return new Promise((r) => canvas.toBlob(r, 'image/webp', 0.82));
}

const toDataURL = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });

export async function exportPhotos() {
  const out = {};
  try {
    const keys = await run('readonly', (s) => s.getAllKeys());
    const blobs = await run('readonly', (s) => s.getAll());
    for (let i = 0; i < keys.length; i++) out[keys[i]] = await toDataURL(blobs[i]);
  } catch { /* none */ }
  return out;
}
export async function importPhotos(map, { replaceAll = true } = {}) {
  try {
    if (replaceAll) { await run('readwrite', (s) => s.clear()); for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); }
    for (const [id, data] of Object.entries(map)) await setPhoto(id, await (await fetch(data)).blob());
  } catch { /* photos are optional */ }
}
