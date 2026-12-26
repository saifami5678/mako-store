// Sends a file to the server in pieces. A lost connection costs one piece, and choosing the same file later carries on where it stopped.
import { state, call, send } from './api.js';
import { hex } from './install.js';

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)), online = () => (navigator.onLine ? Promise.resolve() : new Promise((ok) => addEventListener('online', ok, { once: true })));
/** Asks the server something and keeps trying while the connection is away. */
const ask = async (method, path, body) => { for (let t = 0; ; t++) try { return await call(method, path, body, { quiet: true, ms: 15e3 }); } catch (e) { if (!e.network || t >= 12) throw e; await online(); await sleep(Math.min(10e3, 500 * 2 ** t)); } };
/** ctl: {paused, stopped, wake}. tell({share, sent, total, speed, text}) reports how it is going. Returns the server's report. */
export async function sendBuild(app, about, file, name, tell, ctl = {}) {
  const safe = !!globalThis.crypto?.subtle, bytes = (a, b) => file.slice(a, b).arrayBuffer(), print = safe ? await hex(await new Blob([String(file.size), file.slice(0, 1e6), file.slice(-1e6)]).arrayBuffer()) : '';
  const u = await ask('POST', `api/apps/${app}/uploads`, { ...about, filename: name, size: file.size, print }), P = u.piece, count = Math.ceil(file.size / P), had = new Set(u.have), todo = []; ctl.id = u.id;
  let sent = 0; for (let n = 0; n < count; n++) if (had.has(n)) sent += Math.min(P, file.size - n * P); else todo.push(n);
  const going = new Map(), hold = async () => { while (ctl.paused && !ctl.stopped) await new Promise((ok) => { ctl.wake = ok; }); if (ctl.stopped) throw new Error('The upload was stopped.'); }; let mark = performance.now(), last = sent, speed = 0;
  const show = () => { let live = sent; for (const v of going.values()) live += v; const t = performance.now(); if (t - mark > 800) { const s = Math.max(0, live - last) / (t - mark) * 1000; speed = speed ? speed * 0.6 + s * 0.4 : s; mark = t; last = live; } tell({ share: live / file.size, sent: live, total: file.size, speed: ctl.paused ? 0 : speed }); }; show();
  const worker = async () => { for (let n = todo.shift(); n !== undefined; n = todo.shift()) for (let t = 0; ; t++) {
    await hold(); const data = await bytes(n * P, (n + 1) * P);
    try { await send('PUT', `api/uploads/${u.id}/${n}${safe ? `?sha=${await hex(data)}` : ''}`, new Blob([data]), (p) => { going.set(n, p * data.byteLength); show(); }); going.delete(n); sent += data.byteLength; show(); break; }
    catch (e) { going.delete(n); show(); if (ctl.stopped || (e.status && e.status !== 422 && e.status !== 429 && e.status < 500) || t >= 7) throw e; await online(); await sleep(Math.min(30e3, 800 * 2 ** t)); }
  } };
  await Promise.all(Array.from({ length: Math.min(3, todo.length) }, worker)); await hold();
  let r = await ask('POST', `api/uploads/${u.id}/finish`, {});
  for (let ms = 250; r.state === 'checking'; ms = Math.min(2500, ms * 1.4)) { tell({ share: 1, text: r.p > 0 && r.p < 1 ? `${r.step}: ${Math.round(r.p * 100)}%` : `${r.step}…` }); await sleep(ms); r = await ask('GET', `api/uploads/${u.id}`); }
  if (r.state !== 'done') throw Object.assign(new Error(r.error || 'The server could not check this file.'), { report: r.report }); return r.report;
}
export const stopUpload = async (ctl) => { ctl.stopped = true; ctl.wake?.(); if (ctl.id && state.server) await call('DELETE', `api/uploads/${ctl.id}`).catch(() => {}); };
