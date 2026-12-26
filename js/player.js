// Opens an installed app. The owner's own apps get a normal page. Everyone else's run in the sealed box (js/box.js).
import * as db from './db.js';
import { h, ask, icon, toast } from './ui.js';
import { pythonFiles } from './python.js';
import { quickConnect } from './api.js';
import { syncGame } from './saves.js';
import { appFiles } from './install.js';
import { empty, keysIn, layoutFor, makePad, useController } from './pad.js';

const id = new URLSearchParams(location.search).get('id') || '', stage = document.getElementById('stage');
const say = (...x) => stage.replaceChildren(h('div', { class: 'pwait' }, ...x));
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const app = await db.get('lib', id).catch(() => null);

export function rules(internet) {
  const net = internet ? ' https: wss:' : '';
  return `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data:${net}; style-src 'unsafe-inline' blob: data:${net}; img-src blob: data:${net}; media-src blob: data:${net}; font-src blob: data:${net}; connect-src blob: data:${net}; worker-src blob: data:; child-src blob: data:; form-action 'none'`;
}
/** A picture of this tab, cut to the game. The browser asks first. */
async function tabPicture(at) {
  const m = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' });
  try { const v = h('video', { muted: true, playsInline: true }); v.srcObject = m; await v.play(); await new Promise((ok) => setTimeout(ok, 400)); const r = at.getBoundingClientRect(), k = v.videoWidth / innerWidth, c = h('canvas'); c.width = r.width * k; c.height = r.height * k; c.getContext('2d').drawImage(v, r.left * k, r.top * k, c.width, c.height, 0, 0, c.width, c.height); return await new Promise((ok) => c.toBlob(ok)); } finally { m.getTracks().forEach((t) => t.stop()); }
}
for (const b of document.querySelectorAll('.pbar [data-i]')) { b.prepend(icon(b.dataset.i)); b.title = b.textContent; b.setAttribute('aria-label', b.textContent); }
if (parent !== window) document.querySelector('.pback').hidden = true;   // opened inside the publishing page
if (!app) say(h('p', {}, 'This app is not installed on this device.'), h('a', { class: 'btn', href: './' }, 'Find it in the store'));
else {
  document.title = app.name; document.getElementById('title').textContent = app.name;
  db.put('lib', id, { ...app, opened: Date.now() });
  setInterval(async () => { if (document.hidden) return; const x = await db.get('lib', id); if (x) db.put('lib', id, { ...x, time: (x.time || 0) + 15 }); }, 15e3);   // time played, shown in the library
  if (app.trial) document.querySelector('.pback').href = './#/' + (new URLSearchParams(location.search).get('from') || 'publish');
  const frame = h('iframe', { title: app.name, allow: `fullscreen; autoplay; gamepad; accelerometer; gyroscope${app.trusted ? '; camera; microphone; clipboard-write; screen-wake-lock' : ''}` });
  // The background helper (sw.js) hands the owner's apps their files. Some browsers block it, so they can also run from memory, like uploads do.
  const helper = async () => { const sw = navigator.serviceWorker, soon = (ms) => new Promise((ok) => setTimeout(ok, ms)); try { if (sw.controller) return true; if (!await sw.register('sw.js')) return false; await Promise.race([sw.ready, soon(3000)]); if (!sw.controller) await Promise.race([new Promise((ok) => sw.addEventListener('controllerchange', ok, { once: true })), soon(1500)]); return !!sw.controller; } catch { return false; } };
  // Fetch a newer save from the account before the game reads it, and send changes while playing.
  let account = false; const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); if (!app.mine && !app.trial && (!app.trusted || app.saves)) { const first = (async () => { account = await quickConnect(); if (account) await syncGame(app); })().catch(() => {}); await Promise.race([first, wait(4000)]); while (document.querySelector('dialog[open]')) await wait(200); }
  if (app.trusted && account) { const send = () => syncGame(app).catch(() => {}); setInterval(() => { if (!document.hidden) send(); }, 45e3); document.addEventListener('visibilitychange', () => { if (document.hidden) send(); }); }
  if (app.trusted && await helper()) { frame.src = `play/${encodeURIComponent(id)}/`; stage.replaceChildren(frame); }
  else {
    const code = await (await fetch('js/box.js')).text(); let entry = app.kind === 'python' ? '__py/run.html' : app.entry;
    const doc = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${app.trusted ? '' : `<meta http-equiv="Content-Security-Policy" content="${attr(rules(app.internet))}">`}<script>${code.replace(/<\/script/gi, '<\\/script')}</script>`;
    if (!app.trusted) frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-pointer-lock allow-modals allow-orientation-lock'); frame.srcdoc = doc;
    let later = 0; const share = async () => { clearTimeout(later); later = 0; await saving; await syncGame(app).catch(() => {}); };
    document.addEventListener('visibilitychange', () => { if (document.hidden && later) share(); }); addEventListener('pagehide', () => { if (later) share(); });
    let saving = Promise.resolve(); const problems = [], tell = (d, move) => frame.contentWindow?.postMessage(d, '*', move);
    // Buttons on the screen: shown by themselves on a phone when a game listens to keys and not to touch. The choice is remembered.
    const finger = matchMedia('(pointer: coarse)').matches, padButton = document.getElementById('padon'), uses = {}; let pad = null, choice = app.pad?.on;
    const remember = async (x) => { const l = await db.get('lib', id); if (l) await db.put('lib', id, { ...l, pad: { ...l.pad, ...x } }); };
    const showPad = () => { if (!pad) return; const auto = app.kind === 'python' ? !empty(pad.layout) : !!uses.keys && !uses.touch && !empty(pad.layout), on = finger && (choice ?? auto); padButton.hidden = !finger || (empty(pad.layout) && !uses.keys && choice === undefined); padButton.setAttribute('aria-pressed', String(on)); if (on === pad.box.isConnected) return; if (on) stage.append(pad.box); else { pad.letGo(); pad.box.remove(); } };
    const setPad = (files) => { if (pad) return; pad = makePad(app.pad?.layout || layoutFor(keysIn(files, app.kind)), (k, down) => tell({ mako: 'key', key: k.key, code: k.code, n: k.n, down }), (layout) => remember({ layout })); useController(pad, () => !uses.pad && !document.hidden); showPad(); };
    padButton.onclick = () => { choice = !pad.box.isConnected; remember({ on: choice }); if (choice && empty(pad.layout)) pad.edit(); showPad(); frame.focus(); }; addEventListener('blur', () => { if (document.activeElement !== frame) pad?.letGo(); });
    // Pictures for the store page, taken while trying a game.
    const pictures = !!(app.trial || app.mine), snap = document.getElementById('snap'); let got = null; snap.hidden = !pictures;
    snap.onclick = async () => {
      snap.disabled = true; try {
        let blob = await new Promise((ok) => { got = ok; tell({ mako: 'snap' }); setTimeout(() => ok(null), 2500); });
        if (!blob && navigator.mediaDevices?.getDisplayMedia && !finger) blob = await tabPicture(stage);
        if (!blob) { toast('This one cannot be photographed from here. Take a normal screenshot and add it when you publish.'); return; }
        const n = (await db.keys('files', db.under(`${id}\nshots\n`))).length; if (n >= 12) { toast('You already have 12 pictures.'); return; }
        await db.put('files', `${id}\nshots\n${Date.now()}`, { type: blob.type, ...await db.keepable(blob) }); toast(`Picture ${n + 1} is saved for the store page.`); if (parent !== window) parent.postMessage({ mako: 'shots' }, location.origin);
      } catch (e) { if (e.name !== 'NotAllowedError') toast('The picture did not work. Try again.'); } finally { snap.disabled = false; frame.focus(); }
    };
    addEventListener('message', async (e) => {
      if (e.source !== frame.contentWindow || !e.data || typeof e.data !== 'object') return; const d = e.data;
      if (d.mako === 'ready') {
        await saving; let files = await appFiles(app); if (app.kind === 'python') try { files = [...files, ...await pythonFiles(app, files)]; } catch (err) { say(h('p', {}, err.message)); return; }
        const saves = await db.get('saves', id); if (!app.trusted) setPad(files.filter((f) => !f.path.startsWith('__py/')));
        tell({ mako: 'files', files, entry, saves: saves || {}, internet: !!app.internet || !!app.trusted, own: !!app.trusted, pictures }, files.map((f) => f.buf).filter(Boolean));
      } else if (d.mako === 'started') frame.focus();
      else if (d.mako === 'uses' && d.uses && typeof d.uses === 'object') { for (const k of ['keys', 'touch', 'pad']) uses[k] ||= !!d.uses[k]; showPad(); }
      else if (d.mako === 'picture') got?.(d.blob instanceof Blob && /^image\/png$/.test(d.blob.type) && d.blob.size < 3e7 ? d.blob : null);
      else if (d.mako === 'save' && d.data && typeof d.data === 'object') {
        const clean = {}; let n = 0; for (const [k, v] of Object.entries(d.data)) { if (typeof v !== 'string' || (n += k.length + v.length) > 5.1e6) return; clean[k] = v; } saving = db.put('saves', id, clean).catch(() => {}); if (account && !later) later = setTimeout(share, 8000);
      } else if (d.mako === 'page' && typeof d.path === 'string') { entry = d.path; frame.srcdoc = doc + ' '; }
      else if (d.mako === 'link' && !document.querySelector('dialog[open]')) { let u; try { u = new URL(d.url); } catch { return; } if (!/^https?:$/.test(u.protocol) || u.hostname === 'app.invalid') return; if (await ask(`Leave ${app.name}?`, `It wants to open ${u.hostname} in your browser.`, 'Open the website')) window.open(u.href, '_blank', 'noopener,noreferrer'); }
      else if (d.mako === 'error' && (app.trial || app.mine) && problems.length < 20) { problems.push(String(d.text).slice(0, 200)); let p = document.getElementById('problems'); if (!p) document.body.append(p = h('details', { id: 'problems' }, h('summary', {}), h('ul', {}))); p.firstChild.textContent = `${problems.length} problem${problems.length > 1 ? 's' : ''} found`; p.lastChild.append(h('li', {}, problems.at(-1))); }
    });
    stage.replaceChildren(frame);
  }
  const full = document.getElementById('full'); if (!document.documentElement.requestFullscreen) full.remove(); else full.onclick = () => stage.requestFullscreen().catch(() => {});
}
