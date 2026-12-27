// "Open a file": turns a .zip, .html or .py file (or a folder) from this device into a game in the library, with no upload.
import { h, toast, sheet } from './ui.js';
import { appFiles, dataUrl, unpack } from './install.js';
import { zipBlob } from '../shared/zip.js';
import { checkWeb, imageType, slug } from '../shared/rules.js';
import { openParcel } from '../shared/parcel.js';

const ACCEPT = '.zip,.html,.htm,.py,.pyw';
/** Packs whatever was chosen into one zip. A single page or script gets the name the store starts with. */
export async function asZip(files) {
  const one = files.length === 1 ? files[0] : null;
  if (one && /\.zip$/i.test(one.name)) return one;
  if (one && /\.html?$/i.test(one.name)) return new File([await zipBlob([{ name: 'index.html', blob: one }])], 'game.zip');
  if (one && /\.pyw?$/i.test(one.name)) return new File([await zipBlob([{ name: 'main.py', blob: one }])], 'game.zip');
  if (one) throw new Error(`The store cannot open ${one.name}. Choose a .zip, .html or .py file.`);
  return new File([await zipBlob(files.map((f) => ({ name: f.path || f.webkitRelativePath || f.name, blob: f })))], 'game.zip');
}
/** The zip of something already in the library, for publishing it. */
export async function zipOf(app) { const files = await appFiles(app); return new File([await zipBlob(files.map((f) => ({ name: f.path, blob: f.blob || new Blob([f.buf]) })))], `${slug(app.name) || 'game'}.zip`); }

export const nice = (n) => n.replace(/\.(zip|html?|pyw?)$/i, '').replace(/[_-]+/g, ' ').replace(/\s*\(\d+\)$/, '').trim().replace(/^./, (c) => c.toUpperCase()).slice(0, 40) || 'My game';
let running = false;
export async function openFiles(files) {
  if (running || !files.length) return; running = true;
  const bar = h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Progress' }, h('span', {})), note = h('p', {}, 'Looking at the file…'), d = sheet('Opening', note, bar); d.addEventListener('cancel', (e) => running && e.preventDefault());
  try {
    if (!window.isSecureContext) throw new Error('Opening files needs a secure https address. Open the store from its https link.');
    const first = files.find((f) => /^index\.html?$/i.test(f.name)) || files[0], given = await asZip(files), r = await checkWeb(given, { quick: true }); if (!r.ok) throw new Error(r.errors[0]);
    // A file that was prepared for the upload form carries its name and icon with it.
    const pack = await openParcel(given).catch(() => null), zip = pack ? new Blob(pack.parts, { type: 'application/zip' }) : given;
    let name = files.length === 1 ? nice(files[0].name) : nice((first.path || first.webkitRelativePath || '').split('/')[0] || first.name);
    if (files.length === 1 && /\.html?$/i.test(files[0].name)) name = (/<title[^>]*>([^<]{2,60})</i.exec(await files[0].text())?.[1].trim() || name).slice(0, 40);
    if (pack?.listing.name) name = String(pack.listing.name).slice(0, 40);
    d.querySelector('h2').textContent = `Opening ${name}`; let internet = false;
    if (r.hosts.length && r.kind === 'web') internet = await new Promise((ok) => { const list = r.hosts.slice(0, 5).join(', ') + (r.hosts.length > 5 ? ` and ${r.hosts.length - 5} more` : ''); note.replaceChildren(`It mentions ${list}. Some games load parts from the internet and stay blank without them. Let this one use the internet?`); bar.hidden = true; const row = h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => { row.remove(); bar.hidden = false; ok(true); } }, 'Allow internet'), h('button', { class: 'btn quiet', type: 'button', onclick: () => { row.remove(); bar.hidden = false; ok(false); } }, 'Keep it offline')); d.append(row); row.firstChild.focus(); });
    note.textContent = r.kind === 'python' ? 'Getting Python ready. The first time takes a little longer.' : 'Unpacking…';
    const id = `my-${slug(name) || 'game'}`; await unpack(zip, { id, name, developer: '', category: r.kind === 'python' ? 'tools' : 'games', version: '1', key: String(Date.now()), trusted: false, internet, icon: pack?.icon && imageType(pack.icon) ? await dataUrl(new Blob([pack.icon], { type: `image/${imageType(pack.icon)}` })) : null, mine: true }, (p) => bar.firstChild.style.setProperty('width', `${Math.round(p * 100)}%`));
    navigator.storage?.persist?.().catch(() => {}); running = false; location.href = `player.html?id=${encodeURIComponent(id)}`;
  } catch (e) { note.textContent = e.name === 'QuotaExceededError' ? 'There is not enough space on this device.' : e.message || 'This file could not be opened.'; note.className = 'bad'; bar.remove(); d.append(h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Close')); }
  running = false;
}
const picker = () => h('input', { type: 'file', accept: ACCEPT, multiple: true, hidden: true, 'aria-label': 'Game file', onchange: (e) => { const l = [...e.target.files]; e.target.value = ''; openFiles(l); } });
export function pickFile() { const p = picker(); document.body.append(p); p.addEventListener('change', () => p.remove()); p.addEventListener('cancel', () => p.remove()); p.click(); }
export function openPanel() {
  const pick = picker();
  return h('section', { class: 'open' }, h('div', {}, h('h2', {}, 'Have a game file?'), h('p', {}, 'Drop a .zip, .html or .py file here and it opens right away. It stays on this device.')), h('button', { class: 'btn quiet', type: 'button', onclick: () => pick.click() }, 'Choose a file'), pick);
}
async function fromDrop(items) {   // folders too
  const out = [], read = async (e, at) => { if (e.isFile) { const f = await new Promise((ok, no) => e.file(ok, no)); f.path = at + f.name; out.push(f); } else { const r = e.createReader(); for (;;) { const l = await new Promise((ok, no) => r.readEntries(ok, no)); if (!l.length) break; for (const x of l) if (!/^(\.git|node_modules|__pycache__|\.DS_Store)$/.test(x.name)) await read(x, `${at}${e.name}/`); } } };
  for (const e of items) await read(e, ''); return out;
}
export function dropAnywhere() {
  let n = 0; const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files') && !e.target.closest?.('input[type=file]'), mark = (on) => document.body.classList.toggle('dropping', on);
  addEventListener('dragenter', (e) => { if (files(e)) { n++; mark(true); } }); addEventListener('dragleave', (e) => { if (files(e) && --n <= 0) { n = 0; mark(false); } });
  addEventListener('dragover', (e) => { if (files(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('drop', async (e) => { n = 0; mark(false); if (!files(e)) return; e.preventDefault(); const entries = [...e.dataTransfer.items].map((x) => x.webkitGetAsEntry?.()).filter(Boolean), plain = [...e.dataTransfer.files]; try { openFiles(entries.some((x) => x.isDirectory) ? await fromDrop(entries) : plain); } catch { toast('That could not be read. Try the “Open a file” button.'); } });
}
