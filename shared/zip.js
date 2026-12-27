// Reads and writes zip files a piece at a time, so even very large ones need little memory.
// Runs in the browser, in the server and in GitHub Actions.
const dec = new TextDecoder(), enc = new TextEncoder(), STEP = 4 << 20;

/** Anything that can be read in parts: bytes in memory, a File or Blob, or an object with size and read(from, to). */
export const asSource = (x) => (x.read ? x : x instanceof Uint8Array ? { size: x.length, read: async (a, b) => x.subarray(a, b) } : { size: x.size, read: async (a, b) => new Uint8Array(await x.slice(a, b).arrayBuffer()), part: (a, b) => x.slice(a, b) });

let tables; const build = () => { tables = Array.from({ length: 4 }, () => new Uint32Array(256)); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tables[0][i] = c >>> 0; } for (let i = 0; i < 256; i++) for (let t = 1; t < 4; t++) tables[t][i] = (tables[t - 1][i] >>> 8) ^ tables[0][tables[t - 1][i] & 255]; };
let crcOf = (u8, before = 0) => {
  if (!tables) build(); const [a, b, c, d] = tables; let x = ~before, i = 0; const n = u8.length - 3;
  for (; i < n; i += 4) { x ^= u8[i] | (u8[i + 1] << 8) | (u8[i + 2] << 16) | (u8[i + 3] << 24); x = d[x & 255] ^ c[(x >>> 8) & 255] ^ b[(x >>> 16) & 255] ^ a[x >>> 24]; }
  for (; i < u8.length; i++) x = a[(x ^ u8[i]) & 255] ^ (x >>> 8); return ~x >>> 0;
};
/** Checksum of some bytes. Give the last result as `before` to carry on. */
export const crc32 = (u8, before = 0) => crcOf(u8, before);
/** The server swaps in a faster one that Node.js has built in. */
export const useCrc = (f) => { crcOf = f; };

/** Lists what is inside a zip without unpacking it. Throws a plain-language Error if it is damaged. */
export async function listZip(input) {
  const src = asSource(input), from = Math.max(0, src.size - 65557), tail = await src.read(from, src.size), tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength); let end = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('This is not a zip file, or it is damaged.');
  const count = tv.getUint16(end + 10, true), length = tv.getUint32(end + 12, true), at = tv.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) throw new Error('This zip uses the very large "zip64" format. Please make a normal zip under 4 GB.');
  if (length > 60e6 || at + length > src.size) throw new Error('The list of files inside this zip is damaged.');
  const dir = await src.read(at, at + length), dv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength), out = []; let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > dir.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error('The list of files inside this zip is damaged.');
    const flags = dv.getUint16(p + 8, true), nl = dv.getUint16(p + 28, true), mode = dv.getUint32(p + 38, true) >>> 16, name = dec.decode(dir.subarray(p + 46, p + 46 + nl)).replace(/\\/g, '/');
    out.push({ name, method: dv.getUint16(p + 10, true), crc: dv.getUint32(p + 16, true), packed: dv.getUint32(p + 20, true), size: dv.getUint32(p + 24, true), at: dv.getUint32(p + 42, true), locked: !!(flags & 1), link: dv.getUint8(p + 5) === 3 && (mode & 0xf000) === 0xa000, dir: name.endsWith('/') });
    p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return out;
}

/** The unpacked contents of one file, in chunks. Stops as soon as it grows past the size it claims. */
export async function* entryChunks(input, e) {
  const src = asSource(input), h = await src.read(e.at, e.at + 30), hv = new DataView(h.buffer, h.byteOffset, h.byteLength);
  if (h.length < 30 || hv.getUint32(0, true) !== 0x04034b50) throw new Error(`"${e.name}" is damaged inside the zip.`);
  const start = e.at + 30 + hv.getUint16(26, true) + hv.getUint16(28, true), end = start + e.packed; if (end > src.size) throw new Error(`"${e.name}" is cut off inside the zip.`);
  let n = 0; const count = (c) => { if ((n += c.length) > e.size) throw new Error(`"${e.name}" is larger than it says.`); return c; };
  if (!e.method) { for (let a = start; a < end; a += STEP) yield count(await src.read(a, Math.min(end, a + STEP))); }
  else {
    const ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter(), r = ds.readable.getReader();
    const feed = (async () => { for (let a = start; a < end; a += STEP) await w.write(await src.read(a, Math.min(end, a + STEP))); await w.close(); })(); feed.catch(() => {});
    try { for (;;) { const { done, value } = await r.read(); if (done) break; yield count(value); } } catch (err) { throw /larger than/.test(err.message) ? err : new Error(`"${e.name}" cannot be unpacked.`); } finally { r.cancel().catch(() => {}); w.abort().catch(() => {}); }
  }
  if (n !== e.size) throw new Error(`"${e.name}" is cut off.`);
}
export async function entryBytes(input, e) { const out = new Uint8Array(e.size); let at = 0; for await (const c of entryChunks(input, e)) { out.set(c, at); at += c.length; } return out; }
/** For big files in the browser: the parts go to a Blob, which the browser may keep on disk. */
export async function entryBlob(input, e, type) { const parts = []; let held = [], n = 0; for await (const c of entryChunks(input, e)) { held.push(c.slice()); if ((n += c.length) > 16e6) { parts.push(new Blob(held)); held = []; n = 0; } } return new Blob([...parts, ...held], { type }); }

