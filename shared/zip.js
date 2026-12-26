// Reads and writes zip files. Runs in the browser, in the server and in GitHub Actions.
const dec = new TextDecoder();
const enc = new TextEncoder();

/** Lists what is inside a zip without unpacking it. Throws a plain-language Error if it is damaged. */
export function listZip(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let end = -1;
  for (let i = u8.length - 22, stop = Math.max(0, u8.length - 65557); i >= stop; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('This is not a zip file, or it is damaged.');
  const count = dv.getUint16(end + 10, true);
  let p = dv.getUint32(end + 16, true);
  if (count === 0xffff || p === 0xffffffff) throw new Error('This zip uses the very large "zip64" format. Please make a normal zip.');
  const out = [];
  for (let n = 0; n < count; n++) {
    if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error('The list of files inside this zip is damaged.');
    const madeBy = dv.getUint8(p + 5), flags = dv.getUint16(p + 8, true), nl = dv.getUint16(p + 28, true);
    const mode = dv.getUint32(p + 38, true) >>> 16;
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl)).replace(/\\/g, '/');
    out.push({
      name, method: dv.getUint16(p + 10, true), crc: dv.getUint32(p + 16, true),
      packed: dv.getUint32(p + 20, true), size: dv.getUint32(p + 24, true), at: dv.getUint32(p + 42, true),
      locked: !!(flags & 1), link: madeBy === 3 && (mode & 0xf000) === 0xa000, dir: name.endsWith('/'),
    });
    p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return out;
}

/** The still-packed bytes of one entry. */
export function packedBytes(u8, e) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (e.at + 30 > u8.length || dv.getUint32(e.at, true) !== 0x04034b50) throw new Error(`"${e.name}" is damaged inside the zip.`);
  const start = e.at + 30 + dv.getUint16(e.at + 26, true) + dv.getUint16(e.at + 28, true);
  if (start + e.packed > u8.length) throw new Error(`"${e.name}" is cut off inside the zip.`);
  return u8.subarray(start, start + e.packed);
}

let table;
export function crc32(u8) {
  if (!table) { table = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[i] = c >>> 0; } }
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = table[(c ^ u8[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Makes a zip. files: [{name, data: Uint8Array}]. deflate is optional; without it files are stored as they are. */
export function makeZip(files, deflate) {
  const parts = [], dir = []; let at = 0, dirSize = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data);
    let body = f.data, method = 0;
    if (deflate) { const d = deflate(f.data); if (d.length < f.data.length) { body = d; method = 8; } }
    const head = new Uint8Array(30 + name.length), h = new DataView(head.buffer);
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(8, method, true); h.setUint16(12, 0x21, true);
    h.setUint32(14, crc, true); h.setUint32(18, body.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, name.length, true); head.set(name, 30);
    const c = new Uint8Array(46 + name.length), d = new DataView(c.buffer);
    d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint16(10, method, true); d.setUint16(14, 0x21, true);
    d.setUint32(16, crc, true); d.setUint32(20, body.length, true); d.setUint32(24, f.data.length, true); d.setUint16(28, name.length, true); d.setUint32(42, at, true); c.set(name, 46);
    parts.push(head, body); dir.push(c); at += head.length + body.length; dirSize += c.length;
  }
  const e = new Uint8Array(22), v = new DataView(e.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, dirSize, true); v.setUint32(16, at, true);
  const out = new Uint8Array(at + dirSize + 22); let o = 0;
  for (const x of [...parts, ...dir, e]) { out.set(x, o); o += x.length; }
  return out;
}
