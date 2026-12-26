// What this device remembers: installed apps, their files and their saves.
let dbp;
const open = () => (dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('mako-store', 1);
  r.onupgradeneeded = () => { for (const s of ['lib', 'files', 'saves', 'shell']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; r.result.onclose = () => { dbp = null; }; ok(r.result); };
  r.onerror = () => { dbp = null; no(r.error); };
}));
async function tx(store, mode, fn) { const d = await open(); return new Promise((ok, no) => { const t = d.transaction(store, mode); const r = fn(t.objectStore(store)); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error || new Error('This device could not save the files. It may be out of space.')); }); }
export const get = (s, k) => tx(s, 'readonly', (o) => o.get(k));
export const put = (s, k, v) => tx(s, 'readwrite', (o) => { o.put(v, k); });
export const del = (s, k) => tx(s, 'readwrite', (o) => { o.delete(k); });
export const all = (s, range) => tx(s, 'readonly', (o) => o.getAll(range));
export const putMany = (s, pairs) => tx(s, 'readwrite', (o) => { for (const [k, v] of pairs) o.put(v, k); });
/** Changes one entry in a single step, so two changes at the same moment cannot undo each other. */
export const update = (s, k, fn) => tx(s, 'readwrite', (o) => { const r = o.get(k); r.onsuccess = () => { if (r.result) o.put(fn(r.result), k); }; });
export const under = (prefix) => IDBKeyRange.bound(prefix, prefix + '\uffff');
export const keys = (s, range) => tx(s, 'readonly', (o) => o.getAllKeys(range));
export const delRange = (s, range) => tx(s, 'readwrite', (o) => { o.delete(range); });
let blobs = null;
/** Safari refuses to keep Blobs in private windows. There, big files are kept as plain bytes instead. */
export const keepsBlobs = () => (blobs ||= tx('files', 'readwrite', (o) => { o.put({ blob: new Blob(['x']) }, '~test'); o.delete('~test'); }).then(() => true, () => false));
/** A part of a file, in the form this browser can keep. Readers use row.blob or row.buf, whichever is there. */
export const keepable = async (blob) => (await keepsBlobs() ? { blob } : { buf: await blob.arrayBuffer() });