function headers(name, crc, packed, size, method, at) {
  const nm = enc.encode(name), head = new Uint8Array(30 + nm.length), h = new DataView(head.buffer), c = new Uint8Array(46 + nm.length), d = new DataView(c.buffer);
  h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(8, method, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, packed, true); h.setUint32(22, size, true); h.setUint16(26, nm.length, true); head.set(nm, 30);
  d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint16(10, method, true); d.setUint16(14, 0x21, true); d.setUint32(16, crc, true); d.setUint32(20, packed, true); d.setUint32(24, size, true); d.setUint16(28, nm.length, true); d.setUint32(42, at, true); c.set(nm, 46);
  return [head, c];
}
const ending = (n, size, at) => { const e = new Uint8Array(22), v = new DataView(e.buffer); v.setUint32(0, 0x06054b50, true); v.setUint16(8, n, true); v.setUint16(10, n, true); v.setUint32(12, size, true); v.setUint32(16, at, true); return e; };
/** Makes a zip in memory. files: [{name, data: Uint8Array}]. deflate is optional; without it files are stored as they are. */
export function makeZip(files, deflate) {
  const parts = [], dir = []; let at = 0, size = 0;
  for (const f of files) { let body = f.data, method = 0; if (deflate) { const d = deflate(f.data); if (d.length < f.data.length) { body = d; method = 8; } } const [head, c] = headers(f.name, crc32(f.data), body.length, f.data.length, method, at); parts.push(head, body); dir.push(c); at += head.length + body.length; size += c.length; }
  const all = [...parts, ...dir, ending(files.length, size, at)], out = new Uint8Array(all.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of all) { out.set(x, o); o += x.length; } return out;
}
/** Makes a new zip from parts of another one, without unpacking them. keep: [{entry, name}], extra: [{name, data}]. Gives back its parts, for a Blob or for joined(). */
export async function rezip(input, keep, extra = []) {
  const src = asSource(input), parts = [], dir = []; let at = 0, size = 0;
  const add = (name, crc, packed, full, method, body) => { const [head, c] = headers(name, crc, packed, full, method, at); parts.push(head, body); dir.push(c); at += head.length + packed; size += c.length; };
  for (const { entry: e, name } of keep) {
    if (e.link || e.locked) throw new Error(`"${e.name}" cannot be copied.`); const h = await src.read(e.at, e.at + 30), v = new DataView(h.buffer, h.byteOffset, h.byteLength); if (h.length < 30 || v.getUint32(0, true) !== 0x04034b50) throw new Error(`"${e.name}" is damaged inside the zip.`);
    const from = e.at + 30 + v.getUint16(26, true) + v.getUint16(28, true); if (from + e.packed > src.size) throw new Error(`"${e.name}" is cut off inside the zip.`); add(name, e.crc, e.packed, e.size, e.method, src.part ? src.part(from, from + e.packed) : await src.read(from, from + e.packed));
  }
  for (const { name, data } of extra) add(name, crc32(data), data.length, data.length, 0, data); return [...parts, ...dir, ending(keep.length + extra.length, size, at)];
}
export const joined = (parts) => { const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of parts) { out.set(x, o); o += x.length; } return out; };
/** Makes a zip from files on the device without reading them all into memory. files: [{name, blob}] */
export async function zipBlob(files) {
  const parts = [], dir = []; let at = 0, size = 0;
  for (const f of files) { let crc = 0; for (let a = 0; a < f.blob.size; a += STEP) crc = crc32(new Uint8Array(await f.blob.slice(a, a + STEP).arrayBuffer()), crc); const [head, c] = headers(f.name, crc, f.blob.size, f.blob.size, 0, at); parts.push(head, f.blob); dir.push(c); at += head.length + f.blob.size; size += c.length; }
  if (at > 4.2e9 || files.length > 65000) throw new Error('That is more than one zip can hold.'); return new Blob([...parts, ...dir, ending(files.length, size, at)], { type: 'application/zip' });
}
