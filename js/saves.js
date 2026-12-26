// Saves that follow you: progress in uploaded games is kept in your account, so another device can carry on. Also backs up saves to a file.
import { state, call, mem } from './api.js';
import { h, sheet, ago, toast } from './ui.js';
import * as db from './db.js';

export const syncing = () => !!(state.server && state.me) && mem.get('mako.sync') !== 'off';
const DEVICE = /android/i.test(navigator.userAgent) ? 'an Android device' : /iphone|ipad/i.test(navigator.userAgent) ? 'an iPhone or iPad' : /windows/i.test(navigator.userAgent) ? 'a Windows computer' : /mac/i.test(navigator.userAgent) ? 'a Mac' : 'a computer';
const key = (id) => `~sync\n${id}\n${state.server}${state.me.name}`, text = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
const print = async (o) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text(o))))].map((b) => b.toString(16).padStart(2, '0')).join('');
const push = async (id, data, base, force) => { const r = await call('PUT', `api/saves/${id}`, { data, base, force, device: DEVICE }); await db.put('saves', key(id), { base: r.updated, print: await print(data) }); };
const pull = async (id) => { const r = await call('GET', `api/saves/${id}`); await db.put('saves', id, r.data); await db.put('saves', key(id), { base: r.updated, print: await print(r.data) }); };

/** Brings one game's save and the account's save together. Returns 'sent', 'got', null, or {device, updated} when both changed. */
export async function syncOne(id, remote) {
  const local = await db.get('saves', id), last = await db.get('saves', key(id)), changed = !!local && (!last || await print(local) !== last.print);
  if (!remote) { if (local && Object.keys(local).length) { await push(id, local, 0); return 'sent'; } return null; }
  if (last?.base === remote.updated) { if (changed) { await push(id, local, remote.updated); return 'sent'; } return null; }
  if (!changed) { await pull(id); return 'got'; } const theirs = await call('GET', `api/saves/${id}`); if (text(theirs.data) === text(local)) { await db.put('saves', key(id), { base: theirs.updated, print: await print(local) }); return null; } return remote;
}
const suits = (x) => !x.trusted && !x.mine && !x.trial;
/** Asks which save to keep when both devices changed it. */
export const choose = (x, remote) => new Promise((ok) => {
  const pick = (mine) => async () => { d.close(); try { if (mine) await push(x.id, await db.get('saves', x.id), 0, true); else await pull(x.id); } catch (e) { toast(e.message); } ok(); };
  const d = sheet(`Which save of ${x.name}?`, h('p', {}, `You played on this device and on ${remote.device || 'another device'} (${ago(remote.updated)}). Only one save can be kept.`), h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: pick(true) }, 'Keep this device\'s'), h('button', { class: 'btn quiet', type: 'button', onclick: pick(false) }, 'Use the other one'))); d.addEventListener('cancel', () => ok());
});
let busy = false;
export async function syncAll() {
  if (busy || !syncing()) return; busy = true;
  try { const { saves } = await call('GET', 'api/saves'); for (const x of await db.all('lib')) if (suits(x)) { const r = await syncOne(x.id, saves[x.id]).catch(() => null); if (r && typeof r === 'object') await choose(x, r); } } catch { /* the server is away: next time */ } finally { busy = false; }
}
/** For one game that is about to open or being played. */
export async function syncGame(x) { if (!syncing() || !suits(x)) return null; const { saves } = await call('GET', 'api/saves'), r = await syncOne(x.id, saves[x.id]); if (r && typeof r === 'object') await choose(x, r); return r; }

export async function backUp() {
  const games = {}; for (const x of await db.all('lib')) if (!x.trial) { const s = await db.get('saves', x.id); if (s && Object.keys(s).length) games[x.id] = { name: x.name, data: s }; }
  const own = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!k.startsWith('mako.')) own[k] = localStorage.getItem(k); }   // the store owner's apps save here
  if (!Object.keys(games).length && !Object.keys(own).length) { toast('There are no saves on this device yet.'); return; }
  const u = URL.createObjectURL(new Blob([JSON.stringify({ store: 'mako-saves', version: 1, made: new Date().toISOString(), games, own })], { type: 'application/json' })); h('a', { href: u, download: `mako-saves-${new Date().toISOString().slice(0, 10)}.json` }).click(); setTimeout(() => URL.revokeObjectURL(u), 6e4); toast('Your saves are in the file that was just downloaded.');
}
export async function bringBack(file) {
  let j; try { j = JSON.parse(await file.text()); } catch { /* below */ } if (j?.store !== 'mako-saves' || typeof j.games !== 'object') throw new Error('This is not a Mako Store save file.');
  const strings = (o) => o && typeof o === 'object' && Object.values(o).every((v) => typeof v === 'string'); let n = 0;
  for (const [id, g] of Object.entries(j.games)) if (/^[\w-]+$/.test(id) && strings(g.data)) { await db.put('saves', id, g.data); n++; } if (strings(j.own)) for (const [k, v] of Object.entries(j.own)) if (!k.startsWith('mako.')) { localStorage.setItem(k, v); n++; } return n;
}
