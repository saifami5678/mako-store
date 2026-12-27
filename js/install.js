// Downloads an app in pieces, checks every piece, unpacks it and keeps it on this device. A stopped download carries on where it was.
import * as db from './db.js';
import * as disk from './disk.js';
import { asSource, entryBlob, entryBytes, entryChunks } from '../shared/zip.js';
import { LIMITS, webFiles, typeOf } from '../shared/rules.js';
import { preparePython, dropPython } from './python.js';
import { size as human } from './ui.js';

export const hex = async (data) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('');
const sleep = (ms, signal) => new Promise((ok) => { const t = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
export const dataUrl = (blob) => new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => ok(null); f.readAsDataURL(blob); });
const shelfKey = (b) => `~dl\n${b.sha256 || b.file}\n`, folder = (b) => `dl/${(b.sha256 || b.file).replace(/\W/g, '_')}`;
export const dropPieces = async (b) => { await db.delRange('files', db.under(shelfKey(b))); await disk.drop(folder(b)); };
/** The files of an installed app, big ones included. */
export const appFiles = async (app) => Promise.all((await db.all('files', db.under(`${app.id}\n${app.key}\n`))).map(async (f) => (f.disk ? { path: f.path, type: f.type, blob: await disk.read(f.disk) } : f)));

/** Fetches the zip. b.pieces holds the checksum of every piece; b.parts lists the files a big package was cut into. */
async function getPackage(app, b, outer, step) {
  const all = new AbortController(), signal = all.signal, stop = () => all.abort(); if (outer?.aborted) stop(); outer?.addEventListener('abort', stop, { once: true });   // when one piece gives up, the others stop too
  const P = b.piece || LIMITS.piece, count = Math.max(1, Math.ceil(b.size / P)), pre = shelfKey(b), name = (n) => pre + String(n).padStart(6, '0'), length = (n) => Math.min(b.size, (n + 1) * P) - n * P;
  const onDisk = await disk.usable(), have = new Set(onDisk ? (await disk.list(folder(b))).filter((k) => /^\d+$/.test(k)).map(Number) : (await db.keys('files', db.under(pre))).map((k) => +k.slice(pre.length))), going = new Map(), todo = []; let got = 0; for (let n = 0; n < count; n++) if (have.has(n)) got += length(n); else todo.push(n);
  const tell = () => { let live = got; for (const v of going.values()) live += v; step?.(live, b.size); }; tell();
  const one = async (n) => {
    if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
    // A connection can go quiet without an error. If nothing arrives for 25 seconds, this piece starts again.
    const ctl = new AbortController(), quit = () => ctl.abort(); signal.addEventListener('abort', quit, { once: true }); let dog = setTimeout(quit, 25e3); const alive = () => { clearTimeout(dog); dog = setTimeout(quit, 25e3); };
    try { await piece(n, ctl.signal, alive); } finally { clearTimeout(dog); signal.removeEventListener('abort', quit); }
  };
  const piece = async (n, live, alive) => {
    const from = n * P, len = length(n), file = b.parts ? Math.floor(from / b.partSize) : 0, off = from - (b.parts ? file * b.partSize : 0), whole = count === 1 && !b.parts;
    const r = await fetch(new URL(b.parts ? b.parts[file] : b.file, app.base), { headers: { ...app.headers, ...(whole ? {} : { Range: `bytes=${off}-${off + len - 1}` }) }, signal: live });
    if (!r.ok) throw Object.assign(new Error(r.status === 404 || r.status === 416 ? 'This version is not there any more. Reload the store and try again.' : 'The download did not start. Try again.'), { final: r.status < 500 && r.status !== 429 });
    const skip = r.status === 206 || whole ? 0 : off, out = new Uint8Array(len); let at = 0, seen = 0;   // a server that ignores ranges sends the whole file
    for (const rd = r.body.getReader(); at < len;) { const { done, value } = await rd.read(); if (done) break; alive(); const a = Math.max(0, skip - seen), c = value.subarray(a, a + len - at); seen += value.length; out.set(c, at); at += c.length; going.set(n, at); tell(); if (at === len) rd.cancel().catch(() => {}); }
    if (at !== len) throw new Error('The download was cut off.'); if (b.pieces && await hex(out) !== b.pieces[n]) throw new Error('The download arrived damaged, so it was not installed. Try again.');
    alive(); if (onDisk) await disk.write(`${folder(b)}/${n}`, [out]); else await db.put('files', name(n), await db.keepable(new Blob([out]))); going.delete(n); got += len; tell();
  };
  const worker = async () => { for (let n = todo.shift(); n !== undefined; n = todo.shift()) for (let t = 0; ; t++) try { await one(n); break; } catch (e) { going.delete(n); if (signal.aborted || e.final || e.name === 'QuotaExceededError') throw e; if (!navigator.onLine || t >= 4) throw Object.assign(e, { network: e instanceof TypeError || e.name === 'AbortError' || !navigator.onLine }); await sleep(1000 * 2 ** t, signal); } };
  let why = null; await Promise.all(Array.from({ length: Math.min(3, todo.length) }, () => worker().catch((e) => { why ||= e; stop(); })));   // wait until every one has really stopped
  outer?.removeEventListener('abort', stop); if (outer?.aborted) throw new DOMException('Stopped', 'AbortError'); if (why) throw why;
  const blobs = []; for (let n = 0; n < count; n++) { const kept = onDisk ? null : await db.get('files', name(n)); blobs.push(kept ? kept.blob || kept.buf : await disk.read(`${folder(b)}/${n}`)); } const zip = new Blob(blobs);
  if (!b.pieces && b.sha256 && b.size < 400e6 && await hex(await zip.arrayBuffer()) !== b.sha256) { await dropPieces(b); throw new Error('The download arrived damaged, so it was not installed. Try again.'); }
  return zip;
}

