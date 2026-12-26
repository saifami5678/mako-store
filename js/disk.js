// Big files live in the browser's private file area, straight on the disk, so they never fill the memory.
// Browsers without it (older Safari) keep them in IndexedDB instead.
let can = null;
const top = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('mako-store', { create: true });
const walk = async (path, create) => { const p = path.split('/'), name = p.pop(); let d = await top(); for (const x of p) d = await d.getDirectoryHandle(x, { create }); return [d, name]; };
export const usable = () => (can ||= (async () => { try { if (!('createWritable' in FileSystemFileHandle.prototype)) return false; await write('test', [new Uint8Array(1)]); await drop('test'); return true; } catch { return false; } })());
/** Writes chunks (a list or an async generator) to a file and returns its size. */
export async function write(path, chunks) {
  const [d, name] = await walk(path, true), w = await (await d.getFileHandle(name, { create: true })).createWritable(); let n = 0;
  try { for await (const c of chunks) { await w.write(c); n += c.length; } await w.close(); } catch (e) { await w.abort().catch(() => {}); throw e; } return n;
}
export const read = async (path) => { const [d, name] = await walk(path, false); return (await d.getFileHandle(name)).getFile(); };
export const drop = async (path) => { try { const [d, name] = await walk(path, false); await d.removeEntry(name, { recursive: true }); } catch { /* it was not there */ } };
export const list = async (path) => { try { let d = await top(); for (const x of path.split('/')) d = await d.getDirectoryHandle(x); const out = []; for await (const k of d.keys()) out.push(k); return out; } catch { return []; } };
