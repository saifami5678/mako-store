// The store owner's apps are normal pages, so they save in the browser's own storage. This reads and writes only the parts that belong to one app.
// Which parts those are is written in tools/own-apps.json. Everything is turned into text, like the saves of uploaded games.
const MINE = /^mako\.(token|server|last|sync|auto|queue|pins|theme|sort|view)\b/;   // the store's own notes are never part of a save
/** A rule names whole keys, or the start of keys with a star: 'sbsCycle.*'. */
const belongs = (rule, k) => rule.keys?.some((p) => (p.endsWith('*') ? k.startsWith(p.slice(0, -1)) : k === p)) && !(rule.not || []).includes(k) && !MINE.test(k);
const b64 = (u) => { let t = ''; for (let i = 0; i < u.length; i += 8192) t += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(t); }, un64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
/** Turns stored values into JSON and back, with dates, bytes and pictures kept. */
async function pack(v) {
  if (v instanceof Date) return { $date: v.getTime() }; if (v instanceof Blob) return { $blob: b64(new Uint8Array(await v.arrayBuffer())), type: v.type }; if (v instanceof ArrayBuffer) return { $buf: b64(new Uint8Array(v)) }; if (ArrayBuffer.isView(v)) return { $view: v.constructor.name, d: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
  if (v instanceof Map) return { $map: await pack([...v]) }; if (v instanceof Set) return { $set: await pack([...v]) }; if (Array.isArray(v)) return Promise.all(v.map(pack)); if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) if (x !== undefined && typeof x !== 'function') o[k] = await pack(x); return o; } return v;
}
const VIEWS = { Uint8Array, Uint8ClampedArray, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array, DataView };
function unpack(v) {
  if (Array.isArray(v)) return v.map(unpack); if (!v || typeof v !== 'object') return v;
  if ('$date' in v) return new Date(v.$date); if ('$blob' in v) return new Blob([un64(v.$blob)], { type: v.type }); if ('$buf' in v) return un64(v.$buf).buffer; if ('$view' in v) return new (VIEWS[v.$view] || Uint8Array)(un64(v.d).buffer); if ('$map' in v) return new Map(unpack(v.$map)); if ('$set' in v) return new Set(unpack(v.$set));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)]));
}
const wait = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
/** Opens a database only if it is there already, unless make says how to build it. */
const open = (name, version, make) => new Promise((ok) => { const r = indexedDB.open(name, version); let fresh = false; r.onupgradeneeded = () => { if (make) make(r.result); else { fresh = true; r.transaction.abort(); } }; r.onsuccess = () => ok(r.result); r.onerror = (e) => { e.preventDefault?.(); if (fresh) indexedDB.deleteDatabase(name); ok(null); }; r.onblocked = () => ok(null); });

export async function readOwn(rule, room = 10e6) {
  const out = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (belongs(rule, k)) out['k:' + k] = localStorage.getItem(k); }
  let left = room - Object.entries(out).reduce((n, [k, v]) => n + k.length + v.length, 0);
  for (const name of rule.dbs || []) {
    const d = await open(name); if (!d) continue; const stores = {}, rows = []; let whole = true;
    try { for (const s of d.objectStoreNames) { const o = d.transaction(s).objectStore(s); stores[s] = { path: o.keyPath, auto: o.autoIncrement, index: [...o.indexNames].map((n) => { const x = o.index(n); return { name: n, path: x.keyPath, unique: x.unique, multi: x.multiEntry }; }) }; const [keys, values] = await Promise.all([wait(o.getAllKeys()), wait(o.getAll())]); for (let i = 0; i < keys.length; i++) rows.push([s, JSON.stringify(await pack(keys[i])), JSON.stringify(await pack(values[i]))]); } } finally { d.close(); }
    // Very long things, such as replays, stay behind when the save would grow too large. The small and important ones go first.
    const keep = new Set(); for (const r of [...rows].sort((a, b) => a[2].length - b[2].length)) { const n = r[1].length + r[2].length + 20; if (n > left) { whole = false; break; } left -= n; keep.add(r); }
    if (keep.size) out['d:' + name] = JSON.stringify({ version: d.version, whole, stores, rows: rows.filter((r) => keep.has(r)) });
  }
  return out;
}
export async function writeOwn(rule, data) {
  for (const k of Object.keys(localStorage)) if (belongs(rule, k) && !('k:' + k in data)) localStorage.removeItem(k);
  for (const [k, v] of Object.entries(data)) if (k.startsWith('k:') && belongs(rule, k.slice(2))) localStorage.setItem(k.slice(2), v);
  for (const name of rule.dbs || []) {
    const text = data['d:' + name]; if (!text) continue; const j = JSON.parse(text), build = (d) => { for (const [s, x] of Object.entries(j.stores)) if (!d.objectStoreNames.contains(s)) { const o = d.createObjectStore(s, { ...(x.path == null ? {} : { keyPath: x.path }), autoIncrement: !!x.auto }); for (const i of x.index) o.createIndex(i.name, i.path, { unique: i.unique, multiEntry: i.multi }); } };
    let d = await open(name); if (!d) d = await open(name, j.version, build); if (!d) continue;
    try { const there = Object.keys(j.stores).filter((s) => d.objectStoreNames.contains(s)); if (!there.length) continue; const ready = j.rows.filter((r) => there.includes(r[0])).map(([s, k, v]) => [s, unpack(JSON.parse(k)), unpack(JSON.parse(v))]);
      await new Promise((ok, no) => { const t = d.transaction(there, 'readwrite'); if (j.whole) for (const s of there) t.objectStore(s).clear(); for (const [s, k, v] of ready) { const o = t.objectStore(s); if (o.keyPath == null) o.put(v, k); else o.put(v); } t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); }); } finally { d.close(); }
  }
}