/** Unpacks a zip into the library. meta: {id, name, version, developer, trusted, internet, icon, category} */
export async function unpack(zip, meta, step, signal) {
  const src = asSource(zip), w = await webFiles(src), onDisk = await disk.usable(); if (!w.entry) throw new Error('The store cannot tell which file starts this app.');
  const sources = {}, key = meta.key || String(Date.now()), total = w.files.reduce((s, e) => s + e.size, 0) || 1; let batch = [], held = 0, n = 0, big = 0;
  const flush = async () => { if (batch.length) await db.putMany('files', batch); batch = []; held = 0; };
  const was = await db.get('lib', meta.id), clean = async () => { if (was?.key === key) return; await db.delRange('files', db.under(`${meta.id}\n${key}\n`)); await disk.drop(`apps/${meta.id}/${key}`); };
  try {
  for (const e of w.files) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const type = typeOf(e.path), large = e.size > 2e6 && !/\.pyw?$/i.test(e.path), data = large ? null : await entryBytes(src, e), row = { path: e.path, type }, before = n;
    if (!large) row.buf = data.buffer; else if (onDisk) { row.disk = `apps/${meta.id}/${key}/${big++}`; await disk.write(row.disk, (async function* () { let at = 0; for await (const c of entryChunks(src, e)) { if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); yield c; at += c.length; step?.((before + at) / total * (w.kind === 'python' ? 0.1 : 1)); } })()); } else Object.assign(row, await db.keepable(await entryBlob(src, e, type)));
    if (w.kind === 'python' && /\.pyw?$/i.test(e.path)) sources[e.path] = new TextDecoder().decode(data);
    batch.push([`${meta.id}\n${key}\n${e.path}`, row]); held += row.disk ? 0 : e.size; n += e.size; if (held > 32e6 || batch.length > 200) await flush(); step?.((n / total) * (w.kind === 'python' ? 0.1 : 1));
  }
  await flush();
  } catch (e) { await clean().catch(() => {}); throw e; }   // leave nothing behind when it is stopped or runs out of space
  const libs = w.kind === 'python' ? await preparePython(sources, (p) => step?.(0.1 + p * 0.9)) : undefined, old = await db.get('lib', meta.id);
  await db.put('lib', meta.id, { ...meta, key, entry: w.entry, kind: w.kind, libs, size: total, installed: Date.now(), opened: old?.opened || 0, time: old?.time || 0, pad: old?.pad });
  if (old && old.key !== key) { await db.delRange('files', db.under(`${meta.id}\n${old.key}\n`)); await disk.drop(`apps/${meta.id}/${old.key}`); }
}
/** step(share, {got, total, phase}) reports how far it is. Stop it with options.signal; what has arrived is kept. */
export async function install(app, step, { signal } = {}) {
  const b = app.builds.web;
  if (!window.isSecureContext) throw new Error('Installing needs a secure https address. Open the store from its https link.');
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser is too old to install apps. Update it and try again.');
  const est = await navigator.storage?.estimate?.().catch(() => null); if (est?.quota && b.size > 50e6 && est.quota - est.usage < b.size * 2) throw new Error(`There is not enough space on this device. ${app.name} needs about ${human(b.size * 2)} free while it installs.`);
  const zip = await getPackage(app, b, signal, (got, total) => step?.(got / total * 0.85, { got, total, phase: 'download' }));
  const icon = app.icon ? await fetch(new URL(app.icon, app.base), { headers: app.headers, signal: AbortSignal.timeout(2e4) }).then((r) => (r.ok ? r.blob() : null)).then((x) => x && dataUrl(x)).catch(() => null) : null;
  await unpack(zip, { id: app.libId || app.id, name: app.name, developer: app.developer, category: app.category, version: b.version, key: b.sha256 || String(Date.now()), trusted: !!app.trusted, saves: app.trusted ? app.saves : undefined, internet: !!app.internet, icon, trial: !!app.libId }, (p) => step?.(0.85 + p * 0.15, { phase: 'unpack' }), signal);
  await dropPieces(b); navigator.storage?.persist?.().catch(() => {});
}
export async function uninstall(id) { await db.del('lib', id); await db.delRange('files', db.under(`${id}\n`)); await disk.drop(`apps/${id}`); await db.del('saves', id); await db.delRange('saves', db.under(`~sync\n${id}\n`)); if (!(await db.all('lib')).some((x) => x.kind === 'python')) await dropPython(); }
export const library = async () => (await db.all('lib')).filter((x) => !x.trial).sort((a, b) => (b.opened || b.installed) - (a.opened || a.installed));
export async function clearTrials() { for (const x of await db.all('lib')) if (x.trial && Date.now() - x.installed > 36e5) await uninstall(x.id); }
