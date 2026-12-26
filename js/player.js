// Opens an installed app. The owner's own apps get a normal page. Everyone else's run in the sealed box (js/box.js).
import * as db from './db.js';
import { h, ask } from './ui.js';
import { pythonFiles } from './python.js';
import { quickConnect } from './api.js';
import { syncGame } from './saves.js';
import { appFiles } from './install.js';

const id = new URLSearchParams(location.search).get('id') || '', stage = document.getElementById('stage');
const say = (...x) => stage.replaceChildren(h('div', { class: 'pwait' }, ...x));
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const app = await db.get('lib', id).catch(() => null);

export function rules(internet) {
  const net = internet ? ' https: wss:' : '';
  return `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data:${net}; style-src 'unsafe-inline' blob: data:${net}; img-src blob: data:${net}; media-src blob: data:${net}; font-src blob: data:${net}; connect-src blob: data:${net}; worker-src blob: data:; child-src blob: data:; form-action 'none'`;
}
if (!app) say(h('p', {}, 'This app is not installed on this device.'), h('a', { class: 'btn', href: './' }, 'Find it in the store'));
else {
  document.title = app.name; document.getElementById('title').textContent = app.name;
  db.put('lib', id, { ...app, opened: Date.now() });
  setInterval(async () => { if (document.hidden) return; const x = await db.get('lib', id); if (x) db.put('lib', id, { ...x, time: (x.time || 0) + 15 }); }, 15e3);   // time played, shown in the library
  if (app.trial) document.querySelector('.pback').href = './#/' + (new URLSearchParams(location.search).get('from') || 'publish');
  const frame = h('iframe', { title: app.name, allow: `fullscreen; autoplay; gamepad; accelerometer; gyroscope${app.trusted ? '; camera; microphone; clipboard-write; screen-wake-lock' : ''}` });
  // The background helper (sw.js) hands the owner's apps their files. Some browsers block it, so they can also run from memory, like uploads do.
  const helper = async () => { const sw = navigator.serviceWorker, soon = (ms) => new Promise((ok) => setTimeout(ok, ms)); try { if (sw.controller) return true; if (!await sw.register('sw.js')) return false; await Promise.race([sw.ready, soon(3000)]); if (!sw.controller) await Promise.race([new Promise((ok) => sw.addEventListener('controllerchange', ok, { once: true })), soon(1500)]); return !!sw.controller; } catch { return false; } };
  if (app.trusted && await helper()) { frame.src = `play/${encodeURIComponent(id)}/`; stage.replaceChildren(frame); }
  else {
    const code = await (await fetch('js/box.js')).text(); let entry = app.kind === 'python' ? '__py/run.html' : app.entry;
    const doc = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${app.trusted ? '' : `<meta http-equiv="Content-Security-Policy" content="${attr(rules(app.internet))}">`}<script>${code.replace(/<\/script/gi, '<\\/script')}</script>`;
    if (!app.trusted) frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-pointer-lock allow-modals allow-orientation-lock'); frame.srcdoc = doc;
    // Fetch a newer save from the account before the game reads it, and send changes while playing.
    let account = false, later = 0; const share = async () => { clearTimeout(later); later = 0; await saving; await syncGame(app).catch(() => {}); };
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); if (!app.trusted && !app.mine && !app.trial) { const first = (async () => { account = await quickConnect(); if (account) await syncGame(app); })().catch(() => {}); await Promise.race([first, wait(4000)]); while (document.querySelector('dialog[open]')) await wait(200); }
    document.addEventListener('visibilitychange', () => { if (document.hidden && later) share(); }); addEventListener('pagehide', () => { if (later) share(); });
    let saving = Promise.resolve(); const problems = [];
    addEventListener('message', async (e) => {
      if (e.source !== frame.contentWindow || !e.data || typeof e.data !== 'object') return; const d = e.data;
      if (d.mako === 'ready') {
        await saving; let files = await appFiles(app); if (app.kind === 'python') try { files = [...files, ...await pythonFiles(app, files)]; } catch (err) { say(h('p', {}, err.message)); return; }
        const saves = await db.get('saves', id);
        frame.contentWindow.postMessage({ mako: 'files', files, entry, saves: saves || {}, internet: !!app.internet || !!app.trusted, own: !!app.trusted }, '*', files.map((f) => f.buf).filter(Boolean));
      } else if (d.mako === 'started') frame.focus();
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
