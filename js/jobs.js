// The download manager. Two installs run at a time, the rest wait. They can be paused, survive a reload and pick up when the internet returns.
import { state, call, mem, findApp } from './api.js';
import { toast } from './ui.js';
import { install, dropPieces } from './install.js';
import * as db from './db.js';
import * as disk from './disk.js';

export const jobs = new Map(); const tell = (id) => dispatchEvent(new CustomEvent('mako:job', { detail: id }));
const remember = () => mem.set('mako.queue', jobs.size ? JSON.stringify([...jobs.values()].map((j) => [j.app.id, j.state === 'paused'])) : null);
const ACTIVE = new Set(['downloading', 'unpacking']);
function pump() { let on = [...jobs.values()].filter((j) => ACTIVE.has(j.state)).length; for (const j of jobs.values()) if (on < 2 && j.state === 'queued') { on++; run(j); } }
async function run(j) {
  j.state = 'downloading'; j.error = null; const ctl = j.ctl = new AbortController(), { app } = j; let mark = performance.now(), last = null, shown = -1; j.speed = 0; tell(app.id);
  try {
    await install(app, (p, x) => { j.p = p; if (x.phase === 'unpack') j.state = 'unpacking'; else { j.got = x.got; j.total = x.total; const t = performance.now(); if (last === null) last = x.got; else if (t - mark > 700) { const s = (x.got - last) / (t - mark) * 1000; j.speed = j.speed ? j.speed * 0.6 + s * 0.4 : s; mark = t; last = x.got; shown = -1; } } if (Math.round(p * 200) !== shown) { shown = Math.round(p * 200); tell(app.id); } }, { signal: ctl.signal });
    jobs.delete(app.id); if (!j.quiet) toast(`${app.name} is installed. It now opens without internet.`); if (state.server) call('POST', `api/apps/${app.id}/installed`).catch(() => {});
  } catch (e) {
    if (j.ctl !== ctl) return;                       // paused and started again before this one had stopped
    if (ctl.signal.aborted) { /* paused or cancelled: that already changed the state */ }
    else if (e.network) { j.state = 'waiting'; if (navigator.onLine) j.timer = setTimeout(() => resume(app.id), 15e3); }
    else { j.state = 'failed'; j.error = e.name === 'QuotaExceededError' ? 'There is not enough space on this device.' : e.message; toast(`${app.name}: ${j.error}`); }
  }
  remember(); tell(app.id); if (!jobs.has(app.id)) dispatchEvent(new Event('mako:library')); pump();
}
export function startInstall(app, { quiet = false } = {}) { const j = jobs.get(app.id); if (j) { if (!ACTIVE.has(j.state)) resume(app.id); return; } jobs.set(app.id, { app, p: 0, got: 0, total: app.builds.web.size, state: 'queued', quiet }); remember(); tell(app.id); pump(); }
export function pause(id) { const j = jobs.get(id); if (!j || j.state === 'unpacking') return; const on = j.state === 'downloading'; clearTimeout(j.timer); j.state = 'paused'; if (on) j.ctl.abort(); remember(); tell(id); pump(); }
export function resume(id) { const j = jobs.get(id); if (!j || ACTIVE.has(j.state)) return; clearTimeout(j.timer); j.state = 'queued'; remember(); tell(id); pump(); }
export async function cancel(id) { const j = jobs.get(id); if (!j) return; clearTimeout(j.timer); jobs.delete(id); j.state = 'gone'; j.ctl?.abort(); remember(); tell(id); await dropPieces(j.app.builds.web).catch(() => {}); pump(); }
addEventListener('online', () => { for (const j of jobs.values()) if (j.state === 'waiting') resume(j.app.id); });

/** Brings back downloads that were not finished when the store was closed, and clears pieces nobody needs. */
export async function restore() {
  let list = []; try { list = JSON.parse(mem.get('mako.queue')) || []; } catch { /* nothing saved */ }
  for (const [id, paused] of list) { const app = findApp(id); if (app?.builds.web && !jobs.has(id)) { jobs.set(id, { app, p: 0, got: 0, total: app.builds.web.size, state: paused ? 'paused' : 'queued' }); tell(id); } }
  const need = new Set([...jobs.values()].map((j) => j.app.builds.web.sha256)); for (const k of await db.keys('files', db.under('~dl\n'))) if (!need.has(k.split('\n')[1])) await db.del('files', k);
  for (const k of await disk.list('dl')) if (!need.has(k)) await disk.drop(`dl/${k}`);
  if (mem.get('mako.auto') === 'on' && !navigator.connection?.saveData) for (const x of await db.all('lib')) { const a = findApp(x.id), w = a?.builds.web; if (w?.sha256 && w.sha256 !== x.key && !x.mine && !x.trial) startInstall(a, { quiet: true }); }
  remember(); pump();
}
