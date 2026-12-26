// Downloads an app, checks it, unpacks it and keeps it on this device.
import * as db from './db.js';
import { packedBytes } from '../shared/zip.js';
import { webFiles, typeOf } from '../shared/rules.js';
import { preparePython, dropPython } from './python.js';

export async function inflate(bytes, size) {
  const out = new Uint8Array(size), r = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(); let at = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; if (at + value.length > size) throw new Error('A file is larger than it says.'); out.set(value, at); at += value.length; }
  if (at !== size) throw new Error('A file is cut off.'); return out;
}
export async function download(url, size, headers, step) {
  const r = await fetch(url, { headers }); if (!r.ok) throw new Error(r.status === 404 ? 'This file is not there any more. Reload the store and try again.' : 'The download did not start. Try again.');
  const total = size || Number(r.headers.get('Content-Length')) || 0, parts = []; let n = 0;
  if (!r.body) return new Uint8Array(await r.arrayBuffer());
  for (const rd = r.body.getReader(); ;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; if (total) step?.(Math.min(1, n / total)); }
  const out = new Uint8Array(n); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out;
}
const hex = async (u8) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', u8))].map((b) => b.toString(16).padStart(2, '0')).join('');
const dataUrl = (blob) => new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => ok(null); f.readAsDataURL(blob); });

/** Unpacks a zip into the library. meta: {id, name, version, developer, trusted, internet, icon, category} */
export async function unpack(u8, meta, step) {
  const w = webFiles(u8); if (!w.entry) throw new Error('The store cannot tell which file starts this app.');
  const sources = {};
  const key = meta.key || String(Date.now()); let batch = [], held = 0, n = 0;
  const flush = async () => { if (batch.length) await db.putMany('files', batch); batch = []; held = 0; };
  for (const e of w.files) {
    const raw = packedBytes(u8, e), data = e.method ? await inflate(raw, e.size) : raw.slice();
    if (w.kind === 'python' && /\.pyw?$/i.test(e.path)) sources[e.path] = new TextDecoder().decode(data);
    batch.push([`${meta.id}\n${key}\n${e.path}`, { path: e.path, type: typeOf(e.path), buf: data.buffer }]); held += data.length;
    if (held > 16e6 || batch.length > 200) await flush(); step?.((++n / w.files.length) * (w.kind === 'python' ? 0.1 : 1));
  }
  await flush();
  const libs = w.kind === 'python' ? await preparePython(sources, (p) => step?.(0.1 + p * 0.9)) : undefined;
  const old = await db.get('lib', meta.id);
  await db.put('lib', meta.id, { ...meta, key, entry: w.entry, kind: w.kind, libs, size: w.files.reduce((s, e) => s + e.size, 0), installed: Date.now(), opened: old?.opened || 0, time: old?.time || 0 });
  if (old && old.key !== key) await db.delRange('files', db.under(`${meta.id}\n${old.key}\n`));
}
export async function install(app, step) {
  const b = app.builds.web;
  if (!window.isSecureContext) throw new Error('Installing needs a secure https address. Open the store from its https link.');
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser is too old to install apps. Update it and try again.');
  const u8 = await download(new URL(b.file, app.base), b.size, app.headers, (p) => step?.(p * 0.85));
  if (b.sha256 && await hex(u8) !== b.sha256) throw new Error('The download arrived damaged, so it was not installed. Try again.');
  const icon = app.icon ? await fetch(new URL(app.icon, app.base), { headers: app.headers }).then((r) => (r.ok ? r.blob() : null)).then((x) => x && dataUrl(x)).catch(() => null) : null;
  await unpack(u8, { id: app.libId || app.id, name: app.name, developer: app.developer, category: app.category, version: b.version, key: b.sha256 || String(Date.now()), trusted: !!app.trusted, internet: !!app.internet, icon, trial: !!app.libId }, (p) => step?.(0.85 + p * 0.15));
  navigator.storage?.persist?.().catch(() => {});
}
export async function uninstall(id) { await db.del('lib', id); await db.delRange('files', db.under(`${id}\n`)); await db.del('saves', id); if (!(await db.all('lib')).some((x) => x.kind === 'python')) await dropPython(); }
export const library = async () => (await db.all('lib')).filter((x) => !x.trial).sort((a, b) => (b.opened || b.installed) - (a.opened || a.installed));
export async function clearTrials() { for (const x of await db.all('lib')) if (x.trial && Date.now() - x.installed > 36e5) await uninstall(x.id); }
